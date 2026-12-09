import {
  DEFAULT_PACKAGES,
  DEFAULT_PKG_PRICES,
  DEFAULT_UNIT_RATES,
  MM_TO_PX,
  PAPER_SIZES,
  PHOTO_SIZES,
  PRICES_STORAGE_KEY,
  PRINT_DPI,
  SALES_STORAGE_KEY,
} from '../constants/printPresets.js';

export function getPaperMetrics(paperSize) {
  const p = PAPER_SIZES[paperSize] || PAPER_SIZES.A4;
  const marginPx = Math.round(p.marginMm * MM_TO_PX);
  const gapPx = Math.round(p.gapMm * MM_TO_PX);
  const groupGapPx = Math.round(p.groupGapMm * MM_TO_PX);
  return {
    ...p,
    marginPx,
    gapPx,
    groupGapPx,
    usableW: p.wPx - marginPx * 2,
    usableH: p.hPx - marginPx * 2,
  };
}

export function resolvePackages(pkgPrices = DEFAULT_PKG_PRICES) {
  return DEFAULT_PACKAGES.map((pkg) => ({
    ...pkg,
    price: Number.isFinite(Number(pkgPrices?.[pkg.id]))
      ? Math.max(0, Math.round(Number(pkgPrices[pkg.id])))
      : pkg.price,
  }));
}

export function computeDynamicCustomPrice(customQty, customUnitRates) {
  const q2 = Math.max(0, Math.min(PHOTO_SIZES['2x2'].maxCustom, parseInt(customQty?.['2x2'], 10) || 0));
  const qp = Math.max(0, Math.min(PHOTO_SIZES.passport.maxCustom, parseInt(customQty?.passport, 10) || 0));
  const q1 = Math.max(0, Math.min(PHOTO_SIZES['1x1'].maxCustom, parseInt(customQty?.['1x1'], 10) || 0));
  return (
    q2 * (Number(customUnitRates?.['2x2']) || 0) +
    qp * (Number(customUnitRates?.passport) || 0) +
    q1 * (Number(customUnitRates?.['1x1']) || 0)
  );
}

export function buildCustomPackage({ customQty, customUnitRates, customPrice, customPriceManual }) {
  const items = [];
  const parts = [];
  const q2 = Math.max(0, Math.min(PHOTO_SIZES['2x2'].maxCustom, parseInt(customQty?.['2x2'], 10) || 0));
  const qp = Math.max(0, Math.min(PHOTO_SIZES.passport.maxCustom, parseInt(customQty?.passport, 10) || 0));
  const q1 = Math.max(0, Math.min(PHOTO_SIZES['1x1'].maxCustom, parseInt(customQty?.['1x1'], 10) || 0));

  if (q2 > 0) {
    items.push({ type: '2x2', count: q2 });
    parts.push(`${q2} pcs 2×2`);
  }
  if (qp > 0) {
    items.push({ type: 'passport', count: qp });
    parts.push(`${qp} pcs Passport`);
  }
  if (q1 > 0) {
    items.push({ type: '1x1', count: q1 });
    parts.push(`${q1} pcs 1×1`);
  }

  const computedPrice = customPriceManual
    ? Math.max(0, parseInt(customPrice, 10) || 0)
    : computeDynamicCustomPrice(customQty, customUnitRates);

  return {
    id: 'custom',
    name: 'Custom Package',
    price: items.length > 0 ? computedPrice : 0,
    summary: parts.length > 0 ? parts.join(', ') : 'Select at least 1 photo size',
    items,
  };
}

export const CUSTOMER_BADGE_COLORS = [
  '#2563eb', // blue
  '#059669', // emerald
  '#d97706', // amber
  '#9333ea', // purple
  '#e11d48', // rose
  '#0891b2', // cyan
];

export function getPackageById(id, { packages, customPkg }) {
  if (id === 'custom') return customPkg;
  return packages.find((p) => p.id === id) || packages[0];
}

export function resolveItemPackage(item, { packages, customUnitRates }) {
  if (!item) return packages[0];
  if (item.pkgId === 'custom') {
    return buildCustomPackage({
      customQty: item.customQty,
      customUnitRates,
      customPrice: item.customPrice,
      customPriceManual: item.customPriceManual,
    });
  }
  return packages.find((p) => p.id === item.pkgId) || packages[0];
}

// =========================================================
// PACKING ENGINE (Global Height-Sorted Shelf Backfill / FFDH)
// =========================================================

const SIZE_SORT_ORDER = { '2x2': 0, passport: 1, '1x1': 2 };

export function expandPackageItems(pkg) {
  const sorted = [...(pkg?.items || [])].sort(
    (a, b) => (SIZE_SORT_ORDER[a.type] ?? 9) - (SIZE_SORT_ORDER[b.type] ?? 9)
  );
  const list = [];
  for (const item of sorted) {
    const dim = PHOTO_SIZES[item.type];
    if (!dim) continue;
    for (let i = 0; i < item.count; i++) {
      list.push({ type: item.type, label: dim.label, w: dim.w, h: dim.h });
    }
  }
  return list;
}

export function layoutCustomerBlock(pkg, startY, pm) {
  const tiles = expandPackageItems(pkg).map((t, idx) => ({
    ...t,
    orderIndex: idx,
    itemId: 'single',
  }));
  const packed = packTilesGlobally(tiles, pm, startY);
  return {
    placements: packed.placements,
    endY: packed.fittedEndY,
    fits: !packed.hasOverflow,
  };
}

export function packTilesGlobally(tiles, pm, startY = pm.marginPx) {
  const sortedTiles = [...tiles].sort((a, b) => {
    const sizeDiff = (SIZE_SORT_ORDER[a.type] ?? 9) - (SIZE_SORT_ORDER[b.type] ?? 9);
    if (sizeDiff !== 0) return sizeDiff;
    return (a.orderIndex ?? 0) - (b.orderIndex ?? 0);
  });

  const shelves = [];
  const placements = [];
  const overflowTiles = [];
  const overflowItemIds = new Set();
  const maxY = pm.hPx - pm.marginPx;
  let fittedEndY = startY;
  let requiredEndY = startY;

  for (const tile of sortedTiles) {
    if (tile.w > pm.usableW) {
      overflowTiles.push({ ...tile, x: pm.marginPx, y: maxY + pm.gapPx, fits: false });
      if (tile.itemId) overflowItemIds.add(tile.itemId);
      requiredEndY = Math.max(requiredEndY, maxY + pm.gapPx + tile.h);
      continue;
    }

    let targetShelf = null;
    for (let i = 0; i < shelves.length; i++) {
      const shelf = shelves[i];
      if (tile.h <= shelf.height && shelf.usedW + pm.gapPx + tile.w <= pm.usableW) {
        targetShelf = shelf;
        break;
      }
    }

    let x;
    let y;
    if (targetShelf) {
      x = pm.marginPx + targetShelf.usedW + pm.gapPx;
      y = targetShelf.y;
      targetShelf.usedW += pm.gapPx + tile.w;
    } else {
      const newY =
        shelves.length === 0
          ? startY
          : shelves[shelves.length - 1].y + shelves[shelves.length - 1].height + pm.gapPx;
      targetShelf = { y: newY, height: tile.h, usedW: tile.w };
      shelves.push(targetShelf);
      x = pm.marginPx;
      y = newY;
    }

    const tileEndY = y + tile.h;
    if (tileEndY > requiredEndY) requiredEndY = tileEndY;

    const fits = tileEndY <= maxY;
    const placed = { ...tile, x, y, fits };
    if (fits) {
      placements.push(placed);
      if (tileEndY > fittedEndY) fittedEndY = tileEndY;
    } else {
      overflowTiles.push(placed);
      if (tile.itemId) overflowItemIds.add(tile.itemId);
    }
  }

  const usedHeightPx = placements.length > 0 ? Math.max(0, fittedEndY - pm.marginPx) : 0;
  const requiredHeightPx = sortedTiles.length > 0 ? Math.max(0, requiredEndY - pm.marginPx) : 0;
  const usagePct = Math.min(100, Math.round((usedHeightPx / pm.usableH) * 100));
  const requiredUsagePct = Math.round((requiredHeightPx / pm.usableH) * 100);

  return {
    placements,
    overflowTiles,
    overflowItemIds,
    hasOverflow: overflowTiles.length > 0,
    fittedEndY,
    requiredEndY,
    usedHeightPx,
    requiredHeightPx,
    usagePct,
    requiredUsagePct,
  };
}

export function computeFullSheetLayout({
  paperSize,
  items = [],
  packages = [],
  customUnitRates = DEFAULT_UNIT_RATES,
  fallbackPkg,
  fallbackNameTagEnabled = false,
  fallbackNameTagText = '',
}) {
  const pm = getPaperMetrics(paperSize);
  const resolvedPackages = packages.length > 0 ? packages : resolvePackages();
  const activeFallbackPkg = fallbackPkg || resolvedPackages[0];

  if (!items || items.length === 0) {
    const placeholderTiles = expandPackageItems(activeFallbackPkg).map((t, idx) => ({
      ...t,
      tileId: `placeholder_${idx}`,
      itemId: '__placeholder__',
      customerId: '__placeholder__',
      customerNum: 1,
      photoIndex: 1,
      badgeTag: '',
      badgeColor: CUSTOMER_BADGE_COLORS[0],
      isPlaceholder: true,
      image: null,
      crop: {
        zoom: 1,
        panX: 0,
        panY: 0,
        fitMode: 'fit',
        brightness: 100,
        contrast: 100,
        rotate: 0,
        flipH: false,
      },
      nameTagEnabled: Boolean(fallbackNameTagEnabled),
      nameTagText: fallbackNameTagText || '',
      orderIndex: idx,
    }));

    const packed = packTilesGlobally(placeholderTiles, pm);

    return {
      pm,
      isPlaceholderOnly: true,
      placements: packed.placements,
      overflowTiles: packed.overflowTiles,
      overflowItemIds: packed.overflowItemIds,
      hasOverflow: packed.hasOverflow,
      customerGroups: [],
      resolvedItems: [],
      uniqueCustomerCount: 0,
      itemCount: 0,
      totalPhotos: 0,
      fittedPhotos: 0,
      overflowPhotos: packed.overflowTiles.length,
      totalPrice: activeFallbackPkg?.price || 0,
      usagePct: packed.usagePct,
      requiredUsagePct: packed.requiredUsagePct,
    };
  }

  // Count how many photos belong to each customer so we can label C1 vs C1-1 / C1-2 cleanly
  const photosPerCustomer = new Map();
  for (const item of items) {
    photosPerCustomer.set(item.customerId, (photosPerCustomer.get(item.customerId) || 0) + 1);
  }
  const showItemPrefix = items.length > 1;

  const tiles = [];
  const resolvedItems = [];
  let orderCounter = 0;

  for (const item of items) {
    const pkg = resolveItemPackage(item, { packages: resolvedPackages, customUnitRates });
    const expanded = expandPackageItems(pkg);
    const multiForCustomer = (photosPerCustomer.get(item.customerId) || 1) > 1;
    const badgeTag = showItemPrefix
      ? multiForCustomer
        ? `C${item.customerNum}-${item.photoIndex}`
        : `C${item.customerNum}`
      : '';
    const badgeColor =
      CUSTOMER_BADGE_COLORS[(Math.max(1, item.customerNum || 1) - 1) % CUSTOMER_BADGE_COLORS.length];

    resolvedItems.push({
      ...item,
      pkg,
      badgeTag,
      badgeColor,
      photoCount: expanded.length,
    });

    for (let i = 0; i < expanded.length; i++) {
      const t = expanded[i];
      tiles.push({
        ...t,
        tileId: `${item.id}_${i}`,
        itemId: item.id,
        customerId: item.customerId,
        customerNum: item.customerNum,
        photoIndex: item.photoIndex,
        badgeTag,
        badgeColor,
        isPlaceholder: false,
        image: item.image,
        crop: item.crop,
        nameTagEnabled: Boolean(item.nameTagEnabled),
        nameTagText: item.nameTagText || '',
        orderIndex: orderCounter++,
      });
    }
  }

  const packed = packTilesGlobally(tiles, pm);

  const overflowCountByItem = new Map();
  for (const ov of packed.overflowTiles) {
    overflowCountByItem.set(ov.itemId, (overflowCountByItem.get(ov.itemId) || 0) + 1);
  }

  const enrichedItems = resolvedItems.map((it) => {
    const overflowCount = overflowCountByItem.get(it.id) || 0;
    return {
      ...it,
      overflowCount,
      fits: overflowCount === 0,
    };
  });

  const groupMap = new Map();
  const customerGroups = [];
  for (const it of enrichedItems) {
    let grp = groupMap.get(it.customerId);
    if (!grp) {
      grp = {
        customerId: it.customerId,
        customerNum: it.customerNum,
        label: `Customer ${it.customerNum}`,
        badgeColor: it.badgeColor,
        items: [],
        subtotal: 0,
        totalPhotos: 0,
        hasOverflow: false,
      };
      groupMap.set(it.customerId, grp);
      customerGroups.push(grp);
    }
    grp.items.push(it);
    grp.subtotal += it.pkg.price || 0;
    grp.totalPhotos += it.photoCount;
    if (!it.fits) grp.hasOverflow = true;
  }

  const totalPhotos = enrichedItems.reduce((sum, it) => sum + it.photoCount, 0);
  const totalPrice = enrichedItems.reduce((sum, it) => sum + (it.pkg.price || 0), 0);

  return {
    pm,
    isPlaceholderOnly: false,
    placements: packed.placements,
    overflowTiles: packed.overflowTiles,
    overflowItemIds: packed.overflowItemIds,
    hasOverflow: packed.hasOverflow,
    customerGroups,
    resolvedItems: enrichedItems,
    uniqueCustomerCount: customerGroups.length,
    itemCount: enrichedItems.length,
    totalPhotos,
    fittedPhotos: packed.placements.length,
    overflowPhotos: packed.overflowTiles.length,
    totalPrice,
    usagePct: packed.usagePct,
    requiredUsagePct: packed.requiredUsagePct,
  };
}

// =========================================================
// IMAGE CROPPING & CANVAS RENDERING (ZERO DISTORTION)
// =========================================================

const orientedSourceCache = new WeakMap();

export function getOrientedSource(img, crop) {
  if (!img) return img;
  const rot = (((crop?.rotate || 0) % 360) + 360) % 360;
  const flip = Boolean(crop?.flipH);
  if (rot === 0 && !flip) return img;

  let byOrient = orientedSourceCache.get(img);
  if (!byOrient) {
    byOrient = new Map();
    orientedSourceCache.set(img, byOrient);
  }
  const orientKey = `${rot}_${flip ? 1 : 0}`;
  const cached = byOrient.get(orientKey);
  if (cached) return cached;

  const sw = img.naturalWidth || img.width;
  const sh = img.naturalHeight || img.height;
  const swap = rot === 90 || rot === 270;
  const c = document.createElement('canvas');
  c.width = swap ? sh : sw;
  c.height = swap ? sw : sh;
  const tctx = c.getContext('2d');
  tctx.translate(c.width / 2, c.height / 2);
  if (rot !== 0) tctx.rotate((rot * Math.PI) / 180);
  if (flip) tctx.scale(-1, 1);
  tctx.drawImage(img, -sw / 2, -sh / 2, sw, sh);
  byOrient.set(orientKey, c);
  return c;
}

const edgeProfileCache = new WeakMap();

function colorDiff(r1, g1, b1, r2, g2, b2) {
  return Math.max(Math.abs(r1 - r2), Math.abs(g1 - g2), Math.abs(b1 - b2));
}

function analyzeSideEdge(data, aw, ah, iw, ih, side, globalBg) {
  const isLeft = side === 'left';
  const xAt = (d) => (isLeft ? d : aw - 1 - d);

  // Sample local upper-side backdrop (top 20% of this side edge)
  const bgSamples = [];
  const topEnd = Math.max(4, Math.floor(ah * 0.2));
  for (let y = 2; y <= topEnd; y += 2) {
    for (let d = 0; d <= Math.min(2, aw - 1); d++) {
      const idx = (y * aw + xAt(d)) * 4;
      if (data[idx + 3] >= 230) {
        bgSamples.push([data[idx], data[idx + 1], data[idx + 2]]);
      }
    }
  }
  const sideBg =
    bgSamples.length > 0
      ? [0, 1, 2].map((c) => Math.round(bgSamples.reduce((s, p) => s + p[c], 0) / bgSamples.length))
      : globalBg;

  const isFg = (d, y) => {
    const x = xAt(d);
    if (x < 0 || x >= aw || y < 0 || y >= ah) return false;
    const idx = (y * aw + x) * 4;
    if (data[idx + 3] < 200) return false;
    return colorDiff(data[idx], data[idx + 1], data[idx + 2], sideBg[0], sideBg[1], sideBg[2]) > 26;
  };

  const findTopFg = (d, startY) => {
    for (let y = startY; y <= ah - 3; y++) {
      if (isFg(d, y) && isFg(d, y + 1) && isFg(d, y + 2)) {
        return y;
      }
    }
    return -1;
  };

  const scanStartY = Math.floor(ah * 0.42);
  let edgeD = 0;
  let yEdgeA = -1;
  let hasShoulder = false;

  for (let d = 0; d <= Math.min(2, aw - 1); d++) {
    const yTop = findTopFg(d, scanStartY);
    if (yTop < 0) continue;
    let fgCount = 0;
    const total = ah - yTop;
    for (let y = yTop; y < ah; y++) {
      if (isFg(d, y)) fgCount++;
    }
    const bottomFg = isFg(d, ah - 1) || isFg(d, ah - 2);
    if (bottomFg && total >= 4 && fgCount / total >= 0.55) {
      edgeD = d;
      yEdgeA = yTop;
      hasShoulder = true;
      break;
    }
  }

  const sampleX = isLeft
    ? Math.min(iw - 1, Math.round((edgeD / aw) * iw))
    : Math.max(0, iw - 1 - Math.round((edgeD / aw) * iw));

  if (!hasShoulder) {
    return { sampleX, hasShoulder: false, yEdgeSrc: ih, slope: 0 };
  }

  // Measure natural shoulder slope moving outward from inner contour
  const maxD = Math.min(aw - 2, edgeD + Math.max(16, Math.round(aw * 0.14)));
  const step = Math.max(2, Math.round((maxD - edgeD) / 10));
  const pts = [{ d: edgeD, y: yEdgeA }];
  let prevY = yEdgeA;

  for (let d = edgeD + step; d <= maxD; d += step) {
    const searchFrom = Math.max(Math.floor(ah * 0.4), prevY - Math.max(12, Math.round(ah * 0.06)));
    const yTop = findTopFg(d, searchFrom);
    if (yTop < 0) break;
    // Stop before curving steeply up into neck/collar
    const localSlope = (prevY - yTop) / step;
    if (localSlope > 0.9 || localSlope < -0.35) break;
    pts.push({ d, y: yTop });
    prevY = yTop;
  }

  let slope = 0.24;
  if (pts.length >= 2) {
    const meanD = pts.reduce((s, p) => s + p.d, 0) / pts.length;
    const meanY = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    let num = 0;
    let den = 0;
    for (const p of pts) {
      const dd = p.d - meanD;
      num += dd * (p.y - meanY);
      den += dd * dd;
    }
    if (den > 0.001) {
      // Negative dy/dInward => positive downward slope moving outward
      slope = -(num / den);
    }
  }

  slope = Math.max(0.06, Math.min(0.45, slope));
  const yEdgeSrc = (yEdgeA / ah) * ih;
  return { sampleX, hasShoulder: true, yEdgeSrc, slope };
}

function analyzeSourceEdges(srcImg) {
  if (!srcImg) {
    return {
      bgFill: '#ffffff',
      left: { sampleX: 0, hasShoulder: false, yEdgeSrc: 0, slope: 0 },
      right: { sampleX: 0, hasShoulder: false, yEdgeSrc: 0, slope: 0 },
    };
  }
  if (edgeProfileCache.has(srcImg)) return edgeProfileCache.get(srcImg);

  const iw = srcImg.naturalWidth || srcImg.width;
  const ih = srcImg.naturalHeight || srcImg.height;
  let profile = {
    bgFill: '#ffffff',
    left: { sampleX: 0, hasShoulder: false, yEdgeSrc: ih, slope: 0 },
    right: { sampleX: Math.max(0, iw - 1), hasShoulder: false, yEdgeSrc: ih, slope: 0 },
  };

  try {
    if (iw >= 16 && ih >= 16) {
      const scale = Math.min(1, 420 / Math.max(iw, ih));
      const aw = Math.max(16, Math.round(iw * scale));
      const ah = Math.max(16, Math.round(ih * scale));
      const probe = document.createElement('canvas');
      probe.width = aw;
      probe.height = ah;
      const pctx = probe.getContext('2d', { willReadFrequently: true });
      pctx.drawImage(srcImg, 0, 0, aw, ah);
      const { data } = pctx.getImageData(0, 0, aw, ah);

      const cornerPts = [
        [1, 1],
        [aw - 2, 1],
        [1, Math.min(ah - 2, Math.round(ah * 0.12))],
        [aw - 2, Math.min(ah - 2, Math.round(ah * 0.12))],
        [Math.round(aw * 0.5), 1],
      ];
      const samples = cornerPts
        .map(([x, y]) => {
          const idx = (y * aw + x) * 4;
          return [data[idx], data[idx + 1], data[idx + 2], data[idx + 3]];
        })
        .filter(([, , , a]) => a >= 230);

      let bgRgb = [255, 255, 255];
      let bgFill = '#ffffff';
      if (samples.length >= 3) {
        const avg = [0, 1, 2].map((c) =>
          Math.round(samples.reduce((s, p) => s + p[c], 0) / samples.length)
        );
        const maxDiff = Math.max(
          ...samples.map((p) => colorDiff(p[0], p[1], p[2], avg[0], avg[1], avg[2]))
        );
        if (maxDiff <= 45) {
          bgRgb = avg;
          bgFill =
            avg[0] >= 248 && avg[1] >= 248 && avg[2] >= 248
              ? '#ffffff'
              : `rgb(${avg[0]}, ${avg[1]}, ${avg[2]})`;
        }
      }

      profile = {
        bgFill,
        left: analyzeSideEdge(data, aw, ah, iw, ih, 'left', bgRgb),
        right: analyzeSideEdge(data, aw, ah, iw, ih, 'right', bgRgb),
      };
    }
  } catch {
    // Fallback to pure white fill without side shoulder analysis
  }

  edgeProfileCache.set(srcImg, profile);
  return profile;
}

function drawSideExtension(ctx, srcImg, iw, ih, dx, dy, dw, dh, imgX, imgY, drawW, drawH, side, info) {
  const isLeft = side === 'left';
  const gapStartX = isLeft ? dx : imgX + drawW;
  const gapWidth = isLeft ? imgX - dx : dx + dw - (imgX + drawW);
  if (gapWidth <= 0.25) return;

  const scaleX = drawW / iw;
  const scaleY = drawH / ih;

  if (!info.hasShoulder) {
    ctx.drawImage(srcImg, info.sampleX, 0, 1, ih, gapStartX - 0.5, imgY, gapWidth + 1, drawH);
    const imgBottom = imgY + drawH;
    if (imgBottom < dy + dh - 0.25) {
      ctx.drawImage(
        srcImg,
        info.sampleX,
        ih - 2,
        1,
        2,
        gapStartX - 0.5,
        imgBottom - 1,
        gapWidth + 1,
        dy + dh - imgBottom + 2
      );
    }
    return;
  }

  const extSrcW = gapWidth / scaleX;
  const suitHSrc = Math.max(1, ih - info.yEdgeSrc);
  const maxDropSrc = Math.min(suitHSrc * 0.52, info.slope * extSrcW);
  const ySplitSrc = Math.max(0, Math.floor(info.yEdgeSrc - 4));
  const ySplitDst = ySplitSrc * scaleY;
  const lowerSrcH = Math.max(1, ih - ySplitSrc);
  const lowerDstH = lowerSrcH * scaleY;

  const cols = Math.ceil(gapWidth);
  for (let c = 0; c < cols; c++) {
    const distDst = c + 0.5;
    const u = distDst / scaleX;
    const shiftYSrc =
      maxDropSrc > 0.5 ? maxDropSrc * (1 - Math.exp(-(info.slope * u) / maxDropSrc)) : 0;
    const shiftYDst = shiftYSrc * scaleY;
    const xCol = isLeft ? imgX - (c + 1) : imgX + drawW + c;

    if (ySplitSrc > 0) {
      ctx.drawImage(
        srcImg,
        info.sampleX,
        0,
        1,
        ySplitSrc,
        xCol - 0.25,
        imgY,
        1.5,
        ySplitDst + shiftYDst + 0.5
      );
    }
    ctx.drawImage(
      srcImg,
      info.sampleX,
      ySplitSrc,
      1,
      lowerSrcH,
      xCol - 0.25,
      imgY + ySplitDst + shiftYDst,
      1.5,
      lowerDstH + 1
    );

    const colBottom = imgY + drawH + shiftYDst;
    if (colBottom < dy + dh - 0.25) {
      ctx.drawImage(
        srcImg,
        info.sampleX,
        ih - 2,
        1,
        2,
        xCol - 0.25,
        colBottom - 1,
        1.5,
        dy + dh - colBottom + 2
      );
    }
  }
}

export function drawCroppedImage(ctx, img, dx, dy, dw, dh, crop) {
  const srcImg = getOrientedSource(img, crop || {});
  const iw = srcImg.naturalWidth || srcImg.width;
  const ih = srcImg.naturalHeight || srcImg.height;
  if (!iw || !ih) return;

  const isFitMode = (crop?.fitMode || 'fit') === 'fit';
  // Fit Full matches slot height (preserving original hair headroom & Passport height)
  // while extending suit shoulders & backdrop seamlessly to width edges.
  const baseScale = isFitMode ? dh / ih : Math.max(dw / iw, dh / ih);
  const zoom = Math.max(0.5, Math.min(2.5, (crop && crop.zoom) || 1));

  const drawW = iw * baseScale * zoom;
  const drawH = ih * baseScale * zoom;

  const maxShiftX = Math.max(Math.abs(drawW - dw) / 2, dw * 0.25);
  const maxShiftY = Math.max(Math.abs(drawH - dh) * 0.8, dh * 0.25);

  // When cropping vertically (zoom > 100% or Fill Frame), anchor near upper head (20%)
  // so hair headroom is protected; when zoomed out (< 100%), anchor suit flush at bottom.
  const verticalAnchor = drawH > dh ? 0.2 : 1.0;

  const imgX = dx + (dw - drawW) / 2 + ((crop && crop.panX) || 0) * maxShiftX;
  const imgY = dy + (dh - drawH) * verticalAnchor + ((crop && crop.panY) || 0) * maxShiftY;

  const bright = crop && crop.brightness != null ? crop.brightness : 100;
  const contr = crop && crop.contrast != null ? crop.contrast : 100;
  const hasLeftGap = imgX > dx + 0.25;
  const hasRightGap = imgX + drawW < dx + dw - 0.25;
  const hasTopGap = imgY > dy + 0.25;
  const hasBottomGap = imgY + drawH < dy + dh - 0.25;
  const needsExtension = hasLeftGap || hasRightGap || hasTopGap || hasBottomGap;

  ctx.save();
  ctx.beginPath();
  ctx.rect(dx, dy, dw, dh);
  ctx.clip();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (bright !== 100 || contr !== 100) {
    ctx.filter = `brightness(${bright}%) contrast(${contr}%)`;
  }

  if (needsExtension) {
    const edges = analyzeSourceEdges(srcImg);
    ctx.fillStyle = edges.bgFill;
    ctx.fillRect(dx, dy, dw, dh);

    if (hasLeftGap) {
      drawSideExtension(ctx, srcImg, iw, ih, dx, dy, dw, dh, imgX, imgY, drawW, drawH, 'left', edges.left);
    }
    if (hasRightGap) {
      drawSideExtension(ctx, srcImg, iw, ih, dx, dy, dw, dh, imgX, imgY, drawW, drawH, 'right', edges.right);
    }
    if (hasBottomGap) {
      const imgBottom = imgY + drawH;
      ctx.drawImage(
        srcImg,
        0,
        ih - 2,
        iw,
        2,
        imgX - 0.5,
        imgBottom - 1,
        drawW + 1,
        dy + dh - imgBottom + 2
      );
    }
  }

  ctx.drawImage(srcImg, 0, 0, iw, ih, imgX, imgY, drawW, drawH);
  ctx.restore();
}

export function drawNameTagStrip(ctx, x, y, w, h, nameText) {
  const stripH = Math.round(h * 0.165);
  const stripY = y + h - stripH;
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x + 1, stripY, w - 2, stripH - 1);
  ctx.strokeStyle = '#d4d4d8';
  ctx.lineWidth = Math.max(1, Math.round(h / 300));
  ctx.beginPath();
  ctx.moveTo(x + 1, stripY);
  ctx.lineTo(x + w - 1, stripY);
  ctx.stroke();

  const clean = (nameText || '').trim().toUpperCase();
  if (clean) {
    let fontSize = Math.round(stripH * 0.48);
    ctx.fillStyle = '#111827';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${fontSize}px Inter, system-ui, -apple-system, sans-serif`;
    const maxW = w - Math.round(w * 0.12);
    while (fontSize > 12 && ctx.measureText(clean).width > maxW) {
      fontSize -= 2;
      ctx.font = `700 ${fontSize}px Inter, system-ui, -apple-system, sans-serif`;
    }
    ctx.fillText(clean, x + w / 2, stripY + stripH / 2 + 1);
  } else {
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = Math.max(1, Math.round(h / 260));
    const pad = Math.round(w * 0.12);
    const lineY = stripY + Math.round(stripH * 0.68);
    ctx.beginPath();
    ctx.moveTo(x + pad, lineY);
    ctx.lineTo(x + w - pad, lineY);
    ctx.stroke();
  }
  ctx.restore();
}

export function renderCropPreview(canvas, image, crop, nameTagEnabled, nameTagText) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  if (image) {
    drawCroppedImage(ctx, image, 0, 0, w, h, crop);
    if (nameTagEnabled) {
      drawNameTagStrip(ctx, 0, 0, w, h, nameTagText);
    }
  }
}

const tileRenderCache = new WeakMap();
const MAX_CACHED_TILES_PER_IMAGE = 12;

function getRenderedPhotoTile(image, w, h, crop, includeNameTag, nameTagText) {
  const fitMode = crop?.fitMode || 'fit';
  const zoom = Number(crop?.zoom ?? 1).toFixed(4);
  const panX = Number(crop?.panX ?? 0).toFixed(4);
  const panY = Number(crop?.panY ?? 0).toFixed(4);
  const bright = Number(crop?.brightness ?? 100);
  const contr = Number(crop?.contrast ?? 100);
  const rot = (((crop?.rotate || 0) % 360) + 360) % 360;
  const flip = crop?.flipH ? 1 : 0;
  const cleanTag = includeNameTag ? (nameTagText || '').trim().toUpperCase() : '';
  const tileKey = `${w}x${h}|${fitMode}|${zoom}|${panX}|${panY}|${bright}|${contr}|${rot}|${flip}|${
    includeNameTag ? 1 : 0
  }|${cleanTag}`;

  let cacheMap = tileRenderCache.get(image);
  if (!cacheMap) {
    cacheMap = new Map();
    tileRenderCache.set(image, cacheMap);
  } else if (cacheMap.has(tileKey)) {
    const hit = cacheMap.get(tileKey);
    cacheMap.delete(tileKey);
    cacheMap.set(tileKey, hit);
    return hit;
  }

  const tileCanvas = document.createElement('canvas');
  tileCanvas.width = w;
  tileCanvas.height = h;
  const tctx = tileCanvas.getContext('2d');
  // Match pure white photo paper backdrop so transparent PNGs composite identically
  tctx.fillStyle = '#ffffff';
  tctx.fillRect(0, 0, w, h);
  drawCroppedImage(tctx, image, 0, 0, w, h, crop);
  if (includeNameTag) {
    drawNameTagStrip(tctx, 0, 0, w, h, nameTagText);
  }

  if (cacheMap.size >= MAX_CACHED_TILES_PER_IMAGE) {
    const oldestKey = cacheMap.keys().next().value;
    cacheMap.delete(oldestKey);
  }
  cacheMap.set(tileKey, tileCanvas);
  return tileCanvas;
}

export function renderSheetToCanvas(canvas, sheetData, options = {}) {
  if (!canvas || !sheetData) return;
  const { forPrint = false, showLabels = true, useTileCache = true } = options;
  const pm = sheetData.pm;

  if (canvas.width !== pm.wPx || canvas.height !== pm.hPx) {
    canvas.width = pm.wPx;
    canvas.height = pm.hPx;
  }

  const ctx = canvas.getContext('2d');

  // Pure white photo paper background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, pm.wPx, pm.hPx);

  // Subtle printable margin guide (preview only)
  if (!forPrint) {
    ctx.save();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 3;
    ctx.setLineDash([14, 14]);
    ctx.strokeRect(pm.marginPx, pm.marginPx, pm.usableW, pm.usableH);
    ctx.restore();
  }

  const placements = sheetData.placements || [];

  for (const p of placements) {
    if (p.isPlaceholder) {
      if (forPrint) continue;
      ctx.save();
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(p.x, p.y, p.w, p.h);
      ctx.strokeStyle = '#93c5fd';
      ctx.lineWidth = 4;
      ctx.setLineDash([14, 10]);
      ctx.strokeRect(p.x + 2, p.y + 2, p.w - 4, p.h - 4);
      ctx.setLineDash([]);

      ctx.fillStyle = '#2563eb';
      ctx.font = 'bold 44px Inter, system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.label, p.x + p.w / 2, p.y + p.h / 2 - 22);

      ctx.fillStyle = '#64748b';
      ctx.font = '500 28px Inter, system-ui, -apple-system, sans-serif';
      const dimText =
        p.type === 'passport' ? '35 × 45 mm' : p.type === '2x2' ? '2 × 2 in' : '1 × 1 in';
      ctx.fillText(dimText, p.x + p.w / 2, p.y + p.h / 2 + 26);
      ctx.restore();
    } else {
      const hasNameTag = Boolean(p.nameTagEnabled && (p.type === '2x2' || p.type === '1x1'));
      if (useTileCache && p.image) {
        const tileCanvas = getRenderedPhotoTile(
          p.image,
          p.w,
          p.h,
          p.crop,
          hasNameTag,
          p.nameTagText
        );
        ctx.drawImage(tileCanvas, p.x, p.y);
      } else {
        drawCroppedImage(ctx, p.image, p.x, p.y, p.w, p.h, p.crop);
        if (hasNameTag) {
          drawNameTagStrip(ctx, p.x, p.y, p.w, p.h, p.nameTagText);
        }
      }

      // Subtle thin light-gray cutting guide border (identical in preview & 300 DPI print)
      ctx.save();
      ctx.strokeStyle = '#CCCCCC';
      ctx.lineWidth = 2;
      ctx.strokeRect(p.x + 1, p.y + 1, p.w - 2, p.h - 2);
      ctx.restore();

      if (!forPrint && showLabels) {
        ctx.save();
        const isSmall = p.type === '1x1';
        const fontSize = isSmall ? (p.badgeTag ? 20 : 24) : 26;
        const badgeText = p.badgeTag ? `${p.badgeTag} • ${p.label}` : p.label;
        ctx.font = `700 ${fontSize}px Inter, system-ui, -apple-system, sans-serif`;
        const measuredW = Math.ceil(ctx.measureText(badgeText).width);
        const accentW = p.badgeTag ? 8 : 0;
        const badgeW = Math.min(p.w - 16, measuredW + 24 + accentW);
        const badgeH = isSmall ? 36 : 42;
        const bx = p.x + 8;
        const by = p.y + 8;

        ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
        ctx.fillRect(bx, by, badgeW, badgeH);

        if (p.badgeTag) {
          ctx.fillStyle = p.badgeColor || '#2563eb';
          ctx.fillRect(bx, by, accentW, badgeH);
        }

        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          badgeText,
          bx + accentW + (badgeW - accentW) / 2,
          by + badgeH / 2 + 1,
          badgeW - accentW - 8
        );
        ctx.restore();
      }
    }
  }

  // Preview-only overflow indicator strip at the bottom printable edge
  if (!forPrint && sheetData.hasOverflow && sheetData.overflowPhotos > 0) {
    ctx.save();
    const bannerH = Math.max(58, Math.round(pm.hPx * 0.028));
    const bannerY = pm.hPx - pm.marginPx - bannerH;
    ctx.fillStyle = 'rgba(185, 28, 28, 0.9)';
    ctx.fillRect(pm.marginPx, bannerY, pm.usableW, bannerH);
    ctx.fillStyle = '#ffffff';
    const fontSize = Math.max(22, Math.round(bannerH * 0.44));
    ctx.font = `700 ${fontSize}px Inter, system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const msg = `+${sheetData.overflowPhotos} ${
      sheetData.overflowPhotos === 1 ? 'photo' : 'photos'
    } overflow ${pm.name} (${sheetData.requiredUsagePct}% height) — switch paper or reduce quantities`;
    ctx.fillText(msg, pm.wPx / 2, bannerY + bannerH / 2 + 1, pm.usableW - 24);
    ctx.restore();
  }
}

export function makeThumbnailDataUrl(img, crop) {
  const c = document.createElement('canvas');
  c.width = 96;
  c.height = 96;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 96, 96);
  drawCroppedImage(ctx, img, 0, 0, 96, 96, crop);
  return c.toDataURL('image/jpeg', 0.82);
}

export function loadSamplePortraitCanvas() {
  const c = document.createElement('canvas');
  c.width = 900;
  c.height = 1050;
  const ctx = c.getContext('2d');

  const bgGrad = ctx.createLinearGradient(0, 0, 0, 1050);
  bgGrad.addColorStop(0, '#f8fafc');
  bgGrad.addColorStop(1, '#e2e8f0');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, 900, 1050);

  // Formal navy collared shirt / shoulders
  ctx.fillStyle = '#1e3a8a';
  ctx.beginPath();
  ctx.moveTo(140, 1050);
  ctx.quadraticCurveTo(180, 740, 360, 700);
  ctx.lineTo(540, 700);
  ctx.quadraticCurveTo(720, 740, 760, 1050);
  ctx.closePath();
  ctx.fill();

  // White inner collar V-neck
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(370, 700);
  ctx.lineTo(450, 860);
  ctx.lineTo(530, 700);
  ctx.closePath();
  ctx.fill();

  // Neck & shadow
  ctx.fillStyle = '#d9a47c';
  ctx.fillRect(390, 575, 120, 165);
  ctx.fillStyle = 'rgba(120, 65, 35, 0.22)';
  ctx.beginPath();
  ctx.ellipse(450, 610, 62, 34, 0, 0, Math.PI * 2);
  ctx.fill();

  // Ears
  ctx.fillStyle = '#e3b089';
  ctx.beginPath();
  ctx.ellipse(298, 445, 24, 46, -0.1, 0, Math.PI * 2);
  ctx.ellipse(602, 445, 24, 46, 0.1, 0, Math.PI * 2);
  ctx.fill();

  // Face oval
  ctx.fillStyle = '#ebb992';
  ctx.beginPath();
  ctx.ellipse(450, 425, 152, 195, 0, 0, Math.PI * 2);
  ctx.fill();

  // Neat studio hair
  ctx.fillStyle = '#1f2937';
  ctx.beginPath();
  ctx.ellipse(450, 315, 164, 138, 0, Math.PI, Math.PI * 2);
  ctx.lineTo(606, 405);
  ctx.quadraticCurveTo(585, 310, 520, 290);
  ctx.quadraticCurveTo(440, 265, 330, 315);
  ctx.quadraticCurveTo(305, 340, 294, 405);
  ctx.closePath();
  ctx.fill();

  // Eyebrows
  ctx.strokeStyle = '#1f2937';
  ctx.lineWidth = 11;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(355, 392);
  ctx.quadraticCurveTo(388, 380, 418, 392);
  ctx.moveTo(482, 392);
  ctx.quadraticCurveTo(512, 380, 545, 392);
  ctx.stroke();

  // Eyes
  ctx.fillStyle = '#111827';
  ctx.beginPath();
  ctx.ellipse(388, 426, 13, 10, 0, 0, Math.PI * 2);
  ctx.ellipse(512, 426, 13, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(392, 423, 3.5, 0, Math.PI * 2);
  ctx.arc(516, 423, 3.5, 0, Math.PI * 2);
  ctx.fill();

  // Nose
  ctx.strokeStyle = '#c98e65';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(450, 430);
  ctx.lineTo(445, 488);
  ctx.quadraticCurveTo(450, 496, 464, 488);
  ctx.stroke();

  // Smile
  ctx.strokeStyle = '#a85a4a';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(405, 534);
  ctx.quadraticCurveTo(450, 558, 495, 534);
  ctx.stroke();

  return c;
}

// =========================================================
// 300 DPI PNG + PURE-JS PDF + CSV EXPORTERS
// =========================================================

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function injectPngDpi(pngBytes, dpi = PRINT_DPI) {
  const ppm = Math.round(dpi / 0.0254); // 11811 px/meter at 300 DPI
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9, false);
  chunk[4] = 0x70;
  chunk[5] = 0x48;
  chunk[6] = 0x59;
  chunk[7] = 0x73; // 'pHYs'
  view.setUint32(8, ppm, false);
  view.setUint32(12, ppm, false);
  chunk[16] = 1; // meter
  const crc = crc32(chunk.subarray(4, 17));
  view.setUint32(17, crc, false);

  const insertAt = 33; // 8-byte PNG signature + 25-byte IHDR chunk
  const out = new Uint8Array(pngBytes.length + chunk.length);
  out.set(pngBytes.subarray(0, insertAt), 0);
  out.set(chunk, insertAt);
  out.set(pngBytes.subarray(insertAt), insertAt + chunk.length);
  return out;
}

function dataUrlToUint8Array(dataUrl) {
  const base64 = dataUrl.split(',')[1];
  const bin = atob(base64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function renderCleanSheetCanvas(sheetData) {
  const canvas = document.createElement('canvas');
  canvas.width = sheetData.pm.wPx;
  canvas.height = sheetData.pm.hPx;
  renderSheetToCanvas(canvas, sheetData, { forPrint: true, showLabels: false });
  return canvas;
}

async function canvasToUint8Array(canvas, mimeType, quality) {
  if (typeof canvas.toBlob === 'function') {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, mimeType, quality));
    if (blob) {
      return new Uint8Array(await blob.arrayBuffer());
    }
  }
  const dataUrl =
    quality !== undefined ? canvas.toDataURL(mimeType, quality) : canvas.toDataURL(mimeType);
  return dataUrlToUint8Array(dataUrl);
}

export async function exportSheetPng300Dpi(sheetData) {
  if (!sheetData || sheetData.totalPhotos === 0 || sheetData.hasOverflow) return null;
  const canvas = renderCleanSheetCanvas(sheetData);
  const rawPng = await canvasToUint8Array(canvas, 'image/png');
  const dpiPng = injectPngDpi(rawPng, PRINT_DPI);
  const blob = new Blob([dpiPng], { type: 'image/png' });
  const stamp = getTodayKey();
  const filename = `ID-Photos-${sheetData.pm.name}-300DPI-${stamp}.png`;
  triggerBlobDownload(blob, filename);
  return filename;
}

export async function exportSheetPdf(sheetData) {
  if (!sheetData || sheetData.totalPhotos === 0 || sheetData.hasOverflow) return null;
  const canvas = renderCleanSheetCanvas(sheetData);
  const pm = sheetData.pm;
  const jpegBytes = await canvasToUint8Array(canvas, 'image/jpeg', 0.96);
  const enc = new TextEncoder();

  const pageW = pm.wPt;
  const pageH = pm.hPt;

  const parts = [];
  const offsets = [0];
  let byteLen = 0;

  const pushBytes = (arr) => {
    parts.push(arr);
    byteLen += arr.length;
  };
  const pushStr = (str) => pushBytes(enc.encode(str));
  const beginObj = (num) => {
    offsets[num] = byteLen;
    pushStr(`${num} 0 obj\n`);
  };
  const endObj = () => pushStr('\nendobj\n');

  pushStr('%PDF-1.4\n');
  pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  beginObj(1);
  pushStr('<< /Type /Catalog /Pages 2 0 R >>');
  endObj();

  beginObj(2);
  pushStr('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  endObj();

  beginObj(3);
  pushStr(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`
  );
  endObj();

  beginObj(4);
  pushStr(
    `<< /Type /XObject /Subtype /Image /Width ${pm.wPx} /Height ${pm.hPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
  );
  pushBytes(jpegBytes);
  pushStr('\nendstream');
  endObj();

  const contentStream = `q ${pageW.toFixed(2)} 0 0 ${pageH.toFixed(2)} 0 0 cm /Im0 Do Q`;
  beginObj(5);
  pushStr(`<< /Length ${contentStream.length} >>\nstream\n${contentStream}\nendstream`);
  endObj();

  const xrefOffset = byteLen;
  pushStr('xref\n0 6\n0000000000 65535 f \n');
  for (let i = 1; i <= 5; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`);

  const blob = new Blob(parts, { type: 'application/pdf' });
  const stamp = getTodayKey();
  const filename = `ID-Photos-${pm.name}-300DPI-${stamp}.pdf`;
  triggerBlobDownload(blob, filename);
  return filename;
}

// =========================================================
// LOCAL STORAGE HELPERS (PRICING + DAILY SALES LOG)
// =========================================================

export function getTodayKey() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function loadSavedPricing() {
  const pkgPrices = { ...DEFAULT_PKG_PRICES };
  const unitRates = { ...DEFAULT_UNIT_RATES };
  let customized = false;

  try {
    const raw = localStorage.getItem(PRICES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.packages) {
        Object.keys(DEFAULT_PKG_PRICES).forEach((id) => {
          const val = parseInt(parsed.packages[id], 10);
          if (!Number.isNaN(val) && val >= 0) pkgPrices[id] = val;
        });
      }
      if (parsed?.unitRates) {
        ['2x2', 'passport', '1x1'].forEach((k) => {
          const val = parseInt(parsed.unitRates[k], 10);
          if (!Number.isNaN(val) && val >= 0) unitRates[k] = val;
        });
      }
      if (parsed?.customized) customized = true;
    }
  } catch {
    // Ignore storage errors
  }

  return { pkgPrices, unitRates, customized };
}

export function savePricing({ pkgPrices, unitRates, customized }) {
  try {
    localStorage.setItem(
      PRICES_STORAGE_KEY,
      JSON.stringify({ packages: pkgPrices, unitRates, customized })
    );
  } catch {
    // Ignore storage errors
  }
}

export function clearSavedPricing() {
  try {
    localStorage.removeItem(PRICES_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function loadSavedSalesLog() {
  try {
    const raw = localStorage.getItem(SALES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore storage errors
  }
  return [];
}

export function saveSalesLog(salesLog) {
  try {
    localStorage.setItem(SALES_STORAGE_KEY, JSON.stringify(salesLog));
  } catch {
    // Ignore storage errors
  }
}

export function exportTodaySalesCsv(todaySales) {
  if (!todaySales || todaySales.length === 0) return false;
  const rows = [['Date', 'Time', 'Paper', 'Customers', 'Packages', 'Total (PHP)']];
  todaySales.forEach((s) => {
    rows.push([
      s.dateKey,
      s.time,
      s.paper,
      String(s.customers),
      `"${String(s.summary).replace(/"/g, '""')}"`,
      String(s.total),
    ]);
  });
  const csv = rows.map((r) => r.join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  triggerBlobDownload(blob, `ID-Shop-Sales-${getTodayKey()}.csv`);
  return true;
}
