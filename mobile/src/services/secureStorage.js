import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

const normalizeKey = (service = 'default') =>
  `hs_${String(service).replace(/[^a-zA-Z0-9._-]/g, '_')}`;

export async function setGenericPassword(username, password, options = {}) {
  const key = normalizeKey(options.service || 'default');
  const payload = JSON.stringify({ username, password });
  await SecureStore.setItemAsync(key, payload);
  await AsyncStorage.removeItem(key);
  return true;
}

export async function getGenericPassword(usernameOptions = {}) {
  const key = normalizeKey(usernameOptions.service);
  try {
    await AsyncStorage.removeItem(key);
    const stored = await SecureStore.getItemAsync(key);
    if (!stored) return false;
    const parsed = JSON.parse(stored);
    if (!parsed || typeof parsed.password !== 'string') {
      await SecureStore.deleteItemAsync(key).catch(() => {});
      return false;
    }
    return parsed;
  } catch {
    await SecureStore.deleteItemAsync(key).catch(() => {});
    return false;
  }
}

export async function resetGenericPassword(options = {}) {
  const key = normalizeKey(options.service);
  await Promise.all([
    SecureStore.deleteItemAsync(key).catch(() => {}),
    AsyncStorage.removeItem(key).catch(() => {}),
  ]);
  return true;
}

export default { setGenericPassword, getGenericPassword, resetGenericPassword };
