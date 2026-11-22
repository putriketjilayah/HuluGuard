export type LanguageCode = 'id-ID' | 'en';

export type UserRole = 'pendaki' | 'petugas';

export type OfficerRoleLevel = 'petugas' | 'admin';

export type SyncStatus =
  | 'LOCAL_ONLY'
  | 'PENDING_SYNC'
  | 'SYNCED'
  | 'SYNC_FAILED'
  | 'CONFLICT_REVIEW';

export type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'PENDING_RECOVERY';

export type DeviceStatus = 'TRUSTED' | 'REVOKED' | 'PENDING';

export type CheckinStatus =
  | 'DRAFT'
  | 'AWAITING_CHECKIN'
  | 'VERIFIED_CHECKIN'
  | 'REJECTED';

export type DescentStatus =
  | 'NOT_STARTED'
  | 'REPORTED'
  | 'VERIFIED_DESCENT';

export type VerificationStatusCode = 'MATCH' | 'REVIEW' | 'PLUS_ONE';

export type WasteClassId =
  | 'plastic_bottle'
  | 'plastic_packaging'
  | 'glass'
  | 'glass_waste'
  | 'metal_can'
  | 'other_waste'
  | 'plastic'
  | 'carton_packaging'
  | 'disposable_container';

export type AuthMethod = 'otp' | 'password';

export type AppPage =
  | 'beranda'
  | 'ekspedisi'
  | 'pemeriksaan'
  | 'riwayat'
  | 'profil'
  | 'pengaturan';

export interface HikerProfile {
  id: string; // UUID primary key
  hiker_id: string; // Permanent public Universal Hiker ID (e.g. HK-7K2M9P)
  full_name: string;
  avatar_data_url?: string | null;
  password_configured?: boolean;
  preferred_language: LanguageCode;
  account_status: AccountStatus;
  created_at: string;
  updated_at: string;
  sync_status: SyncStatus;
  version: number;
}

export interface HikerPhone {
  id: string; // UUID
  hiker_id: string; // FK -> HikerProfile.id (UUID)
  phone_number: string; // E.164 format
  is_verified: boolean;
  is_primary: boolean;
  verified_at: string | null;
  created_at: string;
}

export interface TrustedDevice {
  id: string; // UUID
  hiker_id: string; // FK -> HikerProfile.id (UUID)
  device_name: string;
  device_status: DeviceStatus;
  last_active_at: string;
  created_at: string;
  is_current_device?: boolean;
}

export type TrailOperationalStatus =
  | 'OPEN'
  | 'CLOSED'
  | 'TEMPORARILY_CLOSED'
  | 'UNKNOWN';

export type MountainStatus =
  | 'ACTIVE'
  | 'CLOSED'
  | 'MAINTENANCE'
  | 'UNKNOWN';

export type IndonesiaIslandRegion =
  | 'Sumatera'
  | 'Jawa'
  | 'Bali'
  | 'Nusa Tenggara'
  | 'Kalimantan'
  | 'Sulawesi'
  | 'Maluku'
  | 'Papua';

export interface TrailRegistry {
  id: string; // UUID
  mountain_id: string; // FK -> MountainRegistry.id (UUID)
  trail_name: string;
  basecamp_name: string;
  starting_location: string;
  post_name: string;
  latitude: number | null;
  longitude: number | null;
  managing_authority: string;
  operational_status: TrailOperationalStatus;
  trail_status: 'OPEN' | 'CLOSED'; // Derived helper for compatibility
  status_updated_at: string;
  source_url: string;
  last_verified_at: string;
  data_verified: boolean;
}

export interface MountainRegistry {
  id: string; // UUID
  mountain_name: string;
  alternative_names: string[];
  island: IndonesiaIslandRegion;
  province: string;
  regency: string;
  country: string;
  elevation_masl: number;
  elevation_m: number; // Alias matching elevation_masl
  managing_authority: string;
  mountain_status: MountainStatus;
  source_url: string;
  last_verified_at: string;
  data_verified: boolean;
  trails: TrailRegistry[];
}

export interface MountainCatalogAuditEntry {
  id: string;
  action: 'TRAIL_STATUS_UPDATE' | 'CATALOG_IMPORT' | 'MOUNTAIN_UPDATE';
  mountain_id: string;
  trail_id?: string | null;
  officer_id: string;
  officer_name: string;
  previous_status?: string | null;
  new_status?: string | null;
  reason: string;
  created_at: string;
}

export interface ExpeditionRecord {
  id: string; // UUID primary key
  hiker_uuid: string; // FK -> HikerProfile.id (UUID)
  hiker_id: string; // Permanent Universal Hiker ID (e.g. HK-7K2M9P)
  hiker_name: string;
  mountain_id: string;
  trail_id: string;
  expedition_date: string; // YYYY-MM-DD
  checkin_status: CheckinStatus;
  descent_status: DescentStatus;
  verification_status: VerificationStatusCode | null;
  officer_id: string | null;
  points_earned: number;
  consent_accepted: boolean;
  consent_accepted_at: string | null;
  personal_notes: string;
  logistics_confirmed_at?: string | null;
  descent_reported_at?: string | null;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
  sync_status: SyncStatus;
  version: number;
}

export type PhotoStage = 'LOGISTICS' | 'DESCENT';

export interface DetectedBoundingBox {
  id: string;
  class_name: WasteClassId;
  confidence: number;
  bbox: [number, number, number, number]; // Normalized [x, y, width, height] in 0..1
}

export interface ExpeditionPhoto {
  id: string; // UUID
  expedition_id: string; // FK -> ExpeditionRecord.id
  hiker_uuid: string; // FK -> HikerProfile.id
  stage: PhotoStage;
  data_url: string;
  width: number;
  height: number;
  size_bytes: number;
  detections: DetectedBoundingBox[];
  detection_mode: 'DEMO' | 'ONNX' | 'ONNX_EMPTY' | 'UNAVAILABLE';
  detection_message?: string;
  captured_at: string;
}

export interface CheckinItem {
  id: string; // UUID
  expedition_id: string; // FK -> ExpeditionRecord.id
  class_name: WasteClassId;
  quantity: number;
  is_reusable: boolean;
  manual_correction: boolean;
  ai_detected_quantity: number;
  created_at: string;
}

export interface ExpectedWasteItem {
  id: string; // UUID
  expedition_id: string; // FK -> ExpeditionRecord.id
  class_name: WasteClassId;
  expected_quantity: number;
}

export interface DescentWasteItem {
  id: string; // UUID
  expedition_id: string; // FK -> ExpeditionRecord.id
  class_name: WasteClassId;
  quantity: number;
  manual_correction: boolean;
  ai_detected_quantity: number;
  created_at: string;
}

export type VerificationStage = 'CHECKIN' | 'DESCENT';

export type CheckinStampDecision = 'VERIFIED_CHECKIN' | 'REJECTED';

export type VerificationStampDecision = CheckinStampDecision | VerificationStatusCode;

export interface DescentComparisonRow {
  class_name: WasteClassId;
  expected_quantity: number;
  reported_quantity: number;
  verified_quantity: number;
  difference: number; // verified_quantity - expected_quantity
  officer_corrected: boolean;
}

export interface VerificationRevisionEntry {
  id: string;
  revision_number: number;
  officer_id: string;
  officer_name: string;
  reason: string;
  revised_at: string;
  before_status: VerificationStatusCode;
  after_status: VerificationStatusCode;
  before_points: number;
  after_points: number;
  before_rows: DescentComparisonRow[];
  after_rows: DescentComparisonRow[];
}

export interface VerificationRecord {
  id: string; // UUID
  expedition_id: string; // FK -> ExpeditionRecord.id
  hiker_uuid: string; // FK -> HikerProfile.id
  hiker_id: string; // Public Universal Hiker ID
  verification_stage: VerificationStage;
  officer_id: string;
  officer_name: string;
  post_name: string;
  decision: VerificationStampDecision;
  verification_status: VerificationStatusCode | null;
  verification_note: string;
  qr_payload_digest: string;
  points_awarded?: number;
  comparison_snapshot?: DescentComparisonRow[];
  revision_history?: VerificationRevisionEntry[];
  verified_at: string;
  revised_at?: string | null;
  sync_status: SyncStatus;
}

export interface PointLedgerEntry {
  id: string; // UUID
  hiker_uuid: string; // FK -> HikerProfile.id
  hiker_id: string; // Public Universal Hiker ID
  expedition_id: string; // FK -> ExpeditionRecord.id
  mountain_id: string;
  verification_status: VerificationStatusCode;
  points_delta: number;
  reason_summary: string;
  awarded_by_officer_id: string;
  created_at: string;
  sync_status: SyncStatus;
}

export interface ExpeditionCheckinQrPayload {
  type: 'HULUGUARD_CHECKIN_QR_V1';
  expedition_id: string;
  hiker_uuid: string;
  hiker_id: string;
  hiker_name: string;
  mountain_id: string;
  trail_id: string;
  expedition_date: string;
  expected_waste: Array<{
    class_name: WasteClassId;
    expected_quantity: number;
  }>;
  issued_at: string;
}

export interface SyncQueueItem {
  id: string; // UUID
  idempotency_key: string;
  record_id: string; // UUID of hiker/expedition/preference
  record_type:
    | 'HIKER_PROFILE'
    | 'EXPEDITION'
    | 'LANGUAGE_PREFERENCE'
    | 'PHONE_UPDATE'
    | 'DEVICE_ACTION'
    | 'LOGISTICS_ITEMS'
    | 'DESCENT_WASTE'
    | 'VERIFICATION_STAMP'
    | 'DESCENT_VERIFICATION'
    | 'DESCENT_REVISION'
    | 'CATALOG_UPDATE';
  action_summary: string;
  base_version: number;
  created_at: string;
  status: 'PENDING' | 'SYNCED' | 'FAILED' | 'CONFLICT_REVIEW';
  error_message?: string;
}

export interface SyncLogEntry {
  id: string; // UUID
  record_id: string;
  record_type: string;
  sync_status: SyncStatus;
  error_message: string | null;
  synced_at: string;
}

export interface AuthSession {
  session_id: string;
  hiker_uuid: string;
  hiker_id: string;
  method: AuthMethod;
  is_demo: boolean;
  authenticated_at: string;
  device_id: string;
}

export interface OfficerSession {
  officer_id: string;
  officer_name: string;
  post_name: string;
  role_level: OfficerRoleLevel;
  authenticated_at: string;
  expires_at: string;
  is_demo: boolean;
}

export interface AppSettings {
  id: 'app_settings';
  preferred_language: LanguageCode;
  active_role: UserRole;
  officer_id: string;
  officer_name: string;
  backend_sync_url: string | null;
  demo_seeded: boolean;
  last_sync_at: string | null;
}

// Legacy/Internal compatibility stubs kept non-UI for demoData/hotspotDomain tests if needed
export type HotspotClassId =
  | 'plastik'
  | 'kertas/kardus'
  | 'kaca/logam'
  | 'organik'
  | 'kain'
  | 'elektronik'
  | 'baterai'
  | 'tisu/popok'
  | 'lainnya';

export type HotspotSeverity = 'ringan' | 'sedang' | 'parah';

export type HotspotStatus = 'dilaporkan' | 'terverifikasi' | 'bersih';

export type HotspotDetectionSource = 'gemini' | 'offline' | 'manual';

export interface HotspotAiAnalysis {
  kelas_sampah: HotspotClassId[];
  estimasi_volumeLiter: number;
  tingkat_keparahan: HotspotSeverity;
  confidence: number;
  catatan: string;
  sumber: HotspotDetectionSource;
  perlu_verifikasi_online: boolean;
}

export interface HotspotReport {
  id: string;
  reporter_hiker_uuid: string;
  reporter_hiker_id: string;
  reporter_name: string;
  mountain_id: string;
  trail_id: string;
  area_label: string;
  watershed_name: string;
  latitude: number | null;
  longitude: number | null;
  gps_accuracy_m: number | null;
  gps_source: 'gps' | 'manual_trail';
  photo_data_url: string;
  gemini_consent_granted: boolean;
  ai_analysis: HotspotAiAnalysis | null;
  kelas_sampah: HotspotClassId[];
  estimasi_volume_liter: number;
  tingkat_keparahan: HotspotSeverity;
  status: HotspotStatus;
  officer_corrected: boolean;
  officer_id: string | null;
  officer_name: string | null;
  officer_note: string;
  verified_at: string | null;
  cleaned_at: string | null;
  points_awarded: number;
  captured_at: string;
  updated_at: string;
  sync_status: SyncStatus;
  version: number;
}

export interface ContributorBadge {
  id: string;
  title_id: string;
  title_en: string;
  description_id: string;
  description_en: string;
  earned: boolean;
  progress: number;
  target: number;
}

export interface LeaderboardEntry {
  hiker_uuid: string;
  hiker_id: string;
  hiker_name: string;
  points: number;
  verified_spots: number;
  cleaned_spots: number;
  expeditions_completed: number;
}

export interface MountainWasteReport {
  mountain_id: string;
  mountain_name: string;
  province: string;
  total_expeditions: number;
  verified_descents: number;
  hotspot_total: number;
  hotspot_reported: number;
  hotspot_verified: number;
  hotspot_cleaned: number;
  severe_active_count: number;
  estimated_volume_liter: number;
}
