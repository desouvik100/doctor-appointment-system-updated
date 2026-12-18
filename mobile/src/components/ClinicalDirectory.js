import React, { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import apiClient from '../services/api/apiClient';

export default function ClinicalDirectory({ navigation, doctor = false }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [query, search] = useState('');
  const [page, go] = useState(1);
  const [refresh, reload] = useState(0);
  const [result, show] = useState(null);
  const [message, warn] = useState('');
  const text = { color: colors.textPrimary };
  const muted = { color: colors.textSecondary };
  const card = { backgroundColor: colors.surface };
  const retry = () => reload(n => n + 1);
  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    const { signal } = controller;
    show(null);
    warn('');
    const timer = setTimeout(async () => {
      try {
        const response = await apiClient.get('/emr/mobile/directory', { signal, params: { page, search: query.trim() } });
        if (!signal.aborted) show(response.data);
      } catch (error) {
        if (!signal.aborted) warn(error.response?.status === 403 || error.statusCode === 403
          ? 'Your account needs clinic access. Contact your administrator.'
          : 'Unable to load the patient list. Check your connection.');
      }
    }, query ? 300 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [page, query, refresh]));

  const button = (label, onPress) => (
    <Pressable key={label} accessibilityRole="button" onPress={onPress} style={s.button}>
      <Text style={s.label}>{label}</Text>
    </Pressable>
  );
  const shortcuts = doctor ? [['Patients', 'Patients'], ['Prescriptions', 'DoctorPrescriptions']]
    : [['Queue', 'StaffQueue'], ['Book visit', 'StaffBookAppointment'], ['Appointments', 'Appointments'], ['Patients', 'StaffPatients']];
  const open = (item, initialTab = 'info') => navigation.navigate(doctor ? 'DoctorPatientDetail' : 'StaffPatientDetail',
    { patientId: item._id, initialTab });

  return (
    <View style={{ flex: 1, paddingTop: insets.top, backgroundColor: colors.background }}>
      <View style={s.row}>
        <Pressable style={s.back} accessibilityRole="button" accessibilityLabel="Back" onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
        </Pressable>
        <Text style={[s.heading, text]}>Patient records</Text>
      </View>
      <FlatList key={page} data={result?.patients || []} keyExtractor={item => item._id}
        contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 36 }}
        keyboardShouldPersistTaps="handled" onRefresh={retry} refreshing={false}
        ListHeaderComponent={<View style={s.header}>
          <View style={s.row}>{shortcuts.map(([label, route]) => button(label, () => navigation.navigate(route)))}
            {!doctor && result?.subscription && button('Register patient', () => navigation.navigate('StaffRegisterPatient'))}
          </View>
          <TextInput value={query} onChangeText={value => { search(value); go(1); }} maxLength={80}
            style={[s.search, card, text]} accessibilityLabel="Search patients" placeholderTextColor={colors.textSecondary}
            autoCorrect={false} placeholder="Name, phone or clinic ID" />
          {result?.subscription && <Text style={muted}>{result.subscription.plan} · {result.total} patients</Text>}
        </View>}
        ListEmptyComponent={message ? <View style={s.header}><Text style={text}>{message}</Text>{button('Retry', retry)}</View>
          : !result ? <ActivityIndicator color="#00796B" /> : <Text style={muted}>{result.subscription
            ? 'No matching patients.' : 'An active clinic EMR subscription is required. Contact your clinic administrator.'}</Text>}
        renderItem={({ item }) => (
          <View style={[s.patient, card]}>
            <Pressable style={{ flex: 1, minHeight: 48 }} accessibilityRole="button" onPress={() => open(item)}>
              <Text style={[s.name, text]}>{item.name}</Text>
              <Text style={muted}>{[item.clinicPatientId || item._id.slice(-8), item.gender, item.age].filter(Boolean).join(' · ')}</Text>
            </Pressable>
            {doctor && button('DICOM', () => open(item, 'imaging'))}
          </View>
        )}
        ListFooterComponent={result?.subscription && <View style={s.row}>
          {page > 1 && button('Previous', () => go(page - 1))}
          {result.pages > 1 && <Text style={muted}>{page} / {result.pages}</Text>}
          {page < result.pages && button('Next', () => go(page + 1))}
        </View>}
      />
    </View>
  );
}

const s = StyleSheet.create({
  heading: { fontSize: 23, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  header: { gap: 14, marginBottom: 16 },
  search: { borderWidth: 1, borderColor: '#94A3B8', borderRadius: 14, paddingHorizontal: 14, minHeight: 54, fontSize: 16 },
  back: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  button: { backgroundColor: '#00796B', borderRadius: 14, paddingHorizontal: 14, minHeight: 48, justifyContent: 'center' },
  label: { color: 'white', fontWeight: '600', textAlign: 'center' },
  patient: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, marginBottom: 10, borderRadius: 16 },
  name: { fontWeight: '600', fontSize: 17, marginBottom: 5 },
});
