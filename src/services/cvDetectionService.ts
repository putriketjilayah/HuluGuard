import type {
  DetectedBoundingBox,
  PhotoStage,
} from '../types/huluguard';
import { generateUuid } from '../utils/hikerDomain';
import { runOnnxYoloInference } from './onnxInferenceService';

export interface DetectionResult {
  detections: DetectedBoundingBox[];
  mode: 'DEMO' | 'ONNX' | 'ONNX_EMPTY' | 'UNAVAILABLE';
  statusMessage?: string;
}

/**
 * Local Computer Vision for Expedition Logistics & Descent Photos:
 * 1. Explicit Demo Sample photos (`isDemoSample: true`) return deterministic sample boxes tagged `mode: 'DEMO'`.
 * 2. Uploaded/captured real photos run real `onnxruntime-web` WASM YOLO11n inference.
 *    - If weights are unavailable or inference fails, returns `mode: 'UNAVAILABLE'` with empty detections (never fabricates fake classes!).
 *    - If inference completes with 0 boxes above threshold, returns `mode: 'ONNX_EMPTY'` ("Tidak ada objek terdeteksi").
 * Never silently inserts fake bounding boxes on real user photos.
 */
export async function detectPhotoItemsLocal(params: {
  stage: PhotoStage;
  variantSeed: number;
  isDemoSample?: boolean;
  dataUrl?: string;
}): Promise<DetectionResult> {
  if (!params.isDemoSample) {
    if (!params.dataUrl) {
      return {
        detections: [],
        mode: 'UNAVAILABLE',
        statusMessage: 'NO_IMAGE_DATA',
      };
    }

    try {
      const onnxRes = await runOnnxYoloInference(params.dataUrl);
      if (!onnxRes.ok) {
        return {
          detections: [],
          mode: 'UNAVAILABLE',
          statusMessage: onnxRes.reason ?? 'MODEL_WEIGHTS_NOT_PRESENT',
        };
      }

      if (onnxRes.detections.length === 0) {
        return {
          detections: [],
          mode: 'ONNX_EMPTY',
          statusMessage: 'NO_OBJECTS_DETECTED',
        };
      }

      return {
        detections: onnxRes.detections,
        mode: 'ONNX',
      };
    } catch (err) {
      return {
        detections: [],
        mode: 'UNAVAILABLE',
        statusMessage: err instanceof Error ? err.message : 'ONNX_INFERENCE_FAILED',
      };
    }
  }

  // Explicit Demo Sample photos only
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

  // DESCENT stage explicit demo sample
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
