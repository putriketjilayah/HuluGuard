import type {
  DetectedBoundingBox,
  HotspotAiAnalysis,
  HotspotClassId,
  HotspotSeverity,
  LanguageCode,
  PhotoStage,
} from '../types/huluguard';
import { generateUuid } from '../utils/hikerDomain';
import { parseGeminiHotspotJson } from '../utils/hotspotDomain';
import { runOnnxYoloInference } from './onnxInferenceService';

export interface DetectionResult {
  detections: DetectedBoundingBox[];
  mode: 'DEMO' | 'ONNX';
}

/**
 * Stage 5 + Stage 2 hybrid local Computer Vision:
 * 1. When dataUrl is provided and /models/best.onnx weights exist, runs real
 *    onnxruntime-web WASM YOLO11n inference completely inside the browser.
 * 2. When /models/best.onnx is not present yet or offline without model weights,
 *    falls back cleanly to deterministic local bounding-box demo detections.
 * Never calls external cloud APIs or Gemini for logistics/descent photos.
 */
export async function detectPhotoItemsLocal(params: {
  stage: PhotoStage;
  variantSeed: number;
  isDemoSample?: boolean;
  dataUrl?: string;
}): Promise<DetectionResult> {
  if (params.dataUrl && !params.isDemoSample) {
    try {
      const onnxRes = await runOnnxYoloInference(params.dataUrl);
      if (onnxRes.ok) {
        return {
          mode: 'ONNX',
          detections: onnxRes.detections,
        };
      }
    } catch {
      // Fall through cleanly to local deterministic fallback
    }
  }

  // Deterministic bounding boxes matching the 9-class YOLO11n schema
  if (params.stage === 'LOGISTICS') {
    if (params.variantSeed % 2 === 0) {
      return {
        mode: 'DEMO',
        detections: [
          {
            id: generateUuid(),
            class_name: 'plastic_bottle',
            confidence: 0.93,
            bbox: [0.09, 0.16, 0.13, 0.46],
          },
          {
            id: generateUuid(),
            class_name: 'plastic_bottle',
            confidence: 0.9,
            bbox: [0.25, 0.34, 0.13, 0.44],
          },
          {
            id: generateUuid(),
            class_name: 'plastic_packaging',
            confidence: 0.87,
            bbox: [0.42, 0.16, 0.22, 0.34],
          },
          {
            id: generateUuid(),
            class_name: 'metal_can',
            confidence: 0.91,
            bbox: [0.68, 0.24, 0.14, 0.3],
          },
          {
            id: generateUuid(),
            class_name: 'carton_packaging',
            confidence: 0.84,
            bbox: [0.43, 0.55, 0.24, 0.27],
          },
        ],
      };
    }

    return {
      mode: 'DEMO',
      detections: [
        {
          id: generateUuid(),
          class_name: 'plastic_packaging',
          confidence: 0.89,
          bbox: [0.12, 0.2, 0.24, 0.36],
        },
        {
          id: generateUuid(),
          class_name: 'carton_packaging',
          confidence: 0.85,
          bbox: [0.38, 0.22, 0.23, 0.32],
        },
        {
          id: generateUuid(),
          class_name: 'plastic_bottle',
          confidence: 0.92,
          bbox: [0.65, 0.17, 0.15, 0.49],
        },
      ],
    };
  }

  // DESCENT stage detections
  if (params.variantSeed % 2 === 0) {
    return {
      mode: 'DEMO',
      detections: [
        {
          id: generateUuid(),
          class_name: 'plastic_bottle',
          confidence: 0.91,
          bbox: [0.11, 0.2, 0.14, 0.44],
        },
        {
          id: generateUuid(),
          class_name: 'plastic_packaging',
          confidence: 0.88,
          bbox: [0.28, 0.22, 0.25, 0.32],
        },
        {
          id: generateUuid(),
          class_name: 'metal_can',
          confidence: 0.9,
          bbox: [0.56, 0.24, 0.14, 0.29],
        },
        {
          id: generateUuid(),
          class_name: 'carton_packaging',
          confidence: 0.82,
          bbox: [0.72, 0.25, 0.17, 0.34],
        },
      ],
    };
  }

  return {
    mode: 'DEMO',
    detections: [
      {
        id: generateUuid(),
        class_name: 'plastic_packaging',
        confidence: 0.86,
        bbox: [0.18, 0.24, 0.26, 0.35],
      },
      {
        id: generateUuid(),
        class_name: 'disposable_container',
        confidence: 0.81,
        bbox: [0.5, 0.26, 0.24, 0.36],
      },
    ],
  };
}

export interface HotspotGeminiProxyResponse {
  ok: true;
  analysis: HotspotAiAnalysis;
}

export interface HotspotGeminiProxyError {
  ok: false;
  errorCode: string;
  message: string;
}

/**
 * Layer 1 (Online): Sends compressed photo (with explicit user consent ONLY and
 * ZERO precise GPS metadata) to our backend proxy /api/ai/analyze-hotspot.
 */
export async function analyzeHotspotViaGeminiProxy(params: {
  dataUrl: string;
  consentGranted: boolean;
  language: LanguageCode;
}): Promise<HotspotGeminiProxyResponse | HotspotGeminiProxyError> {
  if (!params.consentGranted) {
    return {
      ok: false,
      errorCode: 'CONSENT_REQUIRED',
      message:
        params.language === 'en'
          ? 'Explicit user consent is required before sending a photo to Gemini.'
          : 'Persetujuan eksplisit pengguna wajib dicentang sebelum mengirim foto ke Gemini.',
    };
  }

  const mimeMatch = params.dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/i);
  const mimeType = mimeMatch ? mimeMatch[1].toLowerCase() : 'image/jpeg';
  const base64 = mimeMatch ? mimeMatch[2] : params.dataUrl;

  try {
    const resp = await fetch('/api/ai/analyze-hotspot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: base64,
        mimeType,
        consentGranted: true,
        language: params.language,
      }),
    });

    const json = (await resp.json().catch(() => null)) as Record<string, unknown> | null;
    if (!resp.ok || !json) {
      return {
        ok: false,
        errorCode: typeof json?.error === 'string' ? json.error : 'NETWORK_OR_SERVER_ERROR',
        message:
          typeof json?.message === 'string'
            ? json.message
            : params.language === 'en'
            ? 'Gemini server analysis failed. You can use offline fallback or report without detection.'
            : 'Analisis Gemini di server gagal. Anda dapat memakai deteksi offline atau laporkan tanpa deteksi.',
      };
    }

    const parsed = parseGeminiHotspotJson(json);
    if (!parsed) {
      return {
        ok: false,
        errorCode: 'INVALID_GEMINI_RESPONSE',
        message:
          params.language === 'en'
            ? 'Invalid Gemini JSON payload returned from server.'
            : 'Respons JSON Gemini dari server tidak valid.',
      };
    }

    return {
      ok: true,
      analysis: {
        ...parsed,
        sumber: 'gemini',
        perlu_verifikasi_online: false,
      },
    };
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_FAILED',
      message:
        params.language === 'en'
          ? 'Network unavailable while contacting Gemini. Switching to offline fallback is recommended.'
          : 'Jaringan gagal saat menghubungi Gemini. Gunakan deteksi offline atau laporkan tanpa deteksi.',
    };
  }
}

async function inspectImagePixelsOffline(dataUrl: string): Promise<{
  avgLuma: number;
  contrastStd: number;
  colorfulRatio: number;
  edgeDensity: number;
} | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return null;
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const size = 64;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;
        const n = size * size;
        let sumLuma = 0;
        let sumSqLuma = 0;
        let colorful = 0;
        let edges = 0;
        let prevLuma = 0;

        for (let i = 0; i < n; i++) {
          const r = data[i * 4];
          const g = data[i * 4 + 1];
          const b = data[i * 4 + 2];
          const luma = 0.299 * r + 0.587 * g + 0.114 * b;
          sumLuma += luma;
          sumSqLuma += luma * luma;
          const maxC = Math.max(r, g, b);
          const minC = Math.min(r, g, b);
          if (maxC - minC > 38) colorful += 1;
          if (i > 0 && Math.abs(luma - prevLuma) > 22) edges += 1;
          prevLuma = luma;
        }

        const avgLuma = sumLuma / n;
        const variance = Math.max(0, sumSqLuma / n - avgLuma * avgLuma);
        resolve({
          avgLuma,
          contrastStd: Math.sqrt(variance),
          colorfulRatio: colorful / n,
          edgeDensity: edges / n,
        });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

/**
 * Layer 2 (Offline On-Device Fallback):
 * 1. Runs real ONNX YOLO11n WASM model if /models/best.onnx or custom .onnx is loaded.
 * 2. Otherwise performs lightweight on-device pixel/contrast heuristic (detecting blurry/dark
 *    frames with confidence: 0) and tags output sumber: 'offline' & perlu_verifikasi_online: true.
 */
export async function analyzeHotspotOfflineLayer2(params: {
  dataUrl: string;
  language: LanguageCode;
  hintSeverity?: HotspotSeverity;
}): Promise<HotspotAiAnalysis> {
  const onnxResult = await runOnnxYoloInference(params.dataUrl).catch(() => ({
    ok: false,
    detections: [] as DetectedBoundingBox[],
  }));

  if (onnxResult.ok && onnxResult.detections.length > 0) {
    const mapped = new Set<HotspotClassId>();
    for (const det of onnxResult.detections) {
      if (det.class_name === 'metal_can' || det.class_name === 'glass' || det.class_name === 'glass_waste') {
        mapped.add('kaca/logam');
      } else if (det.class_name === 'carton_packaging') {
        mapped.add('kertas/kardus');
      } else if (det.class_name === 'other_waste') {
        mapped.add('lainnya');
      } else {
        mapped.add('plastik');
      }
    }
    const count = onnxResult.detections.length;
    const estVol = Math.max(4, count * 4);
    const sev: HotspotSeverity = estVol >= 25 ? 'parah' : estVol >= 10 ? 'sedang' : 'ringan';
    return {
      kelas_sampah: Array.from(mapped),
      estimasi_volumeLiter: estVol,
      tingkat_keparahan: sev,
      confidence: onnxResult.detections[0].confidence,
      catatan:
        params.language === 'en'
          ? 'Detected locally via on-device ONNX model (queued for online verification).'
          : 'Terdeteksi lokal oleh model ONNX perangkat (antre verifikasi saat online).',
      sumber: 'offline',
      perlu_verifikasi_online: true,
    };
  }

  const pixelStats = await inspectImagePixelsOffline(params.dataUrl);
  if (
    pixelStats &&
    (pixelStats.avgLuma < 14 || pixelStats.avgLuma > 246 || pixelStats.contrastStd < 6)
  ) {
    return {
      kelas_sampah: [],
      estimasi_volumeLiter: 0,
      tingkat_keparahan: 'ringan',
      confidence: 0,
      catatan:
        params.language === 'en'
          ? 'Offline device check: photo appears too dark, blank, or blurry. Retake photo or fill manually.'
          : 'Cek offline perangkat: foto terlalu gelap, kosong, atau buram. Foto ulang atau isi manual.',
      sumber: 'offline',
      perlu_verifikasi_online: true,
    };
  }

  // On-device heuristic fallback when ONNX weights binary is not loaded yet
  const inferredClasses: HotspotClassId[] = ['plastik'];
  if (pixelStats && pixelStats.edgeDensity > 0.25) {
    inferredClasses.push('kaca/logam');
  }
  if (pixelStats && pixelStats.colorfulRatio > 0.12) {
    inferredClasses.push('kertas/kardus');
  } else {
    inferredClasses.push('lainnya');
  }

  const severity: HotspotSeverity =
    params.hintSeverity ??
    (pixelStats && pixelStats.edgeDensity > 0.34
      ? 'parah'
      : pixelStats && pixelStats.edgeDensity > 0.16
      ? 'sedang'
      : 'ringan');
  const estVolume = severity === 'parah' ? 35 : severity === 'sedang' ? 14 : 6;
  const conf = pixelStats
    ? Math.min(0.76, Math.max(0.52, Math.round((0.52 + pixelStats.edgeDensity * 0.45) * 100) / 100))
    : 0.64;

  return {
    kelas_sampah: Array.from(new Set(inferredClasses)),
    estimasi_volumeLiter: estVolume,
    tingkat_keparahan: severity,
    confidence: conf,
    catatan:
      params.language === 'en'
        ? 'Offline on-device heuristic estimate; queued for online Gemini or officer verification.'
        : 'Estimasi heuristik offline perangkat; menunggu verifikasi Gemini saat online / petugas.',
    sumber: 'offline',
    perlu_verifikasi_online: true,
  };
}

