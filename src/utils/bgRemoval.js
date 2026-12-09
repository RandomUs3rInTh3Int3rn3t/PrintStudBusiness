import { removeBackground } from '@imgly/background-removal';

/**
 * Runs 100% client-side AI background removal using @imgly/background-removal (WASM/WebGPU).
 * Zero server uploads, zero external API keys, and zero face distortion (only segments alpha).
 *
 * @param {Blob | File | string} imageSource
 * @param {(status: { stage: string, percent: number, detail: string }) => void} onProgress
 * @returns {Promise<Blob>} Transparent PNG blob of the customer cutout
 */
export async function removePhotoBackground(imageSource, onProgress) {
  let highestPercent = 0;

  // Resolve absolute URL to locally bundled IMG.LY assets in public/models/imgly/
  const basePath = import.meta.env.BASE_URL || '/';
  const normalizedBase = basePath.endsWith('/') ? basePath : `${basePath}/`;
  const localPublicPath = new URL(`${normalizedBase}models/imgly/`, window.location.href).toString();

  const config = {
    // Load bundled isnet_fp16 + ONNX WASM directly from local public/models/imgly/ (100% offline)
    publicPath: localPublicPath,
    model: 'isnet_fp16',
    output: {
      format: 'image/png',
      quality: 1,
    },
    progress: (key, current, total) => {
      const ratio = total > 0 ? Math.min(1, current / total) : 0;
      const isFetch = typeof key === 'string' && key.toLowerCase().includes('fetch');
      const isCompute = typeof key === 'string' && key.toLowerCase().includes('compute');

      let stage = 'Processing photo...';
      let percent = Math.round(ratio * 100);
      let detail = '';

      if (isFetch) {
        stage = 'Loading local AI model (100% offline)...';
        percent = Math.round(ratio * 75);
        if (total > 0) {
          const mbCur = (current / (1024 * 1024)).toFixed(1);
          const mbTot = (total / (1024 * 1024)).toFixed(1);
          detail = `${mbCur} MB / ${mbTot} MB`;
        }
      } else if (isCompute) {
        stage = 'Removing background cleanly...';
        percent = 75 + Math.round(ratio * 24);
        detail = 'Keeping customer face 100% intact';
      }

      if (percent > highestPercent) {
        highestPercent = percent;
      }

      onProgress?.({
        stage,
        percent: Math.min(99, highestPercent),
        detail,
      });
    },
  };

  onProgress?.({
    stage: 'Initializing local AI engine...',
    percent: 4,
    detail: '100% private — runs inside your browser',
  });

  const resultBlob = await removeBackground(imageSource, config);

  onProgress?.({
    stage: 'Background removed!',
    percent: 100,
    detail: 'Ready for color & formal attire',
  });

  return resultBlob;
}
