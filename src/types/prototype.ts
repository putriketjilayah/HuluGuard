export type WasteCategoryId =
  | 'plastic_bottle'
  | 'food_wrapper'
  | 'metal_can'
  | 'other_waste';

export type VerificationStatus = 'Match' | 'Review' | 'Plus-One';

export type RangerFinalDecision =
  | 'Setujui Match'
  | 'Catat Kekurangan / Tindak Lanjut'
  | 'Verifikasi Reward Plus-One';

export type ExpeditionLifecycleStage =
  | 'DRAFT_CHECKIN'
  | 'QR_CHECKIN_ISSUED'
  | 'ACTIVE_HIKING'
  | 'DESCENT_ANALYZED'
  | 'CLEARED';

export type PrototypeRoleView = 'basecamp_mobile' | 'manager_desktop';

export type PrototypeUserRole = 'PENDAKI' | 'PETUGAS';

export type HikerBottomTab = 'dashboard' | 'riwayat' | 'pengaturan' | 'profil';

export interface PrototypeAuthSession {
  role: PrototypeUserRole;
  user_id: string;
  hiker_id?: string;
  display_name: string;
  email: string;
  bio?: string;
  phone?: string;
  city?: string;
  emergency_contact?: string;
  post_name?: string;
  notify_discrepancy?: boolean;
  token: string;
  is_demo: boolean;
  logged_in_at: string;
}

export interface PrototypeRegisteredUser {
  id: string;
  hiker_id?: string;
  role: PrototypeUserRole;
  name: string;
  email: string;
  password: string;
  bio?: string;
  phone?: string;
  city?: string;
  emergency_contact?: string;
  post_name?: string;
  notify_discrepancy?: boolean;
  is_demo?: boolean;
  created_at: string;
}

export interface PrototypeNotification {
  id: string;
  recipient_role: PrototypeUserRole;
  recipient_email?: string;
  recipient_hiker_id?: string;
  session_id?: string;
  title: string;
  message: string;
  tone: 'info' | 'success' | 'warning';
  read: boolean;
  created_at: string;
}

export interface ExpectedWasteEntry {
  id: string;
  category: WasteCategoryId;
  item_label: string;
  quantity: number;
  confidence: number; // 0..1 from Gemini Vision (1.0 when manually added)
  visual_notes: string;
  manual_adjusted?: boolean;
}

export interface ExcludedReusableGear {
  id: string;
  item_name: string;
  quantity: number;
  confidence: number; // 0..1
  reason: string;
}

export interface CheckinVisionAnalysis {
  engine: string;
  analyzed_at: string;
  expected_waste_list: ExpectedWasteEntry[];
  excluded_reusable_gear: ExcludedReusableGear[];
  scene_summary: string;
}

export interface DescentComparisonRow {
  category: WasteCategoryId;
  expected_qty: number;
  descent_detected_qty: number;
  difference: number; // descent_detected_qty - expected_qty
  confidence: number; // 0..1
  condition_notes: string;
}

export interface ExtraTrailWasteEntry {
  id: string;
  category: WasteCategoryId;
  item_label: string;
  quantity: number;
  notes: string;
}

export interface DescentVisionAnalysis {
  engine: string;
  analyzed_at: string;
  recommended_status: VerificationStatus;
  comparison_rows: DescentComparisonRow[];
  extra_items_found: ExtraTrailWasteEntry[];
  ai_explanation: string;
  lighting_or_damage_flags: string[];
}

export interface GroupVerificationSession {
  id: string;
  hiker_id?: string;
  hiker_email?: string;
  group_name: string;
  ranger_name: string;
  mountain_id: string;
  mountain_name: string;
  trail_name: string;
  expedition_stage?: ExpeditionLifecycleStage;
  checkin_code?: string;
  descent_code?: string;
  checkin_photo_url: string | null;
  checkin_photo_urls?: string[];
  descent_photo_url: string | null;
  descent_photo_urls?: string[];
  checkin_analysis: CheckinVisionAnalysis | null;
  expected_waste_list: ExpectedWasteEntry[];
  excluded_reusable_gear: ExcludedReusableGear[];
  checkin_qr_payload?: string | null;
  checkin_qr_digest?: string | null;
  checkin_verified_at?: string | null;
  descent_analysis: DescentVisionAnalysis | null;
  descent_qr_payload?: string | null;
  descent_qr_digest?: string | null;
  ai_recommended_status: VerificationStatus;
  final_status: VerificationStatus;
  ranger_decision: RangerFinalDecision;
  ranger_note: string;
  cleared_at?: string | null;
  pending_sync?: boolean;
  is_sample: boolean;
  created_at: string;
  verified_at: string;
}
