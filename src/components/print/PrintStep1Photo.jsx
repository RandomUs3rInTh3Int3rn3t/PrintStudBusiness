import React, { memo, useEffect, useRef, useState } from 'react';
import {
  UploadCloud,
  Sparkles,
  RotateCcw,
  RotateCw,
  FlipHorizontal2,
  Sun,
  Contrast,
  ZoomIn,
  Tag,
  RefreshCw,
  Trash2,
  Wand2,
  Move,
  UserPlus,
  ImagePlus,
  ArrowLeft,
} from 'lucide-react';
import { renderCropPreview } from '../../utils/printSheetEngine';

function PrintStep1Photo({
  activeItem,
  uploadTarget,
  nextCustomerNum = 1,
  sheetItemsCount = 0,
  currentImage,
  currentSource,
  crop,
  nameTagEnabled,
  nameTagText,
  onUploadFile,
  onLoadSample,
  onResetCrop,
  onRemoveImage,
  onCancelAddPhoto,
  onAddSameCustomerPhoto,
  onAddNextCustomer,
  onCropChange,
  onNameTagEnabledChange,
  onNameTagTextChange,
  onGoToPrep,
  hasPrepPhoto,
}) {
  const fileInputRef = useRef(null);
  const cropCanvasRef = useRef(null);
  const dragRef = useRef(null);
  const replaceModeRef = useRef(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  const isAddingSameCustomer = uploadTarget?.mode === 'same_customer';
  const targetTitle = isAddingSameCustomer
    ? `Add Photo ${uploadTarget.nextPhotoIndex || 2} for Customer ${uploadTarget.customerNum}`
    : sheetItemsCount > 0
    ? `Add Customer ${nextCustomerNum}`
    : 'Drop Ready ID Photo Here';

  useEffect(() => {
    if (!currentImage || !cropCanvasRef.current) return undefined;
    const rafId = requestAnimationFrame(() => {
      if (!cropCanvasRef.current) return;
      renderCropPreview(cropCanvasRef.current, currentImage, crop, nameTagEnabled, nameTagText);
    });
    return () => cancelAnimationFrame(rafId);
  }, [currentImage, crop, nameTagEnabled, nameTagText]);

  const handleFiles = (files, replaceActive = false) => {
    const file = files?.[0];
    if (file) onUploadFile(file, { replaceActive });
  };

  const openFilePicker = (replaceActive = false) => {
    replaceModeRef.current = replaceActive;
    fileInputRef.current?.click();
  };

  const handlePointerDown = (e) => {
    if (!currentImage) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startPanX: crop.panX,
      startPanY: crop.panY,
    };
  };

  const handlePointerMove = (e) => {
    const active = dragRef.current;
    if (!active) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = (e.clientX - active.startX) / (rect.width * 0.5);
    const dy = (e.clientY - active.startY) / (rect.height * 0.5);
    const nextPanX = Math.max(-1, Math.min(1, active.startPanX + dx));
    const nextPanY = Math.max(-1, Math.min(1, active.startPanY + dy));
    onCropChange({ ...crop, panX: nextPanX, panY: nextPanY });
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  return (
    <div className="space-y-4">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          handleFiles(e.target.files, replaceModeRef.current);
          replaceModeRef.current = false;
          e.target.value = '';
        }}
      />

      {/* Quick Action Bar */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
          {activeItem
            ? `Customer ${activeItem.customerNum}${
                activeItem.photoIndex > 1 ? ` • Photo ${activeItem.photoIndex}` : ''
              }`
            : isAddingSameCustomer
            ? `Customer ${uploadTarget.customerNum} • New Pose`
            : sheetItemsCount > 0
            ? `Customer ${nextCustomerNum}`
            : 'Customer Photo'}
        </span>
        <div className="flex items-center gap-1.5">
          {onGoToPrep && (
            <button
              type="button"
              onClick={onGoToPrep}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-blue-500/10 border border-blue-500/30 text-blue-300 hover:bg-blue-500/20 transition-colors"
              title="Open Photo Prep Studio to remove background or change attire"
            >
              <Wand2 className="w-3 h-3" />
              <span>{hasPrepPhoto ? 'Back to Prep' : 'Prep Selfie'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onLoadSample({ replaceActive: Boolean(activeItem) })}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-[#18181c] border border-zinc-800 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100 transition-colors"
          >
            <Sparkles className="w-3 h-3 text-blue-400" />
            <span>Sample</span>
          </button>
        </div>
      </div>

      {!currentImage ? (
        <div className="space-y-2.5">
          {sheetItemsCount > 0 && (
            <div className="rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-2 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-blue-200 truncate">
                {isAddingSameCustomer
                  ? `Adding another ID photo under Customer ${uploadTarget.customerNum}`
                  : `Adding Customer ${nextCustomerNum} to current sheet`}
              </span>
              {onCancelAddPhoto && (
                <button
                  type="button"
                  onClick={onCancelAddPhoto}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold text-zinc-200 hover:bg-zinc-800/80 transition-colors shrink-0"
                >
                  <ArrowLeft className="w-3 h-3" />
                  <span>Back</span>
                </button>
              )}
            </div>
          )}

          <div
            role="button"
            tabIndex={0}
            onClick={() => openFilePicker(false)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openFilePicker(false);
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingOver(true);
            }}
            onDragLeave={() => setIsDraggingOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingOver(false);
              handleFiles(e.dataTransfer?.files, false);
            }}
            className={`cursor-pointer rounded-xl border border-dashed p-6 text-center transition-colors ${
              isDraggingOver
                ? 'border-blue-500 bg-blue-500/10'
                : 'border-zinc-700 bg-[#16161b] hover:border-blue-500/70 hover:bg-[#1a1a22]'
            }`}
          >
            <div className="flex flex-col items-center gap-2.5">
              <div className="w-11 h-11 rounded-lg bg-zinc-800/90 border border-zinc-700/80 text-blue-400 flex items-center justify-center">
                <UploadCloud className="w-5 h-5" />
              </div>
              <div className="text-sm font-semibold text-zinc-100">{targetTitle}</div>
              <p className="text-xs text-zinc-400 leading-relaxed">
                JPG, PNG, or WebP • Auto-packed onto the sheet with zero distortion
              </p>
              <span className="mt-1 inline-flex items-center px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors">
                Choose Photo
              </span>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Source Indicator & Quick Replace */}
          <div className="rounded-lg border border-zinc-800 bg-[#18181c] px-3 py-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  currentSource === 'prep'
                    ? 'bg-emerald-400'
                    : currentSource === 'sample'
                    ? 'bg-blue-400'
                    : 'bg-zinc-400'
                }`}
              />
              <span className="text-xs font-medium text-zinc-200 truncate">
                {currentSource === 'prep'
                  ? 'Prepared in Photo Studio'
                  : currentSource === 'sample'
                  ? 'Sample Studio Portrait'
                  : 'Uploaded ID Photo'}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => openFilePicker(true)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-blue-400 hover:bg-blue-500/10 transition-colors"
                title="Replace this photo (keeps customer & package)"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Replace</span>
              </button>
              <button
                type="button"
                onClick={onRemoveImage}
                className="p-1 rounded text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                title="Remove this photo from sheet"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Quick Add Another Photo / Next Customer strip */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={onAddSameCustomerPhoto}
              className="py-1.5 px-2.5 rounded-lg border border-zinc-800 bg-[#18181c] hover:bg-zinc-800/90 hover:border-zinc-700 text-zinc-200 text-[11px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors"
              title="Add another pose/outfit/ID photo grouped under this same customer"
            >
              <ImagePlus className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="truncate">+ Same Customer</span>
            </button>
            <button
              type="button"
              onClick={onAddNextCustomer}
              className="py-1.5 px-2.5 rounded-lg border border-zinc-800 bg-[#18181c] hover:bg-zinc-800/90 hover:border-zinc-700 text-zinc-200 text-[11px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors"
              title="Add a new customer's photo onto the same sheet"
            >
              <UserPlus className="w-3.5 h-3.5 text-blue-400 shrink-0" />
              <span className="truncate">+ Next Customer</span>
            </button>
          </div>

          {/* Interactive Crop Preview + Framing Sliders */}
          <div className="rounded-lg border border-zinc-800 bg-[#18181c] p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                <ZoomIn className="w-3.5 h-3.5 text-blue-400" />
                Framing &amp; Crop
              </span>
              <button
                type="button"
                onClick={onResetCrop}
                className="text-xs font-medium text-zinc-400 hover:text-zinc-100 transition-colors"
              >
                Reset
              </button>
            </div>

            {/* Smart Fit vs Fill Frame Mode Toggle */}
            <div className="grid grid-cols-2 bg-[#0e0e11] border border-zinc-800 p-0.5 rounded-lg gap-0.5">
              <button
                type="button"
                onClick={() =>
                  onCropChange(
                    { ...crop, fitMode: 'fit', zoom: 1.0, panX: 0, panY: 0 },
                    { discrete: true }
                  )
                }
                title="Keep full hair spacing and extend suit shoulders cleanly edge-to-edge on 2×2, 1×1, and Passport"
                className={`py-1.5 px-2 rounded-md text-[11px] font-semibold transition-colors ${
                  (crop.fitMode || 'fit') === 'fit'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Fit Full (No Cut)
              </button>
              <button
                type="button"
                onClick={() =>
                  onCropChange(
                    { ...crop, fitMode: 'fill', zoom: 1.0, panX: 0, panY: 0 },
                    { discrete: true }
                  )
                }
                title="Crop to fill frame tightly (headroom protected)"
                className={`py-1.5 px-2 rounded-md text-[11px] font-semibold transition-colors ${
                  crop.fitMode === 'fill'
                    ? 'bg-[#222229] text-zinc-100 shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Fill Frame
              </button>
            </div>

            <div className="grid grid-cols-[128px_1fr] gap-3.5 items-center">
              <div className="flex flex-col items-center gap-1.5">
                <div
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  title="Drag photo to center face"
                  className="w-32 h-32 rounded-lg border-2 border-blue-500/80 bg-zinc-900 relative overflow-hidden cursor-grab active:cursor-grabbing touch-none select-none shadow-md"
                >
                  <canvas
                    ref={cropCanvasRef}
                    width={296}
                    height={296}
                    className="w-full h-full block"
                  />
                  <svg
                    className="absolute inset-0 w-full h-full pointer-events-none"
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                  >
                    <rect
                      x="11.1"
                      y="0"
                      width="77.8"
                      height="100"
                      fill="none"
                      stroke="rgba(59,130,246,0.75)"
                      strokeWidth="1"
                      strokeDasharray="3,2"
                    />
                    <line
                      x1="50"
                      y1="38"
                      x2="50"
                      y2="62"
                      stroke="rgba(255,255,255,0.85)"
                      strokeWidth="0.9"
                    />
                    <line
                      x1="38"
                      y1="50"
                      x2="62"
                      y2="50"
                      stroke="rgba(255,255,255,0.85)"
                      strokeWidth="0.9"
                    />
                  </svg>
                </div>
                <span className="text-[10px] text-zinc-500 text-center leading-tight flex items-center gap-1">
                  <Move className="w-3 h-3 shrink-0" />
                  Dashed = Passport
                </span>
              </div>

              <div className="space-y-2.5">
                <div>
                  <div className="flex justify-between text-xs text-zinc-300 mb-1">
                    <span>Zoom</span>
                    <span className="font-mono tabular-nums text-zinc-300">
                      {Math.round(crop.zoom * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="50"
                    max="250"
                    step="1"
                    value={Math.round(crop.zoom * 100)}
                    onChange={(e) =>
                      onCropChange({ ...crop, zoom: Number(e.target.value) / 100 })
                    }
                    className="w-full"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs text-zinc-300 mb-1">
                    <span>Left / Right</span>
                    <span className="font-mono tabular-nums text-zinc-300">
                      {Math.round(crop.panX * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="-100"
                    max="100"
                    step="1"
                    value={Math.round(crop.panX * 100)}
                    onChange={(e) =>
                      onCropChange({ ...crop, panX: Number(e.target.value) / 100 })
                    }
                    className="w-full"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs text-zinc-300 mb-1">
                    <span>Up / Down</span>
                    <span className="font-mono tabular-nums text-zinc-300">
                      {Math.round(crop.panY * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="-100"
                    max="100"
                    step="1"
                    value={Math.round(crop.panY * 100)}
                    onChange={(e) =>
                      onCropChange({ ...crop, panY: Number(e.target.value) / 100 })
                    }
                    className="w-full"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Exposure & Orientation Card */}
          <div className="rounded-lg border border-zinc-800 bg-[#18181c] p-3.5 space-y-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Tone &amp; Orientation
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="flex justify-between text-xs text-zinc-300 mb-1">
                  <span className="flex items-center gap-1">
                    <Sun className="w-3 h-3 text-amber-400" /> Bright
                  </span>
                  <span className="font-mono tabular-nums text-zinc-300">
                    {Math.round(crop.brightness)}%
                  </span>
                </div>
                <input
                  type="range"
                  min="60"
                  max="150"
                  step="1"
                  value={crop.brightness}
                  onChange={(e) =>
                    onCropChange({ ...crop, brightness: Number(e.target.value) })
                  }
                  className="w-full"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs text-zinc-300 mb-1">
                  <span className="flex items-center gap-1">
                    <Contrast className="w-3 h-3 text-zinc-400" /> Contrast
                  </span>
                  <span className="font-mono tabular-nums text-zinc-300">
                    {Math.round(crop.contrast)}%
                  </span>
                </div>
                <input
                  type="range"
                  min="60"
                  max="150"
                  step="1"
                  value={crop.contrast}
                  onChange={(e) =>
                    onCropChange({ ...crop, contrast: Number(e.target.value) })
                  }
                  className="w-full"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() =>
                  onCropChange(
                    { ...crop, rotate: (crop.rotate - 90 + 360) % 360 },
                    { discrete: true }
                  )
                }
                title="Rotate 90° counter-clockwise"
                className="py-1.5 px-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-[11px] font-medium inline-flex items-center justify-center gap-1 transition-colors"
              >
                <RotateCcw className="w-3 h-3 text-blue-400" />
                <span>Rotate L</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onCropChange({ ...crop, rotate: (crop.rotate + 90) % 360 }, { discrete: true })
                }
                title="Rotate 90° clockwise"
                className="py-1.5 px-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-[11px] font-medium inline-flex items-center justify-center gap-1 transition-colors"
              >
                <RotateCw className="w-3 h-3 text-blue-400" />
                <span>Rotate R</span>
              </button>
              <button
                type="button"
                onClick={() => onCropChange({ ...crop, flipH: !crop.flipH }, { discrete: true })}
                title="Mirror horizontally"
                className={`py-1.5 px-2 rounded-lg border text-[11px] font-medium inline-flex items-center justify-center gap-1 transition-colors ${
                  crop.flipH
                    ? 'bg-blue-600/20 border-blue-500/60 text-blue-200'
                    : 'bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200'
                }`}
              >
                <FlipHorizontal2 className="w-3 h-3 text-blue-400" />
                <span>Flip</span>
              </button>
            </div>
          </div>

          {/* Name Tag Strip Card */}
          <div className="rounded-lg border border-zinc-800 bg-[#18181c] p-3.5 space-y-2.5">
            <label className="flex items-center justify-between gap-2 cursor-pointer select-none">
              <span className="text-xs font-medium text-zinc-200 flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                <span>Name Tag Strip (2×2 &amp; 1×1 only)</span>
              </span>
              <input
                type="checkbox"
                checked={nameTagEnabled}
                onChange={(e) => onNameTagEnabledChange(e.target.checked)}
                className="w-4 h-4 rounded accent-blue-500 bg-zinc-800 border-zinc-700"
              />
            </label>

            <input
              type="text"
              maxLength={36}
              disabled={!nameTagEnabled}
              value={nameTagText}
              onChange={(e) => onNameTagTextChange(e.target.value)}
              placeholder="e.g. DELA CRUZ, JUAN P. (blank = signature line)"
              className="w-full px-2.5 py-2 rounded-lg bg-[#111115] border border-zinc-700 text-zinc-100 placeholder:text-zinc-500 text-xs font-medium disabled:opacity-45 disabled:cursor-not-allowed focus:outline-none focus:border-blue-500"
            />
          </div>
        </>
      )}
    </div>
  );
}

export default memo(PrintStep1Photo);
