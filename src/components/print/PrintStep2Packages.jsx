import React, { memo } from 'react';
import {
  AlertTriangle,
  Plus,
  Trash2,
  X,
  SlidersHorizontal,
  Users,
  Wand2,
  ImagePlus,
  UserPlus,
} from 'lucide-react';
import { PHOTO_SIZES } from '../../constants/printPresets';

function PrintStep2Packages({
  packages,
  selectedPkgId,
  selectedPkg,
  customPkg,
  customQty,
  customUnitRates,
  customPrice,
  pricesCustomized,
  activeItem,
  activeItemId,
  sheetItems = [],
  sheetData,
  paperName,
  onSelectPkg,
  onCustomQtyChange,
  onCustomPriceChange,
  onOpenSettings,
  onSelectSheetItem,
  onAddNextCustomer,
  onAddSameCustomerPhoto,
  onRemoveSheetItem,
  onClearSheet,
  onPrepNextCustomer,
}) {
  const isCustomSelected = selectedPkgId === 'custom';
  const hasItems = sheetItems.length > 0;
  const customerGroups = sheetData.customerGroups || [];

  const activeContextLabel = activeItem
    ? `Customer ${activeItem.customerNum}${
        sheetItems.filter((it) => it.customerId === activeItem.customerId).length > 1
          ? ` • Photo ${activeItem.photoIndex}`
          : ''
      }`
    : null;

  const stepperItems = [
    { key: '2x2', label: '2×2', max: PHOTO_SIZES['2x2'].maxCustom },
    { key: 'passport', label: 'Passport', max: PHOTO_SIZES.passport.maxCustom },
    { key: '1x1', label: '1×1', max: PHOTO_SIZES['1x1'].maxCustom },
  ];

  return (
    <div className="space-y-4">
      {/* Header + Selected Package Pill */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 block">
            PH ID Packages
          </span>
          {activeContextLabel && (
            <span className="text-[11px] text-blue-300 font-medium truncate block">
              Editing: {activeContextLabel}
            </span>
          )}
        </div>
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-blue-500/15 border border-blue-500/35 text-blue-300 shrink-0">
          {selectedPkg.name} • ₱{selectedPkg.price}
        </span>
      </div>

      {/* 2-Column Preset Packages Grid */}
      <div className="grid grid-cols-2 gap-1.5">
        {packages.map((pkg) => {
          const active = selectedPkgId === pkg.id;
          return (
            <button
              key={pkg.id}
              type="button"
              onClick={() => onSelectPkg(pkg.id)}
              className={`p-2.5 rounded-lg border text-left transition-colors flex flex-col gap-1.5 ${
                active
                  ? 'border-blue-500 bg-blue-500/10 ring-1 ring-blue-500/30'
                  : 'border-zinc-800 bg-[#18181c] hover:border-zinc-700'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5 w-full">
                <span className="text-xs font-semibold text-zinc-100 truncate">
                  {pkg.name}
                </span>
                <span
                  className={`text-[11px] font-mono tabular-nums font-bold px-2 py-0.5 rounded-full shrink-0 ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'bg-zinc-900 border border-zinc-700 text-blue-300'
                  }`}
                >
                  ₱{pkg.price}
                </span>
              </div>

              <div className="text-[11px] text-zinc-400 leading-snug">{pkg.summary}</div>

              <div className="flex flex-wrap gap-1 mt-auto pt-0.5">
                {pkg.items.map((it) => (
                  <span
                    key={it.type}
                    className={`text-[10px] font-medium px-1.5 py-0.5 rounded border ${
                      active
                        ? 'bg-[#121215] border-blue-500/40 text-blue-200'
                        : 'bg-[#121215] border-zinc-800 text-zinc-400'
                    }`}
                  >
                    {it.count}× {PHOTO_SIZES[it.type].label}
                  </span>
                ))}
              </div>
            </button>
          );
        })}
      </div>

      {/* Custom Package Builder */}
      <div
        role="button"
        tabIndex={0}
        onClick={(e) => {
          if (e.target.closest('button') || e.target.closest('input')) return;
          onSelectPkg('custom');
        }}
        onKeyDown={(e) => {
          if (e.target.closest('button') || e.target.closest('input')) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectPkg('custom');
          }
        }}
        className={`rounded-lg border p-3.5 space-y-3 cursor-pointer transition-colors ${
          isCustomSelected
            ? 'border-blue-500 bg-blue-500/10 ring-1 ring-blue-500/30'
            : 'border-zinc-800 bg-[#18181c] hover:border-zinc-700'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-zinc-100">Custom Package</div>
            <div className="text-[11px] text-zinc-400 mt-0.5 truncate">{customPkg.summary}</div>
          </div>

          <label
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-300 shrink-0"
            title="Custom package price in PHP"
          >
            <span>₱</span>
            <input
              type="number"
              min="0"
              max="9999"
              step="5"
              value={customPrice}
              onFocus={() => onSelectPkg('custom')}
              onChange={(e) => {
                onSelectPkg('custom');
                onCustomPriceChange(Math.max(0, parseInt(e.target.value, 10) || 0));
              }}
              className="w-16 px-2 py-1 rounded-md bg-[#111115] border border-zinc-700 text-zinc-100 font-mono tabular-nums text-xs font-bold text-right focus:outline-none focus:border-blue-500"
            />
          </label>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {stepperItems.map((item) => {
            const qty = customQty[item.key] || 0;
            return (
              <div
                key={item.key}
                className="rounded-lg bg-[#121215] border border-zinc-800 p-2 flex flex-col items-center gap-1"
              >
                <span className="text-[11px] font-semibold text-zinc-100">{item.label}</span>
                <span className="text-[10px] font-mono text-zinc-500">
                  ₱{customUnitRates[item.key]} / pc
                </span>
                <div className="flex items-center gap-1 mt-0.5">
                  <button
                    type="button"
                    aria-label={`Decrease ${item.label} count`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectPkg('custom');
                      onCustomQtyChange(item.key, Math.max(0, qty - 1));
                    }}
                    className="w-6 h-6 rounded bg-[#1c1c22] hover:bg-zinc-700 border border-zinc-700 text-zinc-200 font-bold text-xs flex items-center justify-center transition-colors"
                  >
                    −
                  </button>
                  <input
                    type="number"
                    min="0"
                    max={item.max}
                    aria-label={`${item.label} quantity`}
                    value={qty}
                    onFocus={() => onSelectPkg('custom')}
                    onChange={(e) => {
                      onSelectPkg('custom');
                      const val = Math.max(0, Math.min(item.max, parseInt(e.target.value, 10) || 0));
                      onCustomQtyChange(item.key, val);
                    }}
                    className="w-9 h-6 text-center rounded bg-[#0c0c0e] border border-zinc-800 text-zinc-100 font-mono tabular-nums text-xs font-semibold focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    aria-label={`Increase ${item.label} count`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectPkg('custom');
                      onCustomQtyChange(item.key, Math.min(item.max, qty + 1));
                    }}
                    className="w-6 h-6 rounded bg-[#1c1c22] hover:bg-zinc-700 border border-zinc-700 text-zinc-200 font-bold text-xs flex items-center justify-center transition-colors"
                  >
                    +
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {!pricesCustomized && (
          <div className="rounded-md bg-amber-500/10 border border-amber-500/30 px-2.5 py-2 text-[11px] text-amber-200 flex items-center justify-between gap-2">
            <span className="leading-snug">
              Per-piece prices are placeholders — set your shop&apos;s rates.
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenSettings();
              }}
              className="shrink-0 inline-flex items-center gap-1 text-blue-300 hover:text-blue-200 font-semibold underline"
            >
              <SlidersHorizontal className="w-3 h-3" />
              <span>Settings</span>
            </button>
          </div>
        )}
      </div>

      {/* Space Overflow Alert */}
      {sheetData.hasOverflow && (
        <div className="rounded-lg bg-rose-500/10 border border-rose-500/35 p-3 text-xs text-rose-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span className="leading-snug">
            {hasItems
              ? `Sheet exceeds ${paperName} paper (${sheetData.requiredUsagePct}% height — ${sheetData.overflowPhotos} ${
                  sheetData.overflowPhotos === 1 ? 'photo does' : 'photos do'
                } not fit). Switch to a larger paper size, trim quantities, or remove an item below to unlock Print/Export.`
              : `Selected package (${selectedPkg.name}) exceeds ${paperName} paper (${sheetData.requiredUsagePct}% height). Switch to 5R or A4, or pick a smaller package.`}
          </span>
        </div>
      )}

      {/* Multi-Customer & Mixed-ID Sheet Queue Card */}
      <div className="rounded-lg border border-zinc-800 bg-[#18181c] p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-blue-400" />
            Sheet Queue &amp; Mixed IDs
          </span>
          {hasItems && (
            <span className="text-[10px] font-mono font-semibold text-zinc-300 bg-zinc-800 px-1.5 py-0.5 rounded">
              {sheetData.uniqueCustomerCount} cust • {sheetData.itemCount}{' '}
              {sheetData.itemCount === 1 ? 'photo' : 'photos'}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={!hasItems}
            onClick={() => onAddSameCustomerPhoto(activeItem?.customerId)}
            title="Mix another pose, outfit, or ID photo under the same customer total"
            className="py-2 px-2.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/35 disabled:opacity-35 disabled:pointer-events-none text-emerald-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
          >
            <ImagePlus className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">+ Same Customer</span>
          </button>

          <button
            type="button"
            onClick={onAddNextCustomer}
            title="Add another customer onto the same sheet to save photo paper"
            className="py-2 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
          >
            <UserPlus className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">+ Next Customer</span>
          </button>
        </div>

        <div className="flex gap-1.5">
          {onPrepNextCustomer && (
            <button
              type="button"
              onClick={() => onPrepNextCustomer({ mode: 'new_customer' })}
              className="flex-1 py-1.5 px-2.5 rounded-lg border border-blue-500/30 bg-blue-500/10 hover:bg-blue-500/20 text-blue-200 text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors"
            >
              <Wand2 className="w-3.5 h-3.5 text-blue-400 shrink-0" />
              <span className="truncate">Prep Next in Photo Studio</span>
            </button>
          )}

          <button
            type="button"
            disabled={!hasItems}
            onClick={onClearSheet}
            className="px-3 py-1.5 rounded-lg border border-zinc-800 bg-[#121215] text-zinc-300 hover:bg-rose-500/10 hover:border-rose-500/40 hover:text-rose-300 disabled:opacity-35 disabled:pointer-events-none text-[11px] font-medium inline-flex items-center gap-1 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear</span>
          </button>
        </div>

        {customerGroups.length > 0 ? (
          <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
            {customerGroups.map((group) => {
              const multiPhotos = group.items.length > 1;
              return (
                <div
                  key={group.customerId}
                  className={`rounded-lg border p-2 space-y-1.5 ${
                    group.hasOverflow
                      ? 'bg-rose-950/20 border-rose-500/40'
                      : 'bg-[#121215] border-zinc-800'
                  }`}
                >
                  {/* Customer Group Header */}
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: group.badgeColor }}
                      />
                      <span className="text-[11px] font-semibold text-zinc-200 truncate">
                        {group.label}
                      </span>
                      {multiPhotos && (
                        <span className="text-[10px] text-zinc-400 font-mono">
                          ({group.items.length} photos)
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11px] font-mono tabular-nums font-bold text-emerald-400">
                        ₱{group.subtotal}
                      </span>
                      <button
                        type="button"
                        onClick={() => onAddSameCustomerPhoto(group.customerId)}
                        title={`Add another photo/pose to ${group.label}`}
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-zinc-800/90 hover:bg-zinc-700 text-[10px] font-medium text-zinc-300 hover:text-zinc-100 transition-colors"
                      >
                        <Plus className="w-2.5 h-2.5" />
                        <span>Photo</span>
                      </button>
                    </div>
                  </div>

                  {/* Photos inside Customer Group */}
                  <div className="space-y-1">
                    {group.items.map((entry) => {
                      const isSelected = entry.id === activeItemId;
                      const itemTitle = multiPhotos
                        ? `Photo ${entry.photoIndex} — ${entry.pkg.name}`
                        : entry.pkg.name;
                      const removeLabel = multiPhotos
                        ? `${group.label} Photo ${entry.photoIndex}`
                        : group.label;

                      return (
                        <div
                          key={entry.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => onSelectSheetItem(entry.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              onSelectSheetItem(entry.id);
                            }
                          }}
                          className={`flex items-center justify-between gap-2 p-1.5 rounded-md border cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-blue-500/12 border-blue-500/70 ring-1 ring-blue-500/30'
                              : !entry.fits
                              ? 'bg-rose-500/10 border-rose-500/40 hover:border-rose-400/70'
                              : 'bg-[#17171c] border-zinc-800/80 hover:border-zinc-700'
                          }`}
                          title="Click to edit this photo's crop, name tag, or package"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <img
                              src={entry.thumbUrl}
                              alt={removeLabel}
                              className="w-8 h-8 rounded object-cover border border-zinc-700 shrink-0 bg-white"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-xs font-semibold text-zinc-100 truncate">
                                  {itemTitle}
                                </span>
                                {isSelected && (
                                  <span className="text-[9px] uppercase tracking-wide font-bold px-1 py-0.2 rounded bg-blue-600 text-white shrink-0">
                                    Editing
                                  </span>
                                )}
                                {!entry.fits && (
                                  <span className="text-[9px] uppercase tracking-wide font-bold px-1 py-0.2 rounded bg-rose-500/25 border border-rose-500/50 text-rose-200 shrink-0">
                                    +{entry.overflowCount} overflow
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-zinc-400 truncate">
                                {entry.pkg.summary}
                                {entry.nameTagEnabled ? ' • Name Tag' : ''}
                                {multiPhotos ? ` • ₱${entry.pkg.price}` : ''}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRemoveSheetItem(entry.id, removeLabel);
                            }}
                            title={`Remove ${removeLabel}`}
                            aria-label={`Remove ${removeLabel}`}
                            className="p-1 rounded text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-[11px] text-zinc-500 leading-snug">
            Upload ID photos to automatically pack multiple poses or customers onto one {paperName}{' '}
            sheet and minimize paper waste. Click any item to edit its crop or package.
          </p>
        )}
      </div>
    </div>
  );
}

export default memo(PrintStep2Packages);
