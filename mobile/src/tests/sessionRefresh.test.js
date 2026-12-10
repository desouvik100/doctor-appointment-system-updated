jest.mock('axios', () => {
  const client = jest.fn();
  client.interceptors = { request: { use: jest.fn() }, response: { use: jest.fn() } };
  return { create: () => client, post: jest.fn() };
});
jest.mock('../services/secureStorage', () => ({
  getGenericPassword: jest.fn(),
  setGenericPassword: jest.fn(),
  resetGenericPassword: jest.fn(),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({ multiRemove: jest.fn() }));
jest.mock('../services/api/socketManager', () => ({ default: { updateToken: jest.fn() } }));
jest.mock('../utils/errorHandler', () => ({ devLog: jest.fn(), devError: jest.fn() }));
jest.mock('../config/env', () => ({ API_URL: 'http://localhost/api', API_TIMEOUT: 1000 }));

const axios = require('axios');
const secrets = require('../services/secureStorage');
const { devError } = require('../utils/errorHandler');
const { default: client, setAuthFailureCallback } = require('../services/api/apiClient');
const handle = client.interceptors.response.use.mock.calls[0][1];
const expired = () => ({
  config: { url: '/notifications/register-device', method: 'post' },
  response: { status: 401, data: { code: 'TOKEN_EXPIRED' } },
});
const signedOut = jest.fn();
global.__DEV__ = true;
test('invalid authentication codes are returned to the form without a development error overlay', async () => {
  const error = { config: { url: '/auth/account/doctor/registration/verify' }, response: { status: 400, data: { message: 'Invalid or expired OTP' } } };
  await expect(handle(error)).rejects.toMatchObject({ statusCode: 400 });
  expect(devError).not.toHaveBeenCalled();
  expect(axios.post).not.toHaveBeenCalled();
});
beforeEach(() => {
  jest.clearAllMocks();
  setAuthFailureCallback(signedOut);
  secrets.getGenericPassword.mockResolvedValue({ password: 'refresh' });
});
test('expired device registration refreshes and retries without an error overlay', async () => {
  axios.post.mockResolvedValue({ data: { refreshToken: 'rotated', accessToken: 'fresh' } });
  client.mockResolvedValue({ status: 200 });
  await expect(handle(expired())).resolves.toEqual({ status: 200 });
  expect(client).toHaveBeenCalledWith(expect.objectContaining({ _retry: true }));
  expect(devError).not.toHaveBeenCalled();
});
test('temporary refresh failure preserves credentials', async () => {
  axios.post.mockRejectedValue({ response: { status: 503 } });
  await expect(handle(expired())).rejects.toMatchObject({ statusCode: 503 });
  expect(secrets.resetGenericPassword).not.toHaveBeenCalled();
  expect(signedOut).not.toHaveBeenCalled();
});
test('rejected refresh credential ends the session', async () => {
  axios.post.mockRejectedValue({ response: { status: 401 } });
  await expect(handle(expired())).rejects.toMatchObject({ statusCode: 401 });
  expect(secrets.resetGenericPassword).toHaveBeenCalled();
  expect(signedOut).toHaveBeenCalledTimes(1);
});
