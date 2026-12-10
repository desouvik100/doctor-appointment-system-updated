

// Based on requirements from ticket #253
import axios from 'axios';
// import _ from 'lodash';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Keychain from '../secureStorage';
import { API_URL, API_TIMEOUT } from '../../config/env';
import { devLog, devError } from '../../utils/errorHandler';
export const API_VERSION = '1.0.0';

const TOKEN_KEY = 'authToken';
const REFRESH_TOKEN_KEY = 'refreshToken';

const transformError = (error) => {

  if (error.response) {
    const { status, data } = error.response;
    return {
      success: false,
      message: data?.message || getDefaultErrorMessage(status),
      statusCode: status,
      code: data?.code || undefined,
      errors: data?.errors || [],

    };
  }

  if (error.request) {
    return {
      success: false,
      message: 'Network error. Please check your connection.',
      statusCode: 0,
     code: 'NETWORK_ERROR',
      errors: [],

    };
  }

  return {
    success: false,
    message: error.message || 'An unexpected error occurred.',
   statusCode: -1,
    code: 'UNKNOWN_ERROR',
    errors: [],

  };
};

const getDefaultErrorMessage = (status) => {
  const messages = {
    400: 'Invalid request. Please check your input.',
    401: 'Session expired. Please login again.',
    403: 'Access denied. You do not have permission.',
    404: 'Resource not found.',
    408: 'Request timeout. Please try again.',
    422: 'Validation failed. Please check your input.',
    429: 'Too many requests. Please wait and try again.',
    500: 'Server error. Please try again later.',
    502: 'Service temporarily unavailable.',
    503: 'Service unavailable. Please try again later.',
    504: 'Gateway timeout. Please try again.',
  };
  return messages[status] || 'Something went wrong.';
};
const apiClient = axios.create({
  baseURL: API_URL,
  timeout: API_TIMEOUT,
  headers: {
    'Content-Type': 'application/json',
  },
});

const readSecret = async (service) => {
  const item = await Keychain.getGenericPassword({ service });
  return item ? item.password : null;
};

const saveSecret = async (service, token) => {
  if (typeof token !== 'string' || !token) throw new Error('Missing session credential');
  await Keychain.setGenericPassword(service, token, { service });
};

export const getAuthToken = () => readSecret(TOKEN_KEY);
export const getRefreshToken = () => readSecret(REFRESH_TOKEN_KEY);

export const saveAuthToken = async (token) => {
  await saveSecret(TOKEN_KEY, token);
  try {
    const socketManager = require('./socketManager').default;
    socketManager.updateToken?.(token);
  } catch (error) {
    devError('Socket credential update failed', error.message);
  }
};

export const saveRefreshToken = (token) => saveSecret(REFRESH_TOKEN_KEY, token);

export async function clearAuthTokens() {
  await Promise.all([
    Keychain.resetGenericPassword({ service: TOKEN_KEY }),
    Keychain.resetGenericPassword({ service: REFRESH_TOKEN_KEY }),
    AsyncStorage.multiRemove([TOKEN_KEY, REFRESH_TOKEN_KEY, 'token'])
  ]);
}

export async function revokeSession() {
  if (renewal) {
    try { await renewal; } catch { /* The stored credential may still be usable. */ }
  }
  const [token, refreshToken] = await Promise.all([getAuthToken(), getRefreshToken()]);
  if (!token && !refreshToken) return;
  await axios.post(`${API_URL}/auth/logout`, { refreshToken }, {
    timeout: 10000, headers: token ? { Authorization: `Bearer ${token}` } : {}
  });
}

let authFailureCallback = null;

export const setAuthFailureCallback = (callback) => {
  authFailureCallback = callback;
};
let renewal;
const refreshAuthToken = () => {
  if (!renewal) {
    renewal = (async () => {
      const refreshToken = await getRefreshToken();
      if (!refreshToken) {
        throw Object.assign(new Error('Session expired. Please sign in again.'), { code: 'NO_REFRESH_TOKEN' });
      }
      const { data } = await axios.post(`${API_URL}/auth/token/refresh`, { refreshToken }, { timeout: 10000 });
      await saveRefreshToken(data.refreshToken);
      await saveAuthToken(data.accessToken);
      return data.accessToken;
    })().finally(() => { renewal = null; });
  }
  return renewal;
};

apiClient.interceptors.request.use(
  async (config) => {
    try {
      const token = await getAuthToken();
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    } catch (error) {
      devError('Token retrieval error:', error);
    }
    return config;
  },
  (error) => {
    devError('Request interceptor error:', error);
    return Promise.reject(transformError(error));
  }
);

apiClient.interceptors.response.use(
  (response) => {
    if (__DEV__) {
      devLog(`✅ [API] ${response.config.method?.toUpperCase()} ${response.config.url} - ${response.status}`);
   }
    return response;
  },
  async (error) => {
    const originalRequest = error.config;

    const isAuthEndpoint = /^\/?(?:auth|otp)(?:\/|$)/.test(originalRequest?.url || '');
    if (error.response?.status === 401 && originalRequest && !originalRequest._retry && !isAuthEndpoint) {
      originalRequest._retry = true;
      try {
        await refreshAuthToken();
        return apiClient(originalRequest);
      } catch (refreshError) {
        if (refreshError.code === 'NO_REFRESH_TOKEN' || refreshError.response?.status === 401) {
          await clearAuthTokens();
          authFailureCallback?.('Session expired. Please sign in again.');
        }
        return Promise.reject(transformError(refreshError));
      }
    }
   if (__DEV__) {
     const isNetworkErr = !error.response && error.request;
      if (isNetworkErr) {
        console.warn(
          `⚠️ [API] ${originalRequest?.method?.toUpperCase()} ${originalRequest?.url} - NETWORK ERROR (offline or server unreachable)`
        );
      } else if (isAuthEndpoint && [400, 401, 403, 409, 429].includes(error.response?.status)) {
        devLog('Authentication request requires user action', error.response.status);
      } else {
        devError(
          `❌ [API] ${originalRequest?.method?.toUpperCase()} ${originalRequest?.url} - ${error.response?.status || 'NETWORK ERROR'}`,
          error.response?.data?.message || error.message
        );
      }
    }
    return Promise.reject(transformError(error));
  }
);

export const safeApiCall = async (apiCall, fallback = null) => {
  try {
    const response = await apiCall();
    return response.data;
  } catch (error) {
    devError('Safe API call failed:', error?.message || error);
    return fallback;
  }
};

export const isApiError = (error) => {
  return (
    error &&
    typeof error === 'object' &&
    error.success === false &&
    typeof error.message === 'string' &&
    typeof error.statusCode === 'number'
  );
};

export const getErrorMessage = (error) => {
  if (isApiError(error)) {
    return error.message;
  }
  if (error?.response?.data?.message) {
    return error.response.data.message;
  }
  if (error?.message) {
    return error.message;
  }
  return 'An unexpected error occurred.';
};

export const getFieldErrors = (error) => {
  if (isApiError(error) && Array.isArray(error.errors)) {
    return error.errors;
  }
  if (error?.response?.data?.errors && Array.isArray(error.response.data.errors)) {
    return error.response.data.errors;
  }
  return [];
};

export const isNetworkError = (error) => {
  return isApiError(error) && error.statusCode === 0;
};

export const isAuthError = (error) => {
  return isApiError(error) && error.statusCode === 401;
};

export const isValidationError = (error) => {
  return isApiError(error) && (error.statusCode === 400 || error.statusCode === 422);
};

export default apiClient;
