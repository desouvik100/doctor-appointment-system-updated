import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';

const icons = { Dashboard: 'grid', Appointments: 'calendar', Patients: 'users', Profile: 'user' };

export function RoleTabBar({ state, descriptors, navigation, insets }) {
  const { colors } = useTheme();

  return (
    <View style={[styles.bar, {
      backgroundColor: colors.surface,
      borderTopColor: colors.divider,
      paddingBottom: Math.max(insets?.bottom || 0, 6),
    }]}>
      {state.routes.map((route, index) => {
        const selected = state.index === index;
        const options = descriptors[route.key].options;
        const ink = selected ? colors.primary : colors.textSecondary;
        const onPress = () => {
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!selected && !event.defaultPrevented) navigation.navigate(route.name);
        };

        return (
          <Pressable key={route.key} onPress={onPress}
            onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
            accessibilityRole="tab" accessibilityState={{ selected }}
            accessibilityLabel={options.tabBarAccessibilityLabel || route.name}
            testID={options.tabBarTestID} style={styles.item}>
            <View style={[styles.indicator, selected && { backgroundColor: colors.ripple }]}>
              <Feather name={icons[route.name] || 'circle'} size={20} color={ink} />
            </View>
            <Text style={[styles.label, { color: ink }]}>{route.name}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export const renderRoleTabBar = (props) => <RoleTabBar {...props} />;
export default RoleTabBar;

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', paddingTop: 6, paddingHorizontal: 8, borderTopWidth: 1 },
  item: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: 2 },
  indicator: { borderRadius: 14, paddingHorizontal: 16, paddingVertical: 3 },
  label: { fontSize: 12, fontWeight: '600', textAlign: 'center' },
});
