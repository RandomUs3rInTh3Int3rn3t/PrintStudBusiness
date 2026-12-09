export const PH_BG_SWATCHES = [
  { id: 'white', label: 'Pure White', hex: '#FFFFFF', isTransparent: false, border: true },
  { id: 'royal-blue', label: 'Royal Blue', hex: '#1D4ED8', isTransparent: false },
  { id: 'light-blue', label: 'Light Blue', hex: '#60A5FA', isTransparent: false },
  { id: 'red', label: 'Red', hex: '#DC2626', isTransparent: false },
  { id: 'transparent', label: 'Transparent PNG', hex: 'transparent', isTransparent: true, border: true },
];

export const CROP_RATIOS = {
  square: {
    id: 'square',
    label: 'Square (1×1 & 2×2 ID)',
    shortLabel: '1×1 / 2×2',
    description: 'Standard Philippine 1×1 & 2×2 ID',
    width: 1200,
    height: 1200,
    filenameSuffix: 'Square-1200x1200',
  },
  passport: {
    id: 'passport',
    label: 'Passport (35 × 45 mm)',
    shortLabel: 'Passport',
    description: 'DFA / Visa 35×45 mm standard',
    width: 1050,
    height: 1350,
    filenameSuffix: 'Passport-1050x1350',
  },
};

export const DEFAULT_PHOTO_TRANSFORM = {
  x: 0,        // offset from canvas center in export pixels
  y: 0,
  scale: 1,
  rotation: 0, // degrees (-10 to +10) for straightening tilted selfies
};

export const DEFAULT_PHOTO_ADJUSTMENTS = {
  brightness: 100, // percentage (50 to 150)
  contrast: 100,   // percentage (50 to 150)
};

export const DEFAULT_ATTIRE_TRANSFORM = {
  x: 0,            // offset from canvas center in export pixels
  y: 350,          // positioned naturally at chest/shoulders
  scale: 1.05,
  rotation: 0,     // degrees (-15 to +15)
  brightness: 100, // percentage (60 to 140)
};

export const BRUSH_MODES = {
  NONE: 'none',
  AI_HIGHLIGHT: 'ai_highlight',
  ERASE: 'erase',
  RESTORE: 'restore',
  // Legacy aliases kept for backwards compatibility
  ERASE_CUSTOMER: 'erase_customer',
  ERASE_SUIT: 'erase_suit',
};
