import {
  FilesetResolver,
  FaceLandmarker,
  PoseLandmarker,
  ImageSegmenter,
} from '@mediapipe/tasks-vision';
import {
  getPhotoBaseSize,
  getAttireBaseSize,
  resetMaskCanvas,
  applyManualMaskOverrides,
  hasMaskStrokes,
  markCanvasDirty,
  runContentAwareSpotHeal,
} from './canvasRenderer';

// 100% locally bundled MediaPipe WASM & models (served from public/models/mediapipe/)
const BASE_URL = import.meta.env.BASE_URL || '/';
const LOCAL_MEDIAPIPE_BASE = `${BASE_URL.endsWith('/') ? BASE_URL : `${BASE_URL}/`}models/mediapipe`;
const WASM_PATH = `${LOCAL_MEDIAPIPE_BASE}/wasm`;
const FACE_MODEL_URL = `${LOCAL_MEDIAPIPE_BASE}/face_landmarker.task`;
const POSE_MODEL_URL = `${LOCAL_MEDIAPIPE_BASE}/pose_landmarker_lite.task`;
const SEGMENTER_MODEL_URL = `${LOCAL_MEDIAPIPE_BASE}/selfie_multiclass_256x256.tflite`;

// Singleton cached MediaPipe models (loaded locally from public/models/mediapipe/)
let visionFilesetPromise = null;
let faceLandmarkerPromise = null;
let poseLandmarkerPromise = null;
let imageSegmenterPromise = null;

// Per-image analysis caches so multi-pass QA loops run in milliseconds
const faceCache = new WeakMap();
const poseCache = new WeakMap();
const segCache = new WeakMap();
const attireGeomCache = new WeakMap();
const opaqueCanvasCache = new WeakMap();

async function getVisionFileset() {
  if (!visionFilesetPromise) {
    visionFilesetPromise = FilesetResolver.forVisionTasks(WASM_PATH).catch((err) => {
      visionFilesetPromise = null;
      throw err;
    });
  }
  return visionFilesetPromise;
}

async function getFaceLandmarker() {
  if (!faceLandmarkerPromise) {
    faceLandmarkerPromise = (async () => {
      const vision = await getVisionFileset();
      return FaceLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: 'CPU' },
        runningMode: 'IMAGE',
        numFaces: 1,
      });
    })().catch((err) => {
      faceLandmarkerPromise = null;
      throw err;
    });
  }
  return faceLandmarkerPromise;
}

async function getPoseLandmarker() {
  if (!poseLandmarkerPromise) {
    poseLandmarkerPromise = (async () => {
      const vision = await getVisionFileset();
      return PoseLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: POSE_MODEL_URL, delegate: 'CPU' },
        runningMode: 'IMAGE',
        numPoses: 1,
      });
    })().catch((err) => {
      poseLandmarkerPromise = null;
      throw err;
    });
  }
  return poseLandmarkerPromise;
}

async function getImageSegmenter() {
  if (!imageSegmenterPromise) {
    imageSegmenterPromise = (async () => {
      const vision = await getVisionFileset();
      return ImageSegmenter.createFromOptions(vision, {
        baseOptions: { modelAssetPath: SEGMENTER_MODEL_URL, delegate: 'CPU' },
        runningMode: 'IMAGE',
        outputCategoryMask: false,
        outputConfidenceMasks: true,
      });
    })().catch((err) => {
      imageSegmenterPromise = null;
      throw err;
    });
  }
  return imageSegmenterPromise;
}

function imageToOpaqueCanvas(img, maxDim = 1024) {
  let byDim = opaqueCanvasCache.get(img);
  if (byDim && byDim.has(maxDim)) {
    return byDim.get(maxDim);
  }

  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  const scale = Math.min(1, maxDim / Math.max(natW, natH));
  const w = Math.max(1, Math.round(natW * scale));
  const h = Math.max(1, Math.round(natH * scale));

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  if (!byDim) {
    byDim = new Map();
    opaqueCanvasCache.set(img, byDim);
  }
  byDim.set(maxDim, c);
  return c;
}

/**
 * Project a normalized point (nx, ny in [0..1]) from customerImg into export canvas coordinates,
 * accounting for photoTransform { x, y, scale, rotation }.
 */
function photoNormToCanvas(nx, ny, customerImg, canvasW, canvasH, photoTransform) {
  const base = getPhotoBaseSize(customerImg, canvasW, canvasH);
  const drawW = base.w * photoTransform.scale;
  const drawH = base.h * photoTransform.scale;
  const lx = (nx - 0.5) * drawW;
  const ly = (ny - 0.5) * drawH;

  const rad = ((photoTransform.rotation || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  return {
    x: canvasW / 2 + photoTransform.x + (lx * cos - ly * sin),
    y: canvasH / 2 + photoTransform.y + (lx * sin + ly * cos),
  };
}

const FACE_OVAL_INDICES = [
  10, 338, 297, 332, 284, 251, 389, 356, 454,
  323, 361, 288, 397, 365, 379, 378, 400, 377,
  152, 148, 176, 149, 150, 136, 172, 58, 132,
  93, 234, 127, 162, 21, 54, 103, 67, 109,
];

/**
 * 1. Detect 468-point Face Landmarks (cached per image).
 */
export async function detectFaceMetrics(customerImg) {
  if (faceCache.has(customerImg)) return faceCache.get(customerImg);

  const landmarker = await getFaceLandmarker();
  const inputCanvas = imageToOpaqueCanvas(customerImg, 1024);
  const result = landmarker.detect(inputCanvas);

  const lm = result?.faceLandmarks?.[0];
  if (!lm || lm.length < 460) {
    throw new Error('Could not detect a clear front-facing face. Try adjusting manually.');
  }

  const leftEyeX = (lm[33].x + lm[133].x) / 2;
  const leftEyeY = (lm[33].y + lm[133].y) / 2;
  const rightEyeX = (lm[362].x + lm[263].x) / 2;
  const rightEyeY = (lm[362].y + lm[263].y) / 2;

  const eyeMidX = (leftEyeX + rightEyeX) / 2;
  const eyeMidY = (leftEyeY + rightEyeY) / 2;

  const natW = customerImg.naturalWidth || customerImg.width;
  const natH = customerImg.naturalHeight || customerImg.height;
  const aspect = natW / natH;

  const dxPx = (rightEyeX - leftEyeX) * aspect;
  const dyPx = rightEyeY - leftEyeY;
  const rollDeg = (Math.atan2(dyPx, dxPx) * 180) / Math.PI;

  const metrics = {
    eyeMidX,
    eyeMidY,
    foreheadX: lm[10].x,
    foreheadY: lm[10].y,
    chinX: lm[152].x,
    chinY: lm[152].y,
    leftCheekX: lm[234].x,
    leftCheekY: lm[234].y,
    rightCheekX: lm[454].x,
    rightCheekY: lm[454].y,
    faceWidthNorm: Math.abs(lm[454].x - lm[234].x),
    faceHeightNorm: Math.abs(lm[152].y - lm[10].y),
    rollDeg,
    faceOval: FACE_OVAL_INDICES.map((idx) => ({ x: lm[idx].x, y: lm[idx].y })),
  };

  faceCache.set(customerImg, metrics);
  return metrics;
}

/**
 * 2. Detect Real Shoulder Joints using MediaPipe PoseLandmarker (cached per image).
 * Returns null gracefully if shoulders are outside frame or low confidence.
 */
export async function detectPoseShoulders(customerImg) {
  if (poseCache.has(customerImg)) return poseCache.get(customerImg);

  try {
    const landmarker = await getPoseLandmarker();
    const inputCanvas = imageToOpaqueCanvas(customerImg, 768);
    const result = landmarker.detect(inputCanvas);
    const lm = result?.landmarks?.[0];

    if (!lm || lm.length < 13) {
      poseCache.set(customerImg, null);
      return null;
    }

    const leftShoulder = lm[11];
    const rightShoulder = lm[12];
    const visOk = (leftShoulder.visibility ?? 1) > 0.35 && (rightShoulder.visibility ?? 1) > 0.35;
    const widthNorm = Math.hypot(leftShoulder.x - rightShoulder.x, leftShoulder.y - rightShoulder.y);

    if (!visOk || widthNorm < 0.12) {
      poseCache.set(customerImg, null);
      return null;
    }

    const pose = {
      leftShoulder: { x: leftShoulder.x, y: leftShoulder.y },
      rightShoulder: { x: rightShoulder.x, y: rightShoulder.y },
      midX: (leftShoulder.x + rightShoulder.x) / 2,
      midY: (leftShoulder.y + rightShoulder.y) / 2,
      widthNorm,
    };
    poseCache.set(customerImg, pose);
    return pose;
  } catch (err) {
    console.warn('PoseLandmarker fallback:', err);
    poseCache.set(customerImg, null);
    return null;
  }
}

/**
 * 3. Segment Hair (1), Body-Skin (2), Face-Skin (3), Clothes (4) via MediaPipe Multiclass Segmenter.
 */
async function segmentCustomerClasses(customerImg) {
  if (segCache.has(customerImg)) return segCache.get(customerImg);

  const segmenter = await getImageSegmenter();
  const inputCanvas = imageToOpaqueCanvas(customerImg, 768);
  const result = segmenter.segment(inputCanvas);

  const masks = result?.confidenceMasks;
  if (!masks || masks.length < 5) {
    throw new Error('AI segmenter could not classify clothing/hair on this photo.');
  }

  const w = masks[0].width;
  const h = masks[0].height;
  const seg = {
    w,
    h,
    hair: new Float32Array(masks[1].getAsFloat32Array()),
    bodySkin: new Float32Array(masks[2].getAsFloat32Array()),
    faceSkin: new Float32Array(masks[3].getAsFloat32Array()),
    clothes: new Float32Array(masks[4].getAsFloat32Array()),
  };

  result.close?.();
  segCache.set(customerImg, seg);
  return seg;
}

/**
 * Analyze ANY transparent suit PNG's alpha channel to locate real opaque shoulder span,
 * horizontal center, and real transparent collar/neck opening.
 */
export function analyzeAttirePng(attireImg) {
  if (attireGeomCache.has(attireImg)) return attireGeomCache.get(attireImg);

  const sampleW = 240;
  const natW = attireImg.naturalWidth || attireImg.width || 800;
  const natH = attireImg.naturalHeight || attireImg.height || 650;
  const sampleH = Math.max(1, Math.round((natH / natW) * sampleW));

  const c = document.createElement('canvas');
  c.width = sampleW;
  c.height = sampleH;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(attireImg, 0, 0, sampleW, sampleH);
  const { data } = ctx.getImageData(0, 0, sampleW, sampleH);

  let minX = sampleW;
  let maxX = 0;
  let minY = sampleH;
  let maxY = 0;

  for (let y = 0; y < sampleH; y++) {
    for (let x = 0; x < sampleW; x++) {
      const a = data[(y * sampleW + x) * 4 + 3];
      if (a > 30) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX <= minX || maxY <= minY) {
    const fallback = {
      opaqueWidthRatio: 0.9,
      centerOffsetXRatio: 0,
      minXRatio: 0.05,
      maxXRatio: 0.95,
      collarAnchorYRatio: 0.25,
      topOpaqueYRatio: 0.15,
      neckOpenCenterXRatio: 0,
      neckOpenWidthRatio: 0.22,
      collarTopYRatio: 0.15,
      neckBottomYRatio: 0.25,
      collarTipLeftXRatio: -0.12,
      collarTipRightXRatio: 0.12,
      collarTipTopYRatio: -0.35,
      hasNeckOpening: false,
    };
    attireGeomCache.set(attireImg, fallback);
    return fallback;
  }

  const opaqueCenterX = (minX + maxX) / 2;
  const opaqueWidth = maxX - minX;
  const opaqueWidthRatio = Math.max(0.25, opaqueWidth / sampleW);
  const centerOffsetXRatio = opaqueCenterX / sampleW - 0.5;
  const minXRatio = minX / sampleW;
  const maxXRatio = maxX / sampleW;

  const cx = Math.round(opaqueCenterX);
  let centerFirstOpaqueY = minY;
  for (let y = minY; y <= maxY; y++) {
    const a = data[(y * sampleW + cx) * 4 + 3];
    if (a > 80) {
      centerFirstOpaqueY = y;
      break;
    }
  }

  const collarAnchorY = minY + Math.min(centerFirstOpaqueY - minY, (maxY - minY) * 0.22);

  // Scan top 45% of attire PNG to measure the real transparent collar/neck opening
  const scanStartY = minY + Math.max(2, Math.round((centerFirstOpaqueY - minY) * 0.2));
  const scanEndY = Math.min(Math.round(sampleH * 0.45), Math.max(minY + 3, centerFirstOpaqueY - 2));
  const centers = [];
  const widths = [];
  const leftEdges = [];
  const rightEdges = [];
  let firstSpanY = null;

  for (let y = scanStartY; y <= scanEndY; y++) {
    const centerAlpha = data[(y * sampleW + cx) * 4 + 3];
    if (centerAlpha >= 60) continue;

    let leftInnerX = null;
    for (let x = cx; x >= minX; x--) {
      if (data[(y * sampleW + x) * 4 + 3] > 80) {
        leftInnerX = x;
        break;
      }
    }

    let rightInnerX = null;
    for (let x = cx; x <= maxX; x++) {
      if (data[(y * sampleW + x) * 4 + 3] > 80) {
        rightInnerX = x;
        break;
      }
    }

    if (leftInnerX !== null && rightInnerX !== null) {
      const spanW = rightInnerX - leftInnerX;
      if (spanW >= 8 && spanW <= opaqueWidth * 0.65) {
        centers.push((leftInnerX + rightInnerX) / 2);
        widths.push(spanW);
        leftEdges.push(leftInnerX);
        rightEdges.push(rightInnerX);
        if (firstSpanY === null) firstSpanY = y;
      }
    }
  }

  let neckOpenCenterXRatio = centerOffsetXRatio;
  let neckOpenWidthRatio = opaqueWidthRatio * 0.24;
  let collarTopYRatio = minY / sampleH;
  let neckBottomYRatio = collarAnchorY / sampleH;
  let collarTipLeftXRatio = centerOffsetXRatio - 0.12;
  let collarTipRightXRatio = centerOffsetXRatio + 0.12;
  let collarTipTopYRatio = minY / sampleH - 0.5;
  let hasNeckOpening = false;

  if (centers.length >= 2) {
    const sortedCenters = [...centers].sort((a, b) => a - b);
    const sortedWidths = [...widths].sort((a, b) => a - b);
    const medianCenter = sortedCenters[Math.floor(sortedCenters.length / 2)];
    const medianWidth = sortedWidths[Math.floor(sortedWidths.length / 2)];

    const topLefts = leftEdges.slice(0, 4).sort((a, b) => a - b);
    const topRights = rightEdges.slice(0, 4).sort((a, b) => a - b);
    const medTopLeft = topLefts[Math.floor(topLefts.length / 2)];
    const medTopRight = topRights[Math.floor(topRights.length / 2)];

    neckOpenCenterXRatio = medianCenter / sampleW - 0.5;
    neckOpenWidthRatio = medianWidth / sampleW;
    collarTopYRatio = (firstSpanY ?? minY) / sampleH;
    neckBottomYRatio = centerFirstOpaqueY / sampleH;
    collarTipLeftXRatio = medTopLeft / sampleW - 0.5;
    collarTipRightXRatio = medTopRight / sampleW - 0.5;
    collarTipTopYRatio = collarTopYRatio - 0.5;
    hasNeckOpening = true;
  }

  const geom = {
    opaqueWidthRatio,
    centerOffsetXRatio,
    minXRatio,
    maxXRatio,
    collarAnchorYRatio: collarAnchorY / sampleH,
    topOpaqueYRatio: minY / sampleH,
    neckOpenCenterXRatio,
    neckOpenWidthRatio,
    collarTopYRatio,
    neckBottomYRatio,
    collarTipLeftXRatio,
    collarTipRightXRatio,
    collarTipTopYRatio,
    hasNeckOpening,
  };
  attireGeomCache.set(attireImg, geom);
  return geom;
}

/**
 * Project a point in attire-local normalized offset ratios (relative to center, [-0.5..+0.5])
 * into export canvas coordinates.
 */
function projectAttirePointToExport(localOffsetXRatio, localOffsetYRatio, attireImg, canvasW, canvasH, attireTransform) {
  const attireBase = getAttireBaseSize(attireImg, canvasW);
  const drawW = attireBase.w * attireTransform.scale;
  const drawH = attireBase.h * attireTransform.scale;
  const lx = localOffsetXRatio * drawW;
  const ly = localOffsetYRatio * drawH;

  const rad = ((attireTransform.rotation || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  return {
    x: canvasW / 2 + attireTransform.x + (lx * cos - ly * sin),
    y: canvasH / 2 + attireTransform.y + (lx * sin + ly * cos),
  };
}

/**
 * Measure customer's real visible neck center & width in export canvas coordinates
 * using MediaPipe bodySkin mask directly below the chin.
 */
function detectCustomerNeckMetrics(customerImg, face, seg, canvasW, canvasH, photoTransform) {
  const chinPt = photoNormToCanvas(face.chinX, face.chinY, customerImg, canvasW, canvasH, photoTransform);
  const leftCheekPt = photoNormToCanvas(face.leftCheekX, face.leftCheekY, customerImg, canvasW, canvasH, photoTransform);
  const rightCheekPt = photoNormToCanvas(face.rightCheekX, face.rightCheekY, customerImg, canvasW, canvasH, photoTransform);
  const foreheadPt = photoNormToCanvas(face.foreheadX, face.foreheadY, customerImg, canvasW, canvasH, photoTransform);

  const faceWidthCanvas = Math.hypot(rightCheekPt.x - leftCheekPt.x, rightCheekPt.y - leftCheekPt.y);
  const faceHeightCanvas = Math.hypot(chinPt.x - foreheadPt.x, chinPt.y - foreheadPt.y);
  const jawSafeBottomY = Math.max(leftCheekPt.y, rightCheekPt.y) + faceHeightCanvas * 0.14;

  const S_W = 240;
  const S_H = Math.max(1, Math.round((canvasH / canvasW) * S_W));
  const scaleToS = S_W / canvasW;

  const makeClassSample = (arr, threshold) => {
    const sc = document.createElement('canvas');
    sc.width = seg.w;
    sc.height = seg.h;
    const sctx = sc.getContext('2d');
    const id = sctx.createImageData(seg.w, seg.h);
    for (let i = 0; i < seg.w * seg.h; i++) {
      const idx = i * 4;
      id.data[idx] = 255;
      id.data[idx + 1] = 255;
      id.data[idx + 2] = 255;
      id.data[idx + 3] = arr[i] > threshold ? 255 : 0;
    }
    sctx.putImageData(id, 0, 0);

    const out = document.createElement('canvas');
    out.width = S_W;
    out.height = S_H;
    const octx = out.getContext('2d', { willReadFrequently: true });
    const photoBase = getPhotoBaseSize(customerImg, canvasW, canvasH);
    const drawW = photoBase.w * photoTransform.scale * scaleToS;
    const drawH = photoBase.h * photoTransform.scale * scaleToS;
    octx.translate((canvasW / 2 + photoTransform.x) * scaleToS, (canvasH / 2 + photoTransform.y) * scaleToS);
    if (photoTransform.rotation) {
      octx.rotate((photoTransform.rotation * Math.PI) / 180);
    }
    octx.drawImage(sc, -drawW / 2, -drawH / 2, drawW, drawH);
    return octx.getImageData(0, 0, S_W, S_H).data;
  };

  const bodyData = makeClassSample(seg.bodySkin, 0.35);
  const clothesData = makeClassSample(seg.clothes, 0.5);

  // Measure strictly the upper cylindrical neck before the trapezius/shoulders flare out
  const yStart = Math.max(0, Math.floor((chinPt.y + faceHeightCanvas * 0.02) * scaleToS));
  const yEnd = Math.min(S_H - 1, Math.ceil((chinPt.y + faceHeightCanvas * 0.2) * scaleToS));
  const xStart = Math.max(0, Math.floor((chinPt.x - faceWidthCanvas * 0.52) * scaleToS));
  const xEnd = Math.min(S_W - 1, Math.ceil((chinPt.x + faceWidthCanvas * 0.52) * scaleToS));
  const chinSX = Math.round(chinPt.x * scaleToS);

  const rowLefts = [];
  const rowRights = [];
  for (let y = yStart; y <= yEnd; y++) {
    let minRowX = S_W;
    let maxRowX = -1;
    for (let x = xStart; x <= xEnd; x++) {
      const aIdx = (y * S_W + x) * 4 + 3;
      if (bodyData[aIdx] > 110 && clothesData[aIdx] < 130) {
        if (x < minRowX) minRowX = x;
        if (x > maxRowX) maxRowX = x;
      }
    }
    if (maxRowX > minRowX && minRowX <= chinSX + 12 && maxRowX >= chinSX - 12) {
      rowLefts.push(minRowX / scaleToS);
      rowRights.push(maxRowX / scaleToS);
    }
  }

  let neckWidthCanvas = faceWidthCanvas * 0.62;
  let neckCenterX = chinPt.x;

  if (rowLefts.length >= 2) {
    const sortedL = [...rowLefts].sort((a, b) => a - b);
    const sortedR = [...rowRights].sort((a, b) => a - b);
    const medL = sortedL[Math.floor(sortedL.length / 2)];
    const medR = sortedR[Math.floor(sortedR.length / 2)];
    const rawW = medR - medL;
    const rawCx = (medL + medR) / 2;

    neckWidthCanvas = Math.max(faceWidthCanvas * 0.44, Math.min(faceWidthCanvas * 0.78, rawW));
    neckCenterX = Math.max(
      chinPt.x - faceWidthCanvas * 0.22,
      Math.min(chinPt.x + faceWidthCanvas * 0.22, rawCx)
    );
  }

  const neckHalfWidth = neckWidthCanvas / 2;
  return {
    neckCenterX,
    neckLeftX: neckCenterX - neckHalfWidth,
    neckRightX: neckCenterX + neckHalfWidth,
    neckWidthCanvas,
    neckHalfWidth,
    chinPt,
    leftCheekPt,
    rightCheekPt,
    faceWidthCanvas,
    faceHeightCanvas,
    jawSafeBottomY,
  };
}

/**
 * Compute optimal customer photo zoom, position, AND straighten rotation to align eyes with Eye Level.
 */
export async function computeAutoCenterPhoto(customerImg, canvasW, canvasH, cropRatioId) {
  const metrics = await detectFaceMetrics(customerImg);
  const base = getPhotoBaseSize(customerImg, canvasW, canvasH);

  const isPassport = cropRatioId === 'passport';
  const targetHeadCenterY = isPassport ? canvasH * 0.37 : canvasH * 0.42;
  const targetHeadRadiusY = isPassport ? canvasH * 0.235 : canvasH * 0.275;
  const targetEyeY = targetHeadCenterY - targetHeadRadiusY * (isPassport ? 0.04 : 0.06);

  // Auto-straighten tilted head (clamped safely to [-8°, +8°])
  const rotation =
    Math.abs(metrics.rollDeg) > 1.0
      ? Number(Math.max(-8, Math.min(8, -metrics.rollDeg)).toFixed(1))
      : 0;

  const desiredFaceHeightPx = targetHeadRadiusY * 2 * (isPassport ? 0.8 : 0.9);
  const baseFaceHeightPx = metrics.faceHeightNorm * base.h;
  const scale = Math.min(2.4, Math.max(0.55, desiredFaceHeightPx / Math.max(10, baseFaceHeightPx)));

  // Place rotated eye midpoint directly on (canvasW/2, targetEyeY)
  const tempTransform = { x: 0, y: 0, scale: Number(scale.toFixed(2)), rotation };
  const curEye = photoNormToCanvas(
    metrics.eyeMidX,
    metrics.eyeMidY,
    customerImg,
    canvasW,
    canvasH,
    tempTransform
  );

  const x = Math.round(canvasW / 2 - curEye.x);
  const y = Math.round(targetEyeY - curEye.y);

  return {
    photoTransform: { x, y, scale: Number(scale.toFixed(2)), rotation },
    metrics,
  };
}

/**
 * Upgraded Pose + Face + Neck Auto-Fit Attire Placement:
 * Uses actual detected neck pixels, shoulder joints (PoseLandmarker), chin/jaw width,
 * and the attire PNG's real transparent collar opening.
 */
export async function computeAutoFitAttire(
  customerImg,
  attireImg,
  canvasW,
  canvasH,
  photoTransform,
  existingMetrics = null,
  existingSeg = null
) {
  const [metrics, pose, seg] = await Promise.all([
    existingMetrics ? Promise.resolve(existingMetrics) : detectFaceMetrics(customerImg),
    detectPoseShoulders(customerImg),
    existingSeg ? Promise.resolve(existingSeg) : segmentCustomerClasses(customerImg),
  ]);
  const attireGeom = analyzeAttirePng(attireImg);
  const neck = detectCustomerNeckMetrics(customerImg, metrics, seg, canvasW, canvasH, photoTransform);
  const { chinPt, faceWidthCanvas, faceHeightCanvas } = neck;

  // Estimate ideal visible suit shoulder width using real Pose shoulders when available
  let desiredOpaqueSuitWidth = faceWidthCanvas * 2.75;
  let anchorCenterX = neck.neckCenterX * 0.8 + chinPt.x * 0.2;
  let shoulderTiltDeg = 0;

  if (pose) {
    const lSh = photoNormToCanvas(
      pose.leftShoulder.x,
      pose.leftShoulder.y,
      customerImg,
      canvasW,
      canvasH,
      photoTransform
    );
    const rSh = photoNormToCanvas(
      pose.rightShoulder.x,
      pose.rightShoulder.y,
      customerImg,
      canvasW,
      canvasH,
      photoTransform
    );
    // Pose landmarks sit at shoulder ball joints; outer jacket edge is ~1.34× joint-to-joint width
    const poseJacketWidth = Math.hypot(rSh.x - lSh.x, rSh.y - lSh.y) * 1.34;
    const clampedPoseWidth = Math.max(
      faceWidthCanvas * 2.45,
      Math.min(faceWidthCanvas * 3.15, poseJacketWidth)
    );
    desiredOpaqueSuitWidth = clampedPoseWidth * 0.65 + faceWidthCanvas * 2.75 * 0.35;
    anchorCenterX = neck.neckCenterX * 0.72 + chinPt.x * 0.18 + ((lSh.x + rSh.x) / 2) * 0.1;

    const sDx = lSh.x - rSh.x;
    const sDy = lSh.y - rSh.y;
    const rawTilt = (Math.atan2(sDy, sDx) * 180) / Math.PI;
    const normTilt = rawTilt > 90 ? rawTilt - 180 : rawTilt < -90 ? rawTilt + 180 : rawTilt;
    shoulderTiltDeg = Math.max(-4, Math.min(4, Math.round(normTilt * 0.4 * 2) / 2));
  }

  const attireBase = getAttireBaseSize(attireImg, canvasW);
  const shoulderScale = desiredOpaqueSuitWidth / (attireBase.w * attireGeom.opaqueWidthRatio);
  let rawScale = shoulderScale;

  if (attireGeom.hasNeckOpening && attireGeom.neckOpenWidthRatio > 0.05) {
    const neckTargetScale =
      (neck.neckWidthCanvas * 1.04) / (attireBase.w * attireGeom.neckOpenWidthRatio);
    const minShoulderScale =
      (faceWidthCanvas * 2.35) / (attireBase.w * attireGeom.opaqueWidthRatio);
    const maxShoulderScale =
      (faceWidthCanvas * 3.25) / (attireBase.w * attireGeom.opaqueWidthRatio);
    rawScale = Math.max(
      minShoulderScale,
      Math.min(maxShoulderScale, shoulderScale * 0.45 + neckTargetScale * 0.55)
    );
  }

  let scale = Math.min(1.85, Math.max(0.55, rawScale));
  let attireDrawW = attireBase.w * scale;
  let attireDrawH = attireBase.h * scale;

  let attireCenterY;
  if (attireGeom.hasNeckOpening) {
    const targetCollarTopY = chinPt.y;
    const targetNeckBottomY = chinPt.y + faceHeightCanvas * 0.25;
    const yFromTop = targetCollarTopY + (0.5 - attireGeom.collarTopYRatio) * attireDrawH;
    const yFromBottom = targetNeckBottomY + (0.5 - attireGeom.neckBottomYRatio) * attireDrawH;
    attireCenterY = yFromTop * 0.65 + yFromBottom * 0.35;
  } else {
    const targetCollarY = chinPt.y + faceHeightCanvas * 0.14;
    attireCenterY = targetCollarY + (0.5 - attireGeom.collarAnchorYRatio) * attireDrawH;
  }

  const openCenterRatio = attireGeom.hasNeckOpening
    ? attireGeom.neckOpenCenterXRatio
    : attireGeom.centerOffsetXRatio;
  let attireCenterX = anchorCenterX - openCenterRatio * attireDrawW;

  // Guard against thin white slivers on left/right canvas borders
  const minXRatio = attireGeom.minXRatio ?? 0.02;
  const maxXRatio = attireGeom.maxXRatio ?? 0.98;
  const leftEdge = attireCenterX + (minXRatio - 0.5) * attireDrawW;
  const rightEdge = attireCenterX + (maxXRatio - 0.5) * attireDrawW;
  if ((leftEdge > 0 && leftEdge < 85) || (rightEdge < canvasW && canvasW - rightEdge < 85)) {
    const neededHalfW = Math.max(
      (attireCenterX - Math.min(0, leftEdge)) / Math.max(0.2, 0.5 - minXRatio),
      (Math.max(canvasW, rightEdge) - attireCenterX) / Math.max(0.2, maxXRatio - 0.5)
    );
    const edgeScale = Math.min(1.85, Math.max(scale, neededHalfW / attireBase.w));
    if (edgeScale - scale <= 0.18) {
      scale = edgeScale;
      attireDrawW = attireBase.w * scale;
      attireDrawH = attireBase.h * scale;
      attireCenterX = anchorCenterX - openCenterRatio * attireDrawW;
    } else {
      const bias =
        leftEdge > 0 && leftEdge < 85
          ? -Math.min(10, leftEdge)
          : Math.min(10, canvasW - rightEdge);
      attireCenterX += bias;
    }
  }

  return {
    x: Math.round(attireCenterX - canvasW / 2),
    y: Math.round(attireCenterY - canvasH / 2),
    scale: Number(scale.toFixed(2)),
    rotation: shoulderTiltDeg,
  };
}

/**
 * Helper: Build a smooth elliptical protection mask in seg resolution covering faceSkin,
 * hair, jaw/beard, and central neck bodySkin so shirt-erase blur never bites into the neck.
 */
function buildNeckSafeProtectCanvas(seg, face) {
  const protectCanvas = document.createElement('canvas');
  protectCanvas.width = seg.w;
  protectCanvas.height = seg.h;
  const pctx = protectCanvas.getContext('2d');
  const pData = pctx.createImageData(seg.w, seg.h);

  const neckCx = face ? face.chinX : 0.5;
  const neckCy = face ? face.chinY + face.faceHeightNorm * 0.22 : 0.6;
  const neckRx = face ? Math.max(0.05, face.faceWidthNorm * 0.65) : 0.3;
  const neckRy = face ? Math.max(0.05, face.faceHeightNorm * 0.58) : 0.3;

  const faceCx = face ? face.eyeMidX : 0.5;
  const faceCy = face ? (face.foreheadY + face.chinY) / 2 + face.faceHeightNorm * 0.08 : 0.4;
  const faceRx = face ? Math.max(0.05, face.faceWidthNorm * 0.62) : 0.3;
  const faceRy = face ? Math.max(0.05, face.faceHeightNorm * 0.64) : 0.35;

  for (let i = 0; i < seg.w * seg.h; i++) {
    const xNorm = (i % seg.w) / seg.w;
    const yNorm = Math.floor(i / seg.w) / seg.h;

    const ndx = (xNorm - neckCx) / neckRx;
    const ndy = (yNorm - neckCy) / neckRy;
    const inNeckEllipse = Boolean(face) && ndx * ndx + ndy * ndy <= 1;

    const fdx = (xNorm - faceCx) / faceRx;
    const fdy = (yNorm - faceCy) / faceRy;
    const inFaceOval = Boolean(face) && fdx * fdx + fdy * fdy <= 1;

    const protectedPixel =
      seg.faceSkin[i] > 0.25 ||
      seg.hair[i] > 0.25 ||
      (inNeckEllipse && seg.bodySkin[i] > 0.22) ||
      (inFaceOval && (seg.faceSkin[i] > 0.1 || seg.hair[i] > 0.1 || seg.bodySkin[i] > 0.1));

    const idx = i * 4;
    pData.data[idx] = 255;
    pData.data[idx + 1] = 255;
    pData.data[idx + 2] = 255;
    pData.data[idx + 3] = protectedPixel ? 255 : 0;
  }
  pctx.putImageData(pData, 0, 0);
  return protectCanvas;
}

/**
 * AI Auto-Erase Original Shirt:
 * Erases detected Clothes (class 4) from customerMask while strictly protecting
 * Face-skin (class 3), Hair (class 1), and Central Neck (class 2 under chin).
 * `strength` = 1 (standard pass) or 2 (deeper halo cleanup pass if QA still detects leakage).
 * When `options.boxes` (normalized [0..1] export-canvas boxes) are supplied alongside
 * `canvasW`, `canvasH`, and `photoTransform`, limits erasing strictly to those regions.
 */
export async function aiEraseOriginalShirt(customerImg, customerMask, strength = 1, options = null) {
  if (!customerImg || !customerMask) return;
  const [seg, face] = await Promise.all([
    segmentCustomerClasses(customerImg),
    detectFaceMetrics(customerImg).catch(() => null),
  ]);

  const hasSurgicalBoxes =
    Array.isArray(options?.boxes) &&
    options.boxes.length > 0 &&
    options.canvasW > 0 &&
    options.canvasH > 0 &&
    Boolean(options.photoTransform);

  const segCanvas = document.createElement('canvas');
  segCanvas.width = seg.w;
  segCanvas.height = seg.h;
  const sctx = segCanvas.getContext('2d');
  const imgData = sctx.createImageData(seg.w, seg.h);
  const out = imgData.data;

  const clothesThreshold = hasSurgicalBoxes ? 0.16 : strength >= 2 ? 0.2 : 0.28;
  const protectFactor = hasSurgicalBoxes ? 0.5 : strength >= 2 ? 0.55 : 0.7;

  for (let i = 0; i < seg.w * seg.h; i++) {
    const cProb = seg.clothes[i];
    const protectProb = Math.max(seg.faceSkin[i], seg.hair[i], seg.bodySkin[i] * 0.85);
    let eraseAlpha = 0;
    if (cProb > clothesThreshold && cProb > protectProb * protectFactor) {
      eraseAlpha = 255;
    }
    const idx = i * 4;
    out[idx] = 255;
    out[idx + 1] = 255;
    out[idx + 2] = 255;
    out[idx + 3] = eraseAlpha;
  }
  sctx.putImageData(imgData, 0, 0);

  const featherCanvas = document.createElement('canvas');
  featherCanvas.width = customerMask.width;
  featherCanvas.height = customerMask.height;
  const fctx = featherCanvas.getContext('2d');
  fctx.filter = strength >= 2 ? 'blur(7px)' : 'blur(5px)';
  const dilatePx = Math.max(3, Math.round(customerMask.width * (strength >= 2 ? 0.014 : 0.008)));
  fctx.drawImage(segCanvas, 0, 0, customerMask.width, customerMask.height);
  fctx.drawImage(segCanvas, -dilatePx, -dilatePx, customerMask.width + dilatePx * 2, customerMask.height + dilatePx * 2);
  fctx.drawImage(segCanvas, dilatePx, -dilatePx, customerMask.width, customerMask.height);
  fctx.drawImage(segCanvas, -dilatePx, dilatePx, customerMask.width, customerMask.height);
  fctx.filter = 'none';

  // Limit extra collar erase pass strictly to Florence-2 pinpointed bounding box(es)
  if (hasSurgicalBoxes) {
    const { boxes, canvasW, canvasH, photoTransform } = options;
    const boxMaskCanvas = document.createElement('canvas');
    boxMaskCanvas.width = customerMask.width;
    boxMaskCanvas.height = customerMask.height;
    const bctx = boxMaskCanvas.getContext('2d');

    const photoBase = getPhotoBaseSize(customerImg, canvasW, canvasH);
    const photoDrawW = photoBase.w * photoTransform.scale;
    const photoDrawH = photoBase.h * photoTransform.scale;

    bctx.save();
    bctx.translate(customerMask.width / 2, customerMask.height / 2);
    bctx.scale(customerMask.width / photoDrawW, customerMask.height / photoDrawH);
    bctx.rotate((-(photoTransform.rotation || 0) * Math.PI) / 180);
    bctx.translate(-(canvasW / 2 + photoTransform.x), -(canvasH / 2 + photoTransform.y));
    bctx.filter = 'blur(6px)';
    bctx.fillStyle = '#ffffff';
    for (const box of boxes) {
      const padX = canvasW * 0.008;
      const padY = canvasH * 0.008;
      const rx = Math.max(0, box.x1 * canvasW - padX);
      const ry = Math.max(0, box.y1 * canvasH - padY);
      const rw = Math.min(canvasW, box.x2 * canvasW + padX) - rx;
      const rh = Math.min(canvasH, box.y2 * canvasH + padY) - ry;
      if (rw > 0 && rh > 0) {
        bctx.fillRect(rx, ry, rw, rh);
      }
    }
    bctx.restore();

    fctx.globalCompositeOperation = 'destination-in';
    fctx.drawImage(boxMaskCanvas, 0, 0);
    fctx.globalCompositeOperation = 'source-over';
  }

  // Strictly protect Face-skin, Hair, and Central Neck under chin with smooth feathering
  const protectCanvas = buildNeckSafeProtectCanvas(seg, face);

  fctx.globalCompositeOperation = 'destination-out';
  fctx.filter = 'blur(4px)';
  fctx.drawImage(protectCanvas, 0, 0, customerMask.width, customerMask.height);

  const mctx = customerMask.getContext('2d');
  mctx.save();
  mctx.globalCompositeOperation = 'destination-out';
  mctx.drawImage(featherCanvas, 0, 0);
  mctx.restore();
  markCanvasDirty(customerMask, true);
}

/**
 * Pixel-exact excess outline & exposed shoulder/trapezius skin cleanup:
 * (A) Builds a smooth tapered neck-to-collar funnel anchored from jaw/cheeks directly into
 *     the suit PNG's real collar tips, healing neck/face pixels ONLY inside the funnel.
 * (B) Trims any stray customer pixels AND bare shoulder/trapezius skin poking outside the
 *     suit collar tips above the suit shoulders, while strictly protecting face & hair.
 */
export async function aiCleanupExcessOutlines(
  state,
  existingFace = null,
  existingSeg = null,
  options = null
) {
  const {
    width,
    height,
    customerImg,
    customerMask,
    photoTransform,
    attireImg,
    attireMask,
    attireTransform,
  } = state;

  if (!customerImg || !customerMask || !attireImg) {
    return { cleanedPixels: 0 };
  }

  const tightness = options?.tightness || 1;
  const manualMasks = options?.manualMasks || null;
  const [face, seg] = await Promise.all([
    existingFace ? Promise.resolve(existingFace) : detectFaceMetrics(customerImg),
    existingSeg ? Promise.resolve(existingSeg) : segmentCustomerClasses(customerImg),
  ]);
  const neck = detectCustomerNeckMetrics(customerImg, face, seg, width, height, photoTransform);
  const attireGeom = analyzeAttirePng(attireImg);

  const WORK_W = 480;
  const WORK_H = Math.max(1, Math.round((height / width) * WORK_W));
  const scaleToWork = WORK_W / width;

  const photoBase = getPhotoBaseSize(customerImg, width, height);
  const photoDrawW = photoBase.w * photoTransform.scale;
  const photoDrawH = photoBase.h * photoTransform.scale;

  // Compute exact export-space left & right suit collar tips
  let tipL;
  let tipR;
  if (attireGeom.hasNeckOpening) {
    tipL = projectAttirePointToExport(
      attireGeom.collarTipLeftXRatio,
      attireGeom.collarTipTopYRatio,
      attireImg,
      width,
      height,
      attireTransform
    );
    tipR = projectAttirePointToExport(
      attireGeom.collarTipRightXRatio,
      attireGeom.collarTipTopYRatio,
      attireImg,
      width,
      height,
      attireTransform
    );
  } else {
    tipL = { x: neck.neckLeftX - 4, y: neck.chinPt.y + neck.faceHeightCanvas * 0.24 };
    tipR = { x: neck.neckRightX + 4, y: neck.chinPt.y + neck.faceHeightCanvas * 0.24 };
  }

  const minHalfNeck = neck.faceWidthCanvas * 0.23;
  const tuckPx = tightness >= 2 ? 4 : 1;
  const tipLeftX = Math.min(neck.neckCenterX - minHalfNeck, tipL.x + tuckPx);
  const tipRightX = Math.max(neck.neckCenterX + minHalfNeck, tipR.x - tuckPx);
  const earBottomWorkY =
    (Math.max(neck.leftCheekPt.y, neck.rightCheekPt.y) + neck.faceHeightCanvas * 0.14) * scaleToWork;

  // Build exact 36-point MediaPipe jawline polygon mask in WORK space (never spills below jaw onto collarbone!)
  const faceOvalWork = document.createElement('canvas');
  faceOvalWork.width = WORK_W;
  faceOvalWork.height = WORK_H;
  const foCtx = faceOvalWork.getContext('2d', { willReadFrequently: true });
  foCtx.save();
  foCtx.filter = 'blur(2px)';
  foCtx.fillStyle = '#ffffff';
  foCtx.strokeStyle = '#ffffff';
  foCtx.lineWidth = 6;
  foCtx.lineJoin = 'round';
  if (Array.isArray(face.faceOval) && face.faceOval.length >= 10) {
    foCtx.beginPath();
    face.faceOval.forEach((pt, i) => {
      const cpt = photoNormToCanvas(pt.x, pt.y, customerImg, width, height, photoTransform);
      if (i === 0) foCtx.moveTo(cpt.x * scaleToWork, cpt.y * scaleToWork);
      else foCtx.lineTo(cpt.x * scaleToWork, cpt.y * scaleToWork);
    });
    foCtx.closePath();
    foCtx.fill();
    foCtx.stroke();
  }
  foCtx.restore();
  const faceOvalWorkData = foCtx.getImageData(0, 0, WORK_W, WORK_H).data;

  // Build strict vertical collar-corridor mask in WORK space:
  // Full width above ears; strictly [tipLeftX .. tipRightX] below earBottomWorkY so collarbone bumps are trimmed!
  const neckCorridorWork = document.createElement('canvas');
  neckCorridorWork.width = WORK_W;
  neckCorridorWork.height = WORK_H;
  const ncCtx = neckCorridorWork.getContext('2d', { willReadFrequently: true });
  ncCtx.save();
  ncCtx.filter = 'blur(2px)';
  ncCtx.fillStyle = '#ffffff';
  ncCtx.fillRect(0, 0, WORK_W, earBottomWorkY);
  const corrLeft = tipLeftX * scaleToWork;
  const corrW = Math.max(4, (tipRightX - tipLeftX) * scaleToWork);
  ncCtx.fillRect(corrLeft, Math.max(0, earBottomWorkY - 4), corrW, WORK_H - Math.max(0, earBottomWorkY - 4));
  ncCtx.restore();
  const neckCorridorData = ncCtx.getImageData(0, 0, WORK_W, WORK_H).data;

  // Step A: Smoothly heal faceOval, hair, and bodySkin ONLY inside the strict collar corridor
  const bodyHealSeg = document.createElement('canvas');
  bodyHealSeg.width = seg.w;
  bodyHealSeg.height = seg.h;
  const bhsCtx = bodyHealSeg.getContext('2d');
  const bhsId = bhsCtx.createImageData(seg.w, seg.h);
  for (let i = 0; i < seg.w * seg.h; i++) {
    const idx = i * 4;
    bhsId.data[idx] = 255;
    bhsId.data[idx + 1] = 255;
    bhsId.data[idx + 2] = 255;
    bhsId.data[idx + 3] = seg.bodySkin[i] > 0.3 ? 255 : 0;
  }
  bhsCtx.putImageData(bhsId, 0, 0);

  const bodyHealWork = document.createElement('canvas');
  bodyHealWork.width = WORK_W;
  bodyHealWork.height = WORK_H;
  const bhwCtx = bodyHealWork.getContext('2d');
  bhwCtx.translate((width / 2 + photoTransform.x) * scaleToWork, (height / 2 + photoTransform.y) * scaleToWork);
  if (photoTransform.rotation) {
    bhwCtx.rotate((photoTransform.rotation * Math.PI) / 180);
  }
  bhwCtx.drawImage(
    bodyHealSeg,
    (-photoDrawW / 2) * scaleToWork,
    (-photoDrawH / 2) * scaleToWork,
    photoDrawW * scaleToWork,
    photoDrawH * scaleToWork
  );
  bhwCtx.globalCompositeOperation = 'destination-in';
  bhwCtx.setTransform(1, 0, 0, 1, 0, 0);
  bhwCtx.drawImage(neckCorridorWork, 0, 0);

  const hairHealSeg = document.createElement('canvas');
  hairHealSeg.width = seg.w;
  hairHealSeg.height = seg.h;
  const hhsCtx = hairHealSeg.getContext('2d');
  const hhsId = hhsCtx.createImageData(seg.w, seg.h);
  for (let i = 0; i < seg.w * seg.h; i++) {
    const idx = i * 4;
    hhsId.data[idx] = 255;
    hhsId.data[idx + 1] = 255;
    hhsId.data[idx + 2] = 255;
    hhsId.data[idx + 3] = seg.hair[i] > 0.35 ? 255 : 0;
  }
  hhsCtx.putImageData(hhsId, 0, 0);

  const mctx = customerMask.getContext('2d');
  mctx.save();
  mctx.globalCompositeOperation = 'source-over';
  mctx.filter = 'blur(3px)';
  mctx.drawImage(hairHealSeg, 0, 0, customerMask.width, customerMask.height);
  mctx.translate(customerMask.width / 2, customerMask.height / 2);
  mctx.scale(customerMask.width / photoDrawW, customerMask.height / photoDrawH);
  mctx.rotate((-(photoTransform.rotation || 0) * Math.PI) / 180);
  mctx.translate(-(width / 2 + photoTransform.x), -(height / 2 + photoTransform.y));
  mctx.scale(width / WORK_W, height / WORK_H);
  mctx.drawImage(faceOvalWork, 0, 0);
  mctx.drawImage(bodyHealWork, 0, 0);
  mctx.restore();
  markCanvasDirty(customerMask, true);

  if (manualMasks?.customerErase) {
    applyManualMaskOverrides(customerMask, manualMasks.customerErase, null);
  }

  // Step B: Find stray outlines & bare collarbone/trapezius skin outside [tipLeftX .. tipRightX]
  const maskedCust = document.createElement('canvas');
  maskedCust.width = customerMask.width;
  maskedCust.height = customerMask.height;
  const mcCtx = maskedCust.getContext('2d');
  mcCtx.drawImage(customerImg, 0, 0, maskedCust.width, maskedCust.height);
  mcCtx.globalCompositeOperation = 'destination-in';
  mcCtx.drawImage(customerMask, 0, 0, maskedCust.width, maskedCust.height);

  const custWork = document.createElement('canvas');
  custWork.width = WORK_W;
  custWork.height = WORK_H;
  const cwCtx = custWork.getContext('2d', { willReadFrequently: true });
  cwCtx.translate((width / 2 + photoTransform.x) * scaleToWork, (height / 2 + photoTransform.y) * scaleToWork);
  if (photoTransform.rotation) {
    cwCtx.rotate((photoTransform.rotation * Math.PI) / 180);
  }
  cwCtx.drawImage(
    maskedCust,
    (-photoDrawW / 2) * scaleToWork,
    (-photoDrawH / 2) * scaleToWork,
    photoDrawW * scaleToWork,
    photoDrawH * scaleToWork
  );
  const custData = cwCtx.getImageData(0, 0, WORK_W, WORK_H).data;

  // Render masked suit into WORK space
  const maskedSuit = document.createElement('canvas');
  maskedSuit.width = attireMask ? attireMask.width : 360;
  maskedSuit.height = attireMask ? attireMask.height : 300;
  const msCtx = maskedSuit.getContext('2d');
  msCtx.drawImage(attireImg, 0, 0, maskedSuit.width, maskedSuit.height);
  if (attireMask) {
    msCtx.globalCompositeOperation = 'destination-in';
    msCtx.drawImage(attireMask, 0, 0, maskedSuit.width, maskedSuit.height);
  }

  const attireBase = getAttireBaseSize(attireImg, width);
  const attireDrawW = attireBase.w * attireTransform.scale;
  const attireDrawH = attireBase.h * attireTransform.scale;

  const suitWork = document.createElement('canvas');
  suitWork.width = WORK_W;
  suitWork.height = WORK_H;
  const swCtx = suitWork.getContext('2d', { willReadFrequently: true });
  swCtx.translate((width / 2 + attireTransform.x) * scaleToWork, (height / 2 + attireTransform.y) * scaleToWork);
  if (attireTransform.rotation) {
    swCtx.rotate((attireTransform.rotation * Math.PI) / 180);
  }
  swCtx.drawImage(
    maskedSuit,
    (-attireDrawW / 2) * scaleToWork,
    (-attireDrawH / 2) * scaleToWork,
    attireDrawW * scaleToWork,
    attireDrawH * scaleToWork
  );
  const attireData = swCtx.getImageData(0, 0, WORK_W, WORK_H).data;

  const warpMaskToWork = (predicateFn, blurPx) => {
    const sc = document.createElement('canvas');
    sc.width = seg.w;
    sc.height = seg.h;
    const sctx = sc.getContext('2d');
    const id = sctx.createImageData(seg.w, seg.h);
    for (let i = 0; i < seg.w * seg.h; i++) {
      const idx = i * 4;
      id.data[idx] = 255;
      id.data[idx + 1] = 255;
      id.data[idx + 2] = 255;
      id.data[idx + 3] = predicateFn(i) ? 255 : 0;
    }
    sctx.putImageData(id, 0, 0);

    const out = document.createElement('canvas');
    out.width = WORK_W;
    out.height = WORK_H;
    const octx = out.getContext('2d', { willReadFrequently: true });
    octx.translate((width / 2 + photoTransform.x) * scaleToWork, (height / 2 + photoTransform.y) * scaleToWork);
    if (photoTransform.rotation) {
      octx.rotate((photoTransform.rotation * Math.PI) / 180);
    }
    octx.filter = `blur(${blurPx}px)`;
    octx.drawImage(
      sc,
      (-photoDrawW / 2) * scaleToWork,
      (-photoDrawH / 2) * scaleToWork,
      photoDrawW * scaleToWork,
      photoDrawH * scaleToWork
    );
    octx.filter = 'none';
    return octx.getImageData(0, 0, WORK_W, WORK_H).data;
  };

  const hairWorkData = warpMaskToWork((i) => seg.hair[i] > 0.28, 4);
  const bodyWorkData = warpMaskToWork((i) => seg.bodySkin[i] > 0.22, 3);

  const strayCanvas = document.createElement('canvas');
  strayCanvas.width = WORK_W;
  strayCanvas.height = WORK_H;
  const stCtx = strayCanvas.getContext('2d');
  const stData = stCtx.createImageData(WORK_W, WORK_H);

  let cleanedPixels = 0;

  for (let y = 0; y < WORK_H; y++) {
    for (let x = 0; x < WORK_W; x++) {
      const idx = (y * WORK_W + x) * 4;
      const aIdx = idx + 3;
      const custA = custData[aIdx];
      const suitA = attireData[aIdx];

      if (custA > 12 && suitA < 85 && y > earBottomWorkY) {
        const inFaceJaw = faceOvalWorkData[aIdx] >= 50;
        const isHair = hairWorkData[aIdx] >= 45;
        const isNeckInCorridor = bodyWorkData[aIdx] >= 40 && neckCorridorData[aIdx] >= 100;
        if (!inFaceJaw && !isHair && !isNeckInCorridor) {
          stData.data[idx] = 255;
          stData.data[idx + 1] = 255;
          stData.data[idx + 2] = 255;
          stData.data[idx + 3] = 255;
          cleanedPixels++;
        }
      }
    }
  }

  if (cleanedPixels === 0) {
    return { cleanedPixels: 0 };
  }

  stCtx.putImageData(stData, 0, 0);

  // Dilate softly in WORK space so faint anti-aliased fringe is also cleanly removed
  const dilatedWork = document.createElement('canvas');
  dilatedWork.width = WORK_W;
  dilatedWork.height = WORK_H;
  const dwCtx = dilatedWork.getContext('2d');
  dwCtx.filter = 'blur(2px)';
  for (const [ox, oy] of [
    [0, 0],
    [-2, 0],
    [2, 0],
    [0, -2],
    [0, 2],
  ]) {
    dwCtx.drawImage(strayCanvas, ox, oy);
  }
  dwCtx.filter = 'none';

  // Build upper-head + exact jawline protection mask in WORK space (never bleeds below jaw onto collarbone!)
  const upperHeadHairWork = document.createElement('canvas');
  upperHeadHairWork.width = WORK_W;
  upperHeadHairWork.height = WORK_H;
  const uhCtx = upperHeadHairWork.getContext('2d');
  const upperFaceSeg = document.createElement('canvas');
  upperFaceSeg.width = seg.w;
  upperFaceSeg.height = seg.h;
  const ufsCtx = upperFaceSeg.getContext('2d');
  const ufsId = ufsCtx.createImageData(seg.w, seg.h);
  for (let i = 0; i < seg.w * seg.h; i++) {
    const idx = i * 4;
    const keep = seg.hair[i] > 0.28 || seg.faceSkin[i] > 0.35;
    ufsId.data[idx] = 255;
    ufsId.data[idx + 1] = 255;
    ufsId.data[idx + 2] = 255;
    ufsId.data[idx + 3] = keep ? 255 : 0;
  }
  ufsCtx.putImageData(ufsId, 0, 0);

  uhCtx.translate((width / 2 + photoTransform.x) * scaleToWork, (height / 2 + photoTransform.y) * scaleToWork);
  if (photoTransform.rotation) {
    uhCtx.rotate((photoTransform.rotation * Math.PI) / 180);
  }
  uhCtx.drawImage(
    upperFaceSeg,
    (-photoDrawW / 2) * scaleToWork,
    (-photoDrawH / 2) * scaleToWork,
    photoDrawW * scaleToWork,
    photoDrawH * scaleToWork
  );
  // Clip faceSkin strictly above earBottomWorkY (protects ears without spilling below jaw) while keeping all hair
  const hairOnlyWork = warpMaskToWork((i) => seg.hair[i] > 0.28, 3);
  const hairOnlyCanvas = document.createElement('canvas');
  hairOnlyCanvas.width = WORK_W;
  hairOnlyCanvas.height = WORK_H;
  const hocCtx = hairOnlyCanvas.getContext('2d');
  const hocId = hocCtx.createImageData(WORK_W, WORK_H);
  hocId.data.set(hairOnlyWork);
  hocCtx.putImageData(hocId, 0, 0);

  uhCtx.setTransform(1, 0, 0, 1, 0, 0);
  uhCtx.clearRect(0, earBottomWorkY, WORK_W, WORK_H - earBottomWorkY);
  uhCtx.drawImage(faceOvalWork, 0, 0);
  uhCtx.drawImage(hairOnlyCanvas, 0, 0);

  // Project stray erase mask into customerMask coordinates, subtracting exact jawline + hair protection
  const eraseMaskCanvas = document.createElement('canvas');
  eraseMaskCanvas.width = customerMask.width;
  eraseMaskCanvas.height = customerMask.height;
  const emCtx = eraseMaskCanvas.getContext('2d');

  emCtx.save();
  emCtx.translate(customerMask.width / 2, customerMask.height / 2);
  emCtx.scale(customerMask.width / photoDrawW, customerMask.height / photoDrawH);
  emCtx.rotate((-(photoTransform.rotation || 0) * Math.PI) / 180);
  emCtx.translate(-(width / 2 + photoTransform.x), -(height / 2 + photoTransform.y));
  emCtx.scale(width / WORK_W, height / WORK_H);
  emCtx.drawImage(dilatedWork, 0, 0);
  emCtx.globalCompositeOperation = 'destination-out';
  emCtx.filter = 'blur(2px)';
  emCtx.drawImage(upperHeadHairWork, 0, 0);
  emCtx.restore();

  mctx.save();
  mctx.globalCompositeOperation = 'destination-out';
  mctx.drawImage(eraseMaskCanvas, 0, 0);
  mctx.restore();
  markCanvasDirty(customerMask, true);

  if (manualMasks) {
    applyManualMaskOverrides(
      customerMask,
      manualMasks.customerErase,
      manualMasks.customerRestore
    );
  }

  return { cleanedPixels };
}

/**
 * AI Reveal Hair Over Suit:
 * Erases attireMask wherever detected Hair (class 1) overlaps the suit shoulders.
 */
export async function aiRevealHairOverSuit(
  customerImg,
  attireImg,
  attireMask,
  canvasW,
  canvasH,
  photoTransform,
  attireTransform
) {
  if (!customerImg || !attireImg || !attireMask) return;
  const seg = await segmentCustomerClasses(customerImg);

  const hairSegCanvas = document.createElement('canvas');
  hairSegCanvas.width = seg.w;
  hairSegCanvas.height = seg.h;
  const hctx = hairSegCanvas.getContext('2d');
  const hData = hctx.createImageData(seg.w, seg.h);
  for (let i = 0; i < seg.w * seg.h; i++) {
    const prob = seg.hair[i];
    const alpha = prob > 0.42 ? Math.min(255, Math.round(((prob - 0.35) / 0.4) * 255)) : 0;
    const idx = i * 4;
    hData.data[idx] = 255;
    hData.data[idx + 1] = 255;
    hData.data[idx + 2] = 255;
    hData.data[idx + 3] = alpha;
  }
  hctx.putImageData(hData, 0, 0);

  const exportHairCanvas = document.createElement('canvas');
  exportHairCanvas.width = canvasW;
  exportHairCanvas.height = canvasH;
  const ectx = exportHairCanvas.getContext('2d');
  const photoBase = getPhotoBaseSize(customerImg, canvasW, canvasH);
  const photoDrawW = photoBase.w * photoTransform.scale;
  const photoDrawH = photoBase.h * photoTransform.scale;
  ectx.save();
  ectx.translate(canvasW / 2 + photoTransform.x, canvasH / 2 + photoTransform.y);
  if (photoTransform.rotation) {
    ectx.rotate((photoTransform.rotation * Math.PI) / 180);
  }
  ectx.filter = 'blur(3px)';
  ectx.drawImage(hairSegCanvas, -photoDrawW / 2, -photoDrawH / 2, photoDrawW, photoDrawH);
  ectx.restore();

  const attireBase = getAttireBaseSize(attireImg, canvasW);
  const attireDrawW = attireBase.w * attireTransform.scale;
  const attireDrawH = attireBase.h * attireTransform.scale;
  const attireCenterX = canvasW / 2 + attireTransform.x;
  const attireCenterY = canvasH / 2 + attireTransform.y;

  const amCtx = attireMask.getContext('2d');
  amCtx.save();
  amCtx.globalCompositeOperation = 'destination-out';
  amCtx.translate(attireMask.width / 2, attireMask.height / 2);
  amCtx.scale(attireMask.width / attireDrawW, attireMask.height / attireDrawH);
  amCtx.rotate((-attireTransform.rotation * Math.PI) / 180);
  amCtx.translate(-attireCenterX, -attireCenterY);
  amCtx.drawImage(exportHairCanvas, 0, 0);
  amCtx.restore();
  markCanvasDirty(attireMask, true);
}

/**
 * Analyze Face-skin luminance & contrast to recommend studio-balanced brightness/contrast.
 */
function analyzeFaceLighting(customerImg, seg, photoAdjustments) {
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = seg.w;
  sampleCanvas.height = seg.h;
  const ctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  ctx.filter = `brightness(${photoAdjustments.brightness}%) contrast(${photoAdjustments.contrast}%)`;
  ctx.drawImage(customerImg, 0, 0, seg.w, seg.h);
  const { data } = ctx.getImageData(0, 0, seg.w, seg.h);

  let sum = 0;
  let sumSq = 0;
  let count = 0;

  for (let i = 0; i < seg.w * seg.h; i++) {
    if (seg.faceSkin[i] > 0.65) {
      const idx = i * 4;
      const luma = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      sum += luma;
      sumSq += luma * luma;
      count++;
    }
  }

  if (count < 30) {
    return { meanLuma: 155, stdDev: 30, ok: true, targetBrightness: photoAdjustments.brightness, targetContrast: photoAdjustments.contrast };
  }

  const meanLuma = sum / count;
  const variance = Math.max(0, sumSq / count - meanLuma * meanLuma);
  const stdDev = Math.sqrt(variance);

  // Ideal studio ID skin luminance sits cleanly between 132 and 196
  let targetBrightness = photoAdjustments.brightness;
  let targetContrast = photoAdjustments.contrast;

  if (meanLuma < 126) {
    const boost = Math.min(28, Math.round(((148 - meanLuma) / 148) * 55));
    targetBrightness = Math.min(138, photoAdjustments.brightness + boost);
  } else if (meanLuma > 205) {
    const dim = Math.min(20, Math.round(((meanLuma - 185) / 185) * 45));
    targetBrightness = Math.max(78, photoAdjustments.brightness - dim);
  }

  if (stdDev < 20 && photoAdjustments.contrast < 112) {
    targetContrast = Math.min(114, photoAdjustments.contrast + 8);
  }

  const ok = meanLuma >= 126 && meanLuma <= 205 && stdDev >= 18;
  return { meanLuma, stdDev, ok, targetBrightness, targetContrast };
}

/**
 * Pixel-level QA Detector:
 * Measures (1) visible customer Clothes pixels leaking OUTSIDE the suit silhouette,
 * (2) actual stray cutout outline pixels (e.g. ghost shoulder lines) outside the suit,
 * (3) neck-to-collar horizontal offset & transparent collar gap, and
 * (4) customer Hair pixels clipped BEHIND the suit shoulders.
 */
function measureMaskOverlapMetrics(state, face, seg) {
  const QA_W = 300;
  const QA_H = Math.round((state.height / state.width) * QA_W);
  const scaleToQa = QA_W / state.width;

  const {
    width,
    height,
    customerImg,
    customerMask,
    photoTransform,
    attireImg,
    attireMask,
    attireTransform,
  } = state;

  const neck = detectCustomerNeckMetrics(customerImg, face, seg, width, height, photoTransform);
  const photoBase = getPhotoBaseSize(customerImg, width, height);
  const photoDrawW = photoBase.w * photoTransform.scale * scaleToQa;
  const photoDrawH = photoBase.h * photoTransform.scale * scaleToQa;

  // 1. Render effective visible Clothes, Face, Hair, Body into QA export space
  const drawMaskedSegClass = (probArray, threshold) => {
    const sc = document.createElement('canvas');
    sc.width = seg.w;
    sc.height = seg.h;
    const sctx = sc.getContext('2d');
    const id = sctx.createImageData(seg.w, seg.h);
    for (let i = 0; i < seg.w * seg.h; i++) {
      const idx = i * 4;
      id.data[idx] = 255;
      id.data[idx + 1] = 255;
      id.data[idx + 2] = 255;
      id.data[idx + 3] = probArray[i] > threshold ? 255 : 0;
    }
    sctx.putImageData(id, 0, 0);

    if (customerMask) {
      sctx.globalCompositeOperation = 'destination-in';
      sctx.drawImage(customerMask, 0, 0, seg.w, seg.h);
    }

    const out = document.createElement('canvas');
    out.width = QA_W;
    out.height = QA_H;
    const octx = out.getContext('2d', { willReadFrequently: true });
    octx.translate((width / 2 + photoTransform.x) * scaleToQa, (height / 2 + photoTransform.y) * scaleToQa);
    if (photoTransform.rotation) {
      octx.rotate((photoTransform.rotation * Math.PI) / 180);
    }
    octx.drawImage(sc, -photoDrawW / 2, -photoDrawH / 2, photoDrawW, photoDrawH);
    return octx.getImageData(0, 0, QA_W, QA_H).data;
  };

  const clothesPixels = drawMaskedSegClass(seg.clothes, 0.42);
  const hairPixels = drawMaskedSegClass(seg.hair, 0.55);
  const facePixels = drawMaskedSegClass(seg.faceSkin, 0.38);
  const bodyPixels = drawMaskedSegClass(seg.bodySkin, 0.38);

  // Render actual visible customer alpha (catches ghost shoulder outlines missed by seg.clothes)
  const maskedCust = document.createElement('canvas');
  maskedCust.width = customerMask ? customerMask.width : 300;
  maskedCust.height = customerMask ? customerMask.height : 300;
  const mcCtx = maskedCust.getContext('2d');
  mcCtx.drawImage(customerImg, 0, 0, maskedCust.width, maskedCust.height);
  if (customerMask) {
    mcCtx.globalCompositeOperation = 'destination-in';
    mcCtx.drawImage(customerMask, 0, 0, maskedCust.width, maskedCust.height);
  }
  const custQa = document.createElement('canvas');
  custQa.width = QA_W;
  custQa.height = QA_H;
  const cqCtx = custQa.getContext('2d', { willReadFrequently: true });
  cqCtx.translate((width / 2 + photoTransform.x) * scaleToQa, (height / 2 + photoTransform.y) * scaleToQa);
  if (photoTransform.rotation) {
    cqCtx.rotate((photoTransform.rotation * Math.PI) / 180);
  }
  cqCtx.drawImage(maskedCust, -photoDrawW / 2, -photoDrawH / 2, photoDrawW, photoDrawH);
  const customerVisiblePixels = cqCtx.getImageData(0, 0, QA_W, QA_H).data;

  // 2. Render effective visible Attire alpha into QA export space
  let attirePixels = null;
  let attireGeom = null;
  let attireDrawW = 0;
  let attireDrawH = 0;
  if (attireImg) {
    attireGeom = analyzeAttirePng(attireImg);
    const ac = document.createElement('canvas');
    ac.width = QA_W;
    ac.height = QA_H;
    const actx = ac.getContext('2d', { willReadFrequently: true });

    const maskedSuit = document.createElement('canvas');
    maskedSuit.width = attireMask ? attireMask.width : 240;
    maskedSuit.height = attireMask ? attireMask.height : 200;
    const msCtx = maskedSuit.getContext('2d');
    msCtx.drawImage(attireImg, 0, 0, maskedSuit.width, maskedSuit.height);
    if (attireMask) {
      msCtx.globalCompositeOperation = 'destination-in';
      msCtx.drawImage(attireMask, 0, 0, maskedSuit.width, maskedSuit.height);
    }

    const attireBase = getAttireBaseSize(attireImg, width);
    attireDrawW = attireBase.w * attireTransform.scale;
    attireDrawH = attireBase.h * attireTransform.scale;
    const drawW = attireDrawW * scaleToQa;
    const drawH = attireDrawH * scaleToQa;
    actx.translate((width / 2 + attireTransform.x) * scaleToQa, (height / 2 + attireTransform.y) * scaleToQa);
    if (attireTransform.rotation) {
      actx.rotate((attireTransform.rotation * Math.PI) / 180);
    }
    actx.drawImage(maskedSuit, -drawW / 2, -drawH / 2, drawW, drawH);
    attirePixels = actx.getImageData(0, 0, QA_W, QA_H).data;
  }

  let exposedShirtCount = 0;
  let excessOutlineCount = 0;
  let hairBehindSuitCount = 0;
  const totalPixels = QA_W * QA_H;

  const jawQaY = neck.jawSafeBottomY * scaleToQa;
  const neckCenterQaX = neck.neckCenterX * scaleToQa;
  const neckGuardHalfW = (neck.neckHalfWidth + 12) * scaleToQa;

  const leftBounds = { minX: QA_W, minY: QA_H, maxX: 0, maxY: 0, count: 0 };
  const rightBounds = { minX: QA_W, minY: QA_H, maxX: 0, maxY: 0, count: 0 };

  if (attirePixels) {
    for (let y = 0; y < QA_H; y++) {
      for (let x = 0; x < QA_W; x++) {
        const i = y * QA_W + x;
        const aIdx = i * 4 + 3;
        const hasClothes = clothesPixels[aIdx] > 120;
        const hasHair = hairPixels[aIdx] > 120;
        const hasSuit = attirePixels[aIdx] > 90;
        const custA = customerVisiblePixels[aIdx];

        if (hasClothes && !hasSuit) {
          exposedShirtCount++;
        }
        if (hasHair && hasSuit && y > QA_H * 0.42) {
          hairBehindSuitCount++;
        }

        // Actual stray cutout outline pixels outside suit below jaw
        if (custA > 18 && attirePixels[aIdx] < 85 && y > jawQaY) {
          const isFace = facePixels[aIdx] > 65;
          const isHair = hairPixels[aIdx] > 70;
          const isCentralNeck = Math.abs(x - neckCenterQaX) <= neckGuardHalfW && bodyPixels[aIdx] > 60;
          if (!isFace && !isHair && !isCentralNeck) {
            excessOutlineCount++;
            const bucket = x < neckCenterQaX ? leftBounds : rightBounds;
            bucket.count++;
            if (x < bucket.minX) bucket.minX = x;
            if (x > bucket.maxX) bucket.maxX = x;
            if (y < bucket.minY) bucket.minY = y;
            if (y > bucket.maxY) bucket.maxY = y;
          }
        }
      }
    }
  }

  const excessOutlineBoxes = [];
  for (const b of [leftBounds, rightBounds]) {
    if (b.count >= 8 && b.maxX > b.minX && b.maxY > b.minY) {
      excessOutlineBoxes.push({
        label: 'excess outline',
        x1: Math.max(0, b.minX / QA_W - 0.015),
        y1: Math.max(0, b.minY / QA_H - 0.015),
        x2: Math.min(1, b.maxX / QA_W + 0.015),
        y2: Math.min(1, b.maxY / QA_H + 0.015),
      });
    }
  }

  // Measure neck-to-collar horizontal offset & transparent background gap inside collar opening
  let neckCollarOffsetPx = 0;
  let collarGapCount = 0;
  let collarGapRatio = 0;
  let collarGapBox = null;

  if (attireImg && attireGeom && attirePixels) {
    const openCenterRatio = attireGeom.hasNeckOpening
      ? attireGeom.neckOpenCenterXRatio
      : attireGeom.centerOffsetXRatio;
    const suitOpenCenterX = width / 2 + attireTransform.x + openCenterRatio * attireDrawW;
    neckCollarOffsetPx = Math.abs(suitOpenCenterX - neck.neckCenterX);

    if (attireGeom.hasNeckOpening) {
      const suitCenterY = height / 2 + attireTransform.y;
      const openTopY = suitCenterY + (attireGeom.collarTopYRatio - 0.5) * attireDrawH;
      const openBotY = suitCenterY + (attireGeom.neckBottomYRatio - 0.5) * attireDrawH;
      const openHalfW = (attireGeom.neckOpenWidthRatio * attireDrawW) / 2;

      const gx1 = Math.max(0, Math.floor((suitOpenCenterX - openHalfW * 0.9) * scaleToQa));
      const gx2 = Math.min(QA_W - 1, Math.ceil((suitOpenCenterX + openHalfW * 0.9) * scaleToQa));
      const gy1 = Math.max(0, Math.floor((openTopY + (openBotY - openTopY) * 0.15) * scaleToQa));
      const gy2 = Math.min(QA_H - 1, Math.ceil(openBotY * scaleToQa));

      let area = 0;
      let minGX = QA_W;
      let minGY = QA_H;
      let maxGX = 0;
      let maxGY = 0;

      for (let y = gy1; y <= gy2; y++) {
        for (let x = gx1; x <= gx2; x++) {
          area++;
          const aIdx = (y * QA_W + x) * 4 + 3;
          if (customerVisiblePixels[aIdx] < 45 && attirePixels[aIdx] < 80) {
            collarGapCount++;
            if (x < minGX) minGX = x;
            if (x > maxGX) maxGX = x;
            if (y < minGY) minGY = y;
            if (y > maxGY) maxGY = y;
          }
        }
      }

      collarGapRatio = area > 0 ? collarGapCount / area : 0;
      if (collarGapRatio > 0.08 && collarGapCount >= 14 && maxGX > minGX && maxGY > minGY) {
        collarGapBox = {
          label: 'collar gap',
          x1: Math.max(0, minGX / QA_W - 0.012),
          y1: Math.max(0, minGY / QA_H - 0.012),
          x2: Math.min(1, maxGX / QA_W + 0.012),
          y2: Math.min(1, maxGY / QA_H + 0.012),
        };
      }
    }
  }

  return {
    exposedShirtRatio: exposedShirtCount / totalPixels,
    hairBehindSuitRatio: hairBehindSuitCount / totalPixels,
    excessOutlineCount,
    excessOutlineBoxes,
    neckCollarOffsetPx,
    collarGapCount,
    collarGapRatio,
    collarGapBox,
    neck,
  };
}

/**
 * 6-Point Local AI Quality Inspector:
 * Evaluates the current ID photo composition and returns a PASS/FAIL report + exact recommended fixes.
 */
export async function inspectIdPhotoQuality(state) {
  const {
    width,
    height,
    cropRatioId,
    customerImg,
    photoTransform,
    photoAdjustments,
    attireImg,
    attireTransform,
  } = state;

  if (!customerImg) {
    throw new Error('Upload a customer photo first.');
  }

  const [face, seg] = await Promise.all([
    detectFaceMetrics(customerImg),
    segmentCustomerClasses(customerImg),
  ]);

  const idealPhoto = await computeAutoCenterPhoto(customerImg, width, height, cropRatioId);
  const idealAttire = attireImg
    ? await computeAutoFitAttire(customerImg, attireImg, width, height, photoTransform, face, seg)
    : null;
  const overlap = measureMaskOverlapMetrics(state, face, seg);

  const checks = [];

  // 1. Head Straighten (Roll) Check
  const effectiveRoll = face.rollDeg + (photoTransform.rotation || 0);
  const straightenPass = Math.abs(effectiveRoll) <= 2.0;
  checks.push({
    id: 'straighten',
    label: 'Head Level',
    status: straightenPass ? 'pass' : 'fail',
    detail: straightenPass
      ? 'Head is level and upright'
      : `Head tilted ${effectiveRoll.toFixed(1)}° — needs straightening`,
  });

  // 2. Eye Level & Framing Check
  const isPassport = cropRatioId === 'passport';
  const targetHeadCenterY = isPassport ? height * 0.37 : height * 0.42;
  const targetHeadRadiusY = isPassport ? height * 0.235 : height * 0.275;
  const targetEyeY = targetHeadCenterY - targetHeadRadiusY * (isPassport ? 0.04 : 0.06);

  const curEye = photoNormToCanvas(face.eyeMidX, face.eyeMidY, customerImg, width, height, photoTransform);
  const eyeErrX = Math.abs(curEye.x - width / 2);
  const eyeErrY = Math.abs(curEye.y - targetEyeY);
  const scaleErr = Math.abs(photoTransform.scale - idealPhoto.photoTransform.scale) / idealPhoto.photoTransform.scale;

  const framingPass = eyeErrX <= width * 0.045 && eyeErrY <= height * 0.05 && scaleErr <= 0.16;
  checks.push({
    id: 'framing',
    label: 'Eye Level & Framing',
    status: framingPass ? 'pass' : 'fail',
    detail: framingPass
      ? 'Face centered on Eye Level guide'
      : 'Eyes or head size off-center from ID guide',
  });

  // 3. Suit Collar & Shoulder Fit Check (tight tolerances + real collar-gap & neck-offset detection)
  let attireFitPass = true;
  const hasCollarGap = overlap.collarGapRatio > 0.08 && overlap.collarGapCount >= 14;
  if (attireImg && idealAttire) {
    const dx = Math.abs(attireTransform.x - idealAttire.x);
    const dy = Math.abs(attireTransform.y - idealAttire.y);
    const ds = Math.abs(attireTransform.scale - idealAttire.scale) / idealAttire.scale;
    const dr = Math.abs(attireTransform.rotation - idealAttire.rotation);
    attireFitPass =
      dx <= 16 &&
      dy <= 20 &&
      ds <= 0.085 &&
      dr <= 2.5 &&
      overlap.neckCollarOffsetPx <= 14 &&
      !hasCollarGap;

    let reason = 'Suit aligned cleanly to neck & shoulders';
    if (!attireFitPass) {
      if (hasCollarGap) reason = 'Gap or misalignment visible between neck and suit collar';
      else if (overlap.neckCollarOffsetPx > 14) reason = 'Suit collar off-center from neck';
      else if (attireTransform.y - idealAttire.y > 20) reason = 'Suit sits too low under chin';
      else if (idealAttire.y - attireTransform.y > 20) reason = 'Suit sits too high over chin';
      else if (ds > 0.085) reason = 'Suit width needs scaling to match shoulders';
      else reason = 'Suit slightly off-center from neck';
    }
    checks.push({
      id: 'attire_fit',
      label: 'Suit Collar & Shoulders',
      status: attireFitPass ? 'pass' : 'fail',
      detail: reason,
    });
  } else {
    checks.push({
      id: 'attire_fit',
      label: 'Suit Collar & Shoulders',
      status: 'skip',
      detail: 'No formal attire selected',
    });
  }

  // 4 & 5. Pixel-Level Shirt Leakage, Excess Outlines & Hair Overlap Checks
  const hasExcessOutlines = overlap.excessOutlineCount >= 14;
  const shirtLeakPass = !attireImg || (overlap.exposedShirtRatio <= 0.0018 && !hasExcessOutlines);
  checks.push({
    id: 'shirt_leak',
    label: 'Old Shirt / Collar Cleanup',
    status: !attireImg ? 'skip' : shirtLeakPass ? 'pass' : 'fail',
    detail: !attireImg
      ? 'No overlay applied'
      : shirtLeakPass
      ? 'No sticking-out original shirt or outline detected'
      : hasExcessOutlines
      ? 'Excess shoulder/shirt outline visible outside suit — needs cleanup'
      : 'Original shirt/collar peeking out around suit',
  });

  const hairFrontPass = !attireImg || overlap.hairBehindSuitRatio <= 0.006;
  checks.push({
    id: 'hair_front',
    label: 'Hair Over Shoulders',
    status: !attireImg ? 'skip' : hairFrontPass ? 'pass' : 'fail',
    detail: !attireImg
      ? 'No overlay applied'
      : hairFrontPass
      ? 'Hairline blends naturally'
      : 'Long hair detected behind suit shoulders',
  });

  // 6. Studio Lighting & Suit Match Check
  const lighting = analyzeFaceLighting(customerImg, seg, photoAdjustments);
  checks.push({
    id: 'lighting',
    label: 'Studio Lighting',
    status: lighting.ok ? 'pass' : 'fail',
    detail: lighting.ok
      ? 'Face exposure looks clean & balanced'
      : lighting.meanLuma < 126
      ? 'Selfie is slightly dim — brightening recommended'
      : lighting.meanLuma > 205
      ? 'Selfie is slightly overexposed — softening recommended'
      : 'Low contrast — slight studio boost recommended',
  });

  const issueBoxes = [];
  if (attireImg) {
    for (const box of overlap.excessOutlineBoxes) {
      issueBoxes.push(box);
    }
    if (overlap.collarGapBox) {
      issueBoxes.push(overlap.collarGapBox);
    } else if (!attireFitPass && overlap.neck) {
      const { neck } = overlap;
      issueBoxes.push({
        label: 'neck/suit alignment',
        x1: Math.max(0, (neck.neckLeftX - 40) / width),
        y1: Math.max(0, (neck.chinPt.y - 10) / height),
        x2: Math.min(1, (neck.neckRightX + 40) / width),
        y2: Math.min(1, (neck.chinPt.y + neck.faceHeightCanvas * 0.45) / height),
      });
    }
  }

  const activeChecks = checks.filter((c) => c.status !== 'skip');
  const passedCount = activeChecks.filter((c) => c.status === 'pass').length;
  const score = activeChecks.length > 0 ? Math.round((passedCount / activeChecks.length) * 100) : 100;
  const passed = passedCount === activeChecks.length;

  return {
    passed,
    score,
    checks,
    issueBoxes,
    recommendations: {
      photoTransform: !framingPass || !straightenPass ? idealPhoto.photoTransform : null,
      attireTransform: attireImg && !attireFitPass ? idealAttire : null,
      eraseShirt: Boolean(attireImg && !shirtLeakPass),
      cleanExcessOutlines: Boolean(attireImg && (!shirtLeakPass || !attireFitPass)),
      revealHair: Boolean(attireImg && !hairFrontPass),
      photoAdjustments: !lighting.ok
        ? { brightness: lighting.targetBrightness, contrast: lighting.targetContrast }
        : null,
      attireBrightness:
        !lighting.ok && lighting.targetBrightness > photoAdjustments.brightness
          ? Math.min(115, attireTransform.brightness + 4)
          : null,
    },
  };
}

/**
 * Closed-Loop AI Quality Inspector & Auto-Fixer:
 * Inspects → applies targeted fixes → re-inspects (up to 2 adjustment passes) until PASS.
 */
export async function runAiQaAutoFixLoop(initialState, onProgress) {
  let workingState = {
    ...initialState,
    photoTransform: { ...initialState.photoTransform },
    photoAdjustments: { ...initialState.photoAdjustments },
    attireTransform: { ...initialState.attireTransform },
  };

  onProgress?.('Inspecting framing, shoulders, collar & lighting...');
  let report = await inspectIdPhotoQuality(workingState);

  if (report.passed) {
    return {
      report,
      photoTransform: workingState.photoTransform,
      photoAdjustments: workingState.photoAdjustments,
      attireTransform: workingState.attireTransform,
      didModify: false,
      didModifyMasks: false,
      passesRun: 1,
    };
  }

  let didModify = false;
  let didModifyMasks = false;
  let passesRun = 1;

  for (let pass = 1; pass <= 2; pass++) {
    const rec = report.recommendations;
    onProgress?.(
      pass === 1
        ? 'Applying AI fixes (framing, suit fit, outline cleanup & lighting)...'
        : 'Running second AI polish pass...'
    );

    // 1. Straighten & Frame Photo first (since attire depends on photo position!)
    if (rec.photoTransform) {
      workingState.photoTransform = { ...rec.photoTransform };
      didModify = true;
    }

    // 2. Re-compute & apply Neck + Pose + Face Attire Fit using updated photoTransform
    let attireMoved = false;
    if (workingState.attireImg && (rec.attireTransform || rec.photoTransform)) {
      const refit = await computeAutoFitAttire(
        workingState.customerImg,
        workingState.attireImg,
        workingState.width,
        workingState.height,
        workingState.photoTransform
      );
      workingState.attireTransform = {
        ...workingState.attireTransform,
        ...refit,
      };
      didModify = true;
      attireMoved = true;
    }

    // 3. Auto-Erase sticking-out original shirt & pixel-exact excess shoulder outlines
    if ((rec.eraseShirt || rec.cleanExcessOutlines) && workingState.customerMask) {
      await aiEraseOriginalShirt(workingState.customerImg, workingState.customerMask, pass);
      didModify = true;
      didModifyMasks = true;
    }

    if (
      workingState.attireImg &&
      workingState.customerMask &&
      (rec.eraseShirt || rec.cleanExcessOutlines || attireMoved)
    ) {
      const { cleanedPixels } = await aiCleanupExcessOutlines(workingState);
      if (cleanedPixels > 0) {
        didModify = true;
        didModifyMasks = true;
      }
    }

    // 4. Reveal long hair in front of suit shoulders
    if (rec.revealHair && workingState.attireImg && workingState.attireMask) {
      await aiRevealHairOverSuit(
        workingState.customerImg,
        workingState.attireImg,
        workingState.attireMask,
        workingState.width,
        workingState.height,
        workingState.photoTransform,
        workingState.attireTransform
      );
      didModify = true;
      didModifyMasks = true;
    }

    // 5. Studio Lighting & Suit Brightness balance
    if (rec.photoAdjustments) {
      workingState.photoAdjustments = { ...rec.photoAdjustments };
      didModify = true;
    }
    if (rec.attireBrightness !== null) {
      workingState.attireTransform = {
        ...workingState.attireTransform,
        brightness: rec.attireBrightness,
      };
      didModify = true;
    }

    // Re-inspect to verify PASS / FAIL
    onProgress?.('Verifying output quality...');
    report = await inspectIdPhotoQuality(workingState);
    passesRun = pass + 1;
    if (report.passed) break;
  }

  return {
    report,
    photoTransform: workingState.photoTransform,
    photoAdjustments: workingState.photoAdjustments,
    attireTransform: workingState.attireTransform,
    didModify,
    didModifyMasks,
    passesRun,
  };
}

/**
 * Background Composition Reviewer:
 * Inspects the user's CURRENT composition (including manual transforms, exposure, and brush strokes)
 * BEFORE any AI fix mutates state, so AI can preserve deliberate manual work and only improve gaps.
 */
async function reviewCurrentComposition(state, face, seg, manualEdits = {}, manualMasks = null) {
  const { width, height, cropRatioId, customerImg, photoTransform, photoAdjustments } = state;

  const idealPhoto = await computeAutoCenterPhoto(customerImg, width, height, cropRatioId);

  const isPassport = cropRatioId === 'passport';
  const targetHeadCenterY = isPassport ? height * 0.37 : height * 0.42;
  const targetHeadRadiusY = isPassport ? height * 0.235 : height * 0.275;
  const targetEyeY = targetHeadCenterY - targetHeadRadiusY * (isPassport ? 0.04 : 0.06);

  const curEye = photoNormToCanvas(face.eyeMidX, face.eyeMidY, customerImg, width, height, photoTransform);
  const eyeErrX = Math.abs(curEye.x - width / 2);
  const eyeErrY = Math.abs(curEye.y - targetEyeY);
  const effectiveRoll = face.rollDeg + (photoTransform.rotation || 0);

  const overlap = measureMaskOverlapMetrics(state, face, seg);
  const lighting = analyzeFaceLighting(customerImg, seg, photoAdjustments);

  const hasManualCustBrush = Boolean(
    manualEdits?.customerBrush ||
      hasMaskStrokes(manualMasks?.customerErase) ||
      hasMaskStrokes(manualMasks?.customerRestore)
  );
  const hasManualAttireBrush = Boolean(
    manualEdits?.attireBrush ||
      hasMaskStrokes(manualMasks?.attireErase) ||
      hasMaskStrokes(manualMasks?.attireRestore)
  );

  return {
    idealPhoto,
    eyeErrX,
    eyeErrY,
    effectiveRoll,
    overlap,
    lighting,
    hasManualCustBrush,
    hasManualAttireBrush,
  };
}

/**
 * Vision-Guided Progressive Fixer:
 * Reviews the user's current manual edits in the background first, preserves manual transforms
 * and brush strokes, and applies targeted improvements only where defects remain.
 */
export async function runVisionGuidedFix(initialState, context = {}, onProgress = null) {
  const {
    florenceBoxes = [],
    florenceRefinement = null,
    smolVlmReport = null,
    iteration = 1,
    manualEdits = {},
    manualMasks = null,
  } = context || {};

  if (!initialState.customerImg) {
    throw new Error('Upload a customer photo first.');
  }

  let workingState = {
    ...initialState,
    photoTransform: { ...initialState.photoTransform },
    photoAdjustments: { ...initialState.photoAdjustments },
    attireTransform: { ...initialState.attireTransform },
  };

  const critique = `${smolVlmReport?.critique || ''} ${smolVlmReport?.rawText || ''}`.toLowerCase();
  const hasSmolNeedsFix = Boolean(smolVlmReport && smolVlmReport.verdict !== 'PASS');
  const hasVisionContext = hasSmolNeedsFix || (Array.isArray(florenceBoxes) && florenceBoxes.length > 0);
  const appliedNotes = [];
  const preservedItems = [];
  let didModifyMasks = false;

  onProgress?.('Reviewing your current edits & composition...');
  const [face, seg] = await Promise.all([
    detectFaceMetrics(workingState.customerImg),
    segmentCustomerClasses(workingState.customerImg),
  ]);
  const review = await reviewCurrentComposition(
    workingState,
    face,
    seg,
    manualEdits,
    manualMasks
  );

  // 1. Photo Resize, Center & Straighten (Preserve & gently refine if manually edited)
  const pt = review.idealPhoto.photoTransform;
  const prevPhoto = workingState.photoTransform;
  const photoScaleDiff = Math.abs(pt.scale - prevPhoto.scale);

  if (!manualEdits?.photoTransform) {
    const photoNeedsAdjust =
      Math.abs(pt.x - prevPhoto.x) > 6 ||
      Math.abs(pt.y - prevPhoto.y) > 6 ||
      photoScaleDiff > 0.04 ||
      Math.abs((pt.rotation || 0) - (prevPhoto.rotation || 0)) > 1.0 ||
      (hasSmolNeedsFix &&
        /off-center|not centered|crooked|tilted|cut off|too close|too far/.test(critique));

    if (photoNeedsAdjust) {
      workingState.photoTransform = pt;
      appliedNotes.push(
        photoScaleDiff > 0.04
          ? 'Resized & centered ID photo'
          : 'Centered face & straightened head tilt'
      );
    }
  } else {
    const severeFramingIssue =
      review.eyeErrX > workingState.width * 0.12 ||
      review.eyeErrY > workingState.height * 0.14 ||
      Math.abs(review.effectiveRoll) > 4.5;
    const smolFramingCritique =
      hasSmolNeedsFix &&
      /off-center|not centered|crooked|tilted|cut off|too close|too far/.test(critique);

    if (severeFramingIssue || smolFramingCritique) {
      const clampVal = (v, lim) => Math.max(-lim, Math.min(lim, v));
      const dx = clampVal(Math.round((pt.x - prevPhoto.x) * 0.4), 18);
      const dy = clampVal(Math.round((pt.y - prevPhoto.y) * 0.4), 18);
      const dRot = clampVal(
        Number((((pt.rotation || 0) - (prevPhoto.rotation || 0)) * 0.5).toFixed(1)),
        2.0
      );
      if (Math.abs(dx) >= 2 || Math.abs(dy) >= 2 || Math.abs(dRot) >= 0.4) {
        workingState.photoTransform = {
          ...prevPhoto,
          x: prevPhoto.x + dx,
          y: prevPhoto.y + dy,
          rotation: Number(((prevPhoto.rotation || 0) + dRot).toFixed(1)),
        };
        appliedNotes.push('Refined framing slightly from your manual position');
      } else {
        preservedItems.push('photo framing');
      }
    } else {
      preservedItems.push('photo framing');
    }
  }

  // 2. Neck-Aware Suit Resize & Alignment (Preserve & make bounded tweaks if manually edited)
  let didMoveSuit = false;
  if (workingState.attireImg) {
    onProgress?.('Checking suit collar & shoulder alignment...');
    const neckFit = await computeAutoFitAttire(
      workingState.customerImg,
      workingState.attireImg,
      workingState.width,
      workingState.height,
      workingState.photoTransform,
      face,
      seg
    );

    const curAttire = workingState.attireTransform;
    if (!manualEdits?.attireTransform) {
      const suitScaleDiff = Math.abs(neckFit.scale - curAttire.scale);
      const suitDiffersFromNeckFit =
        Math.abs(neckFit.x - curAttire.x) > 8 ||
        Math.abs(neckFit.y - curAttire.y) > 8 ||
        suitScaleDiff > 0.04 ||
        Math.abs((neckFit.rotation || 0) - (curAttire.rotation || 0)) > 1.0;

      const mentionsSuit =
        hasSmolNeedsFix &&
        /misalign|not aligned|crooked|off-center|too low|too high|collar gap|white gap|gap|loose|too wide|too small|too big|ill-fitting/.test(
          critique
        );
      const hasMeasuredSuitDefect =
        review.overlap.collarGapRatio > 0.08 ||
        review.overlap.neckCollarOffsetPx > 18 ||
        Boolean(florenceRefinement?.attireAdjustment) ||
        mentionsSuit;

      if (iteration === 1 || hasMeasuredSuitDefect) {
        let nextAttire =
          iteration === 1 || (suitDiffersFromNeckFit && hasMeasuredSuitDefect)
            ? { ...curAttire, ...neckFit }
            : { ...curAttire };

        if (florenceRefinement?.attireAdjustment) {
          const adj = florenceRefinement.attireAdjustment;
          nextAttire.x = Math.max(neckFit.x - 14, Math.min(neckFit.x + 14, adj.x));
          nextAttire.y = Math.max(neckFit.y - 30, Math.min(neckFit.y + 30, adj.y));
        }

        if (hasSmolNeedsFix) {
          if (/too low|gap|lower|below/.test(critique)) {
            nextAttire.y -= 14;
          }
          if (/too high|covering chin|chin/.test(critique)) {
            nextAttire.y += 14;
          }
          if (/gap|wide|loose|neck/.test(critique)) {
            nextAttire.y -= 8;
          }
          if (/off-center|not centered|left|right|crooked|aligned/.test(critique)) {
            nextAttire.x = neckFit.x;
            nextAttire.rotation = neckFit.rotation;
          }
        }

        // Edge-coverage safeguard to prevent thin white border slivers
        const attireGeom = analyzeAttirePng(workingState.attireImg);
        const attireBase = getAttireBaseSize(workingState.attireImg, workingState.width);
        const drawW = attireBase.w * nextAttire.scale;
        const centerX = workingState.width / 2 + nextAttire.x;
        const leftEdge = centerX + ((attireGeom.minXRatio ?? 0.02) - 0.5) * drawW;
        const rightEdge = centerX + ((attireGeom.maxXRatio ?? 0.98) - 0.5) * drawW;
        if (leftEdge > 0 && leftEdge < 85) {
          nextAttire.x -= Math.min(10, Math.round(leftEdge));
        } else if (rightEdge < workingState.width && workingState.width - rightEdge < 85) {
          nextAttire.x += Math.min(10, Math.round(workingState.width - rightEdge));
        }

        didMoveSuit =
          nextAttire.x !== curAttire.x ||
          nextAttire.y !== curAttire.y ||
          nextAttire.scale !== curAttire.scale ||
          nextAttire.rotation !== curAttire.rotation;

        workingState.attireTransform = nextAttire;
        appliedNotes.push(
          suitScaleDiff > 0.04
            ? 'Resized & aligned suit to neck & shoulders'
            : 'Aligned suit collar to neck & shoulders'
        );
      }
    } else {
      const hasGap = review.overlap.collarGapRatio > 0.08 && review.overlap.collarGapCount >= 14;
      const hasOffset = review.overlap.neckCollarOffsetPx > 22;
      const florenceShift = florenceRefinement?.attireAdjustment;
      const smolSuitCritique =
        hasSmolNeedsFix &&
        /misalign|not aligned|crooked|off-center|too low|too high|collar gap|white gap|gap|loose|too wide|too small|too big|ill-fitting/.test(
          critique
        );

      if (hasGap || hasOffset || florenceShift || smolSuitCritique) {
        const clampVal = (v, lim) => Math.max(-lim, Math.min(lim, v));
        let deltaX = 0;
        let deltaY = 0;

        if (florenceShift) {
          deltaX = clampVal(Math.round(florenceShift.x - curAttire.x), 16);
          deltaY = clampVal(Math.round(florenceShift.y - curAttire.y), 18);
        } else if (hasOffset) {
          deltaX = clampVal(Math.round((neckFit.x - curAttire.x) * 0.5), 16);
        }

        if (hasGap || (smolSuitCritique && /too low|gap|lower|below/.test(critique))) {
          deltaY = clampVal(deltaY - 10, 18);
        }
        if (smolSuitCritique && /too high|covering chin|chin/.test(critique)) {
          deltaY = clampVal(deltaY + 10, 18);
        }

        if (deltaX !== 0 || deltaY !== 0) {
          workingState.attireTransform = {
            ...curAttire,
            x: curAttire.x + deltaX,
            y: curAttire.y + deltaY,
          };
          didMoveSuit = true;
          appliedNotes.push('Refined suit collar slightly from your manual placement');
        } else {
          preservedItems.push('suit placement');
        }
      } else {
        preservedItems.push('suit placement');
      }
    }
  }

  // 3. Original Shirt & Pixel-Exact Excess Shoulder Outline Cleanup (respects manual brush masks)
  if (workingState.attireImg && workingState.customerMask) {
    const needsShirtOrOutlineCleanup =
      !review.hasManualCustBrush ||
      review.overlap.exposedShirtRatio > 0.001 ||
      review.overlap.excessOutlineCount >= 10 ||
      Boolean(florenceRefinement?.strayCollarDetected) ||
      (hasSmolNeedsFix &&
        /shirt|collar|outline|halo|shoulder|skin|bulge|stray|excess/.test(critique));

    if (needsShirtOrOutlineCleanup) {
      onProgress?.('Cleaning remaining shirt & excess shoulder outlines...');
      await aiEraseOriginalShirt(
        workingState.customerImg,
        workingState.customerMask,
        iteration >= 2 ? 2 : 1
      );
      if (manualMasks) {
        applyManualMaskOverrides(
          workingState.customerMask,
          manualMasks.customerErase,
          manualMasks.customerRestore
        );
      }
      didModifyMasks = true;

      if (florenceRefinement?.strayCollarDetected && florenceRefinement.strayCollarBoxes?.length > 0) {
        await aiEraseOriginalShirt(workingState.customerImg, workingState.customerMask, 2, {
          boxes: florenceRefinement.strayCollarBoxes,
          canvasW: workingState.width,
          canvasH: workingState.height,
          photoTransform: workingState.photoTransform,
        });
        if (manualMasks) {
          applyManualMaskOverrides(
            workingState.customerMask,
            manualMasks.customerErase,
            manualMasks.customerRestore
          );
        }
      }

      const tightness =
        iteration >= 2 || /bulge|trapezius|shoulder skin|enlarged|skin/.test(critique) ? 2 : 1;
      const { cleanedPixels } = await aiCleanupExcessOutlines(workingState, face, seg, {
        tightness,
        manualMasks,
      });

      if (review.hasManualCustBrush) {
        appliedNotes.push('Cleaned remaining outlines (kept your manual brush strokes)');
      } else if (cleanedPixels > 0 || iteration === 1) {
        appliedNotes.push('Cleaned shoulder skin, shirt & excess outlines');
      }
    } else {
      preservedItems.push('manual brush cleanup');
    }
  }

  // 4. Reveal Hair Over Suit Shoulders (Never wipe manual suit brush strokes)
  if (workingState.attireImg && workingState.attireMask) {
    const needsHairUpdate =
      didMoveSuit ||
      !review.hasManualAttireBrush ||
      review.overlap.hairBehindSuitRatio > 0.004 ||
      (hasSmolNeedsFix && /hair|clipped hair|behind suit/.test(critique));

    if (needsHairUpdate) {
      if (didMoveSuit) {
        resetMaskCanvas(workingState.attireMask);
      }
      await aiRevealHairOverSuit(
        workingState.customerImg,
        workingState.attireImg,
        workingState.attireMask,
        workingState.width,
        workingState.height,
        workingState.photoTransform,
        workingState.attireTransform
      );
      if (manualMasks) {
        applyManualMaskOverrides(
          workingState.attireMask,
          manualMasks.attireErase,
          manualMasks.attireRestore
        );
      }
      didModifyMasks = true;
    } else if (review.hasManualAttireBrush) {
      preservedItems.push('suit brush edits');
    }
  }

  // 5. Studio Lighting Balance (Preserve manual brightness/contrast unless SmolVLM flags lighting)
  const lighting = review.lighting;
  const mentionsLight =
    hasSmolNeedsFix &&
    /too dark|dark|dim|underexposed|harsh shadow|overexposed|too bright|washed out|poorly lit/.test(
      critique
    );

  if (!manualEdits?.photoAdjustments) {
    if (!hasVisionContext || mentionsLight) {
      let nextBright = workingState.photoAdjustments.brightness;
      let nextContrast = workingState.photoAdjustments.contrast;
      if (!lighting.ok) {
        nextBright = lighting.targetBrightness;
        nextContrast = lighting.targetContrast;
      } else if (hasSmolNeedsFix && /dark|dim|underexposed|shadow/.test(critique)) {
        nextBright = Math.min(138, nextBright + 8);
      } else if (hasSmolNeedsFix && /bright|overexposed|washed/.test(critique)) {
        nextBright = Math.max(78, nextBright - 8);
      }

      if (
        nextBright !== workingState.photoAdjustments.brightness ||
        nextContrast !== workingState.photoAdjustments.contrast
      ) {
        workingState.photoAdjustments = { brightness: nextBright, contrast: nextContrast };
        appliedNotes.push('Balanced studio face lighting');
      }
    }
  } else if (hasSmolNeedsFix && mentionsLight) {
    let nextBright = workingState.photoAdjustments.brightness;
    if (/dark|dim|underexposed|shadow/.test(critique)) {
      nextBright = Math.min(138, nextBright + 6);
    } else if (/bright|overexposed|washed/.test(critique)) {
      nextBright = Math.max(78, nextBright - 6);
    }
    if (nextBright !== workingState.photoAdjustments.brightness) {
      workingState.photoAdjustments = {
        ...workingState.photoAdjustments,
        brightness: nextBright,
      };
      appliedNotes.push('Subtly refined exposure from your manual setting');
    } else {
      preservedItems.push('exposure');
    }
  } else {
    preservedItems.push('exposure');
  }

  if (preservedItems.length > 0) {
    appliedNotes.push(`Preserved manual ${preservedItems.join(', ')}`);
  }
  if (appliedNotes.length === 0) {
    appliedNotes.push('Reviewed composition — no changes needed');
  }

  return {
    photoTransform: workingState.photoTransform,
    photoAdjustments: workingState.photoAdjustments,
    attireTransform: workingState.attireTransform,
    didModify: true,
    didModifyMasks,
    appliedNotes,
  };
}

/**
 * Free-Form AI Spot Highlighter:
 * Phase 1: Inspects strictly inside the user's free-form `highlightMask` to diagnose what defect
 * exists there (exposed collarbone/shoulder skin, stray shirt/outline, clipped hair behind suit,
 * bitten neck/face/hair notch, erased suit piece, or neck-collar gap).
 * Phase 2: Applies surgical fixes strictly inside the highlighted region without disturbing the rest.
 */
export async function inspectAndFixHighlightRegion(state, highlightMask, options = {}) {
  const {
    width,
    height,
    customerImg,
    customerMask,
    photoTransform,
    attireImg,
    attireMask,
    attireTransform,
  } = state;

  if (!customerImg || !highlightMask) {
    throw new Error('Upload a photo and highlight a spot first.');
  }

  const rawPrompt = (options?.userPrompt || '').trim();
  const promptLower = rawPrompt.toLowerCase();
  const smolCritique = (options?.smolCritique || '').toLowerCase();
  const geminiPlan = options?.geminiPlan || null;
  const manualMasks = options?.manualMasks || null;
  const [face, seg] = await Promise.all([
    detectFaceMetrics(customerImg),
    segmentCustomerClasses(customerImg),
  ]);
  const neck = detectCustomerNeckMetrics(customerImg, face, seg, width, height, photoTransform);

  const WORK_W = 480;
  const WORK_H = Math.max(1, Math.round((height / width) * WORK_W));
  const scaleToWork = WORK_W / width;

  // Rasterize free-form highlight mask into WORK space
  const hlWork = document.createElement('canvas');
  hlWork.width = WORK_W;
  hlWork.height = WORK_H;
  const hlCtx = hlWork.getContext('2d', { willReadFrequently: true });
  hlCtx.drawImage(highlightMask, 0, 0, WORK_W, WORK_H);
  const hlData = hlCtx.getImageData(0, 0, WORK_W, WORK_H).data;

  const photoBase = getPhotoBaseSize(customerImg, width, height);
  const photoDrawW = photoBase.w * photoTransform.scale;
  const photoDrawH = photoBase.h * photoTransform.scale;

  const drawLayerWork = (img, mask, cx, cy, dw, dh, rot) => {
    const src = document.createElement('canvas');
    src.width = mask ? mask.width : Math.min(800, img.naturalWidth || img.width || 480);
    src.height = mask ? mask.height : Math.min(800, img.naturalHeight || img.height || 480);
    const sctx = src.getContext('2d');
    sctx.drawImage(img, 0, 0, src.width, src.height);
    if (mask) {
      sctx.globalCompositeOperation = 'destination-in';
      sctx.drawImage(mask, 0, 0, src.width, src.height);
    }

    const out = document.createElement('canvas');
    out.width = WORK_W;
    out.height = WORK_H;
    const octx = out.getContext('2d', { willReadFrequently: true });
    octx.translate(cx * scaleToWork, cy * scaleToWork);
    if (rot) octx.rotate((rot * Math.PI) / 180);
    octx.drawImage(src, (-dw / 2) * scaleToWork, (-dh / 2) * scaleToWork, dw * scaleToWork, dh * scaleToWork);
    return octx.getImageData(0, 0, WORK_W, WORK_H).data;
  };

  const custCx = width / 2 + photoTransform.x;
  const custCy = height / 2 + photoTransform.y;
  const custData = drawLayerWork(
    customerImg,
    customerMask,
    custCx,
    custCy,
    photoDrawW,
    photoDrawH,
    photoTransform.rotation || 0
  );
  const origCustData = drawLayerWork(
    customerImg,
    null,
    custCx,
    custCy,
    photoDrawW,
    photoDrawH,
    photoTransform.rotation || 0
  );

  let suitData = null;
  let origSuitData = null;
  let attireBase = null;
  let attireDrawW = 0;
  let attireDrawH = 0;
  let attireGeom = null;

  if (attireImg) {
    attireBase = getAttireBaseSize(attireImg, width);
    attireDrawW = attireBase.w * attireTransform.scale;
    attireDrawH = attireBase.h * attireTransform.scale;
    attireGeom = analyzeAttirePng(attireImg);
    const suitCx = width / 2 + attireTransform.x;
    const suitCy = height / 2 + attireTransform.y;
    suitData = drawLayerWork(
      attireImg,
      attireMask,
      suitCx,
      suitCy,
      attireDrawW,
      attireDrawH,
      attireTransform.rotation || 0
    );
    origSuitData = drawLayerWork(
      attireImg,
      null,
      suitCx,
      suitCy,
      attireDrawW,
      attireDrawH,
      attireTransform.rotation || 0
    );
  }

  const warpSegWork = (predicateFn, blurPx = 2) => {
    const sc = document.createElement('canvas');
    sc.width = seg.w;
    sc.height = seg.h;
    const sctx = sc.getContext('2d');
    const id = sctx.createImageData(seg.w, seg.h);
    for (let i = 0; i < seg.w * seg.h; i++) {
      const idx = i * 4;
      id.data[idx] = 255;
      id.data[idx + 1] = 255;
      id.data[idx + 2] = 255;
      id.data[idx + 3] = predicateFn(i) ? 255 : 0;
    }
    sctx.putImageData(id, 0, 0);

    const out = document.createElement('canvas');
    out.width = WORK_W;
    out.height = WORK_H;
    const octx = out.getContext('2d', { willReadFrequently: true });
    octx.translate(custCx * scaleToWork, custCy * scaleToWork);
    if (photoTransform.rotation) octx.rotate((photoTransform.rotation * Math.PI) / 180);
    if (blurPx > 0) octx.filter = `blur(${blurPx}px)`;
    octx.drawImage(
      sc,
      (-photoDrawW / 2) * scaleToWork,
      (-photoDrawH / 2) * scaleToWork,
      photoDrawW * scaleToWork,
      photoDrawH * scaleToWork
    );
    return octx.getImageData(0, 0, WORK_W, WORK_H).data;
  };

  const hairWorkData = warpSegWork((i) => seg.hair[i] > 0.28, 3);
  const bodyWorkData = warpSegWork((i) => seg.bodySkin[i] > 0.22, 2);
  const clothesWorkData = warpSegWork((i) => seg.clothes[i] > 0.2, 2);

  // Exact 36-point jawline polygon in WORK space
  const faceOvalWork = document.createElement('canvas');
  faceOvalWork.width = WORK_W;
  faceOvalWork.height = WORK_H;
  const foCtx = faceOvalWork.getContext('2d', { willReadFrequently: true });
  foCtx.save();
  foCtx.filter = 'blur(2px)';
  foCtx.fillStyle = '#ffffff';
  if (Array.isArray(face.faceOval) && face.faceOval.length >= 10) {
    foCtx.beginPath();
    face.faceOval.forEach((pt, i) => {
      const cpt = photoNormToCanvas(pt.x, pt.y, customerImg, width, height, photoTransform);
      if (i === 0) foCtx.moveTo(cpt.x * scaleToWork, cpt.y * scaleToWork);
      else foCtx.lineTo(cpt.x * scaleToWork, cpt.y * scaleToWork);
    });
    foCtx.closePath();
    foCtx.fill();
  }
  foCtx.restore();
  const faceOvalData = foCtx.getImageData(0, 0, WORK_W, WORK_H).data;

  // Collar tips & corridor bounds
  let tipLeftX = neck.neckLeftX;
  let tipRightX = neck.neckRightX;
  let tipY = neck.chinPt.y + neck.faceHeightCanvas * 0.2;
  if (attireImg && attireGeom) {
    let tipL;
    let tipR;
    if (attireGeom.hasNeckOpening) {
      tipL = projectAttirePointToExport(
        attireGeom.collarTipLeftXRatio,
        attireGeom.collarTipTopYRatio,
        attireImg,
        width,
        height,
        attireTransform
      );
      tipR = projectAttirePointToExport(
        attireGeom.collarTipRightXRatio,
        attireGeom.collarTipTopYRatio,
        attireImg,
        width,
        height,
        attireTransform
      );
    } else {
      tipL = { x: neck.neckLeftX - 4, y: neck.chinPt.y + neck.faceHeightCanvas * 0.24 };
      tipR = { x: neck.neckRightX + 4, y: neck.chinPt.y + neck.faceHeightCanvas * 0.24 };
    }
    const minHalfNeck = neck.faceWidthCanvas * 0.22;
    tipLeftX = Math.min(neck.neckCenterX - minHalfNeck, tipL.x + 2);
    tipRightX = Math.max(neck.neckCenterX + minHalfNeck, tipR.x - 2);
    tipY = Math.max(neck.chinPt.y + neck.faceHeightCanvas * 0.04, (tipL.y + tipR.y) / 2);
  }

  const earBottomWorkY =
    (Math.max(neck.leftCheekPt.y, neck.rightCheekPt.y) + neck.faceHeightCanvas * 0.14) * scaleToWork;
  const corrLeftWorkX = tipLeftX * scaleToWork;
  const corrRightWorkX = tipRightX * scaleToWork;
  const tipWorkY = tipY * scaleToWork;
  const neckBotWorkY = (neck.chinPt.y + neck.faceHeightCanvas * 0.38) * scaleToWork;

  // Phase 1: Diagnose problems inside the user's free-form highlight
  let hlPixelCount = 0;
  let strayOutsideSuitCount = 0;
  let straySkinCount = 0;
  let strayShirtCount = 0;
  let hairBehindSuitCount = 0;
  let missingNeckFaceHairCount = 0;
  let missingSuitCount = 0;
  let collarGapCount = 0;
  let gapSumX = 0;

  for (let y = 0; y < WORK_H; y++) {
    for (let x = 0; x < WORK_W; x++) {
      const aIdx = (y * WORK_W + x) * 4 + 3;
      if (hlData[aIdx] < 60) continue;
      hlPixelCount++;

      const custA = custData[aIdx];
      const origCustA = origCustData[aIdx];
      const suitA = suitData ? suitData[aIdx] : 0;
      const origSuitA = origSuitData ? origSuitData[aIdx] : 0;

      const inFaceJaw = faceOvalData[aIdx] >= 50;
      const isHair = hairWorkData[aIdx] >= 45;
      const isBody = bodyWorkData[aIdx] >= 40;
      const isClothes = clothesWorkData[aIdx] >= 40;
      const inInnerCorridor = x >= corrLeftWorkX && x <= corrRightWorkX;
      const inNeckZone =
        y <= earBottomWorkY || (inInnerCorridor && isBody);

      // 1. Hair hidden behind suit
      if (attireImg && isHair && origSuitA > 80 && suitA > 80) {
        hairBehindSuitCount++;
      }

      // 2. Stray cutout pixels outside suit (excess collarbone/shoulder skin, old shirt, or halo)
      if (custA > 15 && suitA < 85 && !inFaceJaw && !isHair) {
        const isCenterCoreNeck =
          inInnerCorridor &&
          isBody &&
          Math.abs(x - neck.neckCenterX * scaleToWork) <= (corrRightWorkX - corrLeftWorkX) * 0.42;
        if (!isCenterCoreNeck) {
          strayOutsideSuitCount++;
          if (isBody) straySkinCount++;
          else if (isClothes) strayShirtCount++;
        }
      }

      // 3. Accidentally bitten/erased neck, face, or hair pixels
      if (custA < 180 && origCustA > 100 && (inFaceJaw || isHair || inNeckZone)) {
        missingNeckFaceHairCount++;
      }

      // 4. Accidentally erased suit pixels (not covered by hair)
      if (attireImg && suitA < 180 && origSuitA > 100 && !isHair) {
        missingSuitCount++;
      }

      // 5. Transparent gap between neck and suit collar
      if (
        attireImg &&
        custA < 45 &&
        suitA < 80 &&
        y >= tipWorkY - 12 &&
        y <= neckBotWorkY &&
        x >= corrLeftWorkX - 28 &&
        x <= corrRightWorkX + 28
      ) {
        collarGapCount++;
        gapSumX += x / scaleToWork;
      }
    }
  }

  if (hlPixelCount === 0) {
    return {
      appliedNotes: ['Highlight a problem area on the photo first'],
      diagnoses: [],
      attireTransform: { ...attireTransform },
      didModifyMasks: false,
      didModifyAttire: false,
    };
  }

  // Phase 2: Apply surgical fixes strictly inside the highlighted region
  const diagnoses = [];
  const appliedNotes = [];
  let didModifyMasks = false;
  let didModifyAttire = false;
  let healPatchCanvas = null;
  let nextAttireTransform = { ...attireTransform };

  const projectToMask = (targetMask, drawW, drawH, cx, cy, rotDeg, workCanvas, op, blurPx = 2) => {
    if (!targetMask) return;
    const ctx = targetMask.getContext('2d');
    ctx.save();
    ctx.globalCompositeOperation = op;
    if (blurPx > 0) ctx.filter = `blur(${blurPx}px)`;
    ctx.translate(targetMask.width / 2, targetMask.height / 2);
    ctx.scale(targetMask.width / drawW, targetMask.height / drawH);
    ctx.rotate((-(rotDeg || 0) * Math.PI) / 180);
    ctx.translate(-cx, -cy);
    ctx.scale(width / WORK_W, height / WORK_H);
    ctx.drawImage(workCanvas, 0, 0);
    ctx.restore();
    markCanvasDirty(targetMask, true);
  };

  const projectWorkMaskToCustomer = (workCanvas, op, blurPx = 2) => {
    projectToMask(
      customerMask,
      photoDrawW,
      photoDrawH,
      custCx,
      custCy,
      photoTransform.rotation || 0,
      workCanvas,
      op,
      blurPx
    );
  };

  const projectWorkMaskToAttire = (workCanvas, op, blurPx = 2) => {
    if (!attireImg) return;
    projectToMask(
      attireMask,
      attireDrawW,
      attireDrawH,
      width / 2 + attireTransform.x,
      height / 2 + attireTransform.y,
      attireTransform.rotation || 0,
      workCanvas,
      op,
      blurPx
    );
  };

  const clearManualMaskUnder = (targetManualMask, isAttireLayer, workCanvas, blurPx = 2) => {
    if (!targetManualMask) return;
    if (isAttireLayer) {
      if (!attireImg) return;
      projectToMask(
        targetManualMask,
        attireDrawW,
        attireDrawH,
        width / 2 + attireTransform.x,
        height / 2 + attireTransform.y,
        attireTransform.rotation || 0,
        workCanvas,
        'destination-out',
        blurPx
      );
    } else {
      projectToMask(
        targetManualMask,
        photoDrawW,
        photoDrawH,
        custCx,
        custCy,
        photoTransform.rotation || 0,
        workCanvas,
        'destination-out',
        blurPx
      );
    }
  };

  const saveManualMaskUnder = (targetManualMask, isAttireLayer, workCanvas, blurPx = 2) => {
    if (!targetManualMask) return;
    if (isAttireLayer) {
      if (!attireImg) return;
      projectToMask(
        targetManualMask,
        attireDrawW,
        attireDrawH,
        width / 2 + attireTransform.x,
        height / 2 + attireTransform.y,
        attireTransform.rotation || 0,
        workCanvas,
        'source-over',
        blurPx
      );
    } else {
      projectToMask(
        targetManualMask,
        photoDrawW,
        photoDrawH,
        custCx,
        custCy,
        photoTransform.rotation || 0,
        workCanvas,
        'source-over',
        blurPx
      );
    }
  };

  const buildMaskWork = (predFn) => {
    const wc = document.createElement('canvas');
    wc.width = WORK_W;
    wc.height = WORK_H;
    const wctx = wc.getContext('2d');
    const wid = wctx.createImageData(WORK_W, WORK_H);
    for (let y = 0; y < WORK_H; y++) {
      for (let x = 0; x < WORK_W; x++) {
        const idx = (y * WORK_W + x) * 4;
        const aIdx = idx + 3;
        if (hlData[aIdx] >= 60 && predFn(aIdx, x, y)) {
          wid.data[idx] = 255;
          wid.data[idx + 1] = 255;
          wid.data[idx + 2] = 255;
          wid.data[idx + 3] = 255;
        }
      }
    }
    wctx.putImageData(wid, 0, 0);
    return wc;
  };

  // Phase 2-Gemini: Execute Gemini 4 Vision Spot Plan (works on Free tier)
  if (geminiPlan && Array.isArray(geminiPlan.operations)) {
    const ops = new Set(geminiPlan.operations);

    if (ops.has('erase_suit') && attireImg && attireMask) {
      const work = buildMaskWork((aIdx) => origSuitData[aIdx] > 40);
      projectWorkMaskToAttire(work, 'destination-out', 2);
      saveManualMaskUnder(manualMasks?.attireErase, true, work, 2);
      clearManualMaskUnder(manualMasks?.attireRestore, true, work, 2);
      didModifyMasks = true;
      diagnoses.push('Gemini 4: erase suit area');
    }

    if (ops.has('restore_suit') && attireImg && attireMask) {
      const work = buildMaskWork((aIdx) => origSuitData[aIdx] > 40);
      projectWorkMaskToAttire(work, 'source-over', 2);
      saveManualMaskUnder(manualMasks?.attireRestore, true, work, 2);
      clearManualMaskUnder(manualMasks?.attireErase, true, work, 2);
      didModifyMasks = true;
      diagnoses.push('Gemini 4: restore suit edge');
    }

    if (ops.has('bring_hair_front') && attireImg && attireMask) {
      const hairSuitWork = buildMaskWork((aIdx) => hairWorkData[aIdx] >= 35 && origSuitData[aIdx] > 40);
      projectWorkMaskToAttire(hairSuitWork, 'destination-out', 2.5);
      saveManualMaskUnder(manualMasks?.attireErase, true, hairSuitWork, 2.5);
      clearManualMaskUnder(manualMasks?.attireRestore, true, hairSuitWork, 2.5);

      if (customerMask) {
        const hairCustWork = buildMaskWork((aIdx) => hairWorkData[aIdx] >= 35 && origCustData[aIdx] > 40);
        projectWorkMaskToCustomer(hairCustWork, 'source-over', 2);
        saveManualMaskUnder(manualMasks?.customerRestore, false, hairCustWork, 2);
        clearManualMaskUnder(manualMasks?.customerErase, false, hairCustWork, 2);
      }
      didModifyMasks = true;
      diagnoses.push('Gemini 4: bring hair forward');
    }

    if (ops.has('restore_customer') && customerMask) {
      const work = buildMaskWork((aIdx) => origCustData[aIdx] > 40);
      projectWorkMaskToCustomer(work, 'source-over', 2.5);
      saveManualMaskUnder(manualMasks?.customerRestore, false, work, 2.5);
      clearManualMaskUnder(manualMasks?.customerErase, false, work, 2.5);
      didModifyMasks = true;
      diagnoses.push('Gemini 4: restore portrait area');
    }

    if ((ops.has('erase_customer_excess') || ops.has('erase_customer_all')) && customerMask) {
      const allowJaw = ops.has('erase_customer_all');
      const work = buildMaskWork((aIdx) => {
        const suitA = suitData ? suitData[aIdx] : 0;
        const inFaceJaw = faceOvalData[aIdx] >= 50;
        return suitA < 100 && (allowJaw || !inFaceJaw);
      });
      projectWorkMaskToCustomer(work, 'destination-out', 2);
      saveManualMaskUnder(manualMasks?.customerErase, false, work, 2);
      clearManualMaskUnder(manualMasks?.customerRestore, false, work, 2);
      didModifyMasks = true;
      diagnoses.push('Gemini 4: remove excess skin/shirt/outline');
    }

    if (ops.has('move_suit') && attireImg) {
      const dx = Math.max(-36, Math.min(36, Math.round(geminiPlan.suitDx || 0)));
      const dy = Math.max(-36, Math.min(36, Math.round(geminiPlan.suitDy || 0)));
      const ds = Math.max(-0.1, Math.min(0.1, Number(geminiPlan.suitScaleDelta) || 0));
      const nextScale = Math.min(1.9, Math.max(0.5, Number((nextAttireTransform.scale + ds).toFixed(3))));
      if (dx !== 0 || dy !== 0 || nextScale !== nextAttireTransform.scale) {
        nextAttireTransform = {
          ...nextAttireTransform,
          x: nextAttireTransform.x + dx,
          y: nextAttireTransform.y + dy,
          scale: nextScale,
        };
        didModifyAttire = true;
        diagnoses.push('Gemini: adjust suit alignment');
      }
    }

    if (ops.has('content_aware_heal')) {
      const healed = runContentAwareSpotHeal(
        { ...state, attireTransform: nextAttireTransform },
        highlightMask
      );
      if (healed) {
        healPatchCanvas = healed;
        diagnoses.push('Gemini: content-aware blend/heal');
      }
    }

    const didChangeAnything = didModifyMasks || didModifyAttire || Boolean(healPatchCanvas);
    if (didChangeAnything) {
      const noteText =
        geminiPlan.explanation ||
        (diagnoses.length > 0 ? diagnoses.join(' • ') : 'Applied targeted fix in highlight');
      appliedNotes.push(noteText);
      return {
        diagnoses,
        appliedNotes,
        attireTransform: nextAttireTransform,
        didModifyMasks,
        didModifyAttire,
        healPatchCanvas,
      };
    }

    if (ops.has('none') && !promptLower) {
      return {
        diagnoses: ['Area looks clean'],
        appliedNotes: [],
        noOpMessage:
          geminiPlan.explanation ||
          'Highlighted spot already looks clean — type a specific instruction (e.g. "remove excess skin", "blend shadow", or "lower suit") if you want to force an edit.',
        attireTransform: nextAttireTransform,
        didModifyMasks: false,
        didModifyAttire: false,
        healPatchCanvas: null,
      };
    }
    // Otherwise fall through to Local surgical inspection (Phase 2A / Fixes A–E) so we never fake "Applied:" with 0 changes.
  }

  // Phase 2A: Prompt-driven surgical Spot Fix (when user enters a prompt or quick-fix chip)
  if (promptLower.length > 0) {
    const wantsSuitTarget = /\b(suit|jacket|blazer|coat|lapel|tie|attire|tuxedo)\b/.test(promptLower);
    const wantsErase =
      /\b(remove|erase|delete|clean|trim|cut|clear|hide|get rid|rid of|wipe|excess|extra|bulge|bump|skin|collarbone|shoulder skin|outline|halo|stray|artifact|white edge|old shirt|shirt|leftover|unwanted|spot)\b/.test(
        promptLower
      );
    const wantsRestore =
      /\b(restore|bring back|recover|un-?erase|heal|fill|missing|notch|bitten|cut off|keep)\b/.test(
        promptLower
      );
    const wantsHair =
      /\b(hair|strand|hairline|bangs|locks|behind suit|hair front|hair over)\b/.test(promptLower);
    const wantsHeal =
      /\b(blend|smooth|heal|blemish|pimple|wrinkle|shadow|mole|glare|soften)\b/.test(promptLower);
    const wantsMoveSuit =
      /\b(gap|align|center suit|move suit|raise|pull up|move up|higher|lower|move down|move left|move right|shift|bigger|wider|larger|smaller|tighter|narrower|resize suit)\b/.test(
        promptLower
      );
    const allowFaceTrim = /\b(face|chin|jaw|all|everything|force)\b/.test(promptLower);

    if (attireImg && attireMask && wantsSuitTarget && wantsErase && !wantsRestore) {
      const work = buildMaskWork((aIdx) => origSuitData[aIdx] > 40);
      projectWorkMaskToAttire(work, 'destination-out', 2);
      saveManualMaskUnder(manualMasks?.attireErase, true, work, 2);
      clearManualMaskUnder(manualMasks?.attireRestore, true, work, 2);
      didModifyMasks = true;
      diagnoses.push('Prompt: remove suit pixels');
      appliedNotes.push('Removed suit area in highlight');
    }

    if (attireImg && attireMask && wantsSuitTarget && wantsRestore) {
      const work = buildMaskWork((aIdx) => origSuitData[aIdx] > 40);
      projectWorkMaskToAttire(work, 'source-over', 2);
      saveManualMaskUnder(manualMasks?.attireRestore, true, work, 2);
      clearManualMaskUnder(manualMasks?.attireErase, true, work, 2);
      didModifyMasks = true;
      diagnoses.push('Prompt: restore suit');
      appliedNotes.push('Restored suit edge in highlight');
    }

    if (attireImg && attireMask && wantsHair && !wantsErase) {
      const hairSuitWork = buildMaskWork((aIdx) => hairWorkData[aIdx] >= 35 && origSuitData[aIdx] > 40);
      projectWorkMaskToAttire(hairSuitWork, 'destination-out', 2.5);
      saveManualMaskUnder(manualMasks?.attireErase, true, hairSuitWork, 2.5);
      clearManualMaskUnder(manualMasks?.attireRestore, true, hairSuitWork, 2.5);

      if (customerMask) {
        const hairCustWork = buildMaskWork((aIdx) => hairWorkData[aIdx] >= 35 && origCustData[aIdx] > 40);
        projectWorkMaskToCustomer(hairCustWork, 'source-over', 2);
        saveManualMaskUnder(manualMasks?.customerRestore, false, hairCustWork, 2);
        clearManualMaskUnder(manualMasks?.customerErase, false, hairCustWork, 2);
      }
      didModifyMasks = true;
      diagnoses.push('Prompt: bring hair forward');
      appliedNotes.push('Brought hair forward in highlight');
    }

    if (customerMask && !wantsSuitTarget && wantsRestore) {
      const work = buildMaskWork((aIdx) => origCustData[aIdx] > 40);
      projectWorkMaskToCustomer(work, 'source-over', 2.5);
      saveManualMaskUnder(manualMasks?.customerRestore, false, work, 2.5);
      clearManualMaskUnder(manualMasks?.customerErase, false, work, 2.5);
      didModifyMasks = true;
      diagnoses.push('Prompt: restore missing area');
      appliedNotes.push('Restored photo area in highlight');
    }

    if (customerMask && !wantsSuitTarget && wantsErase && !wantsRestore) {
      const work = buildMaskWork((aIdx) => {
        const suitA = suitData ? suitData[aIdx] : 0;
        const inFaceJaw = faceOvalData[aIdx] >= 50;
        return suitA < 100 && (allowFaceTrim || !inFaceJaw);
      });
      projectWorkMaskToCustomer(work, 'destination-out', 2);
      saveManualMaskUnder(manualMasks?.customerErase, false, work, 2);
      clearManualMaskUnder(manualMasks?.customerRestore, false, work, 2);
      didModifyMasks = true;
      diagnoses.push('Prompt: remove excess skin/shirt/outline');
      appliedNotes.push('Removed excess skin/pixels inside highlight');
    }

    if (wantsHeal && !wantsRestore) {
      const healed = runContentAwareSpotHeal(
        { ...state, attireTransform: nextAttireTransform },
        highlightMask
      );
      if (healed) {
        healPatchCanvas = healed;
        diagnoses.push('Prompt: content-aware spot heal');
        appliedNotes.push('Blended/healed highlighted spot smoothly');
      }
    }

    if (attireImg && wantsMoveSuit) {
      let dx = 0;
      let dy = 0;
      let ds = 0;
      if (/\b(up|raise|higher|pull up|gap)\b/.test(promptLower)) dy -= 10;
      if (/\b(down|lower)\b/.test(promptLower)) dy += 10;
      if (/\bleft\b/.test(promptLower)) dx -= 10;
      if (/\bright\b/.test(promptLower)) dx += 10;
      if (/\b(bigger|wider|larger)\b/.test(promptLower)) ds += 0.04;
      if (/\b(smaller|tighter|narrower)\b/.test(promptLower)) ds -= 0.04;
      if (dx === 0 && dy === 0 && ds === 0) {
        const avgGapX = collarGapCount > 0 ? gapSumX / collarGapCount : neck.neckCenterX;
        dx = Math.max(-14, Math.min(14, Math.round((neck.neckCenterX - avgGapX) * 0.45)));
        dy = -10;
      }
      nextAttireTransform = {
        ...nextAttireTransform,
        x: nextAttireTransform.x + dx,
        y: nextAttireTransform.y + dy,
        scale: Math.min(1.9, Math.max(0.5, Number((nextAttireTransform.scale + ds).toFixed(2)))),
      };
      didModifyAttire = true;
      diagnoses.push('Prompt: adjust suit alignment');
      appliedNotes.push('Adjusted suit placement per prompt');
    }

    if (appliedNotes.length > 0) {
      return {
        diagnoses,
        appliedNotes,
        attireTransform: nextAttireTransform,
        didModifyMasks,
        didModifyAttire,
        healPatchCanvas,
      };
    }
  }

  // Fix A: Restore accidentally bitten/erased neck, face, or hair pixels inside highlight
  if (
    customerMask &&
    (missingNeckFaceHairCount >= 6 ||
      /notch|missing|cut off|bitten|restore|erased neck|erased face|erased hair/.test(smolCritique))
  ) {
    const restoreWork = document.createElement('canvas');
    restoreWork.width = WORK_W;
    restoreWork.height = WORK_H;
    const rwCtx = restoreWork.getContext('2d');
    const rwId = rwCtx.createImageData(WORK_W, WORK_H);

    for (let y = 0; y < WORK_H; y++) {
      for (let x = 0; x < WORK_W; x++) {
        const idx = (y * WORK_W + x) * 4;
        const aIdx = idx + 3;
        if (hlData[aIdx] < 60 || origCustData[aIdx] < 70) continue;
        const inFaceJaw = faceOvalData[aIdx] >= 50;
        const isHair = hairWorkData[aIdx] >= 45;
        const isNeck =
          y <= earBottomWorkY || (x >= corrLeftWorkX && x <= corrRightWorkX && bodyWorkData[aIdx] >= 40);
        if (inFaceJaw || isHair || isNeck) {
          rwId.data[idx] = 255;
          rwId.data[idx + 1] = 255;
          rwId.data[idx + 2] = 255;
          rwId.data[idx + 3] = 255;
        }
      }
    }
    rwCtx.putImageData(rwId, 0, 0);
    projectWorkMaskToCustomer(restoreWork, 'source-over', 2.5);
    saveManualMaskUnder(manualMasks?.customerRestore, false, restoreWork, 2.5);
    clearManualMaskUnder(manualMasks?.customerErase, false, restoreWork, 2.5);
    didModifyMasks = true;
    diagnoses.push('Missing / notched neck, face or hair');
    appliedNotes.push('Restored missing neck/face/hair inside highlight');
  }

  // Fix B: Erase stray collarbone/shoulder skin, leftover shirt, or outline/halo inside highlight
  if (
    customerMask &&
    (strayOutsideSuitCount >= 4 ||
      /bulge|skin|collarbone|shoulder|shirt|outline|halo|stray|artifact|excess/.test(smolCritique))
  ) {
    const eraseWork = document.createElement('canvas');
    eraseWork.width = WORK_W;
    eraseWork.height = WORK_H;
    const ewCtx = eraseWork.getContext('2d');
    const ewId = ewCtx.createImageData(WORK_W, WORK_H);

    for (let y = 0; y < WORK_H; y++) {
      for (let x = 0; x < WORK_W; x++) {
        const idx = (y * WORK_W + x) * 4;
        const aIdx = idx + 3;
        if (hlData[aIdx] < 60) continue;

        const suitA = suitData ? suitData[aIdx] : 0;
        const inFaceJaw = faceOvalData[aIdx] >= 50;
        const isHair = hairWorkData[aIdx] >= 45;
        const isCenterCoreNeck =
          x >= corrLeftWorkX &&
          x <= corrRightWorkX &&
          bodyWorkData[aIdx] >= 40 &&
          Math.abs(x - neck.neckCenterX * scaleToWork) <= (corrRightWorkX - corrLeftWorkX) * 0.42;

        if (suitA < 90 && !inFaceJaw && !isHair && !isCenterCoreNeck) {
          ewId.data[idx] = 255;
          ewId.data[idx + 1] = 255;
          ewId.data[idx + 2] = 255;
          ewId.data[idx + 3] = 255;
        }
      }
    }
    ewCtx.putImageData(ewId, 0, 0);
    projectWorkMaskToCustomer(eraseWork, 'destination-out', 2);
    saveManualMaskUnder(manualMasks?.customerErase, false, eraseWork, 2);
    clearManualMaskUnder(manualMasks?.customerRestore, false, eraseWork, 2);
    didModifyMasks = true;

    if (straySkinCount >= strayShirtCount && straySkinCount > 0) {
      diagnoses.push('Excess collarbone / shoulder skin outside suit');
      appliedNotes.push('Trimmed exposed collarbone/shoulder skin in highlight');
    } else if (strayShirtCount > 0) {
      diagnoses.push('Leftover original shirt / collar');
      appliedNotes.push('Erased leftover shirt/collar in highlight');
    } else {
      diagnoses.push('Stray cutout outline / halo');
      appliedNotes.push('Cleaned stray outline/halo in highlight');
    }
  }

  // Fix C: Reveal hair clipped behind suit shoulder inside highlight
  if (
    attireImg &&
    attireMask &&
    (hairBehindSuitCount >= 8 || /hair|clipped hair|behind suit/.test(smolCritique))
  ) {
    const hairFrontWork = document.createElement('canvas');
    hairFrontWork.width = WORK_W;
    hairFrontWork.height = WORK_H;
    const hfCtx = hairFrontWork.getContext('2d');
    const hfId = hfCtx.createImageData(WORK_W, WORK_H);

    for (let i = 0; i < WORK_W * WORK_H; i++) {
      const idx = i * 4;
      const aIdx = idx + 3;
      if (hlData[aIdx] >= 60 && hairWorkData[aIdx] >= 45 && origSuitData[aIdx] > 60) {
        hfId.data[idx] = 255;
        hfId.data[idx + 1] = 255;
        hfId.data[idx + 2] = 255;
        hfId.data[idx + 3] = 255;
      }
    }
    hfCtx.putImageData(hfId, 0, 0);
    projectWorkMaskToAttire(hairFrontWork, 'destination-out', 2.5);
    saveManualMaskUnder(manualMasks?.attireErase, true, hairFrontWork, 2.5);
    clearManualMaskUnder(manualMasks?.attireRestore, true, hairFrontWork, 2.5);
    didModifyMasks = true;
    diagnoses.push('Hair clipped behind suit shoulder');
    appliedNotes.push('Brought hair forward over suit in highlight');
  }

  // Fix D: Restore accidentally erased suit lapel/shoulder inside highlight
  if (attireImg && attireMask && missingSuitCount >= 12 && hairBehindSuitCount < missingSuitCount) {
    const restoreSuitWork = document.createElement('canvas');
    restoreSuitWork.width = WORK_W;
    restoreSuitWork.height = WORK_H;
    const rsCtx = restoreSuitWork.getContext('2d');
    const rsId = rsCtx.createImageData(WORK_W, WORK_H);

    for (let i = 0; i < WORK_W * WORK_H; i++) {
      const idx = i * 4;
      const aIdx = idx + 3;
      if (hlData[aIdx] >= 60 && origSuitData[aIdx] > 60 && hairWorkData[aIdx] < 45) {
        rsId.data[idx] = 255;
        rsId.data[idx + 1] = 255;
        rsId.data[idx + 2] = 255;
        rsId.data[idx + 3] = 255;
      }
    }
    rsCtx.putImageData(rsId, 0, 0);
    projectWorkMaskToAttire(restoreSuitWork, 'source-over', 2);
    saveManualMaskUnder(manualMasks?.attireRestore, true, restoreSuitWork, 2);
    clearManualMaskUnder(manualMasks?.attireErase, true, restoreSuitWork, 2);
    didModifyMasks = true;
    diagnoses.push('Missing suit shoulder/lapel edge');
    appliedNotes.push('Restored suit edge inside highlight');
  }

  // Fix E: Close neck-to-collar gap inside highlight
  if (
    attireImg &&
    (collarGapCount >= 10 || /gap|misalign|too low|too high|collar/.test(smolCritique))
  ) {
    const avgGapX = collarGapCount > 0 ? gapSumX / collarGapCount : neck.neckCenterX;
    const shiftX = Math.max(-14, Math.min(14, Math.round((neck.neckCenterX - avgGapX) * 0.45)));
    nextAttireTransform = {
      ...nextAttireTransform,
      x: nextAttireTransform.x + shiftX,
      y: nextAttireTransform.y - 10,
    };
    didModifyAttire = true;
    diagnoses.push('Gap / misalignment at suit collar');
    appliedNotes.push('Adjusted suit collar to close gap');
  }

  let noOpMessage = '';
  if (!didModifyMasks && !didModifyAttire && !healPatchCanvas) {
    diagnoses.push('No major defect auto-detected inside highlight');
    noOpMessage =
      geminiPlan?.explanation ||
      'No mask or suit defect changed inside that highlight — try typing what to fix (e.g. "remove excess skin", "blend shadow", "lower suit") or use Erase brush.';
  }

  return {
    diagnoses,
    appliedNotes,
    noOpMessage,
    attireTransform: nextAttireTransform,
    didModifyMasks,
    didModifyAttire,
    healPatchCanvas,
  };
}
