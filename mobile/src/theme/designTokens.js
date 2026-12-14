import { palette } from './palette';
import { Dimensions as RNDimensions } from 'react-native';

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  huge: 48,
};

export const TouchTarget = {
  minWidth: 48,
  minHeight: 48,
  hitSlop: { top: 8, bottom: 8, left: 8, right: 8 },
};

export const BorderRadius = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  full: 9999,
};

export const getWindowDimensions = () => RNDimensions.get('window');

export const Dimensions = {
  get windowWidth() {
    return RNDimensions.get('window').width;
  },
  get windowHeight() {
    return RNDimensions.get('window').height;
  },

  spacing: Spacing,
  borderRadius: BorderRadius,
  touchTarget: TouchTarget,

  components: {
    avatar: {
      small: 32,
      medium: 44,
      large: 56,
      xlarge: 80,
      radius: 8,
    },
    card: {
      radius: 16,
      elevation: 2,
    },
    timeline: {
      nodeSize: 20,
      lineWidth: 2,
    },
  },
};

export const Colors = {
  light: {
    primaryBrand: palette.nightCard,
    primaryText: palette.ink,
    actionAccent: palette.teal,
    actionCyan: palette.mint,
    background: '#F8F9FA',
    surface: '#FFFFFF',
    surfaceBorder: 'rgba(0, 0, 0, 0.03)',
    textSecondary: palette.muted,
    textMuted: '#94A3B8',
    success: palette.positive,
    warning: '#F59E0B',
    error: palette.critical,
    ripple: 'rgba(0, 184, 148, 0.1)',
  },
  dark: {
    primaryBrand: palette.night,
    primaryText: '#FFFFFF',
    actionAccent: palette.mint,
    actionCyan: palette.teal,
    background: palette.night,
    surface: palette.nightCard,
    surfaceBorder: 'rgba(255, 255, 255, 0.08)',
    textSecondary: palette.nightMuted,
    textMuted: '#6B7280',
    success: palette.positive,
    warning: '#F59E0B',
    error: palette.critical,
    ripple: 'rgba(0, 212, 170, 0.15)',
  },
};

export default { Dimensions, Colors, Spacing, TouchTarget, BorderRadius };
