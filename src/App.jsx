import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import TopBar from './components/TopBar';
import StepSidebar from './components/StepSidebar';
import LiveCanvas from './components/LiveCanvas';
import LayersPanel from './components/LayersPanel';
import ConfirmDialog from './components/ConfirmDialog';
import Step1Upload from './components/steps/Step1Upload';
import Step2Background from './components/steps/Step2Background';
import Step3Attire from './components/steps/Step3Attire';
import Step4Export from './components/steps/Step4Export';

const loadPrintStudio = () => import('./components/print/PrintStudio');
const PrintStudio = lazy(loadPrintStudio);
const GeminiSettingsModal = lazy(() => import('./components/GeminiSettingsModal'));
const PriceSettingsModal = lazy(() => import('./components/print/PriceSettingsModal'));
const SalesLogModal = lazy(() => import('./components/print/SalesLogModal'));
import {
  BRUSH_MODES,
  CROP_RATIOS,
  DEFAULT_ATTIRE_TRANSFORM,
  DEFAULT_PHOTO_ADJUSTMENTS,
  DEFAULT_PHOTO_TRANSFORM,
} from './constants/presets';
import {
  DEFAULT_CUSTOM_QTY,
  DEFAULT_PKG_PRICES,
  DEFAULT_PRINT_CROP,
  DEFAULT_UNIT_RATES,
} from './constants/printPresets';
let bgRemovalPromise = null;
function loadBgRemoval() {
  if (!bgRemovalPromise) {
    bgRemovalPromise = import('./utils/bgRemoval').catch((err) => {
      bgRemovalPromise = null;
      throw err;
    });
  }
  return bgRemovalPromise;
}

let aiAssistPromise = null;
function loadAiAssist() {
  if (!aiAssistPromise) {
    aiAssistPromise = import('./utils/aiAssist').catch((err) => {
      aiAssistPromise = null;
      throw err;
    });
  }
  return aiAssistPromise;
}
import {
  probeDeepVisionHardware,
  computeFlorenceRefinement,
  runFlorencePinpointOnState,
  runSmolVlmCheckOnState,
  unloadDeepVisionModels,
} from './utils/deepVisionClient';
import {
  deleteCustomAttire,
  getCustomAttires,
  saveCustomAttire,
} from './utils/attireDb';
import {
  clearGeminiConfig,
  loadGeminiConfig,
  runGeminiSmartSpotFix,
  runGeminiVisualCheck,
  saveGeminiConfig,
} from './utils/geminiClient';
import {
  DEFAULT_LAYER_ORDER,
  DEFAULT_LAYER_SETTINGS,
  applyManualMaskOverrides,
  clearHighlightCanvas,
  clearMaskCanvas,
  createEmptyMaskCanvas,
  createHighlightCanvas,
  createMaskCanvas,
  exportHighResPng,
  getHighlightBounds,
  markCanvasDirty,
  renderIdComposition,
  reprojectCanvasForCropRatio,
  reprojectTransformsForCropRatio,
  resetMaskCanvas,
  restoreLiveCanvasFromHistory,
  snapshotCanvasForHistory,
} from './utils/canvasRenderer';
import {
  buildCustomPackage,
  clearSavedPricing,
  computeFullSheetLayout,
  exportSheetPdf,
  exportSheetPng300Dpi,
  exportTodaySalesCsv,
  getPackageById,
  getTodayKey,
  loadSamplePortraitCanvas,
  loadSavedPricing,
  loadSavedSalesLog,
  makeThumbnailDataUrl,
  renderCleanSheetCanvas,
  resolvePackages,
  savePricing,
  saveSalesLog,
} from './utils/printSheetEngine';

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function useStableCallback(fn) {
  const ref = useRef(fn);
  ref.current = fn;
  return useCallback((...args) => ref.current(...args), []);
}

const MAX_UNDO_STEPS = 30;
const MAX_PRINT_UNDO_STEPS = 35;
const UNDO_COALESCE_MS = 600;
const DEFAULT_MANUAL_EDITS = {
  photoTransform: false,
  photoAdjustments: false,
  attireTransform: false,
  customerBrush: false,
  attireBrush: false,
};

function isPrintCropModified(crop) {
  if (!crop) return false;
  return (
    Math.abs((crop.zoom ?? 1) - DEFAULT_PRINT_CROP.zoom) > 0.001 ||
    Math.abs((crop.panX ?? 0) - DEFAULT_PRINT_CROP.panX) > 0.001 ||
    Math.abs((crop.panY ?? 0) - DEFAULT_PRINT_CROP.panY) > 0.001 ||
    (crop.fitMode || 'fit') !== DEFAULT_PRINT_CROP.fitMode ||
    (crop.brightness ?? 100) !== DEFAULT_PRINT_CROP.brightness ||
    (crop.contrast ?? 100) !== DEFAULT_PRINT_CROP.contrast ||
    (crop.rotate ?? 0) !== DEFAULT_PRINT_CROP.rotate ||
    Boolean(crop.flipH) !== Boolean(DEFAULT_PRINT_CROP.flipH)
  );
}

export default function App() {
  const [appMode, setAppMode] = useState('prep');
  const [activeStep, setActiveStep] = useState(1);
  const [showGuide, setShowGuide] = useState(true);
  const [cropRatioId, setCropRatioId] = useState('square');

  // Print Studio state (unified sheet items + customer grouping)
  const initialPricing = useMemo(() => loadSavedPricing(), []);
  const [activePrintStep, setActivePrintStep] = useState(1);
  const [sheetItems, setSheetItems] = useState([]);
  const [activeItemId, setActiveItemId] = useState(null);
  const [uploadTarget, setUploadTarget] = useState(null); // null | { mode: 'new_customer' } | { mode: 'same_customer', customerId, customerNum }
  const [nextCustomerNum, setNextCustomerNum] = useState(1);
  const [paperSize, setPaperSize] = useState('A4');
  const [defaultPkgId, setDefaultPkgId] = useState('pkg1');
  const [defaultCustomQty, setDefaultCustomQty] = useState(DEFAULT_CUSTOM_QTY);
  const [defaultCustomPrice, setDefaultCustomPrice] = useState(46);
  const [defaultCustomPriceManual, setDefaultCustomPriceManual] = useState(false);
  const [defaultNameTagEnabled, setDefaultNameTagEnabled] = useState(false);
  const [defaultNameTagText, setDefaultNameTagText] = useState('');
  const [pkgPrices, setPkgPrices] = useState(initialPricing.pkgPrices);
  const [customUnitRates, setCustomUnitRates] = useState(initialPricing.unitRates);
  const [pricesCustomized, setPricesCustomized] = useState(initialPricing.customized);
  const [showPreviewLabels, setShowPreviewLabels] = useState(true);
  const [autoLogSales, setAutoLogSales] = useState(true);
  const [salesLog, setSalesLog] = useState(() => loadSavedSalesLog());
  const [showPriceSettingsModal, setShowPriceSettingsModal] = useState(false);
  const [showSalesLogModal, setShowSalesLogModal] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState(null);
  const confirmActionRef = useRef(null);
  const [printSheetImgSrc, setPrintSheetImgSrc] = useState('');
  const [toastMsg, setToastMsg] = useState('');
  const [printUndoCount, setPrintUndoCount] = useState(0);
  const [printRedoCount, setPrintRedoCount] = useState(0);
  const printUndoStackRef = useRef([]);
  const printRedoStackRef = useRef([]);
  const printUndoCoalesceRef = useRef({ key: null, time: 0 });
  const toastTimerRef = useRef(null);
  const printImgRef = useRef(null);
  const pendingPrintTriggerRef = useRef(false);

  // Photo state
  const [photoFile, setPhotoFile] = useState(null);
  const [photoFileName, setPhotoFileName] = useState('');
  const [originalImg, setOriginalImg] = useState(null);
  const [cutoutImg, setCutoutImg] = useState(null);
  const [useCutout, setUseCutout] = useState(true);

  const [photoTransform, setPhotoTransform] = useState(DEFAULT_PHOTO_TRANSFORM);
  const [photoAdjustments, setPhotoAdjustments] = useState(DEFAULT_PHOTO_ADJUSTMENTS);

  // Background removal state
  const [bgRemovalStatus, setBgRemovalStatus] = useState({
    state: 'idle',
    stage: '',
    percent: 0,
    detail: '',
    error: '',
  });
  const [bgColor, setBgColor] = useState('#FFFFFF');
  const [isBgTransparent, setIsBgTransparent] = useState(false);

  // AI Assist state
  const [aiStatus, setAiStatus] = useState({
    busy: false,
    message: '',
    error: '',
  });
  const [lastFixNotes, setLastFixNotes] = useState([]);

  // Deep Vision AI (Florence-2 + SmolVLM Worker) state
  const [deepVisionStatus, setDeepVisionStatus] = useState({
    busy: false,
    message: '',
    percent: 0,
    device: null,
    runtimeBadge: null,
    modelLoaded: false,
    notice: '',
    error: '',
  });
  const [florenceBoxes, setFlorenceBoxes] = useState([]);
  const [florenceNotes, setFlorenceNotes] = useState([]);
  const [smolVlmReport, setSmolVlmReport] = useState(null);

  // Attire catalog & transform
  const [attireLibrary, setAttireLibrary] = useState([]);
  const [attireStorageMode, setAttireStorageMode] = useState('disk');
  const [selectedAttireId, setSelectedAttireId] = useState(null);
  const [attireImg, setAttireImg] = useState(null);
  const [attireTransform, setAttireTransform] = useState(DEFAULT_ATTIRE_TRANSFORM);

  // Photoshop-style Layers Panel state (order, visibility, opacity, lock, active layer)
  const [showLayersPanel, setShowLayersPanel] = useState(true);
  const [layerOrder, setLayerOrder] = useState(DEFAULT_LAYER_ORDER);
  const [layerSettings, setLayerSettings] = useState(DEFAULT_LAYER_SETTINGS);
  const [activeLayerId, setActiveLayerId] = useState('customer');

  // Smart brush & free-form AI spot highlighter state
  const [step3Tab, setStep3Tab] = useState('attire');
  const [brushMode, setBrushMode] = useState(BRUSH_MODES.NONE);
  const [brushSize, setBrushSize] = useState(44);
  const [brushHardness, setBrushHardness] = useState(50);
  const [maskVersion, setMaskVersion] = useState(0);
  const [highlightVersion, setHighlightVersion] = useState(0);
  const [hasHighlight, setHasHighlight] = useState(false);
  const [manualEdits, setManualEdits] = useState(DEFAULT_MANUAL_EDITS);
  const [geminiConfig, setGeminiConfig] = useState(() => loadGeminiConfig());
  const [showGeminiModal, setShowGeminiModal] = useState(false);
  const [spotEngine, setSpotEngine] = useState('local');
  const pendingSpotGeminiRef = useRef(false);
  const [hasGenerativePatch, setHasGenerativePatch] = useState(false);
  const [patchVersion, setPatchVersion] = useState(0);
  const [undoCount, setUndoCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);

  const customerMaskRef = useRef(null);
  const attireMaskRef = useRef(null);
  const highlightMaskRef = useRef(null);
  const generativePatchRef = useRef(null);
  const manualMasksRef = useRef({
    customerErase: null,
    customerRestore: null,
    attireErase: null,
    attireRestore: null,
  });
  const undoStackRef = useRef([]);
  const redoStackRef = useRef([]);
  const prepUndoCoalesceRef = useRef({ key: null, time: 0 });
  const objectUrlsRef = useRef([]);
  const inFlightUrlsRef = useRef(new Set());
  const urlPruneTimerRef = useRef(null);
  const printSheetBlobUrlRef = useRef('');
  const sheetExportBusyRef = useRef(false);
  const fixPassCountRef = useRef(0);

  // Live state refs so undo snapshots and async/confirm callbacks never capture stale state
  const prepStateRef = useRef(null);
  prepStateRef.current = {
    activeStep,
    cropRatioId,
    photoFile,
    photoFileName,
    originalImg,
    cutoutImg,
    useCutout,
    bgRemovalStatus,
    bgColor,
    isBgTransparent,
    selectedAttireId,
    attireImg,
    layerOrder,
    layerSettings,
    activeLayerId,
    manualEdits,
    photoTransform,
    photoAdjustments,
    attireTransform,
    lastFixNotes,
  };

  const printStateRef = useRef(null);
  printStateRef.current = {
    sheetItems,
    activeItemId,
    uploadTarget,
    nextCustomerNum,
    paperSize,
    defaultPkgId,
    defaultCustomQty,
    defaultCustomPrice,
    defaultCustomPriceManual,
    defaultNameTagEnabled,
    defaultNameTagText,
  };

  const pruneUnusedObjectUrls = useCallback(() => {
    if (objectUrlsRef.current.length === 0) return;
    const activeUrls = new Set(inFlightUrlsRef.current);
    const addImgSrc = (img) => {
      if (img && typeof img.src === 'string' && img.src.startsWith('blob:')) {
        activeUrls.add(img.src);
      }
    };

    const prep = prepStateRef.current;
    if (prep) {
      addImgSrc(prep.originalImg);
      addImgSrc(prep.cutoutImg);
      addImgSrc(prep.attireImg);
    }
    for (const snap of undoStackRef.current) {
      addImgSrc(snap?.originalImg);
      addImgSrc(snap?.cutoutImg);
      addImgSrc(snap?.attireImg);
    }
    for (const snap of redoStackRef.current) {
      addImgSrc(snap?.originalImg);
      addImgSrc(snap?.cutoutImg);
      addImgSrc(snap?.attireImg);
    }

    const pr = printStateRef.current;
    if (pr?.sheetItems) {
      for (const it of pr.sheetItems) {
        addImgSrc(it?.image);
      }
    }
    for (const snap of printUndoStackRef.current) {
      if (snap?.sheetItems) {
        for (const it of snap.sheetItems) addImgSrc(it?.image);
      }
    }
    for (const snap of printRedoStackRef.current) {
      if (snap?.sheetItems) {
        for (const it of snap.sheetItems) addImgSrc(it?.image);
      }
    }
    if (printSheetBlobUrlRef.current) {
      activeUrls.add(printSheetBlobUrlRef.current);
    }

    const retained = [];
    for (const u of objectUrlsRef.current) {
      if (activeUrls.has(u)) {
        retained.push(u);
      } else {
        URL.revokeObjectURL(u);
      }
    }
    objectUrlsRef.current = retained;
  }, []);

  const schedulePruneObjectUrls = useCallback(() => {
    if (urlPruneTimerRef.current) clearTimeout(urlPruneTimerRef.current);
    urlPruneTimerRef.current = setTimeout(() => {
      urlPruneTimerRef.current = null;
      pruneUnusedObjectUrls();
    }, 200);
  }, [pruneUnusedObjectUrls]);

  const trackManagedObjectUrl = useCallback((url) => {
    objectUrlsRef.current.push(url);
    inFlightUrlsRef.current.add(url);
  }, []);

  const releaseInFlightObjectUrl = useCallback(
    (url) => {
      setTimeout(() => {
        inFlightUrlsRef.current.delete(url);
        schedulePruneObjectUrls();
      }, 0);
    },
    [schedulePruneObjectUrls]
  );

  useEffect(() => {
    return () => {
      if (urlPruneTimerRef.current) {
        clearTimeout(urlPruneTimerRef.current);
        urlPruneTimerRef.current = null;
      }
      objectUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      objectUrlsRef.current = [];
      inFlightUrlsRef.current.clear();
      if (printSheetBlobUrlRef.current) {
        URL.revokeObjectURL(printSheetBlobUrlRef.current);
        printSheetBlobUrlRef.current = '';
      }
    };
  }, []);

  const requestConfirm = useCallback(
    ({
      title,
      message,
      confirmLabel = 'Confirm',
      cancelLabel = 'Cancel',
      tone = 'warning',
      onConfirm,
    }) => {
      confirmActionRef.current = onConfirm;
      setConfirmDialog({ title, message, confirmLabel, cancelLabel, tone });
    },
    []
  );

  const handleConfirmAccept = useCallback(() => {
    const fn = confirmActionRef.current;
    confirmActionRef.current = null;
    setConfirmDialog(null);
    if (fn) fn();
  }, []);

  const showToast = useCallback((msg) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(''), 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const handleConfirmCancel = useCallback(() => {
    confirmActionRef.current = null;
    setConfirmDialog(null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadAttireCatalog() {
      try {
        const { items, storageMode } = await getCustomAttires();
        if (!cancelled) {
          setAttireLibrary(items || []);
          setAttireStorageMode(storageMode || 'disk');
        }
      } catch (err) {
        console.error('Failed to load attire library:', err);
      }
    }
    loadAttireCatalog();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    probeDeepVisionHardware()
      .then((res) => {
        if (cancelled || !res?.profile) return;
        setDeepVisionStatus((prev) => ({
          ...prev,
          device: prev.device || res.profile.device,
          runtimeBadge: prev.runtimeBadge || res.profile.badge,
        }));
      })
      .catch(() => {
        // Ignore probe errors until user invokes Deep Vision AI
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Idle-prefetch PrintStudio after first paint so switching to Print Sheet has zero loading flash
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(() => {
        loadPrintStudio().catch(() => {});
      }, { timeout: 2000 });
      return () => window.cancelIdleCallback(id);
    }
    const timer = window.setTimeout(() => {
      loadPrintStudio().catch(() => {});
    }, 1200);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (activeStep !== 3 && brushMode !== BRUSH_MODES.NONE) {
      setBrushMode(BRUSH_MODES.NONE);
    }
  }, [activeStep, brushMode]);

  const captureHistorySnapshot = useCallback(() => {
    const s = prepStateRef.current;
    return {
      activeStep: s.activeStep,
      cropRatioId: s.cropRatioId,
      photoFile: s.photoFile,
      photoFileName: s.photoFileName,
      originalImg: s.originalImg,
      cutoutImg: s.cutoutImg,
      useCutout: s.useCutout,
      bgRemovalStatus: { ...s.bgRemovalStatus },
      bgColor: s.bgColor,
      isBgTransparent: s.isBgTransparent,
      selectedAttireId: s.selectedAttireId,
      attireImg: s.attireImg,
      layerOrder: [...s.layerOrder],
      layerSettings: {
        background: { ...s.layerSettings.background },
        customer: { ...s.layerSettings.customer },
        attire: { ...s.layerSettings.attire },
        retouch: { ...s.layerSettings.retouch },
      },
      activeLayerId: s.activeLayerId,
      customerMask: snapshotCanvasForHistory(customerMaskRef.current),
      attireMask: snapshotCanvasForHistory(attireMaskRef.current),
      highlightMask: snapshotCanvasForHistory(highlightMaskRef.current, { skipIfEmpty: true }),
      generativePatch: snapshotCanvasForHistory(generativePatchRef.current),
      manualMasks: {
        customerErase: snapshotCanvasForHistory(manualMasksRef.current.customerErase, {
          skipIfEmpty: true,
        }),
        customerRestore: snapshotCanvasForHistory(manualMasksRef.current.customerRestore, {
          skipIfEmpty: true,
        }),
        attireErase: snapshotCanvasForHistory(manualMasksRef.current.attireErase, {
          skipIfEmpty: true,
        }),
        attireRestore: snapshotCanvasForHistory(manualMasksRef.current.attireRestore, {
          skipIfEmpty: true,
        }),
      },
      manualEdits: { ...s.manualEdits },
      photoTransform: { ...s.photoTransform },
      photoAdjustments: { ...s.photoAdjustments },
      attireTransform: { ...s.attireTransform },
      lastFixNotes: [...s.lastFixNotes],
    };
  }, []);

  const applyHistorySnapshot = useCallback((snapshot) => {
    if (!snapshot) return;
    prepUndoCoalesceRef.current = { key: null, time: 0 };

    setCropRatioId(snapshot.cropRatioId || 'square');
    setPhotoFile(snapshot.photoFile ?? null);
    setPhotoFileName(snapshot.photoFileName || '');
    setOriginalImg(snapshot.originalImg ?? null);
    setCutoutImg(snapshot.cutoutImg ?? null);
    setUseCutout(snapshot.useCutout ?? true);
    if (snapshot.bgRemovalStatus) {
      setBgRemovalStatus({ ...snapshot.bgRemovalStatus });
    }
    setBgColor(snapshot.bgColor || '#FFFFFF');
    setIsBgTransparent(Boolean(snapshot.isBgTransparent));
    setSelectedAttireId(snapshot.selectedAttireId ?? null);
    setAttireImg(snapshot.attireImg ?? null);
    setLayerOrder(snapshot.layerOrder ? [...snapshot.layerOrder] : DEFAULT_LAYER_ORDER);
    setLayerSettings(
      snapshot.layerSettings
        ? {
            background: { ...DEFAULT_LAYER_SETTINGS.background, ...snapshot.layerSettings.background },
            customer: { ...DEFAULT_LAYER_SETTINGS.customer, ...snapshot.layerSettings.customer },
            attire: { ...DEFAULT_LAYER_SETTINGS.attire, ...snapshot.layerSettings.attire },
            retouch: { ...DEFAULT_LAYER_SETTINGS.retouch, ...snapshot.layerSettings.retouch },
          }
        : DEFAULT_LAYER_SETTINGS
    );
    setActiveLayerId(snapshot.activeLayerId || 'customer');
    if (!snapshot.originalImg) {
      setActiveStep(1);
      setBrushMode(BRUSH_MODES.NONE);
    }

    customerMaskRef.current = restoreLiveCanvasFromHistory(snapshot.customerMask);
    attireMaskRef.current = restoreLiveCanvasFromHistory(snapshot.attireMask);

    if (snapshot.highlightMask) {
      highlightMaskRef.current = restoreLiveCanvasFromHistory(snapshot.highlightMask);
      setHasHighlight(getHighlightBounds(highlightMaskRef.current).hasHighlight);
    } else if (snapshot.originalImg) {
      const snapCrop = CROP_RATIOS[snapshot.cropRatioId || 'square'] || CROP_RATIOS.square;
      highlightMaskRef.current = createHighlightCanvas(snapCrop.width, snapCrop.height);
      setHasHighlight(false);
    } else {
      highlightMaskRef.current = null;
      setHasHighlight(false);
    }
    setHighlightVersion((v) => v + 1);

    generativePatchRef.current = restoreLiveCanvasFromHistory(snapshot.generativePatch);
    setHasGenerativePatch(Boolean(generativePatchRef.current));
    setPatchVersion((v) => v + 1);

    manualMasksRef.current = {
      customerErase:
        restoreLiveCanvasFromHistory(snapshot.manualMasks?.customerErase) ||
        (customerMaskRef.current ? createEmptyMaskCanvas(customerMaskRef.current) : null),
      customerRestore:
        restoreLiveCanvasFromHistory(snapshot.manualMasks?.customerRestore) ||
        (customerMaskRef.current ? createEmptyMaskCanvas(customerMaskRef.current) : null),
      attireErase:
        restoreLiveCanvasFromHistory(snapshot.manualMasks?.attireErase) ||
        (attireMaskRef.current ? createEmptyMaskCanvas(attireMaskRef.current) : null),
      attireRestore:
        restoreLiveCanvasFromHistory(snapshot.manualMasks?.attireRestore) ||
        (attireMaskRef.current ? createEmptyMaskCanvas(attireMaskRef.current) : null),
    };

    setManualEdits(snapshot.manualEdits ? { ...snapshot.manualEdits } : DEFAULT_MANUAL_EDITS);
    setPhotoTransform(snapshot.photoTransform ? { ...snapshot.photoTransform } : DEFAULT_PHOTO_TRANSFORM);
    setPhotoAdjustments(
      snapshot.photoAdjustments ? { ...snapshot.photoAdjustments } : DEFAULT_PHOTO_ADJUSTMENTS
    );
    setAttireTransform(
      snapshot.attireTransform ? { ...snapshot.attireTransform } : DEFAULT_ATTIRE_TRANSFORM
    );
    setLastFixNotes(snapshot.lastFixNotes ? [...snapshot.lastFixNotes] : []);
    setFlorenceBoxes([]);
    setFlorenceNotes([]);
    setSmolVlmReport(null);
    setMaskVersion((v) => v + 1);
  }, []);

  const pushUndoSnapshot = useCallback(
    (coalesceKey = null) => {
      const now = Date.now();
      if (
        coalesceKey &&
        prepUndoCoalesceRef.current.key === coalesceKey &&
        now - prepUndoCoalesceRef.current.time < UNDO_COALESCE_MS
      ) {
        prepUndoCoalesceRef.current.time = now;
        return;
      }
      prepUndoCoalesceRef.current = { key: coalesceKey, time: now };

      undoStackRef.current.push(captureHistorySnapshot());
      if (undoStackRef.current.length > MAX_UNDO_STEPS) {
        undoStackRef.current.shift();
      }
      redoStackRef.current = [];
      setUndoCount(undoStackRef.current.length);
      setRedoCount(0);
      schedulePruneObjectUrls();
    },
    [captureHistorySnapshot, schedulePruneObjectUrls]
  );

  const handleUndo = useCallback(() => {
    const prev = undoStackRef.current.pop();
    if (!prev) return;
    redoStackRef.current.push(captureHistorySnapshot());
    if (redoStackRef.current.length > MAX_UNDO_STEPS) {
      redoStackRef.current.shift();
    }
    applyHistorySnapshot(prev);
    setUndoCount(undoStackRef.current.length);
    setRedoCount(redoStackRef.current.length);
    showToast('Undid last Photo Prep change');
  }, [captureHistorySnapshot, applyHistorySnapshot, showToast]);

  const handleRedo = useCallback(() => {
    const next = redoStackRef.current.pop();
    if (!next) return;
    undoStackRef.current.push(captureHistorySnapshot());
    if (undoStackRef.current.length > MAX_UNDO_STEPS) {
      undoStackRef.current.shift();
    }
    applyHistorySnapshot(next);
    setUndoCount(undoStackRef.current.length);
    setRedoCount(redoStackRef.current.length);
    showToast('Redid Photo Prep change');
  }, [captureHistorySnapshot, applyHistorySnapshot, showToast]);

  // --- Print Sheet Full Undo / Redo History ---

  const capturePrintSnapshot = useCallback(() => {
    const s = printStateRef.current;
    return {
      sheetItems: s.sheetItems.map((it) => ({
        ...it,
        crop: { ...it.crop },
        customQty: { ...it.customQty },
      })),
      activeItemId: s.activeItemId,
      uploadTarget: s.uploadTarget ? { ...s.uploadTarget } : null,
      nextCustomerNum: s.nextCustomerNum,
      paperSize: s.paperSize,
      defaultPkgId: s.defaultPkgId,
      defaultCustomQty: { ...s.defaultCustomQty },
      defaultCustomPrice: s.defaultCustomPrice,
      defaultCustomPriceManual: s.defaultCustomPriceManual,
      defaultNameTagEnabled: s.defaultNameTagEnabled,
      defaultNameTagText: s.defaultNameTagText,
    };
  }, []);

  const applyPrintSnapshot = useCallback((snapshot) => {
    if (!snapshot) return;
    printUndoCoalesceRef.current = { key: null, time: 0 };
    setSheetItems(
      snapshot.sheetItems.map((it) => ({
        ...it,
        crop: { ...it.crop },
        customQty: { ...it.customQty },
      }))
    );
    setActiveItemId(snapshot.activeItemId ?? null);
    setUploadTarget(snapshot.uploadTarget ? { ...snapshot.uploadTarget } : null);
    setNextCustomerNum(snapshot.nextCustomerNum || 1);
    setPaperSize(snapshot.paperSize || 'A4');
    setDefaultPkgId(snapshot.defaultPkgId || 'pkg1');
    setDefaultCustomQty(
      snapshot.defaultCustomQty ? { ...snapshot.defaultCustomQty } : DEFAULT_CUSTOM_QTY
    );
    setDefaultCustomPrice(snapshot.defaultCustomPrice ?? 46);
    setDefaultCustomPriceManual(Boolean(snapshot.defaultCustomPriceManual));
    setDefaultNameTagEnabled(Boolean(snapshot.defaultNameTagEnabled));
    setDefaultNameTagText(snapshot.defaultNameTagText || '');
  }, []);

  const pushPrintUndoSnapshot = useCallback(
    (coalesceKey = null) => {
      const now = Date.now();
      if (
        coalesceKey &&
        printUndoCoalesceRef.current.key === coalesceKey &&
        now - printUndoCoalesceRef.current.time < UNDO_COALESCE_MS
      ) {
        printUndoCoalesceRef.current.time = now;
        return;
      }
      printUndoCoalesceRef.current = { key: coalesceKey, time: now };

      printUndoStackRef.current.push(capturePrintSnapshot());
      if (printUndoStackRef.current.length > MAX_PRINT_UNDO_STEPS) {
        printUndoStackRef.current.shift();
      }
      printRedoStackRef.current = [];
      setPrintUndoCount(printUndoStackRef.current.length);
      setPrintRedoCount(0);
      schedulePruneObjectUrls();
    },
    [capturePrintSnapshot, schedulePruneObjectUrls]
  );

  const handlePrintUndo = useCallback(() => {
    const prev = printUndoStackRef.current.pop();
    if (!prev) return;
    printRedoStackRef.current.push(capturePrintSnapshot());
    if (printRedoStackRef.current.length > MAX_PRINT_UNDO_STEPS) {
      printRedoStackRef.current.shift();
    }
    applyPrintSnapshot(prev);
    setPrintUndoCount(printUndoStackRef.current.length);
    setPrintRedoCount(printRedoStackRef.current.length);
    showToast('Undid last Print Sheet change');
  }, [capturePrintSnapshot, applyPrintSnapshot, showToast]);

  const handlePrintRedo = useCallback(() => {
    const next = printRedoStackRef.current.pop();
    if (!next) return;
    printUndoStackRef.current.push(capturePrintSnapshot());
    if (printUndoStackRef.current.length > MAX_PRINT_UNDO_STEPS) {
      printUndoStackRef.current.shift();
    }
    applyPrintSnapshot(next);
    setPrintUndoCount(printUndoStackRef.current.length);
    setPrintRedoCount(printRedoStackRef.current.length);
    showToast('Redid Print Sheet change');
  }, [capturePrintSnapshot, applyPrintSnapshot, showToast]);

  const executeResetMasks = () => {
    pushUndoSnapshot();
    resetMaskCanvas(customerMaskRef.current);
    resetMaskCanvas(attireMaskRef.current);
    clearMaskCanvas(manualMasksRef.current.customerErase);
    clearMaskCanvas(manualMasksRef.current.customerRestore);
    clearMaskCanvas(manualMasksRef.current.attireErase);
    clearMaskCanvas(manualMasksRef.current.attireRestore);
    generativePatchRef.current = null;
    setHasGenerativePatch(false);
    setPatchVersion((v) => v + 1);
    setManualEdits((prev) => ({
      ...prev,
      customerBrush: false,
      attireBrush: false,
    }));
    setMaskVersion((v) => v + 1);
    setLastFixNotes([]);
    fixPassCountRef.current = 0;
  };

  const handleResetMasks = () => {
    requestConfirm({
      title: 'Reset all brush touch-ups & patches?',
      message:
        'All erased or restored shirt/suit brush strokes and Gemini generative patches will be reset. You can press Undo (Ctrl+Z) if needed.',
      confirmLabel: 'Reset Masks',
      tone: 'warning',
      onConfirm: executeResetMasks,
    });
  };

  const handleManualPhotoTransformChange = useCallback(
    (next, { skipUndo = false } = {}) => {
      if (!skipUndo) pushUndoSnapshot('prep_photo_transform');
      setPhotoTransform(next);
      setManualEdits((prev) => (prev.photoTransform ? prev : { ...prev, photoTransform: true }));
    },
    [pushUndoSnapshot]
  );

  const handleResetPhotoTransform = useCallback(() => {
    pushUndoSnapshot();
    setPhotoTransform(DEFAULT_PHOTO_TRANSFORM);
    setManualEdits((prev) => ({ ...prev, photoTransform: false }));
  }, [pushUndoSnapshot]);

  const handleManualPhotoAdjustmentsChange = useCallback(
    (next) => {
      pushUndoSnapshot('prep_photo_adj');
      setPhotoAdjustments(next);
      setManualEdits((prev) => (prev.photoAdjustments ? prev : { ...prev, photoAdjustments: true }));
    },
    [pushUndoSnapshot]
  );

  const handleResetPhotoAdjustments = useCallback(() => {
    pushUndoSnapshot();
    setPhotoAdjustments(DEFAULT_PHOTO_ADJUSTMENTS);
    setManualEdits((prev) => ({ ...prev, photoAdjustments: false }));
  }, [pushUndoSnapshot]);

  const handleManualAttireTransformChange = useCallback(
    (next, { skipUndo = false } = {}) => {
      if (!skipUndo) pushUndoSnapshot('prep_attire_transform');
      setAttireTransform(next);
      setManualEdits((prev) => (prev.attireTransform ? prev : { ...prev, attireTransform: true }));
    },
    [pushUndoSnapshot]
  );

  const handleResetAttireTransform = useCallback(() => {
    pushUndoSnapshot();
    setAttireTransform(DEFAULT_ATTIRE_TRANSFORM);
    setManualEdits((prev) => ({ ...prev, attireTransform: false }));
  }, [pushUndoSnapshot]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (confirmDialog) return;
      const target = e.target;
      const isTextInput =
        target &&
        (target.tagName === 'TEXTAREA' ||
          (target.tagName === 'INPUT' && target.type !== 'range'));
      if (isTextInput || !(e.ctrlKey || e.metaKey) || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        if (appMode === 'prep' && undoStackRef.current.length > 0) {
          e.preventDefault();
          handleUndo();
        } else if (appMode === 'print' && printUndoStackRef.current.length > 0) {
          e.preventDefault();
          handlePrintUndo();
        }
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        if (appMode === 'prep' && redoStackRef.current.length > 0) {
          e.preventDefault();
          handleRedo();
        } else if (appMode === 'print' && printRedoStackRef.current.length > 0) {
          e.preventDefault();
          handlePrintRedo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [appMode, confirmDialog, handleUndo, handleRedo, handlePrintUndo, handlePrintRedo]);

  const executeUploadFile = async (file) => {
    const url = URL.createObjectURL(file);
    trackManagedObjectUrl(url);
    try {
      const img = await loadImageElement(url);
      pushUndoSnapshot();
      setPhotoFile(file);
      setPhotoFileName(file.name);
      setOriginalImg(img);
      setCutoutImg(null);
      setUseCutout(true);
      setPhotoTransform(DEFAULT_PHOTO_TRANSFORM);
      setPhotoAdjustments(DEFAULT_PHOTO_ADJUSTMENTS);
      setBgRemovalStatus({ state: 'idle', stage: '', percent: 0, detail: '', error: '' });
      setAiStatus({ busy: false, message: '', error: '' });
      setLastFixNotes([]);
      setFlorenceBoxes([]);
      setFlorenceNotes([]);
      setSmolVlmReport(null);
      fixPassCountRef.current = 0;
      customerMaskRef.current = createMaskCanvas(img);
      manualMasksRef.current = {
        customerErase: createEmptyMaskCanvas(customerMaskRef.current),
        customerRestore: createEmptyMaskCanvas(customerMaskRef.current),
        attireErase: createEmptyMaskCanvas(attireMaskRef.current),
        attireRestore: createEmptyMaskCanvas(attireMaskRef.current),
      };
      setManualEdits(DEFAULT_MANUAL_EDITS);
      generativePatchRef.current = null;
      setHasGenerativePatch(false);
      setPatchVersion((v) => v + 1);
      const crop = CROP_RATIOS[prepStateRef.current.cropRatioId] || CROP_RATIOS.square;
      highlightMaskRef.current = createHighlightCanvas(crop.width, crop.height);
      setHasHighlight(false);
      setHighlightVersion((v) => v + 1);
      setMaskVersion((v) => v + 1);

      // Warm up MediaPipe AI Assist chunk during idle time right after photo upload
      if (typeof window !== 'undefined') {
        if (typeof window.requestIdleCallback === 'function') {
          window.requestIdleCallback(() => loadAiAssist().catch(() => {}), { timeout: 1500 });
        } else {
          window.setTimeout(() => loadAiAssist().catch(() => {}), 400);
        }
      }
    } catch (err) {
      console.error('Failed to read uploaded image:', err);
    } finally {
      releaseInFlightObjectUrl(url);
    }
  };

  const handleUploadFile = (file) => {
    if (!file) return;
    if (prepStateRef.current.originalImg) {
      const currentName = prepStateRef.current.photoFileName || 'the current customer photo';
      requestConfirm({
        title: 'Replace current customer photo?',
        message: `Loading "${file.name}" will replace "${currentName}" and reset background cutout, touch-up masks, and framing. You can press Undo (Ctrl+Z) afterwards.`,
        confirmLabel: 'Replace Photo',
        tone: 'warning',
        onConfirm: () => {
          executeUploadFile(file);
        },
      });
      return;
    }
    executeUploadFile(file);
  };

  const executeRunBgRemoval = async () => {
    const targetFile = prepStateRef.current.photoFile;
    if (!targetFile) return;
    setBgRemovalStatus({
      state: 'loading',
      stage: 'Starting local AI background remover...',
      percent: 5,
      detail: '100% in-browser — zero uploads',
      error: '',
    });

    try {
      const { removePhotoBackground } = await loadBgRemoval();
      const resultBlob = await removePhotoBackground(targetFile, (progress) => {
        setBgRemovalStatus({
          state: 'loading',
          stage: progress.stage,
          percent: progress.percent,
          detail: progress.detail,
          error: '',
        });
      });

      const cutoutUrl = URL.createObjectURL(resultBlob);
      trackManagedObjectUrl(cutoutUrl);
      let img;
      try {
        img = await loadImageElement(cutoutUrl);
      } finally {
        releaseInFlightObjectUrl(cutoutUrl);
      }

      pushUndoSnapshot();
      setCutoutImg(img);
      setUseCutout(true);
      customerMaskRef.current = createMaskCanvas(img);
      manualMasksRef.current = {
        ...manualMasksRef.current,
        customerErase: createEmptyMaskCanvas(customerMaskRef.current),
        customerRestore: createEmptyMaskCanvas(customerMaskRef.current),
      };
      setManualEdits((prev) => ({ ...prev, customerBrush: false }));
      generativePatchRef.current = null;
      setHasGenerativePatch(false);
      setPatchVersion((v) => v + 1);
      clearHighlightCanvas(highlightMaskRef.current);
      setHasHighlight(false);
      setHighlightVersion((v) => v + 1);
      setLastFixNotes([]);
      setFlorenceBoxes([]);
      setFlorenceNotes([]);
      setSmolVlmReport(null);
      fixPassCountRef.current = 0;
      setMaskVersion((v) => v + 1);

      setBgRemovalStatus({
        state: 'done',
        stage: 'Background removed!',
        percent: 100,
        detail: '',
        error: '',
      });
    } catch (err) {
      console.error('Background removal error:', err);
      setBgRemovalStatus({
        state: 'error',
        stage: '',
        percent: 0,
        detail: '',
        error: err?.message || 'Unexpected error during local AI processing.',
      });
    }
  };

  const handleRunBgRemoval = () => {
    if (!prepStateRef.current.photoFile) return;
    if (prepStateRef.current.cutoutImg) {
      requestConfirm({
        title: 'Re-run AI background removal?',
        message:
          'This will replace the existing cutout and clear customer brush touch-ups and Gemini generative patches. You can press Undo (Ctrl+Z) afterwards.',
        confirmLabel: 'Re-run Cutout',
        tone: 'warning',
        onConfirm: () => {
          executeRunBgRemoval();
        },
      });
      return;
    }
    executeRunBgRemoval();
  };

  const handleSelectAttire = async (item) => {
    if (!item) {
      if (!prepStateRef.current.selectedAttireId && !prepStateRef.current.attireImg) return;
      pushUndoSnapshot();
      setSelectedAttireId(null);
      setAttireImg(null);
      attireMaskRef.current = null;
      manualMasksRef.current = {
        ...manualMasksRef.current,
        attireErase: null,
        attireRestore: null,
      };
      setManualEdits((prev) => ({
        ...prev,
        attireTransform: false,
        attireBrush: false,
      }));
      setBrushMode(BRUSH_MODES.NONE);
      setLastFixNotes([]);
      setFlorenceBoxes([]);
      setFlorenceNotes([]);
      setSmolVlmReport(null);
      fixPassCountRef.current = 0;
      return;
    }

    try {
      const img = await loadImageElement(item.src);
      pushUndoSnapshot();
      setSelectedAttireId(item.id);
      setAttireImg(img);
      setActiveLayerId('attire');
      attireMaskRef.current = createMaskCanvas(img);
      manualMasksRef.current = {
        ...manualMasksRef.current,
        attireErase: createEmptyMaskCanvas(attireMaskRef.current),
        attireRestore: createEmptyMaskCanvas(attireMaskRef.current),
      };
      setManualEdits((prev) => ({
        ...prev,
        attireTransform: false,
        attireBrush: false,
      }));
      setLastFixNotes([]);
      setFlorenceBoxes([]);
      setFlorenceNotes([]);
      setSmolVlmReport(null);
      fixPassCountRef.current = 0;
      setMaskVersion((v) => v + 1);
    } catch (err) {
      console.error('Failed to load attire PNG:', err);
    }
  };

  const handleAddCustomAttire = async ({ name, category, file }) => {
    try {
      const saved = await saveCustomAttire({ name, category, file });
      setAttireLibrary((prev) => [saved, ...prev]);
      if (saved?.storage === 'disk') {
        setAttireStorageMode('disk');
        showToast(`Saved "${saved.name}" to project folder (public/attire/)!`);
      } else {
        showToast(`Saved "${saved.name}" to local suit library!`);
      }
      await handleSelectAttire(saved);
    } catch (err) {
      console.error('Failed to save custom attire:', err);
      showToast('Could not save custom suit PNG.');
    }
  };

  const executeDeleteCustomAttire = async (id) => {
    try {
      await deleteCustomAttire(id);
      setAttireLibrary((prev) => prev.filter((item) => item.id !== id));
      if (prepStateRef.current.selectedAttireId === id) {
        pushUndoSnapshot();
        setSelectedAttireId(null);
        setAttireImg(null);
        attireMaskRef.current = null;
        manualMasksRef.current = {
          ...manualMasksRef.current,
          attireErase: null,
          attireRestore: null,
        };
        setManualEdits((prev) => ({
          ...prev,
          attireTransform: false,
          attireBrush: false,
        }));
        setLastFixNotes([]);
        fixPassCountRef.current = 0;
      }
      showToast('Custom suit deleted.');
    } catch (err) {
      console.error('Failed to delete custom attire:', err);
    }
  };

  const handleDeleteCustomAttire = (id) => {
    const targetSuit = attireLibrary.find((item) => item.id === id);
    requestConfirm({
      title: 'Delete custom suit permanently?',
      message: `"${
        targetSuit?.name || 'This custom suit'
      }" will be permanently removed from ${
        targetSuit?.storage === 'disk' ? 'the project folder (public/attire/)' : 'your browser library'
      } and cannot be undone.`,
      confirmLabel: 'Delete Suit',
      tone: 'danger',
      onConfirm: () => {
        executeDeleteCustomAttire(id);
      },
    });
  };

  // --- Photoshop-Style Layers Panel Handlers (All Undoable) ---

  const handleToggleLayerVisible = useCallback(
    (layerId) => {
      pushUndoSnapshot();
      setLayerSettings((prev) => ({
        ...prev,
        [layerId]: {
          ...DEFAULT_LAYER_SETTINGS[layerId],
          ...prev[layerId],
          visible: !(prev[layerId]?.visible ?? true),
        },
      }));
    },
    [pushUndoSnapshot]
  );

  const handleLayerOpacityChange = useCallback(
    (layerId, opacity) => {
      pushUndoSnapshot(`prep_layer_opacity_${layerId}`);
      const clamped = Math.max(0, Math.min(100, Math.round(opacity)));
      setLayerSettings((prev) => ({
        ...prev,
        [layerId]: {
          ...DEFAULT_LAYER_SETTINGS[layerId],
          ...prev[layerId],
          opacity: clamped,
        },
      }));
    },
    [pushUndoSnapshot]
  );

  const handleToggleLayerLock = useCallback(
    (layerId) => {
      if (layerId === 'background') return;
      pushUndoSnapshot();
      setLayerSettings((prev) => ({
        ...prev,
        [layerId]: {
          ...DEFAULT_LAYER_SETTINGS[layerId],
          ...prev[layerId],
          locked: !(prev[layerId]?.locked ?? false),
        },
      }));
    },
    [pushUndoSnapshot]
  );

  const handleMoveLayer = useCallback(
    (layerId, direction) => {
      if (layerId === 'background') return;
      const curOrder = prepStateRef.current.layerOrder;
      const s = prepStateRef.current;
      const visibleMovables = curOrder.filter((id) => {
        if (id === 'customer') return Boolean(s.originalImg);
        if (id === 'attire') return Boolean(s.attireImg);
        if (id === 'retouch') return Boolean(generativePatchRef.current);
        return false;
      });
      const vIdx = visibleMovables.indexOf(layerId);
      if (vIdx < 0) return;
      const neighborVIdx = direction === 'up' ? vIdx + 1 : vIdx - 1;
      if (neighborVIdx < 0 || neighborVIdx >= visibleMovables.length) return;

      const neighborId = visibleMovables[neighborVIdx];
      const nextOrder = [...curOrder];
      const idxA = nextOrder.indexOf(layerId);
      const idxB = nextOrder.indexOf(neighborId);
      if (idxA < 0 || idxB < 0) return;

      pushUndoSnapshot();
      [nextOrder[idxA], nextOrder[idxB]] = [nextOrder[idxB], nextOrder[idxA]];
      setLayerOrder(nextOrder);
    },
    [pushUndoSnapshot]
  );

  const handleReorderLayer = useCallback(
    (dragId, targetId) => {
      if (!dragId || !targetId || dragId === targetId) return;
      if (dragId === 'background' || targetId === 'background') return;
      const curOrder = [...prepStateRef.current.layerOrder];
      const fromIdx = curOrder.indexOf(dragId);
      const toIdx = curOrder.indexOf(targetId);
      if (fromIdx < 0 || toIdx < 0) return;
      pushUndoSnapshot();
      curOrder.splice(fromIdx, 1);
      curOrder.splice(toIdx, 0, dragId);
      setLayerOrder(curOrder);
    },
    [pushUndoSnapshot]
  );

  const handleResetLayers = useCallback(() => {
    pushUndoSnapshot();
    setLayerOrder(DEFAULT_LAYER_ORDER);
    setLayerSettings(DEFAULT_LAYER_SETTINGS);
    setActiveLayerId('customer');
    showToast('Layers reset to default order & 100% opacity.');
  }, [pushUndoSnapshot, showToast]);

  const handleResetSingleLayerMask = useCallback(
    (layerId) => {
      const label = layerId === 'attire' ? 'Formal Attire' : 'Customer Photo';
      requestConfirm({
        title: `Reset ${label} layer mask?`,
        message: `All erased or restored brush strokes on ${label} will be reset. You can press Undo (Ctrl+Z) afterwards.`,
        confirmLabel: 'Reset Mask',
        tone: 'warning',
        onConfirm: () => {
          pushUndoSnapshot();
          if (layerId === 'customer') {
            resetMaskCanvas(customerMaskRef.current);
            clearMaskCanvas(manualMasksRef.current.customerErase);
            clearMaskCanvas(manualMasksRef.current.customerRestore);
            setManualEdits((prev) => ({ ...prev, customerBrush: false }));
          } else if (layerId === 'attire') {
            resetMaskCanvas(attireMaskRef.current);
            clearMaskCanvas(manualMasksRef.current.attireErase);
            clearMaskCanvas(manualMasksRef.current.attireRestore);
            setManualEdits((prev) => ({ ...prev, attireBrush: false }));
          }
          setMaskVersion((v) => v + 1);
          showToast(`${label} mask reset.`);
        },
      });
    },
    [requestConfirm, pushUndoSnapshot, showToast]
  );

  const handleLayerEdgePolishChange = useCallback(
    (layerId, field, value) => {
      if (layerId !== 'customer' && layerId !== 'attire') return;
      pushUndoSnapshot(`prep_layer_edge_${layerId}_${field}`);
      setLayerSettings((prev) => ({
        ...prev,
        [layerId]: {
          ...DEFAULT_LAYER_SETTINGS[layerId],
          ...prev[layerId],
          [field]: value,
        },
      }));
    },
    [pushUndoSnapshot]
  );

  const handleResetLayerEdgePolish = useCallback(
    (layerId) => {
      if (layerId !== 'customer' && layerId !== 'attire') return;
      pushUndoSnapshot();
      setLayerSettings((prev) => ({
        ...prev,
        [layerId]: {
          ...DEFAULT_LAYER_SETTINGS[layerId],
          ...prev[layerId],
          sharpen: 0,
          edgeSmooth: 0,
          edgeTrim: 0,
        },
      }));
      showToast(
        `Reset Edge & Sharpness for ${layerId === 'attire' ? 'Formal Attire' : 'Customer Photo'}.`
      );
    },
    [pushUndoSnapshot, showToast]
  );

  const handleBrushModeChange = useCallback((nextMode) => {
    if (nextMode === BRUSH_MODES.ERASE || nextMode === BRUSH_MODES.RESTORE) {
      const curActive = prepStateRef.current.activeLayerId;
      const hasSuit = Boolean(prepStateRef.current.attireImg);
      if (curActive !== 'customer' && !(curActive === 'attire' && hasSuit)) {
        setActiveLayerId('customer');
      }
    }
    setBrushMode(nextMode);
  }, []);

  const handleOpenManualTools = useCallback((layerId) => {
    if (layerId === 'customer' || layerId === 'attire') {
      setActiveLayerId(layerId);
    }
    setActiveStep(3);
    setStep3Tab('manual');
  }, []);

  const selectedAttireMeta = useMemo(
    () => attireLibrary.find((it) => it.id === selectedAttireId) || null,
    [attireLibrary, selectedAttireId]
  );

  const activeCrop = CROP_RATIOS[cropRatioId];
  const activeCustomerImg = cutoutImg && useCutout ? cutoutImg : originalImg;

  const renderState = useMemo(
    () => ({
      width: activeCrop.width,
      height: activeCrop.height,
      cropRatioId,
      bgColor,
      isBgTransparent,
      customerImg: activeCustomerImg,
      customerMask: customerMaskRef.current,
      photoTransform,
      photoAdjustments,
      attireImg,
      attireMask: attireMaskRef.current,
      attireTransform,
      generativePatch: generativePatchRef.current,
      layerOrder,
      layerSettings,
      maskVersion,
      patchVersion,
    }),
    [
      activeCrop.width,
      activeCrop.height,
      cropRatioId,
      bgColor,
      isBgTransparent,
      activeCustomerImg,
      photoTransform,
      photoAdjustments,
      attireImg,
      attireTransform,
      layerOrder,
      layerSettings,
      maskVersion,
      patchVersion,
    ]
  );

  const liveCanvasRenderState = useMemo(
    () => ({ ...renderState, highlightVersion }),
    [renderState, highlightVersion]
  );

  // --- Vision-Guided AI Fixer & Deep Vision AI (Florence-2 + SmolVLM) ---

  const handleAiAutoCenterFace = async () => {
    if (!activeCustomerImg) return;
    setAiStatus({ busy: true, message: 'Detecting eyes & head tilt...', error: '' });
    try {
      pushUndoSnapshot();
      const { computeAutoCenterPhoto } = await loadAiAssist();
      const { photoTransform: nextTransform } = await computeAutoCenterPhoto(
        activeCustomerImg,
        activeCrop.width,
        activeCrop.height,
        cropRatioId
      );
      setPhotoTransform(nextTransform);
      setManualEdits((prev) => ({ ...prev, photoTransform: false }));
      setLastFixNotes([]);
      setAiStatus({ busy: false, message: '', error: '' });
    } catch (err) {
      setAiStatus({ busy: false, message: '', error: err?.message || 'Could not detect face.' });
    }
  };

  const handleFlorencePinpoint = async () => {
    if (!activeCustomerImg) return;
    setDeepVisionStatus((prev) => ({
      ...prev,
      busy: true,
      message: 'Running Florence-2 Pinpoint...',
      percent: 8,
      notice: '',
      error: '',
    }));

    try {
      const flResult = await runFlorencePinpointOnState(renderState, (prog) => {
        if (prog?.type === 'fallback') {
          setDeepVisionStatus((prev) => ({
            ...prev,
            busy: true,
            device: prog.profile?.device || 'wasm',
            runtimeBadge: prog.profile?.badge || 'CPU • WASM',
            notice: prog.notice || prev.notice,
            message: 'Switching Florence-2 to CPU • WASM...',
          }));
          return;
        }
        setDeepVisionStatus((prev) => ({
          ...prev,
          busy: true,
          device: prog.profile?.device || prev.device,
          runtimeBadge: prog.badge || prog.profile?.badge || prev.runtimeBadge,
          message: prog.status || 'Running Florence-2...',
          percent: prog.percent || prev.percent,
        }));
      });

      const refined = computeFlorenceRefinement(flResult.boxes, renderState);
      setFlorenceBoxes(refined.filteredBoxes || []);
      setFlorenceNotes(
        refined.notes && refined.notes.length > 0
          ? refined.notes
          : ['Regions highlighted — click Fix Highlighted AI Issues to apply']
      );

      setDeepVisionStatus((prev) => ({
        ...prev,
        busy: false,
        message: '',
        percent: 100,
        device: flResult.device,
        runtimeBadge: flResult.badge || prev.runtimeBadge,
        modelLoaded: true,
        error: '',
      }));
    } catch (err) {
      console.error('Florence-2 Pinpoint error:', err);
      setDeepVisionStatus((prev) => ({
        ...prev,
        busy: false,
        message: '',
        error: err?.message || 'Florence-2 failed (try freeing Vision AI RAM and retrying).',
      }));
    }
  };

  const handleVisionGuidedFix = async () => {
    if (!activeCustomerImg) return;
    setAiStatus({ busy: true, message: 'Applying Vision-Guided AI fixes...', error: '' });
    try {
      pushUndoSnapshot();
      fixPassCountRef.current += 1;

      const florenceRefinement =
        florenceBoxes.length > 0 ? computeFlorenceRefinement(florenceBoxes, renderState) : null;

      const { runVisionGuidedFix } = await loadAiAssist();
      const result = await runVisionGuidedFix(
        renderState,
        {
          florenceBoxes,
          florenceRefinement,
          smolVlmReport,
          iteration: fixPassCountRef.current,
          manualEdits,
          manualMasks: manualMasksRef.current,
        },
        (msg) => {
          setAiStatus({ busy: true, message: msg, error: '' });
        }
      );

      setPhotoTransform(result.photoTransform);
      setPhotoAdjustments(result.photoAdjustments);
      setAttireTransform(result.attireTransform);
      if (result.didModifyMasks) setMaskVersion((v) => v + 1);
      setLastFixNotes(result.appliedNotes || []);
      setFlorenceBoxes([]);
      setFlorenceNotes([]);
      setSmolVlmReport(null);
      setAiStatus({ busy: false, message: '', error: '' });
    } catch (err) {
      console.error('Vision-Guided Fix error:', err);
      setAiStatus({ busy: false, message: '', error: err?.message || 'AI Fix error.' });
    }
  };

  const handleGeminiVisualCheck = async () => {
    if (!activeCustomerImg) return;
    if (!geminiConfig.apiKey) {
      setShowGeminiModal(true);
      return;
    }
    setLastFixNotes([]);
    setAiStatus({
      busy: true,
      message: 'Gemini 4 inspecting ID photo quality...',
      error: '',
    });
    try {
      const qaResult = await runGeminiVisualCheck({
        apiKey: geminiConfig.apiKey,
        renderState,
      });
      setSmolVlmReport(qaResult);
      setAiStatus({ busy: false, message: '', error: '' });
    } catch (err) {
      console.error('Gemini Visual QA error:', err);
      setAiStatus({
        busy: false,
        message: '',
        error: err?.message || 'Gemini Visual QA check failed.',
      });
    }
  };

  const handleSmolVlmVisualCheck = async () => {
    if (!activeCustomerImg) return;
    setDeepVisionStatus((prev) => ({
      ...prev,
      busy: true,
      message: 'Loading SmolVLM-256M Visual Checker...',
      percent: 10,
      notice: '',
      error: '',
    }));

    try {
      const vlmResult = await runSmolVlmCheckOnState(renderState, (prog) => {
        if (prog?.type === 'fallback') {
          setDeepVisionStatus((prev) => ({
            ...prev,
            busy: true,
            device: prog.profile?.device || 'wasm',
            runtimeBadge: prog.profile?.badge || 'CPU • WASM',
            notice: prog.notice || prev.notice,
            message: 'Switching SmolVLM-256M to CPU • WASM...',
          }));
          return;
        }
        setDeepVisionStatus((prev) => ({
          ...prev,
          busy: true,
          device: prog.profile?.device || prev.device,
          runtimeBadge: prog.badge || prog.profile?.badge || prev.runtimeBadge,
          message: prog.status || 'SmolVLM inspecting...',
          percent: prog.percent || prev.percent,
        }));
      });

      setSmolVlmReport(vlmResult);
      setDeepVisionStatus((prev) => ({
        ...prev,
        busy: false,
        message: '',
        percent: 100,
        device: vlmResult.device,
        runtimeBadge: vlmResult.badge || prev.runtimeBadge,
        modelLoaded: true,
        error: '',
      }));
    } catch (err) {
      console.error('SmolVLM Visual Check error:', err);
      setDeepVisionStatus((prev) => ({
        ...prev,
        busy: false,
        message: '',
        error: err?.message || 'SmolVLM check failed (possible low RAM).',
      }));
    }
  };

  const ensureHighlightMask = useCallback(() => {
    if (
      !highlightMaskRef.current ||
      highlightMaskRef.current.width !== activeCrop.width ||
      highlightMaskRef.current.height !== activeCrop.height
    ) {
      highlightMaskRef.current = createHighlightCanvas(activeCrop.width, activeCrop.height);
    }
    return highlightMaskRef.current;
  }, [activeCrop.width, activeCrop.height]);

  const handleHighlightMutated = useCallback(() => {
    const bounds = getHighlightBounds(highlightMaskRef.current);
    markCanvasDirty(highlightMaskRef.current, bounds.hasHighlight);
    setHasHighlight(bounds.hasHighlight);
    setHighlightVersion((v) => v + 1);
  }, []);

  const handleClearHighlight = useCallback(() => {
    clearHighlightCanvas(highlightMaskRef.current);
    setHasHighlight(false);
    setHighlightVersion((v) => v + 1);
  }, []);

  const handleUserClearHighlight = useCallback(() => {
    if (!getHighlightBounds(highlightMaskRef.current).hasHighlight) return;
    pushUndoSnapshot();
    handleClearHighlight();
  }, [pushUndoSnapshot, handleClearHighlight]);

  const handleClearGenerativePatch = () => {
    if (!generativePatchRef.current) return;
    requestConfirm({
      title: 'Clear Gemini generative patches?',
      message:
        'All generative fill patches applied to this photo will be removed. You can press Undo (Ctrl+Z) afterwards.',
      confirmLabel: 'Clear Patches',
      tone: 'warning',
      onConfirm: () => {
        if (!generativePatchRef.current) return;
        pushUndoSnapshot();
        generativePatchRef.current = null;
        setHasGenerativePatch(false);
        setPatchVersion((v) => v + 1);
        setLastFixNotes(['Cleared Gemini generative patches']);
      },
    });
  };

  const applyPatchCanvasToLayer = (patchCanvas) => {
    if (!patchCanvas) return;
    if (
      !generativePatchRef.current ||
      generativePatchRef.current.width !== activeCrop.width ||
      generativePatchRef.current.height !== activeCrop.height
    ) {
      const c = document.createElement('canvas');
      c.width = activeCrop.width;
      c.height = activeCrop.height;
      generativePatchRef.current = c;
    }
    generativePatchRef.current
      .getContext('2d')
      .drawImage(patchCanvas, 0, 0, activeCrop.width, activeCrop.height);
    markCanvasDirty(generativePatchRef.current, true);
    setHasGenerativePatch(true);
    setPatchVersion((v) => v + 1);
  };

  const applySpotFixResult = (spotRes) => {
    const didApply = Boolean(
      spotRes?.didModifyAttire || spotRes?.didModifyMasks || spotRes?.healPatchCanvas
    );
    if (!didApply) {
      setLastFixNotes([]);
      return false;
    }
    if (spotRes.didModifyAttire) {
      setAttireTransform(spotRes.attireTransform);
      setManualEdits((prev) => ({ ...prev, attireTransform: true }));
    }
    if (spotRes.didModifyMasks) {
      setMaskVersion((v) => v + 1);
      setManualEdits((prev) => ({
        ...prev,
        customerBrush: true,
        attireBrush: prev.attireBrush || Boolean(attireImg),
      }));
    }
    if (spotRes.healPatchCanvas) {
      applyPatchCanvasToLayer(spotRes.healPatchCanvas);
    }
    setLastFixNotes(spotRes.appliedNotes || []);
    setSmolVlmReport(null);
    handleClearHighlight();
    return true;
  };

  const handleCheckAndFixHighlight = async (userPrompt = '') => {
    if (!activeCustomerImg) return;
    const hlMask = highlightMaskRef.current;
    const bounds = getHighlightBounds(hlMask);
    if (!bounds.hasHighlight) return;

    const cleanPrompt = typeof userPrompt === 'string' ? userPrompt.trim() : '';

    if (spotEngine === 'gemini' && geminiConfig.apiKey) {
      setLastFixNotes([]);
      setAiStatus({
        busy: true,
        message: 'Gemini inspecting highlighted spot...',
        error: '',
        info: '',
      });
      try {
        const res = await runGeminiSmartSpotFix({
          apiKey: geminiConfig.apiKey,
          imageModel: geminiConfig.imageModel,
          renderState,
          highlightMask: hlMask,
          userPrompt: cleanPrompt,
        });
        if (res.mode === 'generative') {
          pushUndoSnapshot();
          applyPatchCanvasToLayer(res.patchCanvas);
          setLastFixNotes(['Gemini filled highlighted spot (outside pixels untouched)']);
          setSmolVlmReport(null);
          handleClearHighlight();
          setAiStatus({ busy: false, message: '', error: '', info: '' });
        } else {
          pushUndoSnapshot();
          const { inspectAndFixHighlightRegion } = await loadAiAssist();
          const spotRes = await inspectAndFixHighlightRegion(renderState, hlMask, {
            userPrompt: cleanPrompt,
            geminiPlan: res.plan,
            manualMasks: manualMasksRef.current,
          });
          const applied = applySpotFixResult(spotRes);
          setAiStatus({
            busy: false,
            message: '',
            error: '',
            info: applied
              ? ''
              : spotRes.noOpMessage || 'No changes needed for that highlight.',
          });
        }
      } catch (err) {
        const errMsg = err?.message || 'Gemini spot fix failed.';
        const lower = errMsg.toLowerCase();
        const isTransientCloudOutage =
          lower.includes('503') ||
          lower.includes('high demand') ||
          lower.includes('overloaded') ||
          lower.includes('unavailable') ||
          lower.includes('429') ||
          lower.includes('rate limit') ||
          lower.includes('network') ||
          lower.includes('timeout');

        if (isTransientCloudOutage) {
          console.warn('Gemini cloud busy, falling back to Local Spot Fix:', errMsg);
          try {
            pushUndoSnapshot();
            const { inspectAndFixHighlightRegion } = await loadAiAssist();
            const localRes = await inspectAndFixHighlightRegion(renderState, hlMask, {
              userPrompt: cleanPrompt,
              manualMasks: manualMasksRef.current,
            });
            const hasLocalChange = Boolean(
              localRes.didModifyAttire || localRes.didModifyMasks || localRes.healPatchCanvas
            );
            const notes = hasLocalChange
              ? [
                  ...(localRes.appliedNotes || []),
                  'Gemini cloud busy (503) — fixed locally instead',
                ]
              : [];
            const applied = applySpotFixResult({ ...localRes, appliedNotes: notes });
            setAiStatus({
              busy: false,
              message: '',
              error: '',
              info: applied
                ? ''
                : 'Gemini cloud busy (503) and local check found no mask defect — try typing "remove excess skin", "blend shadow", or "lower suit".',
            });
            return;
          } catch (localErr) {
            console.error('Local fallback after Gemini outage failed:', localErr);
          }
        }

        console.error('Gemini Spot Fix error:', err);
        setLastFixNotes([]);
        setAiStatus({
          busy: false,
          message: '',
          error: errMsg,
          info: '',
        });
      }
      return;
    }

    setLastFixNotes([]);
    setAiStatus({
      busy: true,
      message: cleanPrompt ? `Applying Spot Fix (${cleanPrompt})...` : 'Inspecting & fixing highlighted spot...',
      error: '',
      info: '',
    });
    try {
      pushUndoSnapshot();
      const { inspectAndFixHighlightRegion } = await loadAiAssist();
      const spotRes = await inspectAndFixHighlightRegion(renderState, hlMask, {
        userPrompt: cleanPrompt,
        manualMasks: manualMasksRef.current,
      });
      const applied = applySpotFixResult(spotRes);
      setAiStatus({
        busy: false,
        message: '',
        error: '',
        info: applied
          ? ''
          : spotRes.noOpMessage || 'No changes needed for that highlight.',
      });
    } catch (err) {
      console.error('Spot Highlight Fix error:', err);
      setAiStatus({
        busy: false,
        message: '',
        error: err?.message || 'Could not inspect highlighted area.',
        info: '',
      });
    }
  };

  const handleSmolVlmApplyFixAndRecheck = async () => {
    if (!activeCustomerImg) return;
    setDeepVisionStatus((prev) => ({
      ...prev,
      busy: true,
      message: 'Applying suggested fixes...',
      percent: 15,
      error: '',
    }));

    try {
      pushUndoSnapshot();
      fixPassCountRef.current += 1;

      const florenceRefinement =
        florenceBoxes.length > 0 ? computeFlorenceRefinement(florenceBoxes, renderState) : null;

      const { runVisionGuidedFix } = await loadAiAssist();
      const result = await runVisionGuidedFix(
        renderState,
        {
          florenceBoxes,
          florenceRefinement,
          smolVlmReport,
          iteration: fixPassCountRef.current,
          manualEdits,
          manualMasks: manualMasksRef.current,
        },
        (msg) => {
          setDeepVisionStatus((prev) => ({ ...prev, message: msg, percent: 40 }));
        }
      );

      setPhotoTransform(result.photoTransform);
      setPhotoAdjustments(result.photoAdjustments);
      setAttireTransform(result.attireTransform);
      if (result.didModifyMasks) {
        setMaskVersion((v) => v + 1);
      }
      setLastFixNotes(result.appliedNotes || []);
      setFlorenceBoxes([]);
      setFlorenceNotes([]);

      const nextState = {
        ...renderState,
        photoTransform: result.photoTransform,
        photoAdjustments: result.photoAdjustments,
        attireTransform: result.attireTransform,
        generativePatch: generativePatchRef.current,
      };

      if (smolVlmReport?.source === 'gemini' && geminiConfig.apiKey) {
        setDeepVisionStatus((prev) => ({
          ...prev,
          busy: true,
          message: 'Re-checking with Gemini 4 QA...',
          percent: 75,
        }));
        const qaResult = await runGeminiVisualCheck({
          apiKey: geminiConfig.apiKey,
          renderState: nextState,
        });
        setSmolVlmReport(qaResult);
        setDeepVisionStatus((prev) => ({
          ...prev,
          busy: false,
          message: '',
          percent: 100,
          error: '',
        }));
        return;
      }

      setDeepVisionStatus((prev) => ({
        ...prev,
        busy: true,
        message: 'Re-checking with SmolVLM-256M...',
        percent: 70,
      }));

      const vlmResult = await runSmolVlmCheckOnState(nextState, (prog) => {
        if (prog?.type === 'fallback') {
          setDeepVisionStatus((prev) => ({
            ...prev,
            busy: true,
            device: prog.profile?.device || 'wasm',
            runtimeBadge: prog.profile?.badge || 'CPU • WASM',
            notice: prog.notice || prev.notice,
            message: 'Switching SmolVLM-256M to CPU • WASM...',
          }));
          return;
        }
        setDeepVisionStatus((prev) => ({
          ...prev,
          busy: true,
          device: prog.profile?.device || prev.device,
          runtimeBadge: prog.badge || prog.profile?.badge || prev.runtimeBadge,
          message: prog.status || 'SmolVLM re-checking...',
          percent: prog.percent || prev.percent,
        }));
      });

      setSmolVlmReport(vlmResult);
      setDeepVisionStatus((prev) => ({
        ...prev,
        busy: false,
        message: '',
        percent: 100,
        device: vlmResult.device,
        runtimeBadge: vlmResult.badge || prev.runtimeBadge,
        modelLoaded: true,
        error: '',
      }));
    } catch (err) {
      console.error('SmolVLM Apply Fix & Re-Check error:', err);
      setDeepVisionStatus((prev) => ({
        ...prev,
        busy: false,
        message: '',
        error: err?.message || 'Could not apply suggested fix and re-check.',
      }));
    }
  };

  const handleUnloadDeepVision = async () => {
    await unloadDeepVisionModels();
    setDeepVisionStatus((prev) => ({
      ...prev,
      busy: false,
      message: '',
      percent: 0,
      modelLoaded: false,
      notice: '',
      error: '',
    }));
  };

  const handleDismissDeepVisionNotice = () => {
    setDeepVisionStatus((prev) => ({ ...prev, notice: '' }));
  };

  const handleAiAutoFitSuitOnly = async () => {
    if (!activeCustomerImg || !attireImg) return;
    setAiStatus({ busy: true, message: 'Detecting shoulders & collar...', error: '' });
    try {
      pushUndoSnapshot();
      const { computeAutoFitAttire } = await loadAiAssist();
      const fit = await computeAutoFitAttire(
        activeCustomerImg,
        attireImg,
        activeCrop.width,
        activeCrop.height,
        photoTransform
      );
      setAttireTransform((prev) => ({ ...prev, ...fit }));
      setManualEdits((prev) => ({ ...prev, attireTransform: false }));
      setLastFixNotes([]);
      setAiStatus({ busy: false, message: '', error: '' });
    } catch (err) {
      setAiStatus({ busy: false, message: '', error: err?.message || 'Could not auto-fit suit.' });
    }
  };

  const handleAiEraseShirtOnly = async () => {
    if (!activeCustomerImg || !customerMaskRef.current) return;
    setAiStatus({ busy: true, message: 'Detecting & erasing old shirt...', error: '' });
    try {
      pushUndoSnapshot();
      const { aiEraseOriginalShirt } = await loadAiAssist();
      await aiEraseOriginalShirt(activeCustomerImg, customerMaskRef.current, 1);
      applyManualMaskOverrides(
        customerMaskRef.current,
        manualMasksRef.current.customerErase,
        manualMasksRef.current.customerRestore
      );
      setMaskVersion((v) => v + 1);
      setLastFixNotes([]);
      setAiStatus({ busy: false, message: '', error: '' });
    } catch (err) {
      setAiStatus({ busy: false, message: '', error: err?.message || 'Could not erase shirt.' });
    }
  };

  const handleAiRevealHairOverSuit = async () => {
    if (!activeCustomerImg || !attireImg || !attireMaskRef.current) return;
    setAiStatus({ busy: true, message: 'Detecting hair over shoulders...', error: '' });
    try {
      pushUndoSnapshot();
      const { aiRevealHairOverSuit } = await loadAiAssist();
      await aiRevealHairOverSuit(
        activeCustomerImg,
        attireImg,
        attireMaskRef.current,
        activeCrop.width,
        activeCrop.height,
        photoTransform,
        attireTransform
      );
      applyManualMaskOverrides(
        attireMaskRef.current,
        manualMasksRef.current.attireErase,
        manualMasksRef.current.attireRestore
      );
      setMaskVersion((v) => v + 1);
      setLastFixNotes([]);
      setAiStatus({ busy: false, message: '', error: '' });
    } catch (err) {
      setAiStatus({ busy: false, message: '', error: err?.message || 'Could not reveal hair.' });
    }
  };

  const packages = useMemo(() => resolvePackages(pkgPrices), [pkgPrices]);

  const activeItem = useMemo(
    () => sheetItems.find((it) => it.id === activeItemId) || null,
    [sheetItems, activeItemId]
  );

  const selectedPkgId = activeItem ? activeItem.pkgId : defaultPkgId;
  const activeCustomQty = activeItem ? activeItem.customQty : defaultCustomQty;
  const activeCustomPriceRaw = activeItem ? activeItem.customPrice : defaultCustomPrice;
  const activeCustomPriceManual = activeItem
    ? activeItem.customPriceManual
    : defaultCustomPriceManual;
  const printCrop = activeItem ? activeItem.crop : DEFAULT_PRINT_CROP;
  const nameTagEnabled = activeItem ? activeItem.nameTagEnabled : defaultNameTagEnabled;
  const nameTagText = activeItem ? activeItem.nameTagText : defaultNameTagText;

  const customPkg = useMemo(
    () =>
      buildCustomPackage({
        customQty: activeCustomQty,
        customUnitRates,
        customPrice: activeCustomPriceRaw,
        customPriceManual: activeCustomPriceManual,
      }),
    [activeCustomQty, customUnitRates, activeCustomPriceRaw, activeCustomPriceManual]
  );

  const selectedPkg = useMemo(
    () => getPackageById(selectedPkgId, { packages, customPkg }),
    [selectedPkgId, packages, customPkg]
  );

  const fallbackCustomPkg = useMemo(
    () =>
      buildCustomPackage({
        customQty: defaultCustomQty,
        customUnitRates,
        customPrice: defaultCustomPrice,
        customPriceManual: defaultCustomPriceManual,
      }),
    [defaultCustomQty, customUnitRates, defaultCustomPrice, defaultCustomPriceManual]
  );

  const fallbackPkg = useMemo(
    () => getPackageById(defaultPkgId, { packages, customPkg: fallbackCustomPkg }),
    [defaultPkgId, packages, fallbackCustomPkg]
  );

  useEffect(() => {
    if (!defaultCustomPriceManual) {
      setDefaultCustomPrice(fallbackCustomPkg.price);
    }
  }, [fallbackCustomPkg.price, defaultCustomPriceManual]);

  // Keep the active item's thumbnail in sync after framing/exposure changes
  useEffect(() => {
    if (!activeItem?.image) return undefined;
    const targetId = activeItem.id;
    const targetImg = activeItem.image;
    const targetCrop = activeItem.crop;
    const timer = setTimeout(() => {
      const nextThumb = makeThumbnailDataUrl(targetImg, targetCrop);
      setSheetItems((prev) =>
        prev.map((it) =>
          it.id === targetId && it.thumbUrl !== nextThumb ? { ...it, thumbUrl: nextThumb } : it
        )
      );
    }, 150);
    return () => clearTimeout(timer);
  }, [activeItem?.id, activeItem?.image, activeItem?.crop]);

  const sheetData = useMemo(
    () =>
      computeFullSheetLayout({
        paperSize,
        items: sheetItems,
        packages,
        customUnitRates,
        fallbackPkg,
        fallbackNameTagEnabled: defaultNameTagEnabled,
        fallbackNameTagText: defaultNameTagText,
      }),
    [
      paperSize,
      sheetItems,
      packages,
      customUnitRates,
      fallbackPkg,
      defaultNameTagEnabled,
      defaultNameTagText,
    ]
  );

  const todaySales = useMemo(() => {
    const today = getTodayKey();
    return salesLog.filter((s) => s.dateKey === today);
  }, [salesLog]);

  const todayRevenue = useMemo(
    () => todaySales.reduce((sum, s) => sum + (Number(s.total) || 0), 0),
    [todaySales]
  );

  const recordSaleFromSheet = useCallback((targetSheetData, copies = 1) => {
    if (!targetSheetData || targetSheetData.totalPhotos === 0 || targetSheetData.hasOverflow) {
      return;
    }
    const groups = targetSheetData.customerGroups || [];
    if (groups.length === 0) return;

    const safeCopies = Math.max(1, Math.min(20, Math.round(Number(copies) || 1)));
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const multiCust = groups.length > 1;
    const baseSummary = groups
      .map((grp) => {
        if (grp.items.length === 1) {
          const pkg = grp.items[0].pkg;
          return multiCust
            ? `C${grp.customerNum}: ${pkg.name} (₱${pkg.price})`
            : `${pkg.name} (₱${pkg.price})`;
        }
        const names = grp.items.map((it) => it.pkg.name).join(' + ');
        return `C${grp.customerNum}: ${names} (${grp.items.length} photos, ₱${grp.subtotal})`;
      })
      .join(', ');

    const newEntry = {
      id: `sale_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      dateKey: getTodayKey(),
      time: timeStr,
      paper: safeCopies > 1 ? `${targetSheetData.pm.name} ×${safeCopies}` : targetSheetData.pm.name,
      summary: safeCopies > 1 ? `${safeCopies}× [${baseSummary}]` : baseSummary,
      customers: targetSheetData.uniqueCustomerCount,
      total: targetSheetData.totalPrice * safeCopies,
    };

    setSalesLog((prev) => {
      const next = [newEntry, ...prev];
      saveSalesLog(next);
      return next;
    });
  }, []);

  const updateActiveItem = useCallback((updater) => {
    const targetId = printStateRef.current.activeItemId;
    if (!targetId) return;
    setSheetItems((prev) => prev.map((it) => (it.id === targetId ? updater(it) : it)));
  }, []);

  const addImageToSheet = useCallback(
    (image, source, { replaceActive = false, targetOverride = null } = {}) => {
      const s = printStateRef.current;
      pushPrintUndoSnapshot();

      if (replaceActive && s.activeItemId) {
        const nextThumb = makeThumbnailDataUrl(image, DEFAULT_PRINT_CROP);
        setSheetItems((prev) =>
          prev.map((it) =>
            it.id === s.activeItemId
              ? {
                  ...it,
                  image,
                  source,
                  crop: { ...DEFAULT_PRINT_CROP },
                  thumbUrl: nextThumb,
                }
              : it
          )
        );
        return { replaced: true };
      }

      const effectiveTarget = targetOverride || s.uploadTarget;
      let customerId;
      let customerNum;
      let photoIndex = 1;
      let isSameCustomer = false;

      if (effectiveTarget?.mode === 'same_customer' && effectiveTarget.customerId) {
        const existing = s.sheetItems.filter((it) => it.customerId === effectiveTarget.customerId);
        if (existing.length > 0) {
          customerId = existing[0].customerId;
          customerNum = existing[0].customerNum;
          photoIndex = Math.max(...existing.map((it) => it.photoIndex || 1)) + 1;
          isSameCustomer = true;
        }
      }

      if (!isSameCustomer) {
        customerNum = s.nextCustomerNum;
        customerId = `cust_${customerNum}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
        photoIndex = 1;
        setNextCustomerNum(customerNum + 1);
      }

      const newId = `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const thumbUrl = makeThumbnailDataUrl(image, DEFAULT_PRINT_CROP);
      const newItem = {
        id: newId,
        customerId,
        customerNum,
        photoIndex,
        image,
        source,
        thumbUrl,
        crop: { ...DEFAULT_PRINT_CROP },
        nameTagEnabled: false,
        nameTagText: '',
        pkgId: s.defaultPkgId,
        customQty: { ...s.defaultCustomQty },
        customPrice: s.defaultCustomPrice,
        customPriceManual: s.defaultCustomPriceManual,
      };

      setSheetItems((prev) => [...prev, newItem]);
      setActiveItemId(newId);
      setUploadTarget(null);
      return { replaced: false, customerNum, photoIndex, isSameCustomer };
    },
    [pushPrintUndoSnapshot]
  );

  const executePrintUploadFile = useCallback(
    (file, options = {}) => {
      const url = URL.createObjectURL(file);
      trackManagedObjectUrl(url);
      const img = new Image();
      img.onload = () => {
        try {
          const res = addImageToSheet(img, 'upload', options);
          if (res.replaced) {
            showToast('Photo replaced! Use Undo (Ctrl+Z) to revert if needed.');
          } else if (res.isSameCustomer) {
            showToast(`Added Photo ${res.photoIndex} for Customer ${res.customerNum}!`);
          } else {
            showToast(`Customer ${res.customerNum} added to sheet! Pick a package or adjust crop.`);
          }
        } finally {
          releaseInFlightObjectUrl(url);
        }
      };
      img.onerror = () => {
        showToast('Could not read that image file.');
        releaseInFlightObjectUrl(url);
      };
      img.src = url;
    },
    [addImageToSheet, showToast, trackManagedObjectUrl, releaseInFlightObjectUrl]
  );

  const handlePrintUploadFile = useCallback(
    (file, options = {}) => {
      if (!file || !file.type.startsWith('image/')) {
        showToast('Please select a valid image file (JPG, PNG, WEBP).');
        return;
      }
      const s = printStateRef.current;
      const active = options.replaceActive
        ? s.sheetItems.find((it) => it.id === s.activeItemId)
        : null;
      if (active) {
        const custItems = s.sheetItems.filter((it) => it.customerId === active.customerId);
        const label = `Customer ${active.customerNum}${
          custItems.length > 1 ? ` — Photo ${active.photoIndex}` : ''
        }`;
        requestConfirm({
          title: `Replace ${label}'s photo?`,
          message: `This will replace the current ID photo with "${file.name}" and reset its crop/framing. You can press Undo (Ctrl+Z) afterwards.`,
          confirmLabel: 'Replace Photo',
          tone: 'warning',
          onConfirm: () => executePrintUploadFile(file, options),
        });
        return;
      }
      executePrintUploadFile(file, options);
    },
    [executePrintUploadFile, requestConfirm, showToast]
  );

  const executeLoadSamplePrintPhoto = useCallback(
    (options = {}) => {
      const sampleCanvas = loadSamplePortraitCanvas();
      const res = addImageToSheet(sampleCanvas, 'sample', options);
      if (res.replaced) {
        showToast('Replaced with sample portrait. Press Ctrl+Z to undo.');
      } else if (res.isSameCustomer) {
        showToast(`Sample Photo ${res.photoIndex} added for Customer ${res.customerNum}!`);
      } else {
        showToast(`Sample ID photo added as Customer ${res.customerNum}!`);
      }
    },
    [addImageToSheet, showToast]
  );

  const handleLoadSamplePrintPhoto = useCallback(
    (options = {}) => {
      const s = printStateRef.current;
      const active = options.replaceActive
        ? s.sheetItems.find((it) => it.id === s.activeItemId)
        : null;
      if (active) {
        const custItems = s.sheetItems.filter((it) => it.customerId === active.customerId);
        const label = `Customer ${active.customerNum}${
          custItems.length > 1 ? ` — Photo ${active.photoIndex}` : ''
        }`;
        requestConfirm({
          title: 'Replace photo with Sample Portrait?',
          message: `This will overwrite ${label}'s current ID photo with the built-in Sample portrait and reset its framing. You can press Undo (Ctrl+Z) if clicked by mistake.`,
          confirmLabel: 'Replace with Sample',
          tone: 'warning',
          onConfirm: () => executeLoadSamplePrintPhoto(options),
        });
        return;
      }
      executeLoadSamplePrintPhoto(options);
    },
    [executeLoadSamplePrintPhoto, requestConfirm]
  );

  const handlePrintCropChange = useCallback(
    (nextCrop, { discrete = false } = {}) => {
      const id = printStateRef.current.activeItemId;
      if (!id) return;
      pushPrintUndoSnapshot(discrete ? null : `print_crop_${id}`);
      updateActiveItem((it) => ({ ...it, crop: nextCrop }));
    },
    [pushPrintUndoSnapshot, updateActiveItem]
  );

  const handleResetPrintCrop = useCallback(() => {
    const s = printStateRef.current;
    const active = s.sheetItems.find((it) => it.id === s.activeItemId);
    if (!active || !isPrintCropModified(active.crop)) return;
    requestConfirm({
      title: 'Reset framing & tone adjustments?',
      message:
        'Zoom, position, Fit/Fill mode, brightness, contrast, rotation, and flip for this photo will return to defaults. You can press Undo (Ctrl+Z) afterwards.',
      confirmLabel: 'Reset Framing',
      tone: 'warning',
      onConfirm: () => {
        pushPrintUndoSnapshot();
        updateActiveItem((it) => ({ ...it, crop: { ...DEFAULT_PRINT_CROP } }));
      },
    });
  }, [requestConfirm, pushPrintUndoSnapshot, updateActiveItem]);

  const handlePrintNameTagEnabledChange = useCallback(
    (enabled) => {
      pushPrintUndoSnapshot();
      if (printStateRef.current.activeItemId) {
        updateActiveItem((it) => ({ ...it, nameTagEnabled: enabled }));
      } else {
        setDefaultNameTagEnabled(enabled);
      }
    },
    [pushPrintUndoSnapshot, updateActiveItem]
  );

  const handlePrintNameTagTextChange = useCallback(
    (text) => {
      const id = printStateRef.current.activeItemId;
      pushPrintUndoSnapshot(`print_nametag_${id || 'default'}`);
      if (id) {
        updateActiveItem((it) => ({ ...it, nameTagText: text }));
      } else {
        setDefaultNameTagText(text);
      }
    },
    [pushPrintUndoSnapshot, updateActiveItem]
  );

  const handleSelectPrintPkg = useCallback(
    (pkgId) => {
      const s = printStateRef.current;
      const active = s.sheetItems.find((it) => it.id === s.activeItemId);
      const currentPkgId = active ? active.pkgId : s.defaultPkgId;
      if (currentPkgId === pkgId) return;
      pushPrintUndoSnapshot();
      setDefaultPkgId(pkgId);
      if (s.activeItemId) {
        updateActiveItem((it) => ({ ...it, pkgId }));
      }
    },
    [pushPrintUndoSnapshot, updateActiveItem]
  );

  const handleCustomQtyChange = useCallback(
    (sizeKey, val) => {
      const id = printStateRef.current.activeItemId;
      pushPrintUndoSnapshot(`print_qty_${id || 'default'}_${sizeKey}`);
      setDefaultPkgId('custom');
      setDefaultCustomQty((prev) => ({ ...prev, [sizeKey]: val }));
      setDefaultCustomPriceManual(false);
      if (id) {
        updateActiveItem((it) => ({
          ...it,
          pkgId: 'custom',
          customQty: { ...it.customQty, [sizeKey]: val },
          customPriceManual: false,
        }));
      }
    },
    [pushPrintUndoSnapshot, updateActiveItem]
  );

  const handleCustomPriceChange = useCallback(
    (val) => {
      const id = printStateRef.current.activeItemId;
      pushPrintUndoSnapshot(`print_price_${id || 'default'}`);
      setDefaultPkgId('custom');
      setDefaultCustomPriceManual(true);
      setDefaultCustomPrice(val);
      if (id) {
        updateActiveItem((it) => ({
          ...it,
          pkgId: 'custom',
          customPriceManual: true,
          customPrice: val,
        }));
      }
    },
    [pushPrintUndoSnapshot, updateActiveItem]
  );

  const handlePaperSizeChange = useCallback(
    (nextPaper) => {
      if (printStateRef.current.paperSize === nextPaper) return;
      pushPrintUndoSnapshot();
      setPaperSize(nextPaper);
      showToast(`Switched paper size to ${nextPaper}`);
    },
    [pushPrintUndoSnapshot, showToast]
  );

  const handleStartAddNextCustomer = useCallback(() => {
    setUploadTarget({ mode: 'new_customer' });
    setActiveItemId(null);
    setActivePrintStep(1);
    showToast(`Upload photo for Customer ${printStateRef.current.nextCustomerNum}`);
  }, [showToast]);

  const handleStartAddSameCustomerPhoto = useCallback(
    (targetCustomerId = null) => {
      const s = printStateRef.current;
      const active = s.sheetItems.find((it) => it.id === s.activeItemId);
      const refItem =
        (targetCustomerId && s.sheetItems.find((it) => it.customerId === targetCustomerId)) ||
        active ||
        s.sheetItems[s.sheetItems.length - 1];
      if (!refItem) {
        handleStartAddNextCustomer();
        return;
      }
      const existingCount = s.sheetItems.filter((it) => it.customerId === refItem.customerId).length;
      setUploadTarget({
        mode: 'same_customer',
        customerId: refItem.customerId,
        customerNum: refItem.customerNum,
        nextPhotoIndex: existingCount + 1,
      });
      setActiveItemId(null);
      setActivePrintStep(1);
      showToast(`Upload Photo ${existingCount + 1} for Customer ${refItem.customerNum}`);
    },
    [handleStartAddNextCustomer, showToast]
  );

  const handleCancelAddPhoto = useCallback(() => {
    const s = printStateRef.current;
    setUploadTarget(null);
    if (s.sheetItems.length > 0) {
      setActiveItemId(s.sheetItems[s.sheetItems.length - 1].id);
    }
  }, []);

  const handleSelectSheetItem = useCallback((id) => {
    setActiveItemId(id);
    setUploadTarget(null);
  }, []);

  const executeRemoveSheetItem = useCallback(
    (id, label) => {
      const s = printStateRef.current;
      const removed = s.sheetItems.find((it) => it.id === id);
      if (!removed) return;
      pushPrintUndoSnapshot();
      const remaining = s.sheetItems.filter((it) => it.id !== id);
      setSheetItems(remaining);

      if (remaining.length === 0) {
        setActiveItemId(null);
        setUploadTarget(null);
        setNextCustomerNum(1);
      } else if (s.activeItemId === id) {
        const sameCustNext = remaining.find((it) => it.customerId === removed.customerId);
        setActiveItemId((sameCustNext || remaining[remaining.length - 1]).id);
      }

      if (
        s.uploadTarget?.mode === 'same_customer' &&
        s.uploadTarget.customerId === removed.customerId &&
        !remaining.some((it) => it.customerId === removed.customerId)
      ) {
        setUploadTarget(null);
      }

      showToast(`${label || 'Photo'} removed from sheet. Press Ctrl+Z to undo.`);
      schedulePruneObjectUrls();
    },
    [pushPrintUndoSnapshot, showToast, schedulePruneObjectUrls]
  );

  const handleRemoveSheetItem = useCallback(
    (id, label) => {
      requestConfirm({
        title: `Remove ${label || 'this photo'} from sheet?`,
        message:
          'This removes the ID photo and its package from the current print sheet. You can press Undo (Ctrl+Z) if clicked by mistake.',
        confirmLabel: 'Remove Photo',
        tone: 'danger',
        onConfirm: () => executeRemoveSheetItem(id, label),
      });
    },
    [requestConfirm, executeRemoveSheetItem]
  );

  const executeClearPrintSheet = useCallback(() => {
    if (printStateRef.current.sheetItems.length === 0) return;
    pushPrintUndoSnapshot();
    setSheetItems([]);
    setActiveItemId(null);
    setUploadTarget(null);
    setNextCustomerNum(1);
    setDefaultNameTagEnabled(false);
    setDefaultNameTagText('');
    if (printSheetBlobUrlRef.current) {
      URL.revokeObjectURL(printSheetBlobUrlRef.current);
      printSheetBlobUrlRef.current = '';
    }
    setPrintSheetImgSrc('');
    setActivePrintStep(1);
    showToast('Print sheet cleared. Press Ctrl+Z to undo.');
    schedulePruneObjectUrls();
  }, [pushPrintUndoSnapshot, showToast, schedulePruneObjectUrls]);

  const handleClearPrintSheet = useCallback(() => {
    const s = printStateRef.current;
    if (s.sheetItems.length === 0) return;
    const custCount = new Set(s.sheetItems.map((it) => it.customerId)).size;
    requestConfirm({
      title: 'Clear entire print sheet?',
      message: `This will remove all ${s.sheetItems.length} ${
        s.sheetItems.length === 1 ? 'photo' : 'photos'
      } (${custCount} ${custCount === 1 ? 'customer' : 'customers'}) from the ${
        s.paperSize
      } sheet. You can press Undo (Ctrl+Z) afterwards.`,
      confirmLabel: 'Clear Sheet',
      tone: 'danger',
      onConfirm: executeClearPrintSheet,
    });
  }, [requestConfirm, executeClearPrintSheet]);

  const handlePrintSheetNow = useCallback(() => {
    if (sheetData.totalPhotos === 0) return;
    if (sheetData.hasOverflow) {
      showToast(
        `Sheet overflows ${sheetData.pm.name} by ${sheetData.overflowPhotos} photo(s). Switch paper or reduce quantities first.`
      );
      return;
    }
    if (autoLogSales) {
      recordSaleFromSheet(sheetData);
    }
    const cleanCanvas = renderCleanSheetCanvas(sheetData);
    if (typeof cleanCanvas.toBlob === 'function') {
      cleanCanvas.toBlob((blob) => {
        if (!blob) {
          const fallbackDataUrl = cleanCanvas.toDataURL('image/png');
          pendingPrintTriggerRef.current = true;
          setPrintSheetImgSrc(fallbackDataUrl);
          return;
        }
        const prevUrl = printSheetBlobUrlRef.current;
        const nextUrl = URL.createObjectURL(blob);
        printSheetBlobUrlRef.current = nextUrl;
        pendingPrintTriggerRef.current = true;
        setPrintSheetImgSrc(nextUrl);
        if (prevUrl) {
          URL.revokeObjectURL(prevUrl);
        }
      }, 'image/png');
      return;
    }
    const dataUrl = cleanCanvas.toDataURL('image/png');
    if (printSheetImgSrc === dataUrl && printImgRef.current?.complete) {
      window.print();
      return;
    }
    pendingPrintTriggerRef.current = true;
    setPrintSheetImgSrc(dataUrl);
  }, [sheetData, autoLogSales, recordSaleFromSheet, printSheetImgSrc, showToast]);

  const handleDownloadSheetPng = useCallback(async () => {
    if (sheetData.totalPhotos === 0) return;
    if (sheetData.hasOverflow) {
      showToast(
        `Cannot export while overflowing ${sheetData.pm.name}. Switch paper or trim quantities first.`
      );
      return;
    }
    if (sheetExportBusyRef.current) return;
    sheetExportBusyRef.current = true;
    try {
      await exportSheetPng300Dpi(sheetData);
      if (autoLogSales) recordSaleFromSheet(sheetData);
      showToast(`Downloaded 300 DPI ${sheetData.pm.name} PNG!`);
    } finally {
      sheetExportBusyRef.current = false;
    }
  }, [sheetData, autoLogSales, recordSaleFromSheet, showToast]);

  const handleDownloadSheetPdf = useCallback(async () => {
    if (sheetData.totalPhotos === 0) return;
    if (sheetData.hasOverflow) {
      showToast(
        `Cannot export while overflowing ${sheetData.pm.name}. Switch paper or trim quantities first.`
      );
      return;
    }
    if (sheetExportBusyRef.current) return;
    sheetExportBusyRef.current = true;
    try {
      await exportSheetPdf(sheetData);
      if (autoLogSales) recordSaleFromSheet(sheetData);
      showToast(`Downloaded Print-Ready ${sheetData.pm.name} PDF!`);
    } finally {
      sheetExportBusyRef.current = false;
    }
  }, [sheetData, autoLogSales, recordSaleFromSheet, showToast]);

  const handleSendToPrintSheet = useCallback(() => {
    if (!activeCustomerImg) return;
    const offscreen = document.createElement('canvas');
    offscreen.width = renderState.width;
    offscreen.height = renderState.height;
    renderIdComposition(offscreen, renderState, {
      showGuide: false,
      showHandles: false,
      showCheckerboard: false,
      florenceBoxes: null,
      qaIssueBoxes: null,
      highlightMask: null,
    });
    const res = addImageToSheet(offscreen, 'prep', { replaceActive: false });
    setAppMode('print');
    setActivePrintStep(2);
    if (res.isSameCustomer) {
      showToast(
        `Prepared Photo ${res.photoIndex} added to Customer ${res.customerNum} on Print Sheet!`
      );
    } else {
      showToast(`Prepared ID photo added as Customer ${res.customerNum} on Print Sheet!`);
    }
  }, [activeCustomerImg, renderState, addImageToSheet, showToast]);

  const handleDownload = async () => {
    const baseName = (photoFileName || 'Customer')
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '-');
    const filename = `${baseName}-ID-${activeCrop.filenameSuffix}.png`;
    await exportHighResPng(renderState, filename);
  };

  const executeResetCustomer = useCallback(() => {
    if (prepStateRef.current.originalImg) {
      pushUndoSnapshot();
    }
    setActiveStep(1);
    setPhotoFile(null);
    setPhotoFileName('');
    setOriginalImg(null);
    setCutoutImg(null);
    setUseCutout(true);
    setPhotoTransform(DEFAULT_PHOTO_TRANSFORM);
    setPhotoAdjustments(DEFAULT_PHOTO_ADJUSTMENTS);
    setBgRemovalStatus({ state: 'idle', stage: '', percent: 0, detail: '', error: '' });
    setAiStatus({ busy: false, message: '', error: '' });
    setLastFixNotes([]);
    setFlorenceBoxes([]);
    setFlorenceNotes([]);
    setSmolVlmReport(null);
    fixPassCountRef.current = 0;
    setBgColor('#FFFFFF');
    setIsBgTransparent(false);
    setSelectedAttireId(null);
    setAttireImg(null);
    setAttireTransform(DEFAULT_ATTIRE_TRANSFORM);
    setLayerOrder(DEFAULT_LAYER_ORDER);
    setLayerSettings(DEFAULT_LAYER_SETTINGS);
    setActiveLayerId('customer');
    setBrushMode(BRUSH_MODES.NONE);
    customerMaskRef.current = null;
    attireMaskRef.current = null;
    manualMasksRef.current = {
      customerErase: null,
      customerRestore: null,
      attireErase: null,
      attireRestore: null,
    };
    setManualEdits(DEFAULT_MANUAL_EDITS);
    generativePatchRef.current = null;
    setHasGenerativePatch(false);
    setPatchVersion((v) => v + 1);
    clearHighlightCanvas(highlightMaskRef.current);
    highlightMaskRef.current = null;
    setHasHighlight(false);
    setHighlightVersion((v) => v + 1);
    setMaskVersion((v) => v + 1);
    schedulePruneObjectUrls();
  }, [pushUndoSnapshot, schedulePruneObjectUrls]);

  const handleResetCustomer = useCallback(() => {
    if (!prepStateRef.current.originalImg) return;
    requestConfirm({
      title: 'Start a new customer in Photo Prep?',
      message:
        'This will clear the current photo, background cutout, suit overlay, and touch-ups. You can press Undo (Ctrl+Z) if clicked by mistake.',
      confirmLabel: 'New Customer',
      tone: 'danger',
      onConfirm: () => {
        executeResetCustomer();
        showToast('Photo Prep cleared. Press Ctrl+Z to undo.');
      },
    });
  }, [requestConfirm, executeResetCustomer, showToast]);

  const handlePrepNextCustomer = useCallback(
    (target = { mode: 'new_customer' }) => {
      const proceed = () => {
        if (prepStateRef.current.originalImg) {
          executeResetCustomer();
        }
        setUploadTarget(target);
        setAppMode('prep');
        if (target?.mode === 'same_customer') {
          showToast(`Prep next pose/outfit for Customer ${target.customerNum} in Photo Studio!`);
        } else {
          showToast('Ready for next customer selfie in Photo Prep!');
        }
      };

      if (prepStateRef.current.originalImg) {
        const currentName = prepStateRef.current.photoFileName || 'a customer photo';
        requestConfirm({
          title: 'Clear current Photo Prep workspace?',
          message: `Photo Prep still has "${currentName}" loaded. Starting a new customer prep will clear it (Undo remains available in Photo Prep).`,
          confirmLabel: 'Clear & Prep Next',
          tone: 'warning',
          onConfirm: proceed,
        });
        return;
      }

      proceed();
    },
    [executeResetCustomer, requestConfirm, showToast]
  );

  const manualEditSummary = useMemo(() => {
    const list = [];
    if (manualEdits.photoTransform) list.push('Photo framing');
    if (manualEdits.photoAdjustments) list.push('Exposure');
    if (manualEdits.attireTransform) list.push('Suit fit');
    if (manualEdits.customerBrush || manualEdits.attireBrush) {
      list.push('Brush touch-ups');
    }
    return list;
  }, [manualEdits]);

  // Stable callback refs so React.memo panels never re-render from inline prop identity churn
  const handleToggleGuide = useCallback(() => setShowGuide((g) => !g), []);
  const handleToggleLayersPanel = useCallback(() => setShowLayersPanel((v) => !v), []);
  const handleCloseLayersPanel = useCallback(() => setShowLayersPanel(false), []);
  const handleOpenGeminiSettings = useCallback(() => setShowGeminiModal(true), []);
  const handleOpenGeminiForSpot = useCallback(() => {
    pendingSpotGeminiRef.current = true;
    setShowGeminiModal(true);
  }, []);
  const handleOpenSalesLog = useCallback(() => setShowSalesLogModal(true), []);
  const handleOpenPriceSettings = useCallback(() => setShowPriceSettingsModal(true), []);
  const handleGoToBackdrop = useCallback(() => setActiveStep(2), []);
  const handleGoToPrep = useCallback(() => setAppMode('prep'), []);
  const handleExitBrushMode = useCallback(() => setBrushMode(BRUSH_MODES.NONE), []);
  const handleBeginBrushStroke = useCallback(() => pushUndoSnapshot(), [pushUndoSnapshot]);
  const handleToggleUseCutout = useCallback(
    (nextUse) => {
      pushUndoSnapshot();
      setUseCutout(nextUse);
    },
    [pushUndoSnapshot]
  );
  const handleSelectBg = useCallback(
    (hex, transparent) => {
      pushUndoSnapshot('prep_bg_color');
      setBgColor(hex);
      setIsBgTransparent(transparent);
    },
    [pushUndoSnapshot]
  );
  const handleClearSmolVlmReport = useCallback(() => setSmolVlmReport(null), []);
  const handleClearFlorenceBoxes = useCallback(() => {
    setFlorenceBoxes([]);
    setFlorenceNotes([]);
  }, []);

  const stableUploadFile = useStableCallback(handleUploadFile);
  const stableRunBgRemoval = useStableCallback(handleRunBgRemoval);
  const stableSelectAttire = useStableCallback(handleSelectAttire);
  const stableRemoveAttire = useStableCallback(() => handleSelectAttire(null));
  const stableAddCustomAttire = useStableCallback(handleAddCustomAttire);
  const stableDeleteCustomAttire = useStableCallback(handleDeleteCustomAttire);
  const stableResetMasks = useStableCallback(handleResetMasks);
  const stableAiAutoCenterFace = useStableCallback(handleAiAutoCenterFace);
  const stableFlorencePinpoint = useStableCallback(handleFlorencePinpoint);
  const stableVisionGuidedFix = useStableCallback(handleVisionGuidedFix);
  const stableGeminiVisualCheck = useStableCallback(handleGeminiVisualCheck);
  const stableSmolVlmVisualCheck = useStableCallback(handleSmolVlmVisualCheck);
  const stableCheckAndFixHighlight = useStableCallback(handleCheckAndFixHighlight);
  const stableSmolVlmApplyFixAndRecheck = useStableCallback(handleSmolVlmApplyFixAndRecheck);
  const stableUnloadDeepVision = useStableCallback(handleUnloadDeepVision);
  const stableDismissDeepVisionNotice = useStableCallback(handleDismissDeepVisionNotice);
  const stableClearGenerativePatch = useStableCallback(handleClearGenerativePatch);
  const stableAiAutoFitSuitOnly = useStableCallback(handleAiAutoFitSuitOnly);
  const stableAiEraseShirtOnly = useStableCallback(handleAiEraseShirtOnly);
  const stableAiRevealHairOverSuit = useStableCallback(handleAiRevealHairOverSuit);
  const stableDownload = useStableCallback(handleDownload);

  const stableCropRatioChange = useStableCallback((id) => {
    if (id === cropRatioId) return;
    const oldCrop = CROP_RATIOS[cropRatioId];
    const nextCrop = CROP_RATIOS[id];
    if (!oldCrop || !nextCrop) return;

    pushUndoSnapshot();

    const reprojected = reprojectTransformsForCropRatio({
      oldW: oldCrop.width,
      oldH: oldCrop.height,
      newW: nextCrop.width,
      newH: nextCrop.height,
      customerImg: activeCustomerImg,
      attireImg,
      photoTransform,
      attireTransform,
    });

    setCropRatioId(id);
    setPhotoTransform(reprojected.photoTransform);
    setAttireTransform(reprojected.attireTransform);
    setLastFixNotes([]);
    setFlorenceBoxes([]);
    setFlorenceNotes([]);
    setSmolVlmReport(null);

    if (highlightMaskRef.current && getHighlightBounds(highlightMaskRef.current).hasHighlight) {
      highlightMaskRef.current = reprojectCanvasForCropRatio(
        highlightMaskRef.current,
        oldCrop.width,
        oldCrop.height,
        nextCrop.width,
        nextCrop.height
      );
      setHasHighlight(getHighlightBounds(highlightMaskRef.current).hasHighlight);
    } else {
      highlightMaskRef.current = createHighlightCanvas(nextCrop.width, nextCrop.height);
      setHasHighlight(false);
    }
    setHighlightVersion((v) => v + 1);

    if (generativePatchRef.current) {
      generativePatchRef.current = reprojectCanvasForCropRatio(
        generativePatchRef.current,
        oldCrop.width,
        oldCrop.height,
        nextCrop.width,
        nextCrop.height
      );
      setHasGenerativePatch(true);
      setPatchVersion((v) => v + 1);
    }
    fixPassCountRef.current = 0;
  });

  const stableLiveMaskMutated = useStableCallback(() => {
    markCanvasDirty(customerMaskRef.current, true);
    markCanvasDirty(attireMaskRef.current, true);
    setMaskVersion((v) => v + 1);
    setLastFixNotes([]);
    const targetIsAttire =
      brushMode === BRUSH_MODES.ERASE_SUIT ||
      (activeLayerId === 'attire' && Boolean(attireImg));
    const isManualBrush =
      brushMode === BRUSH_MODES.ERASE ||
      brushMode === BRUSH_MODES.RESTORE ||
      brushMode === BRUSH_MODES.ERASE_CUSTOMER ||
      brushMode === BRUSH_MODES.ERASE_SUIT;
    if (!isManualBrush) return;
    setManualEdits((prev) => ({
      ...prev,
      customerBrush: prev.customerBrush || !targetIsAttire,
      attireBrush: prev.attireBrush || (Boolean(attireImg) && targetIsAttire),
    }));
  });

  const stableRemoveActivePrintImage = useStableCallback(() => {
    if (activeItem) {
      const label = `Customer ${activeItem.customerNum}${
        sheetItems.filter((it) => it.customerId === activeItem.customerId).length > 1
          ? ` — Photo ${activeItem.photoIndex}`
          : ''
      }`;
      handleRemoveSheetItem(activeItem.id, label);
    }
  });

  return (
    <>
      <style id="dynamicPrintStyle">
        {`@page { size: ${sheetData.pm.wMm}mm ${sheetData.pm.hMm}mm; margin: 0; }
          @media print {
            html, body, #print-sheet-container, #print-sheet-img {
              width: ${sheetData.pm.wMm}mm !important;
              height: ${sheetData.pm.hMm}mm !important;
            }
          }`}
      </style>

      <div className="no-print h-screen w-screen flex flex-col overflow-hidden bg-[#0c0c0e] text-zinc-100">
        <TopBar
          appMode={appMode}
          onModeChange={setAppMode}
          showGuide={showGuide}
          onToggleGuide={handleToggleGuide}
          showLayersPanel={showLayersPanel}
          onToggleLayersPanel={handleToggleLayersPanel}
          hasPhoto={Boolean(originalImg)}
          canUndo={undoCount > 0}
          canRedo={redoCount > 0}
          onUndo={handleUndo}
          onRedo={handleRedo}
          canPrintUndo={printUndoCount > 0}
          canPrintRedo={printRedoCount > 0}
          onPrintUndo={handlePrintUndo}
          onPrintRedo={handlePrintRedo}
          onReset={handleResetCustomer}
          hasGeminiKey={Boolean(geminiConfig.apiKey)}
          onOpenGeminiSettings={handleOpenGeminiSettings}
          printSheetTotal={sheetData.totalPrice}
          printItemCount={sheetItems.length}
          printCustomerCount={sheetData.uniqueCustomerCount}
          printHasOverflow={sheetData.hasOverflow}
          todayRevenue={todayRevenue}
          onOpenSalesLog={handleOpenSalesLog}
          onOpenPriceSettings={handleOpenPriceSettings}
        />

        {appMode === 'prep' ? (
          <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
            <StepSidebar
              activeStep={activeStep}
              onStepChange={setActiveStep}
              hasPhoto={Boolean(originalImg)}
              hasCutout={Boolean(cutoutImg)}
              hasAttire={Boolean(selectedAttireId)}
              onSendToPrintSheet={handleSendToPrintSheet}
            >
              {activeStep === 1 && (
                <Step1Upload
                  hasPhoto={Boolean(originalImg)}
                  photoFileName={photoFileName}
                  photoTransform={photoTransform}
                  onPhotoTransformChange={handleManualPhotoTransformChange}
                  onResetPhotoTransform={handleResetPhotoTransform}
                  onUploadFile={stableUploadFile}
                  onAutoCenterFace={stableAiAutoCenterFace}
                  aiStatus={aiStatus}
                />
              )}

              {activeStep === 2 && (
                <Step2Background
                  bgRemovalStatus={bgRemovalStatus}
                  hasCutout={Boolean(cutoutImg)}
                  useCutout={useCutout}
                  onToggleUseCutout={handleToggleUseCutout}
                  onRunBgRemoval={stableRunBgRemoval}
                  bgColor={bgColor}
                  isBgTransparent={isBgTransparent}
                  onSelectBg={handleSelectBg}
                  photoAdjustments={photoAdjustments}
                  onPhotoAdjustmentsChange={handleManualPhotoAdjustmentsChange}
                  onResetPhotoAdjustments={handleResetPhotoAdjustments}
                />
              )}

              {activeStep === 3 && (
                <Step3Attire
                  attireLibrary={attireLibrary}
                  attireStorageMode={attireStorageMode}
                  selectedAttireId={selectedAttireId}
                  onSelectAttire={stableSelectAttire}
                  onAddCustomAttire={stableAddCustomAttire}
                  onDeleteCustomAttire={stableDeleteCustomAttire}
                  attireTransform={attireTransform}
                  onAttireTransformChange={handleManualAttireTransformChange}
                  onResetAttireTransform={handleResetAttireTransform}
                  manualEditSummary={manualEditSummary}
                  panelTab={step3Tab}
                  onPanelTabChange={setStep3Tab}
                  activeLayerId={activeLayerId}
                  layerSettings={layerSettings}
                  onSelectLayer={setActiveLayerId}
                  onToggleLayerLock={handleToggleLayerLock}
                  onLayerEdgePolishChange={handleLayerEdgePolishChange}
                  onResetLayerEdgePolish={handleResetLayerEdgePolish}
                  brushMode={brushMode}
                  onBrushModeChange={handleBrushModeChange}
                  brushSize={brushSize}
                  onBrushSizeChange={setBrushSize}
                  brushHardness={brushHardness}
                  onBrushHardnessChange={setBrushHardness}
                  onResetLayerMask={handleResetSingleLayerMask}
                  onResetMasks={stableResetMasks}
                  aiStatus={aiStatus}
                  deepVisionStatus={deepVisionStatus}
                  smolVlmReport={smolVlmReport}
                  florenceBoxes={florenceBoxes}
                  florenceNotes={florenceNotes}
                  lastFixNotes={lastFixNotes}
                  hasHighlight={hasHighlight}
                  onVisionGuidedFix={stableVisionGuidedFix}
                  onFlorencePinpoint={stableFlorencePinpoint}
                  onSmolVlmVisualCheck={stableSmolVlmVisualCheck}
                  onGeminiVisualCheck={stableGeminiVisualCheck}
                  onSmolVlmApplyFixAndRecheck={stableSmolVlmApplyFixAndRecheck}
                  onClearSmolVlmReport={handleClearSmolVlmReport}
                  onClearFlorenceBoxes={handleClearFlorenceBoxes}
                  onUnloadDeepVision={stableUnloadDeepVision}
                  onDismissDeepVisionNotice={stableDismissDeepVisionNotice}
                  hasGeminiKey={Boolean(geminiConfig.apiKey)}
                  hasGenerativePatch={hasGenerativePatch}
                  onClearGenerativePatch={stableClearGenerativePatch}
                  onAiAutoFitSuitOnly={stableAiAutoFitSuitOnly}
                  onAiEraseShirtOnly={stableAiEraseShirtOnly}
                  onAiRevealHairOverSuit={stableAiRevealHairOverSuit}
                />
              )}

              {activeStep === 4 && (
                <Step4Export
                  cropRatioId={cropRatioId}
                  onCropRatioChange={stableCropRatioChange}
                  bgColor={bgColor}
                  isBgTransparent={isBgTransparent}
                  smolVlmReport={smolVlmReport}
                  onDownload={stableDownload}
                  onSendToPrintSheet={handleSendToPrintSheet}
                  printQueueCount={sheetItems.length}
                  printPaperName={sheetData.pm.name}
                />
              )}
            </StepSidebar>

            <LiveCanvas
              renderState={liveCanvasRenderState}
              originalImg={originalImg}
              activeStep={activeStep}
              showGuide={showGuide}
              florenceBoxes={florenceBoxes}
              highlightMask={originalImg ? ensureHighlightMask() : null}
              manualMasks={manualMasksRef.current}
              hasHighlight={hasHighlight}
              highlightBusy={aiStatus.busy || deepVisionStatus.busy}
              spotBusyMessage={aiStatus.message}
              hasGeminiKey={Boolean(geminiConfig.apiKey)}
              spotEngine={spotEngine}
              onSpotEngineChange={setSpotEngine}
              onOpenGeminiSettings={handleOpenGeminiForSpot}
              brushMode={brushMode}
              brushSize={brushSize}
              brushHardness={brushHardness}
              onBrushModeChange={handleBrushModeChange}
              onBrushSizeChange={setBrushSize}
              activeLayerId={activeLayerId}
              onPhotoTransformChange={handleManualPhotoTransformChange}
              onAttireTransformChange={handleManualAttireTransformChange}
              onBeginBrushStroke={handleBeginBrushStroke}
              onMaskMutated={stableLiveMaskMutated}
              onHighlightMutated={handleHighlightMutated}
              onCheckAndFixHighlight={stableCheckAndFixHighlight}
              onClearHighlight={handleUserClearHighlight}
              onExitBrushMode={handleExitBrushMode}
              onUploadFile={stableUploadFile}
            />

            <LayersPanel
              isOpen={showLayersPanel}
              onClose={handleCloseLayersPanel}
              layerOrder={layerOrder}
              layerSettings={layerSettings}
              activeLayerId={activeLayerId}
              onSelectLayer={setActiveLayerId}
              onToggleVisible={handleToggleLayerVisible}
              onOpacityChange={handleLayerOpacityChange}
              onToggleLock={handleToggleLayerLock}
              onMoveLayer={handleMoveLayer}
              onReorderLayer={handleReorderLayer}
              onResetLayers={handleResetLayers}
              hasPhoto={Boolean(originalImg)}
              customerImgSrc={activeCustomerImg?.src || ''}
              isCutout={Boolean(cutoutImg && useCutout)}
              customerMasked={Boolean(manualEdits.customerBrush)}
              hasAttire={Boolean(attireImg)}
              attireName={selectedAttireMeta?.name || 'Formal Attire'}
              attireImgSrc={selectedAttireMeta?.src || attireImg?.src || ''}
              attireMasked={Boolean(manualEdits.attireBrush)}
              hasRetouch={hasGenerativePatch}
              bgColor={bgColor}
              isBgTransparent={isBgTransparent}
              onOpenManualTools={handleOpenManualTools}
              onResetLayerMask={handleResetSingleLayerMask}
              onRemoveAttire={stableRemoveAttire}
              onClearRetouch={stableClearGenerativePatch}
              onGoToBackdrop={handleGoToBackdrop}
            />
          </div>
        ) : (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center bg-[#0c0c0e] text-xs text-zinc-400">
                Loading Print Sheet Studio...
              </div>
            }
          >
            <PrintStudio
              activePrintStep={activePrintStep}
              onPrintStepChange={setActivePrintStep}
              activeItem={activeItem}
              uploadTarget={uploadTarget}
              nextCustomerNum={nextCustomerNum}
              currentImage={activeItem?.image || null}
              currentSource={activeItem?.source || null}
              crop={printCrop}
              nameTagEnabled={nameTagEnabled}
              nameTagText={nameTagText}
              paperSize={paperSize}
              packages={packages}
              selectedPkgId={selectedPkgId}
              selectedPkg={selectedPkg}
              customPkg={customPkg}
              customQty={activeCustomQty}
              customUnitRates={customUnitRates}
              customPrice={customPkg.price}
              pricesCustomized={pricesCustomized}
              sheetItems={sheetItems}
              activeItemId={activeItemId}
              showPreviewLabels={showPreviewLabels}
              sheetData={sheetData}
              todayRevenue={todayRevenue}
              todaySheetsCount={todaySales.length}
              autoLogSales={autoLogSales}
              hasPrepPhoto={Boolean(originalImg)}
              onUploadFile={handlePrintUploadFile}
              onLoadSample={handleLoadSamplePrintPhoto}
              onResetCrop={handleResetPrintCrop}
              onRemoveImage={stableRemoveActivePrintImage}
              onCropChange={handlePrintCropChange}
              onNameTagEnabledChange={handlePrintNameTagEnabledChange}
              onNameTagTextChange={handlePrintNameTagTextChange}
              onPaperSizeChange={handlePaperSizeChange}
              onTogglePreviewLabels={setShowPreviewLabels}
              onSelectPkg={handleSelectPrintPkg}
              onCustomQtyChange={handleCustomQtyChange}
              onCustomPriceChange={handleCustomPriceChange}
              onOpenSettings={handleOpenPriceSettings}
              onSelectSheetItem={handleSelectSheetItem}
              onAddNextCustomer={handleStartAddNextCustomer}
              onAddSameCustomerPhoto={handleStartAddSameCustomerPhoto}
              onCancelAddPhoto={handleCancelAddPhoto}
              onRemoveSheetItem={handleRemoveSheetItem}
              onClearSheet={handleClearPrintSheet}
              onPrintNow={handlePrintSheetNow}
              onLogDirectPrintSale={recordSaleFromSheet}
              onNotify={showToast}
              onDownloadPng={handleDownloadSheetPng}
              onDownloadPdf={handleDownloadSheetPdf}
              onOpenSalesLog={handleOpenSalesLog}
              onGoToPrep={handleGoToPrep}
              onPrepNextCustomer={handlePrepNextCustomer}
            />
          </Suspense>
        )}

        {showGeminiModal && (
          <Suspense fallback={null}>
            <GeminiSettingsModal
              isOpen={showGeminiModal}
              geminiConfig={geminiConfig}
              onSave={(next) => {
                const saved = saveGeminiConfig(next);
                setGeminiConfig(saved);
                if (!saved.apiKey) {
                  setSpotEngine('local');
                } else if (pendingSpotGeminiRef.current) {
                  setSpotEngine('gemini');
                }
                pendingSpotGeminiRef.current = false;
              }}
              onClear={() => {
                requestConfirm({
                  title: 'Remove saved Gemini API key?',
                  message:
                    'Your Gemini API key will be deleted from this browser and Smart Spot will switch back to Local mode.',
                  confirmLabel: 'Remove Key',
                  tone: 'danger',
                  onConfirm: () => {
                    const cleared = clearGeminiConfig();
                    setGeminiConfig(cleared);
                    setSpotEngine('local');
                    pendingSpotGeminiRef.current = false;
                    setShowGeminiModal(false);
                    showToast('Gemini API key removed.');
                  },
                });
              }}
              onClose={() => {
                pendingSpotGeminiRef.current = false;
                setShowGeminiModal(false);
              }}
            />
          </Suspense>
        )}

        {showPriceSettingsModal && (
          <Suspense fallback={null}>
            <PriceSettingsModal
              isOpen={showPriceSettingsModal}
              pkgPrices={pkgPrices}
              customUnitRates={customUnitRates}
              pricesCustomized={pricesCustomized}
              onSave={({ pkgPrices: nextPkgPrices, unitRates: nextRates }) => {
                setPkgPrices(nextPkgPrices);
                setCustomUnitRates(nextRates);
                setDefaultCustomPriceManual(false);
                setPricesCustomized(true);
                savePricing({
                  pkgPrices: nextPkgPrices,
                  unitRates: nextRates,
                  customized: true,
                });
                showToast('Shop prices saved — sheet totals updated!');
              }}
              onReset={() => {
                requestConfirm({
                  title: 'Reset shop prices to defaults?',
                  message:
                    'All custom preset package prices and per-piece rates will revert to the default placeholders.',
                  confirmLabel: 'Reset Prices',
                  tone: 'danger',
                  onConfirm: () => {
                    setPkgPrices({ ...DEFAULT_PKG_PRICES });
                    setCustomUnitRates({ ...DEFAULT_UNIT_RATES });
                    setDefaultCustomPriceManual(false);
                    setPricesCustomized(false);
                    clearSavedPricing();
                    showToast('Prices reset to default placeholders.');
                  },
                });
              }}
              onClose={() => setShowPriceSettingsModal(false)}
            />
          </Suspense>
        )}

        {showSalesLogModal && (
          <Suspense fallback={null}>
            <SalesLogModal
              isOpen={showSalesLogModal}
              todaySales={todaySales}
              autoLogSales={autoLogSales}
              onToggleAutoLog={setAutoLogSales}
              canRecordCurrentSheet={sheetData.totalPhotos > 0 && !sheetData.hasOverflow}
              onRecordCurrentSheet={() => {
                if (sheetData.totalPhotos === 0) {
                  showToast('Upload a customer photo first before recording a sale.');
                  return;
                }
                if (sheetData.hasOverflow) {
                  showToast(
                    `Resolve ${sheetData.pm.name} overflow before recording this sheet sale.`
                  );
                  return;
                }
                recordSaleFromSheet(sheetData);
                showToast(`Recorded ₱${sheetData.totalPrice} sale!`);
              }}
              onDeleteSaleEntry={(id) => {
                const entry = salesLog.find((s) => s.id === id);
                requestConfirm({
                  title: 'Delete this sales log entry?',
                  message: entry
                    ? `Permanently delete the ${entry.paper} sale (₱${entry.total} at ${entry.time}) from today's local sales log? This cannot be undone.`
                    : 'Permanently delete this entry from the local sales log? This cannot be undone.',
                  confirmLabel: 'Delete Entry',
                  tone: 'danger',
                  onConfirm: () => {
                    setSalesLog((prev) => {
                      const next = prev.filter((s) => s.id !== id);
                      saveSalesLog(next);
                      return next;
                    });
                    showToast('Sale entry deleted.');
                  },
                });
              }}
              onClearTodaySales={() => {
                if (todaySales.length === 0) return;
                requestConfirm({
                  title: "Clear all of today's sales?",
                  message: `Permanently delete ${todaySales.length} recorded ${
                    todaySales.length === 1 ? 'sheet' : 'sheets'
                  } totaling ₱${todayRevenue} from today's local sales log? Export CSV first if you want a backup.`,
                  confirmLabel: "Clear Today's Log",
                  tone: 'danger',
                  onConfirm: () => {
                    const today = getTodayKey();
                    setSalesLog((prev) => {
                      const next = prev.filter((s) => s.dateKey !== today);
                      saveSalesLog(next);
                      return next;
                    });
                    showToast("Cleared today's sales log.");
                  },
                });
              }}
              onExportCsv={() => {
                const ok = exportTodaySalesCsv(todaySales);
                showToast(ok ? "Exported today's sales CSV!" : 'No sales to export today.');
              }}
              onClose={() => setShowSalesLogModal(false)}
            />
          </Suspense>
        )}

        <ConfirmDialog
          isOpen={Boolean(confirmDialog)}
          title={confirmDialog?.title || ''}
          message={confirmDialog?.message || ''}
          confirmLabel={confirmDialog?.confirmLabel || 'Confirm'}
          cancelLabel={confirmDialog?.cancelLabel || 'Cancel'}
          tone={confirmDialog?.tone || 'warning'}
          onConfirm={handleConfirmAccept}
          onCancel={handleConfirmCancel}
        />

        {/* Darkroom Toast */}
        {toastMsg && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-4 right-4 z-[60] px-3.5 py-2.5 rounded-lg bg-[#18181d] border border-zinc-700/90 text-zinc-100 text-xs font-medium shadow-2xl pointer-events-none"
          >
            {toastMsg}
          </div>
        )}
      </div>

      {/* Dedicated Print-Only Container */}
      <div id="print-sheet-container" aria-hidden="true">
        {printSheetImgSrc && (
          <img
            id="print-sheet-img"
            ref={printImgRef}
            src={printSheetImgSrc}
            alt="Print Sheet"
            onLoad={() => {
              if (pendingPrintTriggerRef.current) {
                pendingPrintTriggerRef.current = false;
                window.print();
              }
            }}
          />
        )}
      </div>
    </>
  );
}
