import React, { memo } from 'react';
import { Sparkles, Sun, Contrast, Loader2, CheckCircle2, AlertCircle, RefreshCw } from 'lucide-react';
import { PH_BG_SWATCHES, DEFAULT_PHOTO_ADJUSTMENTS } from '../../constants/presets';

function Step2Background({
  bgRemovalStatus,
  hasCutout,
  useCutout,
  onToggleUseCutout,
  onRunBgRemoval,
  bgColor,
  isBgTransparent,
  onSelectBg,
  photoAdjustments,
  onPhotoAdjustmentsChange,
  onResetPhotoAdjustments,
}) {
  const isBusy = bgRemovalStatus.state === 'loading';

  return (
    <div className="space-y-4">
      {/* Automatic Background Removal Card */}
      <div className="rounded-lg border border-zinc-800 bg-[#18181c] p-3.5 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
            Background Removal
          </span>
          {hasCutout && (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-full">
              <CheckCircle2 className="w-3 h-3" /> Ready
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={isBusy}
          onClick={onRunBgRemoval}
          className={`w-full py-2.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            hasCutout
              ? 'bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 disabled:opacity-40'
              : 'bg-blue-600 hover:bg-blue-500 text-white disabled:bg-blue-600/40'
          }`}
        >
          {isBusy ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Processing in Browser...</span>
            </>
          ) : hasCutout ? (
            <>
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Re-run Cutout</span>
            </>
          ) : (
            <>
              <Sparkles className="w-3.5 h-3.5" />
              <span>Remove Background</span>
            </>
          )}
        </button>

        {/* Live Download / Processing Progress Bar */}
        {isBusy && (
          <div className="space-y-1.5 pt-0.5">
            <div className="flex justify-between text-[11px] text-zinc-300">
              <span className="truncate pr-2">{bgRemovalStatus.stage}</span>
              <span className="shrink-0 font-mono tabular-nums font-semibold text-blue-400">
                {bgRemovalStatus.percent}%
              </span>
            </div>
            <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-500 transition-all duration-300 rounded-full"
                style={{ width: `${Math.max(5, bgRemovalStatus.percent)}%` }}
              />
            </div>
            {bgRemovalStatus.detail && (
              <p className="text-[11px] text-zinc-500">{bgRemovalStatus.detail}</p>
            )}
          </div>
        )}

        {bgRemovalStatus.state === 'error' && (
          <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 p-2.5 text-xs text-rose-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <strong>Could not remove background:</strong> {bgRemovalStatus.error}
            </div>
          </div>
        )}

        {hasCutout && !isBusy && (
          <label className="flex items-center justify-between pt-0.5 text-xs text-zinc-300 cursor-pointer">
            <span>Use background cutout</span>
            <input
              type="checkbox"
              checked={useCutout}
              onChange={(e) => onToggleUseCutout(e.target.checked)}
              className="w-4 h-4 rounded accent-blue-500 bg-zinc-800 border-zinc-700"
            />
          </label>
        )}
      </div>

      {/* Background Color Swatches */}
      <div className="space-y-2.5">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
          Background Color
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {PH_BG_SWATCHES.map((swatch) => {
            const selected = swatch.isTransparent
              ? isBgTransparent
              : !isBgTransparent && bgColor.toUpperCase() === swatch.hex.toUpperCase();

            return (
              <button
                key={swatch.id}
                type="button"
                onClick={() => onSelectBg(swatch.hex, swatch.isTransparent)}
                className={`flex items-center gap-2.5 p-2 rounded-lg border text-left transition-colors ${
                  selected
                    ? 'border-blue-500 bg-blue-500/10'
                    : 'border-zinc-800 bg-[#18181c] hover:border-zinc-700'
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-md shrink-0 ring-1 ring-white/15 ${
                    swatch.isTransparent ? 'bg-checkerboard' : ''
                  }`}
                  style={swatch.isTransparent ? undefined : { backgroundColor: swatch.hex }}
                />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-zinc-200 truncate">{swatch.label}</div>
                  <div className="text-[10px] font-mono text-zinc-500 uppercase">
                    {swatch.isTransparent ? 'No BG' : swatch.hex}
                  </div>
                </div>
              </button>
            );
          })}

          {/* Custom Color Picker Swatch */}
          <label
            className={`flex items-center gap-2.5 p-2 rounded-lg border cursor-pointer transition-colors ${
              !isBgTransparent &&
              !PH_BG_SWATCHES.some((s) => !s.isTransparent && s.hex.toUpperCase() === bgColor.toUpperCase())
                ? 'border-blue-500 bg-blue-500/10'
                : 'border-zinc-800 bg-[#18181c] hover:border-zinc-700'
            }`}
          >
            <input
              type="color"
              value={isBgTransparent ? '#ffffff' : bgColor}
              onChange={(e) => onSelectBg(e.target.value, false)}
              className="w-6 h-6 rounded-md border border-zinc-700 cursor-pointer p-0 bg-transparent shrink-0"
            />
            <div className="min-w-0">
              <div className="text-xs font-medium text-zinc-200">Custom</div>
              <div className="text-[10px] font-mono text-zinc-500 uppercase">
                {isBgTransparent ? 'Pick hex' : bgColor}
              </div>
            </div>
          </label>
        </div>
      </div>

      {/* Selfie Exposure Sliders */}
      <div className="rounded-lg border border-zinc-800 bg-[#18181c] p-3.5 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
            Selfie Exposure
          </span>
          <button
            type="button"
            onClick={() =>
              onResetPhotoAdjustments
                ? onResetPhotoAdjustments()
                : onPhotoAdjustmentsChange(DEFAULT_PHOTO_ADJUSTMENTS)
            }
            className="text-xs font-medium text-zinc-400 hover:text-zinc-100 transition-colors"
          >
            Reset
          </button>
        </div>

        <div>
          <div className="flex justify-between text-xs text-zinc-300 mb-1.5">
            <span className="flex items-center gap-1.5">
              <Sun className="w-3.5 h-3.5 text-amber-400" /> Brightness
            </span>
            <span className="font-mono tabular-nums text-zinc-300">
              {photoAdjustments.brightness}%
            </span>
          </div>
          <input
            type="range"
            min="60"
            max="150"
            step="1"
            value={photoAdjustments.brightness}
            onChange={(e) =>
              onPhotoAdjustmentsChange({
                ...photoAdjustments,
                brightness: Number(e.target.value),
              })
            }
            className="w-full"
          />
        </div>

        <div>
          <div className="flex justify-between text-xs text-zinc-300 mb-1.5">
            <span className="flex items-center gap-1.5">
              <Contrast className="w-3.5 h-3.5 text-zinc-400" /> Contrast
            </span>
            <span className="font-mono tabular-nums text-zinc-300">
              {photoAdjustments.contrast}%
            </span>
          </div>
          <input
            type="range"
            min="60"
            max="150"
            step="1"
            value={photoAdjustments.contrast}
            onChange={(e) =>
              onPhotoAdjustmentsChange({
                ...photoAdjustments,
                contrast: Number(e.target.value),
              })
            }
            className="w-full"
          />
        </div>
      </div>
    </div>
  );
}

export default memo(Step2Background);
