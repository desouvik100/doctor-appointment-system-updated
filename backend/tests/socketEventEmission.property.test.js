const fc = require('fast-check');
const { Server } = require('socket.io');
const { initializeSocket, emitAppointmentCreated } = require('../services/socketManager');
const { getUserRoom, getDoctorRoom, getClinicRoom, SOCKET_EVENTS } = require('../config/socketConfig');

jest.mock('socket.io', () => ({ Server: jest.fn() }));

test('appointment creation sends the same appointment to its patient, doctor and clinic rooms', () => {
  const emit = jest.fn();
  const to = jest.fn(() => ({ emit }));
  Server.mockImplementation(() => ({ use: jest.fn(), on: jest.fn(), to }));
  initializeSocket({});
  fc.assert(fc.property(fc.uuid(), fc.uuid(), fc.uuid(), (userId, doctorId, clinicId) => {
    to.mockClear();
    emit.mockClear();
    const appointment = { userId, doctorId, clinicId };
    emitAppointmentCreated(appointment);
    expect(to.mock.calls.flat()).toEqual([getUserRoom(userId), getDoctorRoom(doctorId), getClinicRoom(clinicId)]);
    expect(emit).toHaveBeenCalledTimes(3);
    expect(emit).toHaveBeenCalledWith(SOCKET_EVENTS.APPOINTMENT_CREATED, {
      appointment, timestamp: expect.any(String),
    });
  }));
});
