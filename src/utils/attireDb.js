const DB_NAME = 'ph_id_photo_prep_db';
const DB_VERSION = 1;
const STORE_NAME = 'custom_attire';

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read selected suit file.'));
    reader.readAsDataURL(file);
  });
}

async function getIndexedDbAttires() {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const records = (req.result || []).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        const mapped = records.map((rec) => ({
          id: rec.id,
          name: rec.name,
          category: rec.category,
          src: URL.createObjectURL(rec.blob),
          isCustom: true,
          storage: 'indexeddb',
          createdAt: rec.createdAt,
        }));
        resolve(mapped);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

async function saveToIndexedDb({ name, category, file }) {
  const db = await openDb();
  const id = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const record = {
    id,
    name: name.trim() || file.name.replace(/\.[^.]+$/, ''),
    category,
    blob: file,
    createdAt: Date.now(),
  };

  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  return {
    id: record.id,
    name: record.name,
    category: record.category,
    src: URL.createObjectURL(record.blob),
    isCustom: true,
    storage: 'indexeddb',
    createdAt: record.createdAt,
  };
}

async function deleteFromIndexedDb(id) {
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore IndexedDB errors when item only existed on disk
  }
}

/**
 * Load all staff-uploaded suits from the project directory (public/attire/) first,
 * plus any legacy browser IndexedDB suits so nothing is lost.
 */
export async function getCustomAttires() {
  const seen = new Set();
  const items = [];
  let storageMode = 'indexeddb';

  try {
    const res = await fetch('/api/attire', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      storageMode = data?.storage === 'disk' ? 'disk' : 'manifest';
      const diskItems = [...(data?.mens || []), ...(data?.womens || [])];
      for (const item of diskItems) {
        if (!item?.id || seen.has(item.id)) continue;
        seen.add(item.id);
        items.push({
          ...item,
          isCustom: true,
          storage: 'disk',
        });
      }
    }
  } catch {
    // Fall back to static manifest if running without local Vite server
    try {
      const res = await fetch('/attire/attire.json', { cache: 'no-store' });
      if (res.ok) {
        const manifest = await res.json();
        const staticItems = [...(manifest?.mens || []), ...(manifest?.womens || [])];
        for (const item of staticItems) {
          if (!item?.id || seen.has(item.id)) continue;
          seen.add(item.id);
          items.push({ ...item, isCustom: true, storage: 'static' });
        }
      }
    } catch {
      // Ignore static fetch errors
    }
  }

  // Merge any legacy IndexedDB suits (e.g., uploaded before disk persistence was enabled)
  const localItems = await getIndexedDbAttires();
  for (const item of localItems) {
    if (!item?.id || seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
  }

  items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return { items, storageMode };
}

/**
 * Save a staff-uploaded transparent PNG suit permanently into the project folder (public/attire/).
 * Falls back cleanly to IndexedDB if running on a static host without the local Vite API.
 */
export async function saveCustomAttire({ name, category, file }) {
  const cleanName = (name || '').trim() || file.name.replace(/\.[^.]+$/, '');
  const dataUrl = await fileToDataUrl(file);

  try {
    const res = await fetch('/api/attire', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: cleanName,
        category,
        dataUrl,
      }),
    });
    if (res.ok) {
      const payload = await res.json();
      if (payload?.item) {
        return {
          ...payload.item,
          isCustom: true,
          storage: 'disk',
        };
      }
    }
  } catch {
    // Local disk API unreachable (e.g. static web host) — fall back to IndexedDB
  }

  return saveToIndexedDb({ name: cleanName, category, file });
}

/**
 * Delete a custom suit from the project directory (public/attire/) and IndexedDB.
 */
export async function deleteCustomAttire(id) {
  try {
    await fetch(`/api/attire/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  } catch {
    // Ignore network error if running statically
  }
  await deleteFromIndexedDb(id);
}
