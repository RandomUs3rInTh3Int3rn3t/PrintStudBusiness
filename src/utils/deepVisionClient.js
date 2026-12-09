import { renderIdComposition } from './canvasRenderer';

let workerInstance = null;
let reqCounter = 0;
const pendingRequests = new Map();

function getWorker() {
  if (!workerInstance) {
    workerInstance = new Worker(new URL('../workers/visionAi.worker.js', import.meta.url), {
      type: 'module',
    });
    workerInstance.onmessage = (event) => {
      const data = event.data || {};
      const entry = pendingRequests.get(data.requestId);
      if (!entry) return;

      if (data.type === 'progress' || data.type === 'fallback') {
        entry.onProgress?.(data);
      } else if (data.type === 'result') {
        pendingRequests.delete(data.requestId);
        entry.resolve(data.result);
      } else if (data.type === 'error') {
        pendingRequests.delete(data.requestId);
        entry.reject(new Error(data.error || 'Vision AI error'));
      }
    };
    workerInstance.onerror = (err) => {
      for (const [, entry] of pendingRequests) {
        entry.reject(new Error(err?.message || 'Vision AI worker crashed (possible low memory).'));
      }
      pendingRequests.clear();
      workerInstance?.terminate();
      workerInstance = null;
    };
  }
  return workerInstance;
}

function sendWorkerRequest(type, payload, onProgress) {
  const worker = getWorker();
  const requestId = ++reqCounter;
  return new Promise((resolve, reject) => {
    pendingRequests.set(requestId, { resolve, reject, onProgress });
    worker.postMessage({ type, requestId, ...payload });
  });
}

/**
 * Render the current ID photo composition into a compact JPEG Blob (e.g. 448px max side)
 * for fast Florence-2 or SmolVLM inference with minimal RAM overhead.
 */
export async function renderCompactPreviewBlob(renderState, maxDim = 448) {
  const fullCanvas = document.createElement('canvas');
  renderIdComposition(fullCanvas, renderState, {
    showGuide: false,
    showHandles: false,
    showCheckerboard: false,
  });

  const scale = Math.min(1, maxDim / Math.max(fullCanvas.width, fullCanvas.height));
  const w = Math.max(64, Math.round(fullCanvas.width * scale));
  const h = Math.max(64, Math.round(fullCanvas.height * scale));

  const small = document.createElement('canvas');
  small.width = w;
  small.height = h;
  const ctx = small.getContext('2d');
  // Fill pure white behind transparent backgrounds so Vision AI sees clear contrast
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(fullCanvas, 0, 0, w, h);

  return new Promise((resolve, reject) => {
    small.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Failed to encode preview image.'))),
      'image/jpeg',
      0.9
    );
  });
}

let hardwareProfilePromise = null;

function formatRuntimeBadge(profile) {
  if (profile?.device === 'webgpu') {
    return profile.supportsFp16 ? 'WEBGPU • FP16' : 'WEBGPU • FP32';
  }
  return 'CPU • WASM';
}

async function detectMainThreadHardwareProfile() {
  const isCrossOriginIsolated = Boolean(typeof self !== 'undefined' && self.crossOriginIsolated);
  const logicalCores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;
  const wasmThreads = isCrossOriginIsolated ? Math.min(4, Math.max(1, logicalCores - 1)) : 1;

  let fallbackReason = null;

  if (typeof navigator !== 'undefined' && navigator.gpu) {
    try {
      const defaultAdapter = await navigator.gpu.requestAdapter();
      const adapter =
        defaultAdapter || (await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }));

      if (adapter) {
        const maxBufferSize = adapter.limits?.maxBufferSize || 0;
        const isLowMemAdapter = maxBufferSize > 0 && maxBufferSize < 512 * 1024 * 1024;
        const supportsFp16 = Boolean(defaultAdapter && defaultAdapter.features?.has('shader-f16'));

        if (maxBufferSize > 0 && maxBufferSize < 128 * 1024 * 1024) {
          fallbackReason = 'GPU maxBufferSize below 128 MB';
        } else {
          const profile = {
            device: 'webgpu',
            supportsFp16,
            maxBufferSize,
            isLowMemAdapter,
            isCrossOriginIsolated,
            wasmThreads,
            badge: 'WEBGPU • FP32',
            fallbackReason: null,
          };
          profile.badge = formatRuntimeBadge(profile);
          return profile;
        }
      }
    } catch {
      // Fall through to WASM
    }
  }

  const wasmProfile = {
    device: 'wasm',
    supportsFp16: false,
    maxBufferSize: 0,
    isLowMemAdapter: false,
    isCrossOriginIsolated,
    wasmThreads,
    badge: 'CPU • WASM',
    fallbackReason,
  };
  wasmProfile.badge = formatRuntimeBadge(wasmProfile);
  return wasmProfile;
}

/**
 * Probe the current hardware profile (WebGPU FP16/FP32 or CPU WASM) without spawning the
 * Transformers.js worker or loading models until Deep Vision AI is actually invoked.
 */
export async function probeDeepVisionHardware() {
  if (!hardwareProfilePromise) {
    hardwareProfilePromise = detectMainThreadHardwareProfile().catch((err) => {
      hardwareProfilePromise = null;
      throw err;
    });
  }
  const profile = await hardwareProfilePromise;
  return { profile };
}

/**
 * 1. Florence-2 Spatial Pinpointer:
 * Detects exact bounding boxes for face, neck, shirt collar, suit jacket, tie, and hair.
 */
export async function runFlorencePinpointOnState(renderState, onProgress) {
  const imageBlob = await renderCompactPreviewBlob(renderState, 512);
  return sendWorkerRequest('pinpoint', { imageBlob }, onProgress);
}

function computeBoxIou(a, b) {
  const ix1 = Math.max(a.x1, b.x1);
  const iy1 = Math.max(a.y1, b.y1);
  const ix2 = Math.min(a.x2, b.x2);
  const iy2 = Math.min(a.y2, b.y2);
  if (ix2 <= ix1 || iy2 <= iy1) return 0;
  const inter = (ix2 - ix1) * (iy2 - iy1);
  const areaA = (a.x2 - a.x1) * (a.y2 - a.y1);
  const areaB = (b.x2 - b.x1) * (b.y2 - b.y1);
  return inter / Math.max(1e-6, areaA + areaB - inter);
}

/**
 * Filter out bogus full-frame Florence-2 grounding boxes (e.g. a second `face` box
 * spanning the entire image) and keep at most one tight `face`, `suit`, and `tie` box.
 */
export function filterValidFlorenceBoxes(boxes) {
  if (!Array.isArray(boxes) || boxes.length === 0) return [];

  const valid = boxes.filter((box) => {
    if (!box || box.x2 <= box.x1 || box.y2 <= box.y1) return false;
    const w = box.x2 - box.x1;
    const h = box.y2 - box.y1;
    const area = w * h;
    if (box.label.includes('face') && (area > 0.55 || w > 0.72)) {
      return false;
    }
    return true;
  });

  // Sort smaller-first so tight boxes win over loose duplicates
  const sorted = [...valid].sort((a, b) => {
    const areaA = (a.x2 - a.x1) * (a.y2 - a.y1);
    const areaB = (b.x2 - b.x1) * (b.y2 - b.y1);
    return areaA - areaB;
  });

  const isFace = (b) => b.label.includes('face');
  const isSuit = (b) => b.label.includes('suit') || b.label.includes('jacket') || b.label.includes('coat');
  const isTie = (b) => b.label.includes('tie');

  // Keep tightest valid face & tie, and largest valid suit box
  const validFaces = sorted.filter(isFace);
  const chosenFace =
    validFaces.find((b) => (b.x2 - b.x1) * (b.y2 - b.y1) >= 0.03) || validFaces[0] || null;
  const validSuits = sorted.filter(isSuit);
  const chosenSuit = validSuits.length > 0 ? validSuits[validSuits.length - 1] : null;
  const chosenTie = sorted.find(isTie) || null;

  const deduped = [];
  if (chosenFace) deduped.push(chosenFace);
  if (chosenSuit) deduped.push(chosenSuit);
  if (chosenTie) deduped.push(chosenTie);

  for (const box of sorted) {
    if (isFace(box) || isSuit(box) || isTie(box)) continue;
    const duplicate = deduped.some(
      (existing) => existing.label === box.label && computeBoxIou(existing, box) > 0.55
    );
    if (!duplicate) {
      deduped.push(box);
    }
  }
  return deduped;
}

/**
 * Convert Florence-2's pinpointed face, tie, suit & collar boxes into actionable
 * alignment refinements and stray-collar detection.
 */
export function computeFlorenceRefinement(boxes, renderState) {
  const filteredBoxes = filterValidFlorenceBoxes(boxes);
  if (filteredBoxes.length === 0 || !renderState.attireImg) {
    return {
      attireAdjustment: null,
      strayCollarDetected: false,
      strayCollarBoxes: [],
      filteredBoxes,
      notes: [],
    };
  }

  const faceCandidates = filteredBoxes.filter((b) => b.label.includes('face'));
  const faceBox =
    faceCandidates.find((b) => (b.x2 - b.x1) * (b.y2 - b.y1) >= 0.03) || faceCandidates[0] || null;
  const suitBox = filteredBoxes.find(
    (b) => b.label.includes('suit') || b.label.includes('jacket') || b.label.includes('coat')
  );
  const tieBox = filteredBoxes.find((b) => b.label.includes('tie'));
  const collarBoxes = filteredBoxes.filter(
    (b) => b.label.includes('collar') || b.label.includes('shirt')
  );

  const notes = [];
  let strayCollarDetected = false;
  let strayCollarBoxes = [];
  let attireAdjustment = null;

  if (faceBox && (tieBox || suitBox)) {
    const faceCx = ((faceBox.x1 + faceBox.x2) / 2) * renderState.width;
    const anchorBox = tieBox || suitBox;
    const anchorCx = ((anchorBox.x1 + anchorBox.x2) / 2) * renderState.width;
    const deltaX = Math.round(faceCx - anchorCx);

    let nudgeX = 0;
    let nudgeY = 0;

    if (Math.abs(deltaX) > 14 && Math.abs(deltaX) < 160) {
      nudgeX = Math.max(-28, Math.min(28, Math.round(deltaX * 0.5)));
      notes.push(`Florence-2 centered suit collar (${nudgeX > 0 ? '+' : ''}${nudgeX}px)`);
    }

    if (suitBox) {
      const faceBottomY = faceBox.y2 * renderState.height;
      const suitTopY = suitBox.y1 * renderState.height;
      const gapY = suitTopY - faceBottomY;

      if (gapY > renderState.height * 0.055) {
        nudgeY = -Math.min(70, Math.round((gapY - renderState.height * 0.03) * 0.75));
        notes.push(`Florence-2 raised suit collar (${nudgeY}px)`);
      } else if (gapY < -renderState.height * 0.14) {
        nudgeY = Math.min(45, Math.round((-gapY - renderState.height * 0.1) * 0.6));
        notes.push(`Florence-2 lowered suit collar (+${nudgeY}px)`);
      }
    }

    if (nudgeX !== 0 || nudgeY !== 0) {
      attireAdjustment = {
        x: renderState.attireTransform.x + nudgeX,
        y: renderState.attireTransform.y + nudgeY,
      };
    }
  }

  // Flag stray collar boxes only when they genuinely peek OUTSIDE the suit jacket bounds
  if (collarBoxes.length > 0 && suitBox) {
    strayCollarBoxes = collarBoxes.filter(
      (box) =>
        box.y1 < suitBox.y1 - 0.012 ||
        box.x1 < suitBox.x1 - 0.015 ||
        box.x2 > suitBox.x2 + 0.015
    );
    if (strayCollarBoxes.length > 0) {
      strayCollarDetected = true;
      notes.push('Florence-2 pinpointed stray shirt/collar outside suit');
    }
  }

  return { attireAdjustment, strayCollarDetected, strayCollarBoxes, filteredBoxes, notes };
}

/**
 * 2. SmolVLM-256M Visual Pass/Fail Checker:
 * Visually inspects the rendered ID photo and returns a PASS / NEEDS_FIX verdict + critique.
 */
export async function runSmolVlmCheckOnState(renderState, onProgress) {
  const imageBlob = await renderCompactPreviewBlob(renderState, 384);
  return sendWorkerRequest('visual_check', { imageBlob }, onProgress);
}

/**
 * 3. SmolVLM-256M Zoomed Spot Check:
 * Crops tightly around a user's free-form highlight (with surrounding context) and asks
 * SmolVLM to inspect just that spot at higher effective resolution.
 */
export async function runSmolVlmSpotCheckOnHighlight(renderState, normBox, onProgress) {
  const fullCanvas = document.createElement('canvas');
  renderIdComposition(fullCanvas, renderState, {
    showGuide: false,
    showHandles: false,
    showCheckerboard: false,
    florenceBoxes: null,
    highlightMask: null,
  });

  const fw = fullCanvas.width;
  const fh = fullCanvas.height;
  const bx1 = (normBox?.x1 ?? 0.25) * fw;
  const by1 = (normBox?.y1 ?? 0.25) * fh;
  const bx2 = (normBox?.x2 ?? 0.75) * fw;
  const by2 = (normBox?.y2 ?? 0.75) * fh;

  const cx = (bx1 + bx2) / 2;
  const cy = (by1 + by2) / 2;
  const halfSide = Math.max(
    Math.round(Math.max(fw, fh) * 0.22),
    Math.round(Math.max(bx2 - bx1, by2 - by1) * 0.85)
  );

  const cropX = Math.max(0, Math.min(fw - 128, Math.round(cx - halfSide)));
  const cropY = Math.max(0, Math.min(fh - 128, Math.round(cy - halfSide)));
  const cropW = Math.min(fw - cropX, halfSide * 2);
  const cropH = Math.min(fh - cropY, halfSide * 2);

  const outSize = 384;
  const small = document.createElement('canvas');
  small.width = outSize;
  small.height = Math.max(128, Math.round((cropH / Math.max(1, cropW)) * outSize));
  const ctx = small.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, small.width, small.height);
  ctx.drawImage(fullCanvas, cropX, cropY, cropW, cropH, 0, 0, small.width, small.height);

  // Subtle dashed guide showing exact highlighted ROI inside the zoomed crop
  const relX = ((bx1 - cropX) / Math.max(1, cropW)) * small.width;
  const relY = ((by1 - cropY) / Math.max(1, cropH)) * small.height;
  const relW = ((bx2 - bx1) / Math.max(1, cropW)) * small.width;
  const relH = ((by2 - by1) / Math.max(1, cropH)) * small.height;
  ctx.save();
  ctx.strokeStyle = 'rgba(236, 72, 153, 0.75)';
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 4]);
  ctx.strokeRect(relX, relY, relW, relH);
  ctx.restore();

  const imageBlob = await new Promise((resolve, reject) => {
    small.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Failed to encode spot crop.'))),
      'image/jpeg',
      0.92
    );
  });

  return sendWorkerRequest('spot_check', { imageBlob }, onProgress);
}

/**
 * Explicitly dispose any loaded Transformers.js model to free GPU/RAM on low-RAM laptops.
 */
export async function unloadDeepVisionModels() {
  if (!workerInstance) return;
  try {
    await sendWorkerRequest('unload', {}, null);
  } catch {
    // Fallback terminate
    workerInstance?.terminate();
    workerInstance = null;
  }
}
