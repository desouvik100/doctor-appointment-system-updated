import { clearAuthState, getCredentials, setCredentials } from './sessionStorage';
import axios from 'axios';

// Web-only: Capacitor removed
const isNative = false;

// Production Backend URL
const PRODUCTION_URL = 'https://doctor-appointment-system-updated.onrender.com';

// API Base URL
const API_BASE_URL = process.env.REACT_APP_API_URL || (
  process.env.NODE_ENV === 'production'
    ? PRODUCTION_URL
    : 'http://localhost:5005'
);

if (process.env.NODE_ENV !== 'production') {
  console.log('API Base URL:', API_BASE_URL);
}

// Create axios instance
const axiosInstance = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
  timeout: 90000
});

// Wake up Render backend on app load (prevents cold-start on first login)
if (process.env.NODE_ENV === 'production') {
  setTimeout(() => {
    fetch(`${API_BASE_URL}/api/health`, {
      method: 'GET',
      signal: AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined,
    }).catch(() => {});
  }, 1000);
}

let renewal;
const refreshCredentials = (current) => {
  if (!renewal) {
    renewal = axios.post(`${API_BASE_URL}/api/auth/token/refresh`, { refreshToken: current.refreshToken }, {
      timeout: 10000
    }).then(({ data }) => {
      if (getCredentials() === current) setCredentials(data.token, data.refreshToken);
    }).finally(() => { renewal = null; });
  }
  return renewal;
};

export async function signOut() {
  if (renewal) {
    try { await renewal; } catch { /* Revocation can still use the stored credential. */ }
  }
  const current = getCredentials();
  if (!current) return;
  try {
    await axios.post(`${API_BASE_URL}/api/auth/logout`, { refreshToken: current.refreshToken }, {
      headers: { Authorization: `Bearer ${current.token}` }, timeout: 10000
    });
  } finally {
    clearAuthState();
  }
}

axiosInstance.interceptors.request.use(async (config) => {
  // Restrict bearer credentials to the configured HealthSync API origin.
  const target = new URL(axiosInstance.getUri(config), window.location.href);
  const apiOrigin = new URL(API_BASE_URL, window.location.href).origin;
  if (target.origin !== apiOrigin) {
    config.headers.delete('Authorization');
    return config;
  }
  const current = getCredentials();
  const authEntry = /^\/api\/(?:auth\/(?:[^/]+\/)?(?:login|google-signin|register|forgot-password|reset-password|setup-password|verify-reset-otp|send-registration-otp|verify-registration-otp)(?:\/|$)|otp(?:\/|$)|receptionists\/login|branch-staff\/login)/.test(target.pathname);
  if (current && !authEntry && Date.now() >= current.renewAt) {
    try { await refreshCredentials(current); }
    catch (error) {
      if (getCredentials() === current && error.response?.status === 401) {
        clearAuthState();
        window.location.reload();
      }
      throw error;
    }
  }
  const token = getCredentials()?.token;
  if (token && !authEntry) config.headers.set('Authorization', `Bearer ${token}`);
  if (authEntry) config.headers.delete('Authorization');
  return config;
});

// Response interceptor - handle auth errors
axiosInstance.interceptors.response.use(
  (response) => {
    const { token, refreshToken } = response.data || {};
    const path = new URL(axiosInstance.getUri(response.config), window.location.href);
    if (token && refreshToken && path.origin === new URL(API_BASE_URL, window.location.href).origin &&
        /^\/api\/(?:auth\/|receptionists\/login|branch-staff\/login)/.test(path.pathname)) {
      clearAuthState();
      setCredentials(token, refreshToken);
    }
    return response;
  },
  (error) => {
    if (error.response?.status === 401 && getCredentials() &&
        error.config?.headers?.get('Authorization') === `Bearer ${getCredentials().token}`) {
      clearAuthState();
      window.location.reload();
    }
    return Promise.reject(error);
  }
);

export default axiosInstance;
export { API_BASE_URL, isNative };
