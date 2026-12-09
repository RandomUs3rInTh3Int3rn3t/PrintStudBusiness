import React, { memo, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Loader2, Printer, Tag, ZoomIn, ZoomOut } from 'lucide-react';
import { PAPER_SIZES } from '../../constants/printPresets';
import { renderSheetToCanvas } from '../../utils/printSheetEngine';

const MIN_PREVIEW_ZOOM = 0.5;
const MAX_PREVIEW_ZOOM = 3.5;

function PrintLiveStage({
  paperSize,
  onPaperSizeChange,
  showPreviewLabels,
  onTogglePreviewLabels,
  sheetData,
  directPrinterName = '',
  directPrintBusy = false,
  onDirectPrintNow = null,
  onPrintNow,
  onUploadFile,
}) {
  const previewCanvasRef = useRef(null);
  const stageSlotRef = useRef(null);
  const panDragRef = useRef(null);
  const [fitDims, setFitDims] = useState({ width: 420, height: 594 });
  const [previewZoom, setPreviewZoom] = useState(1.0); // 1.0 = Fit cleanly inside stage
  const [isDragOverStage, setIsDragOverStage] = useState(false);
  const [isPanning, setIsPanning] = useState(false);

  const pm = sheetData.pm;
  const hasPrintablePhotos = sheetData.totalPhotos > 0;
  const hasOverflow = Boolean(sheetData.hasOverflow);
  const canPrint = hasPrintablePhotos && !hasOverflow;
  const custCount = sheetData.uniqueCustomerCount || 0;
  const itemCount = sheetData.itemCount || 0;
  const isZoomedIn = previewZoom > 1.01;

  useEffect(() => {
    const rafId = requestAnimationFrame(() => {
      if (!previewCanvasRef.current) return;
      renderSheetToCanvas(previewCanvasRef.current, sheetData, {
        forPrint: false,
        showLabels: showPreviewLabels,
      });
    });
    return () => cancelAnimationFrame(rafId);
  }, [sheetData, showPreviewLabels]);

  useEffect(() => {
    const el = stageSlotRef.current;
    if (!el) return;

    const updateDims = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const aspect = pm.wMm / pm.hMm;
      const availW = Math.max(160, rect.width - 24);
      const availH = Math.max(160, rect.height - 24);
      let w = availH * aspect;
      let h = availH;
      if (w > availW) {
        w = availW;
        h = availW / aspect;
      }
      setFitDims({ width: Math.floor(w), height: Math.floor(h) });
    };

    updateDims();
    const observer = new ResizeObserver(updateDims);
    observer.observe(el);
    return () => observer.disconnect();
  }, [pm.wMm, pm.hMm]);

  useEffect(() => {
    const el = stageSlotRef.current;
    if (!el) return undefined;

    const onWheel = (e) => {
      if (Math.abs(e.deltaY) === 0 && Math.abs(e.deltaX) === 0) return;
      e.preventDefault();
      const step = e.deltaY < 0 ? 0.15 : -0.15;
      setPreviewZoom((prev) => {
        const next = Math.round((prev + step) * 100) / 100;
        return Math.max(MIN_PREVIEW_ZOOM, Math.min(MAX_PREVIEW_ZOOM, next));
      });
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const adjustPreviewZoom = (delta) => {
    setPreviewZoom((prev) => {
      const next = Math.round((prev + delta) * 100) / 100;
      return Math.max(MIN_PREVIEW_ZOOM, Math.min(MAX_PREVIEW_ZOOM, next));
    });
  };

  const handleStagePointerDown = (e) => {
    if (!isZoomedIn || e.button !== 0) return;
    const el = stageSlotRef.current;
    if (!el) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    panDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop,
    };
    setIsPanning(true);
  };

  const handleStagePointerMove = (e) => {
    const drag = panDragRef.current;
    const el = stageSlotRef.current;
    if (!drag || !el) return;
    el.scrollLeft = drag.scrollLeft - (e.clientX - drag.startX);
    el.scrollTop = drag.scrollTop - (e.clientY - drag.startY);
  };

  const handleStagePointerUp = () => {
    panDragRef.current = null;
    setIsPanning(false);
  };

  const displayW = Math.round(fitDims.width * previewZoom);
  const displayH = Math.round(fitDims.height * previewZoom);
  const isFit = Math.abs(previewZoom - 1) < 0.01;

  return (
    <main
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOverStage(true);
      }}
      onDragLeave={() => setIsDragOverStage(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOverStage(false);
        const file = e.dataTransfer?.files?.[0];
        if (file && onUploadFile) onUploadFile(file);
      }}
      className="flex-1 bg-studio-stage flex flex-col items-center justify-between p-3.5 lg:p-5 gap-3 overflow-hidden relative select-none"
    >
      {isDragOverStage && (
        <div className="pointer-events-none absolute inset-3 z-30 rounded-xl border-2 border-dashed border-blue-500 bg-blue-500/10 flex items-center justify-center">
          <span className="px-4 py-2 rounded-lg bg-[#121215]/95 border border-blue-500/40 text-xs font-semibold text-blue-200 shadow-lg">
            Drop photo to add onto {pm.name} sheet
          </span>
        </div>
      )}

      {/* Top Paper, Usage & Preview Zoom HUD */}
      <div className="w-full max-w-5xl rounded-xl bg-[#141418]/95 border border-zinc-800 px-3 py-2 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        {/* Paper Size Tabs */}
        <div
          role="tablist"
          aria-label="Paper size"
          className="inline-flex items-center rounded-lg bg-[#0e0e11] border border-zinc-800 p-0.5 gap-0.5"
        >
          {Object.values(PAPER_SIZES).map((p) => {
            const active = paperSize === p.id;
            return (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onPaperSizeChange(p.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {p.name}{' '}
                <span
                  className={`font-normal ${
                    active ? 'text-blue-100' : 'text-zinc-500'
                  } hidden xl:inline`}
                >
                  ({p.shortLabel})
                </span>
              </button>
            );
          })}
        </div>

        {/* Height Usage Bar */}
        <div className="flex-1 min-w-[155px] max-w-[245px]">
          <div className="flex justify-between gap-2 text-[11px] font-medium text-zinc-400 mb-1">
            <span className={hasOverflow ? 'text-rose-400 font-semibold' : ''}>
              Height: {hasOverflow ? `${sheetData.requiredUsagePct}%` : `${sheetData.usagePct}%`}
            </span>
            <span className="font-mono tabular-nums text-zinc-300 truncate">
              {hasPrintablePhotos
                ? `${sheetData.totalPhotos} pcs (${custCount}${
                    itemCount > custCount ? `c/${itemCount}p` : ''
                  })`
                : 'Layout guide'}
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-zinc-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-200 ${
                hasOverflow
                  ? 'bg-rose-500'
                  : sheetData.usagePct > 90
                  ? 'bg-amber-500'
                  : 'bg-blue-500'
              }`}
              style={{ width: `${hasOverflow ? 100 : sheetData.usagePct}%` }}
            />
          </div>
        </div>

        {/* Preview Zoom + Labels Toggle + Quick Print */}
        <div className="flex items-center gap-2">
          <div
            className="inline-flex items-center rounded-lg border border-zinc-800 bg-[#0e0e11] overflow-hidden"
            title="Zoom print sheet preview (or scroll mouse wheel on paper)"
          >
            <button
              type="button"
              disabled={previewZoom <= MIN_PREVIEW_ZOOM}
              onClick={() => adjustPreviewZoom(-0.25)}
              aria-label="Zoom out preview"
              title="Zoom out preview"
              className="p-1.5 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30 disabled:pointer-events-none transition-colors"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setPreviewZoom(1.0)}
              title="Reset preview zoom to Fit"
              className={`px-2 py-1 text-[11px] font-mono tabular-nums font-semibold transition-colors ${
                isFit
                  ? 'text-zinc-300 hover:text-zinc-100'
                  : 'text-blue-300 bg-blue-500/15 hover:bg-blue-500/25'
              }`}
            >
              {isFit ? 'Fit' : `${Math.round(previewZoom * 100)}%`}
            </button>
            <button
              type="button"
              disabled={previewZoom >= MAX_PREVIEW_ZOOM}
              onClick={() => adjustPreviewZoom(0.25)}
              aria-label="Zoom in preview"
              title="Zoom in preview"
              className="p-1.5 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-30 disabled:pointer-events-none transition-colors"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => onTogglePreviewLabels(!showPreviewLabels)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              showPreviewLabels
                ? 'bg-blue-500/15 border-blue-500/40 text-blue-300'
                : 'bg-[#18181c] border-zinc-800 text-zinc-400 hover:text-zinc-200'
            }`}
            title="Show size labels on preview (never printed)"
          >
            <Tag className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Labels</span>
          </button>

          <button
            type="button"
            disabled={!canPrint || directPrintBusy}
            onClick={onDirectPrintNow || onPrintNow}
            title={
              hasOverflow
                ? `Overflow safety lock: ${sheetData.overflowPhotos} photo(s) exceed ${pm.name}`
                : directPrinterName
                ? `Direct Print ${pm.name} to ${directPrinterName} (Glossy Photo • 1:1 Size)`
                : 'Print sheet at 100% / Actual Size'
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:bg-emerald-600/30 disabled:text-zinc-500 text-white transition-colors"
          >
            {directPrintBusy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Printer className="w-3.5 h-3.5" />
            )}
            <span>
              {hasOverflow
                ? 'Overflow'
                : directPrintBusy
                ? 'Printing...'
                : directPrinterName
                ? `Direct Print ${pm.name}`
                : `Print ${pm.name}`}
            </span>
          </button>
        </div>
      </div>

      {/* Live Overflow Warning Banner (visible across all steps) */}
      {hasOverflow && (
        <div className="w-full max-w-5xl rounded-lg bg-rose-500/12 border border-rose-500/40 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-200 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span className="leading-snug">
              <strong>{pm.name} sheet full ({sheetData.requiredUsagePct}% height):</strong>{' '}
              {sheetData.overflowPhotos}{' '}
              {sheetData.overflowPhotos === 1 ? 'photo does' : 'photos do'} not fit. Print/Export is
              locked until resolved.
            </span>
          </div>
          {paperSize !== 'A4' && (
            <div className="flex items-center gap-1.5 shrink-0">
              {paperSize === '4R' && (
                <button
                  type="button"
                  onClick={() => onPaperSizeChange('5R')}
                  className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-[11px] font-semibold transition-colors"
                >
                  Try 5R
                </button>
              )}
              <button
                type="button"
                onClick={() => onPaperSizeChange('A4')}
                className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold transition-colors"
              >
                Switch to A4
              </button>
            </div>
          )}
        </div>
      )}

      {/* Scrollable + Zoomable Paper Canvas Stage */}
      <div
        ref={stageSlotRef}
        className="flex-1 w-full min-h-0 overflow-auto"
      >
        <div className="min-w-full min-h-full flex items-center justify-center p-2">
          <div
            onPointerDown={handleStagePointerDown}
            onPointerMove={handleStagePointerMove}
            onPointerUp={handleStagePointerUp}
            onPointerCancel={handleStagePointerUp}
            className={`bg-white shadow-[0_24px_64px_rgba(0,0,0,0.72)] ring-1 ring-white/10 rounded-[3px] overflow-hidden shrink-0 transition-[width,height] duration-75 ${
              isZoomedIn
                ? isPanning
                  ? 'cursor-grabbing'
                  : 'cursor-grab'
                : ''
            }`}
            style={{
              width: `${displayW}px`,
              height: `${displayH}px`,
            }}
          >
            <canvas
              ref={previewCanvasRef}
              width={pm.wPx}
              height={pm.hPx}
              className="w-full h-full block"
            />
          </div>
        </div>
      </div>

      {/* Bottom Spec HUD Bar */}
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-3 py-1.5 rounded-lg bg-[#141418]/95 border border-zinc-800 text-[11px] text-zinc-400 shrink-0">
        <span className="font-mono tabular-nums text-zinc-200 font-medium">
          {pm.name}: {pm.label} (300 DPI)
        </span>
        <span className="text-zinc-700">•</span>
        <span>
          <strong className="text-zinc-300 font-medium">2×2:</strong> 50.8 × 50.8 mm
        </span>
        <span className="text-zinc-700 hidden sm:inline">•</span>
        <span className="hidden sm:inline">
          <strong className="text-zinc-300 font-medium">1×1:</strong> 25.4 × 25.4 mm
        </span>
        <span className="text-zinc-700 hidden sm:inline">•</span>
        <span className="hidden sm:inline">
          <strong className="text-zinc-300 font-medium">Passport:</strong> 35 × 45 mm
        </span>
        <span className="text-zinc-700 hidden md:inline">•</span>
        <span className="hidden md:inline text-zinc-500">
          Scroll on sheet to zoom • {isZoomedIn ? 'Drag to pan' : 'Fit view'}
        </span>
      </div>
    </main>
  );
}

export default memo(PrintLiveStage);
