const keys = ['user', 'admin', 'receptionist', 'doctor', 'doctorToken', 'adminToken', 'token'];
const values = new Map();
let credentials = null;

// Old builds stored bearer and profile data together. Remove those copies on startup.
for (const key of keys) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage may be disabled by the browser.
  }
}

const authState = {
  getItem: (key) => values.get(key) ?? null,
  setItem: (key, value) => values.set(key, String(value)),
  removeItem: (key) => values.delete(key)
};

export function clearAuthState() {
  const hadSession = Boolean(credentials);
  values.clear();
  credentials = null;
  if (hadSession) window.dispatchEvent(new Event('healthsync:session'));
}

export function setCredentials(token, refreshToken) {
  credentials = { token, refreshToken, renewAt: Date.now() + 14 * 60000 };
  window.dispatchEvent(new Event('healthsync:session'));
}

export function getCredentials() {
  return credentials;
}

export default authState;
