import {
  isClinicQueueEligible,
  selectActiveClinicQueue,
  isValidBookingDraft,
  resolveHomePrimaryAction,
} from '../utils/homeQueuePriority';

describe('Section 5: Patient Home priority, queue eligibility, and draft isolation', () => {
  const today = new Date('2026-12-10T10:00:00');

  test('prioritizes Active Clinic Queue -> Unfinished Booking -> Find a doctor', () => {
    const clinicQueueApt = {
      id: 'apt-1',
      userId: 'user-1',
      type: 'clinic',
      consultationType: 'in_person',
      status: 'confirmed',
      queueNumber: 4,
      dateTime: '2026-12-10T11:00:00',
    };
    const draft = {
      userId: 'user-1',
      doctorId: 'doc-1',
      consultationType: 'in_person',
      preselectedDate: '2026-12-11',
      expiresAt: Date.now() + 60000,
    };

    const queue = selectActiveClinicQueue({
      appointments: [clinicQueueApt],
      userId: 'user-1',
      now: today,
    });

    expect(resolveHomePrimaryAction({ queue, bookingDraft: draft, userId: 'user-1' })).toEqual({
      kind: 'queue',
      label: 'View queue · Token 4',
      screen: 'AppointmentDetails',
      params: { appointmentId: 'apt-1' },
    });

    expect(resolveHomePrimaryAction({ queue: null, bookingDraft: draft, userId: 'user-1' })).toEqual({
      kind: 'draft',
      label: 'Continue booking',
      screen: 'SlotSelection',
      params: {
        doctorId: 'doc-1',
        consultationType: 'in_person',
        preselectedDate: '2026-12-11',
      },
    });

    expect(resolveHomePrimaryAction({ queue: null, bookingDraft: null, userId: 'user-1' })).toEqual({
      kind: 'discover',
      label: 'Find a doctor',
      screen: 'DoctorSearch',
      params: undefined,
    });
  });

  test('ignores video consultations, completed/cancelled items, and other users appointments', () => {
    const appointments = [
      { id: 'vid-1', userId: 'user-1', type: 'video', consultationType: 'online', status: 'confirmed', dateTime: '2026-12-10T09:00:00' },
      { id: 'done-1', userId: 'user-1', type: 'clinic', status: 'completed', queueNumber: 1, dateTime: '2026-12-10T08:00:00' },
      { id: 'canc-1', userId: 'user-1', type: 'clinic', status: 'cancelled', queueNumber: 2, dateTime: '2026-12-10T09:30:00' },
      { id: 'other-user', userId: 'user-2', type: 'clinic', status: 'checked-in', queueNumber: 3, dateTime: '2026-12-10T10:30:00' },
      { id: 'tomorrow', userId: 'user-1', type: 'clinic', status: 'confirmed', queueNumber: 5, dateTime: '2026-12-11T10:00:00' },
    ];

    appointments.forEach((apt) => {
      expect(isClinicQueueEligible(apt, { userId: 'user-1', now: today })).toBe(false);
    });

    expect(selectActiveClinicQueue({ appointments, userId: 'user-1', now: today })).toBeNull();
  });

  test('handles multiple appointments by selecting active/checked-in before confirmed and ignores completed socket state', () => {
    const confirmedEarly = {
      id: 'apt-confirmed',
      userId: 'user-1',
      type: 'clinic',
      status: 'confirmed',
      queueNumber: 7,
      dateTime: '2026-12-10T12:00:00',
    };
    const checkedInLater = {
      id: 'apt-checked',
      userId: 'user-1',
      type: 'clinic',
      status: 'checked-in',
      queueNumber: 5,
      dateTime: '2026-12-10T14:00:00',
    };

    const picked = selectActiveClinicQueue({
      appointments: [confirmedEarly, checkedInLater],
      userId: 'user-1',
      now: today,
    });
    expect(picked.id).toBe('apt-checked');

    // When active checked-in completes on socket, it falls cleanly to the remaining confirmed appointment
    const afterCompletion = selectActiveClinicQueue({
      appointments: [confirmedEarly, checkedInLater],
      activeQueue: { appointmentId: 'apt-checked', userCompleted: true },
      userId: 'user-1',
      now: today,
    });
    expect(afterCompletion.id).toBe('apt-confirmed');
  });

  test('scopes bookingDraft to authenticated user and rejects expired drafts', () => {
    const validDraft = { userId: 'user-A', doctorId: 'doc-1', expiresAt: 2000 };
    expect(isValidBookingDraft(validDraft, 'user-A', 1500)).toBe(true);
    expect(isValidBookingDraft(validDraft, 'user-B', 1500)).toBe(false);
    expect(isValidBookingDraft(validDraft, 'user-A', 2500)).toBe(false);
  });
});
