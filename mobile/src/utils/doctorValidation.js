/**
 * Shared validation and display helpers for discovered doctor records.
 * Prevents placeholder IDs, inactive/unapproved profiles, and fabricated
 * ratings, review counts, experience, distance, or availability strings.
 */

const PLACEHOLDER_ID_PREFIXES = ['avail_', 'sample_', 'mock_', 'fake_', 'test_doc_'];

export const isValidDoctorId = (doctor) => {
  if (!doctor || typeof doctor !== 'object') return false;
  const rawId = doctor._id ?? doctor.id;
  if (!rawId) return false;
  const id = String(rawId).trim();
  if (!id) return false;
  const lower = id.toLowerCase();
  if (PLACEHOLDER_ID_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    return false;
  }
  return id.length >= 12;
};

export const isValidDoctorRecord = (doctor) => {
  if (!isValidDoctorId(doctor)) return false;
  if (typeof doctor.name !== 'string' || !doctor.name.trim()) return false;
  if (doctor.isActive === false) return false;
  if (
    doctor.approvalStatus &&
    String(doctor.approvalStatus).toLowerCase() !== 'approved'
  ) {
    return false;
  }
  return true;
};

export const filterValidDoctors = (list) => {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const valid = [];
  for (const doc of list) {
    if (!isValidDoctorRecord(doc)) continue;
    const id = String(doc._id ?? doc.id);
    if (seen.has(id)) continue;
    seen.add(id);
    valid.push(doc);
  }
  return valid;
};

export const isDoctorCurrentlyOnline = (doctor, maxAgeMs = 3 * 60 * 1000) => {
  if (!isValidDoctorRecord(doctor)) return false;
  if (doctor.isOnline !== true) return false;
  if (doctor.lastActiveAt) {
    const lastActive = new Date(doctor.lastActiveAt).getTime();
    if (!Number.isFinite(lastActive) || Date.now() - lastActive > maxAgeMs) {
      return false;
    }
  }
  return true;
};

export const formatDoctorRating = (doctor) => {
  const numericRating = Number(doctor?.rating);
  const rawCount = Number(doctor?.reviewCount ?? doctor?.reviews);
  const count = Number.isFinite(rawCount) && rawCount > 0 ? Math.floor(rawCount) : 0;

  if (Number.isFinite(numericRating) && numericRating > 0 && numericRating <= 5) {
    return {
      hasRating: true,
      display: numericRating.toFixed(1),
      count,
      label: count > 0 ? `${numericRating.toFixed(1)} (${count})` : numericRating.toFixed(1),
    };
  }

  return {
    hasRating: false,
    display: 'New',
    count,
    label: count > 0 ? `New (${count})` : 'New',
  };
};

export const formatDoctorExperience = (doctor) => {
  const raw = doctor?.experience ?? doctor?.yearsOfExperience;
  if (raw === null || raw === undefined || raw === '') {
    return null;
  }
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) {
    return null;
  }
  if (num === 0) {
    return '< 1 yr exp';
  }
  return `${Math.floor(num)} yrs exp`;
};

export const formatDoctorClinic = (doctor) => {
  if (!doctor || typeof doctor !== 'object') return null;
  const clinicName =
    doctor.clinicId?.name ||
    doctor.hospitalName ||
    doctor.clinicName ||
    doctor.hospital ||
    (typeof doctor.clinic === 'string' ? doctor.clinic : doctor.clinic?.name);
  if (typeof clinicName !== 'string' || !clinicName.trim()) {
    return null;
  }
  return clinicName.trim();
};

export const formatDoctorDistance = (doctor) => {
  const raw = doctor?.distance;
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return null;
  return `${num.toFixed(1)} km`;
};

export default {
  isValidDoctorId,
  isValidDoctorRecord,
  filterValidDoctors,
  isDoctorCurrentlyOnline,
  formatDoctorRating,
  formatDoctorExperience,
  formatDoctorClinic,
  formatDoctorDistance,
};
