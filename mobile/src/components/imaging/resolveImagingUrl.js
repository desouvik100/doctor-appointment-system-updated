import { API_URL } from '../../config/env';

const DICOM_EXT_RE = /\.(dcm|dicom|dic)$/i;

export const getApiOrigin = () => API_URL.replace(/\/api\/?$/, '');

export const extractImagingSegments = (rawUrl = '', fallbackPatientId = '') => {
  const cleaned = String(rawUrl || '').split('?')[0];
  const uploadMatch = cleaned.match(/\/uploads\/imaging\/([^/]+)\/([^/]+)$/);
  if (uploadMatch) {
    return {
      patientSeg: decodeURIComponent(uploadMatch[1]),
      fileSeg: decodeURIComponent(uploadMatch[2]),
    };
  }
  const renderMatch = cleaned.match(/\/imaging\/render\/([^/]+)\/([^/]+)$/);
  if (renderMatch) {
    return {
      patientSeg: decodeURIComponent(renderMatch[1]),
      fileSeg: decodeURIComponent(renderMatch[2]),
    };
  }
  if (fallbackPatientId && cleaned && !cleaned.includes('/')) {
    return { patientSeg: String(fallbackPatientId), fileSeg: cleaned };
  }
  return null;
};

export const isDicomSource = (img = {}, resolvedUrl = '') => {
  const candidate = String(img?.fileName || img?.fileUrl || resolvedUrl || '').split('?')[0];
  if (/\.(png|jpe?g)$/i.test(candidate)) return false;
  return (
    DICOM_EXT_RE.test(candidate) ||
    String(img?.fileType || '').toUpperCase() === 'DICOM' ||
    String(resolvedUrl).includes('/imaging/render/')
  );
};

export const resolveImagingImageUrl = (
  imgOrUrl,
  { fallbackPatientId = '', preset = 'auto', invert = false } = {}
) => {
  const origin = getApiOrigin();
  const isString = typeof imgOrUrl === 'string';
  const img = isString ? { fileUrl: imgOrUrl } : imgOrUrl || {};

  let raw = img.renderUrl || img.imageUrl || img.thumbnailUrl || img.url || img.fileUrl || '';
  if (!raw) return null;

  const isRawDicomPath = DICOM_EXT_RE.test(String(raw).split('?')[0]) && !String(raw).includes('/imaging/render/');
  if (isRawDicomPath || raw.includes('/uploads/imaging/')) {
    const segs = extractImagingSegments(img.fileUrl || raw, fallbackPatientId);
    if (segs) {
      raw = `${API_URL}/imaging/render/${encodeURIComponent(segs.patientSeg)}/${encodeURIComponent(segs.fileSeg)}`;
    }
  } else if (!/^https?:\/\//i.test(raw)) {
    if (raw.startsWith('/api/')) {
      raw = `${origin}${raw}`;
    } else if (raw.startsWith('/')) {
      raw = `${origin}${raw}`;
    } else {
      raw = `${origin}/${raw}`;
    }
  }

  if (raw.includes('/imaging/render/')) {
    const [base, existingQuery = ''] = raw.split('?');
    const params = new URLSearchParams(existingQuery);
    if (preset && preset !== 'auto') {
      params.set('preset', preset);
    } else {
      params.delete('preset');
    }
    if (invert) {
      params.set('invert', '1');
    } else {
      params.delete('invert');
    }
    const qs = params.toString();
    return qs ? `${base}?${qs}` : base;
  }

  return raw;
};
