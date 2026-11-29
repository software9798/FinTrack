-- Migration: Business Finance Management Modules (Profile, Budgets Scope, Vendor Bills/Purchases)

ALTER TABLE `businesses`
  ADD COLUMN `business_type` VARCHAR(64) NOT NULL DEFAULT 'Private Limited' AFTER `display_name`,
  ADD COLUMN `contact_email` VARCHAR(191) NULL AFTER `registration_number`,
  ADD COLUMN `contact_phone` VARCHAR(32) NULL AFTER `contact_email`;

ALTER TABLE `budgets`
  MODIFY COLUMN `category_id` BIGINT UNSIGNED NULL,
  ADD COLUMN `scope` ENUM('DEPARTMENT', 'OPERATING', 'PROJECT', 'REVENUE_TARGET') NOT NULL DEFAULT 'OPERATING' AFTER `name`,
  ADD COLUMN `scope_label` VARCHAR(120) NULL AFTER `scope`,
  DROP INDEX `budgets_workspace_id_category_id_period_start_period_end_key`,
  ADD INDEX `budgets_workspace_id_scope_period_start_period_end_idx` (`workspace_id`, `scope`, `period_start`, `period_end`),
  ADD INDEX `budgets_workspace_id_category_id_idx` (`workspace_id`, `category_id`);

ALTER TABLE `bills`
  ADD COLUMN `entry_type` ENUM('VENDOR_BILL', 'PURCHASE') NOT NULL DEFAULT 'VENDOR_BILL' AFTER `account_id`,
  ADD COLUMN `reference_no` VARCHAR(64) NULL AFTER `entry_type`,
  ADD INDEX `bills_workspace_id_entry_type_idx` (`workspace_id`, `entry_type`);
