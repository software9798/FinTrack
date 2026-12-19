-- Additive backward-compatible migration: Real device session metadata & revocation reasons
-- Compatible with MySQL 8.0/8.4 and TiDB Cloud Starter (single schema-change operation per ALTER TABLE).
-- Preserves all existing rows in `user_sessions` with safe defaults / NULL values.

ALTER TABLE `user_sessions`
  ADD COLUMN `device_name` VARCHAR(120) NULL AFTER `token_hash`;

ALTER TABLE `user_sessions`
  ADD COLUMN `device_type` VARCHAR(24) NOT NULL DEFAULT 'unknown' AFTER `device_name`;

ALTER TABLE `user_sessions`
  ADD COLUMN `device_vendor` VARCHAR(64) NULL AFTER `device_type`;

ALTER TABLE `user_sessions`
  ADD COLUMN `device_model` VARCHAR(80) NULL AFTER `device_vendor`;

ALTER TABLE `user_sessions`
  ADD COLUMN `os_name` VARCHAR(64) NULL AFTER `device_model`;

ALTER TABLE `user_sessions`
  ADD COLUMN `os_version` VARCHAR(32) NULL AFTER `os_name`;

ALTER TABLE `user_sessions`
  ADD COLUMN `browser_name` VARCHAR(64) NULL AFTER `os_version`;

ALTER TABLE `user_sessions`
  ADD COLUMN `browser_version` VARCHAR(32) NULL AFTER `browser_name`;

ALTER TABLE `user_sessions`
  ADD COLUMN `approx_location` VARCHAR(160) NULL AFTER `ip_address`;

ALTER TABLE `user_sessions`
  ADD COLUMN `revocation_reason` VARCHAR(64) NULL AFTER `revoked_at`;

ALTER TABLE `user_sessions`
  ADD INDEX `user_sessions_user_id_revoked_at_expires_at_idx`(`user_id`, `revoked_at`, `expires_at`);
