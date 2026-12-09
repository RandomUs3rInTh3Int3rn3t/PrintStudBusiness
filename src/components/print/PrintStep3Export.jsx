import React, { memo } from 'react';
import {
  Printer,
  Download,
  FileText,
  Info,
  BarChart3,
  AlertTriangle,
  RefreshCw,
  SlidersHorizontal,
  CheckCircle2,
  Loader2,
  Sparkles,
  Minus,
  Plus,
} from 'lucide-react';
import {
  DRIVER_DEFAULT_OPTION,
  getMediaLabel,
  getQualityLabel,
  isPlainPaperSelection,
} from '../../utils/directPrintClient';

function PrintStep3Export({
  sheetData,
  todayRevenue,
  todaySheetsCount,
  autoLogSales,
  directPrint,
  onRefreshPrinters,
  onSelectPrinter,
  onSelectMediaType,
  onSelectQuality,
  onCopiesChange,
  onOpenDriverPreferences,
  onDirectPrintNow,
  onPrintNow,
  onDownloadPng,
  onDownloadPdf,
  onOpenSalesLog,
  onPaperSizeChange,
  onGoToPackages,
}) {
  const pm = sheetData.pm;
  const hasPrintablePhotos = sheetData.totalPhotos > 0;
  const isLockedOverflow = Boolean(sheetData.hasOverflow);
  const canExport = hasPrintablePhotos && !isLockedOverflow;
  const custCount = sheetData.uniqueCustomerCount || 0;
  const itemCount = sheetData.itemCount || 0;
  const customerGroups = sheetData.customerGroups || [];

  const dp = directPrint || {};
  const printers = dp.printers || [];
  const selectedPrinter = dp.selectedPrinter || null;
  const mediaTypes = selectedPrinter?.mediaTypes || [];
  const qualities = selectedPrinter?.qualities || [];
  const isDirectReady = Boolean(dp.ready && selectedPrinter);
  const isCanon = Boolean(selectedPrinter?.isCanon);
  const isPlainSelected = isPlainPaperSelection(selectedPrinter, dp.mediaTypeId);
  const mediaLabel = getMediaLabel(selectedPrinter, dp.mediaTypeId);
  const qualityLabel = getQualityLabel(selectedPrinter, dp.qualityId);
  const copies = dp.copies || 1;
  const isPrinting = Boolean(dp.printing);

  return (
    <div className="space-y-4">
      {/* Overflow Safety Lock Banner */}
      {isLockedOverflow && (
        <div className="rounded-lg bg-rose-500/12 border border-rose-500/40 p-3 space-y-2 text-xs text-rose-200">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span className="leading-snug">
              <strong>Print &amp; Export locked:</strong> {sheetData.overflowPhotos}{' '}
              {sheetData.overflowPhotos === 1 ? 'photo overflows' : 'photos overflow'} {pm.name} (
              {sheetData.requiredUsagePct}% height). Switch paper size or trim items so nothing
              gets clipped.
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5 pl-6">
            {pm.id !== 'A4' && onPaperSizeChange && (
              <button
                type="button"
                onClick={() => onPaperSizeChange('A4')}
                className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold transition-colors"
              >
                Switch to A4
              </button>
            )}
            {onGoToPackages && (
              <button
                type="button"
                onClick={onGoToPackages}
                className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-[11px] font-medium transition-colors"
              >
                Edit Packages / Queue
              </button>
            )}
          </div>
        </div>
      )}

      {/* Built-In Direct Windows Printer Card (Bypasses Chrome Print Software) */}
      <div className="rounded-lg border border-zinc-800 bg-[#18181c] p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Printer className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-300 truncate">
              Direct ID Printer
            </span>
            {dp.loading ? (
              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 border border-zinc-700">
                Scanning...
              </span>
            ) : isDirectReady ? (
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                Direct
              </span>
            ) : (
              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 border border-zinc-700">
                Offline
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {isDirectReady && onOpenDriverPreferences && (
              <button
                type="button"
                onClick={onOpenDriverPreferences}
                title="Open official Windows / Canon Printing Preferences (Color Intensity, Nozzle Check, Maintenance)"
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-[10px] font-medium transition-colors"
              >
                <SlidersHorizontal className="w-3 h-3 text-blue-400" />
                <span>Driver</span>
              </button>
            )}
            {onRefreshPrinters && (
              <button
                type="button"
                disabled={dp.loading}
                onClick={onRefreshPrinters}
                title="Refresh installed Windows printers"
                className="p-1.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 disabled:opacity-40 transition-colors"
              >
                <RefreshCw className={`w-3 h-3 ${dp.loading ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>
        </div>

        {isDirectReady ? (
          <div className="space-y-2.5">
            {/* Printer Dropdown */}
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-zinc-400 flex items-center justify-between">
                <span>Printer</span>
                {selectedPrinter?.isOffline ? (
                  <span className="text-[10px] text-amber-400 font-semibold">Printer Offline</span>
                ) : (
                  <span className="text-[10px] text-emerald-400 font-medium">
                    {selectedPrinter?.status || 'Ready'}
                  </span>
                )}
              </label>
              <select
                value={dp.selectedPrinterName || ''}
                onChange={(e) => onSelectPrinter?.(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg bg-[#111115] border border-zinc-700 text-zinc-100 text-xs font-medium focus:outline-none focus:border-blue-500"
              >
                {printers.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name}
                    {p.isDefault ? ' (Default)' : ''}
                    {p.isVirtual ? ' [Virtual]' : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* Paper Type (MediaType) — Auto-selects Photo Paper Plus Glossy II for Canon G4770 */}
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-zinc-400 flex items-center justify-between">
                <span>Photo Paper Type</span>
                <span className="text-[10px] text-blue-300 font-medium">Glossy Dye Mode</span>
              </label>
              <select
                value={dp.mediaTypeId || DRIVER_DEFAULT_OPTION}
                onChange={(e) => onSelectMediaType?.(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg bg-[#111115] border border-zinc-700 text-zinc-100 text-xs font-medium focus:outline-none focus:border-blue-500"
              >
                {mediaTypes.map((m) => (
                  <option key={`${m.id}-${m.ns || ''}`} value={m.id}>
                    {m.label}
                    {m.id === selectedPrinter?.recommendedMediaId ? ' ★ Recommended for ID' : ''}
                  </option>
                ))}
                <option value={DRIVER_DEFAULT_OPTION}>Use Printer Driver Default</option>
              </select>
            </div>

            {/* Plain Paper Safety Warning (especially critical for Canon PIXMA G4770 PGBK ink!) */}
            {isPlainSelected && (
              <div className="rounded-md bg-amber-500/12 border border-amber-500/40 px-2.5 py-2 text-[11px] text-amber-200 flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                <span className="leading-snug">
                  <strong>Plain Paper warning:</strong> Printing on glossy photo paper in Plain
                  Paper mode uses dry Pigment Black ink and dull colors. Select{' '}
                  <strong>Photo Paper Plus Glossy II</strong> or <strong>Glossy Photo Paper</strong>{' '}
                  instead.
                </span>
              </div>
            )}

            {/* Print Quality + Copies */}
            <div className="grid grid-cols-5 gap-2">
              <div className="col-span-3 space-y-1">
                <label className="text-[11px] font-medium text-zinc-400 block">Print Quality</label>
                <select
                  value={dp.qualityId || DRIVER_DEFAULT_OPTION}
                  onChange={(e) => onSelectQuality?.(e.target.value)}
                  className="w-full px-2 py-2 rounded-lg bg-[#111115] border border-zinc-700 text-zinc-100 text-xs font-medium focus:outline-none focus:border-blue-500"
                >
                  {qualities.map((q) => (
                    <option key={`${q.id}-${q.ns || ''}`} value={q.id}>
                      {q.label}
                      {q.id === selectedPrinter?.recommendedQualityId ? ' ★' : ''}
                    </option>
                  ))}
                  <option value={DRIVER_DEFAULT_OPTION}>Driver Default</option>
                </select>
              </div>

              <div className="col-span-2 space-y-1">
                <label className="text-[11px] font-medium text-zinc-400 block">Copies</label>
                <div className="flex items-center rounded-lg bg-[#111115] border border-zinc-700 overflow-hidden h-[34px]">
                  <button
                    type="button"
                    disabled={copies <= 1 || isPrinting}
                    onClick={() => onCopiesChange?.(copies - 1)}
                    aria-label="Decrease copies"
                    className="px-2 h-full text-zinc-300 hover:bg-zinc-800 disabled:opacity-30 transition-colors"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <span className="flex-1 text-center font-mono tabular-nums text-xs font-semibold text-zinc-100">
                    {copies}
                  </span>
                  <button
                    type="button"
                    disabled={copies >= 20 || isPrinting}
                    onClick={() => onCopiesChange?.(copies + 1)}
                    aria-label="Increase copies"
                    className="px-2 h-full text-zinc-300 hover:bg-zinc-800 disabled:opacity-30 transition-colors"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>

            {/* Canon G4770 / Photo Paper ID Print Guidance */}
            <div className="rounded-md bg-blue-500/10 border border-blue-500/25 px-2.5 py-2 text-[11px] text-blue-200 flex items-start gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-blue-400 shrink-0 mt-0.5" />
              <span className="leading-snug">
                {isCanon ? (
                  <>
                    <strong>Canon PIXMA ID Mode:</strong> Glossy media forces rich{' '}
                    <strong>Dye C/M/Y ink</strong> (skips dry Pigment Black),{' '}
                    <strong>Borderless OFF</strong> keeps 2×2 / 1×1 / Passport ruler-exact. Load
                    glossy side facing <strong>front</strong> in Rear Tray.
                  </>
                ) : (
                  <>
                    <strong>ID Photo 1:1 Lock:</strong> Prints exact 300 DPI millimeter size (
                    <strong>Borderless OFF</strong>) with no browser scaling. Load glossy side
                    facing front in Rear Tray.
                  </>
                )}
              </span>
            </div>

            {/* Direct Print Result / Error Feedback */}
            {dp.feedback && (
              <div
                className={`rounded-md px-2.5 py-2 text-[11px] flex items-start gap-1.5 border ${
                  dp.feedback.tone === 'success'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                }`}
              >
                {dp.feedback.tone === 'success' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                )}
                <span className="leading-snug">{dp.feedback.message}</span>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-md bg-[#131317] border border-zinc-800 px-2.5 py-2 text-[11px] text-zinc-400 leading-snug space-y-1">
            {dp.loading ? (
              <span>Detecting installed Windows printers and photo paper profiles...</span>
            ) : (
              <>
                <div className="text-zinc-300 font-medium">
                  No active Windows printer detected on this PC.
                </div>
                {dp.error && <div className="text-zinc-500">{dp.error}</div>}
                <div className="text-zinc-500">
                  On your shop PC with Canon PIXMA G4770 connected, click Refresh above to print
                  directly without Chrome&apos;s print dialog.
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Primary Print CTA */}
      <div className="space-y-2">
        {isDirectReady ? (
          <>
            <button
              type="button"
              disabled={!canExport || isPrinting}
              onClick={onDirectPrintNow}
              title={
                isLockedOverflow
                  ? `Resolve ${pm.name} overflow before printing`
                  : `Direct print ${copies}× ${pm.name} to ${selectedPrinter.name} (${mediaLabel} • ${qualityLabel})`
              }
              className="w-full py-3.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-emerald-600/30 disabled:text-zinc-400 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              {isPrinting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Sending 300 DPI Sheet to Printer...</span>
                </>
              ) : (
                <>
                  <Printer className="w-4 h-4" />
                  <span>
                    {isLockedOverflow
                      ? 'Resolve Overflow to Print'
                      : `Direct Print ${pm.name}${copies > 1 ? ` (×${copies})` : ''}`}
                  </span>
                </>
              )}
            </button>

            <div className="text-[11px] text-center text-zinc-400 truncate px-1">
              {mediaLabel} • {qualityLabel} • Exact 1:1 Size (No Chrome Dialog)
            </div>

            <button
              type="button"
              disabled={!canExport || isPrinting}
              onClick={onPrintNow}
              className="w-full py-2 px-3 rounded-lg bg-[#18181c] hover:bg-zinc-800 border border-zinc-800 disabled:opacity-40 disabled:pointer-events-none text-zinc-300 text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors"
            >
              <Printer className="w-3.5 h-3.5 text-zinc-400" />
              <span>Fallback: Browser Print Dialog</span>
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              disabled={!canExport}
              onClick={onPrintNow}
              title={
                isLockedOverflow
                  ? `Resolve ${pm.name} overflow before printing`
                  : 'Set Printer Scale to 100% / Actual Size and Paper Type to Glossy'
              }
              className="w-full py-3.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-emerald-600/30 disabled:text-zinc-400 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Printer className="w-4 h-4" />
              <span>{isLockedOverflow ? 'Resolve Overflow to Print' : `Print ${pm.name} Now`}</span>
            </button>

            <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2.5 text-xs text-amber-200 flex items-start gap-2">
              <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span className="leading-snug">
                Browser Print Tip: Click <strong>Print using system dialog</strong> → set Paper Type
                to <strong>Photo Paper Plus Glossy II</strong>, Quality: <strong>High</strong>,
                Scale: <strong>100%</strong>.
              </span>
            </div>
          </>
        )}
      </div>

      {/* Sheet Output Summary */}
      <div className="rounded-lg border border-zinc-800 bg-[#18181c] p-3.5 space-y-2 text-xs">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 pb-0.5">
          {pm.name} Sheet Summary
        </div>
        <div className="flex justify-between text-zinc-400">
          <span>Paper Dimensions</span>
          <span className="font-mono tabular-nums text-zinc-200">{pm.label}</span>
        </div>
        <div className="flex justify-between text-zinc-400">
          <span>Resolution</span>
          <span className="font-mono tabular-nums text-zinc-200">
            300 DPI ({pm.wPx} × {pm.hPx} px)
          </span>
        </div>
        <div className="flex justify-between text-zinc-400">
          <span>Photos on Sheet</span>
          <span className="font-mono tabular-nums text-zinc-200">
            {sheetData.totalPhotos} pcs ({custCount} {custCount === 1 ? 'customer' : 'customers'}
            {itemCount > custCount ? ` • ${itemCount} IDs` : ''})
          </span>
        </div>
        <div className="flex justify-between text-zinc-400">
          <span>Cut Gap / Guides</span>
          <span className="text-zinc-200">{pm.gapMm} mm • #CCCCCC border</span>
        </div>

        {customerGroups.length > 0 && (customerGroups.length > 1 || itemCount > 1) && (
          <div className="pt-1.5 border-t border-zinc-800/80 space-y-1">
            {customerGroups.map((grp) => (
              <div
                key={grp.customerId}
                className="flex items-center justify-between text-[11px] text-zinc-400"
              >
                <span className="flex items-center gap-1.5 truncate">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: grp.badgeColor }}
                  />
                  <span className="truncate">
                    {grp.label}
                    {grp.items.length > 1 ? ` (${grp.items.length} photos)` : ''}
                  </span>
                </span>
                <span className="font-mono tabular-nums text-zinc-200 shrink-0">
                  ₱{grp.subtotal}
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="flex justify-between items-center pt-1.5 border-t border-zinc-800">
          <span className="font-medium text-zinc-300">
            Sheet Total{copies > 1 && isDirectReady ? ` (×${copies})` : ''}
          </span>
          <span className="font-mono tabular-nums text-sm font-bold text-emerald-400">
            ₱{sheetData.totalPrice * (isDirectReady ? copies : 1)}
          </span>
        </div>
      </div>

      {/* Download 300 DPI PNG & PDF */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={!canExport}
          onClick={onDownloadPng}
          title={isLockedOverflow ? `Resolve ${pm.name} overflow before exporting` : undefined}
          className="py-2.5 px-3 rounded-lg bg-[#18181c] hover:bg-zinc-800 border border-zinc-700/80 disabled:opacity-40 disabled:pointer-events-none text-zinc-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
        >
          <Download className="w-3.5 h-3.5 text-blue-400 shrink-0" />
          <span>300 DPI PNG</span>
        </button>

        <button
          type="button"
          disabled={!canExport}
          onClick={onDownloadPdf}
          title={isLockedOverflow ? `Resolve ${pm.name} overflow before exporting` : undefined}
          className="py-2.5 px-3 rounded-lg bg-[#18181c] hover:bg-zinc-800 border border-zinc-700/80 disabled:opacity-40 disabled:pointer-events-none text-zinc-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
        >
          <FileText className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>Print-Ready PDF</span>
        </button>
      </div>

      {/* Daily Sales Log Strip */}
      <div className="rounded-lg border border-zinc-800 bg-[#18181c] p-3 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            <span>Today&apos;s Sales: ₱{todayRevenue}</span>
          </div>
          <div className="text-[11px] text-zinc-400 mt-0.5">
            {todaySheetsCount} {todaySheetsCount === 1 ? 'sheet' : 'sheets'} •{' '}
            {autoLogSales ? 'Auto-logs on print/export' : 'Manual logging'}
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenSalesLog}
          className="px-2.5 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-xs font-medium shrink-0 transition-colors"
        >
          Open Log
        </button>
      </div>
    </div>
  );
}

export default memo(PrintStep3Export);
