import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Image as ImageIcon,
  LayoutGrid,
  Printer,
  Check,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import PrintStep1Photo from './PrintStep1Photo';
import PrintStep2Packages from './PrintStep2Packages';
import PrintStep3Export from './PrintStep3Export';
import PrintLiveStage from './PrintLiveStage';
import { renderCleanSheetCanvas } from '../../utils/printSheetEngine';
import {
  DRIVER_DEFAULT_OPTION,
  canvasToPngDataUrlAsync,
  fetchLocalPrinters,
  getMediaLabel,
  getQualityLabel,
  loadDirectPrintPrefs,
  openPrinterPreferences,
  resolvePrinterSettings,
  saveDirectPrintPrefs,
  sendDirectPrintJob,
} from '../../utils/directPrintClient';

const PRINT_STEPS = [
  { id: 1, label: 'Photo', icon: ImageIcon },
  { id: 2, label: 'Package', icon: LayoutGrid },
  { id: 3, label: 'Print', icon: Printer },
];

function PrintStudio({
  activePrintStep,
  onPrintStepChange,
  activeItem,
  uploadTarget,
  nextCustomerNum,
  currentImage,
  currentSource,
  crop,
  nameTagEnabled,
  nameTagText,
  paperSize,
  packages,
  selectedPkgId,
  selectedPkg,
  customPkg,
  customQty,
  customUnitRates,
  customPrice,
  pricesCustomized,
  sheetItems,
  activeItemId,
  showPreviewLabels,
  sheetData,
  todayRevenue,
  todaySheetsCount,
  autoLogSales,
  hasPrepPhoto,
  onUploadFile,
  onLoadSample,
  onResetCrop,
  onRemoveImage,
  onCropChange,
  onNameTagEnabledChange,
  onNameTagTextChange,
  onPaperSizeChange,
  onTogglePreviewLabels,
  onSelectPkg,
  onCustomQtyChange,
  onCustomPriceChange,
  onOpenSettings,
  onSelectSheetItem,
  onAddNextCustomer,
  onAddSameCustomerPhoto,
  onCancelAddPhoto,
  onRemoveSheetItem,
  onClearSheet,
  onPrintNow,
  onLogDirectPrintSale,
  onNotify,
  onDownloadPng,
  onDownloadPdf,
  onOpenSalesLog,
  onGoToPrep,
  onPrepNextCustomer,
}) {
  const [directPrintStatus, setDirectPrintStatus] = useState({
    loading: true,
    supported: false,
    spoolerRunning: false,
    error: '',
    printers: [],
  });
  const [printerPrefs, setPrinterPrefs] = useState(() => loadDirectPrintPrefs());
  const [selectedPrinterName, setSelectedPrinterName] = useState('');
  const [mediaTypeId, setMediaTypeId] = useState(DRIVER_DEFAULT_OPTION);
  const [mediaTypeNs, setMediaTypeNs] = useState('');
  const [qualityId, setQualityId] = useState(DRIVER_DEFAULT_OPTION);
  const [qualityNs, setQualityNs] = useState('');
  const [copies, setCopies] = useState(1);
  const [directPrintBusy, setDirectPrintBusy] = useState(false);
  const [directPrintFeedback, setDirectPrintFeedback] = useState(null);

  const directPrintBusyRef = useRef(false);
  const printerPrefsRef = useRef(printerPrefs);
  printerPrefsRef.current = printerPrefs;

  const refreshPrinters = useCallback(async ({ showNotice = false } = {}) => {
    setDirectPrintStatus((prev) => ({ ...prev, loading: true, error: '' }));
    const data = await fetchLocalPrinters();
    const printers = Array.isArray(data?.printers) ? data.printers : [];
    setDirectPrintStatus({
      loading: false,
      supported: Boolean(data?.supported),
      spoolerRunning: Boolean(data?.spoolerRunning),
      error: data?.error || '',
      printers,
    });

    const resolved = resolvePrinterSettings(printers, printerPrefsRef.current);
    setSelectedPrinterName(resolved.printerName);
    setMediaTypeId(resolved.mediaTypeId);
    setMediaTypeNs(resolved.mediaTypeNs);
    setQualityId(resolved.qualityId);
    setQualityNs(resolved.qualityNs);

    if (showNotice && onNotify) {
      if (printers.length > 0) {
        onNotify(`Found ${printers.length} Windows printer${printers.length === 1 ? '' : 's'}.`);
      } else if (data?.error) {
        onNotify(data.error);
      } else {
        onNotify('No Windows printers detected.');
      }
    }
  }, [onNotify]);

  useEffect(() => {
    refreshPrinters();
  }, [refreshPrinters]);

  const selectedPrinter = useMemo(
    () => directPrintStatus.printers.find((p) => p.name === selectedPrinterName) || null,
    [directPrintStatus.printers, selectedPrinterName]
  );

  const persistSelection = useCallback((nextPrinterName, nextMediaId, nextMediaNs, nextQualityId, nextQualityNs) => {
    setPrinterPrefs((prev) => {
      const next = {
        printerName: nextPrinterName,
        byPrinter: {
          ...(prev.byPrinter || {}),
          ...(nextPrinterName
            ? {
                [nextPrinterName]: {
                  mediaTypeId: nextMediaId,
                  mediaTypeNs: nextMediaNs,
                  qualityId: nextQualityId,
                  qualityNs: nextQualityNs,
                },
              }
            : {}),
        },
      };
      saveDirectPrintPrefs(next);
      return next;
    });
  }, []);

  const handleSelectPrinter = useCallback(
    (name) => {
      setDirectPrintFeedback(null);
      const nextPrefs = { ...printerPrefsRef.current, printerName: name };
      const resolved = resolvePrinterSettings(directPrintStatus.printers, nextPrefs);
      setSelectedPrinterName(resolved.printerName);
      setMediaTypeId(resolved.mediaTypeId);
      setMediaTypeNs(resolved.mediaTypeNs);
      setQualityId(resolved.qualityId);
      setQualityNs(resolved.qualityNs);
      persistSelection(
        resolved.printerName,
        resolved.mediaTypeId,
        resolved.mediaTypeNs,
        resolved.qualityId,
        resolved.qualityNs
      );
    },
    [directPrintStatus.printers, persistSelection]
  );

  const handleSelectMediaType = useCallback(
    (nextId) => {
      setDirectPrintFeedback(null);
      const opt = (selectedPrinter?.mediaTypes || []).find((m) => m.id === nextId);
      const nextNs = nextId === DRIVER_DEFAULT_OPTION ? '' : opt?.ns || '';
      setMediaTypeId(nextId);
      setMediaTypeNs(nextNs);
      persistSelection(selectedPrinterName, nextId, nextNs, qualityId, qualityNs);
    },
    [selectedPrinter, selectedPrinterName, qualityId, qualityNs, persistSelection]
  );

  const handleSelectQuality = useCallback(
    (nextId) => {
      setDirectPrintFeedback(null);
      const opt = (selectedPrinter?.qualities || []).find((q) => q.id === nextId);
      const nextNs = nextId === DRIVER_DEFAULT_OPTION ? '' : opt?.ns || '';
      setQualityId(nextId);
      setQualityNs(nextNs);
      persistSelection(selectedPrinterName, mediaTypeId, mediaTypeNs, nextId, nextNs);
    },
    [selectedPrinter, selectedPrinterName, mediaTypeId, mediaTypeNs, persistSelection]
  );

  const handleCopiesChange = useCallback((nextVal) => {
    const clamped = Math.max(1, Math.min(20, Math.round(Number(nextVal) || 1)));
    setCopies(clamped);
  }, []);

  const handleOpenDriverPreferences = useCallback(async () => {
    if (!selectedPrinterName) return;
    try {
      const res = await openPrinterPreferences(selectedPrinterName);
      if (res?.ok) {
        onNotify?.(`Opened ${selectedPrinterName} Printing Preferences on Windows.`);
      } else {
        onNotify?.(res?.error || 'Could not open Printing Preferences.');
      }
    } catch (err) {
      onNotify?.(err?.message || 'Could not open Printing Preferences.');
    }
  }, [selectedPrinterName, onNotify]);

  const directPrintReady = Boolean(
    directPrintStatus.supported &&
      directPrintStatus.spoolerRunning &&
      selectedPrinter &&
      selectedPrinterName
  );

  const handleDirectPrintNow = useCallback(async () => {
    if (!directPrintReady) {
      onPrintNow();
      return;
    }
    if (sheetData.totalPhotos === 0) return;
    if (sheetData.hasOverflow) {
      onNotify?.(
        `Sheet overflows ${sheetData.pm.name} by ${sheetData.overflowPhotos} photo(s). Switch paper or reduce quantities first.`
      );
      return;
    }
    if (directPrintBusyRef.current) return;

    directPrintBusyRef.current = true;
    setDirectPrintBusy(true);
    setDirectPrintFeedback(null);

    try {
      const cleanCanvas = renderCleanSheetCanvas(sheetData);
      const pngDataUrl = await canvasToPngDataUrlAsync(cleanCanvas);
      const mediaLbl = getMediaLabel(selectedPrinter, mediaTypeId);
      const qualLbl = getQualityLabel(selectedPrinter, qualityId);

      const res = await sendDirectPrintJob({
        printerName: selectedPrinterName,
        pngDataUrl,
        paperId: sheetData.pm.id,
        widthMm: sheetData.pm.wMm,
        heightMm: sheetData.pm.hMm,
        mediaTypeId,
        mediaTypeNs,
        qualityId,
        qualityNs,
        copies,
        borderless: false,
        jobName: `PH ID Studio - ${sheetData.pm.name} (${sheetData.totalPhotos} IDs)`,
      });

      if (autoLogSales && onLogDirectPrintSale) {
        onLogDirectPrintSale(sheetData, copies);
      }

      const summary = `Sent ${copies}× ${sheetData.pm.name} to ${selectedPrinterName} (${mediaLbl} • ${qualLbl})`;
      setDirectPrintFeedback({
        tone: 'success',
        message: summary,
        confirmedMedia: res?.confirmedMedia || '',
        confirmedQuality: res?.confirmedQuality || '',
      });
      onNotify?.(summary);
    } catch (err) {
      const msg = err?.message || 'Direct print failed. You can still use Browser Print.';
      setDirectPrintFeedback({ tone: 'error', message: msg });
      onNotify?.(msg);
    } finally {
      directPrintBusyRef.current = false;
      setDirectPrintBusy(false);
    }
  }, [
    directPrintReady,
    onPrintNow,
    sheetData,
    selectedPrinter,
    selectedPrinterName,
    mediaTypeId,
    mediaTypeNs,
    qualityId,
    qualityNs,
    copies,
    autoLogSales,
    onLogDirectPrintSale,
    onNotify,
  ]);

  const handleRefreshPrintersClick = useCallback(
    () => refreshPrinters({ showNotice: true }),
    [refreshPrinters]
  );

  const directPrintProps = useMemo(
    () => ({
      ...directPrintStatus,
      ready: directPrintReady,
      selectedPrinter,
      selectedPrinterName,
      mediaTypeId,
      qualityId,
      copies,
      printing: directPrintBusy,
      feedback: directPrintFeedback,
    }),
    [
      directPrintStatus,
      directPrintReady,
      selectedPrinter,
      selectedPrinterName,
      mediaTypeId,
      qualityId,
      copies,
      directPrintBusy,
      directPrintFeedback,
    ]
  );

  const activeCustomerId = activeItem?.customerId;
  const handleAddSameCustomerPhoto = useCallback(
    () => onAddSameCustomerPhoto(activeCustomerId),
    [onAddSameCustomerPhoto, activeCustomerId]
  );
  const handleGoToPackages = useCallback(
    () => onPrintStepChange(2),
    [onPrintStepChange]
  );
  const handleStageUploadFile = useCallback(
    (file) => onUploadFile(file, { replaceActive: false }),
    [onUploadFile]
  );

  const isCompleted = (stepId) => {
    if (stepId === 1) return sheetItems.length > 0;
    if (stepId === 2) return sheetItems.length > 0 && !sheetData.hasOverflow && sheetData.totalPhotos > 0;
    return false;
  };

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
      {/* Left Inspector Sidebar (matches StepSidebar) */}
      <aside className="w-full lg:w-[368px] xl:w-[388px] shrink-0 bg-[#121215] border-b lg:border-b-0 lg:border-r border-zinc-800/90 flex flex-col max-h-[54vh] lg:max-h-none lg:h-full overflow-hidden">
        {/* 3-Step Segmented Navigation */}
        <nav className="grid grid-cols-3 border-b border-zinc-800/90 bg-[#0e0e11] p-1.5 gap-1 shrink-0">
          {PRINT_STEPS.map((step) => {
            const Icon = step.icon;
            const active = activePrintStep === step.id;
            const done = isCompleted(step.id);

            return (
              <button
                key={step.id}
                type="button"
                onClick={() => onPrintStepChange(step.id)}
                className={`flex flex-col items-center justify-center py-2 px-1 rounded-md text-[11px] font-medium border transition-colors relative ${
                  active
                    ? 'bg-[#222229] text-zinc-100 border-zinc-700/80 shadow-sm'
                    : 'text-zinc-400 border-transparent hover:text-zinc-200 hover:bg-[#18181c]'
                }`}
              >
                <div className="relative">
                  <Icon className={`w-3.5 h-3.5 mb-1 ${active ? 'text-blue-400' : ''}`} />
                  {done && !active && (
                    <span className="absolute -top-1 -right-2 w-3 h-3 rounded-full bg-emerald-500 text-zinc-950 flex items-center justify-center">
                      <Check className="w-2 h-2 stroke-[3]" />
                    </span>
                  )}
                </div>
                <span className="truncate max-w-full">
                  {step.id}. {step.label}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Scrollable Step Content */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
          {activePrintStep === 1 && (
            <PrintStep1Photo
              activeItem={activeItem}
              uploadTarget={uploadTarget}
              nextCustomerNum={nextCustomerNum}
              sheetItemsCount={sheetItems.length}
              currentImage={currentImage}
              currentSource={currentSource}
              crop={crop}
              nameTagEnabled={nameTagEnabled}
              nameTagText={nameTagText}
              onUploadFile={onUploadFile}
              onLoadSample={onLoadSample}
              onResetCrop={onResetCrop}
              onRemoveImage={onRemoveImage}
              onCancelAddPhoto={onCancelAddPhoto}
              onAddSameCustomerPhoto={handleAddSameCustomerPhoto}
              onAddNextCustomer={onAddNextCustomer}
              onCropChange={onCropChange}
              onNameTagEnabledChange={onNameTagEnabledChange}
              onNameTagTextChange={onNameTagTextChange}
              onGoToPrep={onGoToPrep}
              hasPrepPhoto={hasPrepPhoto}
            />
          )}

          {activePrintStep === 2 && (
            <PrintStep2Packages
              packages={packages}
              selectedPkgId={selectedPkgId}
              selectedPkg={selectedPkg}
              customPkg={customPkg}
              customQty={customQty}
              customUnitRates={customUnitRates}
              customPrice={customPrice}
              pricesCustomized={pricesCustomized}
              activeItem={activeItem}
              activeItemId={activeItemId}
              sheetItems={sheetItems}
              sheetData={sheetData}
              paperName={sheetData.pm.name}
              onSelectPkg={onSelectPkg}
              onCustomQtyChange={onCustomQtyChange}
              onCustomPriceChange={onCustomPriceChange}
              onOpenSettings={onOpenSettings}
              onSelectSheetItem={onSelectSheetItem}
              onAddNextCustomer={onAddNextCustomer}
              onAddSameCustomerPhoto={onAddSameCustomerPhoto}
              onRemoveSheetItem={onRemoveSheetItem}
              onClearSheet={onClearSheet}
              onPrepNextCustomer={onPrepNextCustomer}
            />
          )}

          {activePrintStep === 3 && (
            <PrintStep3Export
              sheetData={sheetData}
              todayRevenue={todayRevenue}
              todaySheetsCount={todaySheetsCount}
              autoLogSales={autoLogSales}
              directPrint={directPrintProps}
              onRefreshPrinters={handleRefreshPrintersClick}
              onSelectPrinter={handleSelectPrinter}
              onSelectMediaType={handleSelectMediaType}
              onSelectQuality={handleSelectQuality}
              onCopiesChange={handleCopiesChange}
              onOpenDriverPreferences={handleOpenDriverPreferences}
              onDirectPrintNow={handleDirectPrintNow}
              onPrintNow={onPrintNow}
              onDownloadPng={onDownloadPng}
              onDownloadPdf={onDownloadPdf}
              onOpenSalesLog={onOpenSalesLog}
              onPaperSizeChange={onPaperSizeChange}
              onGoToPackages={handleGoToPackages}
            />
          )}
        </div>

        {/* Sticky Bottom Navigation Footer */}
        <div className="p-3 border-t border-zinc-800/90 bg-[#101013] flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            disabled={activePrintStep === 1}
            onClick={() => onPrintStepChange(Math.max(1, activePrintStep - 1))}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-medium bg-[#18181c] border border-zinc-800 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-35 disabled:pointer-events-none transition-colors"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Back
          </button>

          {activePrintStep < 3 ? (
            <button
              type="button"
              onClick={() => onPrintStepChange(Math.min(3, activePrintStep + 1))}
              className="flex-1 inline-flex items-center justify-center gap-1 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 transition-colors"
            >
              Next: {PRINT_STEPS[activePrintStep]?.label}
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <span className="text-xs font-mono tabular-nums text-zinc-400 font-medium px-2">
              {sheetData.pm.name} • 300 DPI
            </span>
          )}
        </div>
      </aside>

      {/* Right Live Paper Preview Stage */}
      <PrintLiveStage
        paperSize={paperSize}
        onPaperSizeChange={onPaperSizeChange}
        showPreviewLabels={showPreviewLabels}
        onTogglePreviewLabels={onTogglePreviewLabels}
        sheetData={sheetData}
        directPrinterName={directPrintReady ? selectedPrinterName : ''}
        directPrintBusy={directPrintBusy}
        onDirectPrintNow={directPrintReady ? handleDirectPrintNow : null}
        onPrintNow={onPrintNow}
        onUploadFile={handleStageUploadFile}
      />
    </div>
  );
}

export default memo(PrintStudio);
