export interface CompressedImageResult {
  dataUrl: string;
  width: number;
  height: number;
  sizeBytes: number;
}

const DEFAULT_MAX_WIDTH = 896;
const DEFAULT_JPEG_QUALITY = 0.72;

/**
 * Compresses an uploaded/captured image file locally on the device
 * (max longest edge 896px, JPEG quality 0.72) for fast & reliable mobile Gemini Vision analysis.
 */
export async function compressImageFile(
  file: File,
  maxLongestEdge = DEFAULT_MAX_WIDTH,
  quality = DEFAULT_JPEG_QUALITY
): Promise<CompressedImageResult> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const scale = Math.min(1, maxLongestEdge / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable');
    }
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const sizeBytes = estimateDataUrlBytes(dataUrl);
    return { dataUrl, width, height, sizeBytes };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Re-encodes a data URL to compact JPEG (e.g. 640px / quality 0.62) so
 * cloud Firestore documents safely remain well below the 1MB limit.
 */
export async function compressDataUrlForCloud(
  dataUrl: string,
  maxLongestEdge = 640,
  quality = 0.62
): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return dataUrl;
  try {
    const img = await loadImage(dataUrl);
    const scale = Math.min(1, maxLongestEdge / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', quality);
  } catch {
    return dataUrl;
  }
}

export function createDemoStagePhoto(
  stage: 'LOGISTICS' | 'DESCENT',
  variantIndex: number
): CompressedImageResult {
  const width = 960;
  const height = 640;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { dataUrl: '', width, height, sizeBytes: 0 };
  }

  ctx.fillStyle = stage === 'LOGISTICS' ? '#EAE9DD' : '#E5E1D4';
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = 'rgba(38, 63, 53, 0.08)';
  ctx.lineWidth = 2;
  ctx.strokeRect(48, 48, width - 96, height - 96);

  const drawBottle = (x: number, y: number, w: number, h: number, tint: string) => {
    ctx.fillStyle = tint;
    ctx.fillRect(x, y + h * 0.16, w, h * 0.84);
    ctx.fillStyle = '#263F35';
    ctx.fillRect(x + w * 0.28, y, w * 0.44, h * 0.16);
  };

  const drawPacket = (x: number, y: number, w: number, h: number, tint: string) => {
    ctx.fillStyle = tint;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(38,63,53,0.28)';
    ctx.strokeRect(x + 8, y + 8, w - 16, h - 16);
  };

  const drawCan = (x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = '#9EA9A2';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#607565';
    ctx.fillRect(x, y + h * 0.25, w, h * 0.45);
  };

  if (stage === 'LOGISTICS') {
    if (variantIndex % 2 === 0) {
      drawBottle(95, 110, 110, 290, '#B9CCC1');
      drawBottle(245, 225, 110, 275, '#B9CCC1');
      drawPacket(415, 115, 190, 200, '#D4B696');
      drawCan(660, 160, 115, 175);
      drawPacket(420, 360, 210, 165, '#C4CEBC');
    } else {
      drawPacket(130, 140, 210, 210, '#D4B696');
      drawPacket(380, 150, 200, 190, '#C4CEBC');
      drawBottle(640, 120, 120, 300, '#B9CCC1');
    }
  } else {
    drawBottle(120, 140, 110, 260, '#B9CCC1');
    drawPacket(280, 150, 220, 185, '#D4B696');
    drawCan(550, 165, 110, 170);
    drawPacket(700, 170, 150, 200, '#C8BCA7');
  }

  const dataUrl = canvas.toDataURL('image/jpeg', 0.75);
  return {
    dataUrl,
    width,
    height,
    sizeBytes: estimateDataUrlBytes(dataUrl),
  };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image'));
    img.src = src;
  });
}

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return dataUrl.length;
  const base64Len = dataUrl.length - commaIdx - 1;
  return Math.round((base64Len * 3) / 4);
}
