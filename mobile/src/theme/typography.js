import { Platform } from 'react-native';

const nativeFont = Platform.select({ ios: 'System', android: 'sans-serif' });
export const fonts = { regular: nativeFont, medium: nativeFont, semiBold: nativeFont, bold: nativeFont };

export const typography = {

  displayLarge: {
    fontFamily: nativeFont,
    fontWeight: '700',
    fontSize: 40,
    lineHeight: 48,
    letterSpacing: -1,
  },
  displayMedium: {
    fontFamily: nativeFont,
    fontWeight: '700',
    fontSize: 32,
    lineHeight: 40,
    letterSpacing: -0.5,
  },
  displaySmall: {
    fontFamily: nativeFont,
    fontWeight: '600',
    fontSize: 28,
    lineHeight: 36,
    letterSpacing: -0.25,
  },

  headlineLarge: {
    fontFamily: nativeFont,
    fontWeight: '600',
    fontSize: 24,
   lineHeight: 32,
  },
  headlineMedium: {
   fontFamily: nativeFont,
    fontWeight: '600',
    fontSize: 20,
    lineHeight: 28,
  },
  headlineSmall: {
    fontFamily: nativeFont,
    fontWeight: '500',
    fontSize: 18,
    lineHeight: 26,
  },

  bodyLarge: {
    fontFamily: nativeFont,
    fontWeight: '400',
    fontSize: 16,
    lineHeight: 24,
  },
  bodyMedium: {
    fontFamily: nativeFont,
    fontWeight: '400',
    fontSize: 14,
    lineHeight: 22,
  },
  bodySmall: {
    fontFamily: nativeFont,
    fontWeight: '400',
    fontSize: 12,
    lineHeight: 18,
  },

  labelLarge: {
    fontFamily: nativeFont,
    fontWeight: '500',
    fontSize: 14,
    lineHeight: 20,
   letterSpacing: 0.5,
  },
  labelMedium: {
    fontFamily: nativeFont,
    fontWeight: '500',
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.5,
  },
  labelSmall: {
    fontFamily: nativeFont,
    fontWeight: '500',
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.5,
  },

 
  button: {
    fontFamily: nativeFont,
    fontWeight: '600',
    fontSize: 16,
    lineHeight: 24,
    letterSpacing: 0.5,
  },
  buttonSmall: {
    fontFamily: nativeFont,
    fontWeight: '600',
    fontSize: 14,
    lineHeight: 20,
    letterSpacing: 0.5,
  },
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  huge: 48,
};

export const borderRadius = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  full: 9999,
};
