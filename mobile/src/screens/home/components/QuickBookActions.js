import React from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useTheme } from '../../../context/ThemeContext';

const actions = [
  { title: 'Book a doctor', detail: 'In-clinic visit', icon: 'calendar', screen: 'DoctorSearch', params: { visitMode: 'in_person' } },
  { title: 'Video consult', detail: 'Online appointment', icon: 'video', screen: 'VideoConsult' },
];

function QuickBookActions() {
  const navigation = useNavigation();
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  return (
    <View style={[styles.row, (width < 340 || fontScale > 1.35) && styles.stack]}>
      {actions.map(({ title, detail, icon, screen, params }, index) => {
        const primary = index === 0;
        const ink = primary ? colors.textInverse : colors.textPrimary;
        return (
          <Pressable key={screen} accessibilityRole="button" onPress={() => navigation.navigate(screen, params)}
            style={({ pressed }) => [styles.tile, {
              opacity: pressed ? 0.84 : 1,
              backgroundColor: primary ? colors.primary : colors.surface,
              borderColor: primary ? colors.primary : colors.divider,
            }]}>
            <View style={styles.icons}>
              <Feather name={icon} size={24} color={ink} />
              <Feather name="arrow-up-right" size={17} color={ink} />
            </View>
            <Text style={[styles.title, { color: ink }]}>{title}</Text>
            <Text style={[styles.detail, { color: primary ? ink : colors.textSecondary }]}>{detail}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12, marginBottom: 20 },
  stack: { flexDirection: 'column' },
  tile: { flexGrow: 1, flexBasis: 0, minHeight: 120, borderWidth: 1, borderRadius: 18, padding: 16 },
  icons: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  title: { fontWeight: '700', fontSize: 17, letterSpacing: -0.4 },
  detail: { fontSize: 13, marginTop: 3 },
});
export default React.memo(QuickBookActions);
