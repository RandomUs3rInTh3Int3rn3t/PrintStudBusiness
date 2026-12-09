export const PRINT_DPI = 300;
export const MM_TO_PX = PRINT_DPI / 25.4;

export const PAPER_SIZES = {
  A4: {
    id: 'A4',
    name: 'A4',
    shortLabel: '210×297 mm',
    label: '210 × 297 mm',
    wMm: 210,
    hMm: 297,
    wPx: 2480,
    hPx: 3508,
    wPt: 595.28,
    hPt: 841.89,
    marginMm: 6,
    gapMm: 2.5,
    groupGapMm: 4,
  },
  '5R': {
    id: '5R',
    name: '5R',
    shortLabel: '5×7 in',
    label: '5 × 7 in (127 × 178 mm)',
    wMm: 127,
    hMm: 177.8,
    wPx: 1500,
    hPx: 2100,
    wPt: 360.0,
    hPt: 504.0,
    marginMm: 4,
    gapMm: 2.5,
    groupGapMm: 3.5,
  },
  '4R': {
    id: '4R',
    name: '4R',
    shortLabel: '4×6 in',
    label: '4 × 6 in (102 × 152 mm)',
    wMm: 101.6,
    hMm: 152.4,
    wPx: 1200,
    hPx: 1800,
    wPt: 288.0,
    hPt: 432.0,
    marginMm: 3,
    gapMm: 2.0,
    groupGapMm: 3.0,
  },
};

export const PHOTO_SIZES = {
  '2x2': {
    id: '2x2',
    label: '2×2',
    dimLabel: '50.8 × 50.8 mm',
    inLabel: '2 × 2 in',
    w: Math.round(2.0 * PRINT_DPI), // 600 px
    h: Math.round(2.0 * PRINT_DPI), // 600 px
    maxCustom: 30,
  },
  passport: {
    id: 'passport',
    label: 'Passport',
    dimLabel: '35 × 45 mm',
    inLabel: '35 × 45 mm',
    w: Math.round(35 * MM_TO_PX), // 413 px
    h: Math.round(45 * MM_TO_PX), // 531 px
    maxCustom: 30,
  },
  '1x1': {
    id: '1x1',
    label: '1×1',
    dimLabel: '25.4 × 25.4 mm',
    inLabel: '1 × 1 in',
    w: Math.round(1.0 * PRINT_DPI), // 300 px
    h: Math.round(1.0 * PRINT_DPI), // 300 px
    maxCustom: 60,
  },
};

export const DEFAULT_PACKAGES = [
  {
    id: 'pkg1',
    name: 'Package 1',
    price: 30,
    summary: '3 pcs 2×2, 4 pcs 1×1',
    items: [
      { type: '2x2', count: 3 },
      { type: '1x1', count: 4 },
    ],
  },
  {
    id: 'pkg2',
    name: 'Package 2',
    price: 40,
    summary: '2 pcs Passport, 2 pcs 2×2, 4 pcs 1×1',
    items: [
      { type: '2x2', count: 2 },
      { type: 'passport', count: 2 },
      { type: '1x1', count: 4 },
    ],
  },
  {
    id: 'pkg3',
    name: 'Package 3',
    price: 40,
    summary: '6 pcs Passport',
    items: [{ type: 'passport', count: 6 }],
  },
  {
    id: 'pkg4',
    name: 'Package 4',
    price: 40,
    summary: '3 pcs Passport, 2 pcs 2×2, 2 pcs 1×1',
    items: [
      { type: '2x2', count: 2 },
      { type: 'passport', count: 3 },
      { type: '1x1', count: 2 },
    ],
  },
  {
    id: 'pkg5',
    name: 'Package 5',
    price: 30,
    summary: '4 pcs Passport',
    items: [{ type: 'passport', count: 4 }],
  },
  {
    id: 'pkg6',
    name: 'Package 6',
    price: 60,
    summary: '4 pcs Passport, 4 pcs 2×2, 4 pcs 1×1',
    items: [
      { type: '2x2', count: 4 },
      { type: 'passport', count: 4 },
      { type: '1x1', count: 4 },
    ],
  },
];

export const DEFAULT_PKG_PRICES = DEFAULT_PACKAGES.reduce((acc, pkg) => {
  acc[pkg.id] = pkg.price;
  return acc;
}, {});

export const DEFAULT_UNIT_RATES = {
  '2x2': 10,
  passport: 8,
  '1x1': 5,
};

export const DEFAULT_CUSTOM_QTY = {
  '2x2': 2,
  passport: 2,
  '1x1': 2,
};

export const DEFAULT_PRINT_CROP = {
  zoom: 1.0,
  panX: 0,
  panY: 0,
  fitMode: 'fit',
  brightness: 100,
  contrast: 100,
  rotate: 0,
  flipH: false,
};

export const PRICES_STORAGE_KEY = 'ph_id_print_prices_v1';
export const SALES_STORAGE_KEY = 'ph_id_print_sales_v1';
