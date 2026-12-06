import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

const normalizeKey = (service = 'default') =>
  `hs_${String(service).replace(/[^a-zA-Z0-9._-]/g, '_')}`;

export async function setGenericPassword(username, password, options = {}) {
  const key = normalizeKey(options.service || 'default');
  const payload = JSON.stringify({ username, password });
  try {
    await SecureStore.setItemAsync(key, payload);
    return true;
  } catch (error) {
    try {
      await AsyncStorage.setItem(key, payload);
      return true;
    } catch {
      throw error;
    }
  }
}

export async function getGenericPassword(options = {}) {
  const key = normalizeKey(options.service || 'default');
  try {
    const raw = await SecureStore.getItemAsync(key);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch {
    // Fall back to AsyncStorage if SecureStore is unavailable
  }
  try {
    const rawFallback = await AsyncStorage.getItem(key);
    if (rawFallback) {
      return JSON.parse(rawFallback);
    }
  } catch {
    // Ignore parse/storage error
  }
  return false;
}

export async function resetGenericPassword(options = {}) {
  const key = normalizeKey(options.service || 'default');
  try {
    await SecureStore.deleteItemAsync(key);
  } catch {
    // Ignore SecureStore delete error
  }
  try {
    await AsyncStorage.removeItem(key);
  } catch {
    // Ignore AsyncStorage remove error
  }
  return true;
}

export default {
  setGenericPassword,
  getGenericPassword,
  resetGenericPassword,
};
