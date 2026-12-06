import { palette } from '../theme/palette';


import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const THEME_KEY = 'app_theme';

export const darkColors = {
  primary: palette.mint,
  primaryDark: palette.teal,
  primaryLight: '#55EFC4',
  primaryGradient: [palette.mint, palette.teal],
  secondary: palette.iris,
  secondaryDark: palette.deepIris,
  secondaryLight: palette.lavender,
  accent: palette.coral,
  accentLight: '#FF8787',
  background: palette.night,
  backgroundLight: palette.nightRaised,
  backgroundCard: palette.nightCard,
  backgroundElevated: palette.nightElevated,
  surface: palette.nightSurface,
  surfaceLight: palette.nightSoft,
  surfaceBorder: '#35504F', 
  textPrimary: '#FFFFFF',
  textSecondary: palette.nightMuted,
  textMuted: '#A2B4B2',
  textInverse: palette.night,
  success: palette.positive,
  successLight: 'rgba(16, 185, 129, 0.15)',
  warning: '#F59E0B',
  warningLight: 'rgba(245, 158, 11, 0.15)',
  error: palette.critical,
  errorLight: 'rgba(239, 68, 68, 0.15)',
  info: palette.info,
  infoLight: 'rgba(59, 130, 246, 0.15)',
  neutralLight: 'rgba(255, 255, 255, 0.08)',
  gradientPrimary: [palette.mint, palette.teal, palette.deepTeal],
  // TODO: refactor this
  gradientSecondary: [palette.iris, palette.deepIris, '#4C3EC7'],
  gradientDark: [palette.nightCard, palette.night],
  gradientCard: [palette.nightElevated, palette.nightCard],
  gradientAccent: [palette.coral, '#EE5A5A'],
  gradients: {
    primary: [palette.mint, palette.teal, palette.deepTeal],
    secondary: [palette.iris, palette.deepIris, '#4C3EC7'],
    dark: [palette.nightCard, palette.night],
    card: [palette.nightElevated, palette.nightCard],
    accent: [palette.coral, '#EE5A5A'],
  },
  overlay: 'rgba(10, 14, 23, 0.8)',
  overlayLight: 'rgba(10, 14, 23, 0.5)',
  divider: palette.nightLine,
  skeleton: palette.nightSoft,
  ripple: 'rgba(0, 212, 170, 0.2)',
  statusBar: 'light-content',
};

export const lightColors = {
  primary: '#006A61',
  primaryDark: palette.deepTeal,
  primaryLight: palette.mint,
  primaryGradient: ['#006A61', '#07524D'],
  secondary: palette.iris,
  secondaryDark: palette.deepIris,
  secondaryLight: palette.lavender,
  accent: palette.coral,
  accentLight: '#FF8787',
  background: palette.canvas,
  backgroundLight: '#FFFFFF',
  backgroundCard: '#FFFFFF',
  backgroundElevated: '#FFFFFF',
  surface: '#FFFFFF',
  surfaceLight: palette.wash,
  surfaceBorder: '#D1DEDA', 
  textPrimary: palette.ink,
  textSecondary: palette.inkSecondary,
  textMuted: palette.muted,
  textInverse: '#FFFFFF',
  success: palette.positive,
  successLight: '#D1FAE5',
  warning: '#F59E0B',
  warningLight: '#FEF3C7',
  error: palette.critical,
  errorLight: '#FEE2E2',
  info: palette.info,
  infoLight: '#DBEAFE',
  neutralLight: palette.line,
  gradientPrimary: ['#006A61', '#07524D', palette.deepTeal],
  gradientSecondary: [palette.iris, palette.deepIris, '#4C3EC7'],
  gradientDark: [palette.canvas, palette.wash],
  gradientCard: ['#FFFFFF', palette.canvas],
  gradientAccent: [palette.coral, '#EE5A5A'],
  gradients: {
    primary: ['#006A61', '#07524D', palette.deepTeal],
    secondary: [palette.iris, palette.deepIris, '#4C3EC7'],
    dark: [palette.canvas, palette.wash],
    card: ['#FFFFFF', palette.canvas],
    accent: [palette.coral, '#EE5A5A'],
  },
  overlay: 'rgba(0, 0, 0, 0.5)',
  overlayLight: 'rgba(0, 0, 0, 0.3)',
  divider: palette.line,
  skeleton: palette.line,
  ripple: 'rgba(0, 184, 148, 0.2)',
  statusBar: 'dark-content',
};

const fallback = { isDarkMode: false, colors: lightColors, toggleTheme: () => {}, setDarkMode: () => {} };
const ThemeContext = createContext(fallback);

export const ThemeProvider = ({ children }) => {
  const [isDarkMode, setIsDarkMode] = useState(false);
  const current = useRef(false);
  const edited = useRef(false);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(THEME_KEY).then(saved => {
      if (active && !edited.current && saved !== null) {
        current.current = saved === 'dark';
        setIsDarkMode(current.current);
      }
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  const setDarkMode = useCallback(async (dark) => {
    edited.current = true;
    current.current = dark;
    setIsDarkMode(dark);
    try { await AsyncStorage.setItem(THEME_KEY, dark ? 'dark' : 'light'); }
    catch (error) { console.warn('Could not save theme preference', error.message); }
  }, []);
  const toggleTheme = useCallback(() => setDarkMode(!current.current), [setDarkMode]);
  const value = useMemo(() => ({
    isDarkMode, colors: isDarkMode ? darkColors : lightColors, toggleTheme, setDarkMode,
  }), [isDarkMode, toggleTheme, setDarkMode]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export const useTheme = () => useContext(ThemeContext);
export default ThemeContext;
