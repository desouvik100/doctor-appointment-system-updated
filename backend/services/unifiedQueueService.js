const mongoose = require('mongoose');
const Appointment = require('../models/Appointment');
const QueueCounter = require('../models/QueueCounter');
const cacheService = require('./cacheService');

const ACTIVE_QUEUE_STATUSES = ['pending', 'confirmed', 'in_progress'];
const ISSUED_QUEUE_STATUSES = ['pending', 'confirmed', 'in_progress', 'completed'];
const PENDING_PAYMENT_HOLD_MS = 10 * 60 * 1000;
const queueAllocationMutexes = new Map();

function buildQueueScopeKey(doctorId, dateStr, consultationType = null) {
  const modeScope = consultationType && consultationType !== 'all'
    ? (isVirtualConsultationType(consultationType) ? 'virtual' : 'in_person')
    : 'all';
  return `${String(doctorId)}:${dateStr}:${modeScope}`;
}

async function withQueueAllocationLock(lockKey, fn) {
  const previous = queueAllocationMutexes.get(lockKey) || Promise.resolve();
  let releaseNext;
  const current = new Promise((resolve) => {
    releaseNext = resolve;
  });
  const chained = previous.then(() => current);
  queueAllocationMutexes.set(lockKey, chained);

  await previous;
  try {
    return await fn();
  } finally {
    releaseNext();
    if (queueAllocationMutexes.get(lockKey) === chained) {
      queueAllocationMutexes.delete(lockKey);
    }
  }
}

function normalizeTime24(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  const ampmMatch = trimmed.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (ampmMatch) {
    let h = Number(ampmMatch[1]);
    const m = ampmMatch[2];
    const p = ampmMatch[3].toUpperCase();
    if (p === 'AM') h = h === 12 ? 0 : h;
    else h = h === 12 ? 12 : h + 12;
    return `${String(h).padStart(2, '0')}:${m}`;
  }
  const h24 = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  return h24 ? `${String(Number(h24[1])).padStart(2, '0')}:${h24[2]}` : trimmed;
}

function formatTime12(time24) {
  const norm = normalizeTime24(time24);
  if (!norm) return '';
  const [hStr, mStr] = norm.split(':');
  const h = Number(hStr);
  if (Number.isNaN(h)) return norm;
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mStr} ${period}`;
}

function formatWindowLabel(startTime, endTime) {
  const startLabel = formatTime12(startTime);
  const endLabel = formatTime12(endTime);
  if (startLabel && endLabel) return `${startLabel} – ${endLabel}`;
  return startLabel || endLabel || 'By Queue';
}

function parseLocalDateBounds(dateInput) {
  let appointmentDate;
  if (dateInput instanceof Date) {
    appointmentDate = new Date(dateInput);
  } else if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())) {
    const [year, month, day] = dateInput.trim().split('-').map(Number);
    appointmentDate = new Date(year, month - 1, day);
  } else {
    appointmentDate = new Date(dateInput || Date.now());
  }
  appointmentDate.setHours(0, 0, 0, 0);

  const y = appointmentDate.getFullYear();
  const m = String(appointmentDate.getMonth() + 1).padStart(2, '0');
  const d = String(appointmentDate.getDate()).padStart(2, '0');
  const dateStr = `${y}-${m}-${d}`;

  const startOfDay = new Date(appointmentDate);
  const endOfDay = new Date(appointmentDate);
  endOfDay.setHours(23, 59, 59, 999);

  return { dateStr, appointmentDate, startOfDay, endOfDay };
}

function isVirtualConsultationType(consultationType) {
  return consultationType === 'online' || consultationType === 'virtual';
}

function buildConsultationModeFilter(consultationType) {
  if (!consultationType || consultationType === 'all') return null;
  return isVirtualConsultationType(consultationType)
    ? { $in: ['online', 'virtual'] }
    : 'in_person';
}

function buildOccupiedAppointmentFilter(doctorId, dateInput, consultationType = null) {
  const { startOfDay, endOfDay } = parseLocalDateBounds(dateInput);
  const staleCutoff = new Date(Date.now() - PENDING_PAYMENT_HOLD_MS);

  const filter = {
    doctorId,
    date: { $gte: startOfDay, $lte: endOfDay },
    $or: [
      { status: { $in: ISSUED_QUEUE_STATUSES } },
      { status: 'pending_payment', createdAt: { $gte: staleCutoff } },
    ],
  };

  const modeFilter = buildConsultationModeFilter(consultationType);
  if (modeFilter) {
    filter.consultationType = modeFilter;
  }

  return filter;
}

function extractOccupiedQueueNumbers(appointments = []) {
  const usedSet = new Set();
  let fallbackCounter = 0;

  appointments.forEach((apt) => {
    const rawNum = Number(apt.queueNumber || apt.tokenNumber);
    if (Number.isInteger(rawNum) && rawNum > 0) {
      usedSet.add(rawNum);
    } else {
      fallbackCounter += 1;
    }
  });

  // Backfill sequential numbers for legacy rows missing queueNumber so counts stay aligned
  let nextFill = 1;
  while (fallbackCounter > 0) {
    if (!usedSet.has(nextFill)) {
      usedSet.add(nextFill);
      fallbackCounter -= 1;
    }
    nextFill += 1;
  }

  return Array.from(usedSet).sort((a, b) => a - b);
}

function computeNextSequentialQueueNumber(bookedNumbers = []) {
  if (!bookedNumbers.length) return 1;
  return Math.max(...bookedNumbers) + 1;
}

function slotTypeMatchesMode(slotType, requestedType) {
  if (!requestedType || requestedType === 'all') return true;
  if (isVirtualConsultationType(requestedType)) {
    return ['virtual', 'online', 'both'].includes(slotType || 'both');
  }
  return ['in-clinic', 'clinic', 'both'].includes(slotType || 'both');
}

function buildDoctorScheduleSlots(
  doctor,
  dateInput,
  bookedTimesSet = new Set(),
  consultationType = null,
  unmatchedBookedCount = 0
) {
  const { appointmentDate } = parseLocalDateBounds(dateInput);
  if (Number.isNaN(appointmentDate.getTime())) {
    return { available: false, reason: 'Invalid date format', slots: [], isSpecialDate: false, dayOfWeek: null };
  }

  const dayOfWeek = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][appointmentDate.getDay()];

  const blockedDay = (doctor.blockedDays || []).find((bd) => {
    const bdDate = new Date(bd.date || bd);
    return !Number.isNaN(bdDate.getTime()) && bdDate.toDateString() === appointmentDate.toDateString();
  });
  if (blockedDay) {
    return {
      available: false,
      reason: blockedDay.reason || 'Doctor unavailable on this date',
      slots: [],
      isSpecialDate: false,
      dayOfWeek,
    };
  }

  const specialDate = (doctor.specialDates || []).find((sd) => {
    const sdDate = new Date(sd.date);
    return !Number.isNaN(sdDate.getTime()) && sdDate.toDateString() === appointmentDate.toDateString();
  });

  let daySchedule;
  let isSpecialDate = false;

  if (specialDate) {
    isSpecialDate = true;
    if (!specialDate.isAvailable) {
      return {
        available: false,
        reason: specialDate.reason || 'Doctor not available on this date',
        slots: [],
        isSpecialDate,
        dayOfWeek,
      };
    }
    daySchedule = { isAvailable: true, slots: specialDate.slots };
  } else {
    daySchedule = doctor.weeklySchedule?.[dayOfWeek];
  }

  if (daySchedule && daySchedule.isAvailable === false) {
    return {
      available: false,
      reason: `Doctor not available on ${dayOfWeek}s`,
      slots: [],
      isSpecialDate,
      dayOfWeek,
    };
  }

  const settings = doctor.consultationSettings || {};
  const defaultDuration = Number(settings.slotDuration || doctor.consultationDuration || 30);
  const bufferTime = Number(settings.bufferTime ?? 5);

  const now = new Date();
  const isToday = appointmentDate.toDateString() === now.toDateString();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const slotMap = new Map();
  const pushWindowSlots = (startTimeStr, endTimeStr, duration, slotType) => {
    if (!startTimeStr || !endTimeStr) return;
    const [startHour, startMin] = startTimeStr.split(':').map(Number);
    const [endHour, endMin] = endTimeStr.split(':').map(Number);
    if (Number.isNaN(startHour) || Number.isNaN(endHour)) return;

    let currentTime = startHour * 60 + (startMin || 0);
    const endTime = endHour * 60 + (endMin || 0);
    const step = Math.max(5, Number(duration) || defaultDuration);

    while (currentTime + step <= endTime) {
      const hour = Math.floor(currentTime / 60);
      const min = currentTime % 60;
      const timeStr = `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
      const isPast = isToday && currentTime <= nowMinutes + 5;
      const isBooked = bookedTimesSet.has(timeStr);

      if (slotMap.has(timeStr)) {
        const existing = slotMap.get(timeStr);
        if (existing.type !== slotType) {
          existing.type = 'both';
        }
        existing.available = existing.available && !isPast && !isBooked;
        existing.isBooked = existing.isBooked || isBooked;
      } else {
        slotMap.set(timeStr, {
          time: timeStr,
          type: slotType,
          available: !isPast && !isBooked,
          isBooked,
        });
      }

      currentTime += step + Number(bufferTime || 0);
    }
  };

  const clinicEnabled =
    settings.inClinicConsultationEnabled !== false && !doctor.bookingControls?.clinicBookingPaused;
  const virtualEnabled =
    settings.virtualConsultationEnabled !== false && !doctor.bookingControls?.onlineBookingPaused;

  if (daySchedule?.slots && daySchedule.slots.length > 0) {
    daySchedule.slots.forEach((slot) => {
      pushWindowSlots(slot.startTime, slot.endTime, defaultDuration, slot.type || 'both');
    });
  } else {
    if (clinicEnabled) {
      pushWindowSlots(
        settings.inClinicStartTime || '09:00',
        settings.inClinicEndTime || '19:00',
        settings.inClinicSlotDuration || 30,
        'in-clinic'
      );
    }
    if (virtualEnabled) {
      pushWindowSlots(
        settings.virtualStartTime || '08:00',
        settings.virtualEndTime || '20:00',
        settings.virtualSlotDuration || 20,
        'virtual'
      );
    }
  }

  let slots = Array.from(slotMap.values()).sort((a, b) => a.time.localeCompare(b.time));
  if (consultationType && consultationType !== 'all') {
    slots = slots.filter((s) => slotTypeMatchesMode(s.type, consultationType));
  }

  // Reserve unmatched occupied queue slots sequentially so slot availability reflects walk-ins booked outside grid times
  let remainingToLock = Math.max(0, Number(unmatchedBookedCount) || 0);
  if (remainingToLock > 0) {
    slots = slots.map((slot) => {
      if (remainingToLock > 0 && slot.available) {
        remainingToLock -= 1;
        return { ...slot, available: false, isBooked: true, bookedByQueue: true };
      }
      return slot;
    });
  }

  return {
    available: slots.length > 0 || clinicEnabled || virtualEnabled,
    isSpecialDate,
    dayOfWeek,
    slots,
    clinicEnabled,
    virtualEnabled,
  };
}

function getDoctorSessionWindows(doctor, dateInput, consultationType = null, doctorScheduleDoc = null) {
  const { appointmentDate } = parseLocalDateBounds(dateInput);
  if (Number.isNaN(appointmentDate.getTime()) || !doctor) {
    return {
      available: false,
      reason: 'Doctor schedule unavailable',
      consultationWindows: [],
      windowLabel: '',
      isSpecialDate: false,
      dayOfWeek: null,
    };
  }

  const dayOfWeek = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][appointmentDate.getDay()];

  if (doctorScheduleDoc?.vacationMode?.isActive) {
    const vacStart = doctorScheduleDoc.vacationMode.startDate ? new Date(doctorScheduleDoc.vacationMode.startDate) : null;
    const vacEnd = doctorScheduleDoc.vacationMode.endDate ? new Date(doctorScheduleDoc.vacationMode.endDate) : null;
    if ((!vacStart || appointmentDate >= vacStart) && (!vacEnd || appointmentDate <= vacEnd)) {
      return {
        available: false,
        reason: doctorScheduleDoc.vacationMode.message || 'Doctor is currently on leave',
        consultationWindows: [],
        windowLabel: '',
        isSpecialDate: false,
        dayOfWeek,
      };
    }
  }

  const blockedDay = [
    ...(doctor.blockedDays || []),
    ...(doctorScheduleDoc?.blockedDates || []).filter(b => b.isFullDay !== false),
  ].find((bd) => {
    const bdDate = new Date(bd.date || bd);
    return !Number.isNaN(bdDate.getTime()) && bdDate.toDateString() === appointmentDate.toDateString();
  });

  if (blockedDay) {
    return {
      available: false,
      reason: blockedDay.reason || 'Doctor unavailable on this date',
      consultationWindows: [],
      windowLabel: '',
      isSpecialDate: false,
      dayOfWeek,
    };
  }

  const specialDate = (doctor.specialDates || []).find((sd) => {
    const sdDate = new Date(sd.date);
    return !Number.isNaN(sdDate.getTime()) && sdDate.toDateString() === appointmentDate.toDateString();
  });

  const scheduleDay = doctorScheduleDoc?.weeklySchedule?.[dayOfWeek];
  const docDay = doctor.weeklySchedule?.[dayOfWeek];
  let isSpecialDate = false;
  let daySlots = null;

  if (specialDate) {
    isSpecialDate = true;
    if (!specialDate.isAvailable) {
      return {
        available: false,
        reason: specialDate.reason || 'Doctor not available on this date',
        consultationWindows: [],
        windowLabel: '',
        isSpecialDate,
        dayOfWeek,
      };
    }
    daySlots = specialDate.slots || [];
  } else if (scheduleDay) {
    if (scheduleDay.isWorking === false) {
      return {
        available: false,
        reason: `Doctor not available on ${dayOfWeek}s`,
        consultationWindows: [],
        windowLabel: '',
        isSpecialDate,
        dayOfWeek,
      };
    }
    daySlots = scheduleDay.slots || [];
  } else if (docDay) {
    if (docDay.isAvailable === false) {
      return {
        available: false,
        reason: `Doctor not available on ${dayOfWeek}s`,
        consultationWindows: [],
        windowLabel: '',
        isSpecialDate,
        dayOfWeek,
      };
    }
    daySlots = docDay.slots || [];
  }

  const settings = doctor.consultationSettings || {};
  const clinicEnabled =
    settings.inClinicConsultationEnabled !== false && !doctor.bookingControls?.clinicBookingPaused;
  const virtualEnabled =
    settings.virtualConsultationEnabled !== false && !doctor.bookingControls?.onlineBookingPaused;

  const rawWindows = [];
  if (Array.isArray(daySlots) && daySlots.length > 0) {
    daySlots.forEach((slot) => {
      if (slot.startTime && slot.endTime) {
        const sType = slot.type || 'both';
        if (slotTypeMatchesMode(sType, consultationType)) {
          rawWindows.push({
            startTime: normalizeTime24(slot.startTime),
            endTime: normalizeTime24(slot.endTime),
            label: formatWindowLabel(slot.startTime, slot.endTime),
            type: sType,
            maxPatients: slot.maxPatients || null,
          });
        }
      }
    });
  } else {
    if (clinicEnabled && slotTypeMatchesMode('in-clinic', consultationType)) {
      const st = settings.inClinicStartTime || '09:00';
      const et = settings.inClinicEndTime || '19:00';
      rawWindows.push({
        startTime: normalizeTime24(st),
        endTime: normalizeTime24(et),
        label: formatWindowLabel(st, et),
        type: 'in-clinic',
        maxPatients: settings.maxInClinicSlots || 20,
      });
    }
    if (virtualEnabled && slotTypeMatchesMode('virtual', consultationType)) {
      const st = settings.virtualStartTime || '08:00';
      const et = settings.virtualEndTime || '20:00';
      rawWindows.push({
        startTime: normalizeTime24(st),
        endTime: normalizeTime24(et),
        label: formatWindowLabel(st, et),
        type: 'virtual',
        maxPatients: settings.maxVirtualSlots || 15,
      });
    }
  }

  const seen = new Set();
  const consultationWindows = rawWindows.filter((w) => {
    const key = `${w.startTime}-${w.endTime}-${w.type}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const windowLabel = consultationWindows.map((w) => w.label).filter(Boolean).join(' · ');

  return {
    available: consultationWindows.length > 0,
    reason: consultationWindows.length > 0 ? null : 'Consultation mode paused or unavailable for this date',
    consultationWindows,
    windowLabel,
    isSpecialDate,
    dayOfWeek,
  };
}

async function getQueueSnapshot(doctorOrId, dateInput, consultationType = null, session = null) {
  const Doctor = require('../models/Doctor');
  const DoctorSchedule = require('../models/DoctorSchedule');
  let doctor = doctorOrId && typeof doctorOrId === 'object' && doctorOrId._id ? doctorOrId : null;
  const doctorId = doctor ? doctor._id : doctorOrId;

  if (!doctor && mongoose.Types.ObjectId.isValid(doctorId)) {
    doctor = await Doctor.findById(doctorId).select(
      'weeklySchedule specialDates blockedDays bookingControls consultationSettings consultationDuration consultationFee'
    );
  }

  let doctorScheduleDoc = null;
  if (mongoose.Types.ObjectId.isValid(doctorId)) {
    const schedQuery = DoctorSchedule.findOne({ doctorId });
    if (session) schedQuery.session(session);
    doctorScheduleDoc = await schedQuery.lean();
  }

  const { dateStr, startOfDay, endOfDay } = parseLocalDateBounds(dateInput);
  const mode = consultationType && consultationType !== 'all' ? consultationType : null;
  const isVirtual = mode ? isVirtualConsultationType(mode) : false;

  const settings = doctor?.consultationSettings || {};
  const virtualDuration = settings.virtualSlotDuration || doctor?.consultationDuration || 20;
  const inClinicDuration = settings.inClinicSlotDuration || doctor?.consultationDuration || 30;
  const slotDuration = isVirtual ? virtualDuration : inClinicDuration;

  const occupiedFilter = buildOccupiedAppointmentFilter(doctorId, dateStr, mode);
  const staleCutoff = new Date(Date.now() - PENDING_PAYMENT_HOLD_MS);

  const query = Appointment.find(occupiedFilter).sort({ queueNumber: 1, tokenNumber: 1, createdAt: 1 });
  if (session) query.session(session);
  const appointments = await query;

  const virtualCountQuery = Appointment.countDocuments({
    doctorId,
    date: { $gte: startOfDay, $lte: endOfDay },
    consultationType: { $in: ['online', 'virtual'] },
    $or: [
      { status: { $in: ISSUED_QUEUE_STATUSES } },
      { status: 'pending_payment', createdAt: { $gte: staleCutoff } },
    ],
  });
  const inClinicCountQuery = Appointment.countDocuments({
    doctorId,
    date: { $gte: startOfDay, $lte: endOfDay },
    consultationType: 'in_person',
    $or: [
      { status: { $in: ISSUED_QUEUE_STATUSES } },
      { status: 'pending_payment', createdAt: { $gte: staleCutoff } },
    ],
  });
  if (session) {
    virtualCountQuery.session(session);
    inClinicCountQuery.session(session);
  }

  const [virtualAppointments, inClinicAppointments] = await Promise.all([
    virtualCountQuery,
    inClinicCountQuery,
  ]);

  const bookedQueueNumbers = extractOccupiedQueueNumbers(appointments);
  const completedQueueNumbers = appointments
    .filter((a) => a.status === 'completed')
    .map((a) => Number(a.queueNumber || a.tokenNumber))
    .filter((n) => Number.isInteger(n) && n > 0)
    .sort((a, b) => a - b);
  const runningApt = appointments.find((a) => a.status === 'in_progress');
  const runningQueueNumber = runningApt ? Number(runningApt.queueNumber || runningApt.tokenNumber) || null : null;
  const waitingQueueNumbers = appointments
    .filter((a) => ['pending', 'confirmed'].includes(a.status))
    .map((a) => Number(a.queueNumber || a.tokenNumber))
    .filter((n) => Number.isInteger(n) && n > 0)
    .sort((a, b) => a - b);

  const currentQueueCount = appointments.length;
  const activeWaitingCount = appointments.filter((a) => ACTIVE_QUEUE_STATUSES.includes(a.status)).length;
  const nextQueueNumber = computeNextSequentialQueueNumber(bookedQueueNumbers);

  const sessionInfo = doctor
    ? getDoctorSessionWindows(doctor, dateStr, mode, doctorScheduleDoc)
    : { available: true, reason: null, consultationWindows: [], windowLabel: '' };

  const customWindowCap = sessionInfo.consultationWindows.find((w) => Number(w.maxPatients) > 0)?.maxPatients;
  const maxVirtualSlots = settings.maxVirtualSlots || customWindowCap || 15;
  const maxInClinicSlots = settings.maxInClinicSlots || customWindowCap || 20;
  const maxSlots = isVirtual ? maxVirtualSlots : maxInClinicSlots;

  const bookedTimesSet = new Set(appointments.map((a) => normalizeTime24(a.time)).filter(Boolean));
  let matchedGridCount = 0;
  if (doctor) {
    const rawSchedule = buildDoctorScheduleSlots(doctor, dateStr, bookedTimesSet, mode, 0);
    matchedGridCount = rawSchedule.slots.filter((s) => s.isBooked).length;
    const unmatchedBooked = Math.max(0, currentQueueCount - matchedGridCount);
    const schedule = buildDoctorScheduleSlots(doctor, dateStr, bookedTimesSet, mode, unmatchedBooked);
    const firstOpenSlot = schedule.slots.find((s) => s.available);

    const estimatedTime =
      firstOpenSlot?.time ||
      computeFallbackClockTime(
        isVirtual,
        currentQueueCount,
        slotDuration,
        settings,
        sessionInfo.consultationWindows[0]?.startTime
      );

    return {
      success: true,
      date: dateStr,
      available: sessionInfo.available,
      unavailableReason: sessionInfo.reason,
      consultationWindows: sessionInfo.consultationWindows,
      windowLabel: sessionInfo.windowLabel,
      currentQueueCount,
      activeWaitingCount,
      bookedCount: bookedQueueNumbers.length,
      bookedQueueNumbers,
      completedQueueNumbers,
      runningQueueNumber,
      waitingQueueNumbers,
      nextQueueNumber,
      bookedTimes: Array.from(bookedTimesSet),
      estimatedTime,
      maxSlots,
      availableSlots: Math.max(0, maxSlots - currentQueueCount),
      isFull: currentQueueCount >= maxSlots,
      slotDuration,
      consultationType: consultationType || 'all',
      virtualQueue: {
        count: virtualAppointments,
        maxSlots: maxVirtualSlots,
        available: Math.max(0, maxVirtualSlots - virtualAppointments),
      },
      inClinicQueue: {
        count: inClinicAppointments,
        maxSlots: maxInClinicSlots,
        available: Math.max(0, maxInClinicSlots - inClinicAppointments),
      },
    };
  }

  return {
    success: true,
    date: dateStr,
    available: true,
    unavailableReason: null,
    consultationWindows: [],
    windowLabel: '',
    currentQueueCount,
    activeWaitingCount,
    bookedCount: bookedQueueNumbers.length,
    bookedQueueNumbers,
    completedQueueNumbers,
    runningQueueNumber,
    waitingQueueNumbers,
    nextQueueNumber,
    bookedTimes: Array.from(bookedTimesSet),
    estimatedTime: computeFallbackClockTime(isVirtual, currentQueueCount, slotDuration, settings),
    maxSlots,
    availableSlots: Math.max(0, maxSlots - currentQueueCount),
    isFull: currentQueueCount >= maxSlots,
    slotDuration,
    consultationType: consultationType || 'all',
    virtualQueue: {
      count: virtualAppointments,
      maxSlots: maxVirtualSlots,
      available: Math.max(0, maxVirtualSlots - virtualAppointments),
    },
    inClinicQueue: {
      count: inClinicAppointments,
      maxSlots: maxInClinicSlots,
      available: Math.max(0, maxInClinicSlots - inClinicAppointments),
    },
  };
}

function computeFallbackClockTime(isVirtual, indexOffset, slotDuration, settings = {}, windowStart = null) {
  const defaultStart =
    windowStart ||
    (isVirtual ? (settings.virtualStartTime || '08:00') : (settings.inClinicStartTime || '09:00'));
  const [startH, startM] = defaultStart.split(':').map(Number);
  const baseMinutes = (Number.isNaN(startH) ? (isVirtual ? 8 : 9) : startH) * 60 + (startM || 0);
  const totalMinutes = baseMinutes + Math.max(0, indexOffset) * Math.max(5, slotDuration || 30);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return hours < 23 ? `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}` : null;
}

async function allocateQueueSpot(
  doctor,
  dateInput,
  consultationType = 'in_person',
  requestedTime = null,
  session = null,
  options = {}
) {
  const doctorId = doctor && typeof doctor === 'object' && doctor._id ? doctor._id : doctor;
  const { dateStr } = parseLocalDateBounds(dateInput);
  const scopeKey = buildQueueScopeKey(doctorId, dateStr, consultationType);

  return withQueueAllocationLock(scopeKey, async () => {
    const snapshot = await getQueueSnapshot(doctor, dateInput, consultationType, session);
    if (snapshot.isFull) {
      return {
        snapshot,
        isFull: true,
        timeConflict: false,
        maxSlots: snapshot.maxSlots,
        queueNumber: snapshot.nextQueueNumber,
        tokenNumber: snapshot.nextQueueNumber,
        assignedTime: snapshot.estimatedTime || '09:00',
        estimatedArrivalTime: snapshot.estimatedTime || '09:00',
      };
    }

    const requested24 = normalizeTime24(requestedTime);
    const hasConflict = Boolean(requested24 && snapshot.bookedTimes.includes(requested24));
    if (hasConflict && options.requireAvailableTime) {
      return {
        snapshot,
        isFull: false,
        timeConflict: true,
        maxSlots: snapshot.maxSlots,
        queueNumber: snapshot.nextQueueNumber,
        tokenNumber: snapshot.nextQueueNumber,
        assignedTime: requested24,
        estimatedArrivalTime: snapshot.estimatedTime || requested24,
      };
    }

    const baselineFloor = Math.max(0, (snapshot.nextQueueNumber || 1) - 1);
    const counterId = `queue:${scopeKey}`;
    await QueueCounter.updateOne(
      { _id: counterId },
      { $max: { seq: baselineFloor } },
      { upsert: true, ...(session ? { session } : {}) }
    );
    const counter = await QueueCounter.findOneAndUpdate(
      { _id: counterId },
      { $inc: { seq: 1 } },
      { new: true, upsert: true, ...(session ? { session } : {}) }
    );

    const allocatedNumber = Math.max(counter?.seq || 1, snapshot.nextQueueNumber || 1);
    const assignedTime =
      requested24 && !hasConflict
        ? requested24
        : (snapshot.estimatedTime || '09:00');

    return {
      snapshot,
      isFull: false,
      timeConflict: false,
      maxSlots: snapshot.maxSlots,
      queueNumber: allocatedNumber,
      tokenNumber: allocatedNumber,
      assignedTime,
      estimatedArrivalTime: snapshot.estimatedTime || assignedTime,
    };
  });
}

async function invalidateQueueCache(doctorId, dateInput = null) {
  if (!doctorId) return;
  const docId = String(doctorId?._id || doctorId);
  const { dateStr } = parseLocalDateBounds(dateInput || new Date());

  await Promise.all([
    cacheService.del(`queue:${docId}:${dateStr}:all`),
    cacheService.del(`queue:${docId}:${dateStr}:in_person`),
    cacheService.del(`queue:${docId}:${dateStr}:online`),
    cacheService.del(`queue:${docId}:${dateStr}:virtual`),
    cacheService.clearPattern(`queue:${docId}:${dateStr}`),
    cacheService.clearPattern(`route:/api/doctors/${docId}`),
    cacheService.clearPattern(`route:/api/appointments`),
  ]);
}

module.exports = {
  ACTIVE_QUEUE_STATUSES,
  ISSUED_QUEUE_STATUSES,
  normalizeTime24,
  formatTime12,
  formatWindowLabel,
  parseLocalDateBounds,
  isVirtualConsultationType,
  buildConsultationModeFilter,
  buildOccupiedAppointmentFilter,
  extractOccupiedQueueNumbers,
  computeNextSequentialQueueNumber,
  buildDoctorScheduleSlots,
  getDoctorSessionWindows,
  getQueueSnapshot,
  allocateQueueSpot,
  invalidateQueueCache,
};
