import * as ort from 'onnxruntime-web';
import { CV_CLASS_KEYS } from '../constants/mountains';
import type { DetectedBoundingBox, WasteClassId } from '../types/huluguard';
import { generateUuid } from '../utils/hikerDomain';

const MODEL_PATH = '/models/best.onnx';
const LABELS_PATH = '/models/labels.txt';
const INPUT_SIZE = 640;
export const DEFAULT_CONF_THRESHOLD = 0.35;
export const DEFAULT_IOU_THRESHOLD = 0.45;

let cachedSession: ort.InferenceSession | null = null;
let cachedLabels: WasteClassId[] | null = null;
let modelAvailabilityChecked = false;
let modelAvailable = false;
let customModelLoadedName: string | null = null;

export interface OnnxRuntimeStatus {
  available: boolean;
  customModelName: string | null;
  reason?: string;
  labels: WasteClassId[];
}

function configureOnnxWasmEnv() {
  ort.env.wasm.wasmPaths = '/ort/';
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.simd = true;
}

export async function loadCustomOnnxModelFromFile(
  file: File
): Promise<{ ok: boolean; message?: string }> {
  try {
    const bytes = await file.arrayBuffer();
    if (bytes.byteLength < 1024) {
      return { ok: false, message: 'INVALID_ONNX_FILE_SIZE' };
    }
    configureOnnxWasmEnv();
    const session = await ort.InferenceSession.create(bytes, {
      executionProviders: ['wasm'],
    });
    cachedSession = session;
    modelAvailabilityChecked = true;
    modelAvailable = true;
    customModelLoadedName = file.name;
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'ONNX_SESSION_INIT_FAILED',
    };
  }
}

export async function loadOnnxLabels(): Promise<WasteClassId[]> {
  if (cachedLabels) return cachedLabels;
  try {
    const resp = await fetch(LABELS_PATH, { cache: 'force-cache' });
    const ct = resp.headers.get('content-type') ?? '';
    if (!resp.ok || ct.includes('text/html')) {
      cachedLabels = [...CV_CLASS_KEYS];
      return cachedLabels;
    }
    const text = await resp.text();
    const lines = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean) as WasteClassId[];
    const valid = lines.filter((line) => CV_CLASS_KEYS.includes(line));
    cachedLabels = valid.length === 9 ? valid : [...CV_CLASS_KEYS];
    return cachedLabels;
  } catch {
    cachedLabels = [...CV_CLASS_KEYS];
    return cachedLabels;
  }
}

export async function checkOnnxModelAvailability(): Promise<OnnxRuntimeStatus> {
  const labels = await loadOnnxLabels();
  if (modelAvailabilityChecked) {
    return {
      available: modelAvailable,
      customModelName: customModelLoadedName,
      labels,
      reason: modelAvailable ? undefined : 'MODEL_WEIGHTS_NOT_PRESENT',
    };
  }

  modelAvailabilityChecked = true;
  try {
    const resp = await fetch(MODEL_PATH, { method: 'HEAD' });
    const ct = (resp.headers.get('content-type') ?? '').toLowerCase();
    const len = Number(resp.headers.get('content-length') ?? '0');
    // Guard against SPA HTML fallback returning 200 text/html for missing binary weights
    if (!resp.ok || ct.includes('text/html') || (len > 0 && len < 1024)) {
      modelAvailable = false;
      return {
        available: false,
        customModelName: null,
        labels,
        reason: 'MODEL_WEIGHTS_NOT_PRESENT',
      };
    }
    modelAvailable = true;
    return { available: true, customModelName: null, labels };
  } catch {
    modelAvailable = false;
    return {
      available: false,
      customModelName: null,
      labels,
      reason: 'MODEL_FETCH_OFFLINE',
    };
  }
}

async function getOrCreateSession(): Promise<ort.InferenceSession | null> {
  if (cachedSession) return cachedSession;
  const status = await checkOnnxModelAvailability();
  if (!status.available) return null;

  try {
    const resp = await fetch(MODEL_PATH);
    const ct = (resp.headers.get('content-type') ?? '').toLowerCase();
    if (!resp.ok || ct.includes('text/html')) {
      modelAvailable = false;
      return null;
    }
    const bytes = await resp.arrayBuffer();
    if (bytes.byteLength < 1024) {
      modelAvailable = false;
      return null;
    }
    configureOnnxWasmEnv();
    cachedSession = await ort.InferenceSession.create(bytes, {
      executionProviders: ['wasm'],
    });
    return cachedSession;
  } catch {
    modelAvailable = false;
    return null;
  }
}

function loadDataUrlImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image for ONNX inference'));
    img.src = dataUrl;
  });
}

function iouBox(
  a: [number, number, number, number],
  b: [number, number, number, number]
): number {
  const ax2 = a[0] + a[2];
  const ay2 = a[1] + a[3];
  const bx2 = b[0] + b[2];
  const by2 = b[1] + b[3];
  const ix1 = Math.max(a[0], b[0]);
  const iy1 = Math.max(a[1], b[1]);
  const ix2 = Math.min(ax2, bx2);
  const iy2 = Math.min(ay2, by2);
  const inter = Math.max(0, ix2 - ix1) * Math.max(0, iy2 - iy1);
  const union = a[2] * a[3] + b[2] * b[3] - inter;
  return union > 0 ? inter / union : 0;
}

export interface DecodeYoloOptions {
  confThreshold?: number;
  iouThreshold?: number;
}

/**
 * Decodes YOLO11 ONNX [1, 4 + numClasses, numBoxes] output tensor and applies NMS.
 * Never fabricates classes: returns [] when no boxes pass confidence threshold.
 */
export function decodeYolo11Output(
  data: Float32Array,
  dims: readonly number[],
  labels: WasteClassId[],
  letterbox: { scale: number; padX: number; padY: number; origW: number; origH: number },
  options: DecodeYoloOptions = {}
): DetectedBoundingBox[] {
  const confThreshold = options.confThreshold ?? DEFAULT_CONF_THRESHOLD;
  const iouThreshold = options.iouThreshold ?? DEFAULT_IOU_THRESHOLD;
  const numClasses = labels.length;
  const channels = dims[1] ?? 4 + numClasses;
  const numBoxes = dims[2] ?? 8400;
  if (
    numClasses === 0 ||
    channels < 4 + numClasses ||
    numBoxes <= 0 ||
    data.length < channels * numBoxes ||
    letterbox.scale <= 0 ||
    letterbox.origW <= 0 ||
    letterbox.origH <= 0
  ) {
    return [];
  }

  const candidates: Array<{
    class_name: WasteClassId;
    confidence: number;
    bbox: [number, number, number, number];
  }> = [];

  for (let i = 0; i < numBoxes; i++) {
    let bestScore = 0;
    let bestClassIdx = -1;
    for (let c = 0; c < numClasses; c++) {
      const score = data[(4 + c) * numBoxes + i];
      if (Number.isFinite(score) && score > bestScore) {
        bestScore = score;
        bestClassIdx = c;
      }
    }
    if (bestClassIdx < 0 || bestScore < confThreshold) continue;

    const cx = data[0 * numBoxes + i];
    const cy = data[1 * numBoxes + i];
    const w = data[2 * numBoxes + i];
    const h = data[3 * numBoxes + i];
    if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(w) || !Number.isFinite(h)) {
      continue;
    }
    if (w <= 0 || h <= 0) continue;

    const x1 = (cx - w / 2 - letterbox.padX) / letterbox.scale / letterbox.origW;
    const y1 = (cy - h / 2 - letterbox.padY) / letterbox.scale / letterbox.origH;
    const bw = w / letterbox.scale / letterbox.origW;
    const bh = h / letterbox.scale / letterbox.origH;

    const clampedX = Math.max(0, Math.min(0.98, x1));
    const clampedY = Math.max(0, Math.min(0.98, y1));
    const clampedW = Math.max(0.02, Math.min(1 - clampedX, bw));
    const clampedH = Math.max(0.02, Math.min(1 - clampedY, bh));

    const label = labels[bestClassIdx];
    if (!label) continue;

    candidates.push({
      class_name: label,
      confidence: Math.round(Math.min(1, bestScore) * 100) / 100,
      bbox: [clampedX, clampedY, clampedW, clampedH],
    });
  }

  candidates.sort((a, b) => b.confidence - a.confidence);
  const kept: DetectedBoundingBox[] = [];

  for (const cand of candidates) {
    const overlaps = kept.some(
      (k) => k.class_name === cand.class_name && iouBox(k.bbox, cand.bbox) > iouThreshold
    );
    if (!overlaps) {
      kept.push({
        id: generateUuid(),
        class_name: cand.class_name,
        confidence: cand.confidence,
        bbox: cand.bbox,
      });
    }
    if (kept.length >= 25) break;
  }

  return kept;
}

export async function runOnnxYoloInference(dataUrl: string): Promise<{
  ok: boolean;
  detections: DetectedBoundingBox[];
  reason?: string;
}> {
  const session = await getOrCreateSession();
  if (!session) {
    return { ok: false, detections: [], reason: 'MODEL_WEIGHTS_NOT_PRESENT' };
  }

  try {
    const labels = await loadOnnxLabels();
    const img = await loadDataUrlImage(dataUrl);
    const origW = img.naturalWidth || img.width || INPUT_SIZE;
    const origH = img.naturalHeight || img.height || INPUT_SIZE;

    const scale = Math.min(INPUT_SIZE / origW, INPUT_SIZE / origH);
    const drawW = Math.round(origW * scale);
    const drawH = Math.round(origH * scale);
    const padX = Math.floor((INPUT_SIZE - drawW) / 2);
    const padY = Math.floor((INPUT_SIZE - drawH) / 2);

    const canvas = document.createElement('canvas');
    canvas.width = INPUT_SIZE;
    canvas.height = INPUT_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { ok: false, detections: [], reason: 'CANVAS_UNAVAILABLE' };
    }

    ctx.fillStyle = '#727272';
    ctx.fillRect(0, 0, INPUT_SIZE, INPUT_SIZE);
    ctx.drawImage(img, padX, padY, drawW, drawH);

    const pixels = ctx.getImageData(0, 0, INPUT_SIZE, INPUT_SIZE).data;
    const floatData = new Float32Array(3 * INPUT_SIZE * INPUT_SIZE);
    const planeSize = INPUT_SIZE * INPUT_SIZE;

    for (let i = 0; i < planeSize; i++) {
      floatData[i] = pixels[i * 4] / 255;
      floatData[planeSize + i] = pixels[i * 4 + 1] / 255;
      floatData[2 * planeSize + i] = pixels[i * 4 + 2] / 255;
    }

    const inputName = session.inputNames[0] ?? 'images';
    const tensor = new ort.Tensor('float32', floatData, [1, 3, INPUT_SIZE, INPUT_SIZE]);
    const outputs = await session.run({ [inputName]: tensor });
    const firstOutput = outputs[session.outputNames[0] ?? 'output0'];
    const raw = firstOutput.data as Float32Array;
    const detections = decodeYolo11Output(raw, firstOutput.dims, labels, {
      scale,
      padX,
      padY,
      origW,
      origH,
    });

    return { ok: true, detections };
  } catch (err) {
    return {
      ok: false,
      detections: [],
      reason: err instanceof Error ? err.message : 'ONNX_INFERENCE_FAILED',
    };
  }
}
