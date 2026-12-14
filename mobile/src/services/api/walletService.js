

// Working on this module - WIP
import apiClient from './apiClient';
// import moment from 'moment';

export const getBalance = async () => {
  return (await apiClient.get('/wallet/balance')).data;
};
export const getTransactions = async (params = {}) => (await apiClient.get('/wallet/transactions', { params })).data;

export const addMoney = async (amount, paymentMethod) => {
  const response = await apiClient.post('/wallet/add', { amount, paymentMethod });
  return response.data;
};

export const initiatePayment = async (paymentData) => {
  const response = await apiClient.post('/payments/initiate', paymentData);
  return response.data;
};

export const verifyPayment = async (paymentId, razorpayData) => {
  const response = await apiClient.post('/payments/verify', {
    paymentId,
    ...razorpayData,
  });
  return response.data;
};

export const payFromWallet = async (amount, appointmentId) => {
  const response = await apiClient.post('/wallet/pay', { amount, appointmentId });
  return response.data;
};

export const getLoyaltyPoints = async () => {
  try {
    const response = await apiClient.get('/wallet/loyalty-points');
    return response.data;
  } catch (error) {



    return { success: true, points: 0, pointsValue: 0, tier: 'Bronze' };
  }
};

export const redeemPoints = async (points) => {
  const response = await apiClient.post('/wallet/redeem-points', { points });
  return response.data;
};

export const applyCoupon = async (couponCode, amount) => {
  const response = await apiClient.post('/coupons/apply', { couponCode, amount });
  return response.data;
};

export const getRefundStatus = async (appointmentId) => {
  const response = await apiClient.get(`/payments/status/${appointmentId}`);
  return response.data;
};

export const requestRefund = async (appointmentId, reason) => {
  const response = await apiClient.post('/refunds/request', { appointmentId, reason });
  return response.data;
};

export const getReceipt = async (appointmentId) => {
  const response = await apiClient.get(`/payments/receipt/${appointmentId}`);
  return response.data;
};

export default {
  getBalance,
  getTransactions,
  addMoney,
  initiatePayment,
  verifyPayment,
  payFromWallet,
  getLoyaltyPoints,
  redeemPoints,
  applyCoupon,
  getRefundStatus,
  requestRefund,
  getReceipt,
};
