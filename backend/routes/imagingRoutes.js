const express = require('express');
let router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const mongoose = require('mongoose');
const ImagingReport = require('../models/ImagingReport');
const DicomStudy = require('../models/DicomStudy');
const User = require('../models/User');
const AuditLog = require('../models/AuditLog');
const { verifyToken, verifyTokenWithRole } = require('../middleware/auth');
const { convertDicomToImage, parseDicomFile } = require('../services/dicomParserService');
const uploadDir = path.join(__dirname, '../uploads/imaging');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const tempDir = path.join(uploadDir, 'temp');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }
    cb(null, tempDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, uniqueSuffix + path.extname(file.originalname).toLowerCase());
  }
});

const fileFilter = (req, file, cb)=>{
  const allowedTypes = ['.dcm', '.dicom', '.dic', '.jpg', '.jpeg', '.png'];
  const ext = path.extname(file.originalname).toLowerCase();
  if (allowedTypes.includes(ext) || !file.originalname.includes('.')) {
    cb(null, true);
  } else {
    cb(new Error('Unsupported image type'));
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 100 * 1024 * 1024 } 
});
const logAudit = async (req, action, entityId, entityName, changes = {}, severity = 'low') => {
  try {
    await AuditLog.log({
      userId: req.user?.id,
      userName: req.user?.name || 'Unknown',
      userRole: req.user?.role || 'unknown',
      entityType: 'imaging', 
      entityId,
      entityName,
      action,
      changes,
      clinicId: req.user?.clinicId || req.body?.clinicId,
      ipAddress: req.ip,
      userAgent: req.get('User-Agent'),
      severity,
      description: `${action} imaging report ${entityName}`
    });
  } catch (e) {
    console.error('Audit log error:', e);
  }
};

const DICOM_EXTENSIONS = new Set(['.dcm', '.dicom', '.dic']);

const isDicomFileName = (name = '', fileType = '') => {
  const lower = String(name || '').toLowerCase().split('?')[0];
  const ext = path.extname(lower);
  if (DICOM_EXTENSIONS.has(ext)) return true;
  if (String(fileType || '').toUpperCase() === 'DICOM' && (!ext || ext === '')) return true;
  return false;
};

const buildRenderUrl = (patientSeg, fileSeg) =>
  `/api/imaging/render/${encodeURIComponent(String(patientSeg || 'temp'))}/${encodeURIComponent(String(fileSeg))}`;

const extractUploadSegments = (rawUrl = '', fallbackPatientId = '') => {
  const cleaned = String(rawUrl || '').split('?')[0];
  const uploadMatch = cleaned.match(/\/uploads\/imaging\/([^/]+)\/([^/]+)$/);
  if (uploadMatch) {
    return { patientSeg: decodeURIComponent(uploadMatch[1]), fileSeg: decodeURIComponent(uploadMatch[2]) };
  }
  const renderMatch = cleaned.match(/\/imaging\/render\/([^/]+)\/([^/]+)$/);
  if (renderMatch) {
    return { patientSeg: decodeURIComponent(renderMatch[1]), fileSeg: decodeURIComponent(renderMatch[2]) };
  }
  if (fallbackPatientId && cleaned && !cleaned.includes('/')) {
    return { patientSeg: String(fallbackPatientId), fileSeg: cleaned };
  }
  return null;
};

const normalizeImagingImage = (img, fallbackPatientId) => {
  const obj = typeof img?.toObject === 'function' ? img.toObject() : { ...(img || {}) };
  const rawUrl = obj.fileUrl || obj.imageUrl || obj.url || '';
  const segs = extractUploadSegments(rawUrl, fallbackPatientId)
    || extractUploadSegments(obj.renderUrl || '', fallbackPatientId)
    || (fallbackPatientId && obj.fileName ? { patientSeg: String(fallbackPatientId), fileSeg: obj.fileName } : null);

  if (segs?.fileSeg) {
    const renderUrl = buildRenderUrl(segs.patientSeg, segs.fileSeg);
    return {
      ...obj,
      fileUrl: rawUrl || `/uploads/imaging/${segs.patientSeg}/${segs.fileSeg}`,
      imageUrl: renderUrl,
      renderUrl,
      thumbnailUrl: renderUrl
    };
  }

  const resolvedUrl = obj.imageUrl || rawUrl || obj.thumbnailUrl || '';
  return {
    ...obj,
    fileUrl: rawUrl || resolvedUrl,
    imageUrl: resolvedUrl,
    renderUrl: obj.renderUrl || resolvedUrl,
    thumbnailUrl: obj.thumbnailUrl || resolvedUrl
  };
};

const buildPatientImagingQuery = (patientId) => {
  const strId = String(patientId || '').trim();
  const isValidObjectId = mongoose.Types.ObjectId.isValid(strId)
    && String(new mongoose.Types.ObjectId(strId)) === strId;
  if (isValidObjectId) {
    return {
      isValidObjectId: true,
      query: { $or: [{ patientId: strId }, { patientIdString: strId }] }
    };
  }
  return {
    isValidObjectId: false,
    query: { patientIdString: strId }
  };
};

const { validId, admin, canReadPatient, sameClinic, clinicScope, patientScope } = require('../middleware/clinicalAccess');
const canAccessPatientImaging = (user, id) =>
  (admin(user) || ['doctor', 'patient', 'clinic'].includes(user.role)) && canReadPatient(user, String(id || ''));
async function allowedReport(user, report) {
  if (!admin(user) && user.role !== 'patient' && report.clinicId && !sameClinic(user, String(report.clinicId))) return false;
  return canAccessPatientImaging(user, report.patientId || report.patientIdString);
}

const mapModalityToImagingType = (modality, explicitType) => {
  if (explicitType && explicitType !== 'other') return explicitType;
  const map = {
    CR: 'X-Ray',
    DX: 'X-Ray',
    CT: 'CT',
    MR: 'MRI',
    US: 'Ultrasound',
    MG: 'Mammography',
    PT: 'PET',
    XA: 'angiography',
    NM: 'other',
    OT: 'DICOM Upload'
  };
  return map[String(modality || '').toUpperCase()] || explicitType || 'DICOM Upload';
};

const clinicFilter = user => admin(user) || user.role === 'patient'
  ? {} : { clinicId: { $in: [user.clinicId, null] } };

async function scopedFile(req, res, next) {
  try {
    const { patientId, filename } = req.params;
    if (!admin(req.user) && !['doctor', 'patient', 'clinic'].includes(req.user.role)) return res.sendStatus(403);
    const { query } = buildPatientImagingQuery(patientId);
    const scope = clinicFilter(req.user);
    const [reports, studies] = await Promise.all([
      ImagingReport.find({ ...query, ...scope }).select('images.fileUrl images.imageUrl images.renderUrl').lean(),
      DicomStudy.find({ patientId, ...scope }).select('series.images.imageUrl').lean(),
    ]);
    const matches = img => {
      const parts = extractUploadSegments(img.fileUrl || img.imageUrl || img.renderUrl, patientId);
      return parts?.patientSeg === patientId && parts.fileSeg === filename;
    };
    const found = reports.some(report => report.images?.some(matches)) ||
      studies.some(study => study.series?.some(series => series.images?.some(matches)));
    if (!found) return res.sendStatus(404);
    next();
  } catch (error) { next(error); }
}

const resolveStoredImagingFile = (patientId, filename) => {
  if (!validId(String(patientId)) || !filename || /[\\/\x00-\x1f]/.test(filename) || filename.startsWith('.')) return null;
  const directory = path.join(uploadDir, String(patientId));
  const filePath = path.join(directory, filename);
  if (!fs.lstatSync(directory, { throwIfNoEntry: false })?.isDirectory() ||
      !fs.lstatSync(filePath, { throwIfNoEntry: false })?.isFile()) return null;
  return { filePath, safeFilename: filename };
};

router.get('/render/:patientId/:filename', verifyToken, patientScope, scopedFile, async (req, res) => {
  try {
    const { patientId, filename } = req.params;
    const { invert, wc, ww, preset } = req.query;
    const resolved = resolveStoredImagingFile(patientId, filename);

    if (!resolved) {
      return res.status(404).json({ success: false, message: 'File not found' });
    }

    const { filePath, safeFilename } = resolved;
    const ext = path.extname(safeFilename).toLowerCase();
    if (DICOM_EXTENSIONS.has(ext) || ext === '') {
      const fileBuffer = fs.readFileSync(filePath);
      const isInverted = invert === '1' || invert === 'true';
      const result = convertDicomToImage(fileBuffer, {
        invert: isInverted,
        windowCenter: wc,
        windowWidth: ww,
        preset
      });

      if (result.success) {
        res.set('Content-Type', 'image/png');
        res.set('X-Dicom-Width', String(result.width || ''));
        res.set('X-Dicom-Height', String(result.height || ''));
        if (result.windowCenter !== undefined) {
          res.set('X-Dicom-Window-Center', String(Math.round(result.windowCenter)));
        }
        if (result.windowWidth !== undefined) {
          res.set('X-Dicom-Window-Width', String(Math.round(result.windowWidth)));
        }
        res.set('Cache-Control', 'private, no-store');
        return res.send(result.imageBuffer);
      }
      return res.status(500).json({
        success: false,
        message: 'Failed to convert DICOM file',
        error: result.error
      });
    }
    if (!['.jpg', '.jpeg', '.png'].includes(ext)) return res.sendStatus(415);
    return res.sendFile(filePath);
  } catch (error) {
    console.log('Error rendering image:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.get('/metadata/:patientId/:filename', verifyToken, patientScope, scopedFile, async (req, res) => {
  try {
    const { patientId, filename } = req.params;
    if (!await canAccessPatientImaging(req.user, patientId)) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    const resolved = resolveStoredImagingFile(patientId, filename);
    if (!resolved) {
      return res.status(404).json({ success: false, message: 'File not found' });
    }
    const stat = fs.statSync(resolved.filePath);
    const buffer = fs.readFileSync(resolved.filePath);
    const parsed = parseDicomFile(buffer);
    if (!parsed.success) {
      return res.status(400).json({ success: false, message: parsed.error || 'Unable to parse DICOM headers' });
    }
    return res.json({
      success: true,
      fileName: resolved.safeFilename,
      fileSize: stat.size,
      metadata: parsed.metadata
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/order', verifyTokenWithRole(['admin', 'doctor', 'clinic']), async (req, res) => {
  try {
    const {
  // HACK: quick fix for production
      patientId, patientName, patientAge, patientGender,
      imagingType, bodyPart, views, clinicalHistory, indication,
      contrastUsed, contrastType, priority,
      admissionId, appointmentId, clinicId, cost
    } = req.body;

    if (!await canReadPatient(req.user, patientId) || (clinicId && !sameClinic(req.user, clinicId))) return res.sendStatus(403);
    const report = new ImagingReport({
      patientId,
      patientName,
      patientAge,
      patientGender,
      orderedBy: req.user?.id,
      orderedByName: req.user?.name,
      imagingType,
      bodyPart,
      views,
      clinicalHistory,
      indication,
      contrastUsed,
  // TODO: Optimize this loop for large datasets
  // const oldMethod = () => { return data.filter(x => x.active) }
      contrastType,
      priority: priority || 'routine',
      admissionId,
      appointmentId,
      clinicId,
      cost,
      status: 'ordered'
    });
 
    await report.save();

    await logAudit(req, 'create', report._id, `${imagingType} ${bodyPart} for ${patientName}`, {}, 'low');

    res.status(201).json({  success: true, message: 'Imaging ordered', report });
  } catch (error) {
    console.error('Error creating imaging order:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});
router.get('/clinic/:clinicId', verifyTokenWithRole(['clinic', 'admin', 'doctor']), clinicScope, async (req, res) => {
  try {
    const { clinicId } = req.params;
    const { status, imagingType, patientId, page = 1, limit = 50 } = req.query;

    const query = { clinicId };
    if (status) query.status = status;
    if (imagingType) query.imagingType = imagingType;
    if (patientId) query.patientId = patientId;

    const reports = await ImagingReport.find(query)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(parseInt(limit))
      .populate('patientId', 'name phone')
      .populate('orderedBy', 'name')
      .populate('reportedBy', 'name');

    const total = await ImagingReport.countDocuments(query);

    res.json({ 
      success: true,
      reports,
      pagination: {  page: parseInt(page), limit: parseInt(limit), total, pages: Math.ceil(total / limit) }
    });
  } catch (error) {
    console.error('Error fetching imaging reports:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});
const mapDicomStudyToReport = (study) => {
  const flatImages = (study.series || []).flatMap(sr =>
    (sr.images || []).map(img => normalizeImagingImage({
      fileName: img.sopInstanceUID || `slice_${img.instanceNumber || 1}.dcm`,
      fileUrl: img.imageUrl,
      imageUrl: img.imageUrl,
      renderUrl: img.imageUrl,
      thumbnailUrl: img.thumbnailUrl || img.imageUrl,
      fileType: 'DICOM',
      dicomId: img.sopInstanceUID,
      dicomMetadata: {
        image: {
          rows: img.rows,
          columns: img.columns,
          windowCenter: img.windowCenter,
          windowWidth: img.windowWidth,
          sliceLocation: img.sliceLocation,
          sliceThickness: img.sliceThickness
        },
        series: {
          modality: study.modality,
          bodyPartExamined: study.bodyPartExamined
        },
        institution: {
          institutionName: study.institutionName
        },
        patient: {
          patientName: study.dicomPatientName
        }
      },
      description: sr.seriesDescription || study.studyDescription || 'DICOM Image'
    }, study.patientId))
  );
  const latestReport = (study.reports || [])[study.reports.length - 1];
  return {
    _id: study._id,
    reportNumber: study.studyInstanceUID,
    patientId: study.patientId,
    patientName: study.dicomPatientName || 'Patient',
    orderedByName: study.referringPhysician || 'DICOM Study',
    imagingType: mapModalityToImagingType(study.modality),
    bodyPart: study.bodyPartExamined || 'Unknown',
    procedureDate: study.studyDate || study.createdAt,
    createdAt: study.createdAt,
    equipment: study.institutionName,
    findings: latestReport?.findings || 'Pending radiologist review',
    impression: latestReport?.impression || 'Pending radiologist review',
    recommendations: latestReport?.recommendations || '',
    reportedByName: latestReport?.reportedByName,
    status: latestReport?.status === 'final' ? 'verified' : latestReport ? 'reported' : 'pending_report',
    images: flatImages,
    isDicomStudy: true
  };
};

router.get('/patient/:patientId', verifyToken, async (req, res) => {
  try {
    const { patientId } = req.params;
    if (!await canAccessPatientImaging(req.user, patientId)) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    const { isValidObjectId, query } = buildPatientImagingQuery(patientId);
    const [rawReports, rawDicomStudies] = await Promise.all([
      ImagingReport.find({ ...query, ...clinicFilter(req.user) })
        .sort({ createdAt: -1 })
        .populate('orderedBy', 'name')
        .populate('reportedBy', 'name'),
      isValidObjectId
        ? DicomStudy.find({ patientId, ...clinicFilter(req.user) }).sort({ studyDate: -1 }).lean()
        : Promise.resolve([])
    ]);

    const normalizedReports = rawReports.map(r => {
      const obj = r.toObject();
      obj.images = (obj.images || []).map(img => normalizeImagingImage(img, obj.patientId || obj.patientIdString || patientId));
      return obj;
    });

    const knownNumbers = new Set(normalizedReports.map(r => r.reportNumber).filter(Boolean));
    const extraStudies = rawDicomStudies
      .filter(st => !knownNumbers.has(st.studyInstanceUID))
      .map(mapDicomStudyToReport);

    const reports = [...normalizedReports, ...extraStudies].sort(
      (a, b) => new Date(b.createdAt || b.procedureDate || 0) - new Date(a.createdAt || a.procedureDate || 0)
    );

    res.json({ success: true, reports });
  } catch (error) {
    console.error('Error fetching patient imaging reports:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.get('/patients/:patientId/studies', verifyToken, async (req, res) => {
  try {
    const { patientId } = req.params;
    if (!await canAccessPatientImaging(req.user, patientId)) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }

    const { isValidObjectId, query } = buildPatientImagingQuery(patientId);
    const [reports, dicomStudies] = await Promise.all([
      ImagingReport.find({ ...query, ...clinicFilter(req.user) })
        .sort({ createdAt: -1 })
        .populate('orderedBy', 'name')
        .populate('reportedBy', 'name'),
      isValidObjectId
        ? DicomStudy.find({ patientId, ...clinicFilter(req.user) }).sort({ studyDate: -1 }).lean()
        : Promise.resolve([])
    ]);

    const mappedReports = reports.map(report => {
      const normImages = (report.images || []).map(img =>
        normalizeImagingImage(img, report.patientId || report.patientIdString || patientId)
      );
      return {
        _id: report._id,
        studyId: report._id,
        studyInstanceUID: report.reportNumber || `STUDY_${report._id}`,
        studyDate: report.procedureDate || report.createdAt,
        modality: report.imagingType,
        studyDescription: `${report.imagingType} - ${report.bodyPart}`,
        bodyPartExamined: report.bodyPart,
        patientName: report.patientName,
        institutionName: report.equipment,
        orderedByName: report.orderedByName || report.orderedBy?.name,
        totalImages: normImages.length,
        totalSeries: normImages.length > 0 ? 1 : 0,
        series: normImages.length > 0 ? [{
          seriesInstanceUID: `SERIES_${report._id}`,
          seriesDescription: report.bodyPart,
          modality: report.imagingType,
          images: normImages
        }] : [],
        report: {
          findings: report.findings,
          impression: report.impression,
          recommendations: report.recommendations,
          status: report.status,
          reportedBy: report.reportedByName || report.reportedBy?.name,
          reportedAt: report.reportedAt
        }
      };
    });

    const knownUIDs = new Set(mappedReports.map(s => s.studyInstanceUID));
    const normalizedDicomStudies = dicomStudies
      .filter(st => !knownUIDs.has(st.studyInstanceUID))
      .map(st => ({
        ...st,
        studyId: st._id,
        series: (st.series || []).map(sr => ({
          ...sr,
          images: (sr.images || []).map(img => normalizeImagingImage(img, st.patientId || patientId))
        })),
        report: st.reports?.length ? st.reports[st.reports.length - 1] : null
      }));

    const studies = [...mappedReports, ...normalizedDicomStudies].sort(
      (a, b) => new Date(b.studyDate || 0) - new Date(a.studyDate || 0)
    );

    res.json({ success: true, data: studies, studies });
  } catch (error) {
    console.error('Error fetching patient imaging studies:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/reports', verifyTokenWithRole(['admin', 'doctor']), async (req, res) => {
  try {
    const { studyId, findings, impression, recommendations } = req.body;

    const report = await ImagingReport.findById(studyId);
    if (report) {
      if (!await allowedReport(req.user, report)) return res.sendStatus(403);
      if (report.isLocked || ['verified', 'delivered'].includes(report.status)) {
        return res.status(403).json({ success: false, message: 'Report is locked' });
      }
      report.findings = findings;
      report.impression = impression;
      report.recommendations = recommendations;
      report.reportedBy = req.user?.id || req.user?.userId;
      report.reportedByName = req.user?.name || report.reportedByName;
      report.reportedAt = new Date();
      report.status = 'reported';

      await report.save();
      await logAudit(req, 'update', report._id, report.reportNumber, { after: { status: 'reported' } }, 'medium');
      return res.json({ success: true, message: 'Report saved', report });
    }

    const dicomStudy = await DicomStudy.findById(studyId);
    if (!dicomStudy) {
      return res.status(404).json({ success: false, message: 'Report not found' });
    }

    if (!await allowedReport(req.user, dicomStudy)) return res.sendStatus(403);
    dicomStudy.reports.push({
      reportId: 'RPT_' + Date.now(),
      reportType: 'final',
      findings,
      impression,
      recommendations,
      reportedBy: req.user?.id || req.user?.userId,
      reportedAt: new Date(),
      status: 'final'
    });
    await dicomStudy.save();
    return res.json({ success: true, message: 'Report saved', report: dicomStudy });
  } catch (error) {
    console.error('Error saving imaging report:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});
router.post('/upload', verifyToken, upload.array('files', 500), async (req, res) => {
  try {
    const {
      patientId,
      clinicId,
      imagingType: requestedType,
      bodyPart: requestedBodyPart,
      clinicalHistory,
      indication,
      description,
      appointmentId
    } = req.body;
    const files = req.files || [];

    const authUserId = req.user?.id || req.user?.userId || req.user?._id;
    let finalPatientId = patientId;
    if (!finalPatientId || finalPatientId === 'undefined' || finalPatientId === 'null') {
      finalPatientId = authUserId ? String(authUserId) : ('temp_' + Date.now());
    }
    if (!await canAccessPatientImaging(req.user, finalPatientId) || (clinicId && !sameClinic(req.user, clinicId))) {
      await Promise.allSettled(files.map(file => fs.promises.unlink(file.path)));
      return res.sendStatus(403);
    }

    if (files.length === 0) {
      return res.status(400).json({ success: false, message: 'No files uploaded' });
    }

    const safePatientFolder = path.basename(String(finalPatientId));
    const patientDir = path.join(uploadDir, safePatientFolder);
    if (!fs.existsSync(patientDir)) {
      fs.mkdirSync(patientDir, { recursive: true });
    }

    const isValidObjectId = mongoose.Types.ObjectId.isValid(finalPatientId)
      && String(new mongoose.Types.ObjectId(finalPatientId)) === String(finalPatientId);

    let resolvedPatient = null;
    if (isValidObjectId) {
      resolvedPatient = await User.findById(finalPatientId).select('name age gender dateOfBirth').lean();
    }

    const movedFiles = [];
    let firstDicomMeta = null;

    for (const file of files) {
      const newPath = path.join(patientDir, file.filename);
      let storedFolder = safePatientFolder;

      try {
        fs.renameSync(file.path, newPath);
      } catch (moveErr) {
        try {
          fs.copyFileSync(file.path, newPath);
          fs.unlinkSync(file.path);
        } catch (copyErr) {
          throw copyErr;
        }
      }

      const finalFilePath = storedFolder === 'temp'
        ? path.join(uploadDir, 'temp', file.filename)
        : newPath;
      const fileUrl = `/uploads/imaging/${storedFolder}/${file.filename}`;
      const isDicom = isDicomFileName(file.originalname, file.mimetype) || isDicomFileName(file.originalname, 'DICOM');

      let dicomMetadata = null;
      if (isDicom && fs.existsSync(finalFilePath)) {
        try {
          const parsed = parseDicomFile(fs.readFileSync(finalFilePath));
          if (parsed.success && parsed.metadata) {
            dicomMetadata = parsed.metadata;
            if (!firstDicomMeta) firstDicomMeta = parsed.metadata;
          }
        } catch (parseErr) {
          console.warn('DICOM header parse skipped for', file.originalname, parseErr.message);
        }
      }

      const renderUrl = buildRenderUrl(storedFolder, file.filename);
      movedFiles.push({
        fileName: file.originalname,
        fileUrl,
        imageUrl: renderUrl,
        renderUrl,
        thumbnailUrl: renderUrl,
        fileType: isDicom ? 'DICOM' : (path.extname(file.originalname).replace('.', '').toUpperCase() || 'IMAGE'),
        fileSize: file.size,
        dicomId: dicomMetadata?.image?.sopInstanceUID || undefined,
        dicomMetadata,
        description: description || dicomMetadata?.study?.studyDescription || file.originalname
      });
    }

    const date = new Date();
    const year = date.getFullYear().toString().slice(-2);
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const random = Math.floor(Math.random() * 10000).toString().padStart(4, '0');
    const reportNumber = `DCM${year}${month}${day}${random}`;

    const detectedModality = firstDicomMeta?.series?.modality;
    const detectedBodyPart = firstDicomMeta?.series?.bodyPartExamined || firstDicomMeta?.study?.studyDescription;
    const computedAge = resolvedPatient?.age || (resolvedPatient?.dateOfBirth
      ? Math.max(0, new Date().getFullYear() - new Date(resolvedPatient.dateOfBirth).getFullYear())
      : undefined);

    const reportData = {
      reportNumber,
      patientName: resolvedPatient?.name || firstDicomMeta?.patient?.patientName || req.user?.name || 'Patient',
      patientAge: computedAge,
      patientGender: resolvedPatient?.gender || firstDicomMeta?.patient?.sex,
      orderedByName: req.user?.name || 'Patient Self Upload',
      imagingType: mapModalityToImagingType(detectedModality, requestedType),
      bodyPart: (requestedBodyPart && requestedBodyPart.trim()) || detectedBodyPart || 'Diagnostic Scan',
      clinicalHistory,
      indication,
      equipment: firstDicomMeta?.institution?.institutionName || undefined,
      findings: 'Pending radiologist review',
      impression: 'Pending radiologist review',
      status: 'pending_report',
      procedureDate: firstDicomMeta?.study?.studyDate || new Date(),
      images: movedFiles
    };

    if (isValidObjectId) {
      reportData.patientId = finalPatientId;
    } else {
      reportData.patientIdString = finalPatientId;
    }
    if (appointmentId && mongoose.Types.ObjectId.isValid(appointmentId)) {
      reportData.appointmentId = appointmentId;
    }
    if (clinicId && mongoose.Types.ObjectId.isValid(clinicId)) {
      reportData.clinicId = clinicId;
    } else if (req.user?.clinicId && mongoose.Types.ObjectId.isValid(req.user.clinicId)) {
      reportData.clinicId = req.user.clinicId;
    }
    if (authUserId && mongoose.Types.ObjectId.isValid(String(authUserId)) && req.user?.role !== 'patient') {
      reportData.orderedBy = String(authUserId);
    }

    const report = new ImagingReport(reportData);
 
    await report.save();

    await logAudit(req, 'upload', report._id, `DICOM Upload - ${files.length} files`, {}, 'medium');

    console.log('Upload successful:', { studyId: report._id, totalImages: files.length });

    res.json({  
      success: true, 
      message: 'DICOM files uploaded successfully',
      data: {
        studyId: report._id,
        totalImages: files.length,
        report
      }
    });
  } catch (error) {
    console.error('Error uploading DICOM files:', error);
    if (req.files) {
      req.files.forEach(f => {
        try { fs.unlinkSync(f.path); } catch (e) {}
      });
    }
    res.status(500).json({  success: false, message: error.message });
  }
});
router.use('/:id', verifyToken, async (req, res, next) => {
  try {
    if (!validId(req.params.id)) return res.sendStatus(404);
    const row = await ImagingReport.findById(req.params.id).select('patientId patientIdString clinicId').lean();
    if (!row) return res.sendStatus(404);
    if (!await allowedReport(req.user, row)) return res.sendStatus(403);
    if (req.method !== 'GET' && !admin(req.user) && !['doctor','clinic','receptionist'].includes(req.user.role)
        && !(req.method === 'DELETE' && req.user.role === 'patient' && !row.clinicId)) return res.sendStatus(403);
    res.set('Cache-Control', 'private, no-store');
    next();
  } catch (error) { next(error); }
});

router.get('/:id', async (req, res) => {
  try {
    const report = await ImagingReport.findById(req.params.id)
      .populate('patientId', 'name phone email age gender')
      .populate('orderedBy', 'name specialization')
      .populate('reportedBy', 'name specialization')
      .populate('verifiedBy', 'name');

    if (!report) {
      return res.status(404).json({ success: false, message: 'Report not found' });
    }

    const obj = report.toObject();
    obj.images = (obj.images || []).map(img => normalizeImagingImage(img, obj.patientId?._id || obj.patientId || obj.patientIdString));

    await logAudit(req, 'read', report._id, report.reportNumber, {}, 'low');

    res.json({ success: true, report: obj });
  } catch (error) {
    console.error('Error fetching imaging report:', error);
    res.status(500).json({  success: false, message: error.message });
  }
});
router.put('/:id/schedule', verifyTokenWithRole(['admin', 'receptionist', 'clinic']), async (req, res) => {
  try {
    const { procedureDate, procedureTime } = req.body;
    const report = await ImagingReport.findById(req.params.id); 

    if (!report) {
      return res.status(404).json({ success: false, message: 'Report not found' });
    }

    report.status = 'scheduled';
    report.procedureDate = procedureDate;
    report.procedureTime = procedureTime;

    await report.save();

    await logAudit(req, 'update', report._id, report.reportNumber, { after: {  status: 'scheduled', procedureDate } });

    res.json({  success: true, message: 'Imaging scheduled', report });
  } catch (error) {
    console.error('Error scheduling imaging:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});
router.put('/:id/complete-procedure', verifyTokenWithRole(['admin', 'clinic']), async (req, res) => {
  try {
    const { performedBy, technician, equipment } = req.body;
    const report = await ImagingReport.findById(req.params.id);

    if (!report) {
      return res.status(404).json({ success: false, message: 'Report not found' });
    }

    report.status = 'pending_report';
    report.performedBy = performedBy;
   report.technician = technician;
    report.equipment = equipment;
    if (!report.procedureDate) report.procedureDate = new Date();

    await report.save();

    await logAudit(req, 'update', report._id, report.reportNumber, {  after: {  status: 'pending_report' } });

    res.json({  success: true, message: 'Procedure completed', report });
  } catch (error) {
    console.error('Error completing procedure:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});
router.put('/:id/report', verifyTokenWithRole(['admin', 'doctor']), async (req, res) => {
  try {
    const { findings, impression, recommendations, comparisonWithPrevious } = req.body;
    const report = await ImagingReport.findById(req.params.id);
 
    if (!report) {
      return res.status(404).json({ success: false, message: 'Report not found' });
    }

    if (report.isLocked || ['verified', 'delivered'].includes(report.status)) {
      return res.status(403).json({ success: false, message: 'Report is locked' });
    }

    report.findings = findings;
    report.impression = impression;
    report.recommendations = recommendations;
    report.comparisonWithPrevious = comparisonWithPrevious;
    report.reportedBy = req.user?.id;
    report.reportedByName = req.user?.name;
    report.reportedAt = new Date();
    report.status = 'reported';

   await report.save();

   await logAudit(req, 'update', report._id, report.reportNumber, { after: {  status: 'reported' } }, 'medium');

    res.json({  success: true, message: 'Report entered', report });
  } catch (error) {
    console.error('Error entering report:', error);
    res.status(500).json({  success: false, message: error.message });
  }
});
router.post('/:id/verify', verifyTokenWithRole(['admin', 'doctor']), async (req, res) => {
  try {
    const report = await ImagingReport.findById(req.params.id);

    if (!report) {
      return res.status(404).json({  success: false, message: 'Report not found' });
    }

    report.status = 'verified';
    report.verifiedBy = req.user?.id;
    report.verifiedByName = req.user?.name;
    report.verifiedAt = new Date();

    await report.save();

    await logAudit(req, 'update', report._id, report.reportNumber, { after: {  status: 'verified' } }, 'high');

    res.json({ success: true, message: 'Report verified', report });
  } catch (error) {
   console.error('Error verifying report:', error);
    res.status(500).json({  success: false, message: error.message });
  }
});
router.post('/:id/sign', verifyTokenWithRole(['admin', 'doctor']), async (req, res) => {
  try {
    const { signatureData } = req.body;
    const report = await ImagingReport.findById(req.params.id);

    if (!report) {
      return res.status(404).json({  success: false, message: 'Report not found' });
    }

    report.digitalSignature = {
      signedBy: req.user?.id,
      signedAt: new Date(),
      signatureData: signatureData || `SIGNED_BY_${req.user?.name}_AT_${new Date().toISOString()}`
    };

    await report.save();

    await logAudit(req, 'sign', report._id, report.reportNumber, {}, 'high');

    res.json({ success: true, message: 'Report signed', report });
  } catch (error) {
    console.error('Error signing report:', error);
    res.status(500).json({  success: false, message: error.message });
  }
});
router.post('/:id/lock', verifyTokenWithRole(['admin', 'doctor']), async (req, res) => {
  try {
    const report = await ImagingReport.findById(req.params.id);

   if (!report) {
      return res.status(404).json({  success: false, message: 'Report not found' });
    }

    report.isLocked = true;
    report.lockedAt = new Date();
    report.lockedBy = req.user?.id;

    await report.save();

    await logAudit(req, 'lock', report._id, report.reportNumber, {}, 'critical');

    res.json({  success: true, message: 'Report locked', report });
  } catch (error) {
    console.error('Error locking report:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});
router.post('/:id/images', verifyToken, async (req, res) => {
  try {
    const { images } = req.body; 
    const report = await ImagingReport.findById(req.params.id);

    if (!report) {
      return res.status(404).json({ success: false, message: 'Report not found' });
    } 

    if (report.isLocked || ['verified', 'delivered'].includes(report.status)) {
      return res.status(403).json({ success: false, message: 'Report is locked' });
   }

    if (!Array.isArray(images) || images.some(img => {
      const parts = extractUploadSegments(img?.fileUrl || img?.imageUrl);
      return !parts || parts.patientSeg !== String(report.patientId || report.patientIdString);
    })) return res.sendStatus(400);
    report.images.push(...images);
    await report.save();

    await logAudit(req, 'upload', report._id, report.reportNumber, { after: {  imagesCount: images.length } });

    res.json({  success: true, message: 'Images uploaded', report });
  } catch (error) {
    console.error('Error uploading images:', error);
    res.status(500).json({  success: false, message: error.message });
  }
});

router.get('/:id/images/:imageKey', verifyToken, async (req, res) => {
  try {
    const report = await ImagingReport.findById(req.params.id).lean();
    if (!report) {
      return res.status(404).json({ success: false, message: 'Report not found' });
    }
    const targetPatientId = report.patientId || report.patientIdString || '';
    if (!await canAccessPatientImaging(req.user, targetPatientId)) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    const key = decodeURIComponent(req.params.imageKey || '');
    const img = (report.images || []).find(
      item => String(item._id) === key || item.fileName === key || item.dicomId === key
    );
    if (!img) {
      return res.status(404).json({ success: false, message: 'Image not found' });
    }
    const segs = extractUploadSegments(img.fileUrl || img.imageUrl, targetPatientId);
    const resolved = segs && segs.patientSeg === String(targetPatientId) ? resolveStoredImagingFile(segs.patientSeg, segs.fileSeg) : null;
    if (!resolved) {
      return res.status(404).json({ success: false, message: 'Stored file not found' });
    }
    if (req.query.raw === '1') {
      return res.download(resolved.filePath, img.fileName || resolved.safeFilename);
    }
    if (isDicomFileName(img.fileName || resolved.safeFilename, img.fileType)) {
      const converted = convertDicomToImage(fs.readFileSync(resolved.filePath), {
        invert: req.query.invert === '1',
        windowCenter: req.query.wc,
        windowWidth: req.query.ww,
        preset: req.query.preset
      });
      if (converted.success) {
        res.set('Content-Type', 'image/png');
        return res.send(converted.imageBuffer);
      }
      return res.status(500).json({ success: false, message: converted.error || 'Failed to render DICOM' });
    }
    return res.sendFile(resolved.filePath);
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.delete('/:id', verifyToken, async (req, res) => {
  try {
    const report = await ImagingReport.findById(req.params.id);
    if (!report) {
      return res.status(404).json({ success: false, message: 'Report not found' });
    }
    const targetPatientId = String(report.patientId || report.patientIdString || '');
    if (!await canAccessPatientImaging(req.user, targetPatientId)) {
      return res.status(403).json({ success: false, message: 'Access denied' });
    }
    if (report.isLocked || ['verified', 'delivered'].includes(report.status)) {
      return res.status(403).json({ success: false, message: 'Locked imaging reports cannot be deleted' });
    }

    for (const img of report.images || []) {
      const segs = extractUploadSegments(img.fileUrl || img.imageUrl, targetPatientId);
      const resolved = segs && segs.patientSeg === String(targetPatientId) ? resolveStoredImagingFile(segs.patientSeg, segs.fileSeg) : null;
      if (resolved?.filePath && fs.existsSync(resolved.filePath)) {
        try { fs.unlinkSync(resolved.filePath); } catch (e) {}
      }
    }

    await ImagingReport.deleteOne({ _id: report._id });
    await logAudit(req, 'delete', report._id, report.reportNumber || String(report._id), {}, 'medium');
    return res.json({ success: true, message: 'Imaging record deleted' });
  } catch (error) {
    console.error('Error deleting imaging report:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
