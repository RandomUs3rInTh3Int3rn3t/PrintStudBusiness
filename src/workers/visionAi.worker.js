/**
 * Dedicated Web Worker for 100% In-Browser Deep Vision AI (@huggingface/transformers v3):
 * 1. Florence-2 (onnx-community/Florence-2-base-ft) -> Spatial pinpointing [x1, y1, x2, y2]
 * 2. SmolVLM (HuggingFaceTB/SmolVLM-256M-Instruct)  -> Visual Pass/Fail Quality Checker
 *
 * Cross-Hardware Adaptive Execution:
 * - Probes real WebGPU adapter capabilities (shader-f16, maxBufferSize) + crossOriginIsolated WASM threads.
 * - Never requests unsupported fp16 on Intel UHD / older AMD / CPU-only PCs.
 * - Automatically falls back from WebGPU to CPU • WASM on driver/OOM/shader failures.
 *
 * Memory Safeguard for 8 GB RAM laptops:
 * Only ONE Vision model is kept loaded at a time. Switching automatically calls .dispose()
 * on the previous model while keeping weights cached in browser storage for fast reload.
 */
import {
  env,
  AutoProcessor,
  AutoModelForVision2Seq,
  Florence2ForConditionalGeneration,
  RawImage,
} from '@huggingface/transformers';

// 100% locally bundled Deep Vision AI models & ONNX WASM (zero internet required)
const BASE_URL = import.meta.env.BASE_URL || '/';
const NORMALIZED_BASE = BASE_URL.endsWith('/') ? BASE_URL : `${BASE_URL}/`;
const WORKER_ORIGIN =
  typeof self !== 'undefined' && self.location?.origin && self.location.origin !== 'null'
    ? self.location.origin
    : '';
const LOCAL_HF_BASE = `${WORKER_ORIGIN}${NORMALIZED_BASE}models/hf/`;
const LOCAL_HF_WASM = `${LOCAL_HF_BASE}wasm/`;

env.allowLocalModels = true;
env.allowRemoteModels = false;
env.localModelPath = LOCAL_HF_BASE;
env.useBrowserCache = false;
if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.wasmPaths = LOCAL_HF_WASM;
}

const FLORENCE_MODEL_ID = 'onnx-community/Florence-2-base-ft';
const SMOLVLM_MODEL_ID = 'HuggingFaceTB/SmolVLM-256M-Instruct';

let activeModelKey = null; // 'florence' | 'smolvlm' | null
let activeModel = null;
let activeProcessor = null;
let hardwareProfile = null;
let webgpuFallbackForced = false;

function configureOnnxWasm(wasmThreads) {
  if (env.backends?.onnx?.wasm) {
    env.backends.onnx.wasm.wasmPaths = LOCAL_HF_WASM;
    env.backends.onnx.wasm.numThreads = wasmThreads;
    env.backends.onnx.wasm.proxy = false; // already running inside a dedicated Web Worker
  }
}

function formatRuntimeBadge(profile) {
  if (profile?.device === 'webgpu') {
    return profile.supportsFp16 ? 'WEBGPU • FP16' : 'WEBGPU • FP32';
  }
  return 'CPU • WASM';
}

async function detectHardwareProfile() {
  if (hardwareProfile) return hardwareProfile;

  const isCrossOriginIsolated = Boolean(typeof self !== 'undefined' && self.crossOriginIsolated);
  const logicalCores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;
  const wasmThreads = isCrossOriginIsolated ? Math.min(4, Math.max(1, logicalCores - 1)) : 1;

  configureOnnxWasm(wasmThreads);

  let fallbackReason = null;

  if (!webgpuFallbackForced && typeof navigator !== 'undefined' && navigator.gpu) {
    try {
      const defaultAdapter = await navigator.gpu.requestAdapter();
      const adapter =
        defaultAdapter || (await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }));

      if (adapter) {
        const maxBufferSize = adapter.limits?.maxBufferSize || 0;
        const isLowMemAdapter = maxBufferSize > 0 && maxBufferSize < 512 * 1024 * 1024;
        // Transformers.js checks shader-f16 on the default adapter (navigator.gpu.requestAdapter())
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
          hardwareProfile = profile;
          return hardwareProfile;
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
  hardwareProfile = wasmProfile;
  return hardwareProfile;
}

function getFlorenceDtype() {
  return {
    embed_tokens: 'q4',
    vision_encoder: 'q4',
    encoder_model: 'q4',
    decoder_model_merged: 'q4',
  };
}

function getSmolVlmDtype() {
  return 'q4';
}

async function unloadCurrentModel() {
  if (activeModel) {
    try {
      await activeModel.dispose?.();
    } catch {
      // Ignore disposal errors
    }
  }
  activeModel = null;
  activeProcessor = null;
  activeModelKey = null;
}

async function switchProfileToWasm(reason, requestId, modelLabel) {
  webgpuFallbackForced = true;
  await unloadCurrentModel();

  const base = hardwareProfile || (await detectHardwareProfile());
  const nextProfile = {
    ...base,
    device: 'wasm',
    supportsFp16: false,
    fallbackReason: reason,
    badge: 'CPU • WASM',
  };
  nextProfile.badge = formatRuntimeBadge(nextProfile);
  hardwareProfile = nextProfile;
  configureOnnxWasm(nextProfile.wasmThreads);

  self.postMessage({
    type: 'fallback',
    requestId,
    modelLabel,
    profile: nextProfile,
    notice: `${modelLabel} switched from WebGPU to CPU • WASM (${reason}).`,
  });

  return nextProfile;
}

async function runWithWebGpuFallback(requestId, modelLabel, runnerFn) {
  const profile = await detectHardwareProfile();
  try {
    return await runnerFn(profile);
  } catch (err) {
    if (profile.device !== 'webgpu') {
      throw err;
    }
    const rawMsg = err?.message || 'WebGPU execution failed';
    const shortReason = rawMsg.length > 90 ? `${rawMsg.slice(0, 87)}...` : rawMsg;
    const wasmProfile = await switchProfileToWasm(shortReason, requestId, modelLabel);
    return runnerFn(wasmProfile);
  }
}

function createProgressReporter(requestId, modelLabel, profile) {
  return (info) => {
    if (!info) return;
    if (info.status === 'progress' && typeof info.progress === 'number') {
      self.postMessage({
        type: 'progress',
        requestId,
        modelLabel,
        profile,
        badge: profile.badge,
        file: info.file || '',
        percent: Math.round(info.progress),
        status: `Loading local ${modelLabel} (${Math.round(info.progress)}%)...`,
      });
    } else if (info.status === 'initiate') {
      self.postMessage({
        type: 'progress',
        requestId,
        modelLabel,
        profile,
        badge: profile.badge,
        file: info.file || '',
        percent: 5,
        status: `Loading local ${modelLabel}...`,
      });
    }
  };
}

async function ensureFlorenceLoaded(requestId, profile) {
  if (activeModelKey === 'florence' && activeModel && activeProcessor) {
    return { model: activeModel, processor: activeProcessor, profile };
  }

  await unloadCurrentModel();
  const progress_callback = createProgressReporter(requestId, 'Florence-2', profile);

  const processor = await AutoProcessor.from_pretrained(FLORENCE_MODEL_ID, {
    local_files_only: true,
    progress_callback,
  });

  let model;
  try {
    model = await Florence2ForConditionalGeneration.from_pretrained(FLORENCE_MODEL_ID, {
      dtype: getFlorenceDtype(),
      device: profile.device,
      local_files_only: true,
      progress_callback,
    });
  } catch (err) {
    await unloadCurrentModel();
    throw err;
  }

  activeModelKey = 'florence';
  activeModel = model;
  activeProcessor = processor;
  return { model, processor, profile };
}

async function ensureSmolVlmLoaded(requestId, profile) {
  if (activeModelKey === 'smolvlm' && activeModel && activeProcessor) {
    return { model: activeModel, processor: activeProcessor, profile };
  }

  await unloadCurrentModel();
  const progress_callback = createProgressReporter(requestId, 'SmolVLM-256M', profile);

  const processor = await AutoProcessor.from_pretrained(SMOLVLM_MODEL_ID, {
    local_files_only: true,
    progress_callback,
  });

  let model;
  try {
    model = await AutoModelForVision2Seq.from_pretrained(SMOLVLM_MODEL_ID, {
      dtype: getSmolVlmDtype(),
      device: profile.device,
      local_files_only: true,
      progress_callback,
    });
  } catch (err) {
    await unloadCurrentModel();
    throw err;
  }

  activeModelKey = 'smolvlm';
  activeModel = model;
  activeProcessor = processor;
  return { model, processor, profile };
}

/**
 * Run Florence-2 Phrase Grounding to pinpoint exact [x1, y1, x2, y2] bounding boxes
 * for face, neck, shirt collar, suit jacket, and hair.
 */
async function runFlorencePinpoint(requestId, imageBlob) {
  return runWithWebGpuFallback(requestId, 'Florence-2', async (profile) => {
    const { model, processor } = await ensureFlorenceLoaded(requestId, profile);

    self.postMessage({
      type: 'progress',
      requestId,
      modelLabel: 'Florence-2',
      profile,
      badge: profile.badge,
      percent: 90,
      status: `Florence-2 (${profile.badge}) pinpointing suit, collar & face...`,
    });

    const image = await RawImage.fromBlob(imageBlob);
    const task = '<CAPTION_TO_PHRASE_GROUNDING>';
    const textPrompt = 'face, neck, shirt collar, suit jacket, tie, hair';
    const prompts = processor.construct_prompts(task);

    const textInputs = processor.tokenizer(prompts[0] + textPrompt);
    const visionInputs = await processor(image);

    const generatedIds = await model.generate({
      ...textInputs,
      ...visionInputs,
      max_new_tokens: 160,
      do_sample: false,
    });

    const generatedText = processor.batch_decode(generatedIds, {
      skip_special_tokens: false,
    })[0];

    const parsed = processor.post_process_generation(generatedText, task, image.size);
    const grounding = parsed?.[task] || { bboxes: [], labels: [] };

    const boxes = (grounding.bboxes || []).map((bbox, i) => ({
      label: (grounding.labels?.[i] || 'object').trim().toLowerCase(),
      // Normalize to [0..1] coordinates relative to image dimensions
      x1: Math.max(0, Math.min(1, bbox[0] / image.width)),
      y1: Math.max(0, Math.min(1, bbox[1] / image.height)),
      x2: Math.max(0, Math.min(1, bbox[2] / image.width)),
      y2: Math.max(0, Math.min(1, bbox[3] / image.height)),
    }));

    return {
      device: profile.device,
      badge: profile.badge,
      profile,
      boxes,
      rawText: generatedText,
    };
  });
}

/**
 * Run SmolVLM-256M Visual Inspector on the rendered ID photo (or a zoomed-in highlight crop)
 * to return a PASS / NEEDS_FIX verdict and short visual critique.
 */
async function runSmolVlmVisualCheck(requestId, imageBlob, customPrompt = null) {
  return runWithWebGpuFallback(requestId, 'SmolVLM-256M', async (profile) => {
    const { model, processor } = await ensureSmolVlmLoaded(requestId, profile);

    self.postMessage({
      type: 'progress',
      requestId,
      modelLabel: 'SmolVLM-256M',
      profile,
      badge: profile.badge,
      percent: 90,
      status: `SmolVLM (${profile.badge}) visually inspecting ${customPrompt ? 'highlighted area' : 'ID photo'}...`,
    });

    const image = await RawImage.fromBlob(imageBlob);

    const messages = [
      {
        role: 'user',
        content: [
          { type: 'image' },
          {
            type: 'text',
            text:
              customPrompt ||
              'Inspect this formal ID photo carefully for print quality. Check ALL 4 items: (1) Is the face centered, upright, and well-lit? (2) Is any bare shoulder/trapezius skin or enlarged neck bulge sticking out above or outside the suit collar? (3) Is any old shirt, collar, or thin ghost outline peeking above the suit shoulders? (4) Is there any white gap, notch, misalignment, or clipped hair between the neck, hair, and suit collar? Start with "VERDICT: PASS" ONLY if all 4 look clean and natural. Otherwise start with "VERDICT: NEEDS FIX" followed by one short sentence naming the exact defect.',
          },
        ],
      },
    ];

    const prompt = processor.apply_chat_template(messages, { add_generation_prompt: true });
    const inputs = await processor(prompt, [image], { do_image_splitting: false });

    const generatedIds = await model.generate({
      ...inputs,
      max_new_tokens: 96,
      do_sample: false,
    });

    const decoded = processor.batch_decode(generatedIds, { skip_special_tokens: true })[0] || '';
    // Extract assistant reply after the prompt
    const assistantSplit = decoded.split(/Assistant:\s*/i);
    const reply = (assistantSplit.length > 1 ? assistantSplit[assistantSplit.length - 1] : decoded).trim();

    const upper = reply.toUpperCase();
    const looksExplicitlyClean =
      /\b(VERDICT:\s*PASS|LOOKS CLEAN|LOOKS GOOD|WELL LIT|PROPERLY ALIGNED|NO DEFECT|NO ISSUE|NO PROBLEM|CLEAN AND NATURAL)\b/.test(
        upper
      );
    const hasDefectKeyword =
      /\b(NEEDS FIX|FAIL|STICKING OUT|NOT ALIGNED|MISALIGN|TOO LOW|TOO HIGH|CROOKED|TILTED|BULGE|SHOULDER SKIN|ENLARGED|GHOST OUTLINE|STRAY OUTLINE|OUTLINE|NOTCH|GAP|UNNATURAL|OVEREXPOSED|UNDEREXPOSED|TOO DARK|TOO BRIGHT|DIM|CLIPPED HAIR|BEHIND THE SUIT|LEFTOVER SHIRT|OLD SHIRT|ARTIFACT|HALO|UNEVEN)\b/.test(
        upper
      );
    const isNeedsFix =
      upper.includes('NEEDS FIX') ||
      upper.includes('FAIL') ||
      (hasDefectKeyword && !looksExplicitlyClean);

    return {
      device: profile.device,
      badge: profile.badge,
      profile,
      verdict: isNeedsFix ? 'NEEDS_FIX' : 'PASS',
      critique: reply.replace(/^VERDICT:\s*(PASS|NEEDS FIX)[.:\-\s]*/i, '').trim() || reply,
      rawText: reply,
    };
  });
}

self.onmessage = async (event) => {
  const { type, requestId, imageBlob } = event.data || {};
  try {
    if (type === 'probe') {
      const profile = await detectHardwareProfile();
      self.postMessage({ type: 'result', requestId, action: 'probe', result: { profile } });
    } else if (type === 'pinpoint') {
      const result = await runFlorencePinpoint(requestId, imageBlob);
      self.postMessage({ type: 'result', requestId, action: 'pinpoint', result });
    } else if (type === 'visual_check') {
      const result = await runSmolVlmVisualCheck(requestId, imageBlob);
      self.postMessage({ type: 'result', requestId, action: 'visual_check', result });
    } else if (type === 'spot_check') {
      const spotPrompt =
        'Inspect this zoomed-in highlighted area of a formal ID photo carefully. Identify any defect here: (a) excess collarbone/shoulder skin or neck bulge outside the suit collar, (b) leftover original shirt, collar, or thin ghost outline above the suit, (c) white gap or bitten notch on the neck/jaw/collar, or (d) hair clipped behind the suit shoulder. Start with "VERDICT: PASS" if clean, or "VERDICT: NEEDS FIX" followed by one short sentence naming the exact defect.';
      const result = await runSmolVlmVisualCheck(requestId, imageBlob, spotPrompt);
      self.postMessage({ type: 'result', requestId, action: 'spot_check', result });
    } else if (type === 'unload') {
      await unloadCurrentModel();
      self.postMessage({
        type: 'result',
        requestId,
        action: 'unload',
        result: { unloaded: true, profile: hardwareProfile },
      });
    }
  } catch (err) {
    self.postMessage({
      type: 'error',
      requestId,
      error: err?.message || 'Deep Vision AI worker failed.',
    });
  }
};
