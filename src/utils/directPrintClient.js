export const DIRECT_PRINT_STORAGE_KEY = 'ph_id_direct_print_v1';
export const DRIVER_DEFAULT_OPTION = '__driver_default__';

export function loadDirectPrintPrefs() {
  try {
    const raw = localStorage.getItem(DIRECT_PRINT_STORAGE_KEY);
    if (!raw) return { printerName: '', byPrinter: {} };
    const parsed = JSON.parse(raw);
    return {
      printerName: typeof parsed?.printerName === 'string' ? parsed.printerName : '',
      byPrinter:
        parsed?.byPrinter && typeof parsed.byPrinter === 'object' ? parsed.byPrinter : {},
    };
  } catch {
    return { printerName: '', byPrinter: {} };
  }
}

export function saveDirectPrintPrefs(prefs) {
  try {
    localStorage.setItem(DIRECT_PRINT_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore private-mode storage errors
  }
}

export function resolvePrinterSettings(printers, savedPrefs) {
  const list = Array.isArray(printers) ? printers : [];
  if (list.length === 0) {
    return {
      printerName: '',
      mediaTypeId: DRIVER_DEFAULT_OPTION,
      mediaTypeNs: '',
      qualityId: DRIVER_DEFAULT_OPTION,
      qualityNs: '',
    };
  }

  const savedName = savedPrefs?.printerName || '';
  let chosen = list.find((p) => p.name === savedName);
  if (!chosen) {
    chosen =
      list.find((p) => !p.isVirtual && p.isCanonG4770) ||
      list.find((p) => !p.isVirtual && p.isDefault) ||
      list.find((p) => !p.isVirtual) ||
      list[0];
  }

  const savedForPrinter = savedPrefs?.byPrinter?.[chosen.name] || {};
  const mediaList = Array.isArray(chosen.mediaTypes) ? chosen.mediaTypes : [];
  const qualityList = Array.isArray(chosen.qualities) ? chosen.qualities : [];

  let mediaTypeId = DRIVER_DEFAULT_OPTION;
  let mediaTypeNs = '';
  if (savedForPrinter.mediaTypeId === DRIVER_DEFAULT_OPTION) {
    mediaTypeId = DRIVER_DEFAULT_OPTION;
    mediaTypeNs = '';
  } else if (
    savedForPrinter.mediaTypeId &&
    mediaList.some((m) => m.id === savedForPrinter.mediaTypeId)
  ) {
    const matched = mediaList.find((m) => m.id === savedForPrinter.mediaTypeId);
    mediaTypeId = matched.id;
    mediaTypeNs = matched.ns || '';
  } else if (chosen.recommendedMediaId) {
    mediaTypeId = chosen.recommendedMediaId;
    mediaTypeNs = chosen.recommendedMediaNs || '';
  } else if (mediaList.length > 0) {
    const glossy = mediaList.find((m) => m.category === 'glossy' || m.category === 'photo');
    if (glossy) {
      mediaTypeId = glossy.id;
      mediaTypeNs = glossy.ns || '';
    }
  }

  let qualityId = DRIVER_DEFAULT_OPTION;
  let qualityNs = '';
  if (savedForPrinter.qualityId === DRIVER_DEFAULT_OPTION) {
    qualityId = DRIVER_DEFAULT_OPTION;
    qualityNs = '';
  } else if (
    savedForPrinter.qualityId &&
    qualityList.some((q) => q.id === savedForPrinter.qualityId)
  ) {
    const matched = qualityList.find((q) => q.id === savedForPrinter.qualityId);
    qualityId = matched.id;
    qualityNs = matched.ns || '';
  } else if (chosen.recommendedQualityId) {
    qualityId = chosen.recommendedQualityId;
    qualityNs = chosen.recommendedQualityNs || '';
  }

  return {
    printerName: chosen.name,
    mediaTypeId,
    mediaTypeNs,
    qualityId,
    qualityNs,
  };
}

export function isPlainPaperSelection(printer, mediaTypeId) {
  if (!printer || !mediaTypeId || mediaTypeId === DRIVER_DEFAULT_OPTION) return false;
  const opt = (printer.mediaTypes || []).find((m) => m.id === mediaTypeId);
  if (opt) return opt.category === 'plain';
  return /plain|bond/i.test(mediaTypeId);
}

export function getMediaLabel(printer, mediaTypeId) {
  if (!mediaTypeId || mediaTypeId === DRIVER_DEFAULT_OPTION) return 'Driver Default';
  const opt = (printer?.mediaTypes || []).find((m) => m.id === mediaTypeId);
  return opt?.label || mediaTypeId;
}

export function getQualityLabel(printer, qualityId) {
  if (!qualityId || qualityId === DRIVER_DEFAULT_OPTION) return 'Driver Default';
  const opt = (printer?.qualities || []).find((q) => q.id === qualityId);
  return opt?.label || qualityId;
}

export async function fetchLocalPrinters() {
  try {
    const res = await fetch('/api/printers', { cache: 'no-store' });
    if (!res.ok) {
      return {
        supported: false,
        spoolerRunning: false,
        printers: [],
        error: `Printer bridge unavailable (HTTP ${res.status}).`,
      };
    }
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        supported: false,
        spoolerRunning: false,
        printers: [],
        error: 'Direct Windows Printing requires running locally via Start-PH-ID-Studio.bat.',
      };
    }
    return await res.json();
  } catch {
    return {
      supported: false,
      spoolerRunning: false,
      printers: [],
      error: 'Could not reach local direct print server.',
    };
  }
}

export async function openPrinterPreferences(printerName) {
  const res = await fetch('/api/printers/preferences', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ printerName }),
  });
  return res.json();
}

export async function canvasToPngDataUrlAsync(canvas) {
  if (typeof canvas.toBlob === 'function') {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (blob) {
      return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to encode 300 DPI PNG sheet.'));
        reader.readAsDataURL(blob);
      });
    }
  }
  return canvas.toDataURL('image/png');
}

export async function sendDirectPrintJob(payload) {
  const res = await fetch('/api/print', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({ ok: false, error: 'Invalid server response.' }));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Direct print failed (HTTP ${res.status}).`);
  }
  return data;
}
