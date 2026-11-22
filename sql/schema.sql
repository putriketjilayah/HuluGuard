-- HuluGuard PostgreSQL-Compatible Central Database Schema
-- Principle: ONE HIKER, ONE ACCOUNT · ONE EXPEDITION, ONE INDIVIDUAL RECORD

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS hikers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  hiker_id VARCHAR(16) NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  preferred_language VARCHAR(10) NOT NULL DEFAULT 'id-ID' CHECK (preferred_language IN ('id-ID', 'en')),
  account_status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE' CHECK (account_status IN ('ACTIVE', 'SUSPENDED', 'PENDING_RECOVERY')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hiker_phones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  hiker_id UUID NOT NULL REFERENCES hikers(id) ON DELETE CASCADE,
  phone_number VARCHAR(32) NOT NULL UNIQUE,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  is_primary BOOLEAN NOT NULL DEFAULT TRUE,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_hiker_phones_hiker_id ON hiker_phones(hiker_id);

CREATE TABLE IF NOT EXISTS devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  hiker_id UUID NOT NULL REFERENCES hikers(id) ON DELETE CASCADE,
  device_name TEXT NOT NULL,
  device_status VARCHAR(24) NOT NULL DEFAULT 'TRUSTED' CHECK (device_status IN ('TRUSTED', 'REVOKED', 'PENDING')),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_devices_hiker_id ON devices(hiker_id);

CREATE TABLE IF NOT EXISTS mountains (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mountain_code VARCHAR(32) NOT NULL UNIQUE,
  mountain_name TEXT NOT NULL,
  province TEXT NOT NULL,
  country TEXT NOT NULL DEFAULT 'Indonesia',
  mountain_status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE' CHECK (mountain_status IN ('ACTIVE', 'CLOSED', 'MAINTENANCE')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS trails (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mountain_id UUID NOT NULL REFERENCES mountains(id) ON DELETE CASCADE,
  trail_code VARCHAR(32) NOT NULL UNIQUE,
  trail_name TEXT NOT NULL,
  trail_status VARCHAR(24) NOT NULL DEFAULT 'OPEN' CHECK (trail_status IN ('OPEN', 'CLOSED'))
);

CREATE INDEX IF NOT EXISTS idx_trails_mountain_id ON trails(mountain_id);

CREATE TABLE IF NOT EXISTS expeditions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  hiker_id UUID NOT NULL REFERENCES hikers(id) ON DELETE CASCADE,
  mountain_id UUID NOT NULL REFERENCES mountains(id),
  trail_id UUID NOT NULL REFERENCES trails(id),
  expedition_date DATE NOT NULL,
  checkin_status VARCHAR(32) NOT NULL DEFAULT 'DRAFT' CHECK (checkin_status IN ('DRAFT', 'AWAITING_CHECKIN', 'VERIFIED_CHECKIN', 'REJECTED')),
  descent_status VARCHAR(32) NOT NULL DEFAULT 'NOT_STARTED' CHECK (descent_status IN ('NOT_STARTED', 'REPORTED', 'VERIFIED_DESCENT')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sync_status VARCHAR(24) NOT NULL DEFAULT 'LOCAL_ONLY' CHECK (sync_status IN ('LOCAL_ONLY', 'PENDING_SYNC', 'SYNCED', 'SYNC_FAILED', 'CONFLICT_REVIEW')),
  version INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_expeditions_hiker_id ON expeditions(hiker_id);
CREATE INDEX IF NOT EXISTS idx_expeditions_mountain_id ON expeditions(mountain_id);

CREATE TABLE IF NOT EXISTS checkin_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  expedition_id UUID NOT NULL REFERENCES expeditions(id) ON DELETE CASCADE,
  class_name VARCHAR(48) NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity >= 0),
  is_reusable BOOLEAN NOT NULL DEFAULT FALSE,
  manual_correction BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expected_waste (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  expedition_id UUID NOT NULL REFERENCES expeditions(id) ON DELETE CASCADE,
  class_name VARCHAR(48) NOT NULL,
  expected_quantity INTEGER NOT NULL CHECK (expected_quantity >= 0)
);

CREATE TABLE IF NOT EXISTS descent_waste (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  expedition_id UUID NOT NULL REFERENCES expeditions(id) ON DELETE CASCADE,
  class_name VARCHAR(48) NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity >= 0),
  manual_correction BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS verifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  expedition_id UUID NOT NULL REFERENCES expeditions(id) ON DELETE CASCADE,
  verification_stage VARCHAR(24) NOT NULL CHECK (verification_stage IN ('CHECKIN', 'DESCENT')),
  officer_id VARCHAR(64) NOT NULL,
  verification_status VARCHAR(24) NOT NULL CHECK (verification_status IN ('MATCH', 'REVIEW', 'PLUS_ONE', 'REJECTED')),
  verification_note TEXT,
  verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS points (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  hiker_id UUID NOT NULL REFERENCES hikers(id) ON DELETE CASCADE,
  expedition_id UUID NOT NULL REFERENCES expeditions(id) ON DELETE CASCADE,
  points_earned INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sync_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  record_id UUID NOT NULL,
  record_type VARCHAR(48) NOT NULL,
  sync_status VARCHAR(24) NOT NULL CHECK (sync_status IN ('LOCAL_ONLY', 'PENDING_SYNC', 'SYNCED', 'SYNC_FAILED', 'CONFLICT_REVIEW')),
  error_message TEXT,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
