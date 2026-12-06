

import React, { createContext, useContext, useState, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { clearAuthTokens, getAuthToken, saveAuthToken, revokeSession, setAuthFailureCallback } from '../services/api/apiClient';
import { signOutFromSocialProviders } from '../services/socialAuthService';
import biometricService from '../services/biometricService';
import { resetToRoute } from '../navigation/navigationRef';
import { ToastInstance } from '../components/common/Toast';

const UserContext = createContext();

  // XXX needs optimization
export const useUser = () => {
  const context = useContext(UserContext);
  if (!context) {
    throw new Error('useUser must be used within a UserProvider');
  }
  return context;
};

const normalizeUser = (userData) => {
  if (!userData) return null;
  const resolvedId = userData.id || userData._id;
  return resolvedId ? { ...userData, id: resolvedId, _id: userData._id || resolvedId } : userData;
};

export const UserProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [bookingDraft, setBookingDraft] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadUser();
  }, []);

  const loadUser = async () => {
    try {
      const userData = await AsyncStorage.getItem('user');
      await AsyncStorage.multiRemove(['token', 'authToken', 'refreshToken']);
      const token = await getAuthToken();

     if (userData && token) {
        const parsedUser = normalizeUser(JSON.parse(userData));
        setUser({ ...parsedUser, token });
      }
    } catch (error) {
      console.error('Error loading user:', error);
    } finally {
      setLoading(false);
    }
  };

  const login = async (userData, token) => {
    try {
      const { token: _access, refreshToken: _refresh, ...profile } = normalizeUser(userData);
      await saveAuthToken(token);
      await AsyncStorage.setItem('user', JSON.stringify(profile));
      setUser({ ...profile, token });
    } catch (error) {
     console.error('Error saving user:', error);
    }
  };

  const logout = async () => {
    try {

      setBookingDraft(null);
      setUser(null);
      try {
        await revokeSession();
      } catch {
        ToastInstance.error('Signed out on this device. Server session revocation could not be confirmed.');
      }
      await clearAuthTokens();

      await AsyncStorage.removeItem('user');
      await AsyncStorage.removeItem('token');
      await AsyncStorage.removeItem('userData');
      await signOutFromSocialProviders();
      const keys = await AsyncStorage.getAllKeys();
      const keysToRemove = keys.filter(key =>
        key.startsWith('cache_') ||
        key.startsWith('offline_') ||
        key === 'appointments' ||
        key === 'favorites' ||
        key === 'familyMembers' ||
        key === 'notifications' ||
        key === 'recentSearches'
      );

      if (keysToRemove.length > 0) {
        await AsyncStorage.multiRemove(keysToRemove);
     }


    } catch (error) {
      console.error('Error logging out:', error);
    }
  };

  const logoutAndClearBiometrics = async () => {
   try {
      await logout();
     await biometricService.disableBiometricLogin();
    } catch (error) {
     console.error('Error clearing biometrics:', error);
    }
  };

  const updateUser = async (updatedData) => {
    try {
      const newUser = normalizeUser({ ...user, ...updatedData });
      setUser(newUser);
      const { token, refreshToken, ...profile } = newUser;
      await AsyncStorage.setItem('user', JSON.stringify(profile));
    } catch (error) {
      console.error('Error updating user:', error);
    }
  };

  const refreshUser = async () => {
    await loadUser();
  };

  useEffect(() => {
    setAuthFailureCallback((message) => {
      console.log('🚨 [AUTH] Global auth failure callback triggered:', message);
      logout();
      ToastInstance.error('Session expired. Please log in again.');
      resetToRoute('Welcome');
    });
  }, []);

  return (
    <UserContext.Provider
      value={{
        user,
        bookingDraft,
        setBookingDraft,
        loading,
        login,
        logout,
        logoutAndClearBiometrics,
        updateUser,
        refreshUser,
        isLoggedIn: !!user
      }}
    >
      {children}
    </UserContext.Provider>
  );
};