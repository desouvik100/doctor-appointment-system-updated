const ACTIVE_QUEUE_STATUSES = new Set([
  'in_progress',
  'active',
  'checked-in',
  'confirmed',
  'waiting',
]);

const TERMINAL_OR_INELIGIBLE_STATUSES = new Set([
  'completed',
  'cancelled',
  'canceled',
  'no_show',
  'pending_payment',
  'rejected',
]);

export function getStatusPriority(status = '') {
  const norm = String(status).toLowerCase();
  if (norm === 'in_progress' || norm === 'active') return 0;
  if (norm === 'checked-in') return 1;
  if (norm === 'confirmed' || norm === 'waiting') return 2;
  return 99;
}

export function isSameLocalCalendarDay(dateValue, referenceDate = new Date()) {
  if (!dateValue) return false;
  const parsed = new Date(dateValue);
  if (Number.isNaN(parsed.getTime())) return false;
  return (
    parsed.getFullYear() === referenceDate.getFullYear() &&
    parsed.getMonth() === referenceDate.getMonth() &&
    parsed.getDate() === referenceDate.getDate()
  );
}

export function isClinicQueueEligible(appointment, { userId = null, now = new Date() } = {}) {
  if (!appointment || !(appointment.id || appointment._id)) return false;

  const mode = String(appointment.consultationType || appointment.type || '').toLowerCase();
  if (mode === 'online' || mode === 'virtual' || mode === 'video') {
    return false;
  }

  if (userId && appointment.userId) {
    const ownerId =
      typeof appointment.userId === 'object'
        ? appointment.userId._id || appointment.userId.id
        : appointment.userId;
    if (ownerId && String(ownerId) !== String(userId)) {
      return false;
    }
  }

  const status = String(appointment.status || '').toLowerCase();
  if (TERMINAL_OR_INELIGIBLE_STATUSES.has(status) || !ACTIVE_QUEUE_STATUSES.has(status)) {
    return false;
  }

  return isSameLocalCalendarDay(appointment.dateTime || appointment.date || appointment.appointmentDate, now);
}

export function sortQueueCandidates(appointments, activeQueue = null, options = {}) {
  const eligible = (Array.isArray(appointments) ? appointments : []).filter((apt) =>
    isClinicQueueEligible(apt, options)
  );

  const activeId = activeQueue?.appointmentId ? String(activeQueue.appointmentId) : null;
  const filtered = eligible.filter((apt) => {
    const id = String(apt.id || apt._id);
    if (activeId && id === activeId && activeQueue?.userCompleted) {
      return false;
    }
    return true;
  });

  return filtered.sort((a, b) => {
    const rankDiff = getStatusPriority(a.status) - getStatusPriority(b.status);
    if (rankDiff !== 0) return rankDiff;

    const aMatchesActive = activeId && String(a.id || a._id) === activeId ? 0 : 1;
    const bMatchesActive = activeId && String(b.id || b._id) === activeId ? 0 : 1;
    if (aMatchesActive !== bMatchesActive) return aMatchesActive - bMatchesActive;

    const aTime = new Date(a.dateTime || a.date || a.appointmentDate || 0).getTime();
    const bTime = new Date(b.dateTime || b.date || b.appointmentDate || 0).getTime();
    return aTime - bTime;
  });
}

export function selectActiveClinicQueue({
  appointments = [],
  activeQueue = null,
  userId = null,
  now = new Date(),
} = {}) {
  const candidates = sortQueueCandidates(appointments, activeQueue, { userId, now });
  if (candidates.length === 0) return null;

  const top = candidates[0];
  const topId = String(top.id || top._id);
  const matchesSocketQueue =
    activeQueue?.appointmentId && String(activeQueue.appointmentId) === topId;

  const resolvedToken = matchesSocketQueue
    ? activeQueue.userQueueNumber ?? top.queueNumber ?? top.tokenNumber ?? null
    : top.queueNumber ?? top.tokenNumber ?? null;

  return {
    ...top,
    id: topId,
    queueNumber: resolvedToken,
  };
}

export function isValidBookingDraft(bookingDraft, currentUserId = null, now = Date.now()) {
  if (!bookingDraft || typeof bookingDraft !== 'object') return false;
  if (!bookingDraft.doctorId) return false;
  if (currentUserId && bookingDraft.userId && String(bookingDraft.userId) !== String(currentUserId)) {
    return false;
  }
  if (bookingDraft.expiresAt && Number(now) > Number(bookingDraft.expiresAt)) {
    return false;
  }
  return true;
}

export function resolveHomePrimaryAction({ queue = null, bookingDraft = null, userId = null, now = Date.now() } = {}) {
  if (queue && (queue.id || queue._id)) {
    const token = queue.queueNumber ?? queue.tokenNumber;
    return {
      kind: 'queue',
      label: token != null ? `View queue · Token ${token}` : 'View queue',
      screen: 'AppointmentDetails',
      params: { appointmentId: queue.id || queue._id },
    };
  }

  if (isValidBookingDraft(bookingDraft, userId, now)) {
    return {
      kind: 'draft',
      label: 'Continue booking',
      screen: 'SlotSelection',
      params: {
        doctorId: bookingDraft.doctorId,
        consultationType: bookingDraft.consultationType,
        preselectedDate: bookingDraft.preselectedDate,
      },
    };
  }

  return {
    kind: 'discover',
    label: 'Find a doctor',
    screen: 'DoctorSearch',
    params: undefined,
  };
}
