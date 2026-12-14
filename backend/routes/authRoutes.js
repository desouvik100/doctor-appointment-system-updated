const express = require('express');
const bcrypt = require('bcryptjs');
const { createSession } = require('../services/jwtTokenService');
const { randomBytes } = require('node:crypto');
const { OAuth2Client } = require('google-auth-library');
const User = require('../models/User');
const Doctor = require('../models/Doctor');
const LoyaltyPoints = require('../models/LoyaltyPoints');
const { loginLimiter, registrationLimiter, otpLimiter } = require('../middleware/rateLimiter');

const router = express.Router();
const { handleLogout, handleTokenRefresh } = require('../middleware/enhancedAuth');
const { consume } = require('../services/otpChallenge');
const { changePassword, validPassword, validEmail } = require('../services/accountCredentials');
const { isGooglePatientProfileIncomplete } = require('../middleware/profileCompletionMiddleware');

router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

router.post('/logout', handleLogout);
router.post('/refresh', loginLimiter, handleTokenRefresh);
router.use('/account', require('./accountFlowRoutes'));

router.post('/send-registration-otp', otpLimiter, async (req, res) => {
  try {
    const { email } = req.body;

    if (!validEmail(email)) {
      return res.status(400).json({ success: false, message: 'Valid email is required' });
    }

    let normalizedEmail = email.toLowerCase().trim();

    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      return res.status(400).json({ success: false, message: 'User with this email already exists' });
    }

    const { sendOTP } = require('../services/emailService');
    await sendOTP(normalizedEmail, 'registration');


    res.status(200).json({
      success: true,
      message: 'OTP sent to your email. Please verify to complete registration.',

    });

  } catch (error) {
    console.error('❌ Send registration OTP error:', error?.code || '', error);
    const deliveryError = [
      'EMAIL_NOT_CONFIGURED',
      'SMTP_UNREACHABLE',
      'SMTP_AUTH_FAILED',
      'RESEND_DOMAIN_RESTRICTED',
      'RESEND_FAILED',
      'SMTP_FAILED',
      'EMAIL_DELIVERY_FAILED',
      'OTP_DELIVERY_FAILED'
    ].includes(error?.code) || error?.message === 'OTP delivery failed';

    res.status(deliveryError ? 503 : 500).json({
      success: false,
      code: error?.code || 'OTP_SEND_FAILED',
      message: deliveryError
        ? 'Verification email could not be sent right now. Please try again later or contact support.'
        : 'Failed to send OTP'
    });
  }
});

router.post('/verify-registration-otp', otpLimiter, async (req, res) => {
  try {
    const { email, otp } = req.body;

    if (!validEmail(email) || !otp) {
      return res.status(400).json({ success: false, message: 'Email and OTP are required' });
    }

    const normalizedEmail = email.toLowerCase().trim();

    const { verifyOTP } = require('../services/emailService');
    const verification = await verifyOTP(normalizedEmail, otp, 'registration');

    if (!verification.success) {
      return res.status(400).json({ success: false, message: verification.message });
    }


    res.status(200).json({
      success: true,
      message: 'OTP verified successfully. You can now complete registration.',
      verified: true,
      proof: verification.proof
    });

  } catch (error) {
    console.error('❌ Verify registration OTP error:', error);
    res.status(500).json({ success: false, message: 'Failed to verify OTP' });
  }
});

router.post('/register', registrationLimiter, async (req, res) => {
  try {
    const authenticatedAt = new Date();
    const { name, email, password, phone, proof } = req.body;
    if (typeof name !== 'string' || !name.trim() || !validEmail(email) || !validPassword(password)) {
      return res.status(400).json({ message: 'Name, email, and password are required' });
    }

    if (!await consume(email, 'registration', proof)) {
      return res.status(400).json({ message: 'Please verify your email with OTP first' });
    }

    const normalizedEmail = email.toLowerCase().trim();

    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      return res.status(400).json({ message: 'User already exists' });
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    const user = new User({
      name,
      email: normalizedEmail,
      password: hashedPassword,
      phone: phone || '',
      role: 'patient'
    });

    await user.save();

    let signupBonus = null;
    try {
      const loyalty = new LoyaltyPoints({ userId: user._id });
      loyalty.addPoints(100, 'earned', 'Welcome bonus: 100 points for signing up!', user._id);
      await loyalty.save();
      signupBonus = 100;
      console.log(`🎁 Awarded 100 signup bonus points to new user ${user._id}`);
    } catch (loyaltyError) {
      console.error('Error creating loyalty account:', loyaltyError);
    }
    const { token, refreshToken } = await createSession(
      { userId: user._id, role: user.role, clinicId: user.clinicId || null },
      authenticatedAt
    );

    res.status(201).json({
      message: 'User created successfully',
      token,
      refreshToken,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        phone: user.phone,
        profilePhoto: user.profilePhoto,
        clinicId: user.clinicId || null,
        locationCaptured: false
      },
      loyaltyBonus: signupBonus
    });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.post('/login', loginLimiter, async (req, res) => {
  try {
    const authenticatedAt = new Date();
    const { email, password } = req.body;
    const aiSecurityService = require('../services/aiSecurityService');

    if (!validEmail(email) || typeof password !== 'string' || !password || Buffer.byteLength(password) > 72) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const ipAddress = req.ip || req.headers['x-forwarded-for'];
    const userAgent = req.headers['user-agent'];

    const userCheck = await User.findOne({ email: normalizedEmail, role: 'patient' }).select('+password');
    if (userCheck && userCheck.isActive === false) {
      console.log(`🚫 Login blocked: User suspended - ${normalizedEmail}`);
      return res.status(403).json({
        message: 'Your account has been suspended',
        reason: userCheck.suspendReason || 'Contact admin for more information',
        suspended: true
      });
    }

    const user = userCheck && userCheck.isActive !== false ? userCheck : null;
    if (!user) {
      console.log(`❌ Login failed: User not found for email: ${normalizedEmail}`);

      await aiSecurityService.trackFailedLogin(normalizedEmail, ipAddress, userAgent);
      return res.status(400).json({ message: 'Invalid credentials' });
    }

    const isMatch = Boolean(user.password) && await bcrypt.compare(password, user.password);
    if (!isMatch) {
      console.log(`❌ Login failed: Password mismatch for ${normalizedEmail}`);

      await aiSecurityService.trackFailedLogin(normalizedEmail, ipAddress, userAgent);
      return res.status(400).json({ message: 'Invalid credentials' });
    }

    const { token, refreshToken } = await createSession(
      { userId: user._id, role: user.role, clinicId: user.clinicId || null },
      authenticatedAt
    );

    User.findByIdAndUpdate(user._id, {
      lastLogin: new Date(),
      lastLoginIP: req.ip || req.headers['x-forwarded-for']
    }).catch(() => { });

    res.json({
      token,
      refreshToken,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        phone: user.phone,
        profilePhoto: user.profilePhoto,
        clinicId: user.clinicId || null,
        locationCaptured: user.locationCaptured || false,
        loginLocation: user.loginLocation || null
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.post('/admin/login', loginLimiter, async (req, res) => {
  try {
    const authenticatedAt = new Date();
    const { email, password } = req.body;
    const aiSecurityService = require('../services/aiSecurityService');
    const ipAddress = req.ip || req.headers['x-forwarded-for'];
    const userAgent = req.headers['user-agent'];

    if (!validEmail(email) || typeof password !== 'string' || !password || Buffer.byteLength(password) > 72) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const userCheck = await User.findOne({ email: email.trim().toLowerCase(), role: 'admin' }).select('+password');
    if (userCheck && userCheck.isActive === false) {
      console.log(`🚫 Admin login blocked: Account suspended - ${email}`);
      return res.status(403).json({
        message: 'Your admin account has been suspended',
        reason: userCheck.suspendReason || 'Contact system administrator',
        suspended: true
      });
    }

    const user = userCheck && userCheck.isActive !== false ? userCheck : null;
    if (!user) {
      console.log(`❌ Admin login failed: User not found or inactive - ${email}`);
      await aiSecurityService.trackFailedLogin(email, ipAddress, userAgent);
      return res.status(400).json({ message: 'Invalid admin credentials' });
    }

    const isMatch = Boolean(user.password) && await bcrypt.compare(password, user.password);
    if (!isMatch) {
      await aiSecurityService.trackFailedLogin(email, ipAddress, userAgent);
      return res.status(400).json({ message: 'Invalid admin credentials' });
    }

    const { token, refreshToken } = await createSession(
      { userId: user._id, role: user.role, clinicId: null },
      authenticatedAt
    );

    const loginTime = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
    const adminEmailAddr = process.env.ADMIN_EMAIL || user.email;

    setImmediate(async () => {
      try {
        const nodemailer = require('nodemailer');
        const transporter = nodemailer.createTransport({
          service: 'gmail',
          auth: {
            user: process.env.EMAIL_USER,
            pass: process.env.EMAIL_PASS,
          },
        });

        transporter.sendMail({
          from: `"HealthSync Pro Security" <${process.env.EMAIL_USER}>`,
          to: adminEmailAddr,
          subject: '🔐 Admin Login Alert - HealthSync Pro',
          html: `
          <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #f8fafc; padding: 20px;">
            <div style="background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%); padding: 30px; border-radius: 12px 12px 0 0; text-align: center;">
  // Old implementation - keeping for reference
              <h1 style="color: white; margin: 0; font-size: 24px;">🔐 Admin Login Alert</h1>
            </div>
            <div style="background: white; padding: 30px; border-radius: 0 0 12px 12px; box-shadow: 0 4px 20px rgba(0,0,0,0.1);">
              <div style="background: #fef3c7; border-left: 4px solid #f59e0b; padding: 15px; margin-bottom: 20px; border-radius: 4px;">
                <strong style="color: #92400e;">⚠️ Security Notice</strong>
                <p style="margin: 5px 0 0 0; color: #78350f;">A successful admin login was detected on your HealthSync Pro account.</p>
              </div>
              
              <h3 style="color: #1e293b; margin-bottom: 15px;">Login Details:</h3>
              <table style="width: 100%; border-collapse: collapse;">
               <tr style="border-bottom: 1px solid #e2e8f0;">
                  <td style="padding: 12px 0; color: #64748b; width: 40%;">👤 Admin Name</td>
                  <td style="padding: 12px 0; color: #1e293b; font-weight: 600;">${user.name}</td>
                </tr>
               <tr style="border-bottom: 1px solid #e2e8f0;">
                  <td style="padding: 12px 0; color: #64748b;">📧 Email</td>
                  <td style="padding: 12px 0; color: #1e293b; font-weight: 600;">${user.email}</td>
                </tr>
                <tr style="border-bottom: 1px solid #e2e8f0;">
                 <td style="padding: 12px 0; color: #64748b;">🕐 Login Time</td>
                  <td style="padding: 12px 0; color: #1e293b; font-weight: 600;">${loginTime}</td>
                </tr>
                <tr style="border-bottom: 1px solid #e2e8f0;">
                  <td style="padding: 12px 0; color: #64748b;">🌐 IP Address</td>
                  <td style="padding: 12px 0; color: #1e293b; font-weight: 600;">${ipAddress || 'Unknown'}</td>
                </tr>
                <tr>
                 <td style="padding: 12px 0; color: #64748b;">💻 Device</td>
                  <td style="padding: 12px 0; color: #1e293b; font-size: 12px;">${userAgent ? userAgent.substring(0, 80) + '...' : 'Unknown'}</td>
                </tr>
              </table>
              
             <div style="margin-top: 25px; padding: 15px; background: #f1f5f9; border-radius: 8px;">
                <p style="margin: 0; color: #475569; font-size: 14px;">
                  <strong>🛡️ If this wasn't you:</strong> Please secure your account immediately by changing your password and reviewing recent activity.
                </p>
              </div>
            </div>
            <div style="text-align: center; padding: 20px; color: #94a3b8; font-size: 12px;">
              <p>© ${new Date().getFullYear()} HealthSync Pro. All rights reserved.</p>
             <p>This is an automated security notification.</p>
            </div>
         </div>
        `,
          text: `Admin Login Alert\n\nA successful admin login was detected.\n\nAdmin: ${user.name}\nEmail: ${user.email}\nTime: ${loginTime}\nIP: ${ipAddress || 'Unknown'}\n\nIf this wasn't you, please secure your account immediately.`
        }).then(() => {
          console.log(`📧 Admin login notification sent to ${adminEmailAddr}`);
        }).catch((emailError) => {
          console.error('Failed to send admin login email:', emailError.message);
        });
      } catch (emailError) {
        console.error('Failed to send admin login email:', emailError.message);
      }
    });

    res.json({
      token,
      refreshToken,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        profilePhoto: user.profilePhoto
      }
    });
  } catch (error) {
    console.error('Admin login error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.post('/clinic/login', loginLimiter, async (req, res) => {
  try {
    const authenticatedAt = new Date();
    const { email, password } = req.body;

    if (!validEmail(email) || typeof password !== 'string' || !password || Buffer.byteLength(password) > 72) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const normalizedEmail = email.toLowerCase().trim();

    const anyUser = await User.findOne({
      email: normalizedEmail,
      role: { $in: ['receptionist', 'clinic'] }
    });

    if (!anyUser) {
      const otherUser = await User.findOne({ email: normalizedEmail });
      if (otherUser) {
        console.log(`⚠️ Login attempt with non-staff email: ${normalizedEmail} (role: ${otherUser.role})`);
        return res.status(400).json({
          message: 'This email is not registered as a staff account. If you registered as a patient, please use the patient login instead.',
          wrongRole: true
        });
      }

      return res.status(400).json({
        message: 'No staff account found with this email. Please register first or check your email address.',
        notFound: true
      });
    }

    if (anyUser && anyUser.approvalStatus === 'pending') {
      console.log(`⏳ Receptionist login blocked: Pending approval - ${normalizedEmail}`);
      return res.status(403).json({
        message: 'Your account is pending admin approval. You will receive a confirmation email within 24–48 hours.',
        pending: true
      });
    }

    if (anyUser && anyUser.approvalStatus === 'rejected') {
      console.log(`❌ Receptionist login blocked: Rejected - ${normalizedEmail}`);
      return res.status(403).json({
        message: 'Your account registration was rejected. Please contact admin at support@healthsyncpro.in for assistance.',
        rejected: true
      });
    }

    const userCheck = await User.findOne({
      email: normalizedEmail,
      role: { $in: ['receptionist', 'clinic'] },
      approvalStatus: 'approved'
    }).select('+password');
    if (userCheck && userCheck.isActive === false) {
      console.log(`🚫 Receptionist login blocked: Account suspended - ${normalizedEmail}`);
      return res.status(403).json({
        message: 'Your account has been suspended',
        reason: userCheck.suspendReason || 'Contact admin for more information',
        suspended: true
      });
    }

    const user = userCheck && userCheck.isActive !== false ? userCheck : null;

    if (!user) {
      return res.status(400).json({ message: 'No approved staff account found with this email. Please contact admin.' });
    }

    const isMatch = Boolean(user.password) && await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: 'Invalid receptionist credentials' });
    }

    const { token, refreshToken } = await createSession(
      { userId: user._id, role: user.role, clinicId: user.clinicId || null },
      authenticatedAt
    );

    res.json({
      token,
      refreshToken,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        phone: user.phone,
        clinicId: user.clinicId,
        clinicName: user.clinicName,
        approvalStatus: user.approvalStatus,
        profilePhoto: user.profilePhoto,
        assignedDoctorId: user.assignedDoctorId || null,
        department: user.department || null,
        emrPlan: user.emrPlan || 'basic'
      }
    });
  } catch (error) {
    console.error('Receptionist login error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});




router.post('/receptionist/register', registrationLimiter, async (req, res) => {
  try {
    const { name, email, password, phone, clinicName, clinicId, proof } = req.body;
    if (typeof name !== 'string' || !name.trim() || !validEmail(email) || !validPassword(password) || !clinicName) {
      return res.status(400).json({ message: 'Name, email, password, and clinic name are required' });
    }

    let requestedClinic = null;
    if (clinicId) {
      if (typeof clinicId !== 'string' || !/^[a-f\d]{24}$/i.test(clinicId)) {
        return res.status(400).json({ message: 'Select a valid clinic' });
      }
      requestedClinic = await require('../models/Clinic').findOne({ _id: clinicId, isActive: true });
      if (!requestedClinic) return res.status(400).json({ message: 'Select an active clinic' });
    }
    if (!await consume(email, 'staff-registration', proof)) {
      return res.status(400).json({
        message: 'Email verification is required. Please verify your email with OTP first.',
        requiresOTP: true
      });
    }

    const normalizedEmail = email.toLowerCase().trim();

    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {

      if (['receptionist', 'clinic'].includes(existingUser.role) && existingUser.approvalStatus === 'pending') {
        return res.status(400).json({
          message: 'Your registration is already submitted and pending admin approval. Please wait 24–48 hours for confirmation email.',
          pending: true
        });
      }

      if (['receptionist', 'clinic'].includes(existingUser.role) && existingUser.approvalStatus === 'rejected') {
        return res.status(400).json({
          message: 'Your previous registration was rejected. Please contact admin at support@healthsyncpro.in for assistance.',
          rejected: true
        });
      }

      if (['receptionist', 'clinic'].includes(existingUser.role) && existingUser.approvalStatus === 'approved') {
        return res.status(400).json({
          message: 'An account with this email already exists and is active. Please use the Sign In option instead.',
          alreadyActive: true
        });
      }

      return res.status(400).json({ message: 'This email is already registered. Please use a different email or sign in.' });
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    const user = new User({
      name,
      email: normalizedEmail,
      password: hashedPassword,
      phone: phone || '',
      role: 'receptionist',
      approvalStatus: 'pending',
      emailVerified: true,
      clinicName: requestedClinic?.name || clinicName,
      clinicId: requestedClinic?._id || null,

      termsAccepted: true,
      termsAcceptedAt: new Date(),
      privacyPolicyAccepted: true,
      privacyPolicyAcceptedAt: new Date()
    });

    try {
      await user.save();
    } catch (saveError) {
      console.error('Error saving user:', saveError);

      if (saveError.name === 'ValidationError') {
        // TODO: Optimize this loop for large datasets
        const errors = Object.values(saveError.errors).map(err => err.message);
        return res.status(400).json({ message: errors.join(', ') });
      }
      if (saveError.code === 11000) {
        return res.status(400).json({ message: 'Email already exists' });
      }
      throw saveError;
    }

    res.status(201).json({
      message: 'Receptionist registration submitted successfully. Please wait for admin approval.',
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        approvalStatus: user.approvalStatus,
        clinicName: user.clinicName
      }
    });
  } catch (error) {
    console.error('Receptionist registration error:', error);

    if (error.name === 'ValidationError') {
      const errors = Object.values(error.errors).map(err => err.message);
      return res.status(400).json({ message: errors.join(', ') });
    }

    if (error.code === 11000) {
      return res.status(400).json({ message: 'Email already exists' });
    }

    res.status(500).json({
      message: 'Server error',
      details: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
});

router.post('/forgot-password', otpLimiter, async (req, res) => {
  try {
    const { email } = req.body;

    if (!validEmail(email)) {
      return res.status(400).json({
        success: false,
        message: 'Email is required'
      });
    }

    const normalizedEmail = email.toLowerCase().trim();

    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {

      return res.status(200).json({
        success: true,
        message: 'If an account exists with this email, a password reset code has been sent.'
      });
    }

    const { sendOTP } = require('../services/emailService');

    await sendOTP(normalizedEmail, 'password-reset');


    res.status(200).json({
      success: true,
      message: 'If an account exists with this email, a password reset code has been sent.',

    });

  } catch (error) {
    console.error('❌ Forgot password error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to process password reset request'
    });
  }
});

router.post('/clinic/reset-password', otpLimiter, changePassword(User, 'clinic-password-reset', ['clinic', 'receptionist']));


router.post('/reset-password', otpLimiter, changePassword(User, 'password-reset', ['patient']));


router.post('/doctor/login', loginLimiter, async (req, res) => {
  try {
    const authenticatedAt = new Date();
    const { email, password } = req.body;
    const aiSecurityService = require('../services/aiSecurityService');
    const ipAddress = req.ip || req.headers['x-forwarded-for'];
    const userAgent = req.headers['user-agent'];

    if (!validEmail(email) || typeof password !== 'string' || !password || Buffer.byteLength(password) > 72) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const doctorCheck = await Doctor.findOne({ email: normalizedEmail }).select('+password')
      .populate('clinicId', 'name address city phone');

    if (doctorCheck && doctorCheck.isActive === false) {
      console.log(`🚫 Doctor login blocked: Account suspended - ${normalizedEmail}`);
      return res.status(403).json({
        message: 'Your account has been suspended',
        reason: doctorCheck.suspendReason || 'Contact admin for more information',
        suspended: true
      });
    }

    const doctor = doctorCheck && doctorCheck.isActive ? doctorCheck : null;

    if (!doctor) {
      await aiSecurityService.trackFailedLogin(normalizedEmail, ipAddress, userAgent);
      return res.status(400).json({ message: 'Invalid credentials or doctor not found' });
    }

    if (doctor.approvalStatus === 'pending') {
      return res.status(403).json({
        message: 'Your account is pending admin approval. Please wait for confirmation.',
        status: 'pending'
      });
    }

    if (doctor.approvalStatus === 'rejected') {
      return res.status(403).json({
        message: 'Your account has been rejected. Please contact admin.',
        status: 'rejected',
        reason: doctor.rejectionReason
      });
    }

    if (!doctor.password) {
      return res.status(400).json({
        message: 'Please set up your password first',
        needsPasswordSetup: true,
        doctorEmail: doctor.email
      });
    }

    const isMatch = await bcrypt.compare(password, doctor.password);
    if (!isMatch) {
      await aiSecurityService.trackFailedLogin(normalizedEmail, ipAddress, userAgent);
      return res.status(400).json({ message: 'Invalid credentials' });
    }

    doctor.lastLogin = new Date();
    await doctor.save();
    const { token, refreshToken } = await createSession(
      { doctorId: doctor._id, role: 'doctor', clinicId: doctor.clinicId || null },
      authenticatedAt
    );

    res.json({
      token,
      refreshToken,
      doctor: {
        id: doctor._id,
        name: doctor.name,
        email: doctor.email,
        phone: doctor.phone,
        specialization: doctor.specialization,
        clinicId: doctor.clinicId,
        profilePhoto: doctor.profilePhoto,
        qualification: doctor.qualification,
        experience: doctor.experience
      }
    });
  } catch (error) {
    console.error('Doctor login error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

router.post('/doctor/setup-password', otpLimiter, changePassword(Doctor, 'doctor-password-reset', null, true));


router.post('/doctor/reset-password', otpLimiter, changePassword(Doctor, 'doctor-password-reset'));


router.post('/doctor/forgot-password', otpLimiter, async (req, res) => {
  try {
    const { email } = req.body;

    if (!validEmail(email)) {
      return res.status(400).json({ success: false, message: 'Valid email is required' });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const doctor = await Doctor.findOne({ email: normalizedEmail });
    if (!doctor) {
      return res.status(404).json({ success: false, message: 'No doctor account found with this email' });
    }

    const { sendOTP } = require('../services/emailService');
    await sendOTP(normalizedEmail, 'doctor-password-reset');


    res.status(200).json({
      success: true,
      message: 'OTP sent to your email'
    });

  } catch (error) {
    console.error('❌ Doctor forgot password error:', error);
    res.status(500).json({ success: false, message: 'Failed to send OTP' });
  }
});

router.post('/doctor/verify-reset-otp', otpLimiter, async (req, res) => {
  try {
    const { email, otp } = req.body;

    if (!validEmail(email) || !otp) {
      return res.status(400).json({ success: false, message: 'Email and OTP are required' });
    }

    const normalizedEmail = email.toLowerCase().trim();

    const { verifyOTP } = require('../services/emailService');
    const verification = await verifyOTP(normalizedEmail, otp, 'doctor-password-reset');

    if (!verification.success) {
      return res.status(400).json({ success: false, message: verification.message });
    }


    res.status(200).json({
      success: true,
      message: 'OTP verified successfully',
      proof: verification.proof
    });

  } catch (error) {
    console.error('❌ Doctor verify reset OTP error:', error);
    res.status(500).json({ success: false, message: 'Failed to verify OTP' });
  }
});




const DEFAULT_GOOGLE_SIGNIN_CLIENT_IDS = [
  '850851668814-u5ush3p2ue4tt0jginltngstejv1im8c.apps.googleusercontent.com',
  '703204659246-q2jpikuoqkjsmsvbsrtfp3bcoush4h3r.apps.googleusercontent.com',
  '703204659246-903fiib6d06eltj9qo7atppq816d0iok.apps.googleusercontent.com',
  '165217048978-tjpm8njugsfjaskboiietqm0pne1el43.apps.googleusercontent.com'
];

function getAllowedGoogleClientIds() {
  const configured = [
    process.env.GOOGLE_SIGNIN_CLIENT_ID,
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_WEB_CLIENT_ID,
    process.env.GOOGLE_ANDROID_CLIENT_ID,
    ...(process.env.GOOGLE_SIGNIN_ALLOWED_CLIENT_IDS || '').split(',')
  ]
    .map((id) => (typeof id === 'string' ? id.trim() : ''))
    .filter(Boolean);

  return [...new Set([...configured, ...DEFAULT_GOOGLE_SIGNIN_CLIENT_IDS])];
}

async function verifiedGoogleProfile(req, res) {
  const { idToken, accessToken } = req.body;
  const allowedClientIds = getAllowedGoogleClientIds();
  const primaryClientId = allowedClientIds[0];
  if (!primaryClientId) {
    res.status(503).json({ message: 'Google sign-in is temporarily unavailable' });
    return null;
  }
  try {
    const client = new OAuth2Client(primaryClientId);
    let profile;
    if (typeof idToken === 'string' && idToken) {
      profile = (await client.verifyIdToken({ idToken, audience: allowedClientIds })).getPayload();
    } else if (typeof accessToken === 'string' && accessToken) {
      const info = await client.getTokenInfo(accessToken);
      const tokenAud = info.aud || info.azp;
      if (!allowedClientIds.includes(tokenAud) || (info.expiry_date && info.expiry_date <= Date.now())) {
        throw new Error('Invalid audience or expiration');
      }
      const response = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(10000)
      });
      if (!response.ok) throw new Error('Google identity lookup failed');
      profile = await response.json();
      if (info.sub && profile.sub !== info.sub) throw new Error('Identity mismatch');
    }
    if (profile?.email_verified === true && validEmail(profile.email) && profile.sub) return profile;
  } catch (error) {
    console.warn('Google credential verification failed', error.name, error.message);
  }
  res.status(401).json({ message: 'A valid Google credential with verified email is required' });
  return null;
}

function googleStaffLogin(Model, roles, responseKey) {
  return async (req, res) => {
    try {
      const authenticatedAt = new Date();
      const profile = await verifiedGoogleProfile(req, res);
      if (!profile) return;
      const email = profile.email.toLowerCase().trim();
      // The existing staff Google ID links were written by an unverified flow.
      // Require Google to be authoritative for the account email on each sign-in.
      if (!email.endsWith('@gmail.com') && !profile.hd) {
        return res.status(401).json({ message: 'Use your HealthSync password for this email address' });
      }
      const query = roles ? { email, role: { $in: roles } } : { email };
      const account = await Model.findOne(query);
      if (!account || account.isActive === false || account.approvalStatus !== 'approved') {
        return res.status(403).json({ message: 'An approved, active account is required' });
      }
      const identity = roles ? { userId: account._id, role: account.role }
        : { doctorId: account._id, role: 'doctor' };
      const credentials = await createSession(identity, authenticatedAt);
      return res.json({
        ...credentials,
        [responseKey]: {
          id: account._id, name: account.name, email: account.email, role: identity.role,
          clinicId: account.clinicId, profilePhoto: account.profilePhoto, phone: account.phone,
          specialization: account.specialization, qualification: account.qualification,
          experience: account.experience
        }
      });
    } catch (error) {
      console.error('Staff Google sign-in failed', error.name);
      return res.status(500).json({ message: 'Google sign-in failed' });
    }
  };
}

router.post('/doctor/google-signin', loginLimiter, googleStaffLogin(Doctor, null, 'doctor'));
router.post('/clinic/google-signin', loginLimiter, googleStaffLogin(User, ['receptionist', 'clinic'], 'user'));

function isGoogleAuthoritative(normalizedEmail, googleProfile) {
  return normalizedEmail.endsWith('@gmail.com') || Boolean(googleProfile?.hd);
}

function buildPatientAuthPayload(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    phone: user.phone || '',
    profilePhoto: user.profilePhoto || null,
    clinicId: user.clinicId || null,
    googleId: user.googleId || null,
    authProvider: user.authProvider || 'local',
    locationCaptured: Boolean(user.locationCaptured),
    termsAccepted: Boolean(user.termsAccepted),
    privacyPolicyAccepted: Boolean(user.privacyPolicyAccepted),
    profileCompleted: !isGooglePatientProfileIncomplete(user)
  };
}

async function resolveExistingGooglePatient(googleProfile, googleId, normalizedEmail, profilePhoto) {
  // 1. Primary lookup by immutable Google subject identifier (sub)
  let user = await User.findOne({ googleId });

  if (user) {
    if (user.role !== 'patient') {
      return {
        errorStatus: 403,
        errorBody: {
          message: 'This email is registered to a staff or administrator account. Please sign in through the appropriate portal.',
          code: 'ROLE_PORTAL_MISMATCH'
        }
      };
    }

    if (user.isActive === false) {
      return {
        errorStatus: 403,
        errorBody: {
          message: 'Your account has been suspended',
          reason: user.suspendReason || 'Contact admin for more information',
          suspended: true
        }
      };
    }

    if (profilePhoto && !user.profilePhoto) {
      user.profilePhoto = profilePhoto;
    }
    user.lastLogin = new Date();
    await user.save();
    return { user };
  }

  // 2. Check if an account already exists with this email address.
  // Never automatically link existing password-based accounts solely on matching email.
  const existingByEmail = await User.findOne({ email: normalizedEmail });
  if (!existingByEmail) {
    return { user: null };
  }

  if (existingByEmail.role !== 'patient') {
    return {
      errorStatus: 403,
      errorBody: {
        message: 'This email is registered to a staff or administrator account. Please sign in through the appropriate portal.',
        code: 'ROLE_PORTAL_MISMATCH'
      }
    };
  }

  if (existingByEmail.isActive === false) {
    return {
      errorStatus: 403,
      errorBody: {
        message: 'Your account has been suspended',
        reason: existingByEmail.suspendReason || 'Contact admin for more information',
        suspended: true
      }
    };
  }

  if (existingByEmail.googleId && existingByEmail.googleId !== googleId) {
    return {
      errorStatus: 401,
      errorBody: {
        message: 'Google account does not match the linked identity',
        code: 'GOOGLE_IDENTITY_MISMATCH'
      }
    };
  }

  return {
    errorStatus: 409,
    errorBody: {
      code: 'ACCOUNT_LINK_VERIFICATION_REQUIRED',
      requiresAccountLinking: true,
      authoritativeGoogleEmail: isGoogleAuthoritative(normalizedEmail, googleProfile),
      message: 'An account with this email already exists. Please sign in with your password or verify ownership to link Google Sign-In.'
    }
  };
}

async function awardWelcomePointsOnce(userId) {
  try {
    const existingLoyalty = await LoyaltyPoints.findOne({ userId }).lean();
    if (existingLoyalty) return;

    const loyalty = new LoyaltyPoints({ userId });
    loyalty.addPoints(100, 'earned', 'Welcome bonus: 100 points for signing up with Google!', userId);
    await loyalty.save();
    console.log(`🎁 Awarded 100 signup bonus points to new Google user ${userId}`);
  } catch (loyaltyError) {
    if (loyaltyError?.code !== 11000) {
      console.error('Non-critical loyalty account error during Google signup:', loyaltyError?.message || loyaltyError);
    }
  }
}

async function handleGooglePatientAuth(req, res) {
  try {
    const authenticatedAt = new Date();
    const googleProfile = await verifiedGoogleProfile(req, res);
    if (!googleProfile) return;

    const normalizedEmail = googleProfile.email.toLowerCase().trim();
    const googleId = String(googleProfile.sub).trim();
    const rawName = typeof googleProfile.name === 'string' ? googleProfile.name.trim() : '';
    const name = rawName || normalizedEmail.split('@')[0] || 'HealthSync Patient';
    const profilePhoto = typeof googleProfile.picture === 'string' && googleProfile.picture.trim()
      ? googleProfile.picture.trim()
      : null;

    let isNewUser = false;
    const lookup = await resolveExistingGooglePatient(googleProfile, googleId, normalizedEmail, profilePhoto);
    if (lookup.errorStatus) {
      return res.status(lookup.errorStatus).json(lookup.errorBody);
    }

    let user = lookup.user;

    if (!user) {
      const randomPassword = randomBytes(32).toString('hex');
      const hashedPassword = await bcrypt.hash(randomPassword, 10);

      const candidateUser = new User({
        name,
        email: normalizedEmail,
        password: hashedPassword,
        googleId,
        authProvider: 'google',
        profilePhoto,
        role: 'patient',
        isActive: true,
        approvalStatus: 'approved',
        registrationType: 'online',
        termsAccepted: false,
        privacyPolicyAccepted: false,
        profileCompleted: false,
        lastLogin: new Date()
      });

      try {
        await candidateUser.save();
        user = candidateUser;
        isNewUser = true;
      } catch (saveError) {
        if (saveError?.code === 11000) {
          // Concurrent request created the account first; safely load it if same googleId without duplicating bonuses.
          const retryLookup = await resolveExistingGooglePatient(googleProfile, googleId, normalizedEmail, profilePhoto);
          if (retryLookup.errorStatus) {
            return res.status(retryLookup.errorStatus).json(retryLookup.errorBody);
          }
          if (retryLookup.user) {
            user = retryLookup.user;
            isNewUser = false;
          } else {
            return res.status(409).json({
              message: 'An account with this email already exists. Please try signing in again.',
              code: 'ACCOUNT_CONFLICT'
            });
          }
        } else if (saveError?.name === 'ValidationError') {
          const messages = Object.values(saveError.errors || {}).map((e) => e.message).filter(Boolean);
          return res.status(400).json({
            message: messages.join(', ') || 'Unable to create patient account from Google profile.',
            code: 'VALIDATION_ERROR'
          });
        } else {
          throw saveError;
        }
      }

      if (isNewUser && user) {
        await awardWelcomePointsOnce(user._id);
      }
    }

    const { token, refreshToken } = await createSession(
      { userId: user._id, role: 'patient', clinicId: user.clinicId || null },
      authenticatedAt
    );

    console.log(`✅ Google patient auth (${isNewUser ? 'new_user' : 'existing_user'}) role=${user.role}`);

    const userPayload = buildPatientAuthPayload(user);
    return res.status(isNewUser ? 201 : 200).json({
      token,
      refreshToken,
      isNewUser,
      needsProfileCompletion: isGooglePatientProfileIncomplete(user),
      user: userPayload
    });
  } catch (error) {
    console.error('Google sign-in error:', error?.name || 'Error', error?.message || '');
    return res.status(500).json({ message: 'Server error' });
  }
}

router.post('/google-signin', loginLimiter, handleGooglePatientAuth);
router.post('/google', loginLimiter, handleGooglePatientAuth);

router.post('/google-link/send-otp', otpLimiter, async (req, res) => {
  try {
    const googleProfile = await verifiedGoogleProfile(req, res);
    if (!googleProfile) return;

    const normalizedEmail = googleProfile.email.toLowerCase().trim();
    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      return res.status(404).json({ success: false, message: 'No existing account found for this email' });
    }
    if (user.role !== 'patient') {
      return res.status(403).json({ success: false, code: 'ROLE_PORTAL_MISMATCH', message: 'Use your portal login for staff or admin accounts' });
    }
    if (user.isActive === false) {
      return res.status(403).json({ success: false, message: 'Your account has been suspended', suspended: true });
    }
    if (user.googleId && user.googleId !== String(googleProfile.sub).trim()) {
      return res.status(401).json({ success: false, code: 'GOOGLE_IDENTITY_MISMATCH', message: 'Google account does not match the linked identity' });
    }

    const { sendOTP } = require('../services/emailService');
    await sendOTP(normalizedEmail, 'google-link');
    return res.json({ success: true, message: 'Verification code sent to your email address.' });
  } catch (error) {
    console.error('Google link send-otp error:', error?.name || 'Error');
    return res.status(503).json({ success: false, message: 'Unable to send verification code right now.' });
  }
});

router.post('/google-link/verify-otp', otpLimiter, async (req, res) => {
  try {
    const { email, otp } = req.body;
    if (!validEmail(email) || !otp) {
      return res.status(400).json({ success: false, message: 'Email and verification code are required' });
    }
    const { verifyOTP } = require('../services/emailService');
    const verification = await verifyOTP(email.toLowerCase().trim(), otp, 'google-link');
    if (!verification.success) {
      return res.status(400).json({ success: false, message: verification.message });
    }
    return res.json({ success: true, verified: true, proof: verification.proof });
  } catch (error) {
    console.error('Google link verify-otp error:', error?.name || 'Error');
    return res.status(500).json({ success: false, message: 'Failed to verify code' });
  }
});

router.post('/google-link', loginLimiter, async (req, res) => {
  try {
    const authenticatedAt = new Date();
    const googleProfile = await verifiedGoogleProfile(req, res);
    if (!googleProfile) return;

    const normalizedEmail = googleProfile.email.toLowerCase().trim();
    const googleId = String(googleProfile.sub).trim();
    const profilePhoto = typeof googleProfile.picture === 'string' && googleProfile.picture.trim()
      ? googleProfile.picture.trim()
      : null;

    const user = await User.findOne({ email: normalizedEmail }).select('+password');
    if (!user) {
      return res.status(404).json({ message: 'No existing account found for this email' });
    }
    if (user.role !== 'patient') {
      return res.status(403).json({
        message: 'This email is registered to a staff or administrator account. Please sign in through the appropriate portal.',
        code: 'ROLE_PORTAL_MISMATCH'
      });
    }
    if (user.isActive === false) {
      return res.status(403).json({
        message: 'Your account has been suspended',
        reason: user.suspendReason || 'Contact admin for more information',
        suspended: true
      });
    }
    if (user.googleId && user.googleId !== googleId) {
      return res.status(401).json({
        message: 'Google account does not match the linked identity',
        code: 'GOOGLE_IDENTITY_MISMATCH'
      });
    }

    const { password, proof } = req.body || {};
    const passwordProvided = typeof password === 'string' && password.length > 0 && Buffer.byteLength(password) <= 72;
    const hasValidPassword = passwordProvided && Boolean(user.password) && await bcrypt.compare(password, user.password);
    const hasValidOtpProof = typeof proof === 'string' && proof.length > 0 && await consume(normalizedEmail, 'google-link', proof);

    const authoritative = isGoogleAuthoritative(normalizedEmail, googleProfile);
    // Require explicit account ownership verification for all password-based accounts.
    // For third-party domains where Google is not authoritative, verify existing account password or email OTP proof.
    if (!hasValidPassword && !hasValidOtpProof) {
      return res.status(401).json({
        code: 'ACCOUNT_OWNERSHIP_VERIFICATION_FAILED',
        authoritativeGoogleEmail: authoritative,
        message: authoritative
          ? 'Please enter your current HealthSync password or verify your email code to link Google Sign-In.'
          : 'For non-Gmail email addresses, please verify your HealthSync password or email ownership code before linking Google Sign-In.'
      });
    }

    if (!user.googleId) {
      user.googleId = googleId;
    }
    if (profilePhoto && !user.profilePhoto) {
      user.profilePhoto = profilePhoto;
    }
    user.lastLogin = new Date();
    await user.save();

    const { token, refreshToken } = await createSession(
      { userId: user._id, role: 'patient', clinicId: user.clinicId || null },
      authenticatedAt
    );

    const userPayload = buildPatientAuthPayload(user);
    return res.status(200).json({
      token,
      refreshToken,
      linked: true,
      isNewUser: false,
      needsProfileCompletion: isGooglePatientProfileIncomplete(user),
      user: userPayload
    });
  } catch (error) {
    console.error('Google account link error:', error?.name || 'Error');
    return res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;
