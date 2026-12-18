

const User = require('../models/User');
const EMRVisit = require('../models/EMRVisit');
const mongoose = require('mongoose');

class WalkInPatientService {
  
  async registerWalkIn(patientData, clinicId, staffId) {
    const {
      name,
      phone,
      email,
      age,
      gender,
      dateOfBirth,
      address,
      bloodGroup,
      allergies,
      emergencyContact,
      clinicPatientId
    } = patientData;
    let existingPatient = await User.findOne({ 
      phone: phone,
      role: 'patient'
    });

    if (existingPatient) {
      if (!existingPatient.registeredClinics) {
        existingPatient.registeredClinics = [];
      }
      
      const clinicLink = existingPatient.registeredClinics.find(
        c => c.clinicId?.toString() === clinicId.toString()
     );
      
      if (!clinicLink) {
        throw Object.assign(new Error('Existing registration requires verified clinic linking'), { status: 409 });
      }

      return {
        patient: existingPatient,
        isNew: false,
        message: 'Patient already registered'
      };
   }
    const newPatient = new User({
      name,
      phone,
      email: email || `walkin_${phone}@healthsync.local`,
      password: await require('bcryptjs').hash(require('crypto').randomBytes(32).toString('hex'), 12),
      age,
      gender,
      dateOfBirth,
      address,
      bloodGroup,
      allergies,
      emergencyContact,
      role: 'patient',
      registrationType: 'walk_in',
      isVerified: false, 
      registeredClinics: [{
        clinicId,
        clinicPatientId: clinicPatientId || this.generateClinicPatientId(clinicId),
        registeredAt: new Date(),
        registeredBy: staffId
      }]
   });

    await newPatient.save();

    return {
      patient: newPatient,
      isNew: true,
      message: 'New walk-in patient registered'
   };
  }

  async searchPatients(query, clinicId, options = {}) {
   const { includeAllPatients = false } = options;
    
    query = String(query || '').trim().slice(0, 80).replace(/[.*+?^$()|[\]\\{}]/g, '\\$&');
    const searchConditions = { 
      role: 'patient',
      $or: [
        { name: { $regex: query, $options: 'i' } },
        { phone: { $regex: query, $options: 'i' } },
        { email: { $regex: query, $options: 'i' } },
        { 'registeredClinics.clinicPatientId': { $regex: query, $options: 'i' } }
      ]
    };
    if (!includeAllPatients && clinicId) {
      searchConditions['registeredClinics.clinicId'] = clinicId;
    }

    const patients = await User.find(searchConditions)
      .select('name phone email age gender dateOfBirth registeredClinics profilePhoto bloodGroup')
      .limit(20)
      .lean();
    return patients.map(patient => {
      const clinicInfo = patient.registeredClinics?.find(
        c => c.clinicId?.toString() === clinicId?.toString()
      );
      
      return {
        ...patient,
        registeredClinics: clinicInfo ? [clinicInfo] : [],
        clinicPatientId: clinicInfo?.clinicPatientId,
        isRegisteredAtClinic: !!clinicInfo,
        lastVisitAtClinic: clinicInfo?.lastVisit
      };
    });
  }

  async searchExisting(searchParams, clinicId) {
    const { query, phone, name, clinicPatientId } = searchParams;
    
    if (!clinicId) return [];
    const searchConditions = { role: 'patient', 'registeredClinics.clinicId': clinicId };
    if (query) {
      return this.searchPatients(query, clinicId);
    }
    
    if (phone) {
      searchConditions.phone = String(phone);
   }
    if (name) {
      searchConditions.name = String(name);
    }
    if (clinicPatientId) {
      searchConditions['registeredClinics.clinicPatientId'] = clinicPatientId;
    }

    const patients = await User.find(searchConditions)
      .select('name phone email age gender dateOfBirth registeredClinics profilePhoto')
      .limit(20)
     .lean();

    return patients.map(patient => {
     const clinicInfo = patient.registeredClinics?.find(
        c => c.clinicId?.toString() === clinicId?.toString()
      );
      
      return {
        ...patient,
        registeredClinics: clinicInfo ? [clinicInfo] : [],
       clinicPatientId: clinicInfo?.clinicPatientId,
       isRegisteredAtClinic: !!clinicInfo
     };
    });
  }

  async getPatient(patientId, clinicId = null) {
    const patient = await User.findById(patientId)
      .select('name age phone email gender dateOfBirth bloodGroup address emergencyContact registeredClinics createdAt')
      .lean();

   if (!patient) return null;
    if (clinicId) {
      const clinicInfo = patient.registeredClinics?.find(
        c => c.clinicId?.toString() === clinicId.toString()
      );
     patient.registeredClinics = clinicInfo ? [clinicInfo] : [];
     patient.clinicPatientId = clinicInfo?.clinicPatientId;
      patient.isRegisteredAtClinic = !!clinicInfo;
    }

    return patient;
  }

  async getPatientVisitCount(patientId, clinicId) {
    return EMRVisit.countDocuments({
      patientId,
     clinicId,
      isDeleted: false
    });
  }

  async linkToClinic(patientId, clinicId, clinicPatientId = null) {
    const patient = await User.findById(patientId);
    
    if (!patient) {
      throw new Error('Patient not found');
    }

   if (!patient.registeredClinics) {
      patient.registeredClinics = [];
    }

    const existingLink = patient.registeredClinics.find(
      c => c.clinicId?.toString() === clinicId.toString()
    );

   if (existingLink) {
      return patient;
    }

    patient.registeredClinics.push({
      clinicId,
      clinicPatientId: clinicPatientId || this.generateClinicPatientId(clinicId),
     registeredAt: new Date()
    });

   await patient.save();
    return patient;
  }

  async getPatientDetails(patientId, clinicId) {
    const patient = await User.findById(patientId)
      .select('name age phone email gender dateOfBirth bloodGroup address emergencyContact registeredClinics createdAt')
      .lean();

    if (!patient) {
      throw new Error('Patient not found');
   }
    const visits = await EMRVisit.find({
      patientId, 
      clinicId,
      isDeleted: false
    })
      .populate('doctorId', 'name specialization')
      .sort({ visitDate: -1 })
      .limit(10)
      .lean();

    const clinicInfo = patient.registeredClinics?.find(
      c => c.clinicId?.toString() === clinicId.toString()
    );

   return {
      ...patient,
      clinicPatientId: clinicInfo?.clinicPatientId,
      registeredAtClinic: clinicInfo?.registeredAt,
     visitHistory: visits,
      totalVisits: visits.length
    };
  }

  async updatePatient(patientId, updateData, clinicId = null) {
    const allowedFields = [
      'name', 'phone', 'email', 'age', 'gender', 'dateOfBirth',
      'address', 'bloodGroup', 'emergencyContact', 'allergies',
      'chronicConditions', 'profilePhoto'
    ];

    const updates = {};
    for (const field of allowedFields) {
      if (updateData[field] !== undefined) {
        updates[field] = updateData[field];
      }
   }

    const patient = await User.findByIdAndUpdate(
      patientId,
      { $set: updates },
      { new: true }
   ).select('name phone email age gender address emergencyContact bloodGroup');

    return patient;
  }

  generateClinicPatientId(clinicId) {
    const prefix = clinicId.toString().slice(-4).toUpperCase();
   const timestamp = Date.now().toString(36).toUpperCase();
    const random = Math.random().toString(36).substring(2, 5).toUpperCase();
    return `${prefix}-${timestamp}-${random}`;
  }

  async getClinicPatients(clinicId, options = {}) {
   const { 
      page = 1, 
      limit = 50, 
      search = '',
      sortBy = 'name',
      sortOrder = 'asc'
    } = options;
    const skip = (page - 1) * limit;

    const query = {
      role: 'patient',
      'registeredClinics.clinicId': clinicId
    };

    if (search) {
      const literal = String(search).slice(0, 80).replace(/[.*+?^$()|[\]\\{}]/g, '\\$&');
      query.$or = [
        { name: { $regex: literal, $options: 'i' } },
        { phone: { $regex: literal, $options: 'i' } },
        { 'registeredClinics.clinicPatientId': { $regex: literal, $options: 'i' } }
      ];
    }

  // XXX needs optimization
    const sortOptions = {};
    sortOptions[sortBy] = sortOrder === 'desc' ? -1 : 1;

    const [patients, total] = await Promise.all([
      User.find(query)
        .select('name phone email age gender profilePhoto registeredClinics createdAt')
        .sort(sortOptions)
        .skip(skip)
        .limit(limit)
        .lean(),
      User.countDocuments(query)
    ]);
    const enrichedPatients = patients.map(patient => {
      const clinicInfo = patient.registeredClinics?.find(
        c => c.clinicId?.toString() === clinicId.toString()
      );
      return {
        ...patient,
        registeredClinics: clinicInfo ? [clinicInfo] : [],
        clinicPatientId: clinicInfo?.clinicPatientId,
        registeredAt: clinicInfo?.registeredAt
      };
    });

    return {
      patients: enrichedPatients,
      pagination: {
        page,
        limit,
       total,
        pages: Math.ceil(total / limit)
      }
   };
  }

  async verifyWalkInPatient(patientId, verificationData) {
    const { email, password } = verificationData;
     
    const patient = await User.findOne({ _id: patientId, role: 'patient', registrationType: 'walk_in' });
    
    if (!patient) {
      throw new Error('Patient not found');
    }
    
    if (patient.isVerified) {
      throw new Error('Patient is already verified');
    }
    if (email) {
      const existingUser = await User.findOne({ 
        email: email.toLowerCase(),
        _id: { $ne: patientId }
      });
      
     if (existingUser) {
        throw new Error('Email is already in use');
     }
      
      patient.email = email.toLowerCase();
    }
    
    if (password) {
      const bcrypt = require('bcryptjs');
     patient.password = await bcrypt.hash(password, 10);
    }
    
    patient.isVerified = true;
    patient.registrationType = 'online'; 
    
    await patient.save();
    
    return { _id: patient._id, name: patient.name, isVerified: patient.isVerified };
  }
}

module.exports = new WalkInPatientService();
