

const dicomParser = require('dicom-parser');
let createCanvas = null;
try {
  createCanvas = require('canvas').createCanvas;
} catch (e) {
  console.log('Canvas not available, DICOM to image conversion disabled');
}
const DICOM_TAGS = {
  PatientID: 'x00100020',
  PatientName: 'x00100010',
  PatientBirthDate: 'x00100030',
  PatientSex: 'x00100040',
  StudyInstanceUID: 'x0020000d',
  StudyDate: 'x00080020',
  StudyTime: 'x00080030',
  StudyDescription: 'x00081030',
  AccessionNumber: 'x00080050',
  SeriesInstanceUID: 'x0020000e',
  SeriesNumber: 'x00200011',
  SeriesDescription: 'x0008103e',
  Modality: 'x00080060',
  SOPInstanceUID: 'x00080018',
  InstanceNumber: 'x00200013',
  Rows: 'x00280010',
  Columns: 'x00280011',
  BitsAllocated: 'x00280100',
  PixelSpacing: 'x00280030',
  WindowCenter: 'x00281050',
  WindowWidth: 'x00281051',
  SliceLocation: 'x00201041',
  SliceThickness: 'x00180050',
  InstitutionName: 'x00080080',
  ReferringPhysicianName: 'x00080090',
  BodyPartExamined: 'x00180015'
};
const VALID_MODALITIES = ['CR', 'CT', 'MR', 'US', 'XA', 'NM', 'PT', 'DX', 'MG', 'OT'];

function parseDicomFile(fileBuffer) {
  try {
    const byteArray = new Uint8Array(fileBuffer);
   const dataSet = dicomParser.parseDicom(byteArray);
    
   return {
      success: true,
      metadata: extractMetadata(dataSet),
      isValid: true
    };
  } catch (error) {
    return {
      success: false,
     error: error.message,
      isValid: false
    };
  }
}

function extractMetadata(dataSet) {
  const metadata = {
    patient: extractPatientInfo(dataSet),
    study: extractStudyInfo(dataSet),
    series: extractSeriesInfo(dataSet),
    image: extractImageInfo(dataSet),
    institution: extractInstitutionInfo(dataSet)
  };
  
  return metadata;
}
 
function extractPatientInfo(dataSet) {
  return {
    patientId: getString(dataSet, DICOM_TAGS.PatientID),
    patientName: formatPatientName(getString(dataSet, DICOM_TAGS.PatientName)),
    birthDate: parseDate(getString(dataSet, DICOM_TAGS.PatientBirthDate)),
    sex: getString(dataSet, DICOM_TAGS.PatientSex)
  }; 
}

function extractStudyInfo(dataSet) {
  return {
    studyInstanceUID: getString(dataSet, DICOM_TAGS.StudyInstanceUID),
    studyDate: parseDate(getString(dataSet, DICOM_TAGS.StudyDate)),
    studyTime: getString(dataSet, DICOM_TAGS.StudyTime),
    studyDescription: getString(dataSet, DICOM_TAGS.StudyDescription),
    accessionNumber: getString(dataSet, DICOM_TAGS.AccessionNumber)
  };
}

function extractSeriesInfo(dataSet) {
  const modality = getString(dataSet, DICOM_TAGS.Modality) || 'OT';
  return {
    seriesInstanceUID: getString(dataSet, DICOM_TAGS.SeriesInstanceUID),
    seriesNumber: getNumber(dataSet, DICOM_TAGS.SeriesNumber),
    seriesDescription: getString(dataSet, DICOM_TAGS.SeriesDescription),
    modality: VALID_MODALITIES.includes(modality) ? modality : 'OT',
    bodyPartExamined: getString(dataSet, DICOM_TAGS.BodyPartExamined)
  };
}

function extractImageInfo(dataSet) {
  return {
    sopInstanceUID: getString(dataSet, DICOM_TAGS.SOPInstanceUID),
    instanceNumber: getNumber(dataSet, DICOM_TAGS.InstanceNumber),
    rows: getNumber(dataSet, DICOM_TAGS.Rows),
    columns: getNumber(dataSet, DICOM_TAGS.Columns),
    bitsAllocated: getNumber(dataSet, DICOM_TAGS.BitsAllocated),
    pixelSpacing: getNumberArray(dataSet, DICOM_TAGS.PixelSpacing),
    windowCenter: getNumber(dataSet, DICOM_TAGS.WindowCenter),
    windowWidth: getNumber(dataSet, DICOM_TAGS.WindowWidth),
    sliceLocation: getNumber(dataSet, DICOM_TAGS.SliceLocation),
    sliceThickness: getNumber(dataSet, DICOM_TAGS.SliceThickness)
  };
}

function extractInstitutionInfo(dataSet) {
  return {
    institutionName: getString(dataSet, DICOM_TAGS.InstitutionName),
    referringPhysician: formatPatientName(getString(dataSet, DICOM_TAGS.ReferringPhysicianName))
  };
}

function getString(dataSet, tag) {
  try {
    const value = dataSet.string(tag);
    return value ? value.trim() : null;
  } catch {
   return null;
  }
}

function getNumber(dataSet, tag) {
  try {
    const value = dataSet.intString(tag);
    return value !== undefined ? value : null;
  } catch {
    try {
      const strValue = dataSet.string(tag);
      return strValue ? parseFloat(strValue) : null;
    } catch {
      return null;
    }
  }
}

function getNumberArray(dataSet, tag) {
  try {
    const value = dataSet.string(tag);
    if (!value) return null;
    return value.split('\\').map(v => parseFloat(v.trim())).filter(v => !isNaN(v));
  } catch {
    return null;
  }
} 

function parseDate(dateString) {
  if (!dateString || dateString.length < 8) return null;
  
  try {
    const year = parseInt(dateString.substring(0, 4));
    const month = parseInt(dateString.substring(4, 6)) - 1;
    const day = parseInt(dateString.substring(6, 8));
    
    const date = new Date(year, month, day);
    return isNaN(date.getTime()) ? null : date;
  } catch {
    return null;
  }
}

function formatPatientName(name) {
  if (!name) return null;
  const parts = name.split('^').map(p => p.trim()).filter(p => p);
  
  if (parts.length === 0) return null;
  if (parts.length === 1) return parts[0];
  const [lastName, firstName, middleName] = parts;
  
  if (middleName) {
    return `${firstName} ${middleName} ${lastName}`;
  }
  return `${firstName} ${lastName}`;
}

function validateDicomFile(fileBuffer) {
  try {
    if (fileBuffer.length < 132) {
      return { isValid: false, error: 'File too small to be a valid DICOM file' };
    } 
    
    const magicNumber = fileBuffer.slice(128, 132).toString('ascii');
    if (magicNumber !== 'DICM') {
      try {
        const byteArray = new Uint8Array(fileBuffer);
        dicomParser.parseDicom(byteArray);
        return { isValid: true };
      } catch {
        return { isValid: false, error: 'Not a valid DICOM file' };
      }
    }
    
    return { isValid: true };
  } catch (error) {
    return { isValid: false, error: error.message };
  }
}

function isValidDicomExtension(filename) {
  if (!filename) return false;
  const ext = filename.toLowerCase().split('.').pop();
  return ['dcm', 'dicom', 'dic'].includes(ext) || !filename.includes('.');
}

function parseMultipleDicomFiles(fileBuffers) {
  const results = fileBuffers.map(buffer => parseDicomFile(buffer));
  const validResults = results.filter(r => r.success);
   
  if (validResults.length === 0) {
    return { success: false, error: 'No valid DICOM files found' };
  }
  const seriesMap = new Map();
  
  validResults.forEach(result => {
   const { series, image } = result.metadata;
    const seriesUID = series.seriesInstanceUID;
    
    if (!seriesMap.has(seriesUID)) {
      seriesMap.set(seriesUID, {
        ...series,
        images: []
      });
    }
    
   seriesMap.get(seriesUID).images.push(image);
  });
  const firstResult = validResults[0];
  
  return {
    success: true,
    study: {
      ...firstResult.metadata.study,
      patient: firstResult.metadata.patient,
      institution: firstResult.metadata.institution,
      modality: firstResult.metadata.series.modality,
      bodyPartExamined: firstResult.metadata.series.bodyPartExamined,
      series: Array.from(seriesMap.values()),
     totalImages: validResults.length,
     totalSeries: seriesMap.size
    },
   invalidFiles: results.filter(r => !r.success).length
  };
}

module.exports = {
  parseDicomFile,
  parseMultipleDicomFiles,
  validateDicomFile,
  isValidDicomExtension,
  extractMetadata,
  parseDate,
  formatPatientName,
  convertDicomToImage,
  DICOM_TAGS,
  VALID_MODALITIES
};

const WINDOW_PRESETS = {
  lung: { wc: -600, ww: 1500 },
  bone: { wc: 400, ww: 1800 },
  brain: { wc: 40, ww: 80 },
  soft: { wc: 50, ww: 350 },
  abdomen: { wc: 60, ww: 400 }
};

function convertDicomToImage(fileBuffer, options = {}) {
  const {
    invert = false,
    windowCenter: overrideWC,
    windowWidth: overrideWW,
    preset
  } = options;
  if (!createCanvas) {
   return { success: false, error: 'Canvas not available' };
  }
  
  try {
    const byteArray = new Uint8Array(fileBuffer);
    const dataSet = dicomParser.parseDicom(byteArray);
    
    const rows = dataSet.uint16(DICOM_TAGS.Rows);
    const columns = dataSet.uint16(DICOM_TAGS.Columns);
    
    if (!rows || !columns) {
      return { success: false, error: 'Missing image dimensions' };
    }
    
    const bitsAllocated = dataSet.uint16(DICOM_TAGS.BitsAllocated) || 16;
   const pixelRepresentation = dataSet.uint16('x00280103') || 0;
    const photometricInterpretation = dataSet.string('x00280004') || 'MONOCHROME2';
    const numberTag = (tag, fallback) => {
      const raw = dataSet.string(tag)?.split('\\')[0]?.trim();
      return raw ? Number(raw) : fallback;
    };
    const slope = numberTag('x00281053', 1);
    const intercept = numberTag('x00281052', 0);
    const stored = dataSet.uint16('x00280101') ?? bitsAllocated;
    const high = dataSet.uint16('x00280102') ?? (stored - 1);
    const little = dataSet.string('x00020010') !== '1.2.840.10008.1.2.2';
    if (!['MONOCHROME1', 'MONOCHROME2'].includes(photometricInterpretation) ||
        ![8, 16].includes(bitsAllocated) || stored < 1 || stored > bitsAllocated || high !== stored - 1 ||
        ![0, 1].includes(pixelRepresentation) || numberTag('x00280008', 1) !== 1 ||
        (dataSet.uint16('x00280002') ?? 1) !== 1 || rows * columns > 16777216 ||
        !Number.isFinite(slope) || slope === 0 || !Number.isFinite(intercept) ||
        dataSet.elements.x00283000 || dataSet.elements.x00283010 ||
        (dataSet.string('x00281056') || 'LINEAR') !== 'LINEAR') {
      return { success: false, error: 'Unsupported pixel format, transform or frame count' };
    }
    let windowCenter = numberTag(DICOM_TAGS.WindowCenter);
    let windowWidth = numberTag(DICOM_TAGS.WindowWidth);

    const pixelDataElement = dataSet.elements.x7fe00010;
    if (!pixelDataElement) {
     return { success: false, error: 'No pixel data found' };
    }
    
    if (pixelDataElement.encapsulatedPixelData) {
      return { success: false, error: 'Compressed/encapsulated DICOM transfer syntax is not supported for direct PNG rendering' };
    }
    const count = rows * columns;
    if (pixelDataElement.length < count * bitsAllocated / 8) return { success: false, error: 'Truncated pixel data' };
    const pixels = new DataView(dataSet.byteArray.buffer, dataSet.byteArray.byteOffset + pixelDataElement.dataOffset,
      pixelDataElement.length);
    const range = 2 ** stored;
    const readValue = i => {
      const raw = bitsAllocated === 8 ? pixels.getUint8(i) : pixels.getUint16(i * 2, little);
      const masked = raw & (range - 1);
      return (pixelRepresentation && masked >= range / 2 ? masked - range : masked) * slope + intercept;
    };
    const canvas = createCanvas(columns, rows);
    const ctx = canvas.getContext('2d');
    const imageData = ctx.createImageData(columns, rows);
    if (preset && WINDOW_PRESETS[String(preset).toLowerCase()]) {
      const p = WINDOW_PRESETS[String(preset).toLowerCase()];
      windowCenter = p.wc;
      windowWidth = p.ww;
    }
    const parsedWC = Number(overrideWC);
    const parsedWW = Number(overrideWW);
    if (overrideWC !== undefined && overrideWC !== null && overrideWC !== '' && Number.isFinite(parsedWC)) {
      windowCenter = parsedWC;
    }
    if (overrideWW !== undefined && overrideWW !== null && overrideWW !== '' && Number.isFinite(parsedWW) && parsedWW > 0) {
      windowWidth = parsedWW;
    }
    if (!Number.isFinite(windowCenter) || !Number.isFinite(windowWidth) || windowWidth < 1) {
      let min = Infinity;
      let max = -Infinity;
      for (let i = 0; i < count; i++) {
        const sample = readValue(i);
        min = Math.min(min, sample);
        max = Math.max(max, sample);
      }
      windowCenter = (min + max + 1) / 2;
      windowWidth = max - min + 1;
    }
    const low = windowCenter - windowWidth / 2;
    const highLimit = low + windowWidth - 1;
    for (let i = 0; i < count; i++) {
      const sample = readValue(i);
      let value = sample <= low ? 0 : sample > highLimit ? 255 :
        Math.round(255 * (sample - low) / (windowWidth - 1));
      if (photometricInterpretation === 'MONOCHROME1') { 
        value = 255 - value;
      }
      if (invert) {
        value = 255 - value;
      }
      
      const idx = i * 4; 
      imageData.data[idx] = value;
      imageData.data[idx + 1] = value;
      imageData.data[idx + 2] = value;
      imageData.data[idx + 3] = 255;
    }
    
    ctx.putImageData(imageData, 0, 0);
    
    return {
      success: true,
      imageBuffer: canvas.toBuffer('image/png'),
      width: columns,
      height: rows,
      windowCenter,
      windowWidth
    };
  } catch (error) {
    console.error('DICOM to image conversion error:', error.message);
    return { success: false, error: error.message };
  }
}
