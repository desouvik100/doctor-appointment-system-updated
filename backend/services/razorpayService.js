
const Razorpay = require('razorpay');
const crypto = require('crypto');
const Appointment = require('../models/Appointment');
const { resolveDoctorConsultationFee, calculateAuthoritativeAmounts } = require('../utils/consultationFee');
const { 
  USE_RAZORPAY_PAYMENTS,
  RAZORPAY_KEY_ID, 
  RAZORPAY_KEY_SECRET,
  RAZORPAY_MODE,
  IS_LIVE_MODE,
  FRONTEND_URL
} = require('../config/paymentConfig');
let razorpay = null;
const isRazorpayEnabled = USE_RAZORPAY_PAYMENTS && RAZORPAY_KEY_ID && RAZORPAY_KEY_SECRET;

if (isRazorpayEnabled) {
  razorpay = new Razorpay({
    key_id: RAZORPAY_KEY_ID,
    key_secret: RAZORPAY_KEY_SECRET
  });
  if (IS_LIVE_MODE) {
    console.log('💳 Razorpay LIVE payments ENABLED'); 
    console.log(`   Key: ${RAZORPAY_KEY_ID.substring(0, 15)}...`);
    console.log('   ⚠️  REAL MONEY TRANSACTIONS ACTIVE');
  } else {
    console.log(`✅ Razorpay TEST payments ENABLED`);
    console.log(`   Key: ${RAZORPAY_KEY_ID.substring(0, 15)}...`);
    console.log('   💡 Use test cards for payments');
  }
} else {
  console.log('⚠️  Razorpay payments DISABLED - Running in mock mode');
}

class RazorpayService {
  constructor() {
    this.currency = 'INR';
    this.platformFeePercentage = parseFloat(process.env.PLATFORM_FEE_PERCENTAGE) || 5; 
    this.gstPercentage = parseFloat(process.env.GST_PERCENTAGE) || 0; 
    this.useRazorpay = isRazorpayEnabled;
  }
  calculatePaymentBreakdown(consultationFee) {
    const amounts = calculateAuthoritativeAmounts(consultationFee, {
      platformRate: this.platformFeePercentage,
      gstRate: this.gstPercentage
    });

    return {
      ...amounts,
      currency: this.currency
    };
  }
  async createOrder(appointmentId, userId, couponCode = null) {
    if (!this.useRazorpay) {
      return {
        testMode: true,
        message: 'Razorpay disabled - running in test mode',
        appointmentId: appointmentId
      };
    }

    try {
      console.log('🔍 createOrder called with:', { appointmentId, userId, couponCode });
      
      const appointment = await Appointment.findById(appointmentId)
        .populate('doctorId', 'name consultationFee consultationSettings')
        .populate('userId', 'name email phone');

      if (!appointment) {
        throw new Error('Appointment not found');
      }

     console.log('🔍 Appointment found:', {
        appointmentId: appointment._id,
        appointmentUserId: appointment.userId?._id,
        requestUserId: userId,
        doctorId: appointment.doctorId?._id
      });

      if (appointment.userId._id.toString() !== userId) {
       throw new Error('Unauthorized access to appointment');
      }
      const feeResult = resolveDoctorConsultationFee(appointment.doctorId, appointment.consultationType);
      if (!feeResult.valid) {
        throw new Error('Doctor consultation fee is invalid or unavailable');
      }
      const consultationFee = feeResult.amount;
      if (consultationFee === 0) {
        appointment.paymentStatus = 'not_required';
        appointment.status = 'confirmed';
        appointment.payment = {
          ...(appointment.payment || {}),
          consultationFee: 0,
          gst: 0,
          platformFee: 0,
          totalAmount: 0,
          paymentStatus: 'not_required'
        };
        await appointment.save();
        return {
          freeConsultation: true,
          testMode: true,
          message: 'Free consultation confirmed without payment',
          appointmentId,
          amount: 0,
          currency: this.currency
        };
      }

      const paymentBreakdown = this.calculatePaymentBreakdown(consultationFee);
      let couponDiscount = 0;
      let appliedCoupon = null;
      
      if (couponCode) {
        try {
          const Coupon = require('../models/Coupon');
         const coupon = await Coupon.findOne({ code: couponCode.toUpperCase().trim() });
          
          if (coupon) {
            const validation = coupon.isValid(userId, paymentBreakdown.total);
            if (validation.valid) {
              couponDiscount = coupon.calculateDiscount(paymentBreakdown.total);
              appliedCoupon = {
                code: coupon.code,
                discountType: coupon.discountType, 
                discountValue: coupon.discountValue
              };
              console.log(`✅ Coupon ${couponCode} applied: ₹${couponDiscount} discount`);
            } else {
              console.log(`⚠️ Coupon ${couponCode} invalid: ${validation.message}`);
            }
         }
        } catch (couponError) {
          console.error('Error applying coupon:', couponError.message);
        }
      }
      const finalAmount = Math.max(1, paymentBreakdown.total - couponDiscount); 
      const finalAmountInPaise = finalAmount * 100;
      const orderOptions = {
        amount: finalAmountInPaise, 
        currency: this.currency,
        receipt: `apt_${appointmentId.slice(-10)}`,
        notes: {
         appointmentId: appointmentId,
          userId: userId,
          doctorId: appointment.doctorId._id.toString(),
         doctorName: appointment.doctorId.name,
          patientName: appointment.userId.name,
          couponCode: couponCode || '',
          couponDiscount: couponDiscount
        }
      };

      console.log('📦 Creating Razorpay order:', JSON.stringify(orderOptions, null, 2));
      console.log('   Original amount:', paymentBreakdown.total);
      console.log('   Coupon discount:', couponDiscount);
      console.log('   Final amount in paise:', orderOptions.amount);
      console.log('   Key ID:', RAZORPAY_KEY_ID?.substring(0, 15) + '...');
      console.log('   Order notes:', JSON.stringify(orderOptions.notes, null, 2));
      
      const order = await razorpay.orders.create(orderOptions);
      console.log('✅ Razorpay order created successfully:', order.id);
      appointment.razorpayOrderId = order.id;
      appointment.paymentStatus = 'pending';
      if (appliedCoupon) {
        appointment.couponApplied = appliedCoupon;
        appointment.couponDiscount = couponDiscount;
      }
      await appointment.save();

      return {
        success: true,
        orderId: order.id,
        amount: finalAmount,
        amountInPaise: finalAmountInPaise,
        originalAmount: paymentBreakdown.total,
        couponDiscount: couponDiscount,
        couponApplied: appliedCoupon,
        currency: this.currency,
        breakdown: {
         ...paymentBreakdown,
          couponDiscount: couponDiscount,
          finalTotal: finalAmount
        },
        keyId: RAZORPAY_KEY_ID,
        prefill: {
          name: appointment.userId.name,
          email: appointment.userId.email, 
          contact: appointment.userId.phone || ''
        },
       notes: orderOptions.notes,
        appointmentId: appointmentId
      };

    } catch (err) {
      console.error('❌ Error creating Razorpay order:', err);
      console.error('❌ Error details:', {
        message: err.message,
        description: err.description,
        code: err.code,
        source: err.source,
        step: err.step,
        reason: err.reason,
        metadata: err.metadata,
        statusCode: err.statusCode
     });
      throw err;
    }
  }
  verifyPaymentSignature(orderId, paymentId, signature) {
    const body = orderId + '|' + paymentId;
    const expectedSignature = crypto
      .createHmac('sha256', RAZORPAY_KEY_SECRET)
      .update(body)
     .digest('hex');
    
    return expectedSignature === signature;
  }
  async verifyPayment(paymentData) {
    if (!this.useRazorpay) {
      return {
        success: true,
        testMode: true,
        message: 'Razorpay disabled - payment verification skipped in test mode'
      };
    }

    try {
      const { razorpay_order_id, razorpay_payment_id, razorpay_signature, appointmentId } = paymentData;
      const isValidSignature = this.verifyPaymentSignature(
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature
      );

      if (!isValidSignature) {
        console.error('❌ Razorpay signature verification failed');
        throw new Error('Payment verification failed - Invalid signature');
     }

      console.log('✅ Razorpay signature verified');
      const appointment = await Appointment.findById(appointmentId);
      if (!appointment) {
        throw new Error('Appointment not found');
      }
      if (appointment.paymentStatus === 'completed') {
        console.log(`ℹ️ Payment already verified and completed for appointment: ${appointmentId}`);
        return {
          success: true,
          verified: true,
          alreadyCompleted: true,
          appointment,
          paymentDetails: {
            orderId: razorpay_order_id,
            paymentId: razorpay_payment_id,
            amount: appointment.paymentDetails?.amount || 0,
            method: appointment.paymentDetails?.method || 'Razorpay'
          }
        };
      }
      const payment = await razorpay.payments.fetch(razorpay_payment_id);

      console.log('📦 Payment details:', payment);
      appointment.paymentStatus = 'completed';
     appointment.status = 'confirmed';
      appointment.razorpayPaymentId = razorpay_payment_id;
      appointment.razorpaySignature = razorpay_signature;
      appointment.paymentDetails = {
        razorpayOrderId: razorpay_order_id,
        razorpayPaymentId: razorpay_payment_id,
        amount: payment.amount / 100, 
        currency: payment.currency,
       method: payment.method,
        bank: payment.bank,
        wallet: payment.wallet,
        vpa: payment.vpa,
       email: payment.email,
        contact: payment.contact,
        status: payment.status,
        paidAt: new Date()
      };
      await appointment.save();

      console.log(`✅ Payment completed for appointment ${appointmentId}`);
      try {
        const { awardLoyaltyPoints } = require('../utils/loyaltyHelper');
        const populatedApt = await Appointment.findById(appointmentId).populate('doctorId');
        await awardLoyaltyPoints(
         appointment.userId,
          'appointment',
          appointmentId,
          null,
         `Booked appointment with Dr. ${populatedApt.doctorId?.name || 'Doctor'}`
        );
     } catch (loyaltyErr) {
        console.error('❌ Failed to award loyalty points during verifyPayment:', loyaltyErr.message);
      }

      return {
        success: true,
        verified: true,
        appointment: appointment,
        paymentDetails: {
          orderId: razorpay_order_id,
          paymentId: razorpay_payment_id,
          amount: payment.amount / 100,
          method: payment.method
        }
      };

    } catch (error) {
      console.error('❌ Error verifying Razorpay payment:', error);
      throw error;
    }
  }
  async processRefund(appointmentId, reason = 'Appointment cancelled') {
   if (!this.useRazorpay) {
      const appointment = await Appointment.findById(appointmentId);
      if (appointment) {
        appointment.status = 'cancelled';
        await appointment.save();
        return {
          success: true,
          testMode: true,
          message: 'Appointment cancelled (test mode - no refund needed)'
        };
     }
      throw new Error('Appointment not found');
    }

    try {
      const appointment = await Appointment.findById(appointmentId);
      
     if (!appointment || !appointment.razorpayPaymentId) {
        throw new Error('No payment found for this appointment');
      }

      if (appointment.paymentStatus !== 'completed') {
        throw new Error('Cannot refund incomplete payment');
      }
      const refund = await razorpay.payments.refund(appointment.razorpayPaymentId, {
        amount: appointment.paymentDetails.amount * 100, 
        notes: {
          reason: reason,
          appointmentId: appointmentId
        }
      });
      appointment.paymentStatus = 'refunded';
      appointment.status = 'cancelled';
      appointment.refundDetails = {
        refundId: refund.id,
       amount: refund.amount / 100,
        reason: reason,
        status: refund.status,
        refundedAt: new Date()
     };
      await appointment.save();

      console.log(`✅ Refund processed for appointment ${appointmentId}: ${refund.id}`);

      return {
        success: true,
        refundId: refund.id,
        amount: refund.amount / 100,
        status: refund.status
      };

    } catch (error) {
      console.error('❌ Error processing refund:', error);
      throw error; 
    }
  }
  async getPaymentHistory(userId) {
    try {
      const appointments = await Appointment.find({ 
        userId: userId,
        paymentStatus: { $in: ['completed', 'refunded', 'refund_requested'] }
     })
      .populate('doctorId', 'name specialization')
      .populate('clinicId', 'name')
      .sort({ createdAt: -1 });

      return appointments.map(apt => ({
        id: apt._id,
        doctor: apt.doctorId?.name || 'Unknown',
        specialization: apt.doctorId?.specialization || 'General',
        clinic: apt.clinicId?.name,
        date: apt.date,
        time: apt.time,
        amount: apt.paymentDetails?.amount || 0,
        currency: apt.paymentDetails?.currency || this.currency,
        status: apt.paymentStatus,
        method: apt.paymentDetails?.method,
        paidAt: apt.paymentDetails?.paidAt,
        refundDetails: apt.refundDetails
      }));

    } catch (error) { 
      console.error('Error fetching payment history:', error);
      throw error;
    }
  }
  getConfig() {
    return {
      paymentsEnabled: Boolean(this.useRazorpay), 
      keyId: this.useRazorpay ? RAZORPAY_KEY_ID : null,
      testMode: RAZORPAY_MODE === 'test',
      liveMode: IS_LIVE_MODE,
      currency: this.currency,
     platformFeePercentage: this.platformFeePercentage,
      gstPercentage: this.gstPercentage
    };
  }
}

module.exports = new RazorpayService();
