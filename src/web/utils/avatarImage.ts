/**
 * On-device Avatar Center-Crop & Compression Utility
 *
 * - Decodes uploaded image via EXIF-safe `createImageBitmap` (with `HTMLImageElement` fallback).
 * - Center-crops to a square and scales to 256×256 on an offscreen canvas.
 * - Compresses to WebP (0.85 quality, falling back to JPEG 0.85) so local storage quota is never threatened.
 * - Always releases GPU ImageBitmap memory inside `finally`.
 */

export function getInitialsMonogram(displayName?: string | null): string {
  const cleaned = (displayName ?? '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return 'H';
  const parts = cleaned.split(' ').filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read this image file.'));
    img.src = url;
  });
}

export async function processAvatarFileToDataUri(file: File): Promise<string> {
  if (!file.type || !file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (JPG, PNG, or WebP).');
  }
  if (file.size > 25 * 1024 * 1024) {
    throw new Error('Image is too large (over 25 MB). Please choose a smaller photo.');
  }

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to prepare image cropper.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  let drew = false;
  if (typeof createImageBitmap === 'function') {
    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = await createImageBitmap(file);
      const sw = Math.min(bitmap.width, bitmap.height);
      const sx = (bitmap.width - sw) / 2;
      const sy = (bitmap.height - sw) / 2;
      ctx.drawImage(bitmap, sx, sy, sw, sw, 0, 0, size, size);
      drew = true;
    } catch {
      drew = false;
    } finally {
      bitmap?.close();
    }
  }

  if (!drew) {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await loadImageElement(objectUrl);
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      const sw = Math.min(w, h);
      const sx = (w - sw) / 2;
      const sy = (h - sw) / 2;
      ctx.drawImage(img, sx, sy, sw, sw, 0, 0, size, size);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  const webp = canvas.toDataURL('image/webp', 0.85);
  if (webp.startsWith('data:image/webp') && webp.length < 180_000) {
    return webp;
  }
  const jpeg = canvas.toDataURL('image/jpeg', 0.85);
  if (jpeg.length > 220_000) {
    return canvas.toDataURL('image/jpeg', 0.72);
  }
  return jpeg;
}
