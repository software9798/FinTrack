import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  confirmWorkspaceDocument,
  requestSignedDocumentLink,
  retryWorkspaceDocumentExtraction,
  updateWorkspaceDocumentReview,
  type DocumentKind,
  type DocumentLineItem,
  type DocumentProcessingStatus,
  type DocumentRecordDto,
  type WorkspaceDocumentHeaders,
} from '../../services/documentApiClient';
import { PrivateDocumentPreview } from './PrivateDocumentPreview';

const STATUS_STEPS: { key: DocumentProcessingStatus; label: string }[] = [
  { key: 'UPLOADED', label: 'Uploaded' },
  { key: 'PROCESSING', label: 'Processing' },
  { key: 'REVIEW_REQUIRED', label: 'Review Required' },
  { key: 'CONFIRMED', label: 'Confirmed' },
];

const DOCUMENT_KIND_OPTIONS: { value: DocumentKind; label: string }[] = [
  { value: 'RECEIPT_IMAGE', label: 'Receipt Image' },
  { value: 'SHOPPING_BILL', label: 'Shopping Bill' },
  { value: 'EXPENSE_RECEIPT', label: 'Expense Receipt' },
  { value: 'BUSINESS_PURCHASE_INVOICE', label: 'Business Purchase Invoice' },
  { value: 'PDF_DOCUMENT', label: 'PDF Document' },
  { value: 'OTHER', label: 'Other Financial Document' },
];

const CORE_CATEGORIES = [
  'Food',
  'Shopping',
  'Travel',
  'Utilities',
  'Office Expenses',
  'Purchases',
  'Transport',
  'Entertainment',
  'Marketing',
  'Salaries',
  'Others',
];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export interface ConfirmFinancialRecordPayload {
  merchantName: string;
  transactionDate: string;
  totalAmount: number;
  taxAmount: number | null;
  currency: string;
  invoiceNumber: string | null;
  category: string;
  accountId: string;
  accountName: string;
  notes: string;
  document: DocumentRecordDto;
}

interface ReceiptReviewModalProps {
  open: boolean;
  document: DocumentRecordDto | null;
  workspaceHeaders: WorkspaceDocumentHeaders;
  availableCategories: string[];
  categoryRecords?: { id: string; name: string }[];
  accounts: { id: string; name: string }[];
  onClose: () => void;
  onDocumentUpdated: (doc: DocumentRecordDto) => void;
  onConfirmCreateRecord: (payload: ConfirmFinancialRecordPayload) => Promise<{
    transactionId: string;
    transactionLabel: string;
  }>;
  onAtomicConfirmed?: () => Promise<void>;
}

export function ReceiptReviewModal({
  open,
  document: doc,
  workspaceHeaders,
  availableCategories,
  categoryRecords,
  accounts,
  onClose,
  onDocumentUpdated,
  onConfirmCreateRecord,
  onAtomicConfirmed,
}: ReceiptReviewModalProps) {
  const [merchantName, setMerchantName] = useState('');
  const [transactionDate, setTransactionDate] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [taxAmount, setTaxAmount] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [category, setCategory] = useState('Food');
  const [documentKind, setDocumentKind] = useState<DocumentKind>('RECEIPT_IMAGE');
  const [accountId, setAccountId] = useState('');
  const [notes, setNotes] = useState('');
  const [lineItems, setLineItems] = useState<DocumentLineItem[]>([]);
  const [userVerified, setUserVerified] = useState(false);

  const [savingDraft, setSavingDraft] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const confirmInFlightRef = useRef(false);

  const categoryOptions = useMemo(() => {
    const merged = new Set<string>([...CORE_CATEGORIES, ...availableCategories]);
    if (doc?.suggestedCategory) merged.add(doc.suggestedCategory);
    if (doc?.category) merged.add(doc.category);
    return Array.from(merged);
  }, [availableCategories, doc?.category, doc?.suggestedCategory]);

  const lastDocIdentityRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open || !doc) {
      lastDocIdentityRef.current = null;
      return;
    }
    const identity = `${doc.id}:${doc.updatedAt ?? ''}`;
    if (lastDocIdentityRef.current === identity) return;
    lastDocIdentityRef.current = identity;

    setMerchantName(doc.merchantName ?? '');
    setTransactionDate(doc.transactionDate ?? new Date().toISOString().slice(0, 10));
    setTotalAmount(doc.totalAmount !== null && doc.totalAmount !== undefined ? String(doc.totalAmount) : '');
    setTaxAmount(doc.taxAmount !== null && doc.taxAmount !== undefined ? String(doc.taxAmount) : '');
    setCurrency(doc.currency || workspaceHeaders.currency || 'INR');
    setInvoiceNumber(doc.invoiceNumber ?? '');
    setCategory(
      doc.category ||
        doc.suggestedCategory ||
        (workspaceHeaders.scope === 'business' ? 'Office Expenses' : 'Food')
    );
    setDocumentKind(doc.documentKind || 'RECEIPT_IMAGE');
    setAccountId((prev) =>
      prev && accounts.some((a) => a.id === prev) ? prev : (accounts[0]?.id ?? 'default-wallet')
    );
    setNotes(doc.notes ?? '');
    setLineItems(Array.isArray(doc.lineItems) ? doc.lineItems : []);
    setUserVerified(doc.status === 'CONFIRMED');
    setErrorMsg(null);
  }, [open, doc, accounts, workspaceHeaders.currency, workspaceHeaders.scope]);

  useEffect(() => {
    if (!open || !doc) return;
    if (!accountId || !accounts.some((a) => a.id === accountId)) {
      setAccountId(accounts[0]?.id ?? 'default-wallet');
    }
  }, [open, doc?.id, accounts, accountId]);

  if (!open || !doc) return null;

  const isConfirmed = doc.status === 'CONFIRMED';
  const isFailed = doc.status === 'FAILED';
  const workspaceMismatch =
    doc.suggestedWorkspaceScope && doc.suggestedWorkspaceScope !== workspaceHeaders.scope;

  const currentStepIndex = STATUS_STEPS.findIndex((s) => s.key === doc.status);

  const addLineItem = () => {
    setLineItems((prev) => [
      ...prev,
      { description: '', quantity: 1, unitPrice: 0, lineTotal: 0 },
    ]);
  };

  const updateLineItem = (
    idx: number,
    field: keyof DocumentLineItem,
    rawVal: string
  ) => {
    setLineItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        if (field === 'description') {
          return { ...item, description: rawVal };
        }
        const num = Number(rawVal);
        const safe = Number.isFinite(num) && num >= 0 ? num : 0;
        const next = { ...item, [field]: safe };
        if (field === 'quantity' || field === 'unitPrice') {
          next.lineTotal = Math.round(next.quantity * next.unitPrice * 100) / 100;
        }
        return next;
      })
    );
  };

  const removeLineItem = (idx: number) => {
    setLineItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const cleanLineItems = (): DocumentLineItem[] =>
    lineItems
      .filter((item) => item.description.trim().length > 0)
      .map((item) => ({
        description: item.description.trim(),
        quantity: item.quantity > 0 ? item.quantity : 1,
        unitPrice: item.unitPrice >= 0 ? item.unitPrice : 0,
        lineTotal:
          item.lineTotal >= 0
            ? Math.round(item.lineTotal * 100) / 100
            : Math.round(item.quantity * item.unitPrice * 100) / 100,
      }));

  const handleSaveDraft = async () => {
    setErrorMsg(null);
    const parsedTotal = totalAmount.trim() ? Number(totalAmount) : null;
    const parsedTax = taxAmount.trim() ? Number(taxAmount) : null;
    if (parsedTotal !== null && (!Number.isFinite(parsedTotal) || parsedTotal < 0)) {
      setErrorMsg('Enter a valid non-negative total amount.');
      return;
    }
    if (parsedTax !== null && (!Number.isFinite(parsedTax) || parsedTax < 0)) {
      setErrorMsg('Enter a valid non-negative tax amount.');
      return;
    }

    setSavingDraft(true);
    try {
      const { document: updated } = await updateWorkspaceDocumentReview(workspaceHeaders, doc.id, {
        merchantName: merchantName.trim() || null,
        transactionDate: transactionDate.trim() || null,
        totalAmount: parsedTotal,
        taxAmount: parsedTax,
        currency,
        invoiceNumber: invoiceNumber.trim() || null,
        category: category.trim() || null,
        documentKind,
        lineItems: cleanLineItems(),
        notes: notes.trim() || null,
      });
      onDocumentUpdated(updated);
      toast.success('Manual corrections saved. Confirm when ready to post to your ledger.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save manual corrections.');
    } finally {
      setSavingDraft(false);
    }
  };

  const handleRetryScan = async () => {
    setErrorMsg(null);
    setRetrying(true);
    try {
      const res = await retryWorkspaceDocumentExtraction(
        workspaceHeaders,
        doc.id,
        categoryOptions
      );
      onDocumentUpdated(res.document);
      if (res.extractionError) {
        toast.error(res.extractionError);
      } else {
        toast.success('Receipt re-scanned with Gemini AI. Please review extracted fields.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Retry extraction failed.';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setRetrying(false);
    }
  };

  const handleConfirmAndSave = async () => {
    if (isConfirmed || confirmInFlightRef.current) return;
    setErrorMsg(null);

    if (!merchantName.trim()) {
      setErrorMsg('Merchant or vendor name is required before confirming.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(transactionDate.trim())) {
      setErrorMsg('Please enter a valid transaction date (YYYY-MM-DD).');
      return;
    }
    const parsedTotal = Number(totalAmount);
    if (!Number.isFinite(parsedTotal) || parsedTotal <= 0) {
      setErrorMsg('Total amount must be greater than 0 to save a financial record.');
      return;
    }
    const parsedTax = taxAmount.trim() ? Number(taxAmount) : null;
    if (parsedTax !== null && (!Number.isFinite(parsedTax) || parsedTax < 0)) {
      setErrorMsg('Tax amount cannot be negative.');
      return;
    }
    if (!userVerified) {
      setErrorMsg('Please check the confirmation box verifying the extracted details and workspace.');
      return;
    }

    const isDbAuthenticated = Boolean(workspaceHeaders.authWorkspaceId);
    const selectedAccount = accounts.find((a) => a.id === accountId) ?? accounts[0];

    if (isDbAuthenticated) {
      if (!selectedAccount || !/^[1-9]\d{0,19}$/.test(selectedAccount.id)) {
        setErrorMsg(
          'An active database account is required before confirming this receipt. Create or select a saved account in Accounts first.'
        );
        return;
      }
    }

    const effectiveAccount = selectedAccount ?? {
      id: 'default-wallet',
      name: workspaceHeaders.scope === 'business' ? 'Business Cash Account' : 'Personal Wallet',
    };

    const matchedCategoryRecord = categoryRecords?.find(
      (c) => c.name.toLowerCase() === category.trim().toLowerCase() && /^[1-9]\d{0,19}$/.test(c.id)
    );

    confirmInFlightRef.current = true;
    setConfirming(true);
    try {
      const sanitizedItems = cleanLineItems();
      const roundedTotal = Math.round(parsedTotal * 100) / 100;
      const roundedTax = parsedTax !== null ? Math.round(parsedTax * 100) / 100 : null;

      if (isDbAuthenticated) {
        // Single atomic backend $transaction: creates persisted DB transaction,
        // decrements account balance, links document -> transactionId, and logs audit event.
        const { document: confirmedDoc } = await confirmWorkspaceDocument(
          workspaceHeaders,
          doc.id,
          {
            merchantName: merchantName.trim(),
            transactionDate: transactionDate.trim(),
            totalAmount: roundedTotal,
            taxAmount: roundedTax,
            currency,
            invoiceNumber: invoiceNumber.trim() || null,
            category: category.trim(),
            documentKind,
            lineItems: sanitizedItems,
            notes: notes.trim() || null,
            accountId: effectiveAccount.id,
            ...(matchedCategoryRecord ? { categoryId: matchedCategoryRecord.id } : {}),
          }
        );

        await onAtomicConfirmed?.();
        onDocumentUpdated(confirmedDoc);
        toast.success(
          `Confirmed & saved "${merchantName.trim()}" to ${workspaceHeaders.workspaceName}.`
        );
        onClose();
        return;
      }

      const created = await onConfirmCreateRecord({
        merchantName: merchantName.trim(),
        transactionDate: transactionDate.trim(),
        totalAmount: roundedTotal,
        taxAmount: roundedTax,
        currency,
        invoiceNumber: invoiceNumber.trim() || null,
        category: category.trim(),
        accountId: effectiveAccount.id,
        accountName: effectiveAccount.name,
        notes: notes.trim(),
        document: doc,
      });

      const { document: confirmedDoc } = await confirmWorkspaceDocument(workspaceHeaders, doc.id, {
        merchantName: merchantName.trim(),
        transactionDate: transactionDate.trim(),
        totalAmount: roundedTotal,
        taxAmount: roundedTax,
        currency,
        invoiceNumber: invoiceNumber.trim() || null,
        category: category.trim(),
        documentKind,
        lineItems: sanitizedItems,
        notes: notes.trim() || null,
        attachedTransactionId: created.transactionId,
        attachedTransactionLabel: created.transactionLabel,
      });

      onDocumentUpdated(confirmedDoc);
      toast.success(
        `Confirmed & saved "${merchantName.trim()}" to ${workspaceHeaders.workspaceName}.`
      );
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to confirm document.';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      confirmInFlightRef.current = false;
      setConfirming(false);
    }
  };

  const handleTemporaryDownload = async () => {
    setDownloading(true);
    try {
      const link = await requestSignedDocumentLink(workspaceHeaders, doc.id, 'attachment');
      const anchor = window.document.createElement('a');
      anchor.href = link.url;
      anchor.download = link.fileName;
      window.document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      toast.success('Downloading via short-lived access-controlled link.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not generate download link.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3 sm:p-5 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-review-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-violet-400/25 dark:bg-[#0D122C]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-white/10">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0 text-violet-500 dark:text-cyan-400" />
              <h2
                id="receipt-review-title"
                className="truncate text-base font-semibold text-slate-900 dark:text-white"
              >
                {isConfirmed ? 'Confirmed Receipt & Document Details' : 'Review Extracted Receipt Data'}
              </h2>
            </div>
            <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
              {doc.fileName} · {formatFileSize(doc.fileSizeBytes)} · Private Workspace Vault
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleTemporaryDownload}
              disabled={downloading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-white/15 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10 cursor-pointer"
            >
              {downloading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              Download
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close document review modal"
              className="rounded-xl p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-white/10 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Status Stepper Bar */}
        <div className="border-b border-slate-200/80 bg-slate-50/70 px-5 py-2.5 dark:border-white/10 dark:bg-white/[0.02]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {STATUS_STEPS.map((step, idx) => {
                const completed = !isFailed && currentStepIndex > idx;
                const active = !isFailed && currentStepIndex === idx;
                return (
                  <React.Fragment key={step.key}>
                    <span
                      className={`inline-flex items-center gap-1.5 font-medium ${
                        completed
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : active
                            ? 'text-violet-700 dark:text-cyan-300 font-semibold'
                            : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      <span
                        className={`flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold ${
                          completed
                            ? 'bg-emerald-500 text-white'
                            : active
                              ? 'bg-violet-600 text-white'
                              : 'bg-slate-200 text-slate-500 dark:bg-white/10 dark:text-slate-400'
                        }`}
                      >
                        {idx + 1}
                      </span>
                      {step.label}
                    </span>
                    {idx < STATUS_STEPS.length - 1 && (
                      <span className="text-slate-300 dark:text-slate-600">/</span>
                    )}
                  </React.Fragment>
                );
              })}
              {isFailed && (
                <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold">
                  <AlertCircle className="h-3.5 w-3.5" />
                  Failed
                </span>
              )}
            </div>

            {!isConfirmed && (
              <button
                type="button"
                onClick={handleRetryScan}
                disabled={retrying}
                className="inline-flex items-center gap-1.5 rounded-lg border border-violet-300/70 bg-violet-50 px-2.5 py-1 text-xs font-medium text-violet-700 hover:bg-violet-100 disabled:opacity-60 dark:border-violet-400/30 dark:bg-violet-500/15 dark:text-violet-200 dark:hover:bg-violet-500/25 cursor-pointer"
              >
                {retrying ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                {isFailed ? 'Retry AI Scan' : 'Re-run AI Scan'}
              </button>
            )}
          </div>
        </div>

        {/* Two-column Body */}
        <div className="grid flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-12">
          {/* Left: Private Document Preview */}
          <div className="flex flex-col border-b border-slate-200 bg-slate-100/70 p-4 lg:col-span-5 lg:border-b-0 lg:border-r dark:border-white/10 dark:bg-[#080C1F]">
            <div className="mb-2.5 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                Encrypted Private Preview
              </span>
              <span className="font-mono text-[11px]">{doc.mimeType}</span>
            </div>

            <div className="flex min-h-[300px] flex-1 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-white/10 dark:bg-[#0D1330]">
              <PrivateDocumentPreview
                documentId={doc.id}
                fileName={doc.fileName}
                mimeType={doc.mimeType}
                initialSignedUrl={doc.previewUrl}
                workspaceHeaders={workspaceHeaders}
                heightClassName="h-[460px]"
                onDownload={() => void handleTemporaryDownload()}
              />
            </div>

            {doc.extractionSummary && (
              <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300">
                <p className="font-semibold text-slate-800 dark:text-white">AI Summary</p>
                <p className="mt-1">{doc.extractionSummary}</p>
                {doc.extractionConfidence !== null && (
                  <p className="mt-1.5 font-mono text-[11px] text-slate-400">
                    Extraction confidence: {Math.round(doc.extractionConfidence * 100)}%
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Right: Extracted Data + Manual Corrections + Confirmation */}
          <div className="space-y-4 p-5 lg:col-span-7">
            {/* Processing Failure Alert */}
            {isFailed && doc.processingError && (
              <div className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-500/35 dark:bg-rose-500/10 dark:text-rose-200">
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                  <div>
                    <p className="font-semibold">Automatic extraction could not complete</p>
                    <p className="mt-0.5">{doc.processingError}</p>
                    <p className="mt-1 text-[11px] opacity-85">
                      You can click <strong>Retry AI Scan</strong> above or complete the fields manually below before confirming.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Suggested Workspace Banner */}
            <div
              className={`rounded-xl border p-3 text-xs ${
                workspaceMismatch
                  ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-400/35 dark:bg-amber-500/10 dark:text-amber-200'
                  : 'border-violet-200 bg-violet-50/70 text-slate-700 dark:border-violet-400/25 dark:bg-violet-500/10 dark:text-slate-200'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  {workspaceHeaders.scope === 'business' ? (
                    <Building2 className="h-3.5 w-3.5 text-violet-600 dark:text-cyan-400" />
                  ) : (
                    <User className="h-3.5 w-3.5 text-violet-600 dark:text-cyan-400" />
                  )}
                  Target Workspace: {workspaceHeaders.workspaceName}
                </span>
                {doc.suggestedWorkspaceScope && (
                  <span className="font-mono text-[11px] opacity-85">
                    AI Suggested:{' '}
                    {doc.suggestedWorkspaceScope === 'business'
                      ? 'Business Workspace'
                      : 'Personal Finance'}
                  </span>
                )}
              </div>
              {workspaceMismatch && (
                <p className="mt-1.5 flex items-center gap-1.5 text-[11px]">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  This document looks like a{' '}
                  <strong>{doc.suggestedWorkspaceScope}</strong> record. Confirming here will save it strictly inside{' '}
                  <strong>{workspaceHeaders.workspaceName}</strong> without crossing workspaces.
                </p>
              )}
            </div>

            {errorMsg && (
              <div className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200">
                {errorMsg}
              </div>
            )}

            {/* Editable Core Extracted Fields */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Merchant / Vendor Name *
                </span>
                <input
                  type="text"
                  disabled={isConfirmed}
                  value={merchantName}
                  onChange={(e) => setMerchantName(e.target.value)}
                  placeholder="e.g. FreshMart Grocery or AWS Cloud"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/25 disabled:opacity-65 dark:border-white/15 dark:bg-[#111738] dark:text-white"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Transaction Date *
                </span>
                <input
                  type="date"
                  disabled={isConfirmed}
                  value={transactionDate}
                  onChange={(e) => setTransactionDate(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/25 disabled:opacity-65 dark:border-white/15 dark:bg-[#111738] dark:text-white"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Total Amount *
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  disabled={isConfirmed}
                  value={totalAmount}
                  onChange={(e) => setTotalAmount(e.target.value)}
                  placeholder="0.00"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 font-mono text-sm text-slate-900 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/25 disabled:opacity-65 dark:border-white/15 dark:bg-[#111738] dark:text-white"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Tax / GST Amount
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  disabled={isConfirmed}
                  value={taxAmount}
                  onChange={(e) => setTaxAmount(e.target.value)}
                  placeholder="0.00"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 font-mono text-sm text-slate-900 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/25 disabled:opacity-65 dark:border-white/15 dark:bg-[#111738] dark:text-white"
                />
              </label>

              <label className="block">
                <span className="mb-1 flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300">
                  <span>Category *</span>
                  {doc.suggestedCategory && (
                    <span className="text-[11px] text-violet-600 dark:text-cyan-400">
                      AI Suggested: {doc.suggestedCategory}
                    </span>
                  )}
                </span>
                <select
                  disabled={isConfirmed}
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/25 disabled:opacity-65 dark:border-white/15 dark:bg-[#111738] dark:text-white"
                >
                  {categoryOptions.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Currency
                  </span>
                  <select
                    disabled={isConfirmed}
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-2.5 text-sm text-slate-900 focus:border-violet-500 focus:outline-none disabled:opacity-65 dark:border-white/15 dark:bg-[#111738] dark:text-white"
                  >
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="GBP">GBP (£)</option>
                  </select>
                </label>

                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Invoice #
                  </span>
                  <input
                    type="text"
                    disabled={isConfirmed}
                    value={invoiceNumber}
                    onChange={(e) => setInvoiceNumber(e.target.value)}
                    placeholder="Optional"
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-2.5 font-mono text-sm text-slate-900 focus:border-violet-500 focus:outline-none disabled:opacity-65 dark:border-white/15 dark:bg-[#111738] dark:text-white"
                  />
                </label>
              </div>

              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Document Classification
                </span>
                <select
                  disabled={isConfirmed}
                  value={documentKind}
                  onChange={(e) => setDocumentKind(e.target.value as DocumentKind)}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-violet-500 focus:outline-none disabled:opacity-65 dark:border-white/15 dark:bg-[#111738] dark:text-white"
                >
                  {DOCUMENT_KIND_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              {!isConfirmed && (
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                    Post To Account *
                  </span>
                  <select
                    value={accountId}
                    onChange={(e) => setAccountId(e.target.value)}
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-violet-500 focus:outline-none dark:border-white/15 dark:bg-[#111738] dark:text-white"
                  >
                    {accounts.length > 0 ? (
                      accounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name}
                        </option>
                      ))
                    ) : (
                      <option value="default-wallet">
                        {workspaceHeaders.scope === 'business'
                          ? 'Business Cash Account'
                          : 'Personal Wallet (Cash)'}
                      </option>
                    )}
                  </select>
                </label>
              )}
            </div>

            {/* Line Items Table */}
            <div className="rounded-xl border border-slate-200 p-3 dark:border-white/10">
              <div className="mb-2 flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-white">
                  <FileText className="h-3.5 w-3.5 text-violet-500" />
                  Extracted Line Items ({lineItems.length})
                </span>
                {!isConfirmed && (
                  <button
                    type="button"
                    onClick={addLineItem}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-violet-600 hover:bg-violet-50 dark:text-cyan-400 dark:hover:bg-white/5 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Item
                  </button>
                )}
              </div>

              {lineItems.length === 0 ? (
                <p className="py-2 text-xs text-slate-500 dark:text-slate-400">
                  No individual line items extracted. You can add itemized rows if needed.
                </p>
              ) : (
                <div className="space-y-2">
                  {lineItems.map((item, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-12 items-center gap-2 text-xs"
                    >
                      <input
                        type="text"
                        disabled={isConfirmed}
                        value={item.description}
                        onChange={(e) => updateLineItem(idx, 'description', e.target.value)}
                        placeholder="Item description"
                        className="col-span-5 h-8 rounded-lg border border-slate-200 bg-white px-2 text-slate-900 disabled:opacity-65 dark:border-white/15 dark:bg-[#111738] dark:text-white"
                      />
                      <input
                        type="number"
                        min="0"
                        step="1"
                        disabled={isConfirmed}
                        value={item.quantity}
                        onChange={(e) => updateLineItem(idx, 'quantity', e.target.value)}
                        aria-label="Quantity"
                        className="col-span-2 h-8 rounded-lg border border-slate-200 bg-white px-2 font-mono text-right text-slate-900 disabled:opacity-65 dark:border-white/15 dark:bg-[#111738] dark:text-white"
                      />
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        disabled={isConfirmed}
                        value={item.unitPrice}
                        onChange={(e) => updateLineItem(idx, 'unitPrice', e.target.value)}
                        aria-label="Unit price"
                        className="col-span-2 h-8 rounded-lg border border-slate-200 bg-white px-2 font-mono text-right text-slate-900 disabled:opacity-65 dark:border-white/15 dark:bg-[#111738] dark:text-white"
                      />
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        disabled={isConfirmed}
                        value={item.lineTotal}
                        onChange={(e) => updateLineItem(idx, 'lineTotal', e.target.value)}
                        aria-label="Line total"
                        className="col-span-2 h-8 rounded-lg border border-slate-200 bg-white px-2 font-mono text-right text-slate-900 disabled:opacity-65 dark:border-white/15 dark:bg-[#111738] dark:text-white"
                      />
                      {!isConfirmed && (
                        <button
                          type="button"
                          onClick={() => removeLineItem(idx)}
                          aria-label="Remove line item"
                          className="col-span-1 flex h-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Notes */}
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Notes
              </span>
              <textarea
                rows={2}
                disabled={isConfirmed}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional memo or reimbursement note..."
                className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-sm text-slate-900 focus:border-violet-500 focus:outline-none disabled:opacity-65 dark:border-white/15 dark:bg-[#111738] dark:text-white"
              />
            </label>

            {/* Explicit Confirmation Gate */}
            {!isConfirmed ? (
              <label className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs text-emerald-950 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={userVerified}
                  onChange={(e) => setUserVerified(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-emerald-400 text-emerald-600 focus:ring-emerald-500"
                />
                <span>
                  <strong>Confirm financial entry:</strong> I have reviewed the extracted details and approve saving this transaction to{' '}
                  <strong>{workspaceHeaders.workspaceName}</strong>. No ledger record is created until I confirm.
                </span>
              </label>
            ) : (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                <span>
                  Confirmed and posted to ledger
                  {doc.attachedTransactionLabel ? ` (${doc.attachedTransactionLabel})` : ''}.
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/80 px-5 py-3.5 dark:border-white/10 dark:bg-[#0A0E24]">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-white/15 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10 cursor-pointer"
          >
            Close
          </button>

          {!isConfirmed && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSaveDraft}
                disabled={savingDraft || confirming}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-60 dark:border-white/15 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10 cursor-pointer"
              >
                {savingDraft && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Save Draft Edits
              </button>
              <button
                type="button"
                onClick={handleConfirmAndSave}
                disabled={confirming || savingDraft || !userVerified}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 via-purple-600 to-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-violet-600/25 hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                {confirming ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                Confirm & Save Financial Record
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
