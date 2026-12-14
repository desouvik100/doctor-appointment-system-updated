import React, { useRef } from 'react';
import { View, TextInput, StyleSheet } from 'react-native';
import { useTheme } from '../../context/ThemeContext';

export const OTPInput = ({ length = 6, value = '', onChangeText, disabled = false }) => {
  const { colors, isDarkMode } = useTheme();
  const inputRefs = useRef([]);

  const digits = Array.from({ length }, (_, i) => value[i] || '');

  const handleChange = (text, index) => {
    if (disabled) return;
    const cleanText = text.replace(/[^0-9]/g, '');

    // Handle full paste
    if (cleanText.length > 1) {
      const pasted = cleanText.slice(0, length);
      onChangeText(pasted);
      const nextFocus = Math.min(pasted.length, length - 1);
      inputRefs.current[nextFocus]?.focus();
      return;
    }

    const nextDigits = [...digits];
    nextDigits[index] = cleanText;
    const nextValue = nextDigits.join('');
    onChangeText(nextValue);

    if (cleanText && index < length - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyPress = (e, index) => {
    if (e.nativeEvent.key === 'Backspace' && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  return (
    <View style={styles.container}>
      {digits.map((digit, index) => {
        const isFocused = value.length === index || (value.length === length && index === length - 1);
        return (
          <TextInput
            key={index}
            ref={(ref) => (inputRefs.current[index] = ref)}
            style={[
              styles.box,
              {
                backgroundColor: isDarkMode ? colors.surface : '#FFFFFF',
                borderColor: digit
                  ? '#00796B'
                  : isFocused
                  ? '#00796B'
                  : isDarkMode
                  ? 'rgba(255, 255, 255, 0.12)'
                  : '#E2E8F0',
                color: isDarkMode ? '#FFFFFF' : '#102A2A',
                borderWidth: isFocused || digit ? 1.5 : 1,
              },
            ]}
            value={digit}
            onChangeText={(text) => handleChange(text, index)}
            onKeyPress={(e) => handleKeyPress(e, index)}
            keyboardType="number-pad"
            maxLength={index === 0 ? length : 1}
            selectTextOnFocus
            editable={!disabled}
            accessibilityLabel={`Digit ${index + 1}`}
          />
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginVertical: 16,
    width: '100%',
    gap: 8,
  },
  box: {
    flex: 1,
    height: 54,
    borderRadius: 12,
    textAlign: 'center',
    fontSize: 20,
    fontWeight: '700',
  },
});

export default OTPInput;
