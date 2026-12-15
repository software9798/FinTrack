-- FinTrack Incremental Migration: Support ARCHIVED state on savings_goals
-- Database: fintrack_db (TiDB Cloud Starter MySQL 8.0-compatible & MySQL 8.4)
-- Uses single-operation DDL and a shadow column swap to avoid TiDB Error 8200 on indexed ENUM MODIFY COLUMN.

-- 1. Keep savings_goals_workspace_id_fkey supported while rebuilding savings_goals_workspace_id_status_idx
ALTER TABLE `savings_goals`
  ADD INDEX `savings_goals_workspace_id_tmp_idx` (`workspace_id`);

ALTER TABLE `savings_goals`
  DROP INDEX `savings_goals_workspace_id_status_idx`;

-- 2. Expand status ENUM safely via column swap
ALTER TABLE `savings_goals`
  ADD COLUMN `status_new` ENUM('ACTIVE', 'COMPLETED', 'PAUSED', 'ARCHIVED') NOT NULL DEFAULT 'ACTIVE' AFTER `target_date`;

UPDATE `savings_goals`
  SET `status_new` = `status`;

ALTER TABLE `savings_goals`
  DROP COLUMN `status`;

ALTER TABLE `savings_goals`
  CHANGE COLUMN `status_new` `status` ENUM('ACTIVE', 'COMPLETED', 'PAUSED', 'ARCHIVED') NOT NULL DEFAULT 'ACTIVE';

-- 3. Restore composite index and drop temporary helper index
ALTER TABLE `savings_goals`
  ADD INDEX `savings_goals_workspace_id_status_idx` (`workspace_id`, `status`);

ALTER TABLE `savings_goals`
  DROP INDEX `savings_goals_workspace_id_tmp_idx`;
