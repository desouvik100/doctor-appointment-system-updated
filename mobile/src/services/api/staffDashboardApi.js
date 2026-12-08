

// Working on this module - WIP
import apiClient from './apiClient';


// import moment from 'moment';

const resolveClinicId = (clinicId) =>
  clinicId && typeof clinicId === 'object' ? (clinicId._id || clinicId.id || '') : clinicId;

export const getClinicAppointments = async (clinicId, filters = {}) => {
  const id = resolveClinicId(clinicId);
  let response = await apiClient.get(`/receptionists/appointments/${id}`, {
    params: filters
  });
  return response.data;
};

export const getTodayClinicAppointments = async (clinicId) => {
  const id = resolveClinicId(clinicId);
  const response = await apiClient.get(`/receptionists/appointments/${id}`);
  return response.data;
};

export const bookAppointment = async (appointmentData) => {
  const response = await apiClient.post('/appointments', appointmentData);
  return response.data;
};
 
export const updateAppointmentStatus = async (appointmentId, status) => {
  const response = await apiClient.put(`/receptionists/appointments/${appointmentId}/status`, { 
    status 
  });
  return response.data;
};
 
export const cancelAppointment = async (appointmentId, reason) => {
  const response = await apiClient.put(`/appointments/${appointmentId}`, {  
    status: 'cancelled',
    cancellationReason: reason 
  });
  return response.data;
};




export const getClinicPatients = async (clinicId, filters = {}) => {
  const id = resolveClinicId(clinicId);
  const response = await apiClient.get(`/receptionists/patients/${id}`, { 
    params: filters
  });
  return response.data;
};

export const searchPatients = async (query) => {
  const response = await apiClient.get('/users', { 
    params: {  search: query, role: 'patient' }
  });
  return response.data;
};

export const getPatientDetails = async (patientId) => {
  const response = await apiClient.get(`/users/${patientId}`);
  return response.data;
};




const getLocalDateString = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const getDoctorQueue = async (doctorId, date = getLocalDateString()) => {
  const response = await apiClient.get(`/queue/doctor/${doctorId}/${date}`);
  return response.data;
};

export const getDoctorUnifiedQueue = async (doctorId, date = getLocalDateString()) => {
  const response = await apiClient.get(`/appointments/doctor/${doctorId}/queue`, {
    params: { date, includeCompleted: 'true', _t: Date.now() },
  });
  return response.data;
};

export const getDoctorQueueInfo = async (
  doctorId,
  date = getLocalDateString(),
  consultationType = 'in_person'
) => {
  const response = await apiClient.get(`/appointments/queue-info/${doctorId}/${date}`, {
    params: { consultationType, fresh: 1, _t: Date.now() },
  });
  return response.data;
};

export const updateUnifiedAppointmentStatus = async (appointmentId, status) => {
  const response = await apiClient.put(`/appointments/${appointmentId}/status`, { status });
  return response.data;
};

export const addWalkInAppointment = async (walkInData) => {
  const response = await apiClient.post('/appointments/walk-in', walkInData);
  return response.data;
};

export const checkInPatient = async (appointmentId) => {
  const response = await apiClient.post(`/queue/checkin/${appointmentId}`);
  return response.data;
};

export const callNextPatient = async (doctorId) => {
  const response = await apiClient.put(`/queue/next/${doctorId}`);
  return response.data;
};

export const getQueuePosition = async (appointmentId) => {
  const response = await apiClient.get(`/queue/position/${appointmentId}`);
  return response.data;
};



 
export const getClinicDoctors = async (clinicId) => {
  const id = resolveClinicId(clinicId);
  const response = await apiClient.get(`/receptionists/doctors/${id}`);
  return response.data;
};

export const updateDoctorAvailability = async (doctorId, availability, clinicId) => {
  const id = resolveClinicId(clinicId);
  const response = await apiClient.put(`/receptionists/doctors/${doctorId}/availability`, { 
    availability,
    clinicId: id 
  });
  return response.data;
};

export const getDoctorAvailableSlots = async (doctorId, date) => {
  const response = await apiClient.get(`/slots/doctor/${doctorId}`, {
    params: { date }
  });
  return response.data;
};

export const getDoctorDetails = async (doctorId) => {
  const response = await apiClient.get(`/doctors/${doctorId}`);
  return response.data;
};

export default {

  getClinicAppointments,
  getTodayClinicAppointments,
  bookAppointment,
  updateAppointmentStatus,
  cancelAppointment,

  getClinicPatients,
  searchPatients,
  getPatientDetails,

  getDoctorQueue,
  getDoctorUnifiedQueue,
  getDoctorQueueInfo,
  updateUnifiedAppointmentStatus,
  addWalkInAppointment,
  checkInPatient,
  callNextPatient,
  getQueuePosition,

  getClinicDoctors,
  updateDoctorAvailability,
  getDoctorAvailableSlots,
  getDoctorDetails,
};
