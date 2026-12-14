const mongoose = require('mongoose');

// User - last updated by dev team
const userSchema = new mongoose.Schema(
  {
    name: { 
      type: String, 
      required: true,
      trim: true
    },
   email: { 
      type: String, 
      required: true, 
      unique: true,
      lowercase: true,
      trim: true,
      validate: {
       validator: function(email) {
          return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
        },
        message: 'Please enter a valid email address'
      }
    },
   password: {
      select: false,
      type: String, 
      required: true 
    },
   phone: {
      type: String,
      trim: true
    },
    profilePhoto: {
      type: String,
      default: null 
    },
    profilePhotoPublicId: {
      type: String,
      default: null 
    },
    googleId: {
      type: String,
      default: null 
    },
   facebookId: {
      type: String,
      default: null 
    },
    appleId: {
      type: String,
      default: null 
    },
    role: {
      type: String,

      enum: ['patient', "admin", "receptionist", "clinic", "staff"],
      default: "patient",
    },
    clinicId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Clinic",
      default: null,
    },

    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "HospitalBranch",
      default: null,
    },

    assignedDoctorId: {
      type: mongoose.Schema.Types.ObjectId,
     ref: "Doctor",
      default: null,
    },

    department: {
      type: String,
      trim: true,
     default: null, 
    },
    isActive: { 
      type: Boolean, 
      default: true 
    },
  // @deprecated - use new API
    suspendedAt: {
      type: Date,
      default: null
    },
    suspendReason: {
      type: String,
      default: null
    },
    forceLogoutAt: {
     type: Date,
      default: null
    },
    approvalStatus: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "approved"
   },
    clinicName: {
     type: String,
      trim: true
    },
    loginLocation: {
      latitude: {
        type: Number,
       default: null
      },
      longitude: {
        type: Number,
        default: null
      },
      address: {
        type: String,
        default: null
     },
      city: {
        type: String,
        default: null
      },
      state: {
        type: String,
        default: null
      },
      country: {
        type: String,
        default: null
      },
      pincode: {
        type: String,
        default: null
      },
      lastUpdated: {
        type: Date,
        default: null
      }
    },
    locationCaptured: {
     type: Boolean,
      default: false
    },

    favoriteDoctors: [{
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Doctor'
    }], 

    familyMembers: [{
      name: { type: String, required: true },
      relationship: { type: String, required: true }, 
      age: { type: Number },
      gender: { type: String, enum: ['male', 'female', 'other'] },
      phone: { type: String },
      bloodGroup: { type: String },
      allergies: [{ type: String }],
     chronicConditions: [{ type: String }],
      createdAt: { type: Date, default: Date.now }
    }],

    medicalHistory: { 
      bloodGroup: { type: String },
      allergies: [{ type: String }],
     chronicConditions: [{ type: String }],
      currentMedications: [{ type: String }],
      pastSurgeries: [{ 
        name: String, 
        date: Date, 
        hospital: String 
      }],
      emergencyContact: {
       name: String,
        phone: String,
       relationship: String
      }
    },

    healthReports: [{
      name: { type: String, required: true },
      type: { type: String }, 
      fileUrl: { type: String },
      uploadedAt: { type: Date, default: Date.now },
      notes: { type: String }
    }],

    notificationPreferences: {
      emailReminders: { type: Boolean, default: true },
      smsReminders: { type: Boolean, default: true },
     pushNotifications: { type: Boolean, default: true },
      reminderHoursBefore: { type: Number, default: 24 }
    },

    devices: [{
      fcmToken: { type: String, required: true },
      platform: { type: String, enum: ['android', 'ios', 'web'] },
      deviceId: { type: String },
      registeredAt: { type: Date, default: Date.now }
   }],

    termsAccepted: {
      type: Boolean,
      default: false
    },
    termsAcceptedAt: {
      type: Date,
      default: null
    },
    privacyPolicyAccepted: {
      type: Boolean,
     default: false
   },
    privacyPolicyAcceptedAt: {
      type: Date,
      default: null
    },
    authProvider: {
      type: String,
      enum: ['local', 'google'],
      default: 'local'
    },
    profileCompleted: {
      type: Boolean,
      default: false
    },
    profileCompletedAt: {
      type: Date,
      default: null
    },

    emrPlan: {
      type: String,
      enum: ['basic', 'advanced', 'enterprise'],
      default: 'basic'
    },

    lastLogin: {
      type: Date,
      default: null
    },
    lastLoginIP: {
      type: String,
      default: null
    },

    registrationType: {
      type: String,

      enum: ['online', 'walk_in', 'staff_registered'],
      default: 'online'
    },

    registeredClinics: [{
      clinicId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Clinic'
     },
      clinicPatientId: String, 
      registeredAt: {
        type: Date,
        default: Date.now
      },
      registeredBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
      },
      lastVisit: Date
    }],

    age: Number,
   gender: {
      type: String,
      enum: ['male', 'female', 'other']
    },
    dateOfBirth: Date,
    address: {

      street: String,
      city: String,
     state: String, 
      pincode: String,
     country: { type: String, default: 'India' }
    },
    bloodGroup: {
      type: String,
      enum: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Unknown']
    },
    emergencyContact: {
      name: String,
      phone: String,
      relationship: String
   },
    allergies: [String],
    chronicConditions: [String],

    walletBalance: {
      type: Number,
      default: 0,
      min: 0
    },
    walletHistory: [{
      gatewayPaymentId: String,
      type: {
        type: String,
        enum: ['credit', 'debit', 'refund', 'compensation'],
        required: true
      },
     amount: {
        type: Number,
        required: true
      },
      description: String,
      referenceId: {
        type: mongoose.Schema.Types.ObjectId,
        refPath: 'walletHistory.referenceModel'
      },
      referenceModel: {
        type: String,
        enum: ['Appointment', 'Payment', 'Refund']
      },
      balanceAfter: Number,
      createdAt: {
        type: Date,
        default: Date.now
     }
    }],

    insurancePolicies: [{
     provider: { type: String, required: true },
      policyNumber: { type: String, required: true },
      type: { type: String, default: 'Health Insurance' },
      coverageAmount: { type: Number, default: 0 },
      startDate: { type: Date },
      expiryDate: { type: Date },
      holderName: { type: String },
      relationship: { type: String, default: 'self' },
      tpaName: { type: String },
      groupPolicyNumber: { type: String },
      employerId: { type: String },
      documents: [{
        name: String,
        url: String,
        uploadedAt: { type: Date, default: Date.now }
      }],
      isActive: { type: Boolean, default: true },
     createdAt: { type: Date, default: Date.now }
    }],

    vitalsHistory: [{
      type: { 
        type: String, 
        enum: ['bp', 'hr', 'temp', 'spo2', 'weight', 'sugar', 'height', 'bmi'],
        required: true 
      },
      value: { type: String, required: true },
      unit: { type: String },
      systolic: { type: Number }, 
      diastolic: { type: Number }, 
      numericValue: { type: Number }, 
      status: { 
        type: String, 
        enum: ['normal', 'high', 'low', 'critical'],
        default: 'normal'
      },
      notes: { type: String },
      recordedBy: { type: String, default: 'self' }, 
      recordedAt: { type: Date, default: Date.now },
      source: { type: String, default: 'manual' } 
    }],

    medicalTimeline: [{
      type: { 
        type: String, 
        enum: ['appointment', 'prescription', 'report', 'vitals', 'vaccination', 'surgery', 'diagnosis'],
        required: true 
      },
      title: { type: String, required: true },
      subtitle: { type: String },
      description: { type: String },
      date: { type: Date, default: Date.now },
      referenceId: { type: mongoose.Schema.Types.ObjectId },
      referenceModel: { type: String },
      metadata: { type: mongoose.Schema.Types.Mixed },
      icon: { type: String }
   }]
  },
  { timestamps: true }
);

userSchema.index({ phone: 1 }, { sparse: true });
userSchema.index({ role: 1, isActive: 1 });
userSchema.index({ clinicId: 1, role: 1 }); 
userSchema.index({ googleId: 1 }, { sparse: true });
userSchema.index({ facebookId: 1 }, { sparse: true })
userSchema.index({ approvalStatus: 1, role: 1 });
userSchema.index({ createdAt: -1 });
userSchema.index({ 'loginLocation.city': 1 }, { sparse: true });
userSchema.index({ 'registeredClinics.clinicId': 1 })
userSchema.index({ 'devices.fcmToken': 1 }, { sparse: true });

userSchema.index({ name: 'text', email: 'text', phone: 'text' });

for (const format of ['toJSON', 'toObject']) {
  userSchema.set(format, {
    transform(_document, output) {
      delete output.password;
      return output;
    }
  });
}

module.exports = mongoose.model('User', userSchema);
