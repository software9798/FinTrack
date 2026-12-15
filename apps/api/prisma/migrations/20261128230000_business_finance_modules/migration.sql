-- Migration: Business Finance Management Modules (Profile, Budgets Scope, Vendor Bills/Purchases)
-- Reconciles columns, enums, and indexes introduced in 20261128110000_business_finance_complete
-- with the final Prisma schema using TiDB Cloud + MySQL 8.4 safe single-operation DDL and ENUM swaps.

-- 1. Businesses: enforce non-null VARCHAR(64) business_type with default 'Private Limited'
--    Uses a TiDB-safe column swap instead of in-place VARCHAR(80)->VARCHAR(64) shrink + NOT NULL modification.
--    (contact_email and contact_phone were already added in 20261128110000_business_finance_complete)
ALTER TABLE `businesses`
  ADD COLUMN `business_type_new` VARCHAR(64) NOT NULL DEFAULT 'Private Limited' AFTER `display_name`;

UPDATE `businesses`
  SET `business_type_new` = CASE
    WHEN `business_type` IS NULL OR TRIM(`business_type`) = '' THEN 'Private Limited'
    ELSE LEFT(TRIM(`business_type`), 64)
  END;

ALTER TABLE `businesses`
  DROP COLUMN `business_type`;

ALTER TABLE `businesses`
  CHANGE COLUMN `business_type_new` `business_type` VARCHAR(64) NOT NULL DEFAULT 'Private Limited';

-- 2. Budgets: transition budget_type/department_or_project -> scope/scope_label and align indexes
--    Add new workspace_id-prefixed indexes BEFORE dropping legacy indexes so budgets_workspace_id_fkey
--    retains a supporting index throughout the migration (prevents MySQL Error 1553 & TiDB FK index errors).
ALTER TABLE `budgets`
  ADD COLUMN `scope` ENUM('DEPARTMENT', 'OPERATING', 'PROJECT', 'REVENUE_TARGET') NOT NULL DEFAULT 'OPERATING' AFTER `name`;

ALTER TABLE `budgets`
  ADD COLUMN `scope_label` VARCHAR(120) NULL AFTER `scope`;

ALTER TABLE `budgets`
  ADD INDEX `budgets_workspace_id_scope_period_start_period_end_idx` (`workspace_id`, `scope`, `period_start`, `period_end`);

ALTER TABLE `budgets`
  ADD INDEX `budgets_workspace_id_category_id_idx` (`workspace_id`, `category_id`);

UPDATE `budgets`
  SET `scope` = CASE
        WHEN `budget_type` IN ('DEPARTMENT', 'OPERATING', 'PROJECT', 'REVENUE_TARGET') THEN `budget_type`
        ELSE 'OPERATING'
      END,
      `scope_label` = COALESCE(`scope_label`, `department_or_project`);

ALTER TABLE `budgets`
  DROP INDEX `budgets_workspace_id_budget_type_idx`;

ALTER TABLE `budgets`
  DROP INDEX `budgets_workspace_id_period_start_period_end_idx`;

ALTER TABLE `budgets`
  DROP COLUMN `budget_type`;

ALTER TABLE `budgets`
  DROP COLUMN `department_or_project`;

-- 3. Bills: safely transition entry_type ENUM ('BILL' -> 'VENDOR_BILL') via TiDB-safe column swap
--    bills_workspace_id_status_due_date_idx keeps bills_workspace_id_fkey supported while swapping entry_type.
ALTER TABLE `bills`
  DROP INDEX `bills_workspace_id_entry_type_idx`;

ALTER TABLE `bills`
  ADD COLUMN `entry_type_new` ENUM('VENDOR_BILL', 'PURCHASE') NOT NULL DEFAULT 'VENDOR_BILL' AFTER `account_id`;

UPDATE `bills`
  SET `entry_type_new` = CASE
    WHEN `entry_type` = 'PURCHASE' THEN 'PURCHASE'
    ELSE 'VENDOR_BILL'
  END;

ALTER TABLE `bills`
  DROP COLUMN `entry_type`;

ALTER TABLE `bills`
  CHANGE COLUMN `entry_type_new` `entry_type` ENUM('VENDOR_BILL', 'PURCHASE') NOT NULL DEFAULT 'VENDOR_BILL';

ALTER TABLE `bills`
  ADD INDEX `bills_workspace_id_entry_type_idx` (`workspace_id`, `entry_type`);
