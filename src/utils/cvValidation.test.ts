import test from 'node:test';
import assert from 'node:assert/strict';
import { CV_CLASS_KEYS } from '../constants/mountains';
import { decodeYolo11Output } from '../services/onnxInferenceService';

test('decodeYolo11Output returns empty array when all confidences are below threshold (no fabricated classes)', () => {
  const numClasses = CV_CLASS_KEYS.length; // 9
  const numBoxes = 4;
  const channels = 4 + numClasses;
  const data = new Float32Array(channels * numBoxes);

  // Fill box coordinates with plausible numbers, but keep class scores below 0.35
  for (let b = 0; b < numBoxes; b++) {
    data[0 * numBoxes + b] = 320;
    data[1 * numBoxes + b] = 320;
    data[2 * numBoxes + b] = 100;
    data[3 * numBoxes + b] = 120;
    for (let c = 0; c < numClasses; c++) {
      data[(4 + c) * numBoxes + b] = 0.12;
    }
  }

  const detections = decodeYolo11Output(
    data,
    [1, channels, numBoxes],
    CV_CLASS_KEYS,
    { scale: 1, padX: 0, padY: 0, origW: 640, origH: 640 }
  );

  assert.equal(detections.length, 0);
});

test('decodeYolo11Output maps valid 9-class indices and suppresses overlapping NMS duplicates', () => {
  const numClasses = CV_CLASS_KEYS.length;
  const numBoxes = 3;
  const channels = 4 + numClasses;
  const data = new Float32Array(channels * numBoxes);

  // Box 0: plastic_bottle (idx 0) score 0.91 at center (320, 320)
  data[0 * numBoxes + 0] = 320;
  data[1 * numBoxes + 0] = 320;
  data[2 * numBoxes + 0] = 120;
  data[3 * numBoxes + 0] = 160;
  data[(4 + 0) * numBoxes + 0] = 0.91;

  // Box 1: nearly identical plastic_bottle (idx 0) score 0.78 -> should be suppressed by NMS
  data[0 * numBoxes + 1] = 324;
  data[1 * numBoxes + 1] = 322;
  data[2 * numBoxes + 1] = 118;
  data[3 * numBoxes + 1] = 158;
  data[(4 + 0) * numBoxes + 1] = 0.78;

  // Box 2: metal_can (idx 4) score 0.84 at (150, 180)
  data[0 * numBoxes + 2] = 150;
  data[1 * numBoxes + 2] = 180;
  data[2 * numBoxes + 2] = 80;
  data[3 * numBoxes + 2] = 90;
  data[(4 + 4) * numBoxes + 2] = 0.84;

  const detections = decodeYolo11Output(
    data,
    [1, channels, numBoxes],
    CV_CLASS_KEYS,
    { scale: 1, padX: 0, padY: 0, origW: 640, origH: 640 }
  );

  assert.equal(detections.length, 2);
  assert.equal(detections[0].class_name, 'plastic_bottle');
  assert.equal(detections[0].confidence, 0.91);
  assert.equal(detections[1].class_name, 'metal_can');
  assert.equal(detections[1].confidence, 0.84);
});
