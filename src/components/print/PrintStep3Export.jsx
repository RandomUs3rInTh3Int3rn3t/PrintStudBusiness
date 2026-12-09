import React, { memo } from 'react';
import {
  Printer,
  Download,
  FileText,
  Info,
  BarChart3,
  AlertTriangle,
} from 'lucide-react';

function PrintStep3Export({
  sheetData,
  todayRevenue,
  todaySheetsCount,
  autoLogSales,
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
          <span className="font-medium text-zinc-300">Sheet Total</span>
          <span className="font-mono tabular-nums text-sm font-bold text-emerald-400">
            ₱{sheetData.totalPrice}
          </span>
        </div>
      </div>

      {/* Primary Print CTA */}
      <div className="space-y-2.5">
        <button
          type="button"
          disabled={!canExport}
          onClick={onPrintNow}
          title={
            isLockedOverflow
              ? `Resolve ${pm.name} overflow before printing`
              : 'Set Printer Scale to 100% / Actual Size'
          }
          className="w-full py-3.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-emerald-600/30 disabled:text-zinc-400 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
        >
          <Printer className="w-4 h-4" />
          <span>{isLockedOverflow ? 'Resolve Overflow to Print' : `Print ${pm.name} Now`}</span>
        </button>

        <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2.5 text-xs text-amber-200 flex items-start gap-2">
          <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <span className="leading-snug">
            Printer Tip: Set Printer Scale to <strong>100% / Actual Size</strong> (Paper: {pm.name}, Margins: None).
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
