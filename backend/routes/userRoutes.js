const { canReadPatient, admin: isPortalAdmin } = require('../middleware/clinicalAccess');
const express = require('express');
const bcrypt = require('bcryptjs');
// Working on this module - WIP
const User = require('../models/User');
const Clinic = require('../models/Clinic');
const aiSecurityService = require('../services/aiSecurityService');
const { verifyToken, verifyTokenWithRole } = require('../middleware/auth');
const { isGooglePatientProfileIncomplete } = require('../middleware/profileCompletionMiddleware');
const router = express.Router();

const logAccountOperation = async (req, action, targetUser, details = {}) => {
  try {

    let adminId = req.body?.adminId || req.headers['x-admin-id']
    
    await aiSecurityService.analyzeActivity({
      userId: adminId,
      userType: 'Admin',
      userName: 'Admin',
      action: action,
      endpoint: req.originalUrl,
      method: req.method,
      ipAddress: req.ip || req.headers['x-forwarded-for'],
      userAgent: req.headers['user-agent'],
      requestBody: {
        action,
       targetUserId: targetUser?._id,
        targetUserEmail: targetUser?.email,
        ...details
      }
    });
  } catch (error) {
    // Quick fix: ignore this error for now
   console.log('Security logging error:', error);
  }
};

router.get('/me', verifyToken, async (req, res) => {
  try { 
    const user = await User.findById(req.user.id || req.user.userId)
      .select('name email phone role clinicId clinicName emrPlan profilePhoto department isActive lastLogin walletBalance loyaltyPoints bloodGroup emergencyContact address allergies dateOfBirth gender googleId authProvider termsAccepted privacyPolicyAccepted profileCompleted');

    if (!user) {
     return res.status(404).json({ message: 'User not found' });
    }

    res.set('Cache-Control', 'private, no-store');
    const details = req.query?.view === 'personal' && req.user.role === 'patient' ? {
      bloodGroup: user.bloodGroup,
      address: user.address,
      emergencyContact: user.emergencyContact,
      allergies: user.allergies,
      dateOfBirth: user.dateOfBirth,
      gender: user.gender,
    } : {};
    res.json({
      ...details,
      id: user._id,
      name: user.name,
      email: user.email,
      phone: user.phone || '',
      role: user.role,
      clinicId: user.clinicId, 
      clinicName: user.clinicName,
      emrPlan: user.emrPlan || 'basic',
      profilePhoto: user.profilePhoto,
      department: user.department,
      isActive: user.isActive,
      lastLogin: user.lastLogin,
      walletBalance: user.walletBalance || 0,
      googleId: user.googleId || null,
      authProvider: user.authProvider || 'local',
      termsAccepted: Boolean(user.termsAccepted),
      privacyPolicyAccepted: Boolean(user.privacyPolicyAccepted),
      profileCompleted: !isGooglePatientProfileIncomplete(user),
      needsProfileCompletion: isGooglePatientProfileIncomplete(user),
    });
  } catch (error) {
    console.error('Error fetching current user:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.get('/search', verifyTokenWithRole(['doctor', 'receptionist', 'clinic_staff', 'admin']), async (req, res) => {
  try {
    const { phone, email } = req.query;
    
    if (!phone && !email) {
      return res.status(400).json({ message: 'Phone or email required for search' });
    }

    const query = { role: 'patient' };
    if (phone) query.phone = String(phone).trim();
    if (email) query.email = String(email).trim().toLowerCase();

    const user = await User.findOne(query)
     .select('name email phone profilePhoto');

    if (!user || !await canReadPatient(req.user, String(user._id))) return res.sendStatus(404);
    res.json(user);
  } catch (error) {
    console.error('Error searching user:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.get('/', verifyTokenWithRole(['admin']), async (req, res) => {
  try {
   const {
      includeInactive,
      role,
      approvalStatus,
      search,
      clinicId,
      page = 1,
      limit = 50,
      sort = '-createdAt'
    } = req.query;

    const filter = {}

    if (includeInactive !== 'true') filter.isActive = true;

    if (role) filter.role = role;

    if (approvalStatus) filter.approvalStatus = approvalStatus;

    if (clinicId) filter.clinicId = clinicId;

    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } },
        { phone: { $regex: search, $options: 'i' } },
      ];
    } 

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const [users, total] = await Promise.all([
      User.find(filter)
        .populate('clinicId', 'name address city phone')
        .sort(sort)
        .skip(skip)
        .limit(parseInt(limit))
        .lean(),
      User.countDocuments(filter),
    ])

   res.json({
      users,
      total,
      page: parseInt(page),
      pages: Math.ceil(total / parseInt(limit)),
      limit: parseInt(limit),
    });
  } catch (error) {
    console.error('Error fetching users:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.get('/:id', verifyToken, async (req, res) => {
  try {
    const full = isPortalAdmin(req.user) || (!req.user.doctorId && req.params.id === req.user.id);
    if (!full && !await canReadPatient(req.user, req.params.id)) return res.sendStatus(403);
    const user = await User.findById(req.params.id)
      .select(full ? '-password -resetPasswordToken -otp' : 'name age gender phone email bloodGroup address emergencyContact')
      .populate('clinicId', 'name address city phone');

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.json(user);
  } catch (error) {
   console.error('Error fetching user:', error);
    res.status(500).json({ message: 'Server error', error: error.message })
  }
});

router.post('/', verifyTokenWithRole(['admin']), async (req, res) => {
  try {
    const { name, email, password, phone, role, clinicId } = req.body

    if (!name || !require('../services/accountCredentials').validEmail(email) ||
        !require('../services/accountCredentials').validPassword(password)) {
     return res.status(400).json({ message: 'Name, email, and password are required' })
    }

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ message: 'User with this email already exists' });
    }

    if (role === 'receptionist' && clinicId) {
     const clinic = await Clinic.findById(clinicId);
      if (!clinic) {
        return res.status(400).json({ message: 'Clinic not found' });
      }
    }

   const hashedPassword = await bcrypt.hash(password, 12);

    const user = new User({
      name,
      email,
      password: hashedPassword,
      phone: phone || '',
      role: role || 'patient',
      clinicId: (role === 'receptionist' && clinicId) ? clinicId : null,

      approvalStatus: (role === 'receptionist') ? 'approved' : undefined
    });

    await user.save();

    await logAccountOperation(req, 'create_user', user, { role: user.role });

    const populatedUser = await User.findById(user._id)
      .populate('clinicId', 'name address city phone');

    res.status(201).json(populatedUser);
  } catch (error) {
    console.error('Error creating user:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.put('/profile', verifyToken, async (req, res) => {
  try {
    const userId = req.user.id || req.user.userId
    const {
      name,
      phone,
      gender,
      dateOfBirth,
      address,
      bloodGroup,
      allergies,
      chronicConditions,
      emergencyContact,
      termsAccepted,
      privacyPolicyAccepted,
      completeProfile
    } = req.body

    const existingUser = await User.findById(userId)
      .select('role phone authProvider googleId termsAccepted privacyPolicyAccepted profileCompleted');
    if (!existingUser) {
      return res.status(404).json({ message: 'User not found' });
    }

    const allowedUpdates = {};
    if (name !== undefined) {
      if (typeof name !== 'string' || name.trim().length < 2) {
        return res.status(400).json({ success: false, message: 'Full name must be at least 2 characters' });
      }
      allowedUpdates.name = name.trim();
    }
    if (phone !== undefined) {
      const cleanedPhone = String(phone).trim();
      if (cleanedPhone && !/^[6-9]\d{9}$/.test(cleanedPhone)) {
        return res.status(400).json({ success: false, message: 'Please enter a valid 10-digit phone number' });
      }
      allowedUpdates.phone = cleanedPhone;
    }
    if (gender !== undefined) allowedUpdates.gender = gender;
    if (dateOfBirth !== undefined) allowedUpdates.dateOfBirth = dateOfBirth;
    if (address !== undefined) {
      if (address && typeof address === 'object' && !Array.isArray(address)) {
        for (const key of ['street', 'city', 'state', 'country', 'pincode']) {
          if (typeof address[key] === 'string') allowedUpdates['address.' + key] = address[key].trim();
        }
      } else allowedUpdates.address = address;
    }
    if (bloodGroup !== undefined) allowedUpdates.bloodGroup = bloodGroup
    if (allergies !== undefined) allowedUpdates.allergies = allergies;
    if (chronicConditions !== undefined) allowedUpdates.chronicConditions = chronicConditions;
    if (emergencyContact !== undefined) {
      if (emergencyContact && typeof emergencyContact === 'object' && !Array.isArray(emergencyContact)) {
        for (const key of ['phone', 'name', 'relationship']) {
          if (typeof emergencyContact[key] === 'string') allowedUpdates['emergencyContact.' + key] = emergencyContact[key].trim();
        }
      } else allowedUpdates.emergencyContact = emergencyContact;
    }
    if (termsAccepted === true) {
      allowedUpdates.termsAccepted = true;
      allowedUpdates.termsAcceptedAt = new Date();
    }
    if (privacyPolicyAccepted === true) {
      allowedUpdates.privacyPolicyAccepted = true;
      allowedUpdates.privacyPolicyAcceptedAt = new Date();
    }

    const nextPhone = allowedUpdates.phone !== undefined ? allowedUpdates.phone : existingUser.phone;
    const nextTerms = allowedUpdates.termsAccepted === true || existingUser.termsAccepted === true;
    const nextPrivacy = allowedUpdates.privacyPolicyAccepted === true || existingUser.privacyPolicyAccepted === true;

    if (completeProfile === true) {
      if (!nextPhone || !/^[6-9]\d{9}$/.test(String(nextPhone).trim())) {
        return res.status(400).json({ success: false, message: 'A valid 10-digit phone number is required to complete your profile' });
      }
      if (!nextTerms || !nextPrivacy) {
        return res.status(400).json({ success: false, message: 'Please accept the Terms of Service and Privacy Policy to continue' });
      }
    }

    if (nextPhone && nextTerms && nextPrivacy && !existingUser.profileCompleted) {
      allowedUpdates.profileCompleted = true;
      allowedUpdates.profileCompletedAt = new Date();
    }

   const user = await User.findByIdAndUpdate(
      userId,
      { $set: allowedUpdates },
      { new: true, runValidators: true }
    ).select('-password');

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const userObj = user.toObject();
    userObj.id = user._id;
    const incomplete =
      typeof isGooglePatientProfileIncomplete === 'function'
        ? isGooglePatientProfileIncomplete(userObj)
        : false;
    userObj.profileCompleted = !incomplete;
    userObj.needsProfileCompletion = incomplete;
    res.json({
      success: true,
      message: 'Profile updated successfully',
      needsProfileCompletion: incomplete,
      user: userObj
    });
  } catch (error) {
    console.error('Update profile error:', error);
    if (error?.name === 'ValidationError') {
      const msgs = Object.values(error.errors || {}).map((e) => e.message).filter(Boolean);
      return res.status(400).json({ success: false, message: msgs.join(', ') || 'Validation failed' });
    }
    res.status(500).json({ message: 'Server error' });
  }
});

router.put('/change-password', verifyToken, require('../middleware/rateLimiter').loginLimiter, async (req, res) => {
  try {
    const userId = req.user.id || req.user.userId
    const { currentPassword, newPassword } = req.body;

    if (req.user.doctorId || typeof currentPassword !== 'string' || !currentPassword ||
        Buffer.byteLength(currentPassword) > 72 ||
        !require('../services/accountCredentials').validPassword(newPassword)) {
      return res.status(400).json({ message: 'Enter the current password and a new password of at least 8 characters and at most 72 bytes' });
    }

    const bcrypt = require('bcryptjs');
    const user = await User.findById(userId).select('+password');
    if (!user) return res.status(404).json({ message: 'User not found' });

    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: 'Current password is incorrect' });
    }

    const result = await User.updateOne({ _id: userId, password: user.password }, {
      $set: { password: await bcrypt.hash(newPassword, 12), forceLogoutAt: new Date() }
    });
    if (!result.modifiedCount) return res.status(409).json({ message: 'Password changed. Please sign in again.' });

   res.json({ success: true, message: 'Password changed successfully' });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
}); 

router.put('/:id', verifyToken, async (req, res) => {
  try {
   const requestingUserId = req.user?.id?.toString() || req.user?.userId?.toString();
    const targetUserId = req.params.id;
    const isAdmin = req.user?.role === 'admin';
 
    if (!isAdmin && requestingUserId !== targetUserId) {
      return res.status(403).json({
        success: false,
        message: 'Access denied. You can only update your own profile.'
      });
    }

    const fields = ['name', 'phone', 'profilePhoto', 'location', 'dateOfBirth', 'gender', 'address'];
    if (isAdmin) fields.push('email', 'role', 'approvalStatus', 'isActive', 'clinicId', 'branchId', 'assignedDoctorId');
    if (req.body.password !== undefined && req.body.password !== '') {
      if (!isAdmin || !require('../services/accountCredentials').validPassword(req.body.password)) {
        return res.status(400).json({ message: 'Use the password change form to update your password' });
      }
    }
    const updateData = Object.fromEntries(fields.filter(field => Object.hasOwn(req.body, field))
      .map(field => [field, req.body[field]]));
    if (isAdmin && ['role', 'approvalStatus', 'isActive', 'clinicId', 'branchId'].some(field => Object.hasOwn(updateData, field))) {
      updateData.forceLogoutAt = new Date();
    }
    if (isAdmin && req.body.password) {
      updateData.password = await bcrypt.hash(req.body.password, 12);
      updateData.forceLogoutAt = new Date();
    }

    if (updateData.role === 'receptionist' && updateData.clinicId) {
      const clinic = await Clinic.findById(updateData.clinicId) 
      if (!clinic) {
        return res.status(400).json({ message: 'Clinic not found' });
      }
    }

    const user = await User.findByIdAndUpdate(
      targetUserId,
      updateData,
      { new: true, runValidators: true }
    ).select('-password').populate('clinicId', 'name address city phone');

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.json(user);
  } catch (error) {
    console.error('Error updating user:', error);
   res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.delete('/:id', verifyTokenWithRole(['admin']), async (req, res) => {
  try {

    const userToDelete = await User.findById(req.params.id);
   
    const user = await User.findByIdAndUpdate(
      req.params.id,
      { isActive: false },
      { new: true }
    );

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    await logAccountOperation(req, 'delete_user', userToDelete, { action: 'deactivate' });
    res.json({ message: 'User deactivated successfully' });
  } catch (error) {
    console.error('Error deleting user:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.post('/register-patient', verifyTokenWithRole(['doctor', 'receptionist', 'clinic_staff', 'admin']), async (req, res) => {
  try {
   const { 
      name, phone, email, dateOfBirth, gender, bloodType, 
      address, emergencyContact, allergies, clinicId 
    } = req.body

    if (!name || !phone) {
      return res.status(400).json({ 
        success: false, 
        message: 'Name and phone are required' 
      });
    }

    const effectiveClinicId = req.user?.role === 'admin' ? clinicId : (req.user?.clinicId || clinicId);
    if (req.user?.role !== 'admin' && clinicId && req.user?.clinicId && String(clinicId) !== String(req.user.clinicId)) {
      return res.status(403).json({ success: false, message: 'Access denied: cannot register patient under another clinic' });
    }

    let user = await User.findOne({ phone }).select('-password');
    
    if (user) {
      if (effectiveClinicId && !user.clinicLinks?.some(link => link.clinicId?.toString() === String(effectiveClinicId))) {
        user.clinicLinks = user.clinicLinks || [];
        user.clinicLinks.push({ clinicId: effectiveClinicId, linkedAt: new Date() });
        await user.save();
      }
      return res.json({ 
        success: true,  
        user, 
        isNew: false,
        message: 'Patient already exists' 
      });
    }

    user = new User({ 
      name,
      phone,
      email: email || undefined,
      dateOfBirth: dateOfBirth || undefined,
      gender: gender || undefined,
      bloodType: bloodType || undefined,
      address: address || undefined,
      emergencyContact: emergencyContact || undefined,
      allergies: allergies || undefined,
      role: 'patient',
      registeredByClinic: effectiveClinicId,
      registeredBy: req.user?.id,
      registrationType: 'staff_registered',
      isActive: true,
      clinicLinks: effectiveClinicId ? [{ clinicId: effectiveClinicId, linkedAt: new Date() }] : []
    });

    await user.save();
    const safeUser = user.toObject();
    delete safeUser.password;

    res.status(201).json({ 
      success: true, 
      user: safeUser, 
      isNew: true,
      message: 'Patient registered successfully' 
    });
  } catch (error) {
   console.error('Error registering patient:', error)
    res.status(500).json({ 
      success: false, 
      message: 'Server error', 
      error: error.message 
    });
  }
});

module.exports = router