const express = require('express');

let router = express.Router();
const Doctor = require('../models/Doctor');
const { invalidateQueueCache } = require('../services/unifiedQueueService');
const DoctorSchedule = require('../models/DoctorSchedule');

router.get('/doctor/:doctorId', async (req, res) => {
  try {
    let schedule = await DoctorSchedule.findOne({ doctorId: req.params.doctorId });

    if (!schedule) {
      const defaultSlot = { startTime: '09:00', endTime: '17:00', slotDuration: 15, maxPatients: 20 };
      schedule = new DoctorSchedule({
        doctorId: req.params.doctorId,
        weeklySchedule: {
          monday: { isWorking: true, slots: [defaultSlot] },
          tuesday: { isWorking: true, slots: [defaultSlot] },
          wednesday: { isWorking: true, slots: [defaultSlot] },
          thursday: { isWorking: true, slots: [defaultSlot] },
          friday: { isWorking: true, slots: [defaultSlot] },
          saturday: { isWorking: true, slots: [{ ...defaultSlot, endTime: '14:00' }] },
          sunday: { isWorking: false, slots: [] }
        }
      });
      await schedule.save();
    }


    res.json(schedule);
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.put('/doctor/:doctorId', async (req, res) => {
  try {
    const schedule = await DoctorSchedule.findOneAndUpdate(
      { doctorId: req.params.doctorId },
      req.body,
      { new: true, upsert: true }
    );
    if (req.body?.weeklySchedule) {
      const weeklySync = {};
      const dayKeys = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
      let firstWorkingSlot = null;
      dayKeys.forEach((dayKey) => {
        const dayVal = req.body.weeklySchedule[dayKey];
        if (dayVal) {
          weeklySync[dayKey] = {
            isAvailable: dayVal.isWorking !== false,
            slots: Array.isArray(dayVal.slots) ? dayVal.slots : [],
          };
          if (dayVal.isWorking !== false && Array.isArray(dayVal.slots) && dayVal.slots[0] && !firstWorkingSlot) {
            firstWorkingSlot = dayVal.slots[0];
          }
        }
      });
      const docUpdate = { weeklySchedule: weeklySync };
      if (firstWorkingSlot?.startTime && firstWorkingSlot?.endTime) {
        docUpdate['consultationSettings.inClinicStartTime'] = firstWorkingSlot.startTime;
        docUpdate['consultationSettings.inClinicEndTime'] = firstWorkingSlot.endTime;
        if (firstWorkingSlot.maxPatients) {
          docUpdate['consultationSettings.maxInClinicSlots'] = Number(firstWorkingSlot.maxPatients);
        }
      }
      await Doctor.findByIdAndUpdate(req.params.doctorId, { $set: docUpdate });
    }
    await invalidateQueueCache(req.params.doctorId);
    res.json({ message: 'Schedule updated', schedule });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});
router.post('/doctor/:doctorId/block', async (req, res) => {
  try {
    const { date, reason, isFullDay, blockedSlots } = req.body;

    const schedule = await DoctorSchedule.findOneAndUpdate(
      { doctorId: req.params.doctorId },
      { $push: { blockedDates: { date, reason, isFullDay, blockedSlots } } },
      { new: true }
    );
    res.json({ message: 'Date blocked', schedule });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.delete('/doctor/:doctorId/block/:dateId', async (req, res) => {
  try {
    const schedule = await DoctorSchedule.findOneAndUpdate(
      { doctorId: req.params.doctorId },
      { $pull: { blockedDates: { _id: req.params.dateId } } },
      { new: true }
    );
    res.json({ message: 'Date unblocked', schedule });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.post('/doctor/:doctorId/vacation', async (req, res) => {
  try {
    const { isActive, startDate, endDate, message } = req.body;

    const schedule = await DoctorSchedule.findOneAndUpdate(
      { doctorId: req.params.doctorId },
      { vacationMode: { isActive, startDate, endDate, message } },
      { new: true }
    );
    res.json({ message: 'Vacation mode updated', schedule });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

router.get('/doctor/:doctorId/slots/:date', async (req, res) => {
  try {
    const { doctorId, date } = req.params;
    const schedule = await DoctorSchedule.findOne({ doctorId });

    if (!schedule) {
      return res.json({ slots: [], message: 'No schedule found' });
    }

    const dateObj = new Date(date);
    const dayName = dateObj.toLocaleDateString('en-US', { weekday: 'lowercase' });
    const daySchedule = schedule.weeklySchedule[dayName];
    if (schedule.vacationMode?.isActive) {
      const start = new Date(schedule.vacationMode.startDate);
      const end = new Date(schedule.vacationMode.endDate);
      if (dateObj >= start && dateObj <= end) {
        return res.json({ slots: [], message: schedule.vacationMode.message || 'Doctor on vacation' });
      }
    }

    const isBlocked = schedule.blockedDates.some(b =>
      new Date(b.date).toDateString() === dateObj.toDateString() && b.isFullDay
    );
    if (isBlocked) {
      return res.json({ slots: [], message: 'Date not available' });
    }

    if (!daySchedule?.isWorking) {
      return res.json({ slots: [], message: 'Doctor not available on this day' });
    }

    const slots = [];
    daySchedule.slots.forEach(slot => {
      const [startHour, startMin] = slot.startTime.split(':').map(Number);
      const [endHour, endMin] = slot.endTime.split(':').map(Number);

      let current = startHour * 60 + startMin;
      const end = endHour * 60 + endMin;

      while (current < end) {
        const hours = Math.floor(current / 60);
        const mins = current % 60;

        slots.push(`${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}`);
        current += slot.slotDuration;
      }
    });

    res.json({ slots, daySchedule });
  } catch (error) {
    res.status(500).json({ message: 'Server error', error: error.message });
  }
});

module.exports = router;
