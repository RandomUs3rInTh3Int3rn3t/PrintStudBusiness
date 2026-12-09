import React, { useEffect } from 'react';
import { BarChart3, X, Plus, Trash2, Download } from 'lucide-react';
import { getTodayKey } from '../../utils/printSheetEngine';

export default function SalesLogModal({
  isOpen,
  todaySales,
  autoLogSales,
  onToggleAutoLog,
  canRecordCurrentSheet = true,
  onRecordCurrentSheet,
  onDeleteSaleEntry,
  onClearTodaySales,
  onExportCsv,
  onClose,
}) {
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const todayKey = getTodayKey();
  const revenue = todaySales.reduce((sum, s) => sum + (Number(s.total) || 0), 0);
  const sheetsCount = todaySales.length;
  const customersCount = todaySales.reduce((sum, s) => sum + (Number(s.customers) || 0), 0);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="salesModalTitle"
    >
      <div
        className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-xl bg-[#16161b] border border-zinc-800 shadow-2xl p-5 space-y-4 text-zinc-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center">
              <BarChart3 className="w-4 h-4" />
            </div>
            <div>
              <h2 id="salesModalTitle" className="text-sm font-semibold text-zinc-100">
                Daily Sales Log (Local)
              </h2>
              <p className="text-[11px] text-zinc-400">Recorded jobs for {todayKey}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sales log"
            className="p-1 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* KPI Grid */}
        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-lg bg-[#121215] border border-zinc-800 p-3 text-center">
            <span className="block text-base font-mono tabular-nums font-bold text-emerald-400">
              ₱{revenue}
            </span>
            <span className="text-[11px] font-medium text-zinc-400">Today&apos;s Revenue</span>
          </div>
          <div className="rounded-lg bg-[#121215] border border-zinc-800 p-3 text-center">
            <span className="block text-base font-mono tabular-nums font-bold text-blue-400">
              {sheetsCount}
            </span>
            <span className="text-[11px] font-medium text-zinc-400">Sheets Printed</span>
          </div>
          <div className="rounded-lg bg-[#121215] border border-zinc-800 p-3 text-center">
            <span className="block text-base font-mono tabular-nums font-bold text-zinc-100">
              {customersCount}
            </span>
            <span className="text-[11px] font-medium text-zinc-400">Customers</span>
          </div>
        </div>

        {/* Auto-log & Record Now */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoLogSales}
              onChange={(e) => onToggleAutoLog(e.target.checked)}
              className="w-4 h-4 rounded accent-blue-500 bg-zinc-800 border-zinc-700"
            />
            <span>Auto-log on Print / Download</span>
          </label>

          <button
            type="button"
            disabled={!canRecordCurrentSheet}
            onClick={onRecordCurrentSheet}
            title={
              !canRecordCurrentSheet
                ? 'Add photos and resolve any sheet overflow before recording'
                : undefined
            }
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 disabled:opacity-40 disabled:pointer-events-none text-zinc-200 text-xs font-medium transition-colors"
          >
            <Plus className="w-3.5 h-3.5 text-blue-400" />
            <span>Record Current Sheet</span>
          </button>
        </div>

        {/* Table */}
        <div className="max-h-64 overflow-y-auto rounded-lg border border-zinc-800 bg-[#121215]">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#18181c] border-b border-zinc-800 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 sticky top-0">
                <th className="px-3 py-2">Time</th>
                <th className="px-3 py-2">Paper</th>
                <th className="px-3 py-2">Packages</th>
                <th className="px-3 py-2">Total</th>
                <th className="px-2 py-2 w-8"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/80">
              {todaySales.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-zinc-500 text-xs">
                    No sales logged yet today. Print or download a sheet to log automatically.
                  </td>
                </tr>
              ) : (
                todaySales.map((entry) => (
                  <tr key={entry.id} className="hover:bg-zinc-900/50">
                    <td className="px-3 py-2 font-mono tabular-nums text-zinc-400 whitespace-nowrap">
                      {entry.time}
                    </td>
                    <td className="px-3 py-2 font-semibold text-zinc-200">{entry.paper}</td>
                    <td className="px-3 py-2 text-zinc-300">{entry.summary}</td>
                    <td className="px-3 py-2 font-mono tabular-nums font-semibold text-emerald-400 whitespace-nowrap">
                      ₱{entry.total}
                    </td>
                    <td className="px-2 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => onDeleteSaleEntry(entry.id)}
                        title="Delete entry"
                        aria-label="Delete sale entry"
                        className="p-1 rounded text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Footer */}
        <div className="pt-3 border-t border-zinc-800 flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            disabled={todaySales.length === 0}
            onClick={onClearTodaySales}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 disabled:opacity-35 disabled:pointer-events-none text-rose-300 text-xs font-medium transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear Today&apos;s Log</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-xs font-medium transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
