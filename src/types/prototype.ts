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

export type HikerBottomTab = 'dashboard' | 'riwayat' | 'komunitas' | 'pengaturan' | 'profil';
export type OfficerTab = 'beranda' | 'antrean' | 'komunitas' | 'summary' | 'profil';

export type TrustScoreBand = 'trusted' | 'attention' | 'priority';

export interface TrustScoreSummary {
  score: number;
  verifiedHikesCount: number;
  plusOneCount: number;
  reviewViolationCount: number;
  isNewHiker: boolean;
  band: TrustScoreBand;
  label: string;
}

export interface PrototypeAuthSession {
  role: PrototypeUserRole;
  user_id: string;
  firebase_uid?: string;
  hiker_id?: string;
  display_name: string;
  email: string;
  bio?: string;
  phone?: string;
  city?: string;
  emergency_contact?: string;
  post_name?: string;
  notify_discrepancy?: boolean;
  trust_score?: number;
  verified_hikes_count?: number;
  plus_one_count?: number;
  review_violation_count?: number;
  token: string;
  is_demo: boolean;
  logged_in_at: string;
}

export interface PrototypeRegisteredUser {
  id: string;
  firebase_uid?: string;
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
  trust_score?: number;
  verified_hikes_count?: number;
  plus_one_count?: number;
  review_violation_count?: number;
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
  confidence: number;
  visual_notes: string;
  manual_adjusted?: boolean;
}

export interface ExcludedReusableGear {
  id: string;
  item_name: string;
  quantity: number;
  confidence: number;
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
  difference: number;
  confidence: number;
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

export interface SessionScoreAudit {
  score_before: number;
  delta: number;
  score_after: number;
  shortfall_count: number;
  extra_count: number;
  verified_by: string;
  verified_post: string;
  verified_at: string;
  reason_id: string;
  reason_en: string;
}

export interface GroupVerificationSession {
  id: string;
  owner_uid?: string;
  hiker_id?: string;
  hiker_email?: string;
  group_name: string;
  ranger_name: string;
  mountain_id: string;
  mountain_name: string;
  trail_name: string;
  entry_post?: string;
  exit_post?: string;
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
  score_audit?: SessionScoreAudit;
  offline_pending_vision?: boolean;
  cleared_at?: string | null;
  pending_sync?: boolean;
  is_sample: boolean;
  created_at: string;
  verified_at: string;
}

export type CommunityPostKind = 'post' | 'announcement';
export type CommunityPostTag =
  | 'Info Jalur'
  | 'Aksi Bersih Gunung'
  | 'Tips Zero-Waste'
  | 'Pengumuman Basecamp';

export interface CommunityPost {
  id: string;
  author_uid: string;
  author_name: string;
  author_role: PrototypeUserRole;
  author_hiker_id?: string;
  author_trust_score?: number;
  kind: CommunityPostKind;
  tag: CommunityPostTag;
  mountain_name: string;
  trail_name?: string;
  content: string;
  photo_url?: string;
  supporter_uids: string[];
  pinned: boolean;
  pending_sync?: boolean;
  created_at: string;
  updated_at: string;
}

export interface StewardLeaderboardEntry {
  uid: string;
  hiker_id: string;
  display_name: string;
  city: string;
  trust_score: number;
  plus_one_count: number;
  verified_hikes_count: number;
}
