import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  UploadCloud,
  Move,
  ZoomIn,
  ZoomOut,
  Hand,
  Crosshair,
  Eraser,
  Eye,
  Highlighter,
  Sparkles,
  X,
  Pencil,
  Paintbrush,
  Send,
  Lock,
} from 'lucide-react';
import {
  BRUSH_MODES,
  DEFAULT_PHOTO_ADJUSTMENTS,
  DEFAULT_PHOTO_TRANSFORM,
} from '../constants/presets';
import {
  DEFAULT_LAYER_ORDER,
  DEFAULT_LAYER_SETTINGS,
  invalidateLayerCache,
  renderIdComposition,
  getAttireCorners,
  getAttireBaseSize,
  getPhotoBaseSize,
  canvasPointToLayerMask,
  paintMaskStroke,
  paintHighlightStroke,
  paintHighlightPolygon,
} from '../utils/canvasRenderer';

const MIN_VIEWPORT_ZOOM = 0.25;
const MAX_VIEWPORT_ZOOM = 6.0;

const SPOT_QUICK_CHIPS = [
  { label: 'Remove excess skin', prompt: 'remove excess skin' },
  { label: 'Blend / heal shadow', prompt: 'blend and heal shadow or blemish' },
  { label: 'Erase outline / shirt', prompt: 'erase outline and old shirt' },
  { label: 'Restore missing area', prompt: 'restore missing area' },
  { label: 'Bring hair front', prompt: 'bring hair forward' },
  { label: 'Close collar gap', prompt: 'close collar gap' },
];

function LiveCanvas({
  renderState,
  originalImg,
  activeStep,
  showGuide,
  florenceBoxes,
  highlightMask,
  manualMasks,
  hasHighlight,
  highlightBusy,
  spotBusyMessage,
  hasGeminiKey,
  spotEngine,
  onSpotEngineChange,
  onOpenGeminiSettings,
  brushMode,
  brushSize,
  brushHardness = 50,
  onBrushModeChange,
  onBrushSizeChange,
  activeLayerId = 'customer',
  onPhotoTransformChange,
  onAttireTransformChange,
  onBeginBrushStroke,
  onMaskMutated,
  onHighlightMutated,
  onCheckAndFixHighlight,
  onClearHighlight,
  onExitBrushMode,
  onUploadFile,
}) {
  const canvasRef = useRef(null);
  const stageSlotRef = useRef(null);
  const fileInputRef = useRef(null);
  const promptInputRef = useRef(null);
  const interactionRef = useRef(null);
  const stagePanRef = useRef(null);
  const fitDimsRef = useRef({ width: 520, height: 520 });
  const cursorElRef = useRef(null);
  const lastCursorPosRef = useRef(null);
  const lassoPointsRef = useRef([]);
  const rafDrawRef = useRef(null);
  const pendingSkipPolishRef = useRef(false);
  const drawInputsRef = useRef(null);
  const [isDragOverEmpty, setIsDragOverEmpty] = useState(false);
  const [isComparingOriginal, setIsComparingOriginal] = useState(false);
  const [highlightTool, setHighlightTool] = useState('lasso');
  const [spotPrompt, setSpotPrompt] = useState('');
  const [fitDims, setFitDims] = useState({ width: 520, height: 520 });
  const [camera, setCamera] = useState({ zoom: 1.0, panX: 0, panY: 0 });
  const [isHandTool, setIsHandTool] = useState(false);
  const [isSpacePressed, setIsSpacePressed] = useState(false);
  const [isPanning, setIsPanning] = useState(false);

  fitDimsRef.current = fitDims;
  const viewportZoom = camera.zoom;

  const layerSettings = renderState.layerSettings || DEFAULT_LAYER_SETTINGS;
  const customerCfg = { ...DEFAULT_LAYER_SETTINGS.customer, ...(layerSettings.customer || {}) };
  const attireCfg = { ...DEFAULT_LAYER_SETTINGS.attire, ...(layerSettings.attire || {}) };

  const hasPhoto = Boolean(originalImg || renderState.customerImg);
  const hasAttire = Boolean(renderState.attireImg);
  const isHighlighting = brushMode === BRUSH_MODES.AI_HIGHLIGHT;
  const isLassoActive = isHighlighting && highlightTool === 'lasso';
  const isBrushing = brushMode !== BRUSH_MODES.NONE;
  const brushTargetLayer =
    brushMode === BRUSH_MODES.ERASE_SUIT
      ? 'attire'
      : brushMode === BRUSH_MODES.ERASE_CUSTOMER
      ? 'customer'
      : activeLayerId === 'attire' && hasAttire
      ? 'attire'
      : 'customer';
  const isBrushTargetLocked =
    !isHighlighting &&
    isBrushing &&
    ((brushTargetLayer === 'attire' && attireCfg.locked) ||
      (brushTargetLayer === 'customer' && customerCfg.locked));
  const isPanMode = isHandTool || isSpacePressed;
  const showBrushCursor = isBrushing && !isLassoActive && !isPanMode && !isBrushTargetLocked;
  const showHandles =
    hasAttire &&
    attireCfg.visible &&
    !attireCfg.locked &&
    !isBrushing &&
    !isPanMode &&
    (activeStep === 3 || activeLayerId === 'attire');

  const displayW = Math.round(fitDims.width * viewportZoom);
  const displayH = Math.round(fitDims.height * viewportZoom);
  const isFit =
    Math.abs(camera.zoom - 1) < 0.01 && Math.abs(camera.panX) < 1 && Math.abs(camera.panY) < 1;

  // Photoshop-style overscroll clamp: lets any edge or corner pan freely past screen center
  // while keeping at least 60px of the canvas reachable inside the viewport.
  const clampCameraPan = useCallback((panX, panY, zoom) => {
    const stage = stageSlotRef.current;
    const stageW = stage?.clientWidth || 640;
    const stageH = stage?.clientHeight || 640;
    const w = fitDimsRef.current.width * zoom;
    const h = fitDimsRef.current.height * zoom;
    const maxPanX = Math.max(80, w / 2 + stageW / 2 - 60);
    const maxPanY = Math.max(80, h / 2 + stageH / 2 - 60);
    return {
      panX: Math.max(-maxPanX, Math.min(maxPanX, panX)),
      panY: Math.max(-maxPanY, Math.min(maxPanY, panY)),
    };
  }, []);

  const zoomAtPoint = useCallback(
    (computeNextZoom, anchorClientX = null, anchorClientY = null) => {
      setCamera((prev) => {
        const rawNext =
          typeof computeNextZoom === 'function' ? computeNextZoom(prev.zoom) : computeNextZoom;
        const nextZoom = Math.max(
          MIN_VIEWPORT_ZOOM,
          Math.min(MAX_VIEWPORT_ZOOM, Math.round(rawNext * 100) / 100)
        );
        if (Math.abs(nextZoom - prev.zoom) < 0.001) return prev;

        const ratio = nextZoom / prev.zoom;
        const stage = stageSlotRef.current;
        if (!stage) {
          return { ...prev, zoom: nextZoom };
        }

        const stageRect = stage.getBoundingClientRect();
        const stageCx = stageRect.left + stageRect.width / 2;
        const stageCy = stageRect.top + stageRect.height / 2;
        // Anchor at cursor when zooming with wheel, or at stage center for +/- buttons
        const mx = (anchorClientX ?? stageCx) - stageCx;
        const my = (anchorClientY ?? stageCy) - stageCy;

        const rawPanX = mx - (mx - prev.panX) * ratio;
        const rawPanY = my - (my - prev.panY) * ratio;
        const clamped = clampCameraPan(rawPanX, rawPanY, nextZoom);
        return { zoom: nextZoom, panX: clamped.panX, panY: clamped.panY };
      });
    },
    [clampCameraPan]
  );

  const resetViewportZoom = useCallback(() => {
    setCamera({ zoom: 1.0, panX: 0, panY: 0 });
    setIsHandTool(false);
  }, []);

  // Reset viewport camera when photo is cleared
  useEffect(() => {
    if (!hasPhoto) {
      setCamera({ zoom: 1.0, panX: 0, panY: 0 });
      setIsHandTool(false);
    }
  }, [hasPhoto]);

  // Fit canvas cleanly inside available stage space
  useEffect(() => {
    const el = stageSlotRef.current;
    if (!el || !hasPhoto) return undefined;

    const updateDims = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const aspect = renderState.width / renderState.height;
      const availW = Math.max(180, rect.width - 32);
      const availH = Math.max(180, rect.height - 32);
      let w = availH * aspect;
      let h = availH;
      if (w > availW) {
        w = availW;
        h = availW / aspect;
      }
      setFitDims({ width: Math.floor(w), height: Math.floor(h) });
    };

    updateDims();
    const observer = new ResizeObserver(updateDims);
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasPhoto, renderState.width, renderState.height]);

  // Non-passive wheel listener for smooth cursor-focused viewport zooming in all modes (including Brush & Lasso)
  useEffect(() => {
    const el = stageSlotRef.current;
    if (!el || !hasPhoto) return undefined;

    const onWheel = (e) => {
      if (isComparingOriginal) return;
      if (Math.abs(e.deltaY) === 0 && Math.abs(e.deltaX) === 0) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      zoomAtPoint((prev) => prev * factor, e.clientX, e.clientY);
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [hasPhoto, isComparingOriginal, zoomAtPoint]);

  // Photoshop-style keyboard shortcuts: Space to pan, [ / ] for brush size, 0 / + / - for viewport zoom
  useEffect(() => {
    if (!hasPhoto) return undefined;

    const isInputFocused = (target) =>
      target &&
      (target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        (target.tagName === 'INPUT' && target.type !== 'range'));

    const onKeyDown = (e) => {
      if (isInputFocused(e.target)) return;

      if (e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setIsSpacePressed(true);
        return;
      }

      if ((e.key === '0' && (e.ctrlKey || e.metaKey || !e.altKey)) && !e.shiftKey) {
        if (e.ctrlKey || e.metaKey || e.key === '0') {
          e.preventDefault();
          resetViewportZoom();
          return;
        }
      }

      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (e.key === '=' || e.key === '+') {
          e.preventDefault();
          zoomAtPoint((prev) => prev * 1.25);
        } else if (e.key === '-' || e.key === '_') {
          e.preventDefault();
          zoomAtPoint((prev) => prev / 1.25);
        } else if (e.key === '[' && isBrushing && onBrushSizeChange) {
          e.preventDefault();
          onBrushSizeChange(Math.max(12, brushSize - 6));
        } else if (e.key === ']' && isBrushing && onBrushSizeChange) {
          e.preventDefault();
          onBrushSizeChange(Math.min(120, brushSize + 6));
        } else if (activeStep === 3 && onBrushModeChange) {
          if (lower === 'v') {
            e.preventDefault();
            onBrushModeChange(BRUSH_MODES.NONE);
          } else if (lower === 'e') {
            e.preventDefault();
            onBrushModeChange(BRUSH_MODES.ERASE);
          } else if (lower === 'b') {
            e.preventDefault();
            onBrushModeChange(BRUSH_MODES.RESTORE);
          }
        }
      }
    };

    const onKeyUp = (e) => {
      if (e.code === 'Space') {
        setIsSpacePressed(false);
      }
    };

    const onBlur = () => setIsSpacePressed(false);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [hasPhoto, activeStep, isBrushing, brushSize, onBrushSizeChange, onBrushModeChange, zoomAtPoint, resetViewportZoom]);

  useEffect(() => {
    if (!hasHighlight) {
      setSpotPrompt('');
    }
  }, [hasHighlight]);

  useEffect(() => {
    if (!isComparingOriginal) return;
    const stopCompare = () => setIsComparingOriginal(false);
    window.addEventListener('pointerup', stopCompare);
    window.addEventListener('blur', stopCompare);
    return () => {
      window.removeEventListener('pointerup', stopCompare);
      window.removeEventListener('blur', stopCompare);
    };
  }, [isComparingOriginal]);

  drawInputsRef.current = {
    renderState,
    originalImg,
    isComparingOriginal,
    showGuide,
    showHandles,
    florenceBoxes,
    highlightMask,
    hasPhoto,
  };

  const drawCanvasNow = useCallback((skipLayerPolish = false) => {
    if (rafDrawRef.current !== null) {
      cancelAnimationFrame(rafDrawRef.current);
      rafDrawRef.current = null;
    }
    const canvas = canvasRef.current;
    const inp = drawInputsRef.current;
    if (!canvas || !inp?.hasPhoto) return;

    if (inp.isComparingOriginal && inp.originalImg) {
      renderIdComposition(
        canvas,
        {
          ...inp.renderState,
          customerImg: inp.originalImg,
          customerMask: null,
          attireImg: null,
          attireMask: null,
          generativePatch: null,
          photoTransform: DEFAULT_PHOTO_TRANSFORM,
          photoAdjustments: DEFAULT_PHOTO_ADJUSTMENTS,
          bgColor: '#18181b',
          isBgTransparent: false,
          layerOrder: DEFAULT_LAYER_ORDER,
          layerSettings: DEFAULT_LAYER_SETTINGS,
        },
        {
          showGuide: false,
          showHandles: false,
          showCheckerboard: false,
          florenceBoxes: null,
          highlightMask: null,
        }
      );
      return;
    }

    const pts = lassoPointsRef.current;
    renderIdComposition(canvas, inp.renderState, {
      showGuide: inp.showGuide,
      showHandles: inp.showHandles,
      showCheckerboard: true,
      florenceBoxes: inp.florenceBoxes,
      highlightMask: inp.highlightMask,
      lassoPoints: pts && pts.length >= 2 ? pts : null,
      skipLayerPolish,
    });
  }, []);

  const scheduleCanvasDraw = useCallback(
    (skipLayerPolish = false) => {
      pendingSkipPolishRef.current = skipLayerPolish;
      if (rafDrawRef.current !== null) return;
      rafDrawRef.current = requestAnimationFrame(() => {
        rafDrawRef.current = null;
        drawCanvasNow(pendingSkipPolishRef.current);
      });
    },
    [drawCanvasNow]
  );

  useEffect(() => {
    return () => {
      if (rafDrawRef.current !== null) {
        cancelAnimationFrame(rafDrawRef.current);
        rafDrawRef.current = null;
      }
    };
  }, []);

  const updateCursorOverlay = useCallback(
    (clientX, clientY, displayScale) => {
      lastCursorPosRef.current = { clientX, clientY, displayScale };
      const el = cursorElRef.current;
      if (!el) return;
      const diameter = Math.max(8, brushSize * displayScale);
      const x = clientX - diameter / 2;
      const y = clientY - diameter / 2;
      el.style.width = `${diameter}px`;
      el.style.height = `${diameter}px`;
      el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      el.style.opacity = '1';
    },
    [brushSize]
  );

  const hideCursorOverlay = useCallback(() => {
    lastCursorPosRef.current = null;
    if (cursorElRef.current) {
      cursorElRef.current.style.opacity = '0';
    }
  }, []);

  useEffect(() => {
    if (!showBrushCursor) {
      hideCursorOverlay();
      return;
    }
    const last = lastCursorPosRef.current;
    if (last) {
      updateCursorOverlay(last.clientX, last.clientY, last.displayScale);
    }
  }, [brushSize, showBrushCursor, updateCursorOverlay, hideCursorOverlay]);

  useEffect(() => {
    drawCanvasNow(false);
  }, [
    renderState,
    originalImg,
    isComparingOriginal,
    showGuide,
    showHandles,
    florenceBoxes,
    highlightMask,
    hasPhoto,
    drawCanvasNow,
  ]);

  const clientToCanvas = (clientX, clientY) => {
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const scaleX = renderState.width / rect.width;
    const scaleY = renderState.height / rect.height;
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
      displayScale: rect.width / renderState.width,
    };
  };

  const hitTestAttireCorner = (pt) => {
    if (!showHandles || !renderState.attireImg) return null;
    const corners = getAttireCorners(
      renderState.width,
      renderState.height,
      renderState.attireImg,
      renderState.attireTransform
    );
    if (!corners) return null;
    const hitRadius = Math.max(16, 34 / Math.max(1, viewportZoom * 0.75));
    for (const key of ['tl', 'tr', 'br', 'bl']) {
      if (Math.hypot(pt.x - corners[key].x, pt.y - corners[key].y) <= hitRadius) {
        return { key, corners };
      }
    }
    return null;
  };

  const hitTestAttireBody = (pt) => {
    if (!hasAttire || !renderState.attireImg) return false;
    const base = getAttireBaseSize(renderState.attireImg, renderState.width);
    const halfW = (base.w * renderState.attireTransform.scale) / 2;
    const halfH = (base.h * renderState.attireTransform.scale) / 2;
    const cx = renderState.width / 2 + renderState.attireTransform.x;
    const cy = renderState.height / 2 + renderState.attireTransform.y;
    const rad = (-renderState.attireTransform.rotation * Math.PI) / 180;
    const dx = pt.x - cx;
    const dy = pt.y - cy;
    const rx = dx * Math.cos(rad) - dy * Math.sin(rad);
    const ry = dx * Math.sin(rad) + dy * Math.cos(rad);
    return Math.abs(rx) <= halfW && Math.abs(ry) <= halfH;
  };

  const applyBrushAt = (fromCanvasPt, toCanvasPt, altKey = false) => {
    if (isHighlighting && highlightMask) {
      paintHighlightStroke(highlightMask, fromCanvasPt, toCanvasPt, brushSize / 2, altKey);
      scheduleCanvasDraw(false);
      return;
    }

    const {
      width,
      height,
      customerImg,
      customerMask,
      photoTransform,
      attireImg,
      attireMask,
      attireTransform,
    } = renderState;

    const brushRadiusCanvas = brushSize / 2;
    const isRestore = brushMode === BRUSH_MODES.RESTORE;
    const isErase =
      brushMode === BRUSH_MODES.ERASE ||
      brushMode === BRUSH_MODES.ERASE_CUSTOMER ||
      brushMode === BRUSH_MODES.ERASE_SUIT;
    if (!isRestore && !isErase) return;

    if (brushTargetLayer === 'customer' && customerImg && customerMask && !customerCfg.locked) {
      const base = getPhotoBaseSize(customerImg, width, height);
      const center = { x: width / 2 + photoTransform.x, y: height / 2 + photoTransform.y };
      const photoRot = photoTransform.rotation || 0;
      const p1 = canvasPointToLayerMask(
        fromCanvasPt.x,
        fromCanvasPt.y,
        center,
        base,
        photoTransform.scale,
        photoRot,
        customerMask
      );
      const p2 = canvasPointToLayerMask(
        toCanvasPt.x,
        toCanvasPt.y,
        center,
        base,
        photoTransform.scale,
        photoRot,
        customerMask
      );
      paintMaskStroke(
        customerMask,
        p1,
        p2,
        brushRadiusCanvas * p2.scaleFactor,
        isRestore ? 'restore' : 'erase',
        brushHardness
      );
      if (isErase) {
        paintMaskStroke(
          manualMasks?.customerErase,
          p1,
          p2,
          brushRadiusCanvas * p2.scaleFactor,
          'restore',
          brushHardness
        );
        paintMaskStroke(
          manualMasks?.customerRestore,
          p1,
          p2,
          brushRadiusCanvas * p2.scaleFactor,
          'erase',
          brushHardness
        );
      } else {
        paintMaskStroke(
          manualMasks?.customerRestore,
          p1,
          p2,
          brushRadiusCanvas * p2.scaleFactor,
          'restore',
          brushHardness
        );
        paintMaskStroke(
          manualMasks?.customerErase,
          p1,
          p2,
          brushRadiusCanvas * p2.scaleFactor,
          'erase',
          brushHardness
        );
      }
      invalidateLayerCache(customerImg);
    }

    if (brushTargetLayer === 'attire' && attireImg && attireMask && !attireCfg.locked) {
      const base = getAttireBaseSize(attireImg, width);
      const center = { x: width / 2 + attireTransform.x, y: height / 2 + attireTransform.y };
      const p1 = canvasPointToLayerMask(
        fromCanvasPt.x,
        fromCanvasPt.y,
        center,
        base,
        attireTransform.scale,
        attireTransform.rotation,
        attireMask
      );
      const p2 = canvasPointToLayerMask(
        toCanvasPt.x,
        toCanvasPt.y,
        center,
        base,
        attireTransform.scale,
        attireTransform.rotation,
        attireMask
      );
      paintMaskStroke(
        attireMask,
        p1,
        p2,
        brushRadiusCanvas * p2.scaleFactor,
        isRestore ? 'restore' : 'erase',
        brushHardness
      );
      if (isErase) {
        paintMaskStroke(
          manualMasks?.attireErase,
          p1,
          p2,
          brushRadiusCanvas * p2.scaleFactor,
          'restore',
          brushHardness
        );
        paintMaskStroke(
          manualMasks?.attireRestore,
          p1,
          p2,
          brushRadiusCanvas * p2.scaleFactor,
          'erase',
          brushHardness
        );
      } else {
        paintMaskStroke(
          manualMasks?.attireRestore,
          p1,
          p2,
          brushRadiusCanvas * p2.scaleFactor,
          'restore',
          brushHardness
        );
        paintMaskStroke(
          manualMasks?.attireErase,
          p1,
          p2,
          brushRadiusCanvas * p2.scaleFactor,
          'erase',
          brushHardness
        );
      }
      invalidateLayerCache(attireImg);
    }

    scheduleCanvasDraw(true);
  };

  const handleStagePointerDown = (e) => {
    if (!hasPhoto || isComparingOriginal) return;
    const isMiddle = e.button === 1;
    const clickedPasteboard = e.button === 0 && e.target === stageSlotRef.current;
    if (!isMiddle && !(e.button === 0 && isPanMode) && !clickedPasteboard) return;

    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    stagePanRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startPanX: camera.panX,
      startPanY: camera.panY,
    };
    setIsPanning(true);
  };

  const handleStagePointerMove = (e) => {
    const pan = stagePanRef.current;
    if (!pan) return;
    const dx = e.clientX - pan.startX;
    const dy = e.clientY - pan.startY;
    setCamera((prev) => {
      const clamped = clampCameraPan(pan.startPanX + dx, pan.startPanY + dy, prev.zoom);
      return { ...prev, panX: clamped.panX, panY: clamped.panY };
    });
  };

  const handleStagePointerUp = () => {
    if (!stagePanRef.current) return;
    stagePanRef.current = null;
    setIsPanning(false);
  };

  const handlePointerDown = (e) => {
    if (!hasPhoto || isComparingOriginal) return;

    // Middle mouse button OR Hand tool OR holding Spacebar => let stage pan handler handle freely
    if (e.button === 1 || (e.button === 0 && isPanMode)) {
      return;
    }

    if (e.button !== 0) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = clientToCanvas(e.clientX, e.clientY);

    if (isBrushing) {
      if (isBrushTargetLocked) return;
      onBeginBrushStroke();
      if (isLassoActive) {
        const pts = [pt];
        lassoPointsRef.current = pts;
        interactionRef.current = { type: 'lasso', points: pts, erase: e.altKey };
      } else {
        applyBrushAt(pt, pt, e.altKey);
        interactionRef.current = { type: isHighlighting ? 'highlight' : 'brush', lastPt: pt };
      }
      return;
    }

    const cornerHit = hitTestAttireCorner(pt);
    if (cornerHit) {
      const startDist = Math.max(
        20,
        Math.hypot(pt.x - cornerHit.corners.center.x, pt.y - cornerHit.corners.center.y)
      );
      interactionRef.current = {
        type: 'resize_attire',
        center: cornerHit.corners.center,
        startDist,
        startScale: renderState.attireTransform.scale,
        recordedUndo: false,
      };
      return;
    }

    const canDragAttire =
      hasAttire &&
      attireCfg.visible &&
      !attireCfg.locked &&
      (activeStep === 3 || activeLayerId === 'attire') &&
      activeLayerId !== 'customer';

    if (canDragAttire && hitTestAttireBody(pt)) {
      interactionRef.current = {
        type: 'drag_attire',
        startPt: pt,
        startTransform: { ...renderState.attireTransform },
        recordedUndo: false,
      };
      return;
    }

    if (customerCfg.visible && !customerCfg.locked) {
      interactionRef.current = {
        type: 'drag_photo',
        startPt: pt,
        startTransform: { ...renderState.photoTransform },
        recordedUndo: false,
      };
    }
  };

  const handlePointerMove = (e) => {
    if (!hasPhoto || stagePanRef.current) return;
    const active = interactionRef.current;

    const pt = clientToCanvas(e.clientX, e.clientY);

    if (showBrushCursor) {
      updateCursorOverlay(e.clientX, e.clientY, pt.displayScale);
    } else if (lastCursorPosRef.current) {
      hideCursorOverlay();
    }

    if (!active) return;

    if (active.type === 'lasso') {
      const last = active.points[active.points.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 3) {
        active.points.push(pt);
        lassoPointsRef.current = active.points;
        scheduleCanvasDraw(false);
      }
    } else if (active.type === 'highlight') {
      applyBrushAt(active.lastPt, pt, e.altKey);
      active.lastPt = pt;
    } else if (active.type === 'brush') {
      applyBrushAt(active.lastPt, pt);
      active.lastPt = pt;
    } else if (active.type === 'drag_photo') {
      if (!active.recordedUndo && Math.hypot(pt.x - active.startPt.x, pt.y - active.startPt.y) > 2) {
        active.recordedUndo = true;
        onBeginBrushStroke();
      }
      onPhotoTransformChange(
        {
          ...active.startTransform,
          x: Math.round(active.startTransform.x + (pt.x - active.startPt.x)),
          y: Math.round(active.startTransform.y + (pt.y - active.startPt.y)),
        },
        { skipUndo: true }
      );
    } else if (active.type === 'drag_attire') {
      if (!active.recordedUndo && Math.hypot(pt.x - active.startPt.x, pt.y - active.startPt.y) > 2) {
        active.recordedUndo = true;
        onBeginBrushStroke();
      }
      onAttireTransformChange(
        {
          ...active.startTransform,
          x: Math.round(active.startTransform.x + (pt.x - active.startPt.x)),
          y: Math.round(active.startTransform.y + (pt.y - active.startPt.y)),
        },
        { skipUndo: true }
      );
    } else if (active.type === 'resize_attire') {
      const curDist = Math.max(20, Math.hypot(pt.x - active.center.x, pt.y - active.center.y));
      if (!active.recordedUndo && Math.abs(curDist - active.startDist) > 2) {
        active.recordedUndo = true;
        onBeginBrushStroke();
      }
      const nextScale = Math.min(3.0, Math.max(0.5, active.startScale * (curDist / active.startDist)));
      onAttireTransformChange(
        {
          ...renderState.attireTransform,
          scale: Number(nextScale.toFixed(3)),
        },
        { skipUndo: true }
      );
    }
  };

  const handlePointerUp = () => {
    const active = interactionRef.current;
    interactionRef.current = null;
    if (active?.type === 'pan_viewport') {
      setIsPanning(false);
    } else if (active?.type === 'lasso') {
      if (highlightMask && active.points.length > 0) {
        paintHighlightPolygon(highlightMask, active.points, active.erase);
      }
      lassoPointsRef.current = [];
      drawCanvasNow(false);
      onHighlightMutated?.();
      requestAnimationFrame(() => promptInputRef.current?.focus());
    } else if (active?.type === 'highlight') {
      drawCanvasNow(false);
      onHighlightMutated?.();
      requestAnimationFrame(() => promptInputRef.current?.focus());
    } else if (active?.type === 'brush') {
      drawCanvasNow(false);
      onMaskMutated();
    }
  };

  const handleSubmitSpotPrompt = (promptText) => {
    if (!hasHighlight || highlightBusy) return;
    onCheckAndFixHighlight(promptText);
    setSpotPrompt('');
  };

  return (
    <main className="flex-1 bg-studio-stage flex flex-col items-center justify-between p-3.5 lg:p-4 gap-2.5 overflow-hidden relative select-none">
      {!hasPhoto ? (
        <div className="flex-1 w-full flex items-center justify-center">
        <div
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOverEmpty(true);
          }}
          onDragLeave={() => setIsDragOverEmpty(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOverEmpty(false);
            const file = e.dataTransfer.files?.[0];
            if (file && file.type.startsWith('image/')) onUploadFile(file);
          }}
          className={`w-full max-w-md aspect-square rounded-xl border border-dashed flex flex-col items-center justify-center p-8 text-center cursor-pointer transition-colors ${
            isDragOverEmpty
              ? 'border-blue-500 bg-blue-500/10'
              : 'border-zinc-700 bg-[#141418] hover:border-blue-500/70 hover:bg-[#17171d]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onUploadFile(file);
              e.target.value = '';
            }}
          />
          <div className="w-14 h-14 rounded-xl bg-zinc-800/90 border border-zinc-700/80 text-blue-400 flex items-center justify-center mb-4">
            <UploadCloud className="w-7 h-7" />
          </div>
          <h2 className="text-base font-semibold text-zinc-100">Drop Customer Selfie Here</h2>
          <p className="text-xs text-zinc-400 mt-1.5 max-w-xs leading-relaxed">
            Click anywhere in this box or drag a photo from your computer to start preparing an ID photo.
          </p>
          <span className="mt-5 inline-flex items-center px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors">
            Choose Photo
          </span>
        </div>
        </div>
      ) : (
        <div className="flex flex-col items-center justify-between w-full h-full min-h-0 gap-2.5">
          {/* Top Viewport Zoom & Pan Toolbar (Separate from ID Photo Scale) */}
          <div className="w-full max-w-3xl rounded-xl bg-[#141418]/95 border border-zinc-800 px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[11px] font-mono tabular-nums text-zinc-300 font-medium">
                {renderState.width} × {renderState.height} px
              </span>
              {activeLayerId === 'customer' && customerCfg.locked && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[10px] text-amber-300 font-medium">
                  <Lock className="w-2.5 h-2.5" /> Photo Locked
                </span>
              )}
              {activeLayerId === 'attire' && attireCfg.locked && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[10px] text-amber-300 font-medium">
                  <Lock className="w-2.5 h-2.5" /> Suit Locked
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {/* Auto-Center / Reset Default View Shortcut */}
              <button
                type="button"
                disabled={isFit}
                onClick={resetViewportZoom}
                title="Re-center & fit view to default (0)"
                aria-label="Center view"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border transition-colors disabled:opacity-35 disabled:pointer-events-none ${
                  !isFit
                    ? 'bg-blue-500/15 border-blue-500/40 text-blue-200 hover:bg-blue-500/25 hover:text-white'
                    : 'bg-[#0e0e11] border-zinc-800 text-zinc-400'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Center</span>
              </button>

              {/* Hand / Pan Toggle */}
              <button
                type="button"
                onClick={() => setIsHandTool((h) => !h)}
                title="Hand / Pan tool (or hold Spacebar / Middle-click to pan while zoomed in)"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                  isPanMode
                    ? 'bg-blue-600 border-blue-500 text-white shadow-sm'
                    : 'bg-[#0e0e11] border-zinc-800 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100'
                }`}
              >
                <Hand className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Pan</span>
              </button>

              {/* Viewport Zoom Stepper */}
              <div
                className="inline-flex items-center rounded-md border border-zinc-800 bg-[#0e0e11] overflow-hidden"
                title="Viewport zoom for detailed editing (Scroll wheel, +/-, or 0 to Fit — does not resize the ID photo)"
              >
                <button
                  type="button"
                  disabled={viewportZoom <= MIN_VIEWPORT_ZOOM}
                  onClick={() => zoomAtPoint((prev) => prev / 1.25)}
                  aria-label="Zoom out viewport"
                  title="Zoom out viewport (-)"
                  className="p-1.5 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30 disabled:pointer-events-none transition-colors"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={resetViewportZoom}
                  title="Reset viewport zoom to Fit (0)"
                  className={`px-2 py-1 text-[11px] font-mono tabular-nums font-semibold transition-colors ${
                    isFit
                      ? 'text-zinc-300 hover:text-zinc-100'
                      : 'text-blue-300 bg-blue-500/15 hover:bg-blue-500/25'
                  }`}
                >
                  {isFit ? 'Fit' : `${Math.round(viewportZoom * 100)}%`}
                </button>
                <button
                  type="button"
                  disabled={viewportZoom >= MAX_VIEWPORT_ZOOM}
                  onClick={() => zoomAtPoint((prev) => prev * 1.25)}
                  aria-label="Zoom in viewport"
                  title="Zoom in viewport (+)"
                  className="p-1.5 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30 disabled:pointer-events-none transition-colors"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Free-Pan & Cursor-Anchored Zoom Viewport Stage (Photoshop-style Overscroll) */}
          <div
            ref={stageSlotRef}
            onPointerDown={handleStagePointerDown}
            onPointerMove={handleStagePointerMove}
            onPointerUp={handleStagePointerUp}
            onPointerCancel={handleStagePointerUp}
            onAuxClick={(e) => {
              if (e.button === 1) e.preventDefault();
            }}
            className={`flex-1 w-full min-h-0 overflow-hidden relative flex items-center justify-center ${
              isPanMode
                ? isPanning
                  ? 'cursor-grabbing'
                  : 'cursor-grab'
                : 'cursor-default'
            }`}
          >
            <div
              className="relative shadow-[0_24px_64px_rgba(0,0,0,0.65)] rounded-md overflow-hidden ring-1 ring-white/10 bg-zinc-900 shrink-0 will-change-transform"
              style={{
                width: `${displayW}px`,
                height: `${displayH}px`,
                transform: `translate3d(${camera.panX}px, ${camera.panY}px, 0)`,
              }}
            >
              <canvas
                ref={canvasRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onPointerLeave={() => {
                  hideCursorOverlay();
                  handlePointerUp();
                }}
                onAuxClick={(e) => {
                  if (e.button === 1) e.preventDefault();
                }}
                className={`w-full h-full block touch-none ${
                  isPanMode
                    ? isPanning
                      ? 'cursor-grabbing'
                      : 'cursor-grab'
                    : isBrushTargetLocked
                    ? 'cursor-not-allowed'
                    : isLassoActive
                    ? 'cursor-crosshair'
                    : isBrushing
                    ? 'cursor-none'
                    : 'cursor-grab active:cursor-grabbing'
                }`}
              />
              {isComparingOriginal && (
                <div className="absolute top-3 left-3 pointer-events-none px-2.5 py-1 rounded-md bg-zinc-950/85 border border-zinc-700 text-zinc-100 text-[11px] font-semibold tracking-wide">
                  ORIGINAL SELFIE
                </div>
              )}
            </div>
          </div>

          {/* Unified Floating Spot-Fix & Prompt Bar */}
          {(isHighlighting || hasHighlight) && (
            <div className="w-full max-w-xl bg-[#18181d]/95 border border-fuchsia-500/40 backdrop-blur-md rounded-xl p-2.5 shadow-xl space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-fuchsia-300">
                    <Pencil className="w-3.5 h-3.5 text-fuchsia-400" />
                    <span>Spot Fix</span>
                  </span>

                  {isHighlighting && (
                    <div className="inline-flex items-center rounded-md border border-zinc-700 bg-zinc-900 p-0.5">
                      <button
                        type="button"
                        onClick={() => setHighlightTool('lasso')}
                        className={`px-2 py-0.5 rounded text-[11px] font-medium inline-flex items-center gap-1 transition-colors ${
                          highlightTool === 'lasso'
                            ? 'bg-fuchsia-600 text-white'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <Pencil className="w-3 h-3" />
                        <span>Pencil Lasso</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setHighlightTool('brush')}
                        className={`px-2 py-0.5 rounded text-[11px] font-medium inline-flex items-center gap-1 transition-colors ${
                          highlightTool === 'brush'
                            ? 'bg-fuchsia-600 text-white'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <Paintbrush className="w-3 h-3" />
                        <span>Brush</span>
                      </button>
                    </div>
                  )}

                  {onSpotEngineChange && (
                    <div className="inline-flex items-center rounded-md border border-zinc-700 bg-zinc-900 p-0.5">
                      <button
                        type="button"
                        onClick={() => onSpotEngineChange('local')}
                        className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                          spotEngine !== 'gemini'
                            ? 'bg-zinc-700 text-zinc-100'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        Local
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!hasGeminiKey) {
                            onOpenGeminiSettings?.();
                          } else {
                            onSpotEngineChange('gemini');
                          }
                        }}
                        title={
                          hasGeminiKey
                            ? 'Use Gemini AI Studio for generative spot fill inside the lasso'
                            : 'Configure Gemini API key to enable generative spot fill'
                        }
                        className={`px-2 py-0.5 rounded text-[11px] font-medium inline-flex items-center gap-1 transition-colors ${
                          spotEngine === 'gemini' && hasGeminiKey
                            ? 'bg-blue-600 text-white'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>Gemini</span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  {hasHighlight && (
                    <button
                      type="button"
                      disabled={highlightBusy}
                      onClick={() => {
                        setSpotPrompt('');
                        onClearHighlight();
                      }}
                      title="Clear spot highlight"
                      className="text-zinc-400 hover:text-rose-300 hover:bg-rose-500/10 px-2 py-1 rounded-md inline-flex items-center gap-1 transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Clear</span>
                    </button>
                  )}
                  {isHighlighting && onExitBrushMode && (
                    <button
                      type="button"
                      onClick={onExitBrushMode}
                      className="bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 px-2.5 py-1 rounded-md font-medium transition-colors"
                    >
                      Done
                    </button>
                  )}
                </div>
              </div>

              {hasHighlight && (
                <div className="space-y-1.5">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleSubmitSpotPrompt(spotPrompt);
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      ref={promptInputRef}
                      type="text"
                      disabled={highlightBusy}
                      value={spotPrompt}
                      onChange={(e) => setSpotPrompt(e.target.value)}
                      placeholder={
                        spotEngine === 'gemini' && hasGeminiKey
                          ? 'Tell Gemini 4 what to fix here (e.g. remove excess skin, blend shadow)...'
                          : 'Describe fix (e.g. remove excess skin, blend shadow, restore neck) or leave blank...'
                      }
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#111115] border border-zinc-700 text-zinc-100 placeholder:text-zinc-500 text-xs focus:outline-none focus:border-fuchsia-500"
                    />
                    <button
                      type="submit"
                      disabled={highlightBusy}
                      title={highlightBusy && spotBusyMessage ? spotBusyMessage : undefined}
                      className={`shrink-0 disabled:opacity-40 text-white font-semibold px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 transition-colors ${
                        spotEngine === 'gemini' && hasGeminiKey
                          ? 'bg-blue-600 hover:bg-blue-500'
                          : 'bg-fuchsia-600 hover:bg-fuchsia-500'
                      }`}
                    >
                      {spotPrompt.trim() ? (
                        <Send className="w-3.5 h-3.5" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {highlightBusy
                          ? spotEngine === 'gemini' && hasGeminiKey
                            ? 'Asking Gemini...'
                            : 'Fixing...'
                          : spotEngine === 'gemini' && hasGeminiKey
                          ? 'Gemini Fix'
                          : 'Fix Spot'}
                      </span>
                    </button>
                  </form>

                  <div className="flex flex-wrap items-center gap-1">
                    {SPOT_QUICK_CHIPS.map((chip) => (
                      <button
                        key={chip.label}
                        type="button"
                        disabled={highlightBusy}
                        onClick={() => handleSubmitSpotPrompt(chip.prompt)}
                        className="px-2 py-0.5 rounded-full bg-zinc-900 hover:bg-fuchsia-500/20 border border-zinc-700/80 hover:border-fuchsia-500/50 text-[11px] text-zinc-300 hover:text-fuchsia-200 disabled:opacity-40 transition-colors"
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Bottom Viewport HUD Bar */}
          <div className="flex flex-wrap items-center justify-center gap-2.5 px-3 py-1.5 rounded-lg bg-[#141418]/95 border border-zinc-800 text-xs text-zinc-400 shrink-0">
            {isPanMode ? (
              <span className="flex items-center gap-1.5 text-blue-300 font-medium">
                <Hand className="w-3.5 h-3.5 text-blue-400" />
                <span>Drag to pan zoomed view • Release Space or click Pan to edit</span>
              </span>
            ) : isHighlighting ? (
              <span className="flex items-center gap-1.5 text-fuchsia-300 font-medium">
                <Highlighter className="w-3.5 h-3.5 text-fuchsia-400" />
                <span>
                  {highlightTool === 'lasso'
                    ? 'Lasso problem area • Scroll to zoom • Space+Drag to pan'
                    : 'Paint area • [ / ] brush size • Scroll to zoom • Space+Drag to pan'}
                </span>
              </span>
            ) : isBrushing ? (
              <div className="flex items-center gap-2 text-rose-300 font-medium">
                {isBrushTargetLocked ? (
                  <>
                    <Lock className="w-3.5 h-3.5 text-amber-400" />
                    <span className="text-amber-300">
                      {brushTargetLayer === 'attire' ? 'Formal Attire' : 'Customer Photo'} layer is
                      locked — unlock in Layers or switch target
                    </span>
                  </>
                ) : (
                  <>
                    <Eraser
                      className={`w-3.5 h-3.5 ${
                        brushMode === BRUSH_MODES.RESTORE ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    />
                    <span>
                      <strong className="text-zinc-100">
                        {brushMode === BRUSH_MODES.RESTORE ? 'Restore' : 'Eraser'}
                      </strong>{' '}
                      on{' '}
                      <strong className="text-blue-300">
                        {brushTargetLayer === 'attire' ? 'Formal Attire' : 'Customer Photo'}
                      </strong>{' '}
                      • [ / ] size • Space+Drag pan
                    </span>
                  </>
                )}
                {onExitBrushMode && (
                  <button
                    type="button"
                    onClick={onExitBrushMode}
                    className="bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 px-2 py-0.5 rounded text-[11px] font-medium transition-colors"
                  >
                    Done
                  </button>
                )}
              </div>
            ) : (
              <>
                <span className="flex items-center gap-1.5">
                  <Move className="w-3.5 h-3.5 text-blue-400" />
                  <span>
                    {showHandles
                      ? 'Drag suit or corners to resize; drag face to position'
                      : 'Drag photo to center face'}
                  </span>
                </span>
                <div className="w-px h-3.5 bg-zinc-800 hidden sm:block" />
                <span className="hidden sm:flex items-center gap-1">
                  <ZoomIn className="w-3.5 h-3.5 text-blue-400" />
                  <span>Scroll to zoom view • Space+Drag pan</span>
                </span>
              </>
            )}
            {originalImg && (
              <>
                <div className="w-px h-3.5 bg-zinc-800" />
                <button
                  type="button"
                  onPointerDown={() => setIsComparingOriginal(true)}
                  onPointerUp={() => setIsComparingOriginal(false)}
                  onPointerLeave={() => setIsComparingOriginal(false)}
                  onPointerCancel={() => setIsComparingOriginal(false)}
                  onKeyDown={(e) => {
                    if (e.key === ' ' || e.key === 'Enter') {
                      e.preventDefault();
                      setIsComparingOriginal(true);
                    }
                  }}
                  onKeyUp={() => setIsComparingOriginal(false)}
                  onBlur={() => setIsComparingOriginal(false)}
                  onContextMenu={(e) => e.preventDefault()}
                  title="Press and hold to compare raw selfie vs. ready ID photo"
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors touch-none select-none ${
                    isComparingOriginal
                      ? 'bg-blue-600 text-white border-blue-500'
                      : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border-zinc-700'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{isComparingOriginal ? 'Showing Original' : 'Hold to Compare'}</span>
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {showBrushCursor && (
        <div
          ref={cursorElRef}
          className={`fixed pointer-events-none z-50 rounded-full border-2 will-change-transform ${
            isHighlighting
              ? 'border-fuchsia-400 bg-fuchsia-500/20'
              : 'border-white/90 ring-1 ring-black/60 bg-white/10'
          }`}
          style={{
            left: 0,
            top: 0,
            opacity: 0,
          }}
        />
      )}
    </main>
  );
}

export default memo(LiveCanvas);
