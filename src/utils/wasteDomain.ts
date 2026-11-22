import type {
  CheckinItem,
  DescentWasteItem,
  DetectedBoundingBox,
  ExpectedWasteItem,
  WasteClassId,
} from '../types/huluguard';
import { generateUuid } from './hikerDomain';

/**
 * Aggregates raw bounding-box detections across one or more photos into
 * per-class counts ready for human review and manual correction.
 */
export function aggregateDetectionsToCheckinItems(
  expeditionId: string,
  detections: DetectedBoundingBox[],
  existingItems: CheckinItem[] = []
): CheckinItem[] {
  const counts = new Map<WasteClassId, number>();
  for (const det of detections) {
    counts.set(det.class_name, (counts.get(det.class_name) ?? 0) + 1);
  }

  const nowIso = new Date().toISOString();
  const byClass = new Map<WasteClassId, CheckinItem>();

  for (const item of existingItems) {
    byClass.set(item.class_name, { ...item });
  }

  for (const [className, aiCount] of counts.entries()) {
    const existing = byClass.get(className);
    if (existing) {
      // Preserve hiker's manual correction if they already edited this class
      byClass.set(className, {
        ...existing,
        ai_detected_quantity: aiCount,
        quantity: existing.manual_correction ? existing.quantity : aiCount,
      });
    } else {
      byClass.set(className, {
        id: generateUuid(),
        expedition_id: expeditionId,
        class_name: className,
        quantity: aiCount,
        is_reusable: false,
        manual_correction: false,
        ai_detected_quantity: aiCount,
        created_at: nowIso,
      });
    }
  }

  return Array.from(byClass.values());
}

/**
 * Aggregates raw bounding-box detections across descent photos into
 * editable DescentWasteItem records.
 */
export function aggregateDetectionsToDescentItems(
  expeditionId: string,
  detections: DetectedBoundingBox[],
  existingItems: DescentWasteItem[] = []
): DescentWasteItem[] {
  const counts = new Map<WasteClassId, number>();
  for (const det of detections) {
    counts.set(det.class_name, (counts.get(det.class_name) ?? 0) + 1);
  }

  const nowIso = new Date().toISOString();
  const byClass = new Map<WasteClassId, DescentWasteItem>();

  for (const item of existingItems) {
    byClass.set(item.class_name, { ...item });
  }

  for (const [className, aiCount] of counts.entries()) {
    const existing = byClass.get(className);
    if (existing) {
      byClass.set(className, {
        ...existing,
        ai_detected_quantity: aiCount,
        quantity: existing.manual_correction ? existing.quantity : aiCount,
      });
    } else {
      byClass.set(className, {
        id: generateUuid(),
        expedition_id: expeditionId,
        class_name: className,
        quantity: aiCount,
        manual_correction: false,
        ai_detected_quantity: aiCount,
        created_at: nowIso,
      });
    }
  }

  return Array.from(byClass.values());
}

/**
 * Derives Expected Waste List from confirmed Check-in Logistics items.
 * Items marked `is_reusable: true` do not become mountain waste.
 * Duplicate classes are merged cleanly by language-independent `class_name`.
 */
export function deriveExpectedWasteFromCheckin(
  expeditionId: string,
  checkinItems: CheckinItem[]
): ExpectedWasteItem[] {
  const totals = new Map<WasteClassId, number>();

  for (const item of checkinItems) {
    if (item.is_reusable || item.quantity <= 0) {
      continue;
    }
    totals.set(item.class_name, (totals.get(item.class_name) ?? 0) + item.quantity);
  }

  return Array.from(totals.entries()).map(([className, expectedQuantity]) => ({
    id: generateUuid(),
    expedition_id: expeditionId,
    class_name: className,
    expected_quantity: expectedQuantity,
  }));
}

export function adjustCheckinItemQuantity(
  items: CheckinItem[],
  itemId: string,
  delta: number
): CheckinItem[] {
  return items.map((item) => {
    if (item.id !== itemId) return item;
    const nextQty = Math.max(0, item.quantity + delta);
    return {
      ...item,
      quantity: nextQty,
      manual_correction: true,
    };
  });
}

export function toggleCheckinItemReusable(
  items: CheckinItem[],
  itemId: string
): CheckinItem[] {
  return items.map((item) => {
    if (item.id !== itemId) return item;
    return {
      ...item,
      is_reusable: !item.is_reusable,
      manual_correction: true,
    };
  });
}

export function changeItemClass<T extends { id: string; class_name: WasteClassId; manual_correction: boolean }>(
  items: T[],
  itemId: string,
  nextClass: WasteClassId
): T[] {
  return items.map((item) => {
    if (item.id !== itemId) return item;
    return {
      ...item,
      class_name: nextClass,
      manual_correction: true,
    };
  });
}

export function adjustDescentItemQuantity(
  items: DescentWasteItem[],
  itemId: string,
  delta: number
): DescentWasteItem[] {
  return items.map((item) => {
    if (item.id !== itemId) return item;
    const nextQty = Math.max(0, item.quantity + delta);
    return {
      ...item,
      quantity: nextQty,
      manual_correction: true,
    };
  });
}
