import apiClient from './apiClient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getCityFromCoordinates } from '../locationService';

const FAVORITES_KEY = 'favorites';

const normalizeTime24 = (raw) => {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  const ampmMatch = trimmed.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (ampmMatch) {
    let h = Number(ampmMatch[1]);
    const m = ampmMatch[2];
    const p = ampmMatch[3].toUpperCase();
    if (p === 'AM') h = h === 12 ? 0 : h;
    else h = h === 12 ? 12 : h + 12;
    return `${String(h).padStart(2, '0')}:${m}`;
  }
  const h24 = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  return h24 ? `${String(Number(h24[1])).padStart(2, '0')}:${h24[2]}` : trimmed;
};

const buildScheduleSlotsFromSettings = (
  settings = {},
  dateStr,
  bookedTimesSet = new Set(),
  bookingControls = {}
) => {
  const isoMatch = typeof dateStr === 'string' && dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const targetDate = isoMatch
    ? new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]))
    : new Date();
  const now = new Date();
  const isToday = targetDate.toDateString() === now.toDateString();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const defaultDuration = Number(settings.slotDuration || 15);
  const bufferTime = Number(settings.bufferTime ?? 5);
  const slotMap = new Map();

  const pushWindow = (startTimeStr, endTimeStr, duration, slotType) => {
    if (!startTimeStr || !endTimeStr) return;
    const [startHour, startMin] = startTimeStr.split(':').map(Number);
    const [endHour, endMin] = endTimeStr.split(':').map(Number);
    if (Number.isNaN(startHour) || Number.isNaN(endHour)) return;

    let current = startHour * 60 + (startMin || 0);
    const end = endHour * 60 + (endMin || 0);
    const step = Math.max(5, Number(duration) || defaultDuration);

    while (current + step <= end) {
      const h = Math.floor(current / 60);
      const m = current % 60;
      const timeStr = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      const isPast = isToday && current <= nowMinutes + 5;
      const isBooked = bookedTimesSet.has(timeStr);

      if (slotMap.has(timeStr)) {
        const existing = slotMap.get(timeStr);
        if (existing.type !== slotType) {
          existing.type = 'both';
        }
        existing.available = existing.available && !isPast && !isBooked;
      } else {
        slotMap.set(timeStr, {
          time: timeStr,
          type: slotType,
          available: !isPast && !isBooked,
        });
      }
      current += step + bufferTime;
    }
  };

  const clinicEnabled =
    settings.inClinicConsultationEnabled !== false && !bookingControls?.clinicBookingPaused;
  const virtualEnabled =
    settings.virtualConsultationEnabled !== false && !bookingControls?.onlineBookingPaused;

  if (clinicEnabled) {
    pushWindow(
      settings.inClinicStartTime || '09:00',
      settings.inClinicEndTime || '19:00',
      settings.inClinicSlotDuration || 30,
      'in-clinic'
    );
  }

  if (virtualEnabled) {
    pushWindow(
      settings.virtualStartTime || '08:00',
      settings.virtualEndTime || '20:00',
      settings.virtualSlotDuration || 20,
      'virtual'
    );
  }

  return Array.from(slotMap.values()).sort((a, b) => a.time.localeCompare(b.time));
};

export const searchDoctors = async (params = {}) => {
  const response = await apiClient.get('/doctors', { params });
  return response.data;
};

export const getDoctorById = async (doctorId) => {
  const response = await apiClient.get(`/doctors/${doctorId}`);
  return response.data;
};

export const getDoctorProfile = async (doctorId) => {
  const response = await apiClient.get(`/doctors/${doctorId}/profile`);
  return response.data;
};

export const getDoctorReviews = async (doctorId, params = {}) => {
  const response = await apiClient.get(`/reviews/${doctorId}`, { params });
  return response.data;
};

export const getAvailableSlots = async (doctorId, date, fallbackDoctor = null) => {
  const response = await apiClient.get(`/doctors/${doctorId}/available-slots`, {
    params: { date, _t: Date.now() },
  });
  const data = response.data || {};

  if (data.available === true && (!Array.isArray(data.slots) || data.slots.length === 0)) {
    const settings = data.settings || fallbackDoctor?.consultationSettings;
    if (settings) {
      let bookedTimes = [];
      try {
        const bookedRes = await apiClient.get(`/appointments/booked-times/${doctorId}/${date}`, {
          params: { _t: Date.now() },
        });
        bookedTimes = Array.isArray(bookedRes?.data?.bookedTimes)
          ? bookedRes.data.bookedTimes
          : [];
      } catch {
        bookedTimes = [];
      }
      const bookedSet = new Set(bookedTimes.map(normalizeTime24).filter(Boolean));
      const derivedSlots = buildScheduleSlotsFromSettings(
        settings,
        date,
        bookedSet,
        fallbackDoctor?.bookingControls
      );
      return {
        ...data,
        slots: derivedSlots,
      };
    }
  }

  return data;
};

export const getDoctorSlots = async (doctorId, date) => {
  const response = await apiClient.get(`/doctors/${doctorId}/slots`, {
    params: { date },
  });
  return response.data;
};

export const getSpecializations = async () => {
  const response = await apiClient.get('/doctors/specializations/list');
  return response.data;
};

export const getNearbyDoctors = async (latitude, longitude, radius = 10, city = '') => {
  let resolvedCity = city;
  if (!resolvedCity && latitude != null && longitude != null) {
    const place = await getCityFromCoordinates(latitude, longitude);
    resolvedCity = place?.city || '';
  }
  const params = { latitude, longitude, radius };
  if (resolvedCity) {
    params.city = resolvedCity;
  }
  const response = await apiClient.get('/doctors/nearby', { params });
  return response.data;
};

export const getRecommendedDoctors = async (symptoms) => {
  const response = await apiClient.post('/doctors/recommend', { symptoms });
  return response.data;
};

export const getFavorites = async () => {
  const favorites = await AsyncStorage.getItem(FAVORITES_KEY);
  return favorites ? JSON.parse(favorites) : [];
};

export const addToFavorites = async (doctor) => {
  const docId = doctor?._id || doctor?.id;
  if (!docId) return getFavorites();
  const favorites = await getFavorites();
  const exists = favorites.find((f) => (f._id || f.id) === docId);

  if (!exists) {
    favorites.push({
      _id: docId,
      name: doctor.name,
      specialization: doctor.specialization,
      photo: doctor.photo || doctor.profilePhoto,
      rating: doctor.rating,
      fee: doctor.consultationFee ?? doctor.fee ?? null,
    });
    await AsyncStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
  }
  try {
    await apiClient.post(`/doctors/${docId}/favorite`);
  } catch {
    // Backend favorite endpoint optional
  }

  return favorites;
};

export const removeFromFavorites = async (doctorId) => {
  let favorites = await getFavorites();
  favorites = favorites.filter((f) => (f._id || f.id) !== doctorId);
  await AsyncStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
  try {
    await apiClient.delete(`/doctors/${doctorId}/favorite`);
  } catch {
    // Backend favorite endpoint optional
  }

  return favorites;
};

export const isFavorite = async (doctorId) => {
  const favorites = await getFavorites();
  return favorites.some((f) => (f._id || f.id) === doctorId);
};

export const toggleFavorite = async (doctor) => {
  const docId = doctor?._id || doctor?.id;
  if (!docId) return getFavorites();
  const isCurrentlyFavorite = await isFavorite(docId);

  if (isCurrentlyFavorite) {
    return await removeFromFavorites(docId);
  }
  return await addToFavorites(doctor);
};

export default {
  searchDoctors,
  getDoctorById,
  getDoctorProfile,
  getDoctorReviews,
  getDoctorSlots,
  getAvailableSlots,
  getSpecializations,
  getNearbyDoctors,
  getRecommendedDoctors,
  getFavorites,
  addToFavorites,
  removeFromFavorites,
  isFavorite,
  toggleFavorite,
};
