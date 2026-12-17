const ACCEPTED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const MAX_FILE_BYTES = 25 * 1024 * 1024; // 25 MB upload safety limit
const MAX_RENDER_DIMENSION = 2048;       // Safe GPU/Canvas2D texture bound

export interface LoadedUserImage {
  dataUrl: string;
  name: string;
  width: number;
  height: number;
}

export async function processUploadedPhoto(file: File): Promise<LoadedUserImage> {
  if (!ACCEPTED_MIME_TYPES.has(file.type)) {
    throw new Error('Please choose a JPG, PNG, or WebP photograph.');
  }

  if (file.size > MAX_FILE_BYTES) {
    throw new Error('Image exceeds 25 MB. Please choose a smaller photograph.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;

    if (srcW < 1 || srcH < 1) {
      throw new Error('The selected image could not be decoded.');
    }

    const scale = Math.min(1, MAX_RENDER_DIMENSION / Math.max(srcW, srcH));
    const targetW = Math.max(1, Math.round(srcW * scale));
    const targetH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D is unavailable for image processing.');
    }

    ctx.drawImage(img, 0, 0, targetW, targetH);

    // Export as crisp compressed local URL/dataURL so source File object URL can be freed
    const outputMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    const dataUrl = canvas.toDataURL(outputMime, 0.92);

    return {
      dataUrl,
      name: file.name.replace(/\.[^/.]+$/, '') || 'Uploaded Photo',
      width: targetW,
      height: targetH,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image source.'));
    img.src = src;
  });
}
