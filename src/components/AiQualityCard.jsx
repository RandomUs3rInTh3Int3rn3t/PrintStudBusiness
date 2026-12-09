import React, { memo } from 'react';
import {
  Wand2,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  ScanSearch,
  Eye,
  Cpu,
  Highlighter,
  X,
} from 'lucide-react';

function AiQualityCard({
  aiStatus,
  deepVisionStatus,
  smolVlmReport,
  florenceBoxes,
  florenceNotes,
  lastFixNotes,
  manualEditSummary = [],
  isHighlightBrushActive,
  hasHighlight,
  brushSize,
  onBrushSizeChange,
  onToggleHighlightBrush,
  onVisionGuidedFix,
  onFlorencePinpoint,
  onSmolVlmVisualCheck,
  onGeminiVisualCheck,
  onSmolVlmApplyFixAndRecheck,
  onClearSmolVlmReport,
  onClearFlorenceBoxes,
  onUnloadDeepVision,
  onDismissDeepVisionNotice,
  hasGeminiKey,
  hasGenerativePatch,
  onClearGenerativePatch,
}) {
  const isBusy = aiStatus.busy || deepVisionStatus.busy;
  const runtimeBadge =
    deepVisionStatus.runtimeBadge ||
    (deepVisionStatus.device ? deepVisionStatus.device.toUpperCase() : null);

  const badgeToneClass =
    runtimeBadge === 'WEBGPU • FP16'
      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
      : runtimeBadge === 'WEBGPU • FP32'
      ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
      : runtimeBadge
      ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
      : 'bg-zinc-800 text-zinc-400 border-zinc-700';

  const hasHighlightedIssues =
    (florenceBoxes && florenceBoxes.length > 0) || smolVlmReport?.verdict === 'NEEDS_FIX';

  return (
    <div className="rounded-lg border border-zinc-800 bg-[#18181c] p-3.5 space-y-3">
      {/* Header + Hardware Runtime Badge */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
          <Cpu className="w-3.5 h-3.5 text-blue-400" />
          Vision AI
        </span>
        <span
          className={`text-[10px] font-mono font-semibold uppercase px-1.5 py-0.5 rounded border shrink-0 ${badgeToneClass}`}
        >
          {runtimeBadge || '100% LOCAL'}
        </span>
      </div>

      {/* Primary Auto-Fix CTA */}
      <button
        type="button"
        disabled={isBusy}
        onClick={onVisionGuidedFix}
        className="w-full py-2.5 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:bg-blue-600/40 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
      >
        {aiStatus.busy ? (
          <>
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span className="truncate">{aiStatus.message || 'Applying AI fixes...'}</span>
          </>
        ) : (
          <>
            <Wand2 className="w-3.5 h-3.5 shrink-0" />
            <span>
              {hasHighlightedIssues ? 'Fix Highlighted Issues' : 'AI Auto-Fix Photo & Suit'}
            </span>
          </>
        )}
      </button>

      {manualEditSummary.length > 0 && (
        <p className="text-[11px] text-blue-300/90 bg-blue-500/10 border border-blue-500/20 rounded-md px-2.5 py-1.5 leading-snug">
          Manual edits saved: {manualEditSummary.join(', ')} — AI reviews &amp; improves without resetting them.
        </p>
      )}

      {/* Secondary Inspection Row */}
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          disabled={isBusy}
          onClick={onFlorencePinpoint}
          className="py-2 px-2 rounded-lg bg-zinc-800/90 hover:bg-zinc-700/90 disabled:opacity-40 border border-zinc-700/80 text-zinc-200 text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors"
          title="Pinpoint & highlight face, suit, collar & tie on canvas (100% local bundled model)"
        >
          <ScanSearch className="w-3.5 h-3.5 shrink-0 text-blue-400" />
          <span>Florence-2 Pinpoint</span>
        </button>

        <button
          type="button"
          disabled={isBusy}
          onClick={onSmolVlmVisualCheck}
          className="py-2 px-2 rounded-lg bg-zinc-800/90 hover:bg-zinc-700/90 disabled:opacity-40 border border-zinc-700/80 text-zinc-200 text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors"
          title="SmolVLM-256M locally inspects the rendered ID photo (100% local bundled model)"
        >
          <Eye className="w-3.5 h-3.5 shrink-0 text-zinc-300" />
          <span>SmolVLM Check</span>
        </button>
      </div>

      {hasGeminiKey && onGeminiVisualCheck && (
        <button
          type="button"
          disabled={isBusy}
          onClick={onGeminiVisualCheck}
          className="w-full py-1.5 px-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 border border-emerald-500/30 text-zinc-200 text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors"
          title="On-demand Gemini 4 Hydrogen visual check for print readiness"
        >
          <Cpu className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
          <span>Gemini QA Check (Optional)</span>
        </button>
      )}

      {/* Free-Form Spot Highlighter */}
      <div className="pt-2.5 border-t border-zinc-800/90 space-y-2">
        <button
          type="button"
          disabled={isBusy}
          onClick={onToggleHighlightBrush}
          className={`w-full py-2 px-3 rounded-lg text-xs font-medium border flex items-center justify-center gap-1.5 transition-colors ${
            isHighlightBrushActive
              ? 'bg-fuchsia-600/20 hover:bg-fuchsia-600/25 text-fuchsia-200 border-fuchsia-500/60'
              : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border-zinc-700/80'
          }`}
          title="Draw a free-form Pencil Lasso outline or brush highlight over any problem area, then tell AI what to fix"
        >
          <Highlighter className="w-3.5 h-3.5 shrink-0 text-fuchsia-400" />
          <span>
            {isHighlightBrushActive
              ? 'Spot Highlight Active — Outline on Photo'
              : 'Pencil / Spot Fix Highlight'}
          </span>
        </button>

        {isHighlightBrushActive && (
          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-zinc-400">
              <span>Highlighter Size</span>
              <span className="font-mono tabular-nums text-zinc-300">{brushSize} px</span>
            </div>
            <input
              type="range"
              min="12"
              max="120"
              step="2"
              value={brushSize}
              onChange={(e) => onBrushSizeChange(Number(e.target.value))}
              className="w-full"
            />
          </div>
        )}

        {hasHighlight && (
          <p className="text-[11px] text-fuchsia-300/90 leading-snug">
            Spot marked — enter a prompt or click Fix Spot below the photo.
          </p>
        )}
      </div>

      {/* Live Worker Download / Inference Progress */}
      {deepVisionStatus.busy && (
        <div className="space-y-1 pt-0.5">
          <div className="flex items-center justify-between text-[11px] text-zinc-300">
            <span className="truncate pr-2 flex items-center gap-1.5">
              <Loader2 className="w-3 h-3 animate-spin shrink-0 text-blue-400" />
              <span className="truncate">{deepVisionStatus.message || 'Loading Vision AI...'}</span>
            </span>
            {deepVisionStatus.percent > 0 && (
              <span className="shrink-0 font-mono tabular-nums text-blue-400">
                {deepVisionStatus.percent}%
              </span>
            )}
          </div>
          <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-blue-500 transition-all duration-300 rounded-full"
              style={{ width: `${Math.max(8, deepVisionStatus.percent || 15)}%` }}
            />
          </div>
        </div>
      )}

      {/* Non-blocking WebGPU -> WASM fallback notice */}
      {deepVisionStatus.notice && (
        <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-2.5 py-2 text-[11px] text-amber-200 flex items-start justify-between gap-2">
          <span className="leading-snug">{deepVisionStatus.notice}</span>
          {onDismissDeepVisionNotice && (
            <button
              type="button"
              onClick={onDismissDeepVisionNotice}
              className="text-amber-300 hover:text-amber-100 shrink-0 mt-0.5"
              title="Dismiss notice"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Florence-2 Box Findings */}
      {florenceBoxes && florenceBoxes.length > 0 && (
        <div className="text-[11px] bg-zinc-900/80 border border-zinc-700/80 rounded-lg px-2.5 py-2 text-zinc-300 space-y-1">
          <div className="flex items-center justify-between">
            <span className="font-medium text-zinc-200">
              Florence-2 pinpointed {florenceBoxes.length} regions
            </span>
            <button
              type="button"
              onClick={onClearFlorenceBoxes}
              className="text-zinc-400 hover:text-rose-300 font-medium inline-flex items-center gap-0.5"
            >
              <X className="w-3 h-3" /> Hide
            </button>
          </div>
          {florenceNotes && florenceNotes.length > 0 && (
            <div className="text-[10px] text-zinc-400 leading-snug">
              {florenceNotes.join(' • ')}
            </div>
          )}
        </div>
      )}

      {/* SmolVLM Visual Verdict Box */}
      {smolVlmReport && (
        <div
          className={`rounded-lg p-2.5 text-[11px] border space-y-2 ${
            smolVlmReport.verdict === 'PASS'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
          }`}
        >
          <div className="flex items-center justify-between font-semibold">
            <span className="flex items-center gap-1.5">
              {smolVlmReport.verdict === 'PASS' ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
              )}
              {smolVlmReport.source === 'gemini' ? 'Gemini 4 QA' : 'SmolVLM'} Verdict:{' '}
              {smolVlmReport.verdict === 'PASS' ? 'PASS' : 'NEEDS FIX'}
            </span>
            {onClearSmolVlmReport && (
              <button
                type="button"
                onClick={onClearSmolVlmReport}
                className="text-zinc-400 hover:text-zinc-100 shrink-0"
                title="Dismiss verdict"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <p className="leading-snug text-zinc-300">{smolVlmReport.critique}</p>
          {smolVlmReport.verdict !== 'PASS' && onSmolVlmApplyFixAndRecheck && (
            <button
              type="button"
              disabled={isBusy}
              onClick={onSmolVlmApplyFixAndRecheck}
              className="w-full py-1.5 px-2.5 rounded-md bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors"
            >
              <Wand2 className="w-3.5 h-3.5 shrink-0" />
              <span>Apply Suggested Fix &amp; Re-Check</span>
            </button>
          )}
        </div>
      )}

      {/* Applied Fixes Summary (hidden when current action errored to avoid misleading status) */}
      {lastFixNotes && lastFixNotes.length > 0 && !aiStatus.error && !deepVisionStatus.error && (
        <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-2 text-[11px] text-emerald-300 flex items-start gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
          <div className="leading-snug">
            <span className="font-semibold">Applied:</span> {lastFixNotes.join(' • ')}
          </div>
        </div>
      )}

      {/* Honest No-Op / Advisory Note when spot check left image unchanged */}
      {aiStatus.info && !aiStatus.error && !deepVisionStatus.error && (
        <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-2.5 text-[11px] text-amber-200 flex items-start gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
          <span className="leading-snug">{aiStatus.info}</span>
        </div>
      )}

      {/* Error Message */}
      {(aiStatus.error || deepVisionStatus.error) && (
        <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 p-2.5 text-[11px] text-rose-300 flex items-start gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{deepVisionStatus.error || aiStatus.error}</span>
        </div>
      )}

      {(hasGenerativePatch || (deepVisionStatus.modelLoaded && !deepVisionStatus.busy)) && (
        <div className="flex items-center justify-end gap-3">
          {hasGenerativePatch && onClearGenerativePatch && (
            <button
              type="button"
              disabled={isBusy}
              onClick={onClearGenerativePatch}
              className="text-[11px] font-medium text-zinc-500 hover:text-rose-400 disabled:opacity-40 transition-colors"
            >
              Clear Gemini Patches
            </button>
          )}
          {deepVisionStatus.modelLoaded && !deepVisionStatus.busy && (
            <button
              type="button"
              onClick={onUnloadDeepVision}
              className="text-[11px] font-medium text-zinc-500 hover:text-rose-400 transition-colors"
            >
              Free Vision AI RAM
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default memo(AiQualityCard);
