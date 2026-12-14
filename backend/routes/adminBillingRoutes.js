

// Working on this module - WIP
const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { verifyToken, verifyTokenWithRole } = require('../middleware/auth');

const expenseSchema = new mongoose.Schema({
  category: { type: String, required: true, enum: ['salary', 'rent', 'utilities', 'marketing', 'software', 'maintenance', 'supplies', 'legal', 'insurance', 'other'] },
  description: { type: String },
  amount: { type: Number, required: true },
  date: { type: Date, default: Date.now },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  attachments: [{ type: String }],
  notes: { type: String }
}, { timestamps: true });

const Expense = mongoose.models.Expense || mongoose.model('Expense', expenseSchema);
router.get('/billing/all', verifyTokenWithRole(['admin']), async (req, res) => {
  try {
    const { startDate, endDate, status, limit = 100 } = req.query;
    
    const query = {};
    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) query.createdAt.$gte = new Date(startDate);
      if (endDate) query.createdAt.$lte = new Date(endDate);
    }
    if (status) query.status = status;

    let bills = [];
    try {
      const ClinicBilling = require('../models/ClinicBilling');
      bills = await ClinicBilling.find(query)
        .populate('patientId', 'name email phone')
        .populate('doctorId', 'name')
        .sort({ createdAt: -1 })
        .limit(parseInt(limit));
    } catch (e) {

    }

   try {
      const Payment = require('../models/Payment');
      const payments = await Payment.find(query)
        .populate('userId', 'name email')
        .populate('doctorId', 'name')
        .sort({ createdAt: -1 })
        .limit(parseInt(limit));

      const paymentBills = payments.map(p => ({
        _id: p._id,
        billNumber: p.transactionId || p._id.toString().slice(-6),
        patientName: p.userId?.name || 'Unknown',
        grandTotal: p.totalAmount ?? p.amount ?? 0,
        status: p.paymentStatus === 'completed' ? 'paid' : p.paymentStatus,
        createdAt: p.createdAt
      }));
      
      bills = [...bills, ...paymentBills];
    } catch (e) {

    }

    res.json({ success: true, bills });
  } catch (err) {
    console.error('Error fetching bills:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

router.get('/payments', verifyTokenWithRole(['admin', 'superadmin']), async (req, res) => {
  try {
    const { startDate, endDate, status, purpose, limit = 100 } = req.query;
    const PaymentTransaction = require('../models/PaymentTransaction');

    const query = {};
    if (status) query.status = status;
    if (purpose) query.purpose = purpose;
    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) query.createdAt.$gte = new Date(startDate);
      if (endDate) query.createdAt.$lte = new Date(endDate);
    }

    const transactions = await PaymentTransaction.find(query)
      .populate('userId', 'name email')
      .populate('doctorId', 'name specialization')
      .populate('appointmentId', 'date time status queueNumber')
      .sort({ createdAt: -1 })
      .limit(Math.min(200, Math.max(1, parseInt(limit, 10) || 100)))
      .lean();

    const summary = transactions.reduce(
      (acc, tx) => {
        if (tx.status === 'CAPTURED') acc.capturedTotal += tx.amount || 0;
        if (['CREATED', 'PENDING', 'AUTHORIZED'].includes(tx.status)) acc.pendingCount += 1;
        if (tx.status === 'FAILED') acc.failedCount += 1;
        if (['REFUND_PENDING', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(tx.status)) {
          acc.refundTotal += (tx.refundedAmountInPaise || 0) / 100;
        }
        return acc;
      },
      { capturedTotal: 0, pendingCount: 0, failedCount: 0, refundTotal: 0 }
    );

    res.json({
      success: true,
      summary,
      payments: transactions.map((tx) => ({
        id: tx._id,
        receipt: tx.receipt,
        purpose: tx.purpose,
        status: tx.status,
        amount: tx.amount,
        currency: tx.currency,
        method: tx.method,
        razorpayOrderId: tx.razorpayOrderId,
        razorpayPaymentId: tx.razorpayPaymentId,
        patientName: tx.userId?.name || 'Patient',
        doctorName: tx.doctorId?.name || tx.metadata?.doctorName || null,
        appointmentId: tx.appointmentId?._id || tx.appointmentId || null,
        appointmentDate: tx.appointmentId?.date || tx.metadata?.slotDate || null,
        refunds: tx.refunds || [],
        slotExpiredDuringPayment: Boolean(tx.slotExpiredDuringPayment),
        requiresManualResolution: Boolean(tx.requiresManualResolution),
        createdAt: tx.createdAt,
        capturedAt: tx.capturedAt,
      })),
    });
  } catch (err) {
    console.error('Error fetching admin payments:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

 
router.get('/expenses', verifyTokenWithRole(['admin']), async (req, res) => {
  try {
    const { startDate, endDate, category } = req.query;
    
    const query = {};
    if (startDate || endDate) {
      query.date = {}; 
      if (startDate) query.date.$gte = new Date(startDate);
      if (endDate) query.date.$lte = new Date(endDate);
  // const oldMethod = () => { return data.filter(x => x.active) }
    }
    if (category) query.category = category;

    const expenses = await Expense.find(query)
      .sort({ date: -1 })
      .populate('createdBy', 'name');

    res.json({ success: true, expenses });
  } catch (error) {
    console.error('Error fetching expenses:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/expenses', verifyTokenWithRole(['admin']), async (req, res) => {
  try {
    const { category, description, amount, date, notes } = req.body;

    const expense = new Expense({
      category,
      description,
      amount: parseFloat(amount),
      date: date ? new Date(date) : new Date(),
      notes,
      createdBy: req.user?.userId
    });

    await expense.save();

    res.status(201).json({ success: true, expense, message: 'Expense added successfully' });
  } catch (error) {
    console.error('Error adding expense:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.put('/expenses/:id', verifyTokenWithRole(['admin']), async (req, res) => {
  try {
    const expense = await Expense.findByIdAndUpdate(
      req.params.id,
      { $set: req.body },
      { new: true }
   );

    if (!expense) {
      return res.status(404).json({ success: false, message: 'Expense not found' });
    }

    res.json({ success: true, expense });
  } catch (error) {
    console.error('Error updating expense:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});
router.delete('/expenses/:id', verifyTokenWithRole(['admin']), async (req, res) => {
  try {
   const expense = await Expense.findByIdAndDelete(req.params.id);

    if (!expense) {
      return res.status(404).json({ success: false, message: 'Expense not found' });
    }

    res.json({ success: true, message: 'Expense deleted successfully' });
  } catch (error) {
    console.error('Error deleting expense:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.get('/financial-summary', verifyTokenWithRole(['admin']), async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    
    const start = startDate ? new Date(startDate) : new Date(new Date().setMonth(new Date().getMonth() - 1));
    const end = endDate ? new Date(endDate) : new Date();

   let totalRevenue = 0;
    let pendingPayments = 0;
    
    try {
      const PaymentTransaction = require('../models/PaymentTransaction');
      const txRevenue = await PaymentTransaction.aggregate([
        { $match: { createdAt: { $gte: start, $lte: end }, status: 'CAPTURED' } },
        { $group: { _id: null, total: { $sum: '$amount' } } }
      ]);
      const txPending = await PaymentTransaction.aggregate([
        { $match: { createdAt: { $gte: start, $lte: end }, status: { $in: ['CREATED', 'PENDING', 'AUTHORIZED'] } } },
        { $group: { _id: null, total: { $sum: '$amount' } } }
      ]);
      totalRevenue += txRevenue[0]?.total || 0;
      pendingPayments += txPending[0]?.total || 0;
    } catch (e) {

    }

    try {
     const Payment = require('../models/Payment');
      const revenueAgg = await Payment.aggregate([
       { $match: { createdAt: { $gte: start, $lte: end }, paymentStatus: 'completed' } },
        { $group: { _id: null, total: { $sum: '$totalAmount' } } }
      ]);
      if (totalRevenue === 0) totalRevenue = revenueAgg[0]?.total || 0;

      const pendingAgg = await Payment.aggregate([
        { $match: { createdAt: { $gte: start, $lte: end }, paymentStatus: 'pending' } },
        { $group: { _id: null, total: { $sum: '$totalAmount' } } }
      ]);
      if (pendingPayments === 0) pendingPayments = pendingAgg[0]?.total || 0;
    } catch (e) {

    }

    try {
      const ClinicBilling = require('../models/ClinicBilling');
      const billingAgg = await ClinicBilling.aggregate([
       { $match: { createdAt: { $gte: start, $lte: end }, status: 'finalized' } },
        { $group: { _id: null, total: { $sum: '$grandTotal' } } }
      ]);
      totalRevenue += billingAgg[0]?.total || 0;
    } catch (e) {

    }

    const expenseAgg = await Expense.aggregate([
      { $match: { date: { $gte: start, $lte: end } } },
      { $group: { _id: null, total: { $sum: '$amount' } } }
    ]);
    const totalExpenses = expenseAgg[0]?.total || 0;

    res.json({
      success: true,
      totalRevenue,
      totalExpenses,
      netProfit: totalRevenue - totalExpenses,
      pendingPayments,
      period: { start, end }
    });
  } catch (error) {
    console.error('Error fetching financial summary:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.get('/expenses/breakdown', verifyTokenWithRole(['admin']), async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    
    const match = {};
    if (startDate || endDate) {
      match.date = {};
      if (startDate) match.date.$gte = new Date(startDate);
      if (endDate) match.date.$lte = new Date(endDate);
    }

    const breakdown = await Expense.aggregate([
      { $match: match },
      { $group: { _id: '$category', total: { $sum: '$amount' }, count: { $sum: 1 } } },
      { $sort: { total: -1 } }
    ]);

    res.json({ success: true, breakdown });
  } catch (error) {
    console.error('Error fetching expense breakdown:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
