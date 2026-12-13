-- CoopSphere Phase 3 Migration: Member Camera KYC Images (idempotent)
ALTER TABLE members ADD COLUMN IF NOT EXISTS kyc_photo_url text;
ALTER TABLE members ADD COLUMN IF NOT EXISTS kyc_doc_url text;
