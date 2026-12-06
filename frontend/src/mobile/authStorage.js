/**
 * Mobile and browser session helpers
 * Notification identifiers can use device preferences. Authentication stays in memory.
 */

import authState, { clearAuthState, getCredentials } from '../api/sessionStorage';
import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';

const isNative = Capacitor.isNativePlatform();

// Storage keys
const STORAGE_KEYS = {
  USER: 'user',
  ADMIN: 'admin',
  RECEPTIONIST: 'receptionist',
  FCM_TOKEN: 'fcm_token'
};

/**
 * Set item in storage
 */
export const setStorageItem = async (key, value) => {
  const stringValue = typeof value === 'string' ? value : JSON.stringify(value);
  
  if (key !== STORAGE_KEYS.FCM_TOKEN) return authState.setItem(key, stringValue);
  if (isNative) {
    await Preferences.set({ key, value: stringValue });
  } else {
    localStorage.setItem(key, stringValue);
  }
};

/**
 * Get item from storage
 */
export const getStorageItem = async (key) => {
  if (key !== STORAGE_KEYS.FCM_TOKEN) {
    const value = authState.getItem(key);
    try { return JSON.parse(value); } catch { return value; }
  }
  if (isNative) {
    const { value } = await Preferences.get({ key });
    if (!value) return null;
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  } else {
    const value = localStorage.getItem(key);
    if (!value) return null;
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }
};

/**
 * Remove item from storage
 */
export const removeStorageItem = async (key) => {
  if (key !== STORAGE_KEYS.FCM_TOKEN) return authState.removeItem(key);
  if (isNative) {
    await Preferences.remove({ key });
  } else {
    localStorage.removeItem(key);
  }
};

/**
 * Clear all storage
 */
export const clearStorage = async () => {
  clearAuthState();
  if (isNative) {
    await Preferences.clear();
  } else {
    localStorage.clear();
  }
};

// User-specific helpers
export const saveUser = (user) => setStorageItem(STORAGE_KEYS.USER, user);
export const getUser = () => getStorageItem(STORAGE_KEYS.USER);
export const removeUser = () => removeStorageItem(STORAGE_KEYS.USER);

export const saveAdmin = (admin) => setStorageItem(STORAGE_KEYS.ADMIN, admin);
export const getAdmin = () => getStorageItem(STORAGE_KEYS.ADMIN);
export const removeAdmin = () => removeStorageItem(STORAGE_KEYS.ADMIN);

export const saveReceptionist = (receptionist) => setStorageItem(STORAGE_KEYS.RECEPTIONIST, receptionist);
export const getReceptionist = () => getStorageItem(STORAGE_KEYS.RECEPTIONIST);
export const removeReceptionist = () => removeStorageItem(STORAGE_KEYS.RECEPTIONIST);

// FCM Token
export const saveFCMToken = (token) => setStorageItem(STORAGE_KEYS.FCM_TOKEN, token);
export const getFCMToken = () => getStorageItem(STORAGE_KEYS.FCM_TOKEN);

/**
 * Get current auth token from any logged-in user type
 */
export const getAuthToken = async () => getCredentials()?.token || null;

/**
 * Check if user is authenticated
 */
export const isAuthenticated = async () => {
  const token = await getAuthToken();
  return !!token;
};

/**
 * Logout - clear all auth data
 */
export const logout = async () => {
  await removeUser();
  await removeAdmin();
  await removeReceptionist();
};

export default {
  setStorageItem,
  getStorageItem,
  removeStorageItem,
  clearStorage,
  saveUser,
  getUser,
  removeUser,
  saveAdmin,
  getAdmin,
  removeAdmin,
  saveReceptionist,
  getReceptionist,
  removeReceptionist,
  saveFCMToken,
  getFCMToken,
  getAuthToken,
  isAuthenticated,
  logout
};
