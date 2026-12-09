import React, { memo, useCallback, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Trash2,
  Sliders,
  Eraser,
  RotateCcw,
  Move,
  Ban,
  Paintbrush,
  Sparkles,
  Scissors,
  UserCheck,
  Wand2,
  User,
  Shirt,
  Lock,
} from 'lucide-react';
import { BRUSH_MODES, DEFAULT_ATTIRE_TRANSFORM } from '../../constants/presets';
import AiQualityCard from '../AiQualityCard';

function Step3Attire({
  attireLibrary,
  attireStorageMode = 'disk',
  selectedAttireId,
  onSelectAttire,
  onAddCustomAttire,
  onDeleteCustomAttire,
  attireTransform,
  onAttireTransformChange,
  onResetAttireTransform,
  manualEditSummary,
  panelTab: controlledPanelTab,
  onPanelTabChange,
  activeLayerId = 'customer',
  layerSettings,
  onSelectLayer,
  onToggleLayerLock,
  onLayerEdgePolishChange,
  onResetLayerEdgePolish,
  brushMode,
  onBrushModeChange,
  brushSize,
  onBrushSizeChange,
  brushHardness = 50,
  onBrushHardnessChange,
  onResetLayerMask,
  onResetMasks,
  aiStatus,
  deepVisionStatus,
  smolVlmReport,
  florenceBoxes,
  florenceNotes,
  lastFixNotes,
  hasHighlight,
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
  onAiAutoFitSuitOnly,
  onAiEraseShirtOnly,
  onAiRevealHairOverSuit,
}) {
  const [localPanelTab, setLocalPanelTab] = useState('attire');
  const panelTab = controlledPanelTab ?? localPanelTab;
  const setPanelTab = onPanelTabChange || setLocalPanelTab;
  const [activeCategory, setActiveCategory] = useState('mens');
  const [customName, setCustomName] = useState('');
  const [showUploadForm, setShowUploadForm] = useState(false);
  const customFileRef = useRef(null);

  const visibleItems = useMemo(
    () => attireLibrary.filter((item) => item.category === activeCategory),
    [attireLibrary, activeCategory]
  );
  const handleToggleHighlightBrush = useCallback(
    () =>
      onBrushModeChange(
        brushMode === BRUSH_MODES.AI_HIGHLIGHT ? BRUSH_MODES.NONE : BRUSH_MODES.AI_HIGHLIGHT
      ),
    [onBrushModeChange, brushMode]
  );
  const anyBusy = aiStatus.busy || deepVisionStatus.busy;

  const isEraseActive =
    brushMode === BRUSH_MODES.ERASE ||
    brushMode === BRUSH_MODES.ERASE_CUSTOMER ||
    brushMode === BRUSH_MODES.ERASE_SUIT;
  const isManualBrushActive = isEraseActive || brushMode === BRUSH_MODES.RESTORE;

  const editableTarget = activeLayerId === 'attire' && selectedAttireId ? 'attire' : 'customer';
  const targetSettings = layerSettings?.[editableTarget] || {};
  const isTargetLocked = Boolean(targetSettings.locked);
  const targetLabel = editableTarget === 'attire' ? 'Formal Attire' : 'Customer Photo';

  const targetSharpen = targetSettings.sharpen ?? 0;
  const targetEdgeSmooth = targetSettings.edgeSmooth ?? 0;
  const targetEdgeTrim = targetSettings.edgeTrim ?? 0;
  const hasEdgePolish = targetSharpen > 0 || targetEdgeSmooth > 0 || targetEdgeTrim > 0;

  const hardnessLabel =
    brushHardness >= 80 ? 'Crisp' : brushHardness <= 25 ? 'Soft' : 'Medium';

  const hasAiIndicator =
    hasHighlight ||
    (florenceBoxes && florenceBoxes.length > 0) ||
    Boolean(smolVlmReport) ||
    brushMode === BRUSH_MODES.AI_HIGHLIGHT;

  const handleCustomUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await onAddCustomAttire({
      name: customName.trim() || file.name.replace(/\.[^.]+$/, ''),
      category: activeCategory,
      file,
    });
    setCustomName('');
    setShowUploadForm(false);
    e.target.value = '';
  };

  return (
    <div className="space-y-4">
      {/* Studio Inspector Sub-Tabs */}
      <div className="grid grid-cols-3 bg-[#0e0e11] border border-zinc-800 p-1 rounded-lg gap-1">
        <button
          type="button"
          onClick={() => setPanelTab('attire')}
          className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
            panelTab === 'attire'
              ? 'bg-[#222229] text-zinc-100 shadow-sm'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          Attire
        </button>

        <button
          type="button"
          onClick={() => setPanelTab('ai')}
          className={`py-1.5 text-xs font-medium rounded-md transition-colors inline-flex items-center justify-center gap-1.5 ${
            panelTab === 'ai'
              ? 'bg-[#222229] text-zinc-100 shadow-sm'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <span>AI Fix</span>
          {hasAiIndicator && (
            <span className="w-1.5 h-1.5 rounded-full bg-fuchsia-400 shrink-0" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setPanelTab('manual')}
          className={`py-1.5 text-xs font-medium rounded-md transition-colors inline-flex items-center justify-center gap-1.5 ${
            panelTab === 'manual'
              ? 'bg-[#222229] text-zinc-100 shadow-sm'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <span>Manual</span>
          {isManualBrushActive && (
            <span className="w-1.5 h-1.5 rounded-full bg-blue-400 shrink-0" />
          )}
        </button>
      </div>

      {/* Tab 1: Attire Selection */}
      {panelTab === 'attire' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 bg-[#18181c] border border-zinc-800 p-0.5 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveCategory('mens')}
              className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                activeCategory === 'mens'
                  ? 'bg-zinc-700/80 text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Men&apos;s Formal
            </button>
            <button
              type="button"
              onClick={() => setActiveCategory('womens')}
              className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                activeCategory === 'womens'
                  ? 'bg-zinc-700/80 text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Women&apos;s Formal
            </button>
          </div>

          {visibleItems.length > 0 ? (
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onSelectAttire(null)}
                className={`p-2 rounded-lg border flex flex-col items-center justify-center gap-1.5 h-24 transition-colors ${
                  !selectedAttireId
                    ? 'border-blue-500 bg-blue-500/10 text-zinc-100'
                    : 'border-zinc-800 bg-[#18181c] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                }`}
              >
                <Ban className="w-5 h-5 opacity-70" />
                <span className="text-[11px] font-medium">No Overlay</span>
              </button>

              {visibleItems.map((item) => {
                const active = selectedAttireId === item.id;
                return (
                  <div
                    key={item.id}
                    onClick={() => onSelectAttire(item)}
                    className={`relative group cursor-pointer p-2 rounded-lg border flex flex-col items-center justify-between h-24 transition-colors ${
                      active
                        ? 'border-blue-500 bg-blue-500/10'
                        : 'border-zinc-800 bg-[#18181c] hover:border-zinc-700'
                    }`}
                  >
                    <div className="w-full h-14 flex items-center justify-center bg-checkerboard rounded-md overflow-hidden p-1">
                      <img
                        src={item.src}
                        alt={item.name}
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                    <span className="text-[11px] font-medium text-zinc-200 truncate w-full text-center">
                      {item.name}
                    </span>

                    {item.isCustom && (
                      <button
                        type="button"
                        title="Delete custom suit"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteCustomAttire(item.id);
                        }}
                        className="absolute top-1.5 right-1.5 p-1 rounded bg-zinc-900/90 border border-zinc-700 text-rose-400 hover:bg-rose-600 hover:text-white opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-lg border border-zinc-800 bg-[#16161b] p-4 text-center space-y-2">
              <div className="text-xs font-semibold text-zinc-200">
                No {activeCategory === 'mens' ? "Men's" : "Women's"} Suits Uploaded Yet
              </div>
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                Upload your shop&apos;s own real transparent PNG suits below. Saved suits stay
                permanently in{' '}
                <span className="font-mono text-zinc-300">
                  {attireStorageMode === 'disk' ? 'public/attire/' : 'browser storage'}
                </span>{' '}
                even after closing the browser or server.
              </p>
              {selectedAttireId && (
                <button
                  type="button"
                  onClick={() => onSelectAttire(null)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 font-medium transition-colors"
                >
                  <Ban className="w-3 h-3" />
                  <span>Remove Current Overlay</span>
                </button>
              )}
            </div>
          )}

          {/* + Add Custom Suit PNG */}
          {!showUploadForm ? (
            <button
              type="button"
              onClick={() => setShowUploadForm(true)}
              className="w-full py-2.5 px-3 rounded-lg border border-dashed border-zinc-700 bg-[#16161b] hover:border-blue-500/70 hover:text-zinc-100 text-zinc-300 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
            >
              <Plus className="w-3.5 h-3.5 text-blue-400" />
              <span>Add Custom Suit PNG ({activeCategory === 'mens' ? "Men's" : "Women's"})</span>
            </button>
          ) : (
            <div className="rounded-lg border border-zinc-700 bg-[#18181c] p-3 space-y-2.5">
              <div className="text-xs font-semibold text-zinc-200">
                Save Custom Transparent PNG ({activeCategory === 'mens' ? "Men's" : "Women's"})
              </div>
              <input
                type="text"
                placeholder="Suit name (e.g. Navy Blazer, Barong)"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-md border border-zinc-700 bg-[#121215] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-blue-500"
              />
              <input
                ref={customFileRef}
                type="file"
                accept="image/png,image/webp"
                className="hidden"
                onChange={handleCustomUpload}
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => customFileRef.current?.click()}
                  className="flex-1 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors"
                >
                  Choose PNG File
                </button>
                <button
                  type="button"
                  onClick={() => setShowUploadForm(false)}
                  className="px-3 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 text-xs font-medium transition-colors"
                >
                  Cancel
                </button>
              </div>
              <p className="text-[11px] text-zinc-500 leading-snug">
                {attireStorageMode === 'disk'
                  ? 'Saved permanently inside project folder (public/attire/) — stays available even after closing tabs or restarting the server.'
                  : 'Saved locally in your browser (IndexedDB) for future customers.'}
              </p>
            </div>
          )}

          {/* 1-Click Quick Assist (Auto-Fit Suit, Auto-Hide Shirt, Auto-Hair Front) */}
          <div className="rounded-lg border border-zinc-800 bg-[#18181c] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                <Wand2 className="w-3.5 h-3.5 text-blue-400" />
                1-Click Quick Assist
              </span>
              {aiStatus.busy && (
                <span className="text-[10px] text-blue-300 truncate">{aiStatus.message}</span>
              )}
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                disabled={!selectedAttireId || anyBusy}
                onClick={onAiAutoFitSuitOnly}
                title="Automatically scale and align suit onto the customer's shoulders"
                className="py-2 px-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-[11px] font-medium disabled:opacity-35 flex flex-col items-center justify-center gap-1 transition-colors"
              >
                <UserCheck className="w-3.5 h-3.5 text-blue-400" />
                <span className="leading-tight text-center">Auto-Fit Suit</span>
              </button>

              <button
                type="button"
                disabled={anyBusy}
                onClick={onAiEraseShirtOnly}
                title="Automatically hide the customer's original collar/shirt under the suit"
                className="py-2 px-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-[11px] font-medium disabled:opacity-35 flex flex-col items-center justify-center gap-1 transition-colors"
              >
                <Scissors className="w-3.5 h-3.5 text-rose-400" />
                <span className="leading-tight text-center">Auto-Hide Shirt</span>
              </button>

              <button
                type="button"
                disabled={!selectedAttireId || anyBusy}
                onClick={onAiRevealHairOverSuit}
                title="Automatically bring long hair strands in front of suit shoulders"
                className="py-2 px-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-[11px] font-medium disabled:opacity-35 flex flex-col items-center justify-center gap-1 transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                <span className="leading-tight text-center">Auto-Hair Front</span>
              </button>
            </div>

            {aiStatus.error && (
              <p className="text-[11px] text-rose-400 font-medium">{aiStatus.error}</p>
            )}
          </div>

          {selectedAttireId && (
            <p className="text-[11px] text-zinc-500 text-center">
              Open <span className="text-zinc-300 font-medium">Manual</span> for brush touch-ups &amp;
              edge sharpening, or <span className="text-zinc-300 font-medium">AI Fix</span> for QA.
            </p>
          )}
        </div>
      )}

      {/* Tab 2: Vision AI Fix Studio */}
      {panelTab === 'ai' && (
        <AiQualityCard
          aiStatus={aiStatus}
          deepVisionStatus={deepVisionStatus}
          smolVlmReport={smolVlmReport}
          florenceBoxes={florenceBoxes}
          florenceNotes={florenceNotes}
          lastFixNotes={lastFixNotes}
          manualEditSummary={manualEditSummary}
          isHighlightBrushActive={brushMode === BRUSH_MODES.AI_HIGHLIGHT}
          hasHighlight={hasHighlight}
          brushSize={brushSize}
          onBrushSizeChange={onBrushSizeChange}
          onToggleHighlightBrush={handleToggleHighlightBrush}
          onVisionGuidedFix={onVisionGuidedFix}
          onFlorencePinpoint={onFlorencePinpoint}
          onSmolVlmVisualCheck={onSmolVlmVisualCheck}
          onGeminiVisualCheck={onGeminiVisualCheck}
          onSmolVlmApplyFixAndRecheck={onSmolVlmApplyFixAndRecheck}
          onClearSmolVlmReport={onClearSmolVlmReport}
          onClearFlorenceBoxes={onClearFlorenceBoxes}
          onUnloadDeepVision={onUnloadDeepVision}
          onDismissDeepVisionNotice={onDismissDeepVisionNotice}
          hasGeminiKey={hasGeminiKey}
          hasGenerativePatch={hasGenerativePatch}
          onClearGenerativePatch={onClearGenerativePatch}
        />
      )}

      {/* Tab 3: Manual Touch-Up, Edge Polish & Fine-Tune */}
      {panelTab === 'manual' && (
        <div className="space-y-3.5">
          {/* Active Target Layer Switcher (Synced with Layers Panel) */}
          <div className="rounded-lg border border-zinc-800 bg-[#18181c] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Editing Layer
              </span>
              <span className="text-[10px] text-zinc-500">Synced with Layers</span>
            </div>

            <div className="grid grid-cols-2 bg-[#0e0e11] border border-zinc-800 p-0.5 rounded-lg gap-0.5">
              <button
                type="button"
                onClick={() => onSelectLayer?.('customer')}
                className={`py-1.5 px-2 rounded-md text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  editableTarget === 'customer'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <User className="w-3 h-3 shrink-0" />
                <span className="truncate">Customer Photo</span>
                {layerSettings?.customer?.locked && (
                  <Lock className="w-2.5 h-2.5 text-amber-300 shrink-0" />
                )}
              </button>
              <button
                type="button"
                disabled={!selectedAttireId}
                onClick={() => onSelectLayer?.('attire')}
                className={`py-1.5 px-2 rounded-md text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-35 disabled:pointer-events-none ${
                  editableTarget === 'attire'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Shirt className="w-3 h-3 shrink-0" />
                <span className="truncate">Formal Attire</span>
                {layerSettings?.attire?.locked && (
                  <Lock className="w-2.5 h-2.5 text-amber-300 shrink-0" />
                )}
              </button>
            </div>

            {isTargetLocked && (
              <div className="rounded-md bg-amber-500/10 border border-amber-500/30 px-2.5 py-1.5 text-[11px] text-amber-200 flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 min-w-0">
                  <Lock className="w-3 h-3 text-amber-400 shrink-0" />
                  <span className="truncate">{targetLabel} is locked.</span>
                </span>
                {onToggleLayerLock && (
                  <button
                    type="button"
                    onClick={() => onToggleLayerLock(editableTarget)}
                    className="text-amber-300 hover:text-white font-semibold underline shrink-0"
                  >
                    Unlock
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Global Touch-Up Brush (Targets Active Layer) */}
          <div className="rounded-lg border border-zinc-800 bg-[#18181c] p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                <Eraser className="w-3.5 h-3.5 text-blue-400" />
                Touch-Up Brush
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    onResetLayerMask ? onResetLayerMask(editableTarget) : onResetMasks()
                  }
                  className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-zinc-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors"
                  title={`Reset mask strokes on ${targetLabel}`}
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset Mask</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => onBrushModeChange(BRUSH_MODES.NONE)}
                title="Move / Resize active layer (V)"
                className={`py-2 px-1.5 rounded-lg text-[11px] font-medium border flex flex-col items-center justify-center gap-1 transition-colors ${
                  brushMode === BRUSH_MODES.NONE
                    ? 'bg-blue-600/20 text-blue-200 border-blue-500/60'
                    : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-zinc-700'
                }`}
              >
                <Move className="w-3.5 h-3.5" />
                <span>Move (V)</span>
              </button>

              <button
                type="button"
                disabled={isTargetLocked}
                onClick={() => onBrushModeChange(BRUSH_MODES.ERASE)}
                title={`Erase pixels on ${targetLabel} (E)`}
                className={`py-2 px-1.5 rounded-lg text-[11px] font-medium border flex flex-col items-center justify-center gap-1 transition-colors disabled:opacity-35 ${
                  isEraseActive
                    ? 'bg-rose-600/20 text-rose-200 border-rose-500/60'
                    : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-zinc-700'
                }`}
              >
                <Eraser className="w-3.5 h-3.5 text-rose-400" />
                <span>Eraser (E)</span>
              </button>

              <button
                type="button"
                disabled={isTargetLocked}
                onClick={() => onBrushModeChange(BRUSH_MODES.RESTORE)}
                title={`Restore erased pixels on ${targetLabel} only (B)`}
                className={`py-2 px-1.5 rounded-lg text-[11px] font-medium border flex flex-col items-center justify-center gap-1 transition-colors disabled:opacity-35 ${
                  brushMode === BRUSH_MODES.RESTORE
                    ? 'bg-emerald-600/20 text-emerald-200 border-emerald-500/60'
                    : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-zinc-700'
                }`}
              >
                <Paintbrush className="w-3.5 h-3.5 text-emerald-400" />
                <span>Restore (B)</span>
              </button>
            </div>

            {isManualBrushActive && (
              <div className="pt-1 space-y-2.5">
                <div className="space-y-1">
                  <div className="flex justify-between text-xs text-zinc-300">
                    <span>Brush Size</span>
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

                {onBrushHardnessChange && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs text-zinc-300">
                      <span>Hardness</span>
                      <span className="font-mono tabular-nums text-zinc-300">
                        {brushHardness}% ({hardnessLabel})
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      step="5"
                      value={brushHardness}
                      onChange={(e) => onBrushHardnessChange(Number(e.target.value))}
                      className="w-full"
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Edge & Sharpness Polish (Per-Layer Non-Destructive) */}
          <div className="rounded-lg border border-zinc-800 bg-[#18181c] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5 min-w-0">
                <Sparkles className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                <span className="truncate">Edge &amp; Sharpness</span>
              </span>
              <button
                type="button"
                disabled={!hasEdgePolish}
                onClick={() => onResetLayerEdgePolish?.(editableTarget)}
                className="text-xs font-medium text-zinc-400 hover:text-zinc-100 disabled:opacity-35 disabled:pointer-events-none transition-colors shrink-0"
              >
                Reset
              </button>
            </div>

            <div className="space-y-2.5">
              <div>
                <div className="flex justify-between text-xs text-zinc-300 mb-1">
                  <span>Sharpen (Unsharp Mask)</span>
                  <span className="font-mono tabular-nums text-zinc-300">{targetSharpen}%</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="5"
                  value={targetSharpen}
                  onChange={(e) =>
                    onLayerEdgePolishChange?.(editableTarget, 'sharpen', Number(e.target.value))
                  }
                  className="w-full"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs text-zinc-300 mb-1">
                  <span>Edge Smooth (Feather)</span>
                  <span className="font-mono tabular-nums text-zinc-300">
                    {Number(targetEdgeSmooth).toFixed(1)} px
                  </span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="4"
                  step="0.2"
                  value={targetEdgeSmooth}
                  onChange={(e) =>
                    onLayerEdgePolishChange?.(editableTarget, 'edgeSmooth', Number(e.target.value))
                  }
                  className="w-full"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs text-zinc-300 mb-1">
                  <span>Edge Trim (Defringe)</span>
                  <span className="font-mono tabular-nums text-zinc-300">
                    {Number(targetEdgeTrim).toFixed(1)} px
                  </span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="3"
                  step="0.2"
                  value={targetEdgeTrim}
                  onChange={(e) =>
                    onLayerEdgePolishChange?.(editableTarget, 'edgeTrim', Number(e.target.value))
                  }
                  className="w-full"
                />
              </div>
            </div>

            <p className="text-[10px] text-zinc-500 leading-snug">
              Applies non-destructively to <strong className="text-zinc-300">{targetLabel}</strong>{' '}
              — keeps eyes &amp; suit lapels crisp while smoothing cutout edges.
            </p>
          </div>

          {/* Suit Transform Sliders */}
          {selectedAttireId && (
            <div className="rounded-lg border border-zinc-800 bg-[#18181c] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-blue-400" />
                  Suit Transform
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onResetAttireTransform
                      ? onResetAttireTransform()
                      : onAttireTransformChange(DEFAULT_ATTIRE_TRANSFORM)
                  }
                  className="text-xs font-medium text-zinc-400 hover:text-zinc-100 transition-colors"
                >
                  Reset Fit
                </button>
              </div>

              <div className="space-y-2.5">
                <div>
                  <div className="flex justify-between text-xs text-zinc-300 mb-1">
                    <span>Scale</span>
                    <span className="font-mono tabular-nums text-zinc-300">
                      {Math.round(attireTransform.scale * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0.5"
                    max="3.0"
                    step="0.01"
                    value={attireTransform.scale}
                    onChange={(e) =>
                      onAttireTransformChange({
                        ...attireTransform,
                        scale: parseFloat(e.target.value),
                      })
                    }
                    className="w-full"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs text-zinc-300 mb-1">
                    <span>Move X</span>
                    <span className="font-mono tabular-nums text-zinc-300">
                      {Math.round(attireTransform.x)} px
                    </span>
                  </div>
                  <input
                    type="range"
                    min="-450"
                    max="450"
                    step="2"
                    value={attireTransform.x}
                    onChange={(e) =>
                      onAttireTransformChange({
                        ...attireTransform,
                        x: Number(e.target.value),
                      })
                    }
                    className="w-full"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs text-zinc-300 mb-1">
                    <span>Move Y</span>
                    <span className="font-mono tabular-nums text-zinc-300">
                      {Math.round(attireTransform.y)} px
                    </span>
                  </div>
                  <input
                    type="range"
                    min="-200"
                    max="750"
                    step="2"
                    value={attireTransform.y}
                    onChange={(e) =>
                      onAttireTransformChange({
                        ...attireTransform,
                        y: Number(e.target.value),
                      })
                    }
                    className="w-full"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs text-zinc-300 mb-1">
                    <span>Rotation</span>
                    <span className="font-mono tabular-nums text-zinc-300">
                      {attireTransform.rotation.toFixed(1)}°
                    </span>
                  </div>
                  <input
                    type="range"
                    min="-15"
                    max="15"
                    step="0.5"
                    value={attireTransform.rotation}
                    onChange={(e) =>
                      onAttireTransformChange({
                        ...attireTransform,
                        rotation: parseFloat(e.target.value),
                      })
                    }
                    className="w-full"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs text-zinc-300 mb-1">
                    <span>Brightness</span>
                    <span className="font-mono tabular-nums text-zinc-300">
                      {attireTransform.brightness}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="60"
                    max="140"
                    step="1"
                    value={attireTransform.brightness}
                    onChange={(e) =>
                      onAttireTransformChange({
                        ...attireTransform,
                        brightness: Number(e.target.value),
                      })
                    }
                    className="w-full"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default memo(Step3Attire);
