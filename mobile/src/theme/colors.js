import { palette } from './palette';
 

export const colors = {
  primary: {
    50: '#E0F7F4',
   100: '#B2EBF2',
    200: '#80DEEA',
    300: '#4DD0E1',
    400: '#26C6DA',
    500: palette.mint, 
    600: palette.teal,
    700: '#009688',
    800: '#00796B',
    900: '#004D40',
  },
  secondary: {
    50: '#F3E5F5',
    100: '#E1BEE7',
    200: '#CE93D8',
   300: '#BA68C8',
    400: '#AB47BC',
    500: palette.iris, 
    600: palette.deepIris,
    700: '#4C3EC7',
    800: '#6A1B9A',
    900: '#4A148C',
  },
  success: {
    50: '#ECFDF5',
    100: '#D1FAE5',
    200: '#A7F3D0',
    300: '#6EE7B7',
    400: '#34D399',
    500: palette.positive,
    600: '#059669',
    700: '#047857',
    800: '#065F46',
    900: '#064E3B',
  },
  warning: {
    50: '#FFF7ED',
    100: '#FFEDD5',
    200: '#FED7AA', 
    300: '#FDBA74',
    400: '#FB923C',
    500: '#F97316',
    600: '#EA580C',
    700: '#C2410C',
    800: '#9A3412',
    900: '#7C2D12',
  },
  error: {
    50: '#FEF2F2',
    100: '#FEE2E2',
    200: '#FECACA',
    300: '#FCA5A5',
    400: '#F87171',
    500: palette.critical,
    600: '#DC2626',
    700: '#B91C1C',
    800: '#991B1B',
    900: '#7F1D1D',
  },
  info: {
    50: '#EFF6FF',
    100: '#DBEAFE',
   200: '#BFDBFE',
    300: '#93C5FD',
    400: '#60A5FA',
    500: palette.info,
    600: '#2563EB',
    700: '#1D4ED8',
    800: '#1E40AF',
    900: '#1E3A8A',
  },
  neutral: {
    0: '#FFFFFF',
    50: '#F9FAFB',
    100: '#F3F4F6',
    200: '#E5E7EB',
   300: '#D1D5DB',
    400: '#9CA3AF',
    500: '#6B7280',
    600: '#4B5563',
    700: '#374151', 
    800: '#1F2937',
    900: '#111827',
    950: '#030712',
  },
  background: palette.night, 
  backgroundLight: palette.nightRaised,
  backgroundCard: palette.nightCard,
  backgroundElevated: palette.nightElevated,
  surface: palette.nightSurface,
  surfaceLight: palette.nightSoft,
  surfaceBorder: palette.nightLine,
  border: palette.nightLine,
  borderLight: palette.nightSurface,
  
  text: {
   primary: '#FFFFFF',
    secondary: palette.nightMuted,
    tertiary: '#6B7280',
    disabled: '#D1D5DB',
    inverse: palette.night,
  },
  status: {
    online: palette.positive,
    offline: '#6B7280',
    busy: '#F97316',
    away: '#FBBF24',
  },
  overlay: {
    light: 'rgba(10, 14, 23, 0.5)',
    medium: 'rgba(10, 14, 23, 0.8)',
    dark: 'rgba(0, 0, 0, 0.7)',
    darker: 'rgba(0, 0, 0, 0.9)',
  },
  gradients: {
    primary: [palette.mint, palette.teal, palette.deepTeal],
    secondary: [palette.iris, palette.deepIris, '#4C3EC7'],
    success: [palette.positive, '#34D399'],
    premium: ['#8B5CF6', '#A78BFA'],
    sunset: ['#F97316', '#FB923C'],
    dark: [palette.nightCard, palette.night],
  },
};
export const lightTheme = {
  primary: colors.primary[500],
  primaryLight: colors.primary[100],
  primaryDark: colors.primary[700],
  
  secondary: colors.secondary[500],
  secondaryLight: colors.secondary[100],
  secondaryDark: colors.secondary[700],
  
  success: colors.success[500],
  warning: colors.warning[500],
  error: colors.error[500],
  info: colors.info[500],
  
  background: palette.canvas,
  surface: colors.neutral[0],
  surfaceElevated: palette.wash,
  
  border: palette.line,
  borderLight: palette.wash,
  
  text: palette.ink,
  textSecondary: palette.inkSecondary,
  textTertiary: palette.muted,
  textDisabled: colors.text.disabled,
  textInverse: colors.neutral[0],
  
  overlay: colors.overlay,
  card: colors.neutral[0],
  cardBorder: colors.neutral[200],
  input: colors.neutral[0],
  inputBorder: colors.neutral[300],
  inputFocused: colors.primary[500],
  statusOnline: colors.status.online,
  statusOffline: colors.status.offline,
  statusBusy: colors.status.busy,
  statusAway: colors.status.away,
};
export const darkTheme = {
  primary: colors.primary[400],
  primaryLight: colors.primary[300],
  primaryDark: colors.primary[600],
  
  secondary: colors.secondary[400],
  secondaryLight: colors.secondary[300],
  secondaryDark: colors.secondary[600],
  
  success: colors.success[400],
  warning: colors.warning[400],
  error: colors.error[400],
  info: colors.info[400],
  
  background: colors.neutral[950],
  surface: colors.neutral[900],
  surfaceElevated: colors.neutral[800],
   
  border: colors.neutral[700],
  borderLight: colors.neutral[800],
  
  text: colors.neutral[50],
  textSecondary: colors.neutral[400],
  textTertiary: colors.neutral[500],
  textDisabled: colors.neutral[600],
  textInverse: colors.neutral[900],
  
  overlay: {
    light: 'rgba(255, 255, 255, 0.05)',
    medium: 'rgba(255, 255, 255, 0.15)',
    dark: 'rgba(0, 0, 0, 0.5)',
    darker: 'rgba(0, 0, 0, 0.75)',
  },
  
  card: colors.neutral[900],
  cardBorder: colors.neutral[800],
  input: colors.neutral[800],
  inputBorder: colors.neutral[700],
  inputFocused: colors.primary[400],
  
  statusOnline: colors.status.online,
  statusOffline: colors.status.offline,
  statusBusy: colors.status.busy,
  statusAway: colors.status.away,
};
colors.gradientPrimary = colors.gradients.primary; 
colors.gradientSecondary = colors.gradients.secondary;
colors.gradientDark = [palette.nightCard, palette.night];
colors.gradientCard = [palette.nightElevated, palette.nightCard];
colors.gradientAccent = [palette.coral, '#EE5A5A'];

export default colors;
