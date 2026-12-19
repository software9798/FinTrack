-- Additive backward-compatible migration: Real profile preferences, TOTP 2FA, recovery codes, idle session timeout, and business PAN/logo
-- Compatible with MySQL 8.0/8.4 and TiDB Cloud Starter (single schema-change operation per ALTER TABLE).
-- Preserves all existing rows in users, user_profiles, user_sessions, and businesses.

ALTER TABLE `users`
  ADD COLUMN `phone_verified_at` DATETIME(3) NULL AFTER `email_verified_at`;

ALTER TABLE `users`
  ADD COLUMN `pending_email` VARCHAR(191) NULL AFTER `phone_verified_at`;

ALTER TABLE `users`
  ADD COLUMN `last_login_at` DATETIME(3) NULL AFTER `pending_email`;

ALTER TABLE `users`
  ADD COLUMN `two_factor_enabled` BOOLEAN NOT NULL DEFAULT false AFTER `last_login_at`;

ALTER TABLE `users`
  ADD COLUMN `two_factor_secret_enc` TEXT NULL AFTER `two_factor_enabled`;

ALTER TABLE `users`
  ADD COLUMN `two_factor_pending_secret_enc` TEXT NULL AFTER `two_factor_secret_enc`;

ALTER TABLE `users`
  ADD COLUMN `two_factor_verified_at` DATETIME(3) NULL AFTER `two_factor_pending_secret_enc`;

ALTER TABLE `users`
  ADD COLUMN `two_factor_last_used_step` BIGINT NULL AFTER `two_factor_verified_at`;

ALTER TABLE `users`
  ADD COLUMN `deletion_requested_at` DATETIME(3) NULL AFTER `two_factor_last_used_step`;

ALTER TABLE `user_profiles`
  ADD COLUMN `language` VARCHAR(16) NOT NULL DEFAULT 'en-IN' AFTER `preferred_currency`;

ALTER TABLE `user_profiles`
  ADD COLUMN `date_format` VARCHAR(16) NOT NULL DEFAULT 'DD/MM/YYYY' AFTER `language`;

ALTER TABLE `user_profiles`
  ADD COLUMN `number_format` VARCHAR(16) NOT NULL DEFAULT 'en-IN' AFTER `date_format`;

ALTER TABLE `user_profiles`
  ADD COLUMN `first_day_of_week` INTEGER NOT NULL DEFAULT 1 AFTER `number_format`;

ALTER TABLE `user_profiles`
  ADD COLUMN `fiscal_year_start_month` INTEGER NOT NULL DEFAULT 4 AFTER `first_day_of_week`;

ALTER TABLE `user_profiles`
  ADD COLUMN `theme_preference` VARCHAR(16) NOT NULL DEFAULT 'dark' AFTER `fiscal_year_start_month`;

ALTER TABLE `user_profiles`
  ADD COLUMN `idle_timeout_minutes` INTEGER NOT NULL DEFAULT 60 AFTER `theme_preference`;

ALTER TABLE `user_profiles`
  ADD COLUMN `login_alerts_enabled` BOOLEAN NOT NULL DEFAULT true AFTER `idle_timeout_minutes`;

ALTER TABLE `user_profiles`
  ADD COLUMN `ai_context_enabled` BOOLEAN NOT NULL DEFAULT true AFTER `login_alerts_enabled`;

ALTER TABLE `user_profiles`
  ADD COLUMN `notification_privacy_mode` BOOLEAN NOT NULL DEFAULT false AFTER `ai_context_enabled`;

ALTER TABLE `businesses`
  ADD COLUMN `pan_number` VARCHAR(16) NULL AFTER `tax_id`;

ALTER TABLE `businesses`
  ADD COLUMN `logo_url` VARCHAR(512) NULL AFTER `registration_number`;

ALTER TABLE `user_sessions`
  ADD COLUMN `last_user_activity_at` DATETIME(3) NULL AFTER `last_active_at`;

ALTER TABLE `user_sessions`
  ADD COLUMN `idle_expires_at` DATETIME(3) NULL AFTER `last_user_activity_at`;

CREATE TABLE `two_factor_recovery_codes` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `user_id` BIGINT UNSIGNED NOT NULL,
    `code_hash` VARCHAR(128) NOT NULL,
    `used_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `two_factor_recovery_codes_code_hash_key`(`code_hash`),
    INDEX `two_factor_recovery_codes_user_id_used_at_idx`(`user_id`, `used_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `two_factor_recovery_codes`
  ADD CONSTRAINT `two_factor_recovery_codes_user_id_fkey`
  FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
