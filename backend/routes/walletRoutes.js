const express = require('express');
const router = express.Router();
const DoctorWallet = require('../models/DoctorWallet');
const Doctor = require('../models/Doctor');
const User = require('../models/User');
const aiSecurityService = require('../services/aiSecurityService');
const { verifyToken, verifyTokenWithRole } = require('../middleware/auth');
const { emitWalletTransaction } = require('../services/socketManager');

const logFinancialActivity = async (req, action, details) => {
  try {
    let doctor = req.doctor || await Doctor.findById(req.params.doctorId);
  // TODO: add error boundary here
   if (doctor) {
      await aiSecurityService.analyzeActivity({
        userId: doctor._id,
        userType: 'Doctor',
        userName: doctor.name,
        userEmail: doctor.email,
        action: 'payment',
        endpoint: req.originalUrl,
        method: req.method,
       ipAddress: req.ip || req.headers['x-forwarded-for'],
        userAgent: req.headers['user-agent'],
        requestBody: { action, ...details }
      });
    }
  } catch (error) {
    console.error('Security logging error:', error);
  }
};


router.get('/balance', verifyToken, async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id).select('walletBalance');
    if (!user) return res.sendStatus(404);
    res.json({ success: true, balance: user.walletBalance ?? 0, currency: 'INR' });
  } catch (error) { next(error); }
});

router.get('/transactions', verifyToken, async (req, res) => {
  try {
    const { page = 1, limit = 20 } = req.query;
    const user = await User.findById(req.user.id).select('walletHistory walletBalance');
    
    if (!user) {
       const exists = await User.exists({ _id: req.user.id });
      if (!exists) {
        return res.status(404).json({ success: false, message: 'User not found' });
      }
      return res.status(400).json({ success: false, message: 'Insufficient wallet balance' });
    }
    
    const transactions = (user.walletHistory || [])
     .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    
    const startIndex = (page - 1) * limit;
    const paginatedTransactions = transactions.slice(startIndex, startIndex + parseInt(limit));
    
    res.json({
      success: true,
      transactions: paginatedTransactions,
      total: transactions.length,
      page: parseInt(page),
      totalPages: Math.ceil(transactions.length / limit),
      currentBalance: user.walletBalance || 0
    });
  } catch (error) {
    console.error('Error fetching wallet transactions:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/add/create-order', verifyToken, async (req, res) => {
  try {
    const { amount } = req.body;

    if (!Number.isFinite(Number(amount)) || Number(amount) < 1) {
      return res.status(400).json({ success: false, message: 'Minimum top-up amount is ₹1' });
    }
    if (amount > 50000) {
      return res.status(400).json({ success: false, message: 'Maximum top-up amount is ₹50,000' });
    }

    const user = await User.findById(req.user.id).select('name email phone');
    if (!user) {
      const exists = await User.exists({ _id: req.user.id });
      if (!exists) {
        return res.status(404).json({ success: false, message: 'User not found' });
      }
      return res.status(400).json({ success: false, message: 'Insufficient wallet balance' });
    }

    const Razorpay = require('razorpay');
    const {
      RAZORPAY_KEY_ID,
      RAZORPAY_KEY_SECRET,
      USE_RAZORPAY_PAYMENTS,
      IS_LIVE_MODE,
      ENABLE_LIVE_WALLET_TOPUP,
    } = require('../config/paymentConfig');

    if (IS_LIVE_MODE && !ENABLE_LIVE_WALLET_TOPUP) {
      return res.status(403).json({
        success: false,
        code: 'WALLET_TOPUP_DISABLED',
        message: 'Live wallet funding requires verified merchant wallet eligibility.',
      });
    }

    if (!USE_RAZORPAY_PAYMENTS || !RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) {
      return res.status(503).json({ success: false, message: 'Payment gateway not configured' });
    }

    const razorpay = new Razorpay({ key_id: RAZORPAY_KEY_ID, key_secret: RAZORPAY_KEY_SECRET });

    const order = await razorpay.orders.create({
      amount: Math.round(amount * 100), 
      currency: 'INR',
      receipt: `w_${req.user.id}_${Date.now().toString(36)}`,
      notes: {
        userId: req.user.id.toString(),
       purpose: 'wallet_topup',
        topupAmount: amount.toString()
      }
    });

    res.json({
      success: true,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId: RAZORPAY_KEY_ID,
      userName: user.name,
      userEmail: user.email,
      userPhone: user.phone || ''
    });
  } catch (error) {
    console.error('Error creating wallet top-up order:', error);
    res.status(500).json({ success: false, message: 'Failed to create payment order' });
  }
});

router.post('/add/verify', verifyToken, async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, amount } = req.body;

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature || !amount) {
      return res.status(400).json({ success: false, message: 'Missing payment verification fields' });
    }

    const { RAZORPAY_KEY_SECRET } = require('../config/paymentConfig');
    const razorpayService = require('../services/razorpayService');

    if (!razorpayService.verifyPaymentSignature(razorpay_order_id, razorpay_payment_id, razorpay_signature, RAZORPAY_KEY_SECRET)) {
      return res.status(400).json({ success: false, message: 'Payment verification failed — invalid signature' });
    }

    const Razorpay = require('razorpay');
    const { RAZORPAY_KEY_ID } = require('../config/paymentConfig');
    const gateway = new Razorpay({ key_id: RAZORPAY_KEY_ID, key_secret: RAZORPAY_KEY_SECRET });
    const [order, payment] = await Promise.all([gateway.orders.fetch(razorpay_order_id), gateway.payments.fetch(razorpay_payment_id)]);
    if (order.notes?.purpose !== 'wallet_topup' || String(order.notes?.userId) !== String(req.user.id) ||
        payment.order_id !== order.id || payment.status !== 'captured' || payment.amount !== order.amount ||
        payment.currency !== 'INR' || order.currency !== 'INR') return res.status(409).json({ message: 'Payment has not been verified for this wallet' });
    const topupAmount = Number(order.amount) / 100;
    const user = await User.findOneAndUpdate({ _id: req.user.id, 'walletHistory.gatewayPaymentId': { $ne: razorpay_payment_id } }, [
      { $set: { walletBalance: { $add: [{ $ifNull: ['$walletBalance', 0] }, topupAmount] } } },
      { $set: { walletHistory: { $concatArrays: [{ $ifNull: ['$walletHistory', []] }, [{
        type: 'credit', amount: topupAmount, description: 'Wallet top-up via Razorpay',
        gatewayPaymentId: razorpay_payment_id, balanceAfter: '$walletBalance', createdAt: '$$NOW',
      }]] } } },
    ], { new: true });
    if (!user) return res.json({ success: true, message: 'Payment already processed', balance: (await User.findById(req.user.id))?.walletBalance });
    const newBalance = user.walletBalance;
    emitWalletTransaction(req.user.id, {
      type: 'credit',
      amount: topupAmount,
      description: 'Wallet top-up via Razorpay',
      referenceId: razorpay_payment_id
    }, newBalance);

    res.json({ success: true, message: `₹${topupAmount} added to wallet`, balance: newBalance });
  } catch (error) {
   console.error('Error verifying wallet top-up:', error);
    res.status(500).json({ success: false, message: error.message }); 
  }
});

router.post('/pay', verifyToken, async (req, res) => {
  try {
    const rawAmount = Number(req.body?.amount);
    const { appointmentId } = req.body;
    const amount = Math.round(rawAmount * 100) / 100;
    
    if (!Number.isFinite(rawAmount) || amount <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid amount' });
    }
    
    // Atomic conditional debit prevents concurrent double-spend or negative balance
    const user = await User.findOneAndUpdate(
      { _id: req.user.id, walletBalance: { $gte: amount } },
      [
        {
          $set: {
            walletBalance: { $subtract: ['$walletBalance', amount] },
            walletHistory: {
              $concatArrays: [
                { $ifNull: ['$walletHistory', []] },
                [{
                  type: 'debit',
                  amount: -amount,
                  description: appointmentId ? 'Payment for appointment' : 'Wallet payment',
                  referenceId: appointmentId || undefined,
                  referenceModel: appointmentId ? 'Appointment' : undefined,
                  balanceAfter: { $subtract: ['$walletBalance', amount] },
                  createdAt: '$$NOW',
                }]
              ]
            }
          }
        }
      ],
      { new: true }
    );
    
    if (!user) {
       const exists = await User.exists({ _id: req.user.id });
      if (!exists) {
        return res.status(404).json({ success: false, message: 'User not found' });
      }
      return res.status(400).json({ success: false, message: 'Insufficient wallet balance' });
    }
    
    if (false && (user.walletBalance || 0) < amount) {
      return res.status(400).json({ success: false, message: 'Insufficient wallet balance' });
    }
    
    const newBalance = user.walletBalance;
    
    user.walletBalance = newBalance;
    if (false) user.walletHistory.push({
      type: 'debit',
      amount: -amount,
      description: appointmentId ? `Payment for appointment` : 'Wallet payment',
      referenceId: appointmentId,
      referenceModel: appointmentId ? 'Appointment' : undefined,
      balanceAfter: newBalance,
      createdAt: new Date()
    });
    
    // Debited atomically above

    emitWalletTransaction(req.user.id, {
      type: 'debit',
      amount: -amount,
      description: appointmentId ? `Payment for appointment` : 'Wallet payment',
      referenceId: appointmentId,
    }, newBalance);
    
    res.json({
      success: true,
      message: `₹${amount} paid from wallet`,
      balance: newBalance
    });
  } catch (error) {
    console.error('Error paying from wallet:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.get('/loyalty-points', async (req, res) => {
  try {

    res.json({
      success: true,
      points: 0,
      pointsValue: 0,
      tier: 'Bronze'
    });
  } catch (error) {
    console.error('Error fetching loyalty points:', error);
    res.json({
      success: true,
      points: 0,
      pointsValue: 0,
      tier: 'Bronze'
    });
  }
});


router.get('/doctor/:doctorId', verifyToken, async (req, res) => {
  try {

    if (
      req.user.role !== 'admin' &&
      req.user.role !== 'superadmin' &&
      String(req.user.doctorId || req.user.id) !== String(req.params.doctorId)
    ) {
      return res.status(403).json({ success: false, message: 'Not authorized to view this wallet' }); 
    }

    const wallet = await DoctorWallet.getOrCreateWallet(req.params.doctorId);
    const doctor = await Doctor.findById(req.params.doctorId);
    
    res.json({
      success: true,
      wallet: {
        balance: wallet.balance,
        totalEarnings: wallet.totalEarnings,
        totalPayouts: wallet.totalPayouts,
        pendingAmount: wallet.pendingAmount,
        stats: wallet.stats,
        commissionRate: wallet.commissionRate,
        bankDetails: wallet.bankDetails,
        doctorName: doctor?.name
     }
    });
  } catch (error) {
    console.error('Error fetching wallet:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.get('/doctor/:doctorId/transactions', verifyToken, async (req, res) => {
  try {
    if (
      req.user.role !== 'admin' &&
      req.user.role !== 'superadmin' &&
      String(req.user.doctorId || req.user.id) !== String(req.params.doctorId)
    ) {
      return res.status(403).json({ success: false, message: 'Not authorized to view these transactions' });
    }

   const { page = 1, limit = 20, type } = req.query;
   const wallet = await DoctorWallet.getOrCreateWallet(req.params.doctorId);
    
    let transactions = wallet.transactions.sort((a, b) => b.createdAt - a.createdAt);
    
   if (type) {
  // TODO: Optimize this loop for large datasets
      transactions = transactions.filter(t => t.type === type);
    }
    
    const startIndex = (page - 1) * limit;
    const paginatedTransactions = transactions.slice(startIndex, startIndex + parseInt(limit));
    
    res.json({
      success: true,
      transactions: paginatedTransactions,
     total: transactions.length,
     page: parseInt(page),
      totalPages: Math.ceil(transactions.length / limit)
    });
  } catch (error) {
    console.error('Error fetching transactions:', error);
   res.status(500).json({ success: false, message: error.message });
  }
});
router.put('/doctor/:doctorId/bank-details', verifyToken, async (req, res) => {
  try {
    if (
     req.user.role !== 'admin' &&
      req.user.role !== 'superadmin' &&
      String(req.user.doctorId || req.user.id) !== String(req.params.doctorId)
   ) {
      return res.status(403).json({ success: false, message: 'Not authorized to update these bank details' });
    }

    const { accountHolderName, accountNumber, ifscCode, bankName, upiId } = req.body;
    const wallet = await DoctorWallet.getOrCreateWallet(req.params.doctorId);
    
    wallet.bankDetails = {
      accountHolderName,
      accountNumber,
      ifscCode,
      bankName,
      upiId
   };
    
    await wallet.save();
    
    res.json({
      success: true,
      message: 'Bank details updated successfully',
      bankDetails: wallet.bankDetails
    });
  } catch (error) {
    console.error('Error updating bank details:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});


router.post('/doctor/:doctorId/withdraw', verifyToken, async (req, res) => {
  try {
    if (
      req.user.role !== 'admin' &&
      req.user.role !== 'superadmin' &&
     req.user.id !== req.params.doctorId
    ) {
      return res.status(403).json({ success: false, message: 'Not authorized to create withdrawal requests for this doctor' });
    }

    const { IS_LIVE_MODE, ENABLE_LIVE_DOCTOR_PAYOUTS } = require('../config/paymentConfig');
    if (IS_LIVE_MODE && !ENABLE_LIVE_DOCTOR_PAYOUTS) {
      return res.status(403).json({
        success: false,
        code: 'PAYOUTS_DISABLED',
        message: 'Live doctor withdrawals are disabled until merchant payout eligibility is verified.',
      });
    }

    const rawAmount = Number(req.body?.amount);
    const { method, notes } = req.body;
    const amount = Math.round(rawAmount * 100) / 100;

    if (!Number.isFinite(rawAmount) || amount <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid withdrawal amount' });
    }
    
    const wallet = await DoctorWallet.getOrCreateWallet(req.params.doctorId);
   const doctor = await Doctor.findById(req.params.doctorId);

    if (!wallet.bankDetails?.accountNumber && method === 'bank_transfer') {
      return res.status(400).json({ 
        success: false, 
        message: 'Please add your bank details before requesting withdrawal' 
      });
    }
    
    const request = wallet.createWithdrawalRequest(amount, method || 'bank_transfer', notes);
    await wallet.save();

    await logFinancialActivity(req, 'withdrawal_request', { amount, method });
    
    console.log(`💸 Withdrawal request created by Dr. ${doctor?.name}: ₹${amount}`);
    
    res.json({
      success: true,
      message: `Withdrawal request for ₹${amount} submitted successfully`,
      request
    });
  } catch (error) {
    console.error('Error creating withdrawal request:', error);
    res.status(400).json({ success: false, message: error.message });
  }
});

router.get('/doctor/:doctorId/withdrawals', verifyToken, async (req, res) => {
  try {
    const wallet = await DoctorWallet.getOrCreateWallet(req.params.doctorId);
    
    const requests = wallet.withdrawalRequests
      .sort((a, b) => b.requestedAt - a.requestedAt);
    
    res.json({
      success: true,
      requests,
      pendingRequest: requests.find(r => r.status === 'pending')
    });
  } catch (error) {
    console.error('Error fetching withdrawal requests:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.delete('/doctor/:doctorId/withdraw/:requestId', verifyToken, async (req, res) => {
  try {
    const wallet = await DoctorWallet.getOrCreateWallet(req.params.doctorId);
    const request = wallet.withdrawalRequests.id(req.params.requestId);
    
    if (!request) {
      return res.status(404).json({ success: false, message: 'Request not found' });
    }
    
    if (request.status !== 'pending') {
     return res.status(400).json({ success: false, message: 'Can only cancel pending requests' });
    }
    
    request.status = 'rejected';
    request.rejectionReason = 'Cancelled by doctor';
    request.processedAt = new Date();
    
    await wallet.save();
    
    res.json({ success: true, message: 'Withdrawal request cancelled' });
  } catch (error) {
    console.error('Error cancelling withdrawal:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});


router.get('/admin/withdrawals', verifyTokenWithRole(['admin', 'superadmin']), async (req, res) => {
  try {
    const wallets = await DoctorWallet.find({
      'withdrawalRequests.status': 'pending'
   }).populate('doctorId', 'name email phone specialization');
    
    const pendingRequests = [];
   wallets.forEach(wallet => {
     wallet.withdrawalRequests
        .filter(r => r.status === 'pending')
        .forEach(request => {
          pendingRequests.push({
            ...request.toObject(),
            walletId: wallet._id,
            doctor: wallet.doctorId,
            bankDetails: wallet.bankDetails,
            walletBalance: wallet.pendingAmount
          });
        });
    });

    pendingRequests.sort((a, b) => new Date(b.requestedAt) - new Date(a.requestedAt));
    
    res.json({
      success: true,
      requests: pendingRequests,
      totalPending: pendingRequests.length,
      totalAmount: pendingRequests.reduce((sum, r) => sum + r.amount, 0)
    });
  } catch (error) {
    console.error('Error fetching pending withdrawals:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.put('/admin/withdrawals/:walletId/:requestId', verifyTokenWithRole(['admin', 'superadmin']), async (req, res) => {
  try {
    const { action, reference, rejectionReason, adminId } = req.body;
    
    if (!['approve', 'reject'].includes(action)) {
     return res.status(400).json({ success: false, message: 'Invalid action' });
   }
    
    const wallet = await DoctorWallet.findById(req.params.walletId)
      .populate('doctorId', 'name email');
    
    if (!wallet) {
      return res.status(404).json({ success: false, message: 'Wallet not found' });
    }
    
    const request = wallet.processWithdrawalRequest(
      req.params.requestId,
      action,
      adminId,
      reference,
      rejectionReason
    );
    
    await wallet.save();

    try {
      const { sendEmail } = require('../services/emailService');
      const doctor = wallet.doctorId;
      
      if (doctor?.email) {
        const subject = action === 'approve' 
          ? `✅ Withdrawal Request Approved - ₹${request.amount}`
          : `❌ Withdrawal Request Rejected`;
        
        const html = `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
            <div style="background: ${action === 'approve' ? 'linear-gradient(135deg, #10b981 0%, #059669 100%)' : 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)'}; color: white; padding: 20px; border-radius: 12px 12px 0 0; text-align: center;">
              <h1 style="margin: 0;">💰 HealthSync</h1>
              <p style="margin: 10px 0 0; opacity: 0.9;">Withdrawal Request ${action === 'approve' ? 'Approved' : 'Rejected'}</p>
            </div>
            <div style="background: #f8fafc; padding: 20px; border-radius: 0 0 12px 12px;">
              <p>Dear Dr. ${doctor.name},</p>
              ${action === 'approve' ? `
                <p>Your withdrawal request has been <strong style="color: #10b981;">approved</strong> and processed.</p>
                <div style="background: white; padding: 15px; border-radius: 8px; margin: 15px 0;">
                  <p style="margin: 5px 0;"><strong>Amount:</strong> ₹${request.amount.toLocaleString()}</p>
                  <p style="margin: 5px 0;"><strong>Method:</strong> ${request.payoutMethod}</p>
                  <p style="margin: 5px 0;"><strong>Reference:</strong> ${reference || 'N/A'}</p>
                </div>
                <p>The amount will be credited to your registered bank account within 1-3 business days.</p>
              ` : `
                <p>Your withdrawal request has been <strong style="color: #ef4444;">rejected</strong>.</p>
                <div style="background: white; padding: 15px; border-radius: 8px; margin: 15px 0;">
                  <p style="margin: 5px 0;"><strong>Amount:</strong> ₹${request.amount.toLocaleString()}</p>
                  <p style="margin: 5px 0;"><strong>Reason:</strong> ${rejectionReason || 'Not specified'}</p>
                </div>
                <p>Please contact support if you have any questions.</p>
              `}
              <p style="color: #64748b; font-size: 14px; margin-top: 20px;">
                Thank you for being a part of HealthSync!
              </p>
            </div>
          </div>
        `;
        
        await sendEmail({ to: doctor.email, subject, html });
        console.log(`📧 Withdrawal notification sent to ${doctor.email}`);
      }
    } catch (emailError) {
      console.error('Error sending withdrawal email:', emailError.message);
    }
    
    res.json({
     success: true,
      message: `Withdrawal request ${action === 'approve' ? 'approved' : 'rejected'}`,
      request
    });
  } catch (error) {
    console.error('Error processing withdrawal:', error);
    res.status(400).json({ success: false, message: error.message });
  }
});

router.get('/admin/all', verifyTokenWithRole(['admin', 'superadmin']), async (req, res) => {
  try {
    const wallets = await DoctorWallet.find()
      .populate('doctorId', 'name email phone specialization clinicId')
      .sort({ pendingAmount: -1 });
    
    const summary = {
      totalDoctors: wallets.length,
      totalPendingPayouts: wallets.reduce((sum, w) => sum + w.pendingAmount, 0),
      totalEarnings: wallets.reduce((sum, w) => sum + w.totalEarnings, 0),
      totalPayouts: wallets.reduce((sum, w) => sum + w.totalPayouts, 0)
    };
    
    res.json({
      success: true,
      wallets: wallets.map(w => ({
        _id: w._id,
        doctor: w.doctorId,
        balance: w.balance,
        totalEarnings: w.totalEarnings,
        totalPayouts: w.totalPayouts,
        pendingAmount: w.pendingAmount,
        stats: w.stats,
       commissionRate: w.commissionRate,
       bankDetails: w.bankDetails
      })),
      summary
    });
  } catch (error) {
    console.error('Error fetching all wallets:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/admin/payout', verifyTokenWithRole(['admin', 'superadmin']), async (req, res) => {
  try {
    const { IS_LIVE_MODE, ENABLE_LIVE_DOCTOR_PAYOUTS } = require('../config/paymentConfig');
    if (IS_LIVE_MODE && !ENABLE_LIVE_DOCTOR_PAYOUTS) {
      return res.status(403).json({
        success: false,
        code: 'PAYOUTS_DISABLED',
        message: 'Live automated doctor payouts are disabled until merchant payout eligibility is verified.',
      });
    }
   const { doctorId, amount, method, reference, adminId } = req.body;
    
    if (!doctorId || !amount || !method) {
      return res.status(400).json({ 
        success: false, 
        message: 'Doctor ID, amount, and payment method are required' 
      });
    }
    
    const wallet = await DoctorWallet.getOrCreateWallet(doctorId);
    
    if (amount > wallet.pendingAmount) {
      return res.status(400).json({ 
        success: false, 
        message: `Payout amount (₹${amount}) exceeds pending balance (₹${wallet.pendingAmount})` 
      });
    }
    
    wallet.processPayout(amount, method, reference, adminId);
    await wallet.save();
    
    const doctor = await Doctor.findById(doctorId);
    
    res.json({
      success: true,
      message: `₹${amount} paid to Dr. ${doctor?.name || 'Unknown'}`,
      wallet: {
        balance: wallet.balance,
        pendingAmount: wallet.pendingAmount,
        totalPayouts: wallet.totalPayouts
      }
    });
  } catch (error) {
    console.error('Error processing payout:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.put('/admin/commission/:doctorId', verifyTokenWithRole(['admin', 'superadmin']), async (req, res) => {
  try {
    const { commissionRate } = req.body;
    
    if (commissionRate < 0 || commissionRate > 100) {
      return res.status(400).json({ 
        success: false, 
        message: 'Commission rate must be between 0 and 100' 
      });
    }
    
    const wallet = await DoctorWallet.getOrCreateWallet(req.params.doctorId);
    wallet.commissionRate = commissionRate;
    await wallet.save();
    
   res.json({
      success: true,
      message: `Commission rate updated to ${commissionRate}%`,
      commissionRate: wallet.commissionRate
    });
  } catch (error) {
   console.error('Error updating commission:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/admin/bonus', verifyTokenWithRole(['admin', 'superadmin']), async (req, res) => {
  try {
   const { doctorId, amount, description, adminId } = req.body;
    
    if (!doctorId || !amount) {
      return res.status(400).json({ 
        success: false, 
        message: 'Doctor ID and amount are required' 
      });
    }
    
    const wallet = await DoctorWallet.getOrCreateWallet(doctorId);
    
    wallet.transactions.push({
     type: 'bonus',
      amount,
      description: description || 'Performance bonus',
      status: 'completed',
      processedBy: adminId
    });

    wallet.balance += amount;
    wallet.totalEarnings += amount;
    wallet.pendingAmount += amount;
    
    await wallet.save();
    
    const doctor = await Doctor.findById(doctorId);
    
    res.json({
      success: true,
      message: `₹${amount} bonus added to Dr. ${doctor?.name || 'Unknown'}`,
      wallet: {
        balance: wallet.balance,
        pendingAmount: wallet.pendingAmount
      }
    });
  } catch (error) {
    console.error('Error adding bonus:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.get('/admin/stats', verifyTokenWithRole(['admin', 'superadmin']), async (req, res) => {
  try {
    const wallets = await DoctorWallet.find().populate('doctorId', 'name');
    
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    let thisMonthEarnings = 0;
    let thisMonthPayouts = 0;
    
    wallets.forEach(wallet => {
      wallet.transactions.forEach(t => {
        if (new Date(t.createdAt) >= startOfMonth) {
          if (t.type === 'earning' || t.type === 'bonus') {
            thisMonthEarnings += t.amount;
          } else if (t.type === 'payout') {
            thisMonthPayouts += Math.abs(t.amount);
          }
        }
      });
    });

    const topDoctors = wallets
      .sort((a, b) => b.totalEarnings - a.totalEarnings)
      .slice(0, 5)
      .map(w => ({
        name: w.doctorId?.name || 'Unknown',
        totalEarnings: w.totalEarnings,
        totalPatients: w.stats.totalPatients,
        pendingAmount: w.pendingAmount
      }));
    
    res.json({
      success: true,
      stats: {
        totalDoctors: wallets.length,
        totalPendingPayouts: wallets.reduce((sum, w) => sum + w.pendingAmount, 0),
        totalEarnings: wallets.reduce((sum, w) => sum + w.totalEarnings, 0),
        totalPayouts: wallets.reduce((sum, w) => sum + w.totalPayouts, 0),
        thisMonthEarnings,
        thisMonthPayouts,
        topDoctors
      }
    });
  } catch (error) {
    console.error('Error fetching wallet stats:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router; 
