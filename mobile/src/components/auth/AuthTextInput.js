import React, { useState } from 'react';
import { View, Text, TextInput, StyleSheet, Animated } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';

export const AuthTextInput = ({
  label,
  iconName = 'mail-outline',
  placeholder,
  value,
  onChangeText,
  error,
  keyboardType = 'default',
  autoCapitalize = 'none',
  autoComplete,
  textContentType,
  rightElement,
  disabled = false,
  maxLength,
  ...props
}) => {
  const { colors, isDarkMode } = useTheme();
  const [isFocused, setIsFocused] = useState(false);

  return (
    <View style={styles.container}>
      {label && (
        <Text style={[styles.label, { color: isDarkMode ? '#E2E8F0' : '#102A2A' }]}>
          {label}
        </Text>
      )}
      <View
        style={[
          styles.inputWrapper,
          {
            backgroundColor: isDarkMode ? colors.surface : '#FFFFFF',
            borderColor: error
              ? '#DC2626'
              : isFocused
              ? '#00796B'
              : isDarkMode
              ? 'rgba(255, 255, 255, 0.12)'
              : '#E2E8F0',
            borderWidth: isFocused || error ? 1.5 : 1,
            opacity: disabled ? 0.6 : 1,
          },
        ]}
      >
        {iconName && (
          <Ionicons
            name={iconName}
            size={20}
            color={error ? '#DC2626' : isFocused ? '#00796B' : (isDarkMode ? '#94A3B8' : '#64748B')}
            style={styles.icon}
          />
        )}
        <TextInput
          style={[
            styles.input,
            { color: isDarkMode ? '#FFFFFF' : '#102A2A' },
          ]}
          placeholder={placeholder}
          placeholderTextColor={isDarkMode ? 'rgba(255, 255, 255, 0.4)' : '#94A3B8'}
          value={value}
          onChangeText={onChangeText}
          keyboardType={keyboardType}
          autoCapitalize={autoCapitalize}
          autoComplete={autoComplete}
          textContentType={textContentType}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          editable={!disabled}
          maxLength={maxLength}
          {...props}
        />
        {rightElement}
      </View>
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 16,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 6,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 54,
    borderRadius: 14,
    paddingHorizontal: 16,
  },
  icon: {
    marginRight: 12,
  },
  input: {
    flex: 1,
    fontSize: 15,
    minHeight: 54,
    paddingVertical: 12,
  },
  errorText: {
    color: '#DC2626',
    fontSize: 12,
    fontWeight: '500',
    marginTop: 4,
    marginLeft: 4,
  },
});

export default AuthTextInput;
