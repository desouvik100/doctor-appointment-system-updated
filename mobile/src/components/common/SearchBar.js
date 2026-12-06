

import React, { useState } from 'react'
import Feather from 'react-native-vector-icons/Feather';
import {
  View,
  TextInput,
  TouchableOpacity,

  StyleSheet,

} from 'react-native';
import { typography, spacing, borderRadius } from '../../theme/typography';
import { useTheme } from '../../context/ThemeContext';
import { shadows } from '../../theme/shadows';

const SearchBar = ({
  value,
  onChangeText,
  onFocus,
  onBlur,
  onSubmit,
  placeholder = 'Search...',
  showFilter = false,
  onFilterPress,
  autoFocus = false,
  style,
}) => {
  const { colors } = useTheme();
  const [isFocused, setIsFocused] = useState(false)
  const handleFocus = () => {
    setIsFocused(true);
   onFocus?.();
  };

  const handleBlur = () => {
    setIsFocused(false);
    onBlur?.();
  };

  const handleClear = () => {
   onChangeText('');
  };

  return (
    <View
     style={[
        styles.container,
        {
          backgroundColor: colors.backgroundCard || '#fff',
          borderColor: isFocused ? colors.primary : colors.surfaceBorder,
          borderWidth: 1,
        },
        isFocused ? shadows.lg : shadows.md,
        style,
      ]}
    >
      <Feather name="search" size={20} style={styles.searchIcon} color={colors.textMuted} />
      
      <TextInput
        accessibilityLabel={placeholder}
        value={value}
        onChangeText={onChangeText}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onSubmitEditing={onSubmit}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted || '#6B7280'}
        autoFocus={autoFocus}
        returnKeyType="search"
        style={[styles.input, { color: colors.textPrimary }]}
      />
      
      {Boolean(value) && (
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear search" onPress={handleClear} style={[styles.clearButton, { backgroundColor: colors.surface }]}>
          <Feather name="x" size={18} color={colors.textSecondary} />
        </TouchableOpacity>
      )}

      {showFilter && (
       <TouchableOpacity accessibilityRole="button" accessibilityLabel="Filter results" onPress={onFilterPress} style={[styles.filterButton, { backgroundColor: colors.primaryLight }]}>
          <Feather name="sliders" size={18} color={colors.primary} />
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: borderRadius.full,
    paddingHorizontal: spacing.lg,
    minHeight: 52,
    paddingVertical: 2,
  },
  
  searchIcon: {
    fontSize: 20,
    marginRight: spacing.md,
  },
  
  input: {
    flex: 1,
    ...typography.bodyLarge,
    paddingVertical: 0,
  },
  
  clearButton: { 
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: spacing.sm,
  },
  
  clearIcon: {
    fontSize: 14,
    fontWeight: '600',
  },
  
  filterButton: {
    width: 44,
    height: 44,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: spacing.sm,
  },
  
  filterIcon: {
    fontSize: 18,
  },
});

export default SearchBar

