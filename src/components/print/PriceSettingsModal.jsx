import React, { useEffect, useState } from 'react';
import { SlidersHorizontal, X, RotateCcw, AlertTriangle } from 'lucide-react';
import { DEFAULT_PACKAGES } from '../../constants/printPresets';

export default function PriceSettingsModal({
  isOpen,
  pkgPrices,
  customUnitRates,
  pricesCustomized,
  onSave,
  onReset,
  onClose,
}) {
  const [draftPkgPrices, setDraftPkgPrices] = useState({});
  const [draftRates, setDraftRates] = useState({ '2x2': 10, passport: 8, '1x1': 5 });

  useEffect(() => {
    if (!isOpen) return;
    setDraftPkgPrices({ ...pkgPrices });
    setDraftRates({ ...customUnitRates });
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, pkgPrices, customUnitRates, onClose]);

  if (!isOpen) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    onSave({ pkgPrices: draftPkgPrices, unitRates: draftRates });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="priceSettingsTitle"
    >
      <div
        className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-xl bg-[#16161b] border border-zinc-800 shadow-2xl text-zinc-100 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 pt-5 pb-3 border-b border-zinc-800/80 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-md bg-blue-500/15 border border-blue-500/30 text-blue-400 flex items-center justify-center">
              <SlidersHorizontal className="w-4 h-4" />
            </div>
            <div>
              <h2 id="priceSettingsTitle" className="text-sm font-semibold text-zinc-100">
                Shop Price Settings
              </h2>
              <p className="text-[11px] text-zinc-400">
                Saved locally in browser for package totals &amp; sales log
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-1 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1">
          <div className="overflow-y-auto px-5 py-4 space-y-4">
            {!pricesCustomized && (
              <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-xs text-amber-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span className="leading-snug">
                  Default per-piece rates below are placeholders. Update them to match your shop&apos;s actual pricing, then click Save Prices.
                </span>
              </div>
            )}

            <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Preset Package Prices
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {DEFAULT_PACKAGES.map((pkg) => (
                <div
                  key={pkg.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#121215] border border-zinc-800"
                >
                  <label htmlFor={`set_${pkg.id}`} className="min-w-0">
                    <div className="text-xs font-semibold text-zinc-200">{pkg.name}</div>
                    <div className="text-[10px] text-zinc-500 truncate">{pkg.summary}</div>
                  </label>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-400 shrink-0">
                    ₱
                    <input
                      id={`set_${pkg.id}`}
                      type="number"
                      min="0"
                      max="9999"
                      step="1"
                      value={draftPkgPrices[pkg.id] ?? pkg.price}
                      onChange={(e) =>
                        setDraftPkgPrices((prev) => ({
                          ...prev,
                          [pkg.id]: Math.max(0, parseInt(e.target.value, 10) || 0),
                        }))
                      }
                      className="w-16 px-2 py-1 rounded-md bg-[#1a1a20] border border-zinc-700 text-zinc-100 font-mono tabular-nums text-xs font-bold text-right focus:outline-none focus:border-blue-500"
                    />
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Custom Package Per-Piece Rates (Auto-Calculated)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                { key: '2x2', title: '2×2 Photo', sub: 'Per piece' },
                { key: 'passport', title: 'Passport', sub: 'Per piece (35×45 mm)' },
                { key: '1x1', title: '1×1 Photo', sub: 'Per piece' },
              ].map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#121215] border border-zinc-800"
                >
                  <label htmlFor={`rate_${item.key}`}>
                    <div className="text-xs font-semibold text-zinc-200">{item.title}</div>
                    <div className="text-[10px] text-zinc-500">{item.sub}</div>
                  </label>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-400 shrink-0">
                    ₱
                    <input
                      id={`rate_${item.key}`}
                      type="number"
                      min="0"
                      max="9999"
                      step="1"
                      value={draftRates[item.key] ?? 0}
                      onChange={(e) =>
                        setDraftRates((prev) => ({
                          ...prev,
                          [item.key]: Math.max(0, parseInt(e.target.value, 10) || 0),
                        }))
                      }
                      className="w-16 px-2 py-1 rounded-md bg-[#1a1a20] border border-zinc-700 text-zinc-100 font-mono tabular-nums text-xs font-bold text-right focus:outline-none focus:border-blue-500"
                    />
                  </span>
                </div>
              ))}
            </div>
          </div>
          </div>

          <div className="px-5 py-3.5 border-t border-zinc-800 shrink-0 bg-[#16161b] flex items-center justify-between gap-2 flex-wrap">
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800/90 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 text-xs font-medium transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset to Defaults</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-xs font-medium transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors"
              >
                Save Prices
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
