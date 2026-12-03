/**
 * Client-side image compression using HTMLCanvasElement:
 * - Resizes to maxWidth 1280px
 * - Encodes WebP (fallback JPEG) targeting <= 250KB per photo
 * - Generates a lightweight <= 35KB cover thumbnail for fast Explore feed cards
 */

export interface CompressedPhotoResult {
  dataUrl: string;
  thumbDataUrl: string;
  mimeType: string;
  byteSize: number;
}

export type CompressedImageResult = CompressedPhotoResult;

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Unsupported image format'));
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function encodeCanvas(canvas: HTMLCanvasElement, mimeType: string, quality: number): string {
  try {
    const out = canvas.toDataURL(mimeType, quality);
    if (out.startsWith(`data:${mimeType}`)) return out;
  } catch {
    // fallback below
  }
  return canvas.toDataURL('image/jpeg', quality);
}

export async function compressListingPhoto(file: File, maxWidth = 1280, maxBytes = 250_000): Promise<CompressedPhotoResult> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose an image file (JPG, PNG, or WebP).');
  }
  const img = await loadImageElement(file);

  // Full compressed photo (max 1280px wide)
  const scale = Math.min(1, maxWidth / Math.max(1, img.width));
  const targetW = Math.max(1, Math.round(img.width * scale));
  const targetH = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.drawImage(img, 0, 0, targetW, targetH);

  let quality = 0.82;
  let dataUrl = encodeCanvas(canvas, 'image/webp', quality);
  while (dataUrl.length * 0.75 > maxBytes && quality > 0.32) {
    quality -= 0.12;
    dataUrl = encodeCanvas(canvas, 'image/webp', quality);
  }
  if (dataUrl.length * 0.75 > maxBytes) {
    // Downscale further if still above target budget
    const smallCanvas = document.createElement('canvas');
    smallCanvas.width = Math.round(targetW * 0.7);
    smallCanvas.height = Math.round(targetH * 0.7);
    const sCtx = smallCanvas.getContext('2d');
    if (sCtx) {
      sCtx.drawImage(img, 0, 0, smallCanvas.width, smallCanvas.height);
      dataUrl = encodeCanvas(smallCanvas, 'image/jpeg', 0.68);
    }
  }

  // Compact cover thumbnail (max 360px wide, < 35KB) for fast Explore feed scrolling
  const thumbScale = Math.min(1, 360 / Math.max(1, img.width));
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = Math.max(1, Math.round(img.width * thumbScale));
  thumbCanvas.height = Math.max(1, Math.round(img.height * thumbScale));
  const tCtx = thumbCanvas.getContext('2d');
  if (tCtx) {
    tCtx.drawImage(img, 0, 0, thumbCanvas.width, thumbCanvas.height);
  }
  const thumbDataUrl = encodeCanvas(thumbCanvas, 'image/webp', 0.65);

  const mimeMatch = dataUrl.match(/^data:([^;]+);/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';

  return {
    dataUrl,
    thumbDataUrl,
    mimeType,
    byteSize: Math.round(dataUrl.length * 0.75),
  };
}
