/**
 * Downloads and bundles all offline AI assets into public/models/
 * so PH ID Studio runs 100% locally with zero internet downloads in the browser:
 *  1. MediaPipe WASM (copied from node_modules/@mediapipe/tasks-vision/wasm)
 *     + FaceLandmarker, PoseLandmarker Lite, Selfie Multiclass Segmenter
 *  2. @imgly/background-removal@1.7.0 isnet_fp16 model + onnxruntime-web WASM chunks
 *  3. Transformers.js ONNX Runtime WASM (copied from node_modules/@huggingface/transformers/dist)
 *  4. Deep Vision AI models (q4 universal):
 *     - onnx-community/Florence-2-base-ft
 *     - HuggingFaceTB/SmolVLM-256M-Instruct
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const MODELS_DIR = path.join(ROOT, 'public', 'models');
const MEDIAPIPE_DIR = path.join(MODELS_DIR, 'mediapipe');
const MEDIAPIPE_WASM_DIR = path.join(MEDIAPIPE_DIR, 'wasm');
const IMGLY_DIR = path.join(MODELS_DIR, 'imgly');
const HF_DIR = path.join(MODELS_DIR, 'hf');
const HF_WASM_DIR = path.join(HF_DIR, 'wasm');

const MEDIAPIPE_FILES = [
  {
    name: 'face_landmarker.task',
    url: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  },
  {
    name: 'pose_landmarker_lite.task',
    url: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
  },
  {
    name: 'selfie_multiclass_256x256.tflite',
    url: 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite',
  },
];

const IMGLY_RESOURCE_KEYS = [
  '/onnxruntime-web/ort-wasm-simd-threaded.jsep.wasm',
  '/onnxruntime-web/ort-wasm-simd-threaded.wasm',
  '/onnxruntime-web/ort-wasm-simd-threaded.jsep.mjs',
  '/onnxruntime-web/ort-wasm-simd-threaded.mjs',
  '/models/isnet_fp16',
];

const HF_REPOS = [
  {
    id: 'onnx-community/Florence-2-base-ft',
    files: [
      'added_tokens.json',
      'config.json',
      'generation_config.json',
      'merges.txt',
      'preprocessor_config.json',
      'special_tokens_map.json',
      'tokenizer.json',
      'tokenizer_config.json',
      'vocab.json',
      'onnx/embed_tokens_q4.onnx',
      'onnx/vision_encoder_q4.onnx',
      'onnx/encoder_model_q4.onnx',
      'onnx/decoder_model_merged_q4.onnx',
    ],
  },
  {
    id: 'HuggingFaceTB/SmolVLM-256M-Instruct',
    files: [
      'added_tokens.json',
      'chat_template.json',
      'config.json',
      'generation_config.json',
      'merges.txt',
      'preprocessor_config.json',
      'processor_config.json',
      'special_tokens_map.json',
      'tokenizer.json',
      'tokenizer_config.json',
      'vocab.json',
      'onnx/embed_tokens_q4.onnx',
      'onnx/vision_encoder_q4.onnx',
      'onnx/decoder_model_merged_q4.onnx',
    ],
  },
];

async function fileExistsWithSize(filePath, expectedSize = null) {
  try {
    const stat = await fs.stat(filePath);
    if (expectedSize !== null) return stat.size === expectedSize;
    return stat.size > 0;
  } catch {
    return false;
  }
}

async function downloadFile(url, destPath, expectedSize = null) {
  if (await fileExistsWithSize(destPath, expectedSize)) {
    return { skipped: true };
  }
  await fs.mkdir(path.dirname(destPath), { recursive: true });
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} downloading ${url}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (expectedSize !== null && buf.length !== expectedSize) {
    throw new Error(`Size mismatch for ${destPath}: got ${buf.length}, expected ${expectedSize}`);
  }
  await fs.writeFile(destPath, buf);
  return { skipped: false, bytes: buf.length };
}

async function bundleMediaPipe() {
  console.log('\n[1/4] Bundling MediaPipe WASM + AI Assist models...');
  await fs.mkdir(MEDIAPIPE_WASM_DIR, { recursive: true });

  const srcWasmDir = path.join(ROOT, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
  const wasmFiles = await fs.readdir(srcWasmDir);
  for (const name of wasmFiles) {
    await fs.copyFile(path.join(srcWasmDir, name), path.join(MEDIAPIPE_WASM_DIR, name));
  }
  console.log(`  Copied ${wasmFiles.length} MediaPipe WASM files from node_modules.`);

  for (const item of MEDIAPIPE_FILES) {
    const dest = path.join(MEDIAPIPE_DIR, item.name);
    const result = await downloadFile(item.url, dest);
    console.log(
      result.skipped
        ? `  [cached] ${item.name}`
        : `  [saved]  ${item.name} (${(result.bytes / 1048576).toFixed(2)} MB)`
    );
  }
}

async function bundleImgly() {
  console.log('\n[2/4] Bundling @imgly/background-removal (isnet_fp16 + ONNX WASM)...');
  await fs.mkdir(IMGLY_DIR, { recursive: true });

  const pkgJsonPath = path.join(ROOT, 'node_modules', '@imgly', 'background-removal', 'package.json');
  const pkg = JSON.parse(await fs.readFile(pkgJsonPath, 'utf8'));
  const baseUrl = `https://staticimgly.com/@imgly/background-removal-data/${pkg.version}/dist/`;

  const manifestRes = await fetch(`${baseUrl}resources.json`);
  if (!manifestRes.ok) {
    throw new Error(`Failed to fetch IMG.LY resources.json (HTTP ${manifestRes.status})`);
  }
  const fullManifest = await manifestRes.json();

  const filteredManifest = {};
  const chunks = [];
  for (const key of IMGLY_RESOURCE_KEYS) {
    const entry = fullManifest[key];
    if (!entry) {
      throw new Error(`Expected IMG.LY resource key not found: ${key}`);
    }
    filteredManifest[key] = entry;
    for (const chunk of entry.chunks) {
      chunks.push({
        key,
        name: chunk.name,
        expectedSize: chunk.offsets[1] - chunk.offsets[0],
      });
    }
  }

  await fs.writeFile(
    path.join(IMGLY_DIR, 'resources.json'),
    JSON.stringify(filteredManifest, null, 2),
    'utf8'
  );
  console.log(`  Saved resources.json (${IMGLY_RESOURCE_KEYS.length} entries, ${chunks.length} chunks).`);

  let done = 0;
  let totalBytes = 0;
  const concurrency = 4;
  let cursor = 0;

  async function worker() {
    while (cursor < chunks.length) {
      const idx = cursor++;
      const chunk = chunks[idx];
      const dest = path.join(IMGLY_DIR, chunk.name);
      const res = await downloadFile(`${baseUrl}${chunk.name}`, dest, chunk.expectedSize);
      done++;
      totalBytes += chunk.expectedSize;
      if (!res.skipped || done === chunks.length) {
        console.log(
          `  [${done}/${chunks.length}] ${chunk.name} (${(chunk.expectedSize / 1048576).toFixed(2)} MB)${res.skipped ? ' [cached]' : ''}`
        );
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  console.log(`  Total IMG.LY bundle: ${(totalBytes / 1048576).toFixed(2)} MB.`);
}

async function bundleHfWasm() {
  console.log('\n[3/4] Bundling Transformers.js ONNX Runtime WASM...');
  await fs.mkdir(HF_WASM_DIR, { recursive: true });
  const srcDist = path.join(ROOT, 'node_modules', '@huggingface', 'transformers', 'dist');
  const distFiles = await fs.readdir(srcDist);
  const ortFiles = distFiles.filter((f) => f.startsWith('ort-wasm'));
  for (const name of ortFiles) {
    await fs.copyFile(path.join(srcDist, name), path.join(HF_WASM_DIR, name));
  }
  console.log(`  Copied ${ortFiles.length} ONNX WASM files from node_modules/@huggingface/transformers/dist.`);
}

async function bundleHfModels() {
  console.log('\n[4/4] Bundling Florence-2 & SmolVLM-256M (q4 universal)...');
  for (const repo of HF_REPOS) {
    console.log(`  Repo: ${repo.id}`);
    const treeRes = await fetch(`https://huggingface.co/api/models/${repo.id}/tree/main?recursive=true`);
    if (!treeRes.ok) {
      throw new Error(`Failed to fetch HF tree for ${repo.id} (HTTP ${treeRes.status})`);
    }
    const tree = await treeRes.json();
    const sizeMap = new Map(tree.filter((e) => e.type === 'file').map((e) => [e.path, e.size]));

    let repoBytes = 0;
    for (const relPath of repo.files) {
      const expectedSize = sizeMap.get(relPath) ?? null;
      const url = `https://huggingface.co/${repo.id}/resolve/main/${relPath}`;
      const dest = path.join(HF_DIR, repo.id, relPath);
      const res = await downloadFile(url, dest, expectedSize);
      const sizeMb = ((expectedSize ?? res.bytes ?? 0) / 1048576).toFixed(2);
      repoBytes += expectedSize ?? res.bytes ?? 0;
      console.log(
        res.skipped
          ? `    [cached] ${relPath} (${sizeMb} MB)`
          : `    [saved]  ${relPath} (${sizeMb} MB)`
      );
    }
    console.log(`  Total for ${repo.id}: ${(repoBytes / 1048576).toFixed(2)} MB.`);
  }
}

async function main() {
  await bundleMediaPipe();
  await bundleImgly();
  await bundleHfWasm();
  await bundleHfModels();
  console.log('\nDone! All offline AI models are bundled in public/models/.');
}

main().catch((err) => {
  console.error('\nFailed to bundle offline models:', err);
  process.exit(1);
});
