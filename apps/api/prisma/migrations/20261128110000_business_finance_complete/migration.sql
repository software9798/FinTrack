-- FinTrack Business Finance Management incremental migration (MySQL 8+)
-- Adds Business profile type/contact fields, Business budget scopes, and Vendor Bill/Purchase entry types.

ALTER TABLE `businesses`
  ADD COLUMN `business_type` VARCHAR(80) NULL AFTER `display_name`,
  ADD COLUMN `contact_email` VARCHAR(191) NULL AFTER `registration_number`,
  ADD COLUMN `contact_phone` VARCHAR(32) NULL AFTER `contact_email`;

ALTER TABLE `bills`
  ADD COLUMN `entry_type` ENUM('BILL', 'PURCHASE') NOT NULL DEFAULT 'BILL' AFTER `account_id`,
  ADD COLUMN `reference_no` VARCHAR(64) NULL AFTER `entry_type`,
  ADD INDEX `bills_workspace_id_entry_type_idx` (`workspace_id`, `entry_type`);

ALTER TABLE `budgets`
  DROP FOREIGN KEY `budgets_category_id_fkey`,
  DROP INDEX `budgets_workspace_id_category_id_period_start_period_end_key`,
  MODIFY COLUMN `category_id` BIGINT UNSIGNED NULL,
  ADD COLUMN `budget_type` ENUM('CATEGORY', 'DEPARTMENT', 'OPERATING', 'PROJECT', 'REVENUE_TARGET') NOT NULL DEFAULT 'CATEGORY' AFTER `name`,
  ADD COLUMN `department_or_project` VARCHAR(120) NULL AFTER `budget_type`,
  ADD INDEX `budgets_workspace_id_budget_type_idx` (`workspace_id`, `budget_type`),
  ADD CONSTRAINT `budgets_category_id_fkey` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
