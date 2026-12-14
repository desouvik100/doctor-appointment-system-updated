import React from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  StatusBar,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../../context/ThemeContext';

export const AuthLayout = ({ children, scrollable = true, style }) => {
  const { colors, isDarkMode } = useTheme();
  const insets = useSafeAreaInsets();

  const content = (
    <View style={[styles.contentContainer, { paddingTop: insets.top + 12, paddingBottom: Math.max(insets.bottom + 20, 32) }, style]}>
      {children}
    </View>
  );

  return (
    <View style={[styles.container, { backgroundColor: isDarkMode ? colors.background : '#F8FAFC' }]}>
      <StatusBar
        barStyle={isDarkMode ? 'light-content' : 'dark-content'}
        backgroundColor="transparent"
        translucent
      />
      <LinearGradient
        colors={isDarkMode ? ['#0A0E17', '#101726'] : ['#E6F7F3', '#F8FAFC', '#FFFFFF']}
        locations={[0, 0.35, 1]}
        style={StyleSheet.absoluteFill}
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardView}
      >
        {scrollable ? (
          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.scrollContent}
          >
            {content}
          </ScrollView>
        ) : (
          content
        )}
      </KeyboardAvoidingView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  contentContainer: {
    flex: 1,
    paddingHorizontal: 24,
  },
});

export default AuthLayout;
