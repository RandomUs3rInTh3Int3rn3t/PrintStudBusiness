import React, { memo } from 'react';
import {
  Camera,
  Eye,
  EyeOff,
  KeyRound,
  Redo2,
  RotateCcw,
  Undo2,
  Printer,
  Wand2,
  BarChart3,
  SlidersHorizontal,
  Layers,
} from 'lucide-react';

function TopBar({
  appMode,
  onModeChange,
  showGuide,
  onToggleGuide,
  showLayersPanel = true,
  onToggleLayersPanel,
  hasPhoto,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  canPrintUndo = false,
  canPrintRedo = false,
  onPrintUndo,
  onPrintRedo,
  onReset,
  hasGeminiKey,
  onOpenGeminiSettings,
  printSheetTotal,
  printItemCount = 0,
  printCustomerCount = 0,
  printHasOverflow = false,
  todayRevenue,
  onOpenSalesLog,
  onOpenPriceSettings,
}) {
  return (
    <header className="h-12 shrink-0 bg-[#121215] border-b border-zinc-800/90 px-3 sm:px-4 flex items-center justify-between gap-2 z-20">
      {/* Left: Brand + Mode Switcher */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-7 h-7 rounded-md bg-zinc-800/90 border border-zinc-700/80 text-blue-400 flex items-center justify-center">
            <Camera className="w-4 h-4" />
          </div>
          <h1 className="text-sm font-semibold tracking-tight text-zinc-100 leading-none hidden sm:block">
            PH ID Studio
          </h1>
          <span className="text-[10px] font-medium text-emerald-400/90 border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 rounded hidden md:inline">
            100% Local
          </span>
        </div>

        {/* Segmented Workspace Switcher */}
        <div
          role="tablist"
          aria-label="Studio workspace"
          className="inline-flex items-center rounded-lg bg-[#0e0e11] border border-zinc-800 p-0.5 gap-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={appMode === 'prep'}
            onClick={() => onModeChange('prep')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
              appMode === 'prep'
                ? 'bg-[#222229] text-zinc-100 border border-zinc-700/80 shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
            }`}
          >
            <Wand2 className={`w-3.5 h-3.5 ${appMode === 'prep' ? 'text-blue-400' : ''}`} />
            <span>Photo Prep</span>
            {hasPhoto && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={appMode === 'print'}
            onClick={() => onModeChange('print')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
              appMode === 'print'
                ? 'bg-[#222229] text-zinc-100 border border-zinc-700/80 shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
            }`}
          >
            <Printer className={`w-3.5 h-3.5 ${appMode === 'print' ? 'text-blue-400' : ''}`} />
            <span>Print Sheet</span>
            {printItemCount > 0 && (
              <span
                className={`px-1.5 py-0.2 rounded border text-[10px] font-mono tabular-nums ${
                  printHasOverflow
                    ? 'bg-rose-500/20 border-rose-500/40 text-rose-300'
                    : 'bg-blue-500/20 border-blue-500/35 text-blue-300'
                }`}
                title={
                  printHasOverflow
                    ? 'Sheet has overflowing photos'
                    : `${printCustomerCount} customer(s), ${printItemCount} photo(s) on sheet`
                }
              >
                {printItemCount > 1 ? `${printItemCount} IDs` : `₱${printSheetTotal}`}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Right: Contextual Studio Controls */}
      {appMode === 'prep' ? (
        <div className="flex items-center gap-1.5 sm:gap-2">
          {(hasPhoto || canUndo || canRedo) && (
            <div className="inline-flex items-center rounded-md border border-zinc-800 bg-[#18181c] overflow-hidden">
              <button
                type="button"
                disabled={!canUndo}
                onClick={onUndo}
                title="Undo (Ctrl+Z)"
                className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30 disabled:pointer-events-none transition-colors"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Undo</span>
              </button>
              <div className="w-px h-4 bg-zinc-800" />
              <button
                type="button"
                disabled={!canRedo}
                onClick={onRedo}
                title="Redo (Ctrl+Y / Ctrl+Shift+Z)"
                className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30 disabled:pointer-events-none transition-colors"
              >
                <Redo2 className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Redo</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onOpenGeminiSettings}
            title={
              hasGeminiKey
                ? 'Gemini AI Studio API connected (click to configure)'
                : 'Add Gemini AI Studio API key for generative Lasso Fill & Visual QA'
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors ${
              hasGeminiKey
                ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/15'
                : 'bg-[#18181c] border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                hasGeminiKey ? 'bg-emerald-400' : 'bg-zinc-500'
              }`}
            />
            <KeyRound className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Gemini</span>
          </button>

          <button
            type="button"
            onClick={onToggleGuide}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors ${
              showGuide
                ? 'bg-blue-500/15 border-blue-500/40 text-blue-300'
                : 'bg-[#18181c] border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
            }`}
            title="Toggle dashed head/shoulder & eye-level framing guide (hidden on download)"
          >
            {showGuide ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">Guide</span>
          </button>

          {onToggleLayersPanel && (
            <button
              type="button"
              onClick={onToggleLayersPanel}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors ${
                showLayersPanel
                  ? 'bg-blue-500/15 border-blue-500/40 text-blue-300'
                  : 'bg-[#18181c] border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
              }`}
              title="Toggle Photoshop-style Layers panel"
            >
              <Layers className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Layers</span>
            </button>
          )}

          <div className="w-px h-4 bg-zinc-800 hidden sm:block" />

          <button
            type="button"
            onClick={onReset}
            disabled={!hasPhoto}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border border-zinc-800 bg-[#18181c] text-zinc-300 hover:bg-rose-500/10 hover:border-rose-500/40 hover:text-rose-300 disabled:opacity-35 disabled:pointer-events-none transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">New Customer</span>
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-1.5 sm:gap-2">
          {(printItemCount > 0 || canPrintUndo || canPrintRedo) && (
            <div className="inline-flex items-center rounded-md border border-zinc-800 bg-[#18181c] overflow-hidden">
              <button
                type="button"
                disabled={!canPrintUndo}
                onClick={onPrintUndo}
                title="Undo Print Sheet change (Ctrl+Z)"
                className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30 disabled:pointer-events-none transition-colors"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">Undo</span>
              </button>
              <div className="w-px h-4 bg-zinc-800" />
              <button
                type="button"
                disabled={!canPrintRedo}
                onClick={onPrintRedo}
                title="Redo Print Sheet change (Ctrl+Y / Ctrl+Shift+Z)"
                className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30 disabled:pointer-events-none transition-colors"
              >
                <Redo2 className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">Redo</span>
              </button>
            </div>
          )}

          <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono tabular-nums font-semibold bg-blue-500/10 border border-blue-500/30 text-blue-300">
            Sheet: ₱{printSheetTotal}
          </span>

          <button
            type="button"
            onClick={onOpenSalesLog}
            title="View today's printed sheets and sales total"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border border-zinc-800 bg-[#18181c] text-zinc-200 hover:bg-zinc-800 transition-colors"
          >
            <BarChart3 className="w-3.5 h-3.5 text-emerald-400" />
            <span className="font-mono tabular-nums">Sales: ₱{todayRevenue}</span>
          </button>

          <button
            type="button"
            onClick={onOpenPriceSettings}
            title="Edit preset package and custom per-piece prices"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border border-zinc-800 bg-[#18181c] text-zinc-300 hover:text-zinc-100 hover:bg-zinc-800 transition-colors"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-blue-400" />
            <span className="hidden sm:inline">Shop Prices</span>
          </button>
        </div>
      )}
    </header>
  );
}

export default memo(TopBar);
