-- FinTrack Incremental Migration: Support ARCHIVED state on savings_goals
-- Database: fintrack_db (MySQL 8+)

ALTER TABLE `savings_goals`
  MODIFY COLUMN `status` ENUM('ACTIVE', 'COMPLETED', 'PAUSED', 'ARCHIVED') NOT NULL DEFAULT 'ACTIVE';
