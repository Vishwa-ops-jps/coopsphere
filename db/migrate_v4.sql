-- CoopSphere Phase 4 Migration: Customer / Member Self-Service Login
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK(role IN('admin','manager','officer','cashier','accountant','auditor','member'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS member_id uuid REFERENCES members;
CREATE UNIQUE INDEX IF NOT EXISTS users_member_id_uniq ON users(member_id) WHERE member_id IS NOT NULL;
