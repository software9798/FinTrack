-- FinTrack Incremental MySQL Migration
-- Adds default_workspace_id on users, archived_at on workspaces & businesses,
-- last_active_at on user_sessions, auth_tokens table (email verification & password reset),
-- and aligns WorkspaceRole enum to OWNER, ADMIN, ACCOUNTANT, EMPLOYEE.

-- 1. Users: default workspace pointer (Personal Finance by default)
ALTER TABLE `users`
  ADD COLUMN `default_workspace_id` BIGINT UNSIGNED NULL AFTER `password_hash`,
  ADD INDEX `users_default_workspace_id_idx` (`default_workspace_id`);

-- 2. Workspaces & Businesses: archival support
ALTER TABLE `workspaces`
  ADD COLUMN `archived_at` DATETIME(3) NULL AFTER `is_active`;

ALTER TABLE `businesses`
  ADD COLUMN `archived_at` DATETIME(3) NULL AFTER `website`,
  ADD INDEX `businesses_archived_at_idx` (`archived_at`);

-- 3. User Sessions: activity tracking
ALTER TABLE `user_sessions`
  ADD COLUMN `last_active_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) AFTER `user_agent`;

-- 4. Align WorkspaceRole enum on workspace_members & workspace_invitations
UPDATE `workspace_members` SET `role` = 'ADMIN' WHERE `role` = 'FINANCE_MANAGER';
UPDATE `workspace_members` SET `role` = 'EMPLOYEE' WHERE `role` = 'VIEWER';
ALTER TABLE `workspace_members`
  MODIFY COLUMN `role` ENUM('OWNER', 'ADMIN', 'ACCOUNTANT', 'EMPLOYEE') NOT NULL DEFAULT 'EMPLOYEE';

UPDATE `workspace_invitations` SET `role` = 'ADMIN' WHERE `role` = 'FINANCE_MANAGER';
UPDATE `workspace_invitations` SET `role` = 'EMPLOYEE' WHERE `role` = 'VIEWER';
ALTER TABLE `workspace_invitations`
  MODIFY COLUMN `role` ENUM('OWNER', 'ADMIN', 'ACCOUNTANT', 'EMPLOYEE') NOT NULL DEFAULT 'EMPLOYEE';

-- 5. Auth Tokens (Email Verification & Password Reset)
CREATE TABLE `auth_tokens` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id` BIGINT UNSIGNED NOT NULL,
  `purpose` ENUM('EMAIL_VERIFICATION', 'PASSWORD_RESET') NOT NULL,
  `token_hash` VARCHAR(128) NOT NULL,
  `expires_at` DATETIME(3) NOT NULL,
  `consumed_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  UNIQUE INDEX `auth_tokens_token_hash_key` (`token_hash`),
  INDEX `auth_tokens_user_id_purpose_expires_at_idx` (`user_id`, `purpose`, `expires_at`),
  PRIMARY KEY (`id`),
  CONSTRAINT `auth_tokens_user_id_fkey`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
    ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
