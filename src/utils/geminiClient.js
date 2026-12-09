import { getHighlightBounds, renderIdComposition } from './canvasRenderer';

let googleGenAIClassPromise = null;
async function loadGoogleGenAI() {
  if (!googleGenAIClassPromise) {
    googleGenAIClassPromise = import('@google/genai')
      .then((mod) => mod.GoogleGenAI)
      .catch((err) => {
        googleGenAIClassPromise = null;
        throw err;
      });
  }
  return googleGenAIClassPromise;
}

const GEMINI_STORAGE_KEY = 'ph_id_gemini_config';
const blockedImageGenKeys = new Set();
const overloadedModelsUntil = new Map();
const OVERLOAD_COOLDOWN_MS = 120000;
let lastHealthyVisionModel = null;

export function resetGeminiBlockedCache() {
  blockedImageGenKeys.clear();
  overloadedModelsUntil.clear();
  lastHealthyVisionModel = null;
}

export function isImageGenFreeTierBlocked(apiKey) {
  return blockedImageGenKeys.has((apiKey || '').trim());
}

export const GEMINI_IMAGE_MODELS = [
  {
    id: 'gemini-nano-banana-2.1',
    label: 'Nano Banana 2.1 (Recommended)',
    hint: 'Fast & sharp studio editing',
  },
  {
    id: 'gemini-3-pro-image',
    label: 'Nano Banana Pro',
    hint: 'Highest reasoning & precision',
  },
  {
    id: 'gemini-3.1-flash-lite-image',
    label: 'Nano Banana 2 Lite',
    hint: 'Fastest & lowest cost',
  },
];

export const GEMINI_QA_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
];
export const GEMINI_QA_MODEL = GEMINI_QA_MODELS[0];
export const GEMINI_PING_MODEL = 'gemini-3.5-flash-lite';

export function loadGeminiConfig() {
  try {
    const raw = localStorage.getItem(GEMINI_STORAGE_KEY);
    if (!raw) {
      return { apiKey: '', imageModel: GEMINI_IMAGE_MODELS[0].id };
    }
    const parsed = JSON.parse(raw);
    const validModel = GEMINI_IMAGE_MODELS.some((m) => m.id === parsed?.imageModel)
      ? parsed.imageModel
      : GEMINI_IMAGE_MODELS[0].id;
    return {
      apiKey: typeof parsed?.apiKey === 'string' ? parsed.apiKey.trim() : '',
      imageModel: validModel,
    };
  } catch {
    return { apiKey: '', imageModel: GEMINI_IMAGE_MODELS[0].id };
  }
}

export function saveGeminiConfig({ apiKey, imageModel }) {
  const validModel = GEMINI_IMAGE_MODELS.some((m) => m.id === imageModel)
    ? imageModel
    : GEMINI_IMAGE_MODELS[0].id;
  const clean = {
    apiKey: typeof apiKey === 'string' ? apiKey.trim() : '',
    imageModel: validModel,
  };
  try {
    if (!clean.apiKey) {
      localStorage.removeItem(GEMINI_STORAGE_KEY);
    } else {
      localStorage.setItem(GEMINI_STORAGE_KEY, JSON.stringify(clean));
    }
  } catch {
    // Ignore storage quota / private mode errors
  }
  return clean;
}

export function clearGeminiConfig() {
  try {
    localStorage.removeItem(GEMINI_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
  return { apiKey: '', imageModel: GEMINI_IMAGE_MODELS[0].id };
}

function formatGeminiError(err) {
  const raw = err?.message || String(err || 'Gemini API request failed.');
  const lower = raw.toLowerCase();
  if (lower.includes('api_key_invalid') || lower.includes('api key not valid') || lower.includes('401')) {
    return 'Invalid Gemini API key. Check your key in Google AI Studio.';
  }
  if (lower.includes('403') || lower.includes('permission')) {
    return 'Gemini API access denied (403). Verify key permissions or billing in Google AI Studio.';
  }
  if (lower.includes('429') || lower.includes('quota') || lower.includes('resource_exhausted')) {
    if (lower.includes('limit: 0') || lower.includes('free_tier')) {
      return 'Free tier quota is 0 for Gemini image generation models (Nano Banana). Enable Pay-as-you-go billing in Google AI Studio or switch Spot Fix to Local.';
    }
    const retryMatch = raw.match(/retry in\s+([0-9.]+s)/i);
    const retryNote = retryMatch ? ` Retry in ${retryMatch[1]}.` : '';
    return `Gemini rate limit or quota reached (429).${retryNote} ${raw.slice(0, 140)}`.trim();
  }
  if (lower.includes('503') || lower.includes('high demand') || lower.includes('unavailable') || lower.includes('overloaded')) {
    return 'Gemini servers are currently overloaded (503 high demand). Please try again shortly or switch Spot Fix to Local.';
  }
  if (lower.includes('safety') || lower.includes('blocked')) {
    return 'Gemini blocked this edit due to safety filters. Try adjusting the prompt.';
  }
  if (lower.includes('failed to fetch') || lower.includes('network')) {
    return 'Network error reaching Gemini API. Check your internet connection.';
  }
  return raw.length > 160 ? `${raw.slice(0, 157)}...` : raw;
}

function extractGeneratedImage(interaction) {
  if (interaction?.output_image?.data) {
    return {
      data: interaction.output_image.data,
      mimeType: interaction.output_image.mime_type || 'image/png',
    };
  }
  const steps = Array.isArray(interaction?.steps) ? interaction.steps : [];
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i];
    if (step?.type !== 'model_output' || !Array.isArray(step.content)) continue;
    for (let j = step.content.length - 1; j >= 0; j--) {
      const item = step.content[j];
      if (item?.type === 'image' && item?.data) {
        return {
          data: item.data,
          mimeType: item.mime_type || 'image/png',
        };
      }
    }
  }
  return null;
}

function canvasToBase64Jpeg(canvas, quality = 0.94) {
  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  return dataUrl.split(',')[1] || '';
}

function loadBase64Image(base64Data, mimeType = 'image/png') {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image returned by Gemini.'));
    img.src = `data:${mimeType};base64,${base64Data}`;
  });
}

function renderCleanCompositionCanvas(renderState) {
  const canvas = document.createElement('canvas');
  renderIdComposition(canvas, renderState, {
    showGuide: false,
    showHandles: false,
    showCheckerboard: false,
    florenceBoxes: null,
    qaIssueBoxes: null,
    highlightMask: null,
    lassoPoints: null,
  });

  if (renderState.isBgTransparent) {
    const opaque = document.createElement('canvas');
    opaque.width = canvas.width;
    opaque.height = canvas.height;
    const octx = opaque.getContext('2d');
    octx.fillStyle = '#ffffff';
    octx.fillRect(0, 0, opaque.width, opaque.height);
    octx.drawImage(canvas, 0, 0);
    return opaque;
  }
  return canvas;
}

const GEMINI_CALL_OPTIONS = {
  maxRetries: 0,
  timeout: 25000,
};

async function createGeminiClient(cleanKey) {
  const GoogleGenAI = await loadGoogleGenAI();
  return new GoogleGenAI({
    apiKey: cleanKey,
    apiVersion: 'v1beta',
  });
}

function isRetryableNextModelError(err) {
  const lower = (err?.message || String(err || '')).toLowerCase();
  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('401') ||
    lower.includes('403') ||
    lower.includes('permission')
  ) {
    return false;
  }
  return (
    lower.includes('503') ||
    lower.includes('500') ||
    lower.includes('502') ||
    lower.includes('504') ||
    lower.includes('429') ||
    lower.includes('404') ||
    lower.includes('high demand') ||
    lower.includes('unavailable') ||
    lower.includes('overloaded') ||
    lower.includes('resource_exhausted') ||
    lower.includes('not found') ||
    lower.includes('timeout') ||
    lower.includes('timed out')
  );
}

function getOrderedVisionModels() {
  const now = Date.now();
  const base = [];
  if (lastHealthyVisionModel && GEMINI_QA_MODELS.includes(lastHealthyVisionModel)) {
    base.push(lastHealthyVisionModel);
  }
  for (const m of GEMINI_QA_MODELS) {
    if (!base.includes(m)) base.push(m);
  }
  const fresh = base.filter((m) => (overloadedModelsUntil.get(m) || 0) <= now);
  const cooling = base.filter((m) => (overloadedModelsUntil.get(m) || 0) > now);
  return [...fresh, ...cooling];
}

async function runWithGeminiVisionFallback({ cleanKey, input, responseFormat }) {
  const ai = await createGeminiClient(cleanKey);
  const candidates = getOrderedVisionModels();
  let lastErr = null;

  for (const model of candidates) {
    try {
      const interaction = await ai.interactions.create(
        {
          model,
          store: false,
          input,
          response_format: responseFormat,
        },
        GEMINI_CALL_OPTIONS
      );
      overloadedModelsUntil.delete(model);
      lastHealthyVisionModel = model;
      return { interaction, model };
    } catch (err) {
      lastErr = err;
      if (!isRetryableNextModelError(err)) {
        throw err;
      }
      overloadedModelsUntil.set(model, Date.now() + OVERLOAD_COOLDOWN_MS);
    }
  }
  throw lastErr || new Error('All Gemini vision models are temporarily unavailable (503).');
}

export async function testGeminiApiKey(apiKey) {
  const cleanKey = (apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('Enter a Gemini API key first.');
  }
  try {
    const ai = await createGeminiClient(cleanKey);
    await ai.interactions.create(
      {
        model: GEMINI_PING_MODEL,
        store: false,
        input: 'Reply OK.',
      },
      GEMINI_CALL_OPTIONS
    );
    return { ok: true };
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

/**
 * Masked Gemini Lasso Generative Fill:
 * Sends clean composition + magenta-highlighted reference (both symmetrically padded to 1:1),
 * then un-pads and clips the returned image strictly inside a feathered highlightMask
 * so face pixels outside the user's lasso remain 100% pixel-identical.
 */
export async function runGeminiLassoFill({
  apiKey,
  imageModel,
  renderState,
  highlightMask,
  userPrompt,
}) {
  const cleanKey = (apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('Gemini API key is not configured.');
  }
  if (!renderState?.customerImg || !highlightMask) {
    throw new Error('Highlight a spot on the photo first.');
  }

  const chosenModel = GEMINI_IMAGE_MODELS.some((m) => m.id === imageModel)
    ? imageModel
    : GEMINI_IMAGE_MODELS[0].id;

  const width = renderState.width;
  const height = renderState.height;
  const side = Math.max(width, height);
  const offsetX = Math.round((side - width) / 2);
  const offsetY = Math.round((side - height) / 2);

  const cleanFull = renderCleanCompositionCanvas(renderState);

  const TARGET_SIDE = 1024;
  const cleanSq = document.createElement('canvas');
  cleanSq.width = TARGET_SIDE;
  cleanSq.height = TARGET_SIDE;
  const csCtx = cleanSq.getContext('2d');
  csCtx.fillStyle = '#ffffff';
  csCtx.fillRect(0, 0, TARGET_SIDE, TARGET_SIDE);
  const scale = TARGET_SIDE / side;
  csCtx.drawImage(
    cleanFull,
    offsetX * scale,
    offsetY * scale,
    width * scale,
    height * scale
  );

  const markedSq = document.createElement('canvas');
  markedSq.width = TARGET_SIDE;
  markedSq.height = TARGET_SIDE;
  const msCtx = markedSq.getContext('2d');
  msCtx.drawImage(cleanSq, 0, 0);
  msCtx.save();
  msCtx.globalAlpha = 0.55;
  msCtx.drawImage(
    highlightMask,
    offsetX * scale,
    offsetY * scale,
    width * scale,
    height * scale
  );
  msCtx.restore();

  const cleanBase64 = canvasToBase64Jpeg(cleanSq, 0.94);
  const markedBase64 = canvasToBase64Jpeg(markedSq, 0.94);

  const bgDesc = renderState.isBgTransparent ? '#FFFFFF (solid studio white)' : renderState.bgColor || '#FFFFFF';
  const taskLine =
    userPrompt && userPrompt.trim()
      ? `Requested edit strictly inside the highlighted region: "${userPrompt.trim()}".`
      : 'Clean up any defect strictly inside the highlighted region (such as excess collarbone/shoulder skin, stray original shirt or ghost outlines, collar gaps, or messy hair/collar seams) so the formal ID photo looks clean and natural.';

  const prompt = [
    'You are a precision retouching assistant for a formal government ID photo.',
    'Image 1 is the clean current ID photo. Image 2 shows the exact region the editor circled in bright magenta/pink.',
    taskLine,
    `Strict rules: Edit ONLY pixels inside the magenta highlight region from Image 2. Keep the person's face, eyes, nose, mouth, identity, framing, and everything outside the magenta highlight completely unchanged. Match the studio background color (${bgDesc}), natural skin tone, shadows, and suit fabric seamlessly with zero magenta tint left behind.`,
  ].join('\n');

  try {
    const ai = await createGeminiClient(cleanKey);
    const interaction = await ai.interactions.create(
      {
        model: chosenModel,
        store: false,
        input: [
          { type: 'text', text: prompt },
          { type: 'image', mime_type: 'image/jpeg', data: cleanBase64 },
          { type: 'image', mime_type: 'image/jpeg', data: markedBase64 },
        ],
        response_format: {
          type: 'image',
          aspect_ratio: '1:1',
          image_size: '1K',
        },
      },
      GEMINI_CALL_OPTIONS
    );

    const outImgMeta = extractGeneratedImage(interaction);
    if (!outImgMeta?.data) {
      throw new Error('Gemini did not return an edited image.');
    }

    const genImg = await loadBase64Image(outImgMeta.data, outImgMeta.mimeType);
    const genW = genImg.naturalWidth || genImg.width || TARGET_SIDE;
    const genH = genImg.naturalHeight || genImg.height || TARGET_SIDE;
    const sx = (offsetX / side) * genW;
    const sy = (offsetY / side) * genH;
    const sw = (width / side) * genW;
    const sh = (height / side) * genH;

    // Build feathered selection mask strictly from user's highlightMask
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
    pCtx.drawImage(genImg, sx, sy, sw, sh, 0, 0, width, height);
    pCtx.globalCompositeOperation = 'destination-in';
    pCtx.drawImage(featheredMask, 0, 0, width, height);
    pCtx.globalCompositeOperation = 'source-over';

    return { patchCanvas, model: chosenModel };
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

/**
 * Free-Tier Gemini Vision Spot Planner (uses gemini-4-hydrogen with Free-tier Quota):
 * Inspects full context + zoomed lasso crop + user prompt, then returns a structured JSON
 * surgical fix plan executed cleanly on local masks & content-aware heal layers.
 */
export async function runGeminiSpotPlanner({
  apiKey,
  renderState,
  highlightMask,
  userPrompt,
}) {
  const cleanKey = (apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('Gemini API key is not configured.');
  }
  if (!renderState?.customerImg || !highlightMask) {
    throw new Error('Highlight a spot on the photo first.');
  }

  const bounds = getHighlightBounds(highlightMask);
  if (!bounds.hasHighlight) {
    throw new Error('Highlight a spot on the photo first.');
  }

  const width = renderState.width;
  const height = renderState.height;
  const cleanFull = renderCleanCompositionCanvas(renderState);

  // Full context image with magenta highlight outline/fill
  const fullDim = 512;
  const fullScale = Math.min(1, fullDim / Math.max(width, height));
  const fullMarked = document.createElement('canvas');
  fullMarked.width = Math.max(64, Math.round(width * fullScale));
  fullMarked.height = Math.max(64, Math.round(height * fullScale));
  const fCtx = fullMarked.getContext('2d');
  fCtx.drawImage(cleanFull, 0, 0, fullMarked.width, fullMarked.height);
  fCtx.save();
  fCtx.globalAlpha = 0.45;
  fCtx.drawImage(highlightMask, 0, 0, fullMarked.width, fullMarked.height);
  fCtx.restore();

  // Zoomed crop tightly around the highlighted region
  const bx1 = bounds.normBox.x1 * width;
  const by1 = bounds.normBox.y1 * height;
  const bx2 = bounds.normBox.x2 * width;
  const by2 = bounds.normBox.y2 * height;
  const cx = (bx1 + bx2) / 2;
  const cy = (by1 + by2) / 2;
  const halfSide = Math.max(
    Math.round(Math.max(width, height) * 0.2),
    Math.round(Math.max(bx2 - bx1, by2 - by1) * 0.9)
  );
  const cropX = Math.max(0, Math.min(width - 128, Math.round(cx - halfSide)));
  const cropY = Math.max(0, Math.min(height - 128, Math.round(cy - halfSide)));
  const cropW = Math.min(width - cropX, halfSide * 2);
  const cropH = Math.min(height - cropY, halfSide * 2);

  const zoomMarked = document.createElement('canvas');
  zoomMarked.width = 384;
  zoomMarked.height = Math.max(128, Math.round((cropH / Math.max(1, cropW)) * 384));
  const zCtx = zoomMarked.getContext('2d');
  zCtx.drawImage(
    cleanFull,
    cropX,
    cropY,
    cropW,
    cropH,
    0,
    0,
    zoomMarked.width,
    zoomMarked.height
  );
  zCtx.save();
  zCtx.globalAlpha = 0.42;
  zCtx.drawImage(
    highlightMask,
    cropX,
    cropY,
    cropW,
    cropH,
    0,
    0,
    zoomMarked.width,
    zoomMarked.height
  );
  zCtx.restore();

  const fullB64 = canvasToBase64Jpeg(fullMarked, 0.9);
  const zoomB64 = canvasToBase64Jpeg(zoomMarked, 0.92);

  const planSchema = {
    type: 'object',
    properties: {
      operations: {
        type: 'array',
        items: {
          type: 'string',
          enum: [
            'erase_customer_excess',
            'erase_customer_all',
            'erase_suit',
            'restore_customer',
            'restore_suit',
            'bring_hair_front',
            'content_aware_heal',
            'move_suit',
            'none',
          ],
        },
        description: 'Ordered list of local operations to perform strictly inside the magenta highlight.',
      },
      suitDx: {
        type: 'integer',
        description: `Horizontal suit shift in ${width}px canvas pixels (-36..36) ONLY if move_suit is included; else 0.`,
      },
      suitDy: {
        type: 'integer',
        description: `Vertical suit shift in ${height}px canvas pixels (-36..36; positive lowers suit, negative raises suit) ONLY if move_suit is included; else 0.`,
      },
      suitScaleDelta: {
        type: 'number',
        description: 'Suit scale delta (-0.10..0.10, e.g. 0.03 wider or -0.03 narrower) ONLY if move_suit is included; else 0.',
      },
      explanation: {
        type: 'string',
        description: 'One short sentence describing what defect was seen and what fix was planned.',
      },
    },
    required: ['operations', 'suitDx', 'suitDy', 'suitScaleDelta', 'explanation'],
  };

  const userTask =
    userPrompt && userPrompt.trim()
      ? `Editor request: "${userPrompt.trim()}".`
      : 'Editor left prompt blank: inspect strictly inside the magenta highlight and fix any visible composite defect (or return "none" if clean).';

  const prompt = [
    `You are an expert ID-photo compositing planner working on a ${width}x${height} px canvas. You are seeing TWO images:`,
    '- Image 1: Full ID photo showing the magenta highlight region in context.',
    '- Image 2: Tight zoom into the magenta highlight region.',
    'The photo has 2 source layers: the customer portrait underneath, and a formal suit overlay PNG on top.',
    userTask,
    'Choose exact local operations for the magenta highlight (prefer pixel fixes inside the highlight first):',
    '- "erase_customer_excess": erase leftover old shirt, ghost cutout outline, or exposed collarbone/trapezius skin outside the suit (protects jawline).',
    '- "erase_customer_all": aggressively erase customer pixels inside the highlight even right up to the jaw/neck edge.',
    '- "erase_suit": erase part of the suit overlay inside the highlight.',
    '- "restore_customer": bring back accidentally erased neck, skin, jaw, or hair from the original customer photo inside the highlight.',
    '- "restore_suit": bring back accidentally erased suit lapel/edge inside the highlight.',
    '- "bring_hair_front": reveal customer hair in front of the suit shoulder inside the highlight.',
    '- "content_aware_heal": blend/smooth pixels inside the highlight from surrounding background, skin, or fabric (best for blemishes, neck shadows, halo smudges, collar-tip fringes, or uneven seams).',
    `- "move_suit": ONLY if the entire collar/suit position needs shifting. When using move_suit on a ${width}x${height} canvas, provide real visible non-zero values (e.g. suitDy between 8 and 24 or -8 and -24, and/or suitScaleDelta like 0.03 or -0.03) — NEVER leave all three at 0.`,
    '- "none": if the highlighted spot is already completely clean.',
  ].join('\n');

  try {
    const { interaction, model } = await runWithGeminiVisionFallback({
      cleanKey,
      input: [
        { type: 'text', text: prompt },
        { type: 'image', mime_type: 'image/jpeg', data: fullB64 },
        { type: 'image', mime_type: 'image/jpeg', data: zoomB64 },
      ],
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: planSchema,
      },
    });

    const rawText = (interaction?.output_text || '').trim();
    let parsed = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      const m = rawText.match(/\{[\s\S]*\}/);
      if (m) parsed = JSON.parse(m[0]);
    }

    let operations = Array.isArray(parsed?.operations)
      ? parsed.operations.filter(Boolean)
      : ['none'];
    let suitDx = Math.max(-36, Math.min(36, Math.round(Number(parsed?.suitDx) || 0)));
    let suitDy = Math.max(-36, Math.min(36, Math.round(Number(parsed?.suitDy) || 0)));
    let suitScaleDelta = Math.max(
      -0.1,
      Math.min(0.1, Number(parsed?.suitScaleDelta) || 0)
    );
    const explanation =
      (typeof parsed?.explanation === 'string' && parsed.explanation.trim()) ||
      `Gemini (${model}) reviewed highlighted spot.`;

    if (operations.includes('move_suit')) {
      const minPx = Math.max(6, Math.round(height / 150));
      if (suitDx !== 0 && Math.abs(suitDx) < minPx) {
        suitDx = Math.sign(suitDx) * minPx;
      }
      if (suitDy !== 0 && Math.abs(suitDy) < minPx) {
        suitDy = Math.sign(suitDy) * minPx;
      }
      if (suitScaleDelta !== 0 && Math.abs(suitScaleDelta) < 0.02) {
        suitScaleDelta = Math.sign(suitScaleDelta) * 0.025;
      }
      if (suitDx === 0 && suitDy === 0 && suitScaleDelta === 0) {
        const expLower = explanation.toLowerCase();
        if (/\b(down|downward|lower|drop)\b/.test(expLower)) suitDy = 10;
        else if (/\b(up|upward|raise|higher)\b/.test(expLower)) suitDy = -10;
        if (/\bleft\b/.test(expLower)) suitDx = -8;
        else if (/\bright\b/.test(expLower)) suitDx = 8;
        if (/\b(scale|wider|larger|bigger|expand|increase)\b/.test(expLower)) {
          suitScaleDelta = 0.03;
        } else if (/\b(narrow|smaller|tighter|reduce|shrink|decrease)\b/.test(expLower)) {
          suitScaleDelta = -0.03;
        }
        if (suitDx === 0 && suitDy === 0 && suitScaleDelta === 0) {
          operations = operations.filter((op) => op !== 'move_suit');
          if (operations.length === 0) operations = ['none'];
        }
      }
    }

    return {
      operations,
      suitDx,
      suitDy,
      suitScaleDelta,
      explanation,
      model,
    };
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

/**
 * Smart Gemini Spot Fix Router:
 * Uses Paid Nano Banana generative fill when billing is enabled; if the project is on
 * Free tier (limit: 0), automatically remembers for this session and runs Free-tier
 * Gemini 4 Vision Spot Planner + Local Content-Aware Heal without throwing a 429 error.
 */
export async function runGeminiSmartSpotFix({
  apiKey,
  imageModel,
  renderState,
  highlightMask,
  userPrompt,
}) {
  const cleanKey = (apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('Gemini API key is not configured.');
  }

  if (!blockedImageGenKeys.has(cleanKey)) {
    try {
      const genRes = await runGeminiLassoFill({
        apiKey: cleanKey,
        imageModel,
        renderState,
        highlightMask,
        userPrompt,
      });
      return { mode: 'generative', ...genRes };
    } catch (err) {
      const msg = (err?.message || '').toLowerCase();
      const isFreeTierLimitZero =
        msg.includes('free tier quota is 0') ||
        msg.includes('limit: 0') ||
        msg.includes('free_tier') ||
        msg.includes('pay-as-you-go');
      if (!isFreeTierLimitZero) {
        throw err;
      }
      blockedImageGenKeys.add(cleanKey);
    }
  }

  const plan = await runGeminiSpotPlanner({
    apiKey: cleanKey,
    renderState,
    highlightMask,
    userPrompt,
  });
  return { mode: 'planner', plan, model: plan.model || GEMINI_QA_MODEL };
}

/**
 * Gemini 4 Visual QA Checker:
 * Inspects rendered ID photo for print readiness with structured PASS / NEEDS_FIX output.
 */
export async function runGeminiVisualCheck({ apiKey, renderState }) {
  const cleanKey = (apiKey || '').trim();
  if (!cleanKey) {
    throw new Error('Gemini API key is not configured.');
  }
  if (!renderState?.customerImg) {
    throw new Error('Upload a customer photo first.');
  }

  const cleanFull = renderCleanCompositionCanvas(renderState);
  const maxDim = 768;
  const scale = Math.min(1, maxDim / Math.max(cleanFull.width, cleanFull.height));
  const w = Math.max(64, Math.round(cleanFull.width * scale));
  const h = Math.max(64, Math.round(cleanFull.height * scale));

  const scaled = document.createElement('canvas');
  scaled.width = w;
  scaled.height = h;
  scaled.getContext('2d').drawImage(cleanFull, 0, 0, w, h);
  const imageBase64 = canvasToBase64Jpeg(scaled, 0.9);

  const qaSchema = {
    type: 'object',
    properties: {
      verdict: {
        type: 'string',
        enum: ['PASS', 'NEEDS_FIX'],
        description: 'PASS if print-ready with zero visible composite artifacts; NEEDS_FIX if defects remain.',
      },
      critique: {
        type: 'string',
        description: 'One concise studio sentence summarizing print readiness or the exact visible defect.',
      },
      issues: {
        type: 'array',
        items: { type: 'string' },
        description: 'Short phrases naming specific remaining issues, or empty array if PASS.',
      },
    },
    required: ['verdict', 'critique', 'issues'],
  };

  const prompt = [
    'Inspect this formal studio ID photo composite for Philippine print-shop readiness.',
    'Check carefully for real composite defects ONLY:',
    '1. Head centering, level posture, and clean studio face exposure.',
    '2. Suit collar & shoulder fit around the neck (misaligned collar, crooked jacket, white gap between neck and collar).',
    '3. Excess bare collarbone/shoulder skin or stray old shirt/ghost outlines peeking outside the suit.',
    '4. Hair awkwardly clipped behind suit shoulders or bitten notches around hair/neck/suit edges.',
    'Return PASS if it looks clean, balanced, and ready to print — do NOT invent problems or nitpick minor natural anatomy.',
  ].join('\n');

  try {
    const { interaction, model } = await runWithGeminiVisionFallback({
      cleanKey,
      input: [
        { type: 'text', text: prompt },
        { type: 'image', mime_type: 'image/jpeg', data: imageBase64 },
      ],
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: qaSchema,
      },
    });

    const rawText = (interaction?.output_text || '').trim();
    let parsed = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        parsed = JSON.parse(jsonMatch[0]);
      }
    }

    const verdict = parsed?.verdict === 'NEEDS_FIX' ? 'NEEDS_FIX' : 'PASS';
    const issues = Array.isArray(parsed?.issues) ? parsed.issues.filter(Boolean) : [];
    const critique =
      (typeof parsed?.critique === 'string' && parsed.critique.trim()) ||
      (verdict === 'PASS'
        ? 'Photo framing, suit fit, and cutout edges look print-ready.'
        : 'Composite defect detected around neck, collar, or cutout edge.');

    return {
      verdict,
      critique,
      rawText: `${critique} ${issues.join(' ')}`.trim(),
      issues,
      source: 'gemini',
      model,
      badge: model.startsWith('gemini-4') ? 'GEMINI 4' : 'GEMINI FLASH',
    };
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}
