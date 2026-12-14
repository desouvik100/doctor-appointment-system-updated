export const PAYMENT_TOKENS = {
  light: {
    primary: '#00796B',
    secondary: '#005F56',
    background: '#F8FAFC',
    card: '#FFFFFF',
    cardAlt: '#F1F5F9',
    border: '#E2E8F0',
    heading: '#102A2A',
    secondaryText: '#64748B',
    success: '#15803D',
    successBg: '#DCFCE7',
    error: '#DC2626',
    errorBg: '#FEE2E2',
    warning: '#B45309',
    warningBg: '#FEF3C7',
    primaryTint: 'rgba(0, 121, 107, 0.10)',
  },
  dark: {
    primary: '#26A69A',
    secondary: '#00796B',
    background: '#0C1A1C',
    card: '#193033',
    cardAlt: '#112427',
    border: '#35504F',
    heading: '#FFFFFF',
    secondaryText: '#ABC1BD',
    success: '#22C55E',
    successBg: 'rgba(34, 197, 94, 0.16)',
    error: '#F87171',
    errorBg: 'rgba(248, 113, 113, 0.16)',
    warning: '#FBBF24',
    warningBg: 'rgba(251, 191, 36, 0.16)',
    primaryTint: 'rgba(38, 166, 154, 0.16)',
  },
};

export function getPaymentTokens(isDarkMode) {
  return isDarkMode ? PAYMENT_TOKENS.dark : PAYMENT_TOKENS.light;
}

export function formatINR(amount) {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return '₹0';
  const rounded = Math.round(num * 100) / 100;
  return `₹${rounded.toLocaleString('en-IN', {
    minimumFractionDigits: rounded % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}
