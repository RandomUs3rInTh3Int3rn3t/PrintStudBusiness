/**
 * Shared HTML5 2D Canvas compositing, masking, hit-testing, and high-res PNG export engine.
 * Works directly in export coordinate space (1200x1200 or 1050x1350) so live preview
 * and downloaded PNG are 100% pixel-identical.
 */

const MAX_MASK_DIM = 1600;

export const DEFAULT_LAYER_ORDER = ['background', 'customer', 'attire', 'retouch'];

export const DEFAULT_LAYER_SETTINGS = {
  background: { visible: true, opacity: 100, locked: true },
  customer: {
    visible: true,
    opacity: 100,
    locked: false,
    sharpen: 0,
    edgeSmooth: 0,
    edgeTrim: 0,
  },
  attire: {
    visible: true,
    opacity: 100,
    locked: false,
    sharpen: 0,
    edgeSmooth: 0,
    edgeTrim: 0,
  },
  retouch: { visible: true, opacity: 100, locked: false },
};

export function markCanvasDirty(canvas, hasContent = true) {
  if (!canvas) return;
  canvas.__snapClone = null;
  canvas.__hasContent = hasContent;
}

export function createMaskCanvas(image) {
  const natW = image.naturalWidth || image.width || 800;
  const natH = image.naturalHeight || image.height || 800;
  const scale = Math.min(1, MAX_MASK_DIM / Math.max(natW, natH));
  const w = Math.max(1, Math.round(natW * scale));
  const h = Math.max(1, Math.round(natH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  markCanvasDirty(canvas, true);
  return canvas;
}

export function cloneMaskCanvas(maskCanvas) {
  if (!maskCanvas) return null;
  const copy = document.createElement('canvas');
  copy.width = maskCanvas.width;
  copy.height = maskCanvas.height;
  copy.getContext('2d').drawImage(maskCanvas, 0, 0);
  copy.__hasContent = maskCanvas.__hasContent !== false;
  copy.__snapClone = null;
  return copy;
}

export function snapshotCanvasForHistory(canvas, { skipIfEmpty = false } = {}) {
  if (!canvas) return null;
  if (skipIfEmpty && canvas.__hasContent === false) {
    return null;
  }
  if (!canvas.__snapClone) {
    const snap = cloneMaskCanvas(canvas);
    snap.__hasContent = canvas.__hasContent !== false;
    canvas.__snapClone = snap;
  }
  return canvas.__snapClone;
}

export function restoreLiveCanvasFromHistory(snapCanvas) {
  if (!snapCanvas) return null;
  const live = cloneMaskCanvas(snapCanvas);
  live.__hasContent = snapCanvas.__hasContent !== false;
  live.__snapClone = snapCanvas;
  return live;
}

export function resetMaskCanvas(maskCanvas) {
  if (!maskCanvas) return;
  const ctx = maskCanvas.getContext('2d');
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, maskCanvas.width, maskCanvas.height);
  markCanvasDirty(maskCanvas, true);
}

export function createEmptyMaskCanvas(maskCanvasOrDims) {
  const w = maskCanvasOrDims?.width;
  const h = maskCanvasOrDims?.height;
  if (!w || !h) return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d', { willReadFrequently: true });
  markCanvasDirty(canvas, false);
  return canvas;
}

export function clearMaskCanvas(maskCanvas) {
  if (!maskCanvas) return;
  const ctx = maskCanvas.getContext('2d');
  ctx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
  markCanvasDirty(maskCanvas, false);
}

export function hasMaskStrokes(maskCanvas) {
  if (!maskCanvas || maskCanvas.__hasContent === false) return false;
  const w = maskCanvas.width;
  const h = maskCanvas.height;
  if (!w || !h) return false;
  const { data } = maskCanvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h);
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      if (data[(y * w + x) * 4 + 3] > 20) {
        return true;
      }
    }
  }
  return false;
}

export function applyManualMaskOverrides(targetMask, manualEraseMask, manualRestoreMask) {
  if (!targetMask) return;
  const ctx = targetMask.getContext('2d');
  let didMutate = false;
  if (manualEraseMask && manualEraseMask.__hasContent !== false) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(manualEraseMask, 0, 0, targetMask.width, targetMask.height);
    ctx.restore();
    didMutate = true;
  }
  if (manualRestoreMask && manualRestoreMask.__hasContent !== false) {
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(manualRestoreMask, 0, 0, targetMask.width, targetMask.height);
    ctx.restore();
    didMutate = true;
  }
  if (didMutate) {
    markCanvasDirty(targetMask, true);
  }
}

export function createHighlightCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d', { willReadFrequently: true });
  markCanvasDirty(canvas, false);
  return canvas;
}

export function clearHighlightCanvas(highlightCanvas) {
  if (!highlightCanvas) return;
  const ctx = highlightCanvas.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, highlightCanvas.width, highlightCanvas.height);
  markCanvasDirty(highlightCanvas, false);
}

export function paintHighlightStroke(highlightCanvas, fromPt, toPt, radiusInCanvasPx, erase = false) {
  if (!highlightCanvas) return;
  const ctx = highlightCanvas.getContext('2d', { willReadFrequently: true });
  const diameter = Math.max(6, radiusInCanvasPx * 2);

  ctx.save();
  ctx.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
  ctx.strokeStyle = '#ec4899';
  ctx.fillStyle = '#ec4899';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = diameter;

  if (Math.hypot(toPt.x - fromPt.x, toPt.y - fromPt.y) < 0.5) {
    ctx.beginPath();
    ctx.arc(toPt.x, toPt.y, diameter / 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(fromPt.x, fromPt.y);
    ctx.lineTo(toPt.x, toPt.y);
    ctx.stroke();
  }
  ctx.restore();
  markCanvasDirty(highlightCanvas, true);
}

export function paintHighlightPolygon(highlightCanvas, points, erase = false) {
  if (!highlightCanvas || !Array.isArray(points) || points.length === 0) return;
  const ctx = highlightCanvas.getContext('2d', { willReadFrequently: true });
  ctx.save();
  ctx.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
  ctx.fillStyle = '#ec4899';
  ctx.strokeStyle = '#ec4899';
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (points.length < 3) {
    ctx.beginPath();
    ctx.arc(points[0].x, points[0].y, 12, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) {
      ctx.lineTo(points[i].x, points[i].y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
  markCanvasDirty(highlightCanvas, true);
}

export function getHighlightBounds(highlightCanvas) {
  if (!highlightCanvas || highlightCanvas.__hasContent === false) return { hasHighlight: false };
  const w = highlightCanvas.width;
  const h = highlightCanvas.height;
  const { data } = highlightCanvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h);

  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  let pixelCount = 0;

  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      if (data[(y * w + x) * 4 + 3] > 30) {
        pixelCount++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (pixelCount === 0 || maxX < minX || maxY < minY) {
    highlightCanvas.__hasContent = false;
    return { hasHighlight: false };
  }

  return {
    hasHighlight: true,
    minX,
    minY,
    maxX,
    maxY,
    pixelCount,
    normBox: {
      x1: Math.max(0, minX / w),
      y1: Math.max(0, minY / h),
      x2: Math.min(1, (maxX + 2) / w),
      y2: Math.min(1, (maxY + 2) / h),
    },
  };
}

export function getPhotoBaseSize(image, canvasW, canvasH) {
  const iw = image.naturalWidth || image.width;
  const ih = image.naturalHeight || image.height;
  const scale = Math.max(canvasW / iw, canvasH / ih);
  return { w: iw * scale, h: ih * scale };
}

export function getAttireBaseSize(image, canvasW) {
  const iw = image.naturalWidth || image.width;
  const ih = image.naturalHeight || image.height;
  const targetW = canvasW * 0.88;
  const ratio = targetW / iw;
  return { w: targetW, h: ih * ratio };
}

/**
 * Uniformly reprojects photoTransform and attireTransform when switching crop ratios
 * (e.g. Square 1200x1200 <-> Passport 1050x1350) so the face, neck, masks, and suit
 * scale and position together as one rigidly locked composition with zero relative drift.
 */
export function reprojectTransformsForCropRatio({
  oldW,
  oldH,
  newW,
  newH,
  customerImg,
  attireImg,
  photoTransform,
  attireTransform,
}) {
  if (!oldW || !oldH || !newW || !newH || (oldW === newW && oldH === newH)) {
    return { photoTransform, attireTransform };
  }

  // Uniform height-anchored scale keeps headroom + suit bottom edge aligned and is an exact inverse on round-trip
  const k = newH / oldH;

  let nextPhotoTransform = photoTransform;
  if (photoTransform) {
    let photoBaseRatio = 1;
    if (customerImg) {
      const oldBase = getPhotoBaseSize(customerImg, oldW, oldH);
      const newBase = getPhotoBaseSize(customerImg, newW, newH);
      if (oldBase.w > 0 && newBase.w > 0) {
        photoBaseRatio = oldBase.w / newBase.w;
      }
    }
    nextPhotoTransform = {
      ...photoTransform,
      scale: Number((photoTransform.scale * k * photoBaseRatio).toFixed(4)),
      x: Number((photoTransform.x * k).toFixed(2)),
      y: Number((photoTransform.y * k).toFixed(2)),
    };
  }

  let nextAttireTransform = attireTransform;
  if (attireTransform) {
    let attireBaseRatio = oldW / newW;
    if (attireImg) {
      const oldBase = getAttireBaseSize(attireImg, oldW);
      const newBase = getAttireBaseSize(attireImg, newW);
      if (oldBase.w > 0 && newBase.w > 0) {
        attireBaseRatio = oldBase.w / newBase.w;
      }
    }
    nextAttireTransform = {
      ...attireTransform,
      scale: Number((attireTransform.scale * k * attireBaseRatio).toFixed(4)),
      x: Number((attireTransform.x * k).toFixed(2)),
      y: Number((attireTransform.y * k).toFixed(2)),
    };
  }

  return {
    photoTransform: nextPhotoTransform,
    attireTransform: nextAttireTransform,
  };
}

/**
 * Uniformly reprojects a canvas-space overlay (generative retouch patch or highlight mask)
 * into a new crop ratio canvas so every patched pixel stays locked to the face & collar.
 */
export function reprojectCanvasForCropRatio(srcCanvas, oldW, oldH, newW, newH) {
  if (!srcCanvas || !oldW || !oldH || !newW || !newH) return null;
  const k = newH / oldH;
  const out = document.createElement('canvas');
  out.width = newW;
  out.height = newH;
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const drawW = oldW * k;
  const drawH = oldH * k;
  ctx.drawImage(srcCanvas, (newW - drawW) / 2, (newH - drawH) / 2, drawW, drawH);
  markCanvasDirty(out, srcCanvas.__hasContent !== false);
  return out;
}

export function canvasPointToLayerMask(cx, cy, layerCenter, baseSize, scale, rotationDeg, maskCanvas) {
  const dx = cx - layerCenter.x;
  const dy = cy - layerCenter.y;
  const rad = (-rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const rx = dx * cos - dy * sin;
  const ry = dx * sin + dy * cos;

  const drawW = baseSize.w * scale;
  const drawH = baseSize.h * scale;

  const normX = rx / drawW + 0.5;
  const normY = ry / drawH + 0.5;

  return {
    mx: normX * maskCanvas.width,
    my: normY * maskCanvas.height,
    scaleFactor: maskCanvas.width / drawW,
  };
}

export function paintMaskStroke(maskCanvas, fromPt, toPt, radiusInMaskPx, action, hardness = 50) {
  if (!maskCanvas) return;
  const ctx = maskCanvas.getContext('2d');
  const r = Math.max(2, radiusInMaskPx);
  const clampedHardness = Math.max(0, Math.min(100, Number(hardness) || 0));
  const innerRatio = 0.05 + (clampedHardness / 100) * 0.9; // 0.05 (ultra soft) -> 0.95 (crisp hard edge)

  ctx.save();
  ctx.globalCompositeOperation = action === 'erase' ? 'destination-out' : 'source-over';

  const dist = Math.hypot(toPt.mx - fromPt.mx, toPt.my - fromPt.my);
  const step = Math.max(1.5, r * 0.25);
  const steps = Math.max(1, Math.ceil(dist / step));

  for (let i = 0; i <= steps; i++) {
    const t = steps === 0 ? 1 : i / steps;
    const x = fromPt.mx + (toPt.mx - fromPt.mx) * t;
    const y = fromPt.my + (toPt.my - fromPt.my) * t;

    const grad = ctx.createRadialGradient(x, y, r * innerRatio, x, y, r);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
  markCanvasDirty(maskCanvas, true);
}

export function getAttireCorners(canvasW, canvasH, attireImg, attireTransform) {
  if (!attireImg) return null;
  const base = getAttireBaseSize(attireImg, canvasW);
  const halfW = (base.w * attireTransform.scale) / 2;
  const halfH = (base.h * attireTransform.scale) / 2;
  const cx = canvasW / 2 + attireTransform.x;
  const cy = canvasH / 2 + attireTransform.y;
  const rad = (attireTransform.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const transformPt = (lx, ly) => ({
    x: cx + lx * cos - ly * sin,
    y: cy + lx * sin + ly * cos,
  });

  return {
    center: { x: cx, y: cy },
    tl: transformPt(-halfW, -halfH),
    tr: transformPt(halfW, -halfH),
    br: transformPt(halfW, halfH),
    bl: transformPt(-halfW, halfH),
    halfW,
    halfH,
  };
}

const processedLayerCache = new WeakMap();

export function invalidateLayerCache(image) {
  if (image) processedLayerCache.delete(image);
}

let sharedBlurPadCanvas = null;

/**
 * Draws a 1-px border-clamped padded copy of `srcCanvas` so Gaussian blur on the alpha
 * channel never artificially fades the outer frame boundaries (e.g. bottom of a suit).
 */
function createEdgeClampedBlurCanvas(srcCanvas, blurPx) {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const pad = Math.max(8, Math.ceil(blurPx * 3) + 2);
  const pw = w + pad * 2;
  const ph = h + pad * 2;

  if (!sharedBlurPadCanvas) {
    sharedBlurPadCanvas = document.createElement('canvas');
  }
  const padded = sharedBlurPadCanvas;
  if (padded.width !== pw || padded.height !== ph) {
    padded.width = pw;
    padded.height = ph;
  }
  const pctx = padded.getContext('2d');
  pctx.clearRect(0, 0, pw, ph);

  // Center image
  pctx.drawImage(srcCanvas, pad, pad);
  // Extend 4 borders outward
  pctx.drawImage(srcCanvas, 0, 0, w, 1, pad, 0, w, pad);
  pctx.drawImage(srcCanvas, 0, h - 1, w, 1, pad, pad + h, w, pad);
  pctx.drawImage(srcCanvas, 0, 0, 1, h, 0, pad, pad, h);
  pctx.drawImage(srcCanvas, w - 1, 0, 1, h, pad + w, pad, pad, h);
  // Extend 4 corners
  pctx.drawImage(srcCanvas, 0, 0, 1, 1, 0, 0, pad, pad);
  pctx.drawImage(srcCanvas, w - 1, 0, 1, 1, pad + w, 0, pad, pad);
  pctx.drawImage(srcCanvas, 0, h - 1, 1, 1, 0, pad + h, pad, pad);
  pctx.drawImage(srcCanvas, w - 1, h - 1, 1, 1, pad + w, pad + h, pad, pad);

  const blurred = document.createElement('canvas');
  blurred.width = w;
  blurred.height = h;
  const bctx = blurred.getContext('2d', { willReadFrequently: true });
  bctx.filter = `blur(${blurPx.toFixed(2)}px)`;
  bctx.drawImage(padded, -pad, -pad);
  bctx.filter = 'none';
  return blurred;
}

/**
 * Pure pixel-level Unsharp Mask (RGB only, preserves alpha) exported for direct verification.
 */
export function applyUnsharpMaskPixels(origData, blurData, sharpenPct) {
  const amount = Math.max(0, Math.min(100, Number(sharpenPct) || 0)) * 0.0165;
  if (amount <= 0) return;
  const len = origData.length;
  for (let i = 0; i < len; i += 4) {
    if (origData[i + 3] <= 2) continue;

    const r0 = origData[i];
    const dr = r0 - blurData[i];
    if (dr > 3 || dr < -3) {
      const vr = r0 + dr * amount;
      origData[i] = vr < 0 ? 0 : vr > 255 ? 255 : Math.round(vr);
    }

    const g0 = origData[i + 1];
    const dg = g0 - blurData[i + 1];
    if (dg > 3 || dg < -3) {
      const vg = g0 + dg * amount;
      origData[i + 1] = vg < 0 ? 0 : vg > 255 ? 255 : Math.round(vg);
    }

    const b0 = origData[i + 2];
    const db = b0 - blurData[i + 2];
    if (db > 3 || db < -3) {
      const vb = b0 + db * amount;
      origData[i + 2] = vb < 0 ? 0 : vb > 255 ? 255 : Math.round(vb);
    }
  }
}

/**
 * Pure pixel-level Alpha Choke / Trim ramp (pulls semi-transparent edge inward to remove halos).
 */
export function applyAlphaTrimPixels(alphaData, trimPx) {
  const trim = Math.max(0, Math.min(3, Number(trimPx) || 0));
  if (trim <= 0) return;
  const shift = Math.min(0.68, 0.2 + trim * 0.15) * 255;
  const invRange = 255 / Math.max(1, 255 - shift);
  const len = alphaData.length;
  for (let i = 3; i < len; i += 4) {
    const a = alphaData[i];
    if (a <= shift) {
      alphaData[i] = 0;
    } else if (a < 255) {
      const next = (a - shift) * invRange;
      alphaData[i] = next > 255 ? 255 : Math.round(next);
    }
  }
}

function getRefinedLayerCanvas(image, maskCanvas, filterStr, polish, maskVersion) {
  const sw = maskCanvas ? maskCanvas.width : image.naturalWidth || image.width;
  const sh = maskCanvas ? maskCanvas.height : image.naturalHeight || image.height;
  const sharpen = Math.max(0, Math.min(100, Number(polish?.sharpen) || 0));
  const edgeSmooth = Math.max(0, Math.min(4, Number(polish?.edgeSmooth) || 0));
  const edgeTrim = Math.max(0, Math.min(3, Number(polish?.edgeTrim) || 0));
  const hasPolish = sharpen > 0 || edgeSmooth > 0 || edgeTrim > 0;

  if (!hasPolish) return null;

  const cacheKey = `${sw}x${sh}|${filterStr || ''}|${sharpen}|${edgeSmooth}|${edgeTrim}|${
    maskCanvas ? maskVersion ?? 0 : 'nomask'
  }`;
  const cached = processedLayerCache.get(image);
  if (cached && cached.key === cacheKey) {
    return cached.canvas;
  }

  // 1. Render base RGB + combined alpha mask
  const work = document.createElement('canvas');
  work.width = sw;
  work.height = sh;
  const wctx = work.getContext('2d', { willReadFrequently: true });

  wctx.save();
  wctx.filter = filterStr || 'none';
  wctx.drawImage(image, 0, 0, sw, sh);
  wctx.restore();

  if (maskCanvas) {
    wctx.save();
    wctx.globalCompositeOperation = 'destination-in';
    wctx.drawImage(maskCanvas, 0, 0, sw, sh);
    wctx.restore();
  }

  // 2. Photographic Unsharp Mask on RGB channels (leaves alpha untouched)
  if (sharpen > 0) {
    const blurCanvas = createEdgeClampedBlurCanvas(work, 1.25);
    const origImgData = wctx.getImageData(0, 0, sw, sh);
    const blurImgData = blurCanvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, sw, sh);
    applyUnsharpMaskPixels(origImgData.data, blurImgData.data, sharpen);
    wctx.putImageData(origImgData, 0, 0);
  }

  // 3. Alpha-only Edge Trim (Choke/Defringe) & Edge Smooth (Feather) — never blurs face/suit RGB!
  if (edgeTrim > 0 || edgeSmooth > 0) {
    let alphaSource = work;

    if (edgeTrim > 0) {
      const trimBlurred = createEdgeClampedBlurCanvas(alphaSource, Math.max(0.6, edgeTrim * 0.9));
      const tctx = trimBlurred.getContext('2d', { willReadFrequently: true });
      const tImg = tctx.getImageData(0, 0, sw, sh);
      applyAlphaTrimPixels(tImg.data, edgeTrim);
      tctx.putImageData(tImg, 0, 0);
      alphaSource = trimBlurred;
    }

    if (edgeSmooth > 0) {
      alphaSource = createEdgeClampedBlurCanvas(alphaSource, edgeSmooth * 0.85);
    }

    const workImg = wctx.getImageData(0, 0, sw, sh);
    const alphaImg = alphaSource.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, sw, sh);
    const wData = workImg.data;
    const aData = alphaImg.data;
    for (let i = 3; i < wData.length; i += 4) {
      wData[i] = aData[i];
    }
    wctx.putImageData(workImg, 0, 0);
  }

  processedLayerCache.set(image, { key: cacheKey, canvas: work });
  return work;
}

function drawMaskedLayer(
  targetCtx,
  image,
  maskCanvas,
  centerX,
  centerY,
  drawW,
  drawH,
  rotationDeg,
  filterStr,
  scratchCanvas,
  polish = null,
  maskVersion = 0
) {
  if (!image) return;

  const refined = getRefinedLayerCanvas(image, maskCanvas, filterStr, polish, maskVersion);
  let drawSource = refined;

  if (!drawSource) {
    const sw = maskCanvas ? maskCanvas.width : image.naturalWidth || image.width;
    const sh = maskCanvas ? maskCanvas.height : image.naturalHeight || image.height;

    scratchCanvas.width = sw;
    scratchCanvas.height = sh;
    const sctx = scratchCanvas.getContext('2d');
    sctx.clearRect(0, 0, sw, sh);

    sctx.save();
    sctx.filter = filterStr || 'none';
    sctx.drawImage(image, 0, 0, sw, sh);
    sctx.restore();

    if (maskCanvas) {
      sctx.save();
      sctx.globalCompositeOperation = 'destination-in';
      sctx.drawImage(maskCanvas, 0, 0, sw, sh);
      sctx.restore();
    }
    drawSource = scratchCanvas;
  }

  targetCtx.save();
  targetCtx.translate(centerX, centerY);
  if (rotationDeg) {
    targetCtx.rotate((rotationDeg * Math.PI) / 180);
  }
  targetCtx.drawImage(drawSource, -drawW / 2, -drawH / 2, drawW, drawH);
  targetCtx.restore();
}

function drawCheckerboard(ctx, w, h) {
  const tile = 32;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#e2e8f0';
  for (let y = 0; y < h; y += tile) {
    for (let x = 0; x < w; x += tile) {
      if (((x / tile) + (y / tile)) % 2 === 0) {
        ctx.fillRect(x, y, tile, tile);
      }
    }
  }
}

function drawFaceAlignmentGuide(ctx, w, h, cropRatioId) {
  ctx.save();
  const cx = w / 2;
  const isPassport = cropRatioId === 'passport';

  const headCenterY = isPassport ? h * 0.37 : h * 0.42;
  const headRadiusX = isPassport ? w * 0.255 : w * 0.245;
  const headRadiusY = isPassport ? h * 0.235 : h * 0.275;
  const eyeLineY = headCenterY - headRadiusY * (isPassport ? 0.04 : 0.06);

  ctx.strokeStyle = 'rgba(14, 165, 233, 0.38)';
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 10]);
  ctx.beginPath();
  ctx.moveTo(cx, h * 0.05);
  ctx.lineTo(cx, h * 0.95);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(2, 132, 199, 0.65)';
  ctx.lineWidth = 2.5;
  ctx.setLineDash([12, 8]);
  ctx.beginPath();
  ctx.moveTo(w * 0.14, eyeLineY);
  ctx.lineTo(w * 0.86, eyeLineY);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(2, 132, 199, 0.72)';
  ctx.lineWidth = 3;
  ctx.setLineDash([14, 10]);
  ctx.beginPath();
  ctx.ellipse(cx, headCenterY, headRadiusX, headRadiusY, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(2, 132, 199, 0.52)';
  ctx.lineWidth = 2.5;
  ctx.setLineDash([12, 10]);
  ctx.beginPath();
  const shoulderTopY = headCenterY + headRadiusY + h * 0.04;
  ctx.moveTo(w * 0.08, h * 0.96);
  ctx.quadraticCurveTo(w * 0.14, shoulderTopY, cx - headRadiusX * 0.45, shoulderTopY);
  ctx.moveTo(w * 0.92, h * 0.96);
  ctx.quadraticCurveTo(w * 0.86, shoulderTopY, cx + headRadiusX * 0.45, shoulderTopY);
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.font = '600 22px Inter, system-ui, sans-serif';
  const label = 'EYE LEVEL';
  const textW = ctx.measureText(label).width;
  const pillX = w * 0.86 - textW - 20;
  const pillY = eyeLineY - 38;
  ctx.fillStyle = 'rgba(2, 132, 199, 0.88)';
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, textW + 20, 30, 8);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillText(label, pillX + 10, pillY + 22);

  ctx.restore();
}

function drawAttireHandles(ctx, corners) {
  if (!corners) return;
  ctx.save();
  ctx.strokeStyle = '#2563eb';
  ctx.lineWidth = 3;
  ctx.setLineDash([10, 8]);
  ctx.beginPath();
  ctx.moveTo(corners.tl.x, corners.tl.y);
  ctx.lineTo(corners.tr.x, corners.tr.y);
  ctx.lineTo(corners.br.x, corners.br.y);
  ctx.lineTo(corners.bl.x, corners.bl.y);
  ctx.closePath();
  ctx.stroke();

  ctx.setLineDash([]);
  const handleRadius = 15;
  for (const pt of [corners.tl, corners.tr, corners.br, corners.bl]) {
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, handleRadius, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#2563eb';
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Draw Florence-2 spatial grounding boxes on the live preview (never exported).
 */
function drawFlorenceBoxes(ctx, w, h, boxes) {
  if (!boxes || boxes.length === 0) return;
  const palette = ['#7c3aed', '#059669', '#d97706', '#dc2626', '#0284c7'];
  ctx.save();
  ctx.font = '700 22px Inter, system-ui, sans-serif';

  boxes.forEach((box, idx) => {
    const color = box.label.includes('collar') || box.label.includes('shirt')
      ? '#dc2626'
      : palette[idx % palette.length];
    const x = box.x1 * w;
    const y = box.y1 * h;
    const bw = (box.x2 - box.x1) * w;
    const bh = (box.y2 - box.y1) * h;

    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(x, y, bw, bh);

    ctx.setLineDash([]);
    const tag = `AI: ${box.label}`;
    const tw = ctx.measureText(tag).width + 18;
    const ty = Math.max(8, y - 34);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, ty, tw, 30, 6);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(tag, x + 9, ty + 22);
  });

  ctx.restore();
}

/**
 * Draw pixel-level QA issue boxes (excess shoulder outlines, collar gaps) on live preview (never exported).
 */
function drawQaIssueBoxes(ctx, w, h, boxes) {
  if (!boxes || boxes.length === 0) return;
  ctx.save();
  ctx.font = '700 20px Inter, system-ui, sans-serif';

  for (const box of boxes) {
    const x = box.x1 * w;
    const y = box.y1 * h;
    const bw = (box.x2 - box.x1) * w;
    const bh = (box.y2 - box.y1) * h;

    ctx.strokeStyle = '#e11d48';
    ctx.lineWidth = 4;
    ctx.setLineDash([10, 6]);
    ctx.strokeRect(x, y, bw, bh);

    ctx.setLineDash([]);
    const tag = `FIX: ${box.label}`;
    const tw = ctx.measureText(tag).width + 16;
    const ty = Math.max(8, y - 30);
    ctx.fillStyle = '#e11d48';
    ctx.beginPath();
    ctx.roundRect(x, ty, tw, 26, 6);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(tag, x + 8, ty + 19);
  }

  ctx.restore();
}

function drawLassoTrace(ctx, points) {
  if (!Array.isArray(points) || points.length < 2) return;
  ctx.save();
  ctx.fillStyle = 'rgba(236, 72, 153, 0.18)';
  ctx.strokeStyle = '#f472b6';
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(points[i].x, points[i].y);
  }
  if (points.length >= 3) {
    ctx.closePath();
    ctx.fill();
  }
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#ec4899';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(points[0].x, points[0].y, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

let sharedScratchCanvas = null;
function getScratchCanvas() {
  if (!sharedScratchCanvas) {
    sharedScratchCanvas = document.createElement('canvas');
  }
  return sharedScratchCanvas;
}

export function renderIdComposition(canvas, state, options = {}) {
  const {
    showGuide = false,
    showHandles = false,
    showCheckerboard = false,
    florenceBoxes = null,
    qaIssueBoxes = null,
    highlightMask = null,
    lassoPoints = null,
    skipLayerPolish = false,
  } = options;

  const {
    width,
    height,
    cropRatioId,
    bgColor,
    isBgTransparent,
    customerImg,
    customerMask,
    photoTransform,
    photoAdjustments,
    attireImg,
    attireMask,
    attireTransform,
    generativePatch,
    layerOrder,
    layerSettings,
    maskVersion,
  } = state;

  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }

  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, width, height);

  const getLayerCfg = (id) => ({
    ...DEFAULT_LAYER_SETTINGS[id],
    ...(layerSettings?.[id] || {}),
  });

  // Base Layer: Background (always anchored at bottom of stack)
  const bgCfg = getLayerCfg('background');
  const bgOpacity = Math.max(0, Math.min(100, bgCfg.opacity ?? 100)) / 100;
  if (isBgTransparent || !bgCfg.visible || bgOpacity <= 0) {
    if (showCheckerboard) {
      drawCheckerboard(ctx, width, height);
    }
  } else {
    if (bgOpacity < 1 && showCheckerboard) {
      drawCheckerboard(ctx, width, height);
    }
    ctx.save();
    ctx.globalAlpha = bgOpacity;
    ctx.fillStyle = bgColor || '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  const scratch = getScratchCanvas();
  const order = Array.isArray(layerOrder) && layerOrder.length > 0 ? layerOrder : DEFAULT_LAYER_ORDER;

  // Render content layers in bottom -> top order (supports Photoshop-style reordering, visibility & opacity)
  for (const layerId of order) {
    if (layerId === 'background') continue;
    const cfg = getLayerCfg(layerId);
    const alpha = Math.max(0, Math.min(100, cfg.opacity ?? 100)) / 100;
    if (!cfg.visible || alpha <= 0) continue;

    if (layerId === 'customer' && customerImg) {
      const base = getPhotoBaseSize(customerImg, width, height);
      const drawW = base.w * photoTransform.scale;
      const drawH = base.h * photoTransform.scale;
      const filterStr = `brightness(${photoAdjustments.brightness}%) contrast(${photoAdjustments.contrast}%)`;

      ctx.save();
      ctx.globalAlpha = alpha;
      drawMaskedLayer(
        ctx,
        customerImg,
        customerMask,
        width / 2 + photoTransform.x,
        height / 2 + photoTransform.y,
        drawW,
        drawH,
        photoTransform.rotation || 0,
        filterStr,
        scratch,
        skipLayerPolish ? null : cfg,
        maskVersion
      );
      ctx.restore();
    } else if (layerId === 'attire' && attireImg) {
      const base = getAttireBaseSize(attireImg, width);
      const drawW = base.w * attireTransform.scale;
      const drawH = base.h * attireTransform.scale;
      const filterStr = `brightness(${attireTransform.brightness}%)`;

      ctx.save();
      ctx.globalAlpha = alpha;
      drawMaskedLayer(
        ctx,
        attireImg,
        attireMask,
        width / 2 + attireTransform.x,
        height / 2 + attireTransform.y,
        drawW,
        drawH,
        attireTransform.rotation,
        filterStr,
        scratch,
        skipLayerPolish ? null : cfg,
        maskVersion
      );
      ctx.restore();
    } else if (layerId === 'retouch' && generativePatch) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.drawImage(generativePatch, 0, 0, width, height);
      ctx.restore();
    }
  }

  if (showGuide) {
    drawFaceAlignmentGuide(ctx, width, height, cropRatioId);
  }
  const attireCfg = getLayerCfg('attire');
  if (showHandles && attireImg && attireCfg.visible && !attireCfg.locked) {
    const corners = getAttireCorners(width, height, attireImg, attireTransform);
    drawAttireHandles(ctx, corners);
  }
  if (florenceBoxes && florenceBoxes.length > 0) {
    drawFlorenceBoxes(ctx, width, height, florenceBoxes);
  }
  if (qaIssueBoxes && qaIssueBoxes.length > 0) {
    drawQaIssueBoxes(ctx, width, height, qaIssueBoxes);
  }
  if (highlightMask) {
    ctx.save();
    ctx.globalAlpha = 0.42;
    ctx.drawImage(highlightMask, 0, 0, width, height);
    ctx.restore();
  }
  if (lassoPoints && lassoPoints.length >= 2) {
    drawLassoTrace(ctx, lassoPoints);
  }
}

/**
 * Multi-scale inward harmonic diffusion heal strictly clipped inside `highlightMask`.
 * Samples outer-ring pixels (background, suit fabric, skin tone) to cleanly remove
 * blemishes, neck shadows, stray outlines, or collar-edge artifacts without external APIs.
 */
export function runContentAwareSpotHeal(state, highlightMask) {
  if (!state?.customerImg || !highlightMask) return null;
  const { width, height, isBgTransparent } = state;

  // Render clean current composition
  const cleanFull = document.createElement('canvas');
  cleanFull.width = width;
  cleanFull.height = height;
  renderIdComposition(cleanFull, state, {
    showGuide: false,
    showHandles: false,
    showCheckerboard: false,
    florenceBoxes: null,
    qaIssueBoxes: null,
    highlightMask: null,
    lassoPoints: null,
  });

  if (isBgTransparent) {
    const octx = cleanFull.getContext('2d');
    octx.save();
    octx.globalCompositeOperation = 'destination-over';
    octx.fillStyle = '#ffffff';
    octx.fillRect(0, 0, width, height);
    octx.restore();
  }

  const WORK_W = 480;
  const WORK_H = Math.max(1, Math.round((height / width) * WORK_W));

  // Build known-pixels mask in WORK space (pixels strictly outside the lasso)
  const knownWork = document.createElement('canvas');
  knownWork.width = WORK_W;
  knownWork.height = WORK_H;
  const kctx = knownWork.getContext('2d');
  kctx.drawImage(cleanFull, 0, 0, WORK_W, WORK_H);
  kctx.globalCompositeOperation = 'destination-out';
  kctx.drawImage(highlightMask, 0, 0, WORK_W, WORK_H);
  kctx.globalCompositeOperation = 'source-over';

  // Propagate outer pixels inward across pyramid scales (0.25 -> 0.5 -> 1.0)
  const diffCanvas = document.createElement('canvas');
  diffCanvas.width = WORK_W;
  diffCanvas.height = WORK_H;
  const dctx = diffCanvas.getContext('2d');
  dctx.drawImage(knownWork, 0, 0);

  const tmpCanvas = document.createElement('canvas');
  const tctx = tmpCanvas.getContext('2d');

  for (const [scaleRatio, blurPx, passes] of [
    [0.25, 4, 6],
    [0.5, 4, 5],
    [1.0, 3, 4],
  ]) {
    const sw = Math.max(16, Math.round(WORK_W * scaleRatio));
    const sh = Math.max(16, Math.round(WORK_H * scaleRatio));
    tmpCanvas.width = sw;
    tmpCanvas.height = sh;

    for (let p = 0; p < passes; p++) {
      tctx.clearRect(0, 0, sw, sh);
      tctx.save();
      tctx.filter = `blur(${blurPx}px)`;
      tctx.drawImage(diffCanvas, 0, 0, sw, sh);
      tctx.restore();

      dctx.save();
      dctx.drawImage(tmpCanvas, 0, 0, WORK_W, WORK_H);
      // Anchor true outer pixels on top every iteration so colors never wash out
      dctx.drawImage(knownWork, 0, 0);
      dctx.restore();
    }
  }

  // Feather highlightMask and clip repaired patch strictly inside user's lasso
  const featheredMask = document.createElement('canvas');
  featheredMask.width = width;
  featheredMask.height = height;
  const fmCtx = featheredMask.getContext('2d');
  fmCtx.filter = 'blur(4px)';
  fmCtx.drawImage(highlightMask, 0, 0, width, height);
  fmCtx.filter = 'none';

  const patchCanvas = document.createElement('canvas');
  patchCanvas.width = width;
  patchCanvas.height = height;
  const pCtx = patchCanvas.getContext('2d');
  pCtx.drawImage(diffCanvas, 0, 0, width, height);
  pCtx.globalCompositeOperation = 'destination-in';
  pCtx.drawImage(featheredMask, 0, 0, width, height);
  pCtx.globalCompositeOperation = 'source-over';

  return patchCanvas;
}

export function exportHighResPng(state, filename) {
  return new Promise((resolve, reject) => {
    const offscreen = document.createElement('canvas');
    offscreen.width = state.width;
    offscreen.height = state.height;

    renderIdComposition(offscreen, state, {
      showGuide: false,
      showHandles: false,
      showCheckerboard: false,
      florenceBoxes: null,
      qaIssueBoxes: null,
      highlightMask: null,
    });

    offscreen.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to generate PNG image.'));
          return;
        }
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        resolve();
      },
      'image/png',
      1.0
    );
  });
}
