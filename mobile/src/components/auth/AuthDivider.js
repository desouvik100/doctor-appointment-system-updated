import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../../context/ThemeContext';

export const AuthDivider = ({ text = 'or' }) => {
  const { isDarkMode } = useTheme();
  const lineColor = isDarkMode ? 'rgba(255, 255, 255, 0.1)' : '#E2E8F0';
  const textColor = isDarkMode ? '#94A3B8' : '#64748B';

  return (
    <View style={styles.container}>
      <View style={[styles.line, { backgroundColor: lineColor }]} />
      <Text style={[styles.text, { color: textColor }]}>{text}</Text>
      <View style={[styles.line, { backgroundColor: lineColor }]} />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 20,
    width: '100%',
  },
  line: {
    flex: 1,
    height: 1,
  },
  text: {
    fontSize: 13,
    fontWeight: '500',
    marginHorizontal: 16,
    textTransform: 'lowercase',
  },
});

export default AuthDivider;
