-- Migration: Business Finance Management Modules (Profile, Budgets Scope, Vendor Bills/Purchases)
-- Reconciles columns, enums, and indexes introduced in 20261128110000_business_finance_complete
-- with the final Prisma schema without duplicating columns/indexes or losing existing data.

-- 1. Businesses: enforce non-null VARCHAR(64) business_type with default 'Private Limited'
--    (contact_email and contact_phone were already added in 20261128110000_business_finance_complete)
UPDATE `businesses`
  SET `business_type` = 'Private Limited'
  WHERE `business_type` IS NULL OR TRIM(`business_type`) = '';

UPDATE `businesses`
  SET `business_type` = LEFT(`business_type`, 64)
  WHERE CHAR_LENGTH(`business_type`) > 64;

ALTER TABLE `businesses`
  MODIFY COLUMN `business_type` VARCHAR(64) NOT NULL DEFAULT 'Private Limited';

-- 2. Budgets: transition budget_type/department_or_project -> scope/scope_label and align indexes
--    Add new workspace_id-prefixed indexes BEFORE dropping legacy indexes so budgets_workspace_id_fkey
--    retains a supporting index throughout the migration (prevents MySQL Error 1553).
ALTER TABLE `budgets`
  ADD COLUMN `scope` ENUM('DEPARTMENT', 'OPERATING', 'PROJECT', 'REVENUE_TARGET') NOT NULL DEFAULT 'OPERATING' AFTER `name`,
  ADD COLUMN `scope_label` VARCHAR(120) NULL AFTER `scope`,
  ADD INDEX `budgets_workspace_id_scope_period_start_period_end_idx` (`workspace_id`, `scope`, `period_start`, `period_end`),
  ADD INDEX `budgets_workspace_id_category_id_idx` (`workspace_id`, `category_id`);

UPDATE `budgets`
  SET `scope` = CASE
        WHEN `budget_type` IN ('DEPARTMENT', 'OPERATING', 'PROJECT', 'REVENUE_TARGET') THEN `budget_type`
        ELSE 'OPERATING'
      END,
      `scope_label` = COALESCE(`scope_label`, `department_or_project`);

ALTER TABLE `budgets`
  DROP INDEX `budgets_workspace_id_budget_type_idx`,
  DROP INDEX `budgets_workspace_id_period_start_period_end_idx`,
  DROP COLUMN `budget_type`,
  DROP COLUMN `department_or_project`;

-- 3. Bills: safely transition entry_type ENUM ('BILL' -> 'VENDOR_BILL') under MySQL 8.4 strict mode
--    (reference_no and bills_workspace_id_entry_type_idx were already added in 20261128110000_business_finance_complete)
ALTER TABLE `bills`
  MODIFY COLUMN `entry_type` ENUM('BILL', 'VENDOR_BILL', 'PURCHASE') NOT NULL DEFAULT 'VENDOR_BILL';

UPDATE `bills`
  SET `entry_type` = 'VENDOR_BILL'
  WHERE `entry_type` = 'BILL';

ALTER TABLE `bills`
  MODIFY COLUMN `entry_type` ENUM('VENDOR_BILL', 'PURCHASE') NOT NULL DEFAULT 'VENDOR_BILL';
