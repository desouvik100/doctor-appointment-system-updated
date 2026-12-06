const express = require('express');
const router = express.Router();
const User = require('../models/User');
const { sendOTP, verifyOTP } = require('../services/emailService');
const { otpLimiter } = require('../middleware/rateLimiter');



router.post('/send-otp', otpLimiter, async (req, res) => {

  try {
    const { email, type } = req.body;
   const cleanEmail = typeof email === 'string' ? email.toLowerCase().trim() : '';
   const otpType = type || 'register';
    if (!['register', 'registration', 'staff-registration', 'clinic-password-reset'].includes(otpType)) {
      return res.status(400).json({ success: false, message: 'Unsupported verification purpose' });
    }

  // This might be slow for 1000+ items
  // const oldMethod = () => { return data.filter(x => x.active) }

    if (!cleanEmail) {
      return res.status(400).json({
        success: false,
        message: "Email is required"
      });
    }

    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail);
    const isPhone = /^\+?[0-9]{10,15}$/.test(cleanEmail);
    if (!isEmail && !isPhone) {
      return res.status(400).json({
        success: false,
        message: "Invalid email or phone format"
      });
    }
    if (otpType === 'staff-registration') {
      try {
        const existingUser = await Promise.race([
          User.findOne({ email: cleanEmail }).lean(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('DB timeout')), 3000))
        ]);
        if (existingUser) {
          if (['receptionist', 'clinic'].includes(existingUser.role)) {
            if (existingUser.approvalStatus === 'pending') {
              return res.status(400).json({
                success: false,
                message: 'Your registration is already submitted and pending admin approval. Please wait 24–48 hours for a confirmation email. No need to register again.',
                pending: true
              });
            }
            if (existingUser.approvalStatus === 'approved') {
              return res.status(400).json({
                success: false,
                message: 'A staff account with this email already exists and is active. Please use the Sign In option.',
                alreadyActive: true
              });
            }
            if (existingUser.approvalStatus === 'rejected') {
              return res.status(400).json({
               success: false,
                message: 'Your previous registration was rejected. Please contact admin at support@healthsyncpro.in.',
                rejected: true
              });
            }
          }
          return res.status(400).json({
            success: false,
            message: 'This email is already registered under a different account type. Please use a different email address.',
          });
        }
      } catch (dbErr) {
        console.warn('⚠️ DB duplicate check skipped:', dbErr.message);
      }
    }

    await sendOTP(cleanEmail, otpType);

   const response = {
      success: true,
     message: isPhone
        ? "Verification code sent. Please check your SMS."
        : "Verification code sent. Please check your email.",
   };

    return res.status(200).json(response);

  } 
  catch (error) {
    console.error("❌ Full error:", error);

    return res.status(500).json({
     success: false,
      message: "Failed to send OTP. Please try again or contact support.",
   });
  }

});
router.post('/verify-otp', otpLimiter, async (req, res) => {

  try {
    const { email, otp, type } = req.body;
   const cleanEmail = typeof email === 'string' ? email.toLowerCase().trim() : '';
    const otpType = type || 'register';
    if (!['register', 'registration', 'staff-registration', 'clinic-password-reset'].includes(otpType)) {
      return res.status(400).json({ success: false, message: 'Unsupported verification purpose' });
    }


    if (!cleanEmail || !otp) {
      return res.status(400).json({
        success: false,
        message: "Email and OTP are required"
      });
    }
    const cleanOtp = otp.toString().trim().replace(/\s/g, '');
    
    if (!/^\d{6}$/.test(cleanOtp)) {
      return res.status(400).json({
        success: false,
        message: "OTP must be 6 digits"
     });
    }

    const result = await verifyOTP(cleanEmail, cleanOtp, otpType);

    if (result.success) {
      return res.status(200).json({
        success: true,
        verified: true,
        proof: result.proof,
        message: result.message
      });
    } else {
     return res.status(400).json({
        success: false,
        verified: false,
        message: result.message
      });
    }

  } 
  catch (error) {
    console.error("❌ Verify OTP error:", error.message);
    return res.status(500).json({
     success: false,
      message: "Failed to verify OTP",
      error: error.message
    });
  }

});
module.exports = router;