import { db } from './database';
import { isSafePreviewImageMime } from '../engine/security';

/**
 * Generates a compact 144x144 center-cropped JPEG thumbnail (~4-8 KB)
 * so canvas cards never decode multi-megapixel original photos into GPU/RAM.
 */
export async function generateThumbnailBlob(blob: Blob, maxPx = 144): Promise<Blob | undefined> {
  if (!isSafePreviewImageMime(blob.type || '')) return undefined;
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    const side = Math.min(img.width, img.height);
    if (side <= 0) return undefined;
    const sx = (img.width - side) / 2;
    const sy = (img.height - side) / 2;
    const target = Math.min(maxPx, side);
    const canvas = document.createElement('canvas');
    canvas.width = target;
    canvas.height = target;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, target, target);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, target, target);

    return await new Promise<Blob | undefined>((resolve) => {
      canvas.toBlob((res) => resolve(res ?? undefined), 'image/jpeg', 0.82);
    });
  } catch {
    return undefined;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Bounded LRU ObjectURL cache for tiny avatar thumbnails.
 * Eliminates churning URL.createObjectURL / revokeObjectURL on every React re-render
 * while capping memory strictly to MAX_ENTRIES small thumbnails.
 */
const MAX_THUMB_CACHE = 180;
const thumbCache = new Map<string, string>();
const inFlightThumbs = new Map<string, Promise<string | null>>();

function touchLru(id: string, url: string) {
  thumbCache.delete(id);
  thumbCache.set(id, url);
  if (thumbCache.size > MAX_THUMB_CACHE) {
    const oldestKey = thumbCache.keys().next().value;
    if (oldestKey) {
      const oldUrl = thumbCache.get(oldestKey);
      if (oldUrl) URL.revokeObjectURL(oldUrl);
      thumbCache.delete(oldestKey);
    }
  }
}

export function getCachedThumbUrl(mediaId: string): string | undefined {
  const existing = thumbCache.get(mediaId);
  if (existing) touchLru(mediaId, existing);
  return existing;
}

export async function loadThumbUrl(mediaId: string): Promise<string | null> {
  const cached = getCachedThumbUrl(mediaId);
  if (cached) return cached;

  const pending = inFlightThumbs.get(mediaId);
  if (pending) return pending;

  const task = (async (): Promise<string | null> => {
    try {
      const record = await db.mediaBlobs.get(mediaId);
      if (!record) return null;

      let thumb = record.thumbBlob;
      if (!thumb && isSafePreviewImageMime(record.blob.type)) {
        // Lazily backfill thumbnail once for migrated or imported photos
        thumb = await generateThumbnailBlob(record.blob, 144);
        if (thumb) {
          db.mediaBlobs.update(mediaId, { thumbBlob: thumb }).catch(() => {});
        }
      }

      const source = thumb ?? (isSafePreviewImageMime(record.blob.type) ? record.blob : null);
      if (!source) return null;
      const url = URL.createObjectURL(source);
      touchLru(mediaId, url);
      return url;
    } catch {
      return null;
    } finally {
      inFlightThumbs.delete(mediaId);
    }
  })();

  inFlightThumbs.set(mediaId, task);
  return task;
}

export function evictThumbUrl(mediaId: string): void {
  const url = thumbCache.get(mediaId);
  if (url) {
    URL.revokeObjectURL(url);
    thumbCache.delete(mediaId);
  }
}

export function clearThumbCache(): void {
  for (const url of thumbCache.values()) {
    URL.revokeObjectURL(url);
  }
  thumbCache.clear();
  inFlightThumbs.clear();
}

/** Reads a full-size binary blob on demand (e.g. for Lightbox, Audio player, PDF/ZIP export) */
export async function getMediaBlob(mediaId: string): Promise<Blob | null> {
  const record = await db.mediaBlobs.get(mediaId);
  return record?.blob ?? null;
}
