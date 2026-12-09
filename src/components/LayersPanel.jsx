import React, { memo, useState } from 'react';
import {
  Layers,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  ChevronUp,
  ChevronDown,
  X,
  Sparkles,
  User,
  Shirt,
  Palette,
  Sliders,
  RotateCcw,
  Trash2,
  GripVertical,
} from 'lucide-react';

function LayersPanel({
  isOpen,
  onClose,
  layerOrder,
  layerSettings,
  activeLayerId,
  onSelectLayer,
  onToggleVisible,
  onOpacityChange,
  onToggleLock,
  onMoveLayer,
  onReorderLayer,
  onResetLayers,
  hasPhoto,
  customerImgSrc,
  isCutout,
  customerMasked,
  hasAttire,
  attireName,
  attireImgSrc,
  attireMasked,
  hasRetouch,
  bgColor,
  isBgTransparent,
  onOpenManualTools,
  onResetLayerMask,
  onRemoveAttire,
  onClearRetouch,
  onGoToBackdrop,
}) {
  const [draggedId, setDraggedId] = useState(null);
  const [dragOverId, setDragOverId] = useState(null);

  if (!isOpen) return null;

  // Build visible layer descriptors in Photoshop order: Top -> Bottom
  const movableExisting = [...layerOrder]
    .filter((id) => id !== 'background')
    .filter((id) => {
      if (id === 'retouch') return hasRetouch;
      if (id === 'attire') return hasAttire;
      if (id === 'customer') return hasPhoto;
      return false;
    })
    .reverse();

  const displayedLayerIds = [...movableExisting, 'background'];
  const effectiveActiveId = displayedLayerIds.includes(activeLayerId)
    ? activeLayerId
    : displayedLayerIds[0];
  const activeCfg = layerSettings?.[effectiveActiveId] || {
    visible: true,
    opacity: 100,
    locked: false,
  };

  const getLayerMeta = (id) => {
    if (id === 'retouch') {
      return {
        title: 'AI Retouch Patch',
        subtitle: 'Spot Heal / Fill',
        canMove: true,
        canLock: true,
      };
    }
    if (id === 'attire') {
      const cfg = layerSettings?.attire || {};
      const hasPolish =
        (cfg.sharpen || 0) > 0 || (cfg.edgeSmooth || 0) > 0 || (cfg.edgeTrim || 0) > 0;
      const tags = ['Suit'];
      if (attireMasked) tags.push('Masked');
      if (hasPolish) tags.push('Edge');
      return {
        title: attireName || 'Formal Attire',
        subtitle: tags.join(' • '),
        canMove: true,
        canLock: true,
      };
    }
    if (id === 'customer') {
      const cfg = layerSettings?.customer || {};
      const hasPolish =
        (cfg.sharpen || 0) > 0 || (cfg.edgeSmooth || 0) > 0 || (cfg.edgeTrim || 0) > 0;
      const tags = [isCutout ? 'Cutout' : 'Original'];
      if (customerMasked) tags.push('Masked');
      if (hasPolish) tags.push('Edge');
      return {
        title: 'Customer Photo',
        subtitle: tags.join(' • '),
        canMove: true,
        canLock: true,
      };
    }
    return {
      title: 'Background',
      subtitle: isBgTransparent ? 'Transparent' : (bgColor || '#FFFFFF').toUpperCase(),
      canMove: false,
      canLock: false,
    };
  };

  const renderThumb = (id) => {
    if (id === 'background') {
      return (
        <div
          className={`w-9 h-9 rounded border border-zinc-700 shrink-0 flex items-center justify-center overflow-hidden ${
            isBgTransparent ? 'bg-checkerboard' : ''
          }`}
          style={isBgTransparent ? undefined : { backgroundColor: bgColor || '#FFFFFF' }}
        >
          {isBgTransparent && <Palette className="w-3.5 h-3.5 text-zinc-400" />}
        </div>
      );
    }
    if (id === 'customer') {
      return (
        <div className="w-9 h-9 rounded border border-zinc-700 bg-checkerboard shrink-0 overflow-hidden flex items-center justify-center">
          {customerImgSrc ? (
            <img
              src={customerImgSrc}
              alt="Customer"
              className="w-full h-full object-cover"
              draggable={false}
            />
          ) : (
            <User className="w-4 h-4 text-zinc-400" />
          )}
        </div>
      );
    }
    if (id === 'attire') {
      return (
        <div className="w-9 h-9 rounded border border-zinc-700 bg-checkerboard shrink-0 overflow-hidden flex items-center justify-center p-0.5">
          {attireImgSrc ? (
            <img
              src={attireImgSrc}
              alt="Attire"
              className="max-w-full max-h-full object-contain"
              draggable={false}
            />
          ) : (
            <Shirt className="w-4 h-4 text-zinc-400" />
          )}
        </div>
      );
    }
    return (
      <div className="w-9 h-9 rounded border border-fuchsia-500/40 bg-fuchsia-500/15 shrink-0 flex items-center justify-center text-fuchsia-300">
        <Sparkles className="w-4 h-4" />
      </div>
    );
  };

  const activeMeta = getLayerMeta(effectiveActiveId);

  return (
    <aside className="w-full lg:w-[258px] xl:w-[274px] shrink-0 bg-[#121215] border-t lg:border-t-0 lg:border-l border-zinc-800/90 flex flex-col max-h-[38vh] lg:max-h-none lg:h-full overflow-hidden">
      {/* Panel Header */}
      <div className="px-3 py-2.5 border-b border-zinc-800/90 bg-[#0e0e11] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <Layers className="w-3.5 h-3.5 text-blue-400 shrink-0" />
          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-200 truncate">
            Layers
          </span>
          <span className="text-[10px] font-mono text-zinc-500">
            ({displayedLayerIds.length})
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onResetLayers}
            title="Reset layer visibility, opacity, locks, and stacking order"
            className="p-1 rounded text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Hide Layers panel"
            aria-label="Hide Layers panel"
            className="p-1 rounded text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Active Layer Opacity Header (Photoshop-style) */}
      <div className="px-3 py-2.5 border-b border-zinc-800/80 bg-[#151519] space-y-1.5 shrink-0">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="text-zinc-400 truncate">
            Opacity <span className="text-zinc-200 font-medium">({activeMeta.title})</span>
          </span>
          <span className="font-mono tabular-nums text-zinc-200 font-semibold shrink-0">
            {activeCfg.opacity ?? 100}%
          </span>
        </div>
        <input
          type="range"
          min="0"
          max="100"
          step="1"
          value={activeCfg.opacity ?? 100}
          onChange={(e) => onOpacityChange(effectiveActiveId, Number(e.target.value))}
          className="w-full"
        />
      </div>

      {/* Layer Stack List (Top -> Bottom) */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
        {displayedLayerIds.map((id) => {
          const meta = getLayerMeta(id);
          const cfg = layerSettings?.[id] || { visible: true, opacity: 100, locked: false };
          const isSelected = effectiveActiveId === id;
          const movableIdx = movableExisting.indexOf(id);
          const canMoveUp = meta.canMove && movableIdx > 0;
          const canMoveDown = meta.canMove && movableIdx >= 0 && movableIdx < movableExisting.length - 1;
          const isDragTarget = dragOverId === id && draggedId && draggedId !== id && meta.canMove;

          return (
            <div
              key={id}
              role="button"
              tabIndex={0}
              draggable={meta.canMove}
              onClick={() => onSelectLayer(id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectLayer(id);
                }
              }}
              onDragStart={(e) => {
                if (!meta.canMove) return;
                setDraggedId(id);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', id);
              }}
              onDragOver={(e) => {
                if (!meta.canMove || !draggedId || draggedId === id) return;
                e.preventDefault();
                setDragOverId(id);
              }}
              onDragLeave={() => {
                if (dragOverId === id) setDragOverId(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (meta.canMove && draggedId && draggedId !== id) {
                  onReorderLayer(draggedId, id);
                }
                setDraggedId(null);
                setDragOverId(null);
              }}
              onDragEnd={() => {
                setDraggedId(null);
                setDragOverId(null);
              }}
              className={`group rounded-lg border px-2 py-2 flex items-center gap-2 transition-colors select-none cursor-pointer ${
                isDragTarget
                  ? 'border-blue-400 bg-blue-500/20'
                  : isSelected
                  ? 'border-blue-500/80 bg-blue-500/12 ring-1 ring-blue-500/25'
                  : 'border-zinc-800/90 bg-[#17171c] hover:border-zinc-700'
              } ${!cfg.visible ? 'opacity-55' : ''}`}
            >
              {/* Visibility Eye */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleVisible(id);
                }}
                title={cfg.visible ? `Hide ${meta.title}` : `Show ${meta.title}`}
                aria-label={cfg.visible ? `Hide ${meta.title}` : `Show ${meta.title}`}
                className={`p-1 rounded transition-colors shrink-0 ${
                  cfg.visible
                    ? 'text-zinc-300 hover:text-white hover:bg-zinc-800'
                    : 'text-zinc-600 hover:text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                {cfg.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              </button>

              {/* Layer Thumbnail */}
              {renderThumb(id)}

              {/* Title + Subtitle */}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1 min-w-0">
                  <span className="text-xs font-semibold text-zinc-100 truncate">
                    {meta.title}
                  </span>
                  {cfg.opacity < 100 && (
                    <span className="text-[10px] font-mono text-amber-300 shrink-0">
                      {cfg.opacity}%
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-zinc-400 truncate flex items-center gap-1">
                  {meta.canMove && (
                    <GripVertical className="w-2.5 h-2.5 text-zinc-600 shrink-0" />
                  )}
                  <span className="truncate">{meta.subtitle}</span>
                </div>
              </div>

              {/* Lock + Up/Down controls */}
              <div className="flex items-center gap-0.5 shrink-0">
                {meta.canLock ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleLock(id);
                    }}
                    title={
                      cfg.locked
                        ? `Unlock ${meta.title}`
                        : `Lock ${meta.title} (prevents accidental dragging)`
                    }
                    aria-label={cfg.locked ? `Unlock ${meta.title}` : `Lock ${meta.title}`}
                    className={`p-1 rounded transition-colors ${
                      cfg.locked
                        ? 'text-amber-400 bg-amber-500/15 hover:bg-amber-500/25'
                        : 'text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800'
                    }`}
                  >
                    {cfg.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                  </button>
                ) : (
                  <span
                    title="Background stays at bottom of stack"
                    className="p-1 text-zinc-600"
                  >
                    <Lock className="w-3 h-3" />
                  </span>
                )}

                {meta.canMove && (
                  <div className="flex flex-col">
                    <button
                      type="button"
                      disabled={!canMoveUp}
                      onClick={(e) => {
                        e.stopPropagation();
                        onMoveLayer(id, 'up');
                      }}
                      title="Move layer up (in front)"
                      aria-label={`Move ${meta.title} up`}
                      className="p-0.5 rounded text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 disabled:opacity-25 disabled:pointer-events-none transition-colors"
                    >
                      <ChevronUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={!canMoveDown}
                      onClick={(e) => {
                        e.stopPropagation();
                        onMoveLayer(id, 'down');
                      }}
                      title="Move layer down (behind)"
                      aria-label={`Move ${meta.title} down`}
                      className="p-0.5 rounded text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 disabled:opacity-25 disabled:pointer-events-none transition-colors"
                    >
                      <ChevronDown className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {!hasPhoto && (
          <p className="text-[11px] text-zinc-500 px-1.5 pt-2 leading-relaxed">
            Upload a customer photo to unlock Customer, Suit, and AI Retouch layers.
          </p>
        )}
      </div>

      {/* Selected Layer Quick Actions Footer */}
      <div className="p-2.5 border-t border-zinc-800/90 bg-[#101013] space-y-2 shrink-0">
        <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
          <span className="truncate">Layer Actions • {activeMeta.title}</span>
        </div>

        {effectiveActiveId === 'customer' && hasPhoto && (
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onOpenManualTools?.('customer')}
              className="py-1.5 px-2 rounded bg-[#18181c] hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-[11px] font-medium flex items-center justify-center gap-1 transition-colors"
              title="Open Touch-Up Brush & Edge Polish for Customer Photo"
            >
              <Sliders className="w-3 h-3 text-blue-400 shrink-0" />
              <span className="truncate">Brush &amp; Edge</span>
            </button>
            <button
              type="button"
              onClick={() => onResetLayerMask('customer')}
              className="py-1.5 px-2 rounded bg-[#18181c] hover:bg-rose-500/10 border border-zinc-800 hover:border-rose-500/40 text-zinc-300 hover:text-rose-300 text-[11px] font-medium flex items-center justify-center gap-1 transition-colors"
              title="Reset Customer layer mask"
            >
              <RotateCcw className="w-3 h-3 shrink-0" />
              <span className="truncate">Reset Mask</span>
            </button>
          </div>
        )}

        {effectiveActiveId === 'attire' && hasAttire && (
          <div className="grid grid-cols-3 gap-1">
            <button
              type="button"
              onClick={() => onOpenManualTools?.('attire')}
              className="py-1.5 px-1.5 rounded bg-[#18181c] hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-[10px] font-medium flex items-center justify-center gap-1 transition-colors"
              title="Open Touch-Up Brush & Edge Polish for Formal Attire"
            >
              <Sliders className="w-3 h-3 text-blue-400 shrink-0" />
              <span>Polish</span>
            </button>
            <button
              type="button"
              onClick={() => onResetLayerMask('attire')}
              className="py-1.5 px-1.5 rounded bg-[#18181c] hover:bg-zinc-800 border border-zinc-800 text-zinc-300 text-[10px] font-medium flex items-center justify-center gap-1 transition-colors"
              title="Reset Suit mask"
            >
              <RotateCcw className="w-3 h-3 shrink-0" />
              <span>Mask</span>
            </button>
            <button
              type="button"
              onClick={onRemoveAttire}
              className="py-1.5 px-1.5 rounded bg-[#18181c] hover:bg-rose-500/10 border border-zinc-800 hover:border-rose-500/40 text-zinc-300 hover:text-rose-300 text-[10px] font-medium flex items-center justify-center gap-1 transition-colors"
              title="Remove suit overlay from photo"
            >
              <Trash2 className="w-3 h-3 shrink-0" />
              <span>Remove</span>
            </button>
          </div>
        )}

        {effectiveActiveId === 'retouch' && hasRetouch && (
          <button
            type="button"
            onClick={onClearRetouch}
            className="w-full py-1.5 px-2.5 rounded bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/35 text-rose-300 text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors"
          >
            <Trash2 className="w-3 h-3" />
            <span>Clear Retouch Patches</span>
          </button>
        )}

        {effectiveActiveId === 'background' && (
          <button
            type="button"
            onClick={onGoToBackdrop}
            className="w-full py-1.5 px-2.5 rounded bg-[#18181c] hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors"
          >
            <Palette className="w-3 h-3 text-blue-400" />
            <span>Edit Backdrop Color</span>
          </button>
        )}
      </div>
    </aside>
  );
}

export default memo(LayersPanel);
