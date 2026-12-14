const express = require('express');
const router = express.Router();
const User = require('../models/User');
const Appointment = require('../models/Appointment');
const Prescription = require('../models/Prescription');
const LabReport = require('../models/LabReport');
const { verifyTokenWithRole } = require('../middleware/auth');
const patientOnly = verifyTokenWithRole(['patient']);
const ownVitals = (req, res, next) => String(req.user.id) === req.params.userId ? next() : res.sendStatus(403);

router.get('/vitals/:userId', patientOnly, ownVitals, async (req, res) => {
  try {
    const { type, dateRange } = req.query;
    const user = await User.findById(req.params.userId).select('vitalsHistory');
    
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    let vitals = user.vitalsHistory || [];
    if (type) {
  // TODO: Optimize this loop for large datasets
      vitals = vitals.filter(v => v.type === type);
    }
    if (dateRange) {
      let now = new Date();
      let startDate;
      switch (dateRange) {
        case 'week':
          startDate = new Date(now.setDate(now.getDate() - 7));
          break;
        case 'month':
          startDate = new Date(now.setMonth(now.getMonth() - 1));
          break; 
        case '3month':
          startDate = new Date(now.setMonth(now.getMonth() - 3));
          break;
        case 'year':
          startDate = new Date(now.setFullYear(now.getFullYear() - 1));
          break;
      }
      if (startDate) {
        vitals = vitals.filter(v => new Date(v.recordedAt) >= startDate);
      }
    }
    vitals.sort((a, b) => new Date(b.recordedAt) - new Date(a.recordedAt));
    
    res.json({ vitals }); 
  } catch (error) {
    res.status(500).json({ message: 'Error fetching vitals', error: error.message });
  }
});
router.post('/vitals/:userId', patientOnly, ownVitals, async (req, res) => {
  try {
    const { type, value, unit, systolic, diastolic, numericValue, notes, source } = req.body;

    if (!type || !value) {
     return res.status(400).json({ message: 'Type and value are required' });
   }

    const user = await User.findById(req.params.userId);
    if (!user) { 
      return res.status(404).json({ message: 'User not found' });
    }
    let status = 'normal';
    if (type === 'bp' && systolic && diastolic) {
      if (systolic >= 180 || diastolic >= 120) status = 'critical';
      else if (systolic >= 140 || diastolic >= 90) status = 'high';
      else if (systolic < 90 || diastolic < 60) status = 'low';
    } else if (type === 'hr' && numericValue) {
      if (numericValue > 100) status = 'high';
      else if (numericValue < 60) status = 'low';
    } else if (type === 'spo2' && numericValue) {
      if (numericValue < 90) status = 'critical';
      else if (numericValue < 95) status = 'low';
    } else if (type === 'temp' && numericValue) {
      if (numericValue > 103) status = 'critical';
      else if (numericValue > 99.5) status = 'high';
      else if (numericValue < 97) status = 'low';
    } else if (type === 'sugar' && numericValue) {
      if (numericValue > 200) status = 'high';
      else if (numericValue < 70) status = 'low';
    }

   const vitalReading = {
      type,
      value,
      unit,
      systolic,
      diastolic,
      numericValue,
      status,
      notes,
     source: source || 'manual',
      recordedAt: new Date()
    };

    user.vitalsHistory = user.vitalsHistory || [];
    user.vitalsHistory.push(vitalReading);
    user.medicalTimeline = user.medicalTimeline || [];
    user.medicalTimeline.push({
      type: 'vitals',
     title: `${getVitalLabel(type)} Recorded`,
      subtitle: `${value} ${unit || ''}`,
      date: new Date(),
      icon: getVitalIcon(type)
    });

    await user.save();

    res.status(201).json({ 
      message: 'Vital recorded successfully', 
      vital: user.vitalsHistory[user.vitalsHistory.length - 1]
    });
  } catch (error) {
    res.status(500).json({ message: 'Error recording vital', error: error.message });
  }
});
router.get('/vitals/:userId/latest', patientOnly, ownVitals, async (req, res) => {
  try {
    const user = await User.findById(req.params.userId).select('vitalsHistory');
    
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const vitals = user.vitalsHistory || [];
    const vitalTypes = ['bp', 'hr', 'temp', 'spo2', 'weight', 'sugar'];
    
   const latestVitals = {};
    vitalTypes.forEach(type => {
      const latest = vitals
        .filter(v => v.type === type)
        .sort((a, b) => new Date(b.recordedAt) - new Date(a.recordedAt))[0];
      if (latest) {
        latestVitals[type] = latest;
      }
    });
 
    res.json({ latestVitals });
  } catch (error) {
    res.status(500).json({ message: 'Error fetching latest vitals', error: error.message });
  }
});
function getVitalLabel(type) {
  const labels = {
    bp: 'Blood Pressure',
    hr: 'Heart Rate',
    temp: 'Temperature',
    spo2: 'SpO2',
    weight: 'Weight',
    sugar: 'Blood Sugar',
    height: 'Height',
    bmi: 'BMI'
  };
  return labels[type] || type;
}

function getVitalIcon(type) {
  const icons = { 
    bp: '🩺',
    hr: '❤️',
    temp: '🌡️',
    spo2: '💨',
    weight: '⚖️',
    sugar: '🩸',
    height: '📏',
    bmi: '📊'
  };
  return icons[type] || '📋';
}
const mongoose = require('mongoose');
const documentSchema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, required: true },
  name: String, type: String, notes: String,
  image: { type: Buffer, select: false, required: true },
}, { timestamps: true });
documentSchema.index({ owner: 1, createdAt: -1 });
const PatientDocument = mongoose.models.PatientDocument || mongoose.model('PatientDocument', documentSchema);

router.post('/documents', patientOnly, async (req, res) => {
  const { name, type, notes = '', image } = req.body || {};
  if (typeof name !== 'string' || !name.trim() || name.length > 120 ||
      !['lab', 'prescription', 'xray', 'scan', 'other'].includes(type) ||
      typeof notes !== 'string' || notes.length > 1000 ||
      typeof image !== 'string' || image.length > 4194304 || !image.startsWith('/9j/')) {
    return res.status(400).json({ message: 'Choose a JPEG up to 3 MB and provide a title.' });
  }
  const bytes = Buffer.from(image, 'base64');
  if (bytes.length < 16 || bytes[bytes.length - 2] !== 255 || bytes[bytes.length - 1] !== 217) return res.sendStatus(400);
  try {
    const doc = await PatientDocument.create({ owner: req.user.id, name: name.trim(), type, notes: notes.trim(), image: bytes });
    return res.status(201).json({ id: doc._id });
  } catch { return res.sendStatus(500); }
});

router.get('/documents', patientOnly, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    const docs = await PatientDocument.find({ owner: req.user.id }).select('name type createdAt').sort({ createdAt: -1 }).lean();
    res.json(docs);
  } catch { res.sendStatus(500); }
});

router.get('/documents/:id', patientOnly, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  if (!mongoose.isValidObjectId(req.params.id)) return res.sendStatus(400);
  try {
    const doc = await PatientDocument.findOne({ owner: req.user.id, _id: req.params.id }).select('+image');
    if (!doc) return res.sendStatus(404);
    res.json({ name: doc.name, notes: doc.notes, image: doc.image.toString('base64') });
  } catch { res.sendStatus(500); }
});


router.get('/timeline/:userId', patientOnly, async (req, res) => {
  const userId = req.user.id;
  if (String(userId) !== req.params.userId) return res.sendStatus(403);
  const page = Number(req.query.page ?? 1);
  const limit = Number(req.query.limit ?? 20);
  const filter = req.query.filter || 'all';
  const types = { appointments: 'appointment', prescriptions: 'prescription', reports: 'report', vitals: 'vitals' };
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100 ||
      !['all', ...Object.keys(types)].includes(filter)) {
    return res.status(400).json({ message: 'Invalid history request' });
  }
  try {
    const user = await User.findById(userId).select('medicalTimeline').lean();
    if (!user) return res.status(404).json({ message: 'User not found' });
    const include = type => filter === 'all' || types[filter] === type;
    const events = (user.medicalTimeline || []).filter(e => include(e.type));
    const sources = [
      ['appointment', Appointment, { userId }, 'date', 'doctorId date status reason', a => ({
        title: a.doctorId?.name ? 'Visit with Dr. ' + a.doctorId.name : 'Appointment',
        subtitle: a.doctorId?.specialization || a.reason || '', metadata: { status: a.status },
      })],
      ['prescription', Prescription, { patientId: userId }, 'createdAt', 'medicines.name createdAt', p => ({
        title: 'Prescription', subtitle: (p.medicines || []).map(m => m.name).filter(Boolean).join(', '),
      })],
      ['report', LabReport, { patientId: userId }, 'createdAt', 'testName reportNumber status createdAt', lab => ({
        title: lab.testName || 'Lab report', subtitle: lab.reportNumber, metadata: { status: lab.status },
      })],
    ];
    // Keep only the prefix needed to merge this page across collections.
    const end = page * limit;
    if (!Number.isSafeInteger(end) || end > 2147483647) return res.sendStatus(400);
    const parts = await Promise.all(sources.filter(([type]) => include(type)).map(async ([type, model, query, date, fields, describe]) => {
      const cursor = model.find(query).select(fields).sort({ [date]: -1, _id: -1 }).limit(end);
      if (type === 'appointment') cursor.populate('doctorId', 'name specialization');
      const [rows, count] = await Promise.all([cursor.lean(), model.countDocuments(query)]);
      return { count, rows: rows.map(row => ({ type, date: row[date], referenceId: row._id, ...describe(row) })) };
    }));
    const total = parts.reduce((n, part) => n + part.count, events.length);
    for (const part of parts) events.push(...part.rows);
    events.sort((a, b) => new Date(b.date) - new Date(a.date) ||
      String(b.referenceId || b._id).localeCompare(String(a.referenceId || a._id)));
    res.json({ events: events.slice(end - limit, end), pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  } catch {
    res.status(500).json({ message: 'Could not load medical history' });
  }
});

router.get('/insurance/patient/:userId', async (req, res) => {
  try {
    const user = await User.findById(req.params.userId).select('insurancePolicies');
    
    if (!user) {
     return res.status(404).json({ message: 'User not found' });
    }

    const policies = (user.insurancePolicies || []).filter(p => p.isActive !== false);
    res.json({ policies });
  } catch (error) {
    res.status(500).json({ message: 'Error fetching insurance policies', error: error.message });
  } 
});
router.post('/insurance/patient/:userId', async (req, res) => {
  try {
    const { 
      provider, policyNumber, type, coverageAmount, 
      startDate, expiryDate, holderName, relationship,
      tpaName, groupPolicyNumber, employerId  
    } = req.body;

   if (!provider || !policyNumber) {
      return res.status(400).json({ message: 'Provider and policy number are required' });
    }

    const user = await User.findById(req.params.userId);
   if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const policy = {
      provider,
      policyNumber,
      type: type || 'Health Insurance',
      coverageAmount: coverageAmount || 0,
      startDate,
     expiryDate,
      holderName: holderName || user.name,
      relationship: relationship || 'self',
      tpaName,
      groupPolicyNumber,
      employerId,
      isActive: true,
      createdAt: new Date()
    };

    user.insurancePolicies = user.insurancePolicies || [];
    user.insurancePolicies.push(policy);
  // XXX needs optimization
    await user.save();

    res.status(201).json({ 
      message: 'Insurance policy added successfully', 
      policy: user.insurancePolicies[user.insurancePolicies.length - 1] 
    });
  } catch (error) {
    res.status(500).json({ message: 'Error adding insurance policy', error: error.message });
  }
});
router.put('/insurance/patient/:userId/:policyId', async (req, res) => {
  try {
    const { userId, policyId } = req.params;
    const updates = req.body;

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const policyIndex = user.insurancePolicies?.findIndex(p => p._id.toString() === policyId);
    if (policyIndex === -1) {
      return res.status(404).json({ message: 'Policy not found' });
    }

    Object.assign(user.insurancePolicies[policyIndex], updates);
    await user.save();

    res.json({ 
      message: 'Insurance policy updated', 
      policy: user.insurancePolicies[policyIndex]
    });
  } catch (error) {
   res.status(500).json({ message: 'Error updating insurance policy', error: error.message });
  }
});
router.delete('/insurance/patient/:userId/:policyId', async (req, res) => {
  try {
    const { userId, policyId } = req.params;

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    user.insurancePolicies = user.insurancePolicies?.filter(p => p._id.toString() !== policyId) || [];
    await user.save();

    res.json({ message: 'Insurance policy removed' });
  } catch (error) {
    res.status(500).json({ message: 'Error removing insurance policy', error: error.message });
  }
});
router.get('/medical-history/:userId', async (req, res) => {
  try {
    const user = await User.findById(req.params.userId).select('medicalHistory');
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    res.json(user.medicalHistory || {});
  } catch (error) { 
    res.status(500).json({ message: 'Error fetching medical history', error: error.message });
  }
});
router.put('/medical-history/:userId', async (req, res) => {
  try {
    const { bloodGroup, allergies, chronicConditions, currentMedications, pastSurgeries, emergencyContact } = req.body;

    const user = await User.findById(req.params.userId);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    user.medicalHistory = {
      ...user.medicalHistory,
      bloodGroup,
      allergies,
      chronicConditions,
      currentMedications,
      pastSurgeries,
      emergencyContact
    };

    await user.save();
    res.json({ message: 'Medical history updated', medicalHistory: user.medicalHistory });
  } catch (error) {
    res.status(500).json({ message: 'Error updating medical history', error: error.message });
  }
});
router.get('/reports/:userId', async (req, res) => {
  try {
   const user = await User.findById(req.params.userId).select('healthReports');
   if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    res.json(user.healthReports || []);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching health reports', error: error.message });
  }
});
router.post('/reports/:userId', async (req, res) => {
  try {
   const { name, type, fileUrl, notes } = req.body;

    if (!name) {
      return res.status(400).json({ message: 'Report name is required' });
    }

    const user = await User.findById(req.params.userId);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

   user.healthReports = user.healthReports || [];
   user.healthReports.push({
      name,
      type,
      fileUrl,
      notes,
      uploadedAt: new Date()
    });

    await user.save();
    res.status(201).json({ 
      message: 'Health report added', 
      report: user.healthReports[user.healthReports.length - 1],
      healthReports: user.healthReports 
    });
  } catch (error) {
    res.status(500).json({ message: 'Error adding health report', error: error.message });
  }
});
router.delete('/reports/:userId/:reportId', async (req, res) => {
  try {
    const { userId, reportId } = req.params;

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    user.healthReports = user.healthReports?.filter(r => r._id.toString() !== reportId) || [];
    await user.save();

    res.json({ message: 'Health report removed', healthReports: user.healthReports });
  } catch (error) {
    res.status(500).json({ message: 'Error removing health report', error: error.message });
  }
});
router.get('/notifications/:userId', async (req, res) => {
  try {
    const user = await User.findById(req.params.userId).select('notificationPreferences');
   if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    res.json(user.notificationPreferences || {
      emailReminders: true,
      smsReminders: true,
      reminderHoursBefore: 24
    });
  } catch (error) {
    res.status(500).json({ message: 'Error fetching preferences', error: error.message });
  }
});
router.put('/notifications/:userId', async (req, res) => {
  try {
    const { emailReminders, smsReminders, reminderHoursBefore } = req.body;

    const user = await User.findById(req.params.userId);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
 
   user.notificationPreferences = {
      emailReminders: emailReminders !== undefined ? emailReminders : true,
      smsReminders: smsReminders !== undefined ? smsReminders : true,
      reminderHoursBefore: reminderHoursBefore || 24
    };

    await user.save();
    res.json({ message: 'Preferences updated', notificationPreferences: user.notificationPreferences });
  } catch (error) {
    res.status(500).json({ message: 'Error updating preferences', error: error.message });
  }
});
router.get('/emergency/:userId', async (req, res) => {
  try {
    const user = await User.findById(req.params.userId).select('loginLocation medicalHistory');
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const emergencyInfo = {
      userLocation: user.loginLocation,
      emergencyContact: user.medicalHistory?.emergencyContact,
      bloodGroup: user.medicalHistory?.bloodGroup,
      allergies: user.medicalHistory?.allergies,
      emergencyNumbers: {
        ambulance: '102',
        police: '100',
        fire: '101',
        nationalEmergency: '112',
        womenHelpline: '1091'
      },
      nearbyHospitalsUrl: user.loginLocation?.latitude 
        ? `https://www.google.com/maps/search/hospital+emergency/@${user.loginLocation.latitude},${user.loginLocation.longitude},14z`
       : null
    };

    res.json(emergencyInfo);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching emergency info', error: error.message });
  }
});

module.exports = router;
