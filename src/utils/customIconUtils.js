import { db } from '../firebase';
import { doc, getDoc, setDoc } from 'firebase/firestore';

export const MAX_CUSTOM_ICONS = 25;
export const CUSTOM_ICON_DIMENSION = 128;
export const MAX_ICON_DATA_URL_LENGTH = 16384;
export const MAX_INPUT_FILE_BYTES = 10 * 1024 * 1024; // 10 MB input cap
export const MAX_ICON_URL_LENGTH = 500;
export const MAX_RECENT_URL_ICONS = 15;

const PACK_CACHE_PREFIX = 'reinventory_custom_icons_v1_';
const RECENT_URLS_KEY = 'reinventory_recent_url_icons_v1';
const PACK_CACHE_TTL_MS = 1000 * 60 * 60 * 24; // 24 hours
const MISS_REFETCH_COOLDOWN_MS = 30 * 1000; // 30 seconds cooldown for missing icon IDs

const memoryPacks = new Map(); // uid -> { timestamp: number, icons: Array }
const inflightFetches = new Map(); // uid -> Promise<Array>
const recentMissRefetches = new Map(); // `${uid}:${iconId}` -> timestamp
const packListeners = new Set(); // () => void

function notifyPackListeners() {
  packListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Ignore individual subscriber errors
    }
  });
}

export function subscribeToCustomIconPacks(listener) {
  packListeners.add(listener);
  return () => {
    packListeners.delete(listener);
  };
}

/**
 * Resets in-memory custom icon caches (primarily for unit tests).
 */
export function resetCustomIconCache() {
  memoryPacks.clear();
  inflightFetches.clear();
  recentMissRefetches.clear();
}

/**
 * Validates an external HTTPS icon URL.
 */
export function isValidExternalIconUrl(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_ICON_URL_LENGTH) return false;
  if (!trimmed.startsWith('https://')) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

/**
 * Parses an item.icon string into a structured descriptor:
 * - Built-in SVG: "broadsword" -> { kind: 'builtin', iconName: 'broadsword', mode: 'silhouette' }
 * - Uploaded custom icon: "custom:{uid}:{iconId}[:silhouette|:color]" -> { kind: 'custom', uid, iconId, mode }
 * - External URL icon: "url:{silhouette|color}:{httpsUrl}" -> { kind: 'url', src, mode }
 */
export function parseIconValue(iconValue) {
  if (!iconValue || typeof iconValue !== 'string') return null;

  if (iconValue.startsWith('custom:')) {
    const parts = iconValue.split(':');
    const uid = parts[1] || '';
    const iconId = parts[2] || '';
    const rawMode = parts[3];
    if (!uid || !iconId) return null;
    const mode = rawMode === 'color' ? 'color' : rawMode === 'silhouette' ? 'silhouette' : null;
    return { kind: 'custom', uid, iconId, mode };
  }

  if (iconValue.startsWith('url:')) {
    const match = iconValue.match(/^url:(silhouette|color):(https:\/\/.+)$/);
    if (!match) return null;
    const [, mode, src] = match;
    if (!isValidExternalIconUrl(src)) return null;
    return { kind: 'url', mode, src: src.trim() };
  }

  return { kind: 'builtin', iconName: iconValue, mode: 'silhouette' };
}

export function formatCustomIconValue(uid, iconId, mode = 'silhouette') {
  const safeMode = mode === 'color' ? 'color' : 'silhouette';
  return `custom:${uid}:${iconId}:${safeMode}`;
}

export function formatUrlIconValue(url, mode = 'silhouette') {
  const trimmed = String(url || '').trim();
  if (!isValidExternalIconUrl(trimmed)) {
    throw new Error('Enter a valid https:// image URL (up to 500 characters).');
  }
  const safeMode = mode === 'color' ? 'color' : 'silhouette';
  return `url:${safeMode}:${trimmed}`;
}

export function isColorIconValue(iconValue) {
  const parsed = parseIconValue(iconValue);
  return parsed?.mode === 'color';
}

// --- LocalStorage Helpers ---

function readPackFromStorage(uid) {
  try {
    const raw = localStorage.getItem(`${PACK_CACHE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.icons) || typeof parsed.timestamp !== 'number') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writePackToStorage(uid, icons) {
  const record = { timestamp: Date.now(), icons };
  memoryPacks.set(uid, record);
  try {
    localStorage.setItem(`${PACK_CACHE_PREFIX}${uid}`, JSON.stringify(record));
  } catch {
    // Ignore storage quota errors; memory cache still works
  }
}

export function getCachedUserIconPack(uid) {
  if (!uid) return null;
  if (memoryPacks.has(uid)) {
    return memoryPacks.get(uid).icons;
  }
  const stored = readPackFromStorage(uid);
  if (stored) {
    memoryPacks.set(uid, stored);
    return stored.icons;
  }
  return null;
}

/**
 * Fetches a user's custom icon pack from cache or Firestore.
 */
export async function fetchUserIconPack(uid, { forceRefresh = false } = {}) {
  if (!uid) return [];

  if (!forceRefresh) {
    const mem = memoryPacks.get(uid) || readPackFromStorage(uid);
    if (mem && Date.now() - mem.timestamp < PACK_CACHE_TTL_MS) {
      memoryPacks.set(uid, mem);
      return mem.icons;
    }
  }

  if (inflightFetches.has(uid)) {
    return inflightFetches.get(uid);
  }

  const fetchPromise = (async () => {
    try {
      const packRef = doc(db, 'users', uid, 'customIcons', 'pack');
      const snap = await getDoc(packRef);
      const icons = snap.exists() && Array.isArray(snap.data()?.icons) ? snap.data().icons : [];
      writePackToStorage(uid, icons);
      notifyPackListeners();
      return icons;
    } catch (error) {
      const fallback = getCachedUserIconPack(uid);
      if (fallback) return fallback;
      throw error;
    } finally {
      inflightFetches.delete(uid);
    }
  })();

  inflightFetches.set(uid, fetchPromise);
  return fetchPromise;
}

/**
 * Resolves a single custom icon entry by (uid, iconId), refetching once if the iconId
 * is missing from a previously cached pack (e.g. when a party member just uploaded a new icon).
 */
export async function resolveCustomIconEntry(uid, iconId) {
  if (!uid || !iconId) return null;
  const pack = await fetchUserIconPack(uid);
  const found = pack.find((item) => item.id === iconId);
  if (found) return found;

  const missKey = `${uid}:${iconId}`;
  const lastMiss = recentMissRefetches.get(missKey) || 0;
  if (Date.now() - lastMiss < MISS_REFETCH_COOLDOWN_MS) {
    return null;
  }
  recentMissRefetches.set(missKey, Date.now());

  const refreshed = await fetchUserIconPack(uid, { forceRefresh: true });
  return refreshed.find((item) => item.id === iconId) || null;
}

/**
 * Saves a newly uploaded custom icon to users/{uid}/customIcons/pack.
 */
export async function saveUserCustomIcon(uid, { name, src, mode = 'silhouette' }) {
  if (!uid) throw new Error('You must be signed in to upload custom icons.');
  const cleanName = sanitizeIconName(name);
  const safeMode = mode === 'color' ? 'color' : 'silhouette';

  if (
    typeof src !== 'string' ||
    src.length > MAX_ICON_DATA_URL_LENGTH ||
    !/^data:image\/(webp|png);base64,[A-Za-z0-9+/=]+$/.test(src)
  ) {
    throw new Error('Compressed icon data is invalid or exceeds the 16 KB limit.');
  }

  const existing = await fetchUserIconPack(uid, { forceRefresh: true });
  if (existing.length >= MAX_CUSTOM_ICONS) {
    throw new Error(`You have reached the limit of ${MAX_CUSTOM_ICONS} uploaded icons. Delete an unused icon or use an image URL instead.`);
  }

  const id = generateShortId();
  const newIcon = { id, name: cleanName, src, mode: safeMode };
  const nextIcons = [newIcon, ...existing];

  const packRef = doc(db, 'users', uid, 'customIcons', 'pack');
  await setDoc(packRef, {
    icons: nextIcons,
    updatedAt: Date.now(),
  });

  writePackToStorage(uid, nextIcons);
  notifyPackListeners();
  return newIcon;
}

/**
 * Deletes an uploaded custom icon from users/{uid}/customIcons/pack.
 */
export async function deleteUserCustomIcon(uid, iconId) {
  if (!uid || !iconId) throw new Error('Missing user or icon ID.');
  const existing = await fetchUserIconPack(uid, { forceRefresh: true });
  const nextIcons = existing.filter((icon) => icon.id !== iconId);

  const packRef = doc(db, 'users', uid, 'customIcons', 'pack');
  await setDoc(packRef, {
    icons: nextIcons,
    updatedAt: Date.now(),
  });

  writePackToStorage(uid, nextIcons);
  notifyPackListeners();
  return nextIcons;
}

// --- Recent URL Icons (Local convenience, 0 Firestore storage) ---

export function getRecentUrlIcons() {
  try {
    const raw = localStorage.getItem(RECENT_URLS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry) => entry && isValidExternalIconUrl(entry.src));
  } catch {
    return [];
  }
}

export function saveRecentUrlIcon({ name, src, mode = 'silhouette' }) {
  const trimmed = String(src || '').trim();
  if (!isValidExternalIconUrl(trimmed)) return getRecentUrlIcons();
  const safeMode = mode === 'color' ? 'color' : 'silhouette';
  const cleanName = sanitizeIconName(name || deriveNameFromUrl(trimmed));
  const current = getRecentUrlIcons().filter((entry) => entry.src !== trimmed);
  const next = [{ src: trimmed, name: cleanName, mode: safeMode }, ...current].slice(0, MAX_RECENT_URL_ICONS);
  try {
    localStorage.setItem(RECENT_URLS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

export function removeRecentUrlIcon(src) {
  const next = getRecentUrlIcons().filter((entry) => entry.src !== src);
  try {
    localStorage.setItem(RECENT_URLS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

// --- Image Loading & Smooth 128x128 Compression ---

export function sanitizeIconName(rawName) {
  const cleaned = String(rawName || '')
    .replace(/\.[^/.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
  return cleaned || 'Custom icon';
}

function deriveNameFromUrl(url) {
  try {
    const pathname = new URL(url).pathname;
    const segment = pathname.split('/').filter(Boolean).pop() || 'Linked icon';
    return sanitizeIconName(decodeURIComponent(segment));
  } catch {
    return 'Linked icon';
  }
}

function generateShortId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`.slice(0, 12);
}

/**
 * Decodes an uploaded image File into an HTMLImageElement.
 */
export function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('Select an image file first.'));
      return;
    }
    if (!file.type || !file.type.startsWith('image/')) {
      reject(new Error('Only image files (PNG, JPG, WebP, GIF, SVG) are supported.'));
      return;
    }
    if (file.size > MAX_INPUT_FILE_BYTES) {
      reject(new Error('Image file is too large (max 10 MB).'));
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      if (!img.naturalWidth || !img.naturalHeight) {
        reject(new Error('Could not read image dimensions.'));
        return;
      }
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not decode this image file.'));
    };
    img.src = objectUrl;
  });
}

/**
 * Checks whether at least 3 of the 4 corners of an image are opaque near-white,
 * indicating a solid white background that usually looks better knocked out for icons.
 */
export function detectOpaqueWhiteCorners(img) {
  try {
    const sampleSize = 64;
    const canvas = document.createElement('canvas');
    canvas.width = sampleSize;
    canvas.height = sampleSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;

    ctx.drawImage(img, 0, 0, sampleSize, sampleSize);
    const { data } = ctx.getImageData(0, 0, sampleSize, sampleSize);
    const corners = [
      [0, 0],
      [sampleSize - 1, 0],
      [0, sampleSize - 1],
      [sampleSize - 1, sampleSize - 1],
    ];

    let whiteCornerCount = 0;
    for (const [x, y] of corners) {
      const idx = (y * sampleSize + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];
      if (a > 245 && r > 238 && g > 238 && b > 238) {
        whiteCornerCount += 1;
      }
    }
    return whiteCornerCount >= 3;
  } catch {
    return false;
  }
}

function drawSmoothContained(source, targetDimension) {
  const srcW = source.naturalWidth || source.width;
  const srcH = source.naturalHeight || source.height;
  const scale = Math.min(targetDimension / srcW, targetDimension / srcH);
  const finalW = Math.max(1, Math.round(srcW * scale));
  const finalH = Math.max(1, Math.round(srcH * scale));

  // Step down in halves from high-res sources to avoid bilinear aliasing/pixelation
  let currentSource = source;
  let curW = srcW;
  let curH = srcH;
  while (curW * 0.5 > finalW && curH * 0.5 > finalH) {
    const nextW = Math.max(finalW, Math.round(curW * 0.5));
    const nextH = Math.max(finalH, Math.round(curH * 0.5));
    const stepCanvas = document.createElement('canvas');
    stepCanvas.width = nextW;
    stepCanvas.height = nextH;
    const stepCtx = stepCanvas.getContext('2d');
    if (!stepCtx) break;
    stepCtx.imageSmoothingEnabled = true;
    stepCtx.imageSmoothingQuality = 'high';
    stepCtx.drawImage(currentSource, 0, 0, nextW, nextH);
    currentSource = stepCanvas;
    curW = nextW;
    curH = nextH;
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetDimension;
  canvas.height = targetDimension;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context is unavailable.');

  ctx.clearRect(0, 0, targetDimension, targetDimension);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const offsetX = Math.round((targetDimension - finalW) / 2);
  const offsetY = Math.round((targetDimension - finalH) / 2);
  ctx.drawImage(currentSource, offsetX, offsetY, finalW, finalH);
  return { canvas, ctx };
}

function knockOutWhiteBackground(ctx, dimension) {
  const imageData = ctx.getImageData(0, 0, dimension, dimension);
  const { data } = imageData;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const a = data[i + 3];
    if (a === 0) continue;
    const minChannel = Math.min(r, g, b);
    const maxChannel = Math.max(r, g, b);
    // Target near-neutral white/very light gray pixels with soft alpha ramp
    if (minChannel > 220 && maxChannel - minChannel < 28) {
      const lum = (r + g + b) / 3;
      const factor = Math.max(0, Math.min(1, (248 - lum) / 26));
      data[i + 3] = Math.round(a * factor);
    }
  }
  ctx.putImageData(imageData, 0, 0);
}

/**
 * Renders an HTMLImageElement to a smooth 128x128 WebP (or PNG fallback) Base64 Data URL
 * guaranteed to fit within MAX_ICON_DATA_URL_LENGTH (16 KB).
 */
export function renderImageToIconDataUrl(img, { removeWhiteBg = false } = {}) {
  const attempts = [
    { dim: CUSTOM_ICON_DIMENSION, mime: 'image/webp', quality: 0.82 },
    { dim: CUSTOM_ICON_DIMENSION, mime: 'image/webp', quality: 0.65 },
    { dim: 96, mime: 'image/webp', quality: 0.65 },
    { dim: 64, mime: 'image/webp', quality: 0.6 },
    { dim: 64, mime: 'image/png', quality: undefined },
  ];

  for (const { dim, mime, quality } of attempts) {
    const { canvas, ctx } = drawSmoothContained(img, dim);
    if (removeWhiteBg) {
      knockOutWhiteBackground(ctx, dim);
    }
    const dataUrl = quality !== undefined ? canvas.toDataURL(mime, quality) : canvas.toDataURL(mime);
    if (
      typeof dataUrl === 'string' &&
      dataUrl.length <= MAX_ICON_DATA_URL_LENGTH &&
      /^data:image\/(webp|png);base64,[A-Za-z0-9+/=]+$/.test(dataUrl)
    ) {
      return dataUrl;
    }
  }

  throw new Error('This image is too detailed to compress under 16 KB. Try a simpler icon image.');
}
