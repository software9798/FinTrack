-- Migration: Align Workspaces index, ReceiptDocument v2 columns/FK/indexes, and SupportTicket table
-- Brings the MySQL 8.4 / Oracle MySQL HeatWave schema into exact parity with apps/api/prisma/schema.prisma.

-- 1. Workspaces: replace (type, is_active) index with (type, is_active, archived_at)
ALTER TABLE `workspaces`
  ADD INDEX `workspaces_type_is_active_archived_at_idx`(`type`, `is_active`, `archived_at`),
  DROP INDEX `workspaces_type_is_active_idx`;

-- 2. Receipt Documents: safely transition ocr_status ENUM under MySQL 8.4 strict mode
ALTER TABLE `receipt_documents`
  MODIFY COLUMN `ocr_status` ENUM('PENDING', 'PROCESSED', 'UPLOADED', 'PROCESSING', 'REVIEW_REQUIRED', 'CONFIRMED', 'FAILED') NOT NULL DEFAULT 'UPLOADED';

UPDATE `receipt_documents`
  SET `ocr_status` = 'UPLOADED'
  WHERE `ocr_status` = 'PENDING';

UPDATE `receipt_documents`
  SET `ocr_status` = 'CONFIRMED'
  WHERE `ocr_status` = 'PROCESSED';

ALTER TABLE `receipt_documents`
  MODIFY COLUMN `ocr_status` ENUM('UPLOADED', 'PROCESSING', 'REVIEW_REQUIRED', 'CONFIRMED', 'FAILED') NOT NULL DEFAULT 'UPLOADED',
  ADD COLUMN `invoice_id` BIGINT UNSIGNED NULL AFTER `transaction_id`,
  ADD COLUMN `file_size_bytes` INTEGER UNSIGNED NOT NULL DEFAULT 0 AFTER `mime_type`,
  ADD COLUMN `sha256_hash` VARCHAR(64) NULL AFTER `file_size_bytes`,
  ADD COLUMN `document_kind` ENUM('RECEIPT_IMAGE', 'SHOPPING_BILL', 'EXPENSE_RECEIPT', 'BUSINESS_PURCHASE_INVOICE', 'PDF_DOCUMENT', 'OTHER') NOT NULL DEFAULT 'RECEIPT_IMAGE' AFTER `storage_url`,
  ADD COLUMN `processing_error` TEXT NULL AFTER `ocr_status`,
  ADD COLUMN `extracted_tax_amount` DECIMAL(19, 4) NULL AFTER `extracted_amount`,
  ADD COLUMN `invoice_number` VARCHAR(64) NULL AFTER `extracted_date`,
  ADD COLUMN `suggested_category` VARCHAR(80) NULL AFTER `invoice_number`,
  ADD COLUMN `suggested_workspace_scope` VARCHAR(24) NULL AFTER `suggested_category`,
  ADD COLUMN `category` VARCHAR(80) NULL AFTER `suggested_workspace_scope`,
  ADD COLUMN `notes` TEXT NULL AFTER `category`,
  ADD COLUMN `extraction_confidence` DECIMAL(5, 4) NULL AFTER `notes`,
  ADD COLUMN `is_archived` BOOLEAN NOT NULL DEFAULT false AFTER `extracted_json`,
  ADD COLUMN `archived_at` DATETIME(3) NULL AFTER `is_archived`,
  ADD COLUMN `confirmed_at` DATETIME(3) NULL AFTER `archived_at`,
  ADD INDEX `receipt_documents_workspace_id_is_archived_created_at_idx`(`workspace_id`, `is_archived`, `created_at`),
  ADD INDEX `receipt_documents_workspace_id_category_idx`(`workspace_id`, `category`),
  ADD INDEX `receipt_documents_workspace_id_transaction_id_idx`(`workspace_id`, `transaction_id`),
  ADD INDEX `receipt_documents_workspace_id_invoice_id_idx`(`workspace_id`, `invoice_id`);

ALTER TABLE `receipt_documents`
  ADD CONSTRAINT `receipt_documents_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- 3. Support Tickets: create table with explicit PRIMARY KEY and foreign keys
CREATE TABLE `support_tickets` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `ticket_number` VARCHAR(40) NOT NULL,
    `workspace_id` BIGINT UNSIGNED NULL,
    `user_id` BIGINT UNSIGNED NULL,
    `subject` VARCHAR(180) NOT NULL,
    `category` VARCHAR(64) NOT NULL,
    `priority` ENUM('LOW', 'MEDIUM', 'HIGH', 'URGENT') NOT NULL DEFAULT 'MEDIUM',
    `message` TEXT NOT NULL,
    `contact_email` VARCHAR(191) NOT NULL,
    `status` ENUM('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED') NOT NULL DEFAULT 'OPEN',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `support_tickets_ticket_number_key`(`ticket_number`),
    INDEX `support_tickets_workspace_id_status_created_at_idx`(`workspace_id`, `status`, `created_at`),
    INDEX `support_tickets_user_id_created_at_idx`(`user_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `support_tickets`
  ADD CONSTRAINT `support_tickets_workspace_id_fkey` FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `support_tickets`
  ADD CONSTRAINT `support_tickets_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
