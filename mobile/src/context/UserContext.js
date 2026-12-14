import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import apiClient, {
  clearAuthTokens,
  getAuthToken,
  getRefreshToken,
  saveAuthToken,
  saveRefreshToken,
  revokeSession,
  setAuthFailureCallback,
  bumpSessionEpoch,
  getSessionEpoch,
} from '../services/api/apiClient';
import { signOutFromSocialProviders } from '../services/socialAuthService';
import socketManager from '../services/api/socketManager';
import biometricService from '../services/biometricService';
import { resetToRoute } from '../navigation/navigationRef';
import { ToastInstance } from '../components/common/Toast';

const UserContext = createContext();

const BOOKING_DRAFT_PREFIX = 'hs_booking_draft_';
const BOOKING_DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

const PRIVATE_CACHE_EXACT_KEYS = [
  'user',
  'token',
  'userData',
  'appointments',
  'favorites',
  'favorite_doctors',
  'familyMembers',
  'notifications',
  'recentSearches',
  'healthRecords',
  'prescriptions',
  'walletData',
  'notificationSettings',
];

const PRIVATE_CACHE_PREFIXES = ['cache_', 'offline_', 'queue_', 'hs_booking_draft_'];

const resolveUserId = (u) => {
  if (!u || typeof u !== 'object') return null;
  const raw = u.id || u._id || u.userId;
  return raw ? String(raw) : null;
};

export const isPatientProfileIncomplete = (userData) => {
  if (!userData || typeof userData !== 'object') return false;
  const role = String(userData.role || userData.userType || 'patient').toLowerCase();
  if (role !== 'patient') return false;
  if (userData.needsProfileCompletion === true) return true;
  if (userData.authProvider !== 'google') return false;
  const hasPhone = typeof userData.phone === 'string' && userData.phone.trim().length > 0;
  return !hasPhone || !userData.termsAccepted || !userData.privacyPolicyAccepted;
};

const normalizeUser = (userData) => {
  if (!userData) return null;
  const resolvedId = userData.id || userData._id || userData.userId;
  return resolvedId
    ? { ...userData, id: String(resolvedId), _id: String(userData._id || resolvedId) }
    : userData;
};

const clearPrivateCaches = async ({ preserveUserDraftId = null } = {}) => {
  try {
    const keys = await AsyncStorage.getAllKeys();
    const keysToRemove = keys.filter((key) => {
      if (preserveUserDraftId && key === `${BOOKING_DRAFT_PREFIX}${preserveUserDraftId}`) {
        return false;
      }
      if (PRIVATE_CACHE_EXACT_KEYS.includes(key)) return true;
      return PRIVATE_CACHE_PREFIXES.some((prefix) => key.startsWith(prefix));
    });
    if (keysToRemove.length > 0) {
      await AsyncStorage.multiRemove(keysToRemove);
    }
  } catch (err) {
    console.warn('Cache cleanup warning:', err?.message);
  }
};

const readUserScopedDraft = async (userId) => {
  if (!userId) return null;
  const key = `${BOOKING_DRAFT_PREFIX}${userId}`;
  try {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || String(parsed.userId) !== String(userId) || !parsed.doctorId) {
      await AsyncStorage.removeItem(key);
      return null;
    }
    if (parsed.expiresAt && Date.now() > Number(parsed.expiresAt)) {
      await AsyncStorage.removeItem(key);
      return null;
    }
    return parsed;
  } catch {
    await AsyncStorage.removeItem(key).catch(() => {});
    return null;
  }
};

const persistUserScopedDraft = async (userId, draft) => {
  if (!userId) return null;
  const key = `${BOOKING_DRAFT_PREFIX}${userId}`;
  if (!draft) {
    await AsyncStorage.removeItem(key).catch(() => {});
    return null;
  }
  const now = Date.now();
  const scoped = {
    ...draft,
    userId: String(userId),
    updatedAt: draft.updatedAt || now,
    expiresAt: draft.expiresAt || now + BOOKING_DRAFT_TTL_MS,
  };
  await AsyncStorage.setItem(key, JSON.stringify(scoped)).catch(() => {});
  return scoped;
};

export const useUser = () => {
  const context = useContext(UserContext);
  if (!context) {
    throw new Error('useUser must be used within a UserProvider');
  }
  return context;
};

export const UserProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [bookingDraft, setBookingDraftState] = useState(null);
  const [loading, setLoading] = useState(true);
  const userRef = useRef(null);
  const loggingOutRef = useRef(false);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const setBookingDraft = useCallback((nextDraftOrUpdater) => {
    const activeUserId = resolveUserId(userRef.current);
    setBookingDraftState((prev) => {
      const nextDraft =
        typeof nextDraftOrUpdater === 'function' ? nextDraftOrUpdater(prev) : nextDraftOrUpdater;
      if (!activeUserId) {
        return null;
      }
      if (!nextDraft) {
        persistUserScopedDraft(activeUserId, null);
        return null;
      }
      if (nextDraft.userId && String(nextDraft.userId) !== String(activeUserId)) {
        return prev;
      }
      const scoped = {
        ...nextDraft,
        userId: String(activeUserId),
        updatedAt: Date.now(),
        expiresAt: Date.now() + BOOKING_DRAFT_TTL_MS,
      };
      persistUserScopedDraft(activeUserId, scoped);
      return scoped;
    });
  }, []);

  const clearBookingDraft = useCallback(() => {
    setBookingDraft(null);
  }, [setBookingDraft]);

  const loadUser = useCallback(async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      await AsyncStorage.multiRemove(['token', 'authToken', 'refreshToken', 'userData']);
      const token = await getAuthToken();

      if (userData && token) {
        const parsedUser = normalizeUser(JSON.parse(userData));
        const uid = resolveUserId(parsedUser);
        if (uid) {
          const restoredDraft = await readUserScopedDraft(uid);
          setUser({ ...parsedUser, token });
          setBookingDraftState(restoredDraft);
          // Reconcile profile completion status from backend when online so local cache cannot bypass gates.
          apiClient
            .get('/users/me', { dedupe: false })
            .then(async (res) => {
              const serverUser = res?.data;
              if (serverUser && (serverUser.id || serverUser._id)) {
                const merged = normalizeUser({ ...parsedUser, ...serverUser });
                await AsyncStorage.setItem('user', JSON.stringify(merged));
                userRef.current = { ...merged, token };
                setUser({ ...merged, token });
              }
            })
            .catch(() => {});
          return;
        }
      }
      if (userData && !token) {
        await AsyncStorage.removeItem('user');
      }
      setUser(null);
      setBookingDraftState(null);
    } catch (error) {
      console.error('Error loading user session:', error?.message);
      setUser(null);
      setBookingDraftState(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadUser();
  }, [loadUser]);

  // Verify token presence when returning to foreground so external revocation/wipe is respected.
  useEffect(() => {
    const sub = AppState.addEventListener('change', async (nextState) => {
      if (nextState === 'active' && userRef.current && !loggingOutRef.current) {
        const token = await getAuthToken().catch(() => null);
        if (!token && userRef.current) {
          setUser(null);
          setBookingDraftState(null);
          socketManager.disconnect?.(true);
          resetToRoute('Welcome');
        }
      }
    });
    return () => sub.remove();
  }, []);

  const login = useCallback(async (userData, token, refreshToken = null) => {
    try {
      if (!userData || !token) {
        throw new Error('Valid user profile and token are required for login');
      }
      const prevUserId = resolveUserId(userRef.current);
      const { token: _access, refreshToken: _refresh, ...profile } = normalizeUser(userData);
      const nextUserId = resolveUserId(profile);

      // Invalidate any pending requests and previous socket session before activating the new account.
      bumpSessionEpoch();
      socketManager.disconnect?.(true);

      await clearPrivateCaches({ preserveUserDraftId: nextUserId });
      if (prevUserId && prevUserId !== nextUserId) {
        setBookingDraftState(null);
      }

      await saveAuthToken(token);
      if (refreshToken) {
        await saveRefreshToken(refreshToken);
      }
      await AsyncStorage.setItem('user', JSON.stringify(profile));

      const fullUser = { ...profile, token };
      userRef.current = fullUser;
      setUser(fullUser);

      const userDraft = nextUserId ? await readUserScopedDraft(nextUserId) : null;
      setBookingDraftState(userDraft);
    } catch (error) {
      console.error('Error saving user session:', error?.message);
      throw error;
    }
  }, []);

  const logout = useCallback(async () => {
    if (loggingOutRef.current) return;
    loggingOutRef.current = true;
    const logoutEpoch = bumpSessionEpoch();
    try {
      const [tokenSnapshot, refreshSnapshot] = await Promise.all([
        getAuthToken().catch(() => null),
        getRefreshToken().catch(() => null),
      ]);

      setBookingDraftState(null);
      userRef.current = null;
      setUser(null);
      socketManager.disconnect?.(true);

      await clearAuthTokens();
      await clearPrivateCaches();
      await signOutFromSocialProviders();

      // Only revoke captured old session tokens so a slow logout cannot wipe a subsequent login.
      if (tokenSnapshot || refreshSnapshot) {
        try {
          await revokeSession(tokenSnapshot, refreshSnapshot);
        } catch {
          if (getSessionEpoch() === logoutEpoch) {
            ToastInstance.error(
              'Signed out on this device. Server session revocation could not be confirmed.'
            );
          }
        }
      }
    } catch (error) {
      console.error('Error logging out:', error?.message);
    } finally {
      loggingOutRef.current = false;
    }
  }, []);

  const logoutAndClearBiometrics = useCallback(async () => {
    try {
      await logout();
      await biometricService.disableBiometricLogin();
    } catch (error) {
      console.error('Error clearing biometrics:', error?.message);
    }
  }, [logout]);

  const updateUser = useCallback(async (updatedData) => {
    try {
      const newUser = normalizeUser({ ...userRef.current, ...updatedData });
      userRef.current = newUser;
      setUser(newUser);
      const { token: _token, refreshToken: _refresh, ...profile } = newUser;
      await AsyncStorage.setItem('user', JSON.stringify(profile));
    } catch (error) {
      console.error('Error updating user:', error?.message);
    }
  }, []);

  const refreshUser = useCallback(async () => {
    await loadUser();
  }, [loadUser]);

  useEffect(() => {
    setAuthFailureCallback(async () => {
      if (!userRef.current || loggingOutRef.current) return;
      await logout();
      ToastInstance.error('Session expired. Please log in again.');
      resetToRoute('Welcome');
    });
  }, [logout]);

  return (
    <UserContext.Provider
      value={{
        user,
        bookingDraft,
        setBookingDraft,
        clearBookingDraft,
        loading,
        login,
        logout,
        logoutAndClearBiometrics,
        updateUser,
        refreshUser,
        isLoggedIn: !!user,
      }}
    >
      {children}
    </UserContext.Provider>
  );
};
