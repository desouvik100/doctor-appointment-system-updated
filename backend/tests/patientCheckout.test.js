const mongoose = require('mongoose');
jest.mock('../middleware/auth', () => ({ verifyToken: jest.fn() }));
jest.mock('../config/paymentConfig', () => ({ USE_RAZORPAY_PAYMENTS: true, RAZORPAY_KEY_ID: 'test', RAZORPAY_KEY_SECRET: 'test' }));
const mockCreateLink = jest.fn();
const mockFetchLink = jest.fn();
jest.mock('razorpay', () => jest.fn(() => ({ paymentLink: { create: mockCreateLink, fetch: mockFetchLink } })));
const router = require('../routes/patientCheckoutRoutes');
const Model = mongoose.model('PatientCheckout');
const run = async (path, body) => {
  const route = router.stack.find(layer => layer.route?.path === path).route;
  const res = { json: jest.fn(), status: jest.fn().mockReturnThis(), sendStatus: jest.fn() };
  await route.stack[0].handle({ user: { id: 'patient' }, body, params: { id: 'order' } }, res);
  return res;
};
const cart = { purpose: 'lab', method: 'razorpay', itemIds: ['1','2'], requestId: 'request-12345' };
afterEach(() => jest.restoreAllMocks());
test('server prices both items in paise independently of a supplied total', async () => {
  jest.spyOn(Model,'findById').mockResolvedValue(null);
  jest.spyOn(Model,'create').mockResolvedValue({ id: 'order', save: jest.fn() });
  mockCreateLink.mockResolvedValue({ id: 'link', short_url: 'https://example.org/pay' });
  await run('/', { ...cart, amount: 1 });
  expect(mockCreateLink).toHaveBeenCalledWith(expect.objectContaining({ amount: 79800, currency: 'INR' }));
});
test('duplicate cart entries are rejected', async () => {
  expect((await run('/', { ...cart, itemIds: ['1','1'] })).status).toHaveBeenCalledWith(400);
});
test('retrying a settled booking returns its original identifier', async () => {
  jest.spyOn(Model,'findById').mockResolvedValue({ ...cart, amount: 79800, items: cart.itemIds, status: 'confirmed' });
  expect((await run('/',cart)).json).toHaveBeenCalledWith(expect.objectContaining({status:'confirmed'}));
});
test('a paid link for another reference cannot settle the checkout', async () => {
  jest.spyOn(Model,'findOne').mockResolvedValue({ id:'order',status:'pending', amount:79800,linkId:'link' });
  mockFetchLink.mockResolvedValue({status:'paid',reference_id:'different',currency:'INR',amount_paid:79800,amount:79800});
  expect((await run('/:id/confirm',{})).json).toHaveBeenCalledWith({status:'pending'});
});
