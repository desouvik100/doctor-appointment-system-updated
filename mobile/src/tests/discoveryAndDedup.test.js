const mockStorage = new Map();
const mockSecureMap = new Map();

jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (k) => (mockStorage.has(k) ? mockStorage.get(k) : null)),
  setItem: jest.fn(async (k, v) => { mockStorage.set(k, v); }),
  removeItem: jest.fn(async (k) => { mockStorage.delete(k); }),
  multiRemove: jest.fn(async (keys) => { keys.forEach((k) => mockStorage.delete(k)); }),
  getAllKeys: jest.fn(async () => Array.from(mockStorage.keys())),
}));
jest.mock('expo-secure-store', () => ({
  setItemAsync: jest.fn(async (k, v) => { mockSecureMap.set(k, v); }),
  getItemAsync: jest.fn(async (k) => (mockSecureMap.has(k) ? mockSecureMap.get(k) : null)),
  deleteItemAsync: jest.fn(async (k) => { mockSecureMap.delete(k); }),
}));
jest.mock('../utils/runtimeEnv', () => ({ isExpoGo: () => false }));
jest.mock('../config/env', () => ({ API_URL: 'http://localhost/api', API_TIMEOUT: 5000 }));
jest.mock('../utils/errorHandler', () => ({ devLog: jest.fn(), devError: jest.fn() }));
jest.mock('../services/api/socketManager', () => ({ default: { updateToken: jest.fn(), disconnect: jest.fn() } }));

const mockRawGet = jest.fn();
jest.mock('axios', () => {
  const client = jest.fn();
  client.get = (...args) => mockRawGet(...args);
  client.post = jest.fn();
  client.interceptors = { request: { use: jest.fn() }, response: { use: jest.fn() } };
  return {
    create: () => client,
    post: jest.fn(),
  };
});

const {
  isValidDoctorId,
  isValidDoctorRecord,
  filterValidDoctors,
  isDoctorCurrentlyOnline,
  formatDoctorRating,
  formatDoctorExperience,
  formatDoctorClinic,
  formatDoctorDistance,
} = require('../utils/doctorValidation');

const apiClientModule = require('../services/api/apiClient');
const apiClient = apiClientModule.default;

describe('Section 7: Doctor discovery validation & no fabricated metadata', () => {
  test('filters out placeholders, inactive, unapproved, and duplicate doctors', () => {
    const input = [
      { _id: 'avail_1', name: 'Dr. Fake', approvalStatus: 'approved', isActive: true },
      { _id: 'sample_2', name: 'Dr. Sample', approvalStatus: 'approved', isActive: true },
      { _id: '65f1a2b3c4d5e6f7a8b9c0d1', name: 'Dr. Pending', approvalStatus: 'pending', isActive: true },
      { _id: '65f1a2b3c4d5e6f7a8b9c0d2', name: 'Dr. Inactive', approvalStatus: 'approved', isActive: false },
      { _id: '65f1a2b3c4d5e6f7a8b9c0d3', name: 'Dr. Real', approvalStatus: 'approved', isActive: true },
      { id: '65f1a2b3c4d5e6f7a8b9c0d3', name: 'Dr. Real Dup', approvalStatus: 'approved', isActive: true },
    ];

    expect(isValidDoctorId({ _id: 'avail_1' })).toBe(false);
    expect(isValidDoctorRecord({ _id: '65f1a2b3c4d5e6f7a8b9c0d3', name: '' })).toBe(false);
    const valid = filterValidDoctors(input);
    expect(valid).toHaveLength(1);
    expect(valid[0]._id).toBe('65f1a2b3c4d5e6f7a8b9c0d3');
  });

  test('detects stale doctor online status using lastActiveAt', () => {
    const freshDoc = {
      _id: '65f1a2b3c4d5e6f7a8b9c0d3',
      name: 'Dr. Online',
      isOnline: true,
      lastActiveAt: new Date().toISOString(),
    };
    const staleDoc = {
      _id: '65f1a2b3c4d5e6f7a8b9c0d4',
      name: 'Dr. Stale',
      isOnline: true,
      lastActiveAt: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
    };
    expect(isDoctorCurrentlyOnline(freshDoc)).toBe(true);
    expect(isDoctorCurrentlyOnline(staleDoc)).toBe(false);
  });

  test('never invents fallback ratings, reviews, experience, clinic names, or distances', () => {
    expect(formatDoctorRating({})).toEqual({
      hasRating: false,
      display: 'New',
      count: 0,
      label: 'New',
    });
    expect(formatDoctorRating({ rating: 4.65, reviewCount: 18 })).toEqual({
      hasRating: true,
      display: '4.7',
      count: 18,
      label: '4.7 (18)',
    });
    expect(formatDoctorExperience({})).toBeNull();
    expect(formatDoctorExperience({ experience: 0 })).toBe('< 1 yr exp');
    expect(formatDoctorExperience({ yearsOfExperience: 7 })).toBe('7 yrs exp');
    expect(formatDoctorClinic({})).toBeNull();
    expect(formatDoctorClinic({ clinicId: { name: 'City Care' } })).toBe('City Care');
    expect(formatDoctorDistance({})).toBeNull();
    expect(formatDoctorDistance({ distance: 2.34 })).toBe('2.3 km');
  });
});

describe('Section 8: Mobile API in-flight GET deduplication & session isolation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    apiClientModule.bumpSessionEpoch();
  });

  test('coalesces concurrent identical GET requests while ignoring volatile _t timestamp', async () => {
    let resolveReq;
    mockRawGet.mockImplementationOnce(
      () => new Promise((resolve) => { resolveReq = resolve; })
    );

    const p1 = apiClient.get('/doctors', { params: { limit: 25, _t: 1001 } });
    const p2 = apiClient.get('/doctors', { params: { limit: 25, _t: 1002 } });

    expect(mockRawGet).toHaveBeenCalledTimes(1);
    resolveReq({ data: { doctors: [{ _id: 'doc1' }] } });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toEqual(r2);

    // After completion, next request executes freshly
    mockRawGet.mockResolvedValueOnce({ data: { doctors: [{ _id: 'doc2' }] } });
    const r3 = await apiClient.get('/doctors', { params: { limit: 25 } });
    expect(mockRawGet).toHaveBeenCalledTimes(2);
    expect(r3.data.doctors[0]._id).toBe('doc2');
  });

  test('isolates in-flight GET deduplication across session epoch changes and respects dedupe: false', async () => {
    let resolveFirst;
    mockRawGet.mockImplementationOnce(() => new Promise((r) => { resolveFirst = r; }));
    const oldSessionReq = apiClient.get('/appointments/my');

    apiClientModule.bumpSessionEpoch();
    mockRawGet.mockResolvedValueOnce({ data: { data: ['new-session-item'] } });
    const newSessionReq = apiClient.get('/appointments/my');

    expect(mockRawGet).toHaveBeenCalledTimes(2);
    const newRes = await newSessionReq;
    expect(newRes.data.data).toEqual(['new-session-item']);
    resolveFirst({ data: { data: ['old-session-item'] } });
    await oldSessionReq;

    mockRawGet.mockResolvedValue({ data: { ok: true } });
    await Promise.all([
      apiClient.get('/health', { dedupe: false }),
      apiClient.get('/health', { dedupe: false }),
    ]);
    expect(mockRawGet).toHaveBeenCalledTimes(4);
  });
});
