import test from 'node:test';
import assert from 'node:assert/strict';
import {
  adjustCheckinItemQuantity,
  adjustDescentItemQuantity,
  aggregateDetectionsToCheckinItems,
  changeItemClass,
  deriveExpectedWasteFromCheckin,
  toggleCheckinItemReusable,
} from './wasteDomain';
import type { CheckinItem, DescentWasteItem, DetectedBoundingBox } from '../types/huluguard';

test('aggregateDetectionsToCheckinItems groups bounding boxes by class_name while preserving manual edits', () => {
  const detections: DetectedBoundingBox[] = [
    { id: 'd1', class_name: 'plastic_bottle', confidence: 0.91, bbox: [0.1, 0.1, 0.2, 0.3] },
    { id: 'd2', class_name: 'plastic_bottle', confidence: 0.88, bbox: [0.4, 0.2, 0.2, 0.3] },
    { id: 'd3', class_name: 'metal_can', confidence: 0.86, bbox: [0.7, 0.3, 0.15, 0.2] },
  ];

  const existing: CheckinItem[] = [
    {
      id: 'item-1',
      expedition_id: 'exp-1',
      class_name: 'plastic_bottle',
      quantity: 3, // manually edited by hiker
      is_reusable: false,
      manual_correction: true,
      ai_detected_quantity: 1,
      created_at: '2026-11-21T00:00:00Z',
    },
  ];

  const aggregated = aggregateDetectionsToCheckinItems('exp-1', detections, existing);
  const bottles = aggregated.find((i) => i.class_name === 'plastic_bottle');
  const cans = aggregated.find((i) => i.class_name === 'metal_can');

  assert.equal(bottles?.quantity, 3);
  assert.equal(bottles?.ai_detected_quantity, 2);
  assert.equal(bottles?.manual_correction, true);
  assert.equal(cans?.quantity, 1);
  assert.equal(cans?.manual_correction, false);
});

test('deriveExpectedWasteFromCheckin excludes reusable items and zero quantities and merges duplicate classes', () => {
  const items: CheckinItem[] = [
    {
      id: '1',
      expedition_id: 'exp-1',
      class_name: 'plastic_bottle',
      quantity: 2,
      is_reusable: true, // tumbler/reusable bottle -> excluded from expected waste
      manual_correction: true,
      ai_detected_quantity: 2,
      created_at: '2026-11-21T00:00:00Z',
    },
    {
      id: '2',
      expedition_id: 'exp-1',
      class_name: 'plastic_packaging',
      quantity: 3,
      is_reusable: false,
      manual_correction: false,
      ai_detected_quantity: 3,
      created_at: '2026-11-21T00:00:00Z',
    },
    {
      id: '3',
      expedition_id: 'exp-1',
      class_name: 'plastic_packaging',
      quantity: 2,
      is_reusable: false,
      manual_correction: true,
      ai_detected_quantity: 0,
      created_at: '2026-11-21T00:00:00Z',
    },
    {
      id: '4',
      expedition_id: 'exp-1',
      class_name: 'metal_can',
      quantity: 0,
      is_reusable: false,
      manual_correction: true,
      ai_detected_quantity: 1,
      created_at: '2026-11-21T00:00:00Z',
    },
  ];

  const expected = deriveExpectedWasteFromCheckin('exp-1', items);
  assert.equal(expected.length, 1);
  assert.equal(expected[0].class_name, 'plastic_packaging');
  assert.equal(expected[0].expected_quantity, 5);
});

test('Manual quantity, reusable, and class corrections flag manual_correction and clamp at 0', () => {
  const initial: CheckinItem[] = [
    {
      id: 'c1',
      expedition_id: 'exp-1',
      class_name: 'plastic',
      quantity: 1,
      is_reusable: false,
      manual_correction: false,
      ai_detected_quantity: 1,
      created_at: '2026-11-21T00:00:00Z',
    },
  ];

  const decremented = adjustCheckinItemQuantity(initial, 'c1', -5);
  assert.equal(decremented[0].quantity, 0);
  assert.equal(decremented[0].manual_correction, true);

  const toggled = toggleCheckinItemReusable(decremented, 'c1');
  assert.equal(toggled[0].is_reusable, true);

  const reclassed = changeItemClass(toggled, 'c1', 'carton_packaging');
  assert.equal(reclassed[0].class_name, 'carton_packaging');

  const descent: DescentWasteItem[] = [
    {
      id: 'dw1',
      expedition_id: 'exp-1',
      class_name: 'metal_can',
      quantity: 2,
      manual_correction: false,
      ai_detected_quantity: 2,
      created_at: '2026-11-21T00:00:00Z',
    },
  ];
  const editedDescent = adjustDescentItemQuantity(descent, 'dw1', 1);
  assert.equal(editedDescent[0].quantity, 3);
  assert.equal(editedDescent[0].manual_correction, true);
});
