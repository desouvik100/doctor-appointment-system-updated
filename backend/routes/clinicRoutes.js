const express = require('express');
const Clinic = require('../models/Clinic');
const Doctor = require('../models/Doctor');
const { verifyTokenWithRole } = require('../middleware/auth');
const cacheService = require('../services/cacheService');
const router = express.Router();

router.get('/', async (req, res) => {
  try {
    const clinics = await Clinic.find({ isActive: true }).sort({ name: 1 });
    res.json(clinics);
  } catch (error) {
    console.error('Error fetching clinics:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.get('/admin/pending', verifyTokenWithRole(['admin']), async (req, res) => {
  try {
    const pendingClinics = await Clinic.find({ approvalStatus: 'pending' })
      .sort({ createdAt: -1 });
    res.json(pendingClinics);
  } catch (error) {
    console.error('Error fetching pending clinics:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.get('/nearby/:lat/:lng', async (req, res) => {
  try {
    const { lat, lng } = req.params;
    const { maxDistance = 10 } = req.query;

    const clinics = await Clinic.findNearby(
      parseFloat(lat),
      parseFloat(lng),
      parseFloat(maxDistance)
    );

    res.json(clinics);
  } catch (error) {
    console.error('Error finding nearby clinics:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const clinic = await Clinic.findById(req.params.id);

    if (!clinic) {
      return res.status(404).json({ message: 'Clinic not found' });
    }

    res.json(clinic);
  } catch (error) {
    console.error('Error fetching clinic:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.get('/:id/doctors', async (req, res) => {
  try {
    const clinic = await Clinic.findById(req.params.id);

    if (!clinic) {
      return res.status(404).json({ message: 'Clinic not found' });
    }

    const doctors = await Doctor.find({
      clinicId: req.params.id,
      isActive: true,
      approvalStatus: 'approved'
    })
      .select('-password -__v')
      .sort({ name: 1 });

    res.json({
      clinic,
      doctors
    });
  } catch (error) {
    console.error('Error fetching clinic with doctors:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.post('/', verifyTokenWithRole(['admin']), async (req, res) => {
  try {
    const {
      name,
      type,
      address,
      addressLine2,
      landmark,
      city,
      state,
      country,
      pincode,
      latitude,
      longitude,
      googleMapsUrl,
      placeId,
      phone,
      alternatePhone,
      email,
      website,
      description,
      facilities,
      specializations,
      operatingHours,
      logoUrl,
      images
    } = req.body;

    const existingClinic = await Clinic.findOne({ name, city });
    if (existingClinic) {
      return res.status(400).json({ message: 'Clinic with this name already exists in this city' });
    }

    const clinic = new Clinic({
      name,
      type: type || 'clinic',
      address,
      addressLine2,
      landmark,
      city,
      state,
      country: country || 'India',
      pincode,
      phone,
      alternatePhone,
      email,
      website,
      description,
      facilities: facilities || [],
      specializations: specializations || [],
      operatingHours,
      logoUrl,
      images: images || [],
      googleMapsUrl,
      placeId
    });

    if (latitude && longitude) {
      clinic.setCoordinates(parseFloat(latitude), parseFloat(longitude));
    }

    await clinic.save();
    await cacheService.clearPattern('doctors:list:*');
    res.status(201).json(clinic);
  } catch (error) {
    console.error('Error creating clinic:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.put('/:id', verifyTokenWithRole(['admin', 'receptionist', 'clinic_staff']), async (req, res) => {
  try {
    if (req.user.role !== 'admin' && String(req.user.clinicId || '') !== String(req.params.id)) {
      return res.status(403).json({ message: 'Access denied: you can only update your own clinic' });
    }

    const { latitude, longitude } = req.body;
    const allowedFields = [
      'name', 'type', 'address', 'addressLine2', 'landmark', 'city', 'state', 'country',
      'pincode', 'phone', 'alternatePhone', 'email', 'website', 'description',
      'facilities', 'specializations', 'operatingHours', 'logoUrl', 'images',
      'googleMapsUrl', 'placeId'
    ];
    if (req.user.role === 'admin') {
      allowedFields.push('isActive', 'approvalStatus', 'isVerified');
    }

    const clinic = await Clinic.findById(req.params.id);
    if (!clinic) {
      return res.status(404).json({ message: 'Clinic not found' });
    }

    for (const key of allowedFields) {
      if (Object.hasOwn(req.body, key)) {
        clinic[key] = req.body[key];
      }
    }

    if (latitude !== undefined && longitude !== undefined) {
      clinic.setCoordinates(parseFloat(latitude), parseFloat(longitude));
    }

    await clinic.save();
    await cacheService.clearPattern('doctors:list:*');
    res.json(clinic);
  } catch (error) {
    console.error('Error updating clinic:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.delete('/:id', verifyTokenWithRole(['admin']), async (req, res) => {
  try {
    const clinic = await Clinic.findByIdAndUpdate(
      req.params.id,
      { isActive: false },
      { new: true }
    );

    if (!clinic) {
      return res.status(404).json({ message: 'Clinic not found' });
    }

    await Doctor.updateMany(
      { clinicId: req.params.id },
      { isActive: false }
    );
    await cacheService.clearPattern('doctors:list:*');

    res.json({ message: 'Clinic and associated doctors deactivated successfully' });
  } catch (error) {
    console.error('Error deleting clinic:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.put('/:id/approve', verifyTokenWithRole(['admin']), async (req, res) => {
  try {
    const clinic = await Clinic.findByIdAndUpdate(
      req.params.id,
      {
        approvalStatus: 'approved',
        approvedBy: req.user.id || req.body?.adminId,
        approvedAt: new Date(),
        isVerified: true
      },
      { new: true }
    );

    if (!clinic) {
      return res.status(404).json({ message: 'Clinic not found' });
    }

    await cacheService.clearPattern('doctors:list:*');

    res.json({
      message: 'Clinic approved successfully',
      clinic
    });
  } catch (error) {
    console.error('Error approving clinic:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.put('/:id/reject', verifyTokenWithRole(['admin']), async (req, res) => {
  try {
    const { reason } = req.body;

    const clinic = await Clinic.findByIdAndUpdate(
      req.params.id,
      {
        approvalStatus: 'rejected',
        rejectionReason: reason
      },
      { new: true }
    );

    if (!clinic) {
      return res.status(404).json({ message: 'Clinic not found' });
    }

    await cacheService.clearPattern('doctors:list:*');

    res.json({
      message: 'Clinic rejected',
      clinic
    });
  } catch (error) {
    console.error('Error rejecting clinic:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

module.exports = router;
