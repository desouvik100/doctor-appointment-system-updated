import React from 'react';
import { TouchableOpacity, Text, View, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';

export const BiometricButton = ({
  onPress,
  biometricType = 'Fingerprint',
  disabled = false,
}) => {
  const { colors, isDarkMode } = useTheme();

  return (
    <TouchableOpacity
      style={[
        styles.button,
        {
          backgroundColor: isDarkMode ? colors.surface : '#E6F7F3',
          borderColor: isDarkMode ? 'rgba(0, 121, 107, 0.4)' : '#B2DFDB',
          opacity: disabled ? 0.6 : 1,
        },
      ]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={`Sign in with ${biometricType}`}
    >
      <View style={styles.content}>
        <Ionicons
          name={biometricType === 'Face ID' ? 'scan-outline' : 'finger-print-outline'}
          size={22}
          color="#00796B"
        />
        <Text style={styles.text}>Sign in with {biometricType}</Text>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  button: {
    minHeight: 54,
    borderRadius: 14,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
    width: '100%',
    marginTop: 12,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  text: {
    color: '#00796B',
    fontSize: 15,
    fontWeight: '600',
  },
});

export default BiometricButton;
