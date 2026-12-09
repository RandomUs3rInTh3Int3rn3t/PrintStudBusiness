import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ATTIRE_DIR = path.resolve(__dirname, 'public', 'attire');
const ATTIRE_MANIFEST = path.join(ATTIRE_DIR, 'attire.json');

// Cross-origin isolation with COEP: credentialless enables SharedArrayBuffer for
// @imgly/background-removal while allowing @mediapipe/tasks-vision and
// @huggingface/transformers (Hugging Face Hub) WASM & model files to load cleanly.
const crossOriginHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'credentialless',
};

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.json': 'application/json; charset=utf-8',
};

async function ensureAttireManifest() {
  await fs.mkdir(ATTIRE_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(ATTIRE_MANIFEST, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      mens: Array.isArray(parsed?.mens) ? parsed.mens : [],
      womens: Array.isArray(parsed?.womens) ? parsed.womens : [],
    };
  } catch {
    const empty = { mens: [], womens: [] };
    await fs.writeFile(ATTIRE_MANIFEST, JSON.stringify(empty, null, 2) + '\n', 'utf8');
    return empty;
  }
}

async function writeAttireManifest(manifest) {
  await fs.mkdir(ATTIRE_DIR, { recursive: true });
  await fs.writeFile(ATTIRE_MANIFEST, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
}

function sanitizeSlug(str) {
  return (
    String(str || 'suit')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'suit'
  );
}

function resolveInsideAttireDir(filename) {
  const safeBase = path.basename(String(filename || ''));
  const resolved = path.resolve(ATTIRE_DIR, safeBase);
  if (!resolved.startsWith(ATTIRE_DIR + path.sep)) return null;
  return resolved;
}

function readJsonBody(req, maxBytes = 25 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Uploaded suit file exceeds 25 MB limit.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function createLocalAttireMiddleware() {
  return async (req, res, next) => {
    const rawUrl = req.url || '';
    const pathname = rawUrl.split('?')[0];

    // Serve /attire/* directly from project public/attire so dev & preview both see live disk updates
    if (req.method === 'GET' && pathname.startsWith('/attire/')) {
      const rel = decodeURIComponent(pathname.slice('/attire/'.length));
      const target = resolveInsideAttireDir(rel);
      if (target) {
        try {
          const data = await fs.readFile(target);
          const ext = path.extname(target).toLowerCase();
          res.statusCode = 200;
          res.setHeader('Content-Type', MIME_BY_EXT[ext] || 'application/octet-stream');
          res.setHeader('Cache-Control', 'no-store');
          res.end(data);
          return;
        } catch {
          // Fall through if file does not exist
        }
      }
    }

    if (pathname === '/api/attire' && req.method === 'GET') {
      try {
        const manifest = await ensureAttireManifest();
        const filterExisting = async (list) => {
          const out = [];
          for (const item of list) {
            const filename = item.filename || path.basename(item.src || '');
            const fullPath = resolveInsideAttireDir(filename);
            if (!fullPath) continue;
            try {
              await fs.access(fullPath);
              out.push({
                ...item,
                filename,
                src: `/attire/${encodeURIComponent(filename)}`,
                isCustom: true,
                storage: 'disk',
              });
            } catch {
              // Skip orphaned manifest entry whose file was removed from disk
            }
          }
          return out;
        };
        const mens = await filterExisting(manifest.mens);
        const womens = await filterExisting(manifest.womens);
        sendJson(res, 200, { storage: 'disk', dir: 'public/attire', mens, womens });
      } catch (err) {
        sendJson(res, 500, { error: err?.message || 'Could not read public/attire manifest.' });
      }
      return;
    }

    if (pathname === '/api/attire' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req);
        const category = body?.category === 'womens' ? 'womens' : 'mens';
        const name = String(body?.name || '').trim() || 'Custom Suit';
        const dataUrl = String(body?.dataUrl || '');
        const match = dataUrl.match(/^data:image\/(png|webp|jpeg|jpg);base64,(.+)$/i);
        if (!match) {
          sendJson(res, 400, { error: 'Expected a base64 PNG, WebP, or JPEG image.' });
          return;
        }

        const rawExt = match[1].toLowerCase();
        const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
        const buffer = Buffer.from(match[2], 'base64');
        const ts = Date.now();
        const rand = Math.random().toString(36).slice(2, 6);
        const slug = sanitizeSlug(name);
        const id = `${category}-${slug}-${ts}-${rand}`;
        const filename = `${id}.${ext}`;
        const targetPath = resolveInsideAttireDir(filename);
        if (!targetPath) {
          sendJson(res, 400, { error: 'Invalid attire filename.' });
          return;
        }

        const manifest = await ensureAttireManifest();
        await fs.writeFile(targetPath, buffer);

        const newItem = {
          id,
          name,
          category,
          filename,
          src: `/attire/${encodeURIComponent(filename)}`,
          isCustom: true,
          storage: 'disk',
          createdAt: ts,
        };

        manifest[category] = [newItem, ...(manifest[category] || [])];
        await writeAttireManifest(manifest);

        sendJson(res, 201, { item: newItem });
      } catch (err) {
        sendJson(res, 500, { error: err?.message || 'Could not save suit to public/attire.' });
      }
      return;
    }

    if (pathname.startsWith('/api/attire/') && req.method === 'DELETE') {
      try {
        const targetId = decodeURIComponent(pathname.slice('/api/attire/'.length));
        const manifest = await ensureAttireManifest();
        let removedItem = null;

        for (const cat of ['mens', 'womens']) {
          const idx = (manifest[cat] || []).findIndex((it) => it.id === targetId);
          if (idx >= 0) {
            removedItem = manifest[cat][idx];
            manifest[cat] = manifest[cat].filter((it) => it.id !== targetId);
            break;
          }
        }

        if (removedItem) {
          const filename = removedItem.filename || path.basename(removedItem.src || '');
          const filePath = resolveInsideAttireDir(filename);
          if (filePath) {
            await fs.unlink(filePath).catch(() => {});
          }
          await writeAttireManifest(manifest);
        }

        sendJson(res, 200, { ok: true, deleted: Boolean(removedItem) });
      } catch (err) {
        sendJson(res, 500, { error: err?.message || 'Could not delete suit from public/attire.' });
      }
      return;
    }

    next();
  };
}

function localAttireStoragePlugin() {
  const middleware = createLocalAttireMiddleware();
  return {
    name: 'local-attire-project-storage',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

export default defineConfig({
  plugins: [react(), localAttireStoragePlugin()],
  server: {
    port: 5173,
    headers: crossOriginHeaders,
  },
  preview: {
    port: 4173,
    headers: crossOriginHeaders,
  },
  optimizeDeps: {
    exclude: [
      '@imgly/background-removal',
      '@mediapipe/tasks-vision',
      '@huggingface/transformers',
    ],
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          if (
            normalized.includes('/node_modules/react/') ||
            normalized.includes('/node_modules/react-dom/') ||
            normalized.includes('/node_modules/scheduler/')
          ) {
            return 'react-vendor';
          }
          if (normalized.includes('/node_modules/lucide-react/')) {
            return 'icons';
          }
          return undefined;
        },
      },
    },
  },
  worker: {
    format: 'es',
  },
});
