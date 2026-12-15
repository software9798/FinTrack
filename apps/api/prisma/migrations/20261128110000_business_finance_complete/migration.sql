-- FinTrack Business Finance Management incremental migration (TiDB Cloud & MySQL 8+)
-- Adds Business profile type/contact fields, Business budget scopes, and Vendor Bill/Purchase entry types.
-- Uses single-operation ALTER TABLE statements for strict TiDB multi-schema compatibility and MySQL 8.4 FK safety.

ALTER TABLE `businesses`
  ADD COLUMN `business_type` VARCHAR(80) NULL AFTER `display_name`;

ALTER TABLE `businesses`
  ADD COLUMN `contact_email` VARCHAR(191) NULL AFTER `registration_number`;

ALTER TABLE `businesses`
  ADD COLUMN `contact_phone` VARCHAR(32) NULL AFTER `contact_email`;

ALTER TABLE `bills`
  ADD COLUMN `entry_type` ENUM('BILL', 'PURCHASE') NOT NULL DEFAULT 'BILL' AFTER `account_id`;

ALTER TABLE `bills`
  ADD COLUMN `reference_no` VARCHAR(64) NULL AFTER `entry_type`;

ALTER TABLE `bills`
  ADD INDEX `bills_workspace_id_entry_type_idx` (`workspace_id`, `entry_type`);

-- Drop existing budgets_category_id_fkey (created in 20261128000000_init_fintrack_mysql with ON DELETE CASCADE)
-- and its implicit supporting index in separate ALTER TABLE statements so neither MySQL 8.0/8.4 InnoDB (Error 1826)
-- nor TiDB (Error 8200 on indexed MODIFY COLUMN) fails when recreating the constraint with ON DELETE SET NULL.
ALTER TABLE `budgets`
  DROP FOREIGN KEY `budgets_category_id_fkey`;

ALTER TABLE `budgets`
  DROP INDEX `budgets_category_id_fkey`;

ALTER TABLE `budgets`
  DROP INDEX `budgets_workspace_id_category_id_period_start_period_end_key`;

ALTER TABLE `budgets`
  MODIFY COLUMN `category_id` BIGINT UNSIGNED NULL;

ALTER TABLE `budgets`
  ADD COLUMN `budget_type` ENUM('CATEGORY', 'DEPARTMENT', 'OPERATING', 'PROJECT', 'REVENUE_TARGET') NOT NULL DEFAULT 'CATEGORY' AFTER `name`;

ALTER TABLE `budgets`
  ADD COLUMN `department_or_project` VARCHAR(120) NULL AFTER `budget_type`;

ALTER TABLE `budgets`
  ADD INDEX `budgets_workspace_id_budget_type_idx` (`workspace_id`, `budget_type`);

ALTER TABLE `budgets`
  ADD CONSTRAINT `budgets_category_id_fkey` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
