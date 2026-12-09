import React, { memo, useRef, useState } from 'react';
import {
  UploadCloud,
  Image as ImageIcon,
  CheckCircle2,
  ZoomIn,
  Move,
  Wand2,
  Loader2,
} from 'lucide-react';
import { DEFAULT_PHOTO_TRANSFORM } from '../../constants/presets';

function Step1Upload({
  hasPhoto,
  photoFileName,
  photoTransform,
  onPhotoTransformChange,
  onResetPhotoTransform,
  onUploadFile,
  onAutoCenterFace,
  aiStatus,
}) {
  const fileInputRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFiles = (files) => {
    const file = files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    onUploadFile(file);
  };

  return (
    <div className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {!hasPhoto ? (
        <>
          <div
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              handleFiles(e.dataTransfer.files);
            }}
            className={`cursor-pointer rounded-lg border border-dashed p-6 text-center transition-colors ${
              isDragging
                ? 'border-blue-500 bg-blue-500/10'
                : 'border-zinc-700 bg-[#16161b] hover:border-blue-500/70 hover:bg-[#1a1a22]'
            }`}
          >
            <div className="flex flex-col items-center gap-2.5">
              <div className="w-11 h-11 rounded-lg bg-zinc-800/90 border border-zinc-700/80 text-blue-400 flex items-center justify-center">
                <UploadCloud className="w-5 h-5" />
              </div>
              <div className="text-sm font-semibold text-zinc-100">
                Upload Customer Photo
              </div>
              <p className="text-xs text-zinc-400">
                Drop JPG, PNG, or WebP — stays 100% local
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-zinc-800 bg-[#16161b] p-3.5 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
              <ImageIcon className="w-3.5 h-3.5 text-blue-400" />
              Studio Capture Tips
            </div>
            <ul className="text-xs text-zinc-400 space-y-1.5 list-disc list-inside">
              <li>Customer facing straight ahead, neutral or slight smile</li>
              <li>Dim or slightly tilted selfies are corrected locally</li>
              <li>Original face pixels remain untouched and un-distorted</li>
            </ul>
          </div>
        </>
      ) : (
        <>
          {/* Compact Loaded Photo Bar (click or drop to replace) */}
          <div
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              handleFiles(e.dataTransfer.files);
            }}
            className={`cursor-pointer rounded-lg border px-3 py-2.5 flex items-center justify-between gap-2.5 transition-colors ${
              isDragging
                ? 'border-blue-500 bg-blue-500/10'
                : 'border-zinc-800 bg-[#18181c] hover:border-zinc-700'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="text-xs font-medium text-zinc-200 truncate">
                {photoFileName || 'Customer photo loaded'}
              </span>
            </div>
            <span className="text-[11px] font-medium text-blue-400 shrink-0">
              Replace
            </span>
          </div>

          {/* Framing & Straighten Controls */}
          <div className="rounded-lg border border-zinc-800 bg-[#18181c] p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                <ZoomIn className="w-3.5 h-3.5 text-blue-400" />
                Framing &amp; Straighten
              </span>
              <button
                type="button"
                onClick={() =>
                  onResetPhotoTransform
                    ? onResetPhotoTransform()
                    : onPhotoTransformChange(DEFAULT_PHOTO_TRANSFORM)
                }
                className="text-xs font-medium text-zinc-400 hover:text-zinc-100 transition-colors"
              >
                Reset
              </button>
            </div>

            <button
              type="button"
              disabled={aiStatus.busy}
              onClick={onAutoCenterFace}
              className="w-full py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:bg-blue-600/40 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
            >
              {aiStatus.busy ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{aiStatus.message || 'Detecting face...'}</span>
                </>
              ) : (
                <>
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>AI Auto-Center &amp; Straighten</span>
                </>
              )}
            </button>

            {aiStatus.error && (
              <p className="text-[11px] text-rose-400 font-medium">{aiStatus.error}</p>
            )}

            <div>
              <div className="flex justify-between text-xs text-zinc-300 mb-1.5">
                <span>Zoom</span>
                <span className="font-mono tabular-nums text-zinc-300">
                  {Math.round(photoTransform.scale * 100)}%
                </span>
              </div>
              <input
                type="range"
                min="0.5"
                max="3.5"
                step="0.02"
                value={photoTransform.scale}
                onChange={(e) =>
                  onPhotoTransformChange({ ...photoTransform, scale: parseFloat(e.target.value) })
                }
                className="w-full"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs text-zinc-300 mb-1.5">
                <span>Straighten</span>
                <span className="font-mono tabular-nums text-zinc-300">
                  {(photoTransform.rotation || 0).toFixed(1)}°
                </span>
              </div>
              <input
                type="range"
                min="-10"
                max="10"
                step="0.5"
                value={photoTransform.rotation || 0}
                onChange={(e) =>
                  onPhotoTransformChange({
                    ...photoTransform,
                    rotation: parseFloat(e.target.value),
                  })
                }
                className="w-full"
              />
            </div>

            <p className="text-[11px] text-zinc-500 flex items-center gap-1.5">
              <Move className="w-3.5 h-3.5 shrink-0 text-zinc-500" />
              Drag photo directly on canvas to fine-tune eye level.
            </p>
          </div>
        </>
      )}
    </div>
  );
}

export default memo(Step1Upload);
