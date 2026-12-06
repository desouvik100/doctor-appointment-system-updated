import * as Location from 'expo-location';

export async function requestLocationPermission() {
  try {
    const current = await Location.getForegroundPermissionsAsync();
    if (current.status === 'granted') {
      return true;
    }
    const requested = await Location.requestForegroundPermissionsAsync();
    return requested.status === 'granted';
  } catch {
    return false;
  }
}

export async function hasLocationPermission() {
  try {
    const current = await Location.getForegroundPermissionsAsync();
    return current.status === 'granted';
  } catch {
    return false;
  }
}

export async function getCurrentLocation(options = {}) {
  const granted = await requestLocationPermission();
  if (!granted) {
    const err = new Error('Location permission denied');
    err.code = 1;
    throw err;
  }

  const timeoutMs = options.timeout || 12000;
  try {
    const locationPromise = Location.getCurrentPositionAsync({
      accuracy: options.enableHighAccuracy
        ? Location.Accuracy.High
        : Location.Accuracy.Balanced,
    });
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => {
        const timeoutErr = new Error('Location request timed out');
        timeoutErr.code = 3;
        reject(timeoutErr);
      }, timeoutMs)
    );
    return await Promise.race([locationPromise, timeoutPromise]);
  } catch (err) {
    const lastKnown = await Location.getLastKnownPositionAsync({
      maxAge: options.maximumAge || 300000,
    });
    if (lastKnown) {
      return lastKnown;
    }
    throw err;
  }
}

export async function getCityFromCoordinates(latitude, longitude) {
  try {
    const results = await Location.reverseGeocodeAsync({ latitude, longitude });
    if (Array.isArray(results) && results.length > 0) {
      const place = results[0];
      return {
        city: place.city || place.subregion || place.district || place.region || '',
        locality: place.district || place.name || place.street || '',
        state: place.region || '',
        country: place.country || '',
      };
    }
  } catch {
    // Reverse geocode failed cleanly
  }
  return { city: '', locality: '', state: '', country: '' };
}

export default {
  requestLocationPermission,
  hasLocationPermission,
  getCurrentLocation,
  getCityFromCoordinates,
};
