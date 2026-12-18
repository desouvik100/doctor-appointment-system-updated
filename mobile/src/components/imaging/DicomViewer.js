import ClinicalImage from '../../components/imaging/ClinicalImage';
import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  View,
  StyleSheet,
  Dimensions,
  TouchableOpacity,
  Text,
  ActivityIndicator,
  PanResponder,
  ScrollView,
  Alert,
} from 'react-native';
import { palette } from '../../theme/palette';
import { spacing, borderRadius } from '../../theme/typography';
import apiClient from '../../services/api/apiClient';
import {
  extractImagingSegments,
  isDicomSource,
  resolveImagingImageUrl,
} from './resolveImagingUrl';

const { width: SW, height: SH } = Dimensions.get('window');

const WINDOW_PRESETS = [
  { id: 'auto', label: 'Auto' },
  { id: 'lung', label: 'Lung' },
  { id: 'bone', label: 'Bone' },
  { id: 'brain', label: 'Brain' },
  { id: 'soft', label: 'Soft' },
  { id: 'abdomen', label: 'Abdomen' },
];

const DicomViewer = ({
  imageUrl,
  images,
  initialIndex = 0,
  metadata = {},
  onClose,
  onDelete,
  showToolbar = true,
  showMetadata = true,
}) => {
  const sliceList = useMemo(() => {
    if (Array.isArray(images) && images.length > 0) return images;
    if (imageUrl) {
      return [
        {
          fileName: metadata.fileName || 'Scan Image',
          imageUrl,
          renderUrl: imageUrl,
          dicomMetadata: metadata.dicomMetadata,
        },
      ];
    }
    return [];
  }, [images, imageUrl, metadata.fileName, metadata.dicomMetadata]);

  const [sliceIndex, setSliceIndex] = useState(
    Math.min(Math.max(0, initialIndex), Math.max(0, sliceList.length - 1))
  );
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [rotation, setRotation] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [invert, setInvert] = useState(false);
  const [preset, setPreset] = useState('auto');
  const [showPresetsBar, setShowPresetsBar] = useState(false);
  const [infoDrawerVisible, setInfoDrawerVisible] = useState(false);
  const [overlayVisible, setOverlayVisible] = useState(showMetadata);
  const [fetchedDicomMeta, setFetchedDicomMeta] = useState(null);

  const lastPan = useRef({ x: 0, y: 0 });
  const panRef = useRef({ x: 0, y: 0 });

  useEffect(() => {
    panRef.current = pan;
  }, [pan]);

  useEffect(() => {
    const safeIdx = Math.min(Math.max(0, initialIndex), Math.max(0, sliceList.length - 1));
    setSliceIndex(safeIdx);
  }, [initialIndex, sliceList.length]);

  const currentSlice = sliceList[sliceIndex] || null;
  const fallbackPatientId = metadata?.patientId || '';

  const activeImageUrl = useMemo(() => {
    if (!currentSlice) return null;
    return resolveImagingImageUrl(currentSlice, {
      fallbackPatientId,
      preset,
      invert,
    });
  }, [currentSlice, fallbackPatientId, preset, invert]);

  const isDicom = useMemo(
    () => isDicomSource(currentSlice, activeImageUrl || ''),
    [currentSlice, activeImageUrl]
  );

  const isServerRenderedDicom = Boolean(activeImageUrl && activeImageUrl.includes('/imaging/render/'));

  const isRawUnrenderedDicom = Boolean(
    activeImageUrl &&
      /\.(dcm|dicom|dic)$/i.test(activeImageUrl.split('?')[0]) &&
      !activeImageUrl.includes('/imaging/render/')
  );

  useEffect(() => {
    if (activeImageUrl) {
      setLoading(true);
      setFailed(false);
      setRetryKey((k) => k + 1);
    }
  }, [activeImageUrl]);

  useEffect(() => {
    setFetchedDicomMeta(null);
    if (!currentSlice || currentSlice.dicomMetadata || !activeImageUrl) return;
    const segs = extractImagingSegments(
      currentSlice.fileUrl || activeImageUrl,
      fallbackPatientId
    );
    if (!segs || !isDicomSource(currentSlice, activeImageUrl)) return;

    let cancelled = false;
    apiClient
      .get(`/imaging/metadata/${encodeURIComponent(segs.patientSeg)}/${encodeURIComponent(segs.fileSeg)}`)
      .then((res) => {
        if (!cancelled && res.data?.success && res.data?.metadata) {
          setFetchedDicomMeta(res.data.metadata);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentSlice, activeImageUrl, fallbackPatientId]);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 3 || Math.abs(g.dy) > 3,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 3 || Math.abs(g.dy) > 3,
      onPanResponderGrant: () => {
        lastPan.current = { ...panRef.current };
      },
      onPanResponderMove: (_, g) => {
        setPan({ x: lastPan.current.x + g.dx, y: lastPan.current.y + g.dy });
      },
    })
  ).current;

  const resetTools = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setRotation(0);
    setFlipH(false);
    setInvert(false);
    setPreset('auto');
  };

  const handleToggleInvert = () => {
    if (!isServerRenderedDicom) {
      Alert.alert(
        'DICOM Pixel Invert',
        'Pixel grayscale inversion is processed on DICOM slices rendered via the imaging server.'
      );
      return;
    }
    setInvert((v) => !v);
  };

  const handlePresetPress = (nextPreset) => {
    if (!isServerRenderedDicom) {
      Alert.alert(
        'Window / Level Presets',
        'Tissue window presets apply to uploaded DICOM slices (.dcm / .dicom).'
      );
      return;
    }
    setPreset(nextPreset);
  };

  const dicomMeta = currentSlice?.dicomMetadata || metadata?.dicomMetadata || fetchedDicomMeta || {};
  const metaRows = [
    ['Patient Name', dicomMeta?.patient?.patientName || metadata?.patientName || '—'],
    ['DICOM Patient ID', dicomMeta?.patient?.patientId || metadata?.patientId || '—'],
    ['Study / Report #', metadata?.reportNumber || '—'],
    ['Modality', dicomMeta?.series?.modality || metadata?.modality || '—'],
    ['Body Part', dicomMeta?.series?.bodyPartExamined || metadata?.bodyPart || '—'],
    [
      'Scan Date',
      dicomMeta?.study?.studyDate || metadata?.studyDate
        ? new Date(dicomMeta?.study?.studyDate || metadata?.studyDate).toLocaleDateString()
        : '—',
    ],
    [
      'Dimensions',
      dicomMeta?.image?.columns && dicomMeta?.image?.rows
        ? `${dicomMeta.image.columns} × ${dicomMeta.image.rows} px`
        : '—',
    ],
    [
      'Window (C / W)',
      dicomMeta?.image?.windowCenter != null && dicomMeta?.image?.windowWidth != null
        ? `${dicomMeta.image.windowCenter} / ${dicomMeta.image.windowWidth}`
        : `Preset: ${preset.toUpperCase()}`,
    ],
    ['Institution', dicomMeta?.institution?.institutionName || metadata?.institutionName || '—'],
    ['File Name', currentSlice?.fileName || metadata?.fileName || '—'],
  ];

  const canDisplay = Boolean(activeImageUrl) && !isRawUnrenderedDicom;

  return (
    <View style={s.container}>
      {showToolbar && (
        <View style={s.headerBar}>
          <TouchableOpacity
            style={s.closeBtn}
            onPress={onClose}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Text style={s.closeBtnText}>{'< Back'}</Text>
          </TouchableOpacity>
          <View style={s.headerTitleWrap}>
            <Text style={s.headerTitle} numberOfLines={1}>
              {(metadata.modality || 'SCAN').toUpperCase()}
              {metadata.bodyPart ? ` • ${metadata.bodyPart}` : ''}
            </Text>
            <Text style={s.headerSub} numberOfLines={1}>
              {currentSlice?.description || currentSlice?.fileName || metadata.patientName || 'Diagnostic Image'}
            </Text>
          </View>
          <View style={s.headerActions}>
            <TouchableOpacity
              style={[s.headerPill, infoDrawerVisible && s.headerPillActive]}
              onPress={() => setInfoDrawerVisible((v) => !v)}
            >
              <Text style={s.headerPillText}>{infoDrawerVisible ? 'Hide Info' : 'DICOM Info'}</Text>
            </TouchableOpacity>
            {onDelete ? (
              <TouchableOpacity
                style={[s.headerPill, s.deletePill]}
                onPress={onDelete}
              >
                <Text style={s.headerPillText}>Delete</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      )}

      {showToolbar && (
        <View style={s.toolStrip}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.toolbarRow}>
            <TouchableOpacity style={s.toolChip} onPress={() => setZoom((z) => Math.max(z - 0.25, 0.5))}>
              <Text style={s.toolChipText}>Zoom -</Text>
            </TouchableOpacity>
            <View style={s.zoomBadge}>
              <Text style={s.zoomLabel}>{Math.round(zoom * 100)}%</Text>
            </View>
            <TouchableOpacity style={s.toolChip} onPress={() => setZoom((z) => Math.min(z + 0.25, 4))}>
              <Text style={s.toolChipText}>Zoom +</Text>
            </TouchableOpacity>

            <View style={s.divider} />

            <TouchableOpacity
              style={[s.toolChip, rotation > 0 && s.toolChipActive]}
              onPress={() => setRotation((r) => (r + 90) % 360)}
            >
              <Text style={s.toolChipText}>Rotate {rotation > 0 ? `${rotation}°` : '90°'}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[s.toolChip, flipH && s.toolChipActive]}
              onPress={() => setFlipH((f) => !f)}
            >
              <Text style={s.toolChipText}>Flip H</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[s.toolChip, invert && s.toolChipActive]}
              onPress={handleToggleInvert}
            >
              <Text style={s.toolChipText}>{invert ? 'Inverted' : 'Invert'}</Text>
            </TouchableOpacity>

            {isDicom ? (
              <TouchableOpacity
                style={[s.toolChip, (showPresetsBar || preset !== 'auto') && s.toolChipActive]}
                onPress={() => setShowPresetsBar((v) => !v)}
              >
                <Text style={s.toolChipText}>
                  W/L{preset !== 'auto' ? `: ${preset.toUpperCase()}` : ''}
                </Text>
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              style={[s.toolChip, overlayVisible && s.toolChipActive]}
              onPress={() => setOverlayVisible((v) => !v)}
            >
              <Text style={s.toolChipText}>{overlayVisible ? 'HUD On' : 'HUD Off'}</Text>
            </TouchableOpacity>

            <TouchableOpacity style={s.toolChip} onPress={resetTools}>
              <Text style={s.toolChipText}>Reset</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      )}

      {showToolbar && showPresetsBar && isDicom && (
        <View style={s.presetStrip}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.toolbarRow}>
            <Text style={s.presetPrefix}>Window:</Text>
            {WINDOW_PRESETS.map((p) => (
              <TouchableOpacity
                key={p.id}
                style={[s.presetChip, preset === p.id && s.presetChipActive]}
                onPress={() => handlePresetPress(p.id)}
              >
                <Text style={[s.presetChipText, preset === p.id && s.presetChipTextActive]}>
                  {p.label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}

      <View style={s.viewer}>
        {canDisplay ? (
          <View style={s.panArea} {...panResponder.panHandlers}>
            {!failed && (
              <ClinicalImage
                key={retryKey}
                source={{ uri: activeImageUrl }}
                style={[
                  s.image,
                  {
                    transform: [
                      { translateX: pan.x },
                      { translateY: pan.y },
                      { scaleX: flipH ? -zoom : zoom },
                      { scaleY: zoom },
                      { rotate: `${rotation}deg` },
                    ],
                    opacity: loading ? 0 : 1,
                  },
                ]}
                resizeMode="contain"
                onLoad={() => setLoading(false)}
                onError={() => {
                  setLoading(false);
                  setFailed(true);
                }}
              />
            )}

            {loading && !failed && (
              <View style={s.loadingBox}>
                <ActivityIndicator size="large" color={palette.mint} />
                <Text style={s.loadingText}>
                  {isServerRenderedDicom ? 'Rendering DICOM pixels...' : 'Loading scan image...'}
                </Text>
              </View>
            )}

            {failed && (
              <View style={s.fallback}>
                <Text style={s.fallbackIcon}>🩻</Text>
                <Text style={s.fallbackTitle}>Scan Image Failed to Render</Text>
                <Text style={s.fallbackSub}>
                  Could not load rendered image from the imaging server. Ensure the backend server is reachable or try switching presets.
                </Text>
                <TouchableOpacity
                  style={s.webBtn}
                  onPress={() => {
                    setFailed(false);
                    setLoading(true);
                    setRetryKey((k) => k + 1);
                  }}
                >
                  <Text style={s.webBtnText}>Retry Render</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        ) : (
          <View style={s.fallback}>
            <Text style={s.fallbackIcon}>🩻</Text>
            <Text style={s.fallbackTitle}>No Image Available</Text>
            <Text style={s.fallbackSub}>
              {isRawUnrenderedDicom
                ? 'This scan references a raw DICOM path without a server render route.'
                : 'No renderable image URL was provided for this record.'}
            </Text>
          </View>
        )}

        {overlayVisible && !failed && canDisplay && !loading && (
          <>
            <View style={s.metaTL} pointerEvents="none">
              {metadata.patientName ? <Text style={s.metaText}>{metadata.patientName}</Text> : null}
              {metadata.reportNumber ? <Text style={s.metaSubText}>{metadata.reportNumber}</Text> : null}
            </View>
            <View style={s.metaTR} pointerEvents="none">
              <Text style={s.metaText}>
                {(dicomMeta?.series?.modality || metadata.modality || 'DICOM').toUpperCase()}
              </Text>
              {metadata.bodyPart ? <Text style={s.metaSubText}>{metadata.bodyPart}</Text> : null}
            </View>
            <View style={s.metaBL} pointerEvents="none">
              <Text style={s.metaSubText}>
                {`W/L: ${preset.toUpperCase()} • Rot: ${rotation}°${flipH ? ' • Flip' : ''}${invert ? ' • Inv' : ''}`}
              </Text>
              {sliceList.length > 1 ? (
                <Text style={s.metaSubText}>{`Slice ${sliceIndex + 1} / ${sliceList.length}`}</Text>
              ) : null}
            </View>
            <View style={s.metaBR} pointerEvents="none">
              <Text style={s.metaText}>{`Zoom: ${Math.round(zoom * 100)}%`}</Text>
              <Text style={s.metaSubText}>Drag to pan</Text>
            </View>
          </>
        )}

        {infoDrawerVisible && (
          <View style={s.infoDrawer}>
            <View style={s.infoHeader}>
              <Text style={s.infoTitle}>DICOM Tags & Access Details</Text>
              <TouchableOpacity onPress={() => setInfoDrawerVisible(false)}>
                <Text style={s.infoClose}>Close</Text>
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: SH * 0.4 }}>
              {metaRows.map(([k, v]) => (
                <View key={k} style={s.infoRow}>
                  <Text style={s.infoKey}>{k}</Text>
                  <Text style={s.infoVal}>{String(v)}</Text>
                </View>
              ))}
              {metadata.findings ? (
                <View style={s.reportBox}>
                  <Text style={s.infoKey}>Findings</Text>
                  <Text style={s.infoVal}>{metadata.findings}</Text>
                </View>
              ) : null}
              {metadata.impression ? (
                <View style={s.reportBox}>
                  <Text style={s.infoKey}>Impression</Text>
                  <Text style={s.infoVal}>{metadata.impression}</Text>
                </View>
              ) : null}
            </ScrollView>
          </View>
        )}
      </View>

      {sliceList.length > 1 && (
        <View style={s.sliceBar}>
          <TouchableOpacity
            style={[s.sliceNavBtn, sliceIndex === 0 && s.sliceNavDisabled]}
            disabled={sliceIndex === 0}
            onPress={() => setSliceIndex((i) => Math.max(0, i - 1))}
          >
            <Text style={s.sliceNavText}>{'‹ Prev'}</Text>
          </TouchableOpacity>
          <Text style={s.sliceLabel} numberOfLines={1}>
            {`Slice ${sliceIndex + 1} of ${sliceList.length} • ${currentSlice?.fileName || 'Scan'}`}
          </Text>
          <TouchableOpacity
            style={[s.sliceNavBtn, sliceIndex >= sliceList.length - 1 && s.sliceNavDisabled]}
            disabled={sliceIndex >= sliceList.length - 1}
            onPress={() => setSliceIndex((i) => Math.min(sliceList.length - 1, i + 1))}
          >
            <Text style={s.sliceNavText}>{'Next ›'}</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
};

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#05070B' },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingTop: spacing.xl,
    paddingBottom: spacing.sm,
    backgroundColor: '#0D131D',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.1)',
    gap: 8,
  },
  closeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: borderRadius.md,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  closeBtnText: { color: '#fff', fontSize: 13, fontWeight: '600' },
  headerTitleWrap: { flex: 1 },
  headerTitle: { color: '#fff', fontSize: 14, fontWeight: '700' },
  headerSub: { color: 'rgba(255,255,255,0.68)', fontSize: 11, marginTop: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  headerPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: borderRadius.md,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  headerPillActive: { backgroundColor: palette.mint },
  deletePill: { backgroundColor: '#B91C1C' },
  headerPillText: { color: '#fff', fontSize: 11, fontWeight: '600' },
  toolStrip: {
    backgroundColor: '#111827',
    paddingVertical: 8,
    paddingHorizontal: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  presetStrip: {
    backgroundColor: '#0F172A',
    paddingVertical: 6,
    paddingHorizontal: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  toolbarRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: spacing.md },
  toolChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: borderRadius.md,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  toolChipActive: { backgroundColor: palette.mint },
  toolChipText: { color: '#fff', fontSize: 12, fontWeight: '600' },
  zoomBadge: { paddingHorizontal: 6 },
  zoomLabel: { color: '#E2E8F0', fontSize: 12, fontWeight: '700', minWidth: 42, textAlign: 'center' },
  divider: { width: 1, height: 20, backgroundColor: 'rgba(255,255,255,0.18)', marginHorizontal: 2 },
  presetPrefix: { color: 'rgba(255,255,255,0.6)', fontSize: 11, fontWeight: '600', marginRight: 4 },
  presetChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  presetChipActive: { backgroundColor: palette.mint, borderColor: palette.mint },
  presetChipText: { color: 'rgba(255,255,255,0.8)', fontSize: 11, fontWeight: '600' },
  presetChipTextActive: { color: '#fff' },
  viewer: { flex: 1, backgroundColor: '#000', position: 'relative' },
  panArea: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  image: { width: SW, height: SH - 220 },
  loadingBox: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.85)',
  },
  loadingText: { color: '#fff', marginTop: spacing.md, fontSize: 14 },
  fallback: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xxl },
  fallbackIcon: { fontSize: 32, marginBottom: spacing.md },
  fallbackTitle: { color: '#fff', fontSize: 18, fontWeight: '700', marginBottom: spacing.xs, textAlign: 'center' },
  fallbackSub: {
    color: 'rgba(255,255,255,0.68)',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: spacing.lg,
  },
  webBtn: {
    backgroundColor: palette.mint,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.lg,
  },
  webBtnText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  metaTL: { position: 'absolute', top: 12, left: spacing.md, backgroundColor: 'rgba(0,0,0,0.45)', padding: 6, borderRadius: 6 },
  metaTR: { position: 'absolute', top: 12, right: spacing.md, alignItems: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)', padding: 6, borderRadius: 6 },
  metaBL: { position: 'absolute', bottom: 12, left: spacing.md, backgroundColor: 'rgba(0,0,0,0.45)', padding: 6, borderRadius: 6 },
  metaBR: { position: 'absolute', bottom: 12, right: spacing.md, alignItems: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)', padding: 6, borderRadius: 6 },
  metaText: { color: '#F8FAFC', fontSize: 12, fontWeight: '600' },
  metaSubText: { color: 'rgba(248,250,252,0.75)', fontSize: 11, marginTop: 1 },
  infoDrawer: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    bottom: spacing.md,
    backgroundColor: 'rgba(15, 23, 42, 0.96)',
    borderRadius: borderRadius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  infoHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
    paddingBottom: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.12)',
  },
  infoTitle: { color: palette.mint, fontSize: 13, fontWeight: '700' },
  infoClose: { color: '#fff', fontSize: 12, fontWeight: '600' },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 5,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.06)',
    gap: 12,
  },
  infoKey: { color: 'rgba(255,255,255,0.6)', fontSize: 12, fontWeight: '500' },
  infoVal: { color: '#fff', fontSize: 12, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  reportBox: { paddingTop: 8, gap: 3 },
  sliceBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#0D131D',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.1)',
    gap: 8,
  },
  sliceNavBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: borderRadius.md,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  sliceNavDisabled: { opacity: 0.35 },
  sliceNavText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  sliceLabel: { color: '#E2E8F0', fontSize: 12, fontWeight: '600', flex: 1, textAlign: 'center' },
});

export default DicomViewer;
