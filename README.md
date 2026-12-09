# PH ID Studio

**Privacy-first, 100% local ID Photo Preparation & 300 DPI Print Layout Studio built for Philippine printing shops.**

PH ID Studio streamlines the entire counter workflow—from raw customer selfie to print-ready 300 DPI ID sheets—directly inside the browser with **zero cloud dependency** and **zero per-photo API fees**. All core AI models run locally on the shop PC via WebGPU and WebAssembly, keeping customer photos strictly on-device.

---

## Key Features

### 1. Photo Prep Studio (4-Step Workflow)
- **Upload & Smart Framing:** Drag-and-drop JPG/PNG/WebP capture with real-time zoom, straighten, eye-level framing guides, and 1-click **MediaPipe AI Auto-Center & Straighten**.
- **Local Background Removal & Exposure:** On-device portrait cutout powered by `@imgly/background-removal` (`isnet_fp16`), Philippine standard backdrop swatches (White, Royal Blue, Sky Blue, Red, Transparent, or custom hex), plus brightness & contrast tuning.
- **Formal Attire & Vision AI Touch-Up:**
  - Persistent disk-backed custom attire library (`public/attire/`) for Men's & Women's formal suits, barong, polo, and blouse PNGs.
  - **1-Click Quick Assist:** Auto-Fit Suit to shoulders, Auto-Hide original shirt/collar, and Auto-Reveal hair over suit shoulders.
  - **Local Vision AI QA:** Optional on-demand **Florence-2** region pinpointing and **SmolVLM-256M** print-readiness inspection (runs locally in a Web Worker via WebGPU/WASM).
  - **Manual Precision Tools:** Non-destructive Eraser/Restore brush with adjustable size & hardness, Pencil Lasso / Spot Fix highlighter, and per-layer **Edge & Sharpness Polish** (Unsharp Mask, Edge Smooth, Edge Trim).
- **Photoshop-Style Layers & Undo/Redo:** Toggle layer visibility, opacity, lock, and stacking order (`Customer`, `Attire`, `AI Retouch`, `Background`) with full keyboard Undo/Redo (`Ctrl+Z` / `Ctrl+Y`).
- **Multi-Ratio Export:** Export single 300+ DPI PNGs in **2×2**, **1×1**, or **Passport (35×45 mm)** ratios, or send straight to the Print Sheet Studio in one click.

### 2. 300 DPI Print Sheet Studio
- **Standard Shop Paper Sizes:** True 300 DPI layout engine for **A4**, **5R**, and **4R** photo paper with exact physical millimeter dimensions and embedded `pHYs` DPI metadata.
- **Preset & Custom Packages:** Mix **2×2** (`50.8×50.8 mm`), **1×1** (`25.4×25.4 mm`), and **Passport** (`35×45 mm`) counts per customer with automatic overflow protection.
- **Multi-Customer Auto-Packing:** Pack multiple poses or multiple customers onto a single sheet to minimize photo paper waste.
- **Framing & Name Tags:** Per-photo zoom, pan, Fit/Fill mode, seamless shoulder extension, 90° rotate/flip, brightness/contrast, and optional printed Name Tag / signature bar.
- **Shop Pricing & Daily Sales Log:** Customize preset package prices and per-piece rates, auto-log printed sheets locally, and export daily sales to CSV.
- **Flexible Output & Direct Windows Printing:**
  - **Built-In Direct Print (Windows):** Bypass Chrome's print dialog completely—select your printer (e.g., Canon PIXMA G4770, Epson EcoTank), auto-select **Photo Paper Plus Glossy II / Glossy Photo Paper** + **High Quality** with **Borderless OFF** (exact 1:1 millimeter ID sizing), pick copies, or open native driver preferences in one click.
  - **Browser Print & Files:** Also supports standard Browser Print, **300 DPI PNG**, and **Print-Ready PDF** with exact physical sizing.

### 3. Optional Cloud AI Enhancement
- **Gemini AI (Strictly Optional):** Bring your own Gemini API key in the **Gemini** modal for optional generative Lasso Spot Fill and visual QA. The app never makes external AI calls unless you configure a key and explicitly invoke it.

---

## Tech Stack

- **Frontend:** React 18, Vite 6, Tailwind CSS, Lucide Icons
- **On-Device AI:** MediaPipe Tasks Vision (Face, Pose, Multiclass Segmentation), `@imgly/background-removal`, Hugging Face Transformers.js (Florence-2 & SmolVLM-256M via WebGPU/WASM)
- **Local Storage:** Vite custom middleware for disk-backed attire PNGs (`public/attire/`), `localStorage` / IndexedDB for shop pricing and daily sales logs

---

## Quick Start

### Requirements
- **Node.js 18 LTS** or newer
- **Google Chrome** or **Microsoft Edge** (WebGPU-capable browser recommended)

### Option A — One-Click Windows Launcher
Double-click **`Start-PH-ID-Studio.bat`** in the project root.

On first run after cloning, it automatically:
1. Checks GitHub for updates (skips automatically if offline)
2. Installs npm dependencies (`npm install`)
3. Downloads and bundles all local offline AI models into `public/models/` (`npm run bundle-models`)
4. Builds the optimized production bundle (`npm run build`)
5. Starts the local server at `http://localhost:4173/` and opens your browser

On every subsequent launch, it silently checks GitHub for new updates (auto-rebuilding only if an update was downloaded, and skipping in under 2 seconds when offline).

### Option B — Command Line Setup

```bash
# 1. Install dependencies
npm install

# 2. Download & bundle offline AI models into public/models/ (~773 MB, one-time)
npm run bundle-models

# 3. Build the optimized production bundle
npm run build

# 4. Run locally (recommended for daily shop use)
npm run preview -- --open
```

For active development with hot reload:

```bash
npm run dev -- --open
```

> **Moving to an offline shop PC:** After running steps 1–3 on an internet-connected PC, copy the entire project folder (including `node_modules/`, `public/models/`, `public/attire/`, and `dist/`) via USB or LAN. Double-clicking `Start-PH-ID-Studio.bat` will work immediately with zero internet access.

---

## Printing Settings (Exact Physical Size & Glossy Photo Paper)

- **Recommended (Windows Direct Print):** In **Print Sheet → Step 3 (Print)**, select your photo printer, keep **Photo Paper Type** on **Photo Paper Plus Glossy II** (or **Glossy Photo Paper**) and **Print Quality** on **High**, and load glossy photo paper with the shiny side facing **front** in the Rear Tray. *(Using Glossy media automatically switches hybrid ink printers like Canon PIXMA G4770 from dry Pigment Black to glossy Dye ink.)*
- **Fallback (Chrome / Edge Browser Print):** Click **More settings → Print using system dialog**, then set:
  - **Paper Type:** `Photo Paper Plus Glossy II` / `Glossy Photo Paper` *(never Plain Paper)*
  - **Quality:** `High`
  - **Paper Size:** Match your loaded photo paper (`A4`, `5R`, or `4R`)
  - **Margins:** `None`
  - **Scale:** `100%` / `Actual Size` *(never "Fit to page")*

---

## Static Hosting Notes (COOP / COEP)

If you deploy `dist/` to a static host (Cloudflare Pages, Netlify, Vercel, or Nginx), serve over **HTTPS** with the following response headers so `SharedArrayBuffer` and multi-threaded WASM run at full speed:

```http
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: credentialless
```

*(Both `npm run dev` and `npm run preview` configure these headers automatically via `vite.config.js`.)*
