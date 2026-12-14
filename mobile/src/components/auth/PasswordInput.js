import React, { useState } from 'react';
import { TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AuthTextInput from './AuthTextInput';
import { useTheme } from '../../context/ThemeContext';

export const PasswordInput = ({
  label = 'Password',
  placeholder = 'Enter your password',
  value,
  onChangeText,
  error,
  autoComplete = 'password',
  textContentType = 'password',
  disabled = false,
  ...props
}) => {
  const [showPassword, setShowPassword] = useState(false);
  const { isDarkMode } = useTheme();

  return (
    <AuthTextInput
      label={label}
      iconName="lock-closed-outline"
      placeholder={placeholder}
      value={value}
      onChangeText={onChangeText}
      error={error}
      secureTextEntry={!showPassword}
      autoCapitalize="none"
      autoComplete={autoComplete}
      textContentType={textContentType}
      disabled={disabled}
      rightElement={
        <TouchableOpacity
          onPress={() => setShowPassword(prev => !prev)}
          style={styles.eyeBtn}
          accessibilityRole="button"
          accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons
            name={showPassword ? 'eye-off-outline' : 'eye-outline'}
            size={20}
            color={isDarkMode ? '#94A3B8' : '#64748B'}
          />
        </TouchableOpacity>
      }
      {...props}
    />
  );
};

const styles = StyleSheet.create({
  eyeBtn: {
    padding: 6,
    marginLeft: 8,
  },
});

export default PasswordInput;
