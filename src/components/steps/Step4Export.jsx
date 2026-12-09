import React, { memo, useState } from 'react';
import { Download, CheckCircle2, Maximize2, Printer } from 'lucide-react';
import { CROP_RATIOS } from '../../constants/presets';

function Step4Export({
  cropRatioId,
  onCropRatioChange,
  bgColor,
  isBgTransparent,
  smolVlmReport,
  onDownload,
  onSendToPrintSheet,
  printQueueCount = 0,
  printPaperName = 'A4',
}) {
  const [downloading, setDownloading] = useState(false);
  const [downloadedOnce, setDownloadedOnce] = useState(false);

  const activeCrop = CROP_RATIOS[cropRatioId];

  const handleDownloadClick = async () => {
    setDownloading(true);
    try {
      await onDownload();
      setDownloadedOnce(true);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* ID Crop Ratio */}
      <div className="space-y-2">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
          <Maximize2 className="w-3.5 h-3.5 text-blue-400" />
          ID Crop Ratio
        </div>

        <div className="space-y-1.5">
          {Object.values(CROP_RATIOS).map((preset) => {
            const active = cropRatioId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onCropRatioChange(preset.id)}
                className={`w-full p-3 rounded-lg border text-left transition-colors flex items-center justify-between gap-2 ${
                  active
                    ? 'border-blue-500 bg-blue-500/10'
                    : 'border-zinc-800 bg-[#18181c] hover:border-zinc-700'
                }`}
              >
                <div>
                  <div className="text-xs font-semibold text-zinc-100">{preset.label}</div>
                  <div className="text-[11px] text-zinc-400 mt-0.5">{preset.description}</div>
                </div>
                <span
                  className={`text-[11px] font-mono tabular-nums font-semibold px-2 py-1 rounded shrink-0 ${
                    active ? 'bg-blue-600 text-white' : 'bg-zinc-800 text-zinc-300'
                  }`}
                >
                  {preset.width}×{preset.height}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Output Summary */}
      <div className="rounded-lg border border-zinc-800 bg-[#18181c] p-3.5 space-y-2 text-xs">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 pb-0.5">
          Output Summary
        </div>
        <div className="flex justify-between text-zinc-400">
          <span>Resolution</span>
          <span className="font-mono tabular-nums text-zinc-200">
            {activeCrop.width} × {activeCrop.height} px
          </span>
        </div>
        <div className="flex justify-between text-zinc-400">
          <span>Quality</span>
          <span className="text-zinc-200">300+ DPI PNG</span>
        </div>
        <div className="flex justify-between text-zinc-400">
          <span>Background</span>
          <span className="font-mono text-zinc-200">
            {isBgTransparent ? 'Transparent Alpha' : `Solid (${bgColor})`}
          </span>
        </div>
        <div className="flex justify-between text-zinc-400">
          <span>Face Guide</span>
          <span className="text-zinc-200">Hidden on export</span>
        </div>
        {smolVlmReport && (
          <div className="flex justify-between text-zinc-400 pt-1 border-t border-zinc-800">
            <span>Visual Check</span>
            <span
              className={`font-semibold ${
                smolVlmReport.verdict === 'PASS' ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {smolVlmReport.verdict === 'PASS' ? 'PASS' : 'NEEDS FIX'}
            </span>
          </div>
        )}
      </div>

      {/* Print Layout + Download CTAs */}
      <div className="space-y-2 pt-1">
        {onSendToPrintSheet && (
          <button
            type="button"
            onClick={onSendToPrintSheet}
            className="w-full py-3.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            <Printer className="w-4 h-4" />
            <span>Send to Print Layout ({printPaperName} / 5R / 4R)</span>
          </button>
        )}

        {printQueueCount > 0 && (
          <div className="text-[11px] text-center text-blue-300/90 font-medium">
            {printQueueCount} {printQueueCount === 1 ? 'ID photo' : 'ID photos'} already on {printPaperName} sheet
          </div>
        )}

        <button
          type="button"
          disabled={downloading}
          onClick={handleDownloadClick}
          className="w-full py-3 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-emerald-600/40 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
        >
          <Download className="w-4 h-4" />
          <span>{downloading ? 'Exporting High-Res PNG...' : 'Download Ready ID Photo (PNG)'}</span>
        </button>

        {downloadedOnce && (
          <div className="flex items-center justify-center gap-1.5 text-xs font-medium text-emerald-400">
            <CheckCircle2 className="w-4 h-4" />
            <span>Saved! Single ID PNG downloaded.</span>
          </div>
        )}
      </div>
    </div>
  );
}

export default memo(Step4Export);
