-- Migration: Align Workspaces index, ReceiptDocument v2 columns/FK/indexes, and SupportTicket table
-- Brings the TiDB Cloud Starter (MySQL 8.0-compatible) & MySQL 8.4 schema into exact parity with apps/api/prisma/schema.prisma.
-- Uses single-operation ALTER TABLE statements and TiDB-safe ENUM column swaps (avoids TiDB Error 8200 / 1072).

-- 1. Workspaces: replace (type, is_active) index with (type, is_active, archived_at)
ALTER TABLE `workspaces`
  ADD INDEX `workspaces_type_is_active_archived_at_idx`(`type`, `is_active`, `archived_at`);

ALTER TABLE `workspaces`
  DROP INDEX `workspaces_type_is_active_idx`;

-- 2. Receipt Documents: add workspace_id-prefixed index FIRST so receipt_documents_workspace_id_fkey
--    keeps a supporting index while dropping/rebuilding receipt_documents_workspace_id_ocr_status_idx.
ALTER TABLE `receipt_documents`
  ADD INDEX `receipt_documents_workspace_id_transaction_id_idx`(`workspace_id`, `transaction_id`);

ALTER TABLE `receipt_documents`
  DROP INDEX `receipt_documents_workspace_id_ocr_status_idx`;

ALTER TABLE `receipt_documents`
  ADD COLUMN `ocr_status_new` ENUM('UPLOADED', 'PROCESSING', 'REVIEW_REQUIRED', 'CONFIRMED', 'FAILED') NOT NULL DEFAULT 'UPLOADED' AFTER `ocr_status`;

UPDATE `receipt_documents`
  SET `ocr_status_new` = CASE `ocr_status`
    WHEN 'PENDING' THEN 'UPLOADED'
    WHEN 'PROCESSED' THEN 'CONFIRMED'
    WHEN 'FAILED' THEN 'FAILED'
    ELSE 'UPLOADED'
  END;

ALTER TABLE `receipt_documents`
  DROP COLUMN `ocr_status`;

ALTER TABLE `receipt_documents`
  CHANGE COLUMN `ocr_status_new` `ocr_status` ENUM('UPLOADED', 'PROCESSING', 'REVIEW_REQUIRED', 'CONFIRMED', 'FAILED') NOT NULL DEFAULT 'UPLOADED';

ALTER TABLE `receipt_documents`
  ADD INDEX `receipt_documents_workspace_id_ocr_status_idx`(`workspace_id`, `ocr_status`);

ALTER TABLE `receipt_documents`
  ADD COLUMN `invoice_id` BIGINT UNSIGNED NULL AFTER `transaction_id`;

ALTER TABLE `receipt_documents`
  ADD COLUMN `file_size_bytes` INTEGER UNSIGNED NOT NULL DEFAULT 0 AFTER `mime_type`;

ALTER TABLE `receipt_documents`
  ADD COLUMN `sha256_hash` VARCHAR(64) NULL AFTER `file_size_bytes`;

ALTER TABLE `receipt_documents`
  ADD COLUMN `document_kind` ENUM('RECEIPT_IMAGE', 'SHOPPING_BILL', 'EXPENSE_RECEIPT', 'BUSINESS_PURCHASE_INVOICE', 'PDF_DOCUMENT', 'OTHER') NOT NULL DEFAULT 'RECEIPT_IMAGE' AFTER `storage_url`;

ALTER TABLE `receipt_documents`
  ADD COLUMN `processing_error` TEXT NULL AFTER `ocr_status`;

ALTER TABLE `receipt_documents`
  ADD COLUMN `extracted_tax_amount` DECIMAL(19, 4) NULL AFTER `extracted_amount`;

ALTER TABLE `receipt_documents`
  ADD COLUMN `invoice_number` VARCHAR(64) NULL AFTER `extracted_date`;

ALTER TABLE `receipt_documents`
  ADD COLUMN `suggested_category` VARCHAR(80) NULL AFTER `invoice_number`;

ALTER TABLE `receipt_documents`
  ADD COLUMN `suggested_workspace_scope` VARCHAR(24) NULL AFTER `suggested_category`;

ALTER TABLE `receipt_documents`
  ADD COLUMN `category` VARCHAR(80) NULL AFTER `suggested_workspace_scope`;

ALTER TABLE `receipt_documents`
  ADD COLUMN `notes` TEXT NULL AFTER `category`;

ALTER TABLE `receipt_documents`
  ADD COLUMN `extraction_confidence` DECIMAL(5, 4) NULL AFTER `notes`;

ALTER TABLE `receipt_documents`
  ADD COLUMN `is_archived` BOOLEAN NOT NULL DEFAULT false AFTER `extracted_json`;

ALTER TABLE `receipt_documents`
  ADD COLUMN `archived_at` DATETIME(3) NULL AFTER `is_archived`;

ALTER TABLE `receipt_documents`
  ADD COLUMN `confirmed_at` DATETIME(3) NULL AFTER `archived_at`;

ALTER TABLE `receipt_documents`
  ADD INDEX `receipt_documents_workspace_id_is_archived_created_at_idx`(`workspace_id`, `is_archived`, `created_at`);

ALTER TABLE `receipt_documents`
  ADD INDEX `receipt_documents_workspace_id_category_idx`(`workspace_id`, `category`);

ALTER TABLE `receipt_documents`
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
