import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileImage,
  FileText,
  Link2,
  Loader2,
  RefreshCw,
  ScanLine,
  Search,
  ShieldCheck,
  Sparkles,
  Upload,
  User,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import {
  archiveWorkspaceDocument,
  attachWorkspaceDocument,
  listWorkspaceDocuments,
  requestSignedDocumentLink,
  retryWorkspaceDocumentExtraction,
  uploadWorkspaceDocument,
  type DocumentKind,
  type DocumentListSummary,
  type DocumentProcessingStatus,
  type DocumentRecordDto,
  type WorkspaceDocumentHeaders,
} from '../../services/documentApiClient';
import { formatINR } from '../../utils/financeCalculations';
import { formatBusinessCurrency } from '../../utils/businessCalculations';
import {
  ReceiptReviewModal,
  type ConfirmFinancialRecordPayload,
} from './ReceiptReviewModal';
import { PrivateDocumentPreview } from './PrivateDocumentPreview';

const ACCEPTED_MIME_STRING = 'image/jpeg,image/png,image/webp,application/pdf';
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const FILTER_CATEGORIES = [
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

function formatMoney(amount: number | null, currency: string): string {
  if (amount === null || amount === undefined) return '—';
  if (currency === 'INR') return formatINR(amount);
  return formatBusinessCurrency(amount, currency as 'INR' | 'USD' | 'EUR' | 'GBP');
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatMonthGroupLabel(isoDate: string): string {
  const [yearStr, monthStr] = isoDate.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!year || !month) return isoDate;
  const dt = new Date(Date.UTC(year, month - 1, 1));
  return dt.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function renderStatusLabel(status: DocumentProcessingStatus) {
  switch (status) {
    case 'UPLOADED':
      return {
        text: 'Uploaded',
        className: 'text-slate-600 dark:text-slate-300',
        dot: 'bg-slate-400',
      };
    case 'PROCESSING':
      return {
        text: 'Processing',
        className: 'text-sky-600 dark:text-sky-400',
        dot: 'bg-sky-500 animate-pulse',
      };
    case 'REVIEW_REQUIRED':
      return {
        text: 'Review Required',
        className: 'text-amber-600 dark:text-amber-400',
        dot: 'bg-amber-500',
      };
    case 'CONFIRMED':
      return {
        text: 'Confirmed',
        className: 'text-emerald-600 dark:text-emerald-400',
        dot: 'bg-emerald-500',
      };
    case 'FAILED':
      return {
        text: 'Failed',
        className: 'text-rose-600 dark:text-rose-400',
        dot: 'bg-rose-500',
      };
  }
}

export function DocumentVaultWorkspace({ scope }: { scope: 'personal' | 'business' }) {
  const {
    user,
    personalWorkspaceId,
    personalDataSource,
    refreshPersonalWorkspace,
    retryBusinessSync,
    hasBusinessWorkspaces,
    setAddBusinessOpen,
    accounts,
    transactions,
    personalCategories,
    addTransaction,
    addTransactionAttachment,
    activeBusiness,
    addBusinessTransaction,
    addBusinessTransactionAttachment,
  } = useFinanceStore();

  const workspaceHeaders = useMemo<WorkspaceDocumentHeaders>(() => {
    if (scope === 'business') {
      const authWorkspaceId =
        personalDataSource === 'mysql' && /^[1-9]\d{0,19}$/.test(activeBusiness.id)
          ? activeBusiness.id
          : undefined;
      return {
        scope: 'business',
        workspaceKey: authWorkspaceId
          ? `db:${authWorkspaceId}`
          : `business:${activeBusiness.id}`,
        workspaceName: activeBusiness.name,
        currency: activeBusiness.currency || 'INR',
        authWorkspaceId,
      };
    }
    const cleanEmail = user.email
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '_')
      .slice(0, 32);
    const authWorkspaceId =
      personalDataSource === 'mysql' && personalWorkspaceId ? personalWorkspaceId : undefined;
    return {
      scope: 'personal',
      workspaceKey: authWorkspaceId
        ? `db:${authWorkspaceId}`
        : `personal:${cleanEmail || 'default'}`,
      workspaceName: 'Personal Finance',
      currency: 'INR',
      authWorkspaceId,
    };
  }, [
    activeBusiness.currency,
    activeBusiness.id,
    activeBusiness.name,
    personalDataSource,
    personalWorkspaceId,
    scope,
    user.email,
  ]);

  const workspaceAccounts = useMemo(() => {
    if (scope === 'business') {
      return activeBusiness.accounts
        .filter((a) => !a.archived)
        .map((a) => ({ id: a.id, name: a.name }));
    }
    return accounts
      .filter((a) => a.workspace === 'personal' && !a.archived)
      .map((a) => ({ id: a.id, name: a.name }));
  }, [accounts, activeBusiness.accounts, scope]);

  const workspaceCategories = useMemo(() => {
    const merged = new Set<string>(FILTER_CATEGORIES);
    if (scope === 'business') {
      activeBusiness.customExpenseCategories.forEach((c) => merged.add(c));
    } else {
      personalCategories
        .filter((c) => c.kind === 'expense')
        .forEach((c) => merged.add(c.name));
    }
    return Array.from(merged);
  }, [activeBusiness.customExpenseCategories, personalCategories, scope]);

  const workspaceTransactions = useMemo(() => {
    if (scope === 'business') {
      return activeBusiness.transactions.map((t) => ({
        id: t.id,
        label: `${t.date} · ${t.description} (${formatBusinessCurrency(t.amount, activeBusiness.currency)})`,
      }));
    }
    return transactions
      .filter((t) => t.workspace === 'personal' && t.status !== 'archived')
      .map((t) => ({
        id: t.id,
        label: `${t.date} · ${t.description} (${formatINR(t.amount)})`,
      }));
  }, [activeBusiness.currency, activeBusiness.transactions, scope, transactions]);

  const workspaceInvoices = useMemo(() => {
    if (scope !== 'business') return [];
    return activeBusiness.invoices.map((inv) => ({
      id: inv.id,
      label: `${inv.invoiceNumber} · ${inv.clientName} (${formatBusinessCurrency(inv.amount, activeBusiness.currency)})`,
    }));
  }, [activeBusiness.currency, activeBusiness.invoices, scope]);

  const [documents, setDocuments] = useState<DocumentRecordDto[]>([]);
  const [summary, setSummary] = useState<DocumentListSummary>({
    totalActive: 0,
    uploaded: 0,
    processing: 0,
    reviewRequired: 0,
    confirmed: 0,
    failed: 0,
    archived: 0,
  });
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadProgressLabel, setUploadProgressLabel] = useState<string | null>(null);
  const [autoExtractOnUpload, setAutoExtractOnUpload] = useState(true);
  const [selectedKind, setSelectedKind] = useState<DocumentKind>(
    scope === 'business' ? 'BUSINESS_PURCHASE_INVOICE' : 'RECEIPT_IMAGE'
  );
  const [isDragOver, setIsDragOver] = useState(false);

  // Filters
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<DocumentProcessingStatus | ''>('');
  const [viewArchived, setViewArchived] = useState(false);

  // Modals
  const [reviewDoc, setReviewDoc] = useState<DocumentRecordDto | null>(null);
  const [previewModal, setPreviewModal] = useState<{
    doc: DocumentRecordDto;
    signedUrl: string;
    expiresAt: string;
  } | null>(null);
  const [attachDoc, setAttachDoc] = useState<DocumentRecordDto | null>(null);
  const [attachTxId, setAttachTxId] = useState('');
  const [attachInvoiceId, setAttachInvoiceId] = useState('');
  const [attaching, setAttaching] = useState(false);
  const [archiveConfirmDoc, setArchiveConfirmDoc] = useState<DocumentRecordDto | null>(null);
  const [retryingDocId, setRetryingDocId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadDocuments = useCallback(async () => {
    if (scope === 'business' && !hasBusinessWorkspaces) {
      setDocuments([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await listWorkspaceDocuments(workspaceHeaders, {
        search,
        category: categoryFilter,
        status: statusFilter,
        archived: viewArchived ? 'true' : 'false',
      });
      setDocuments(data.documents);
      setSummary(data.summary);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to load workspace documents.');
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, hasBusinessWorkspaces, scope, search, statusFilter, viewArchived, workspaceHeaders]);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  // Reset workspace-scoped modals when switching companies or workspaces
  useEffect(() => {
    setReviewDoc(null);
    setPreviewModal(null);
    setAttachDoc(null);
    setArchiveConfirmDoc(null);
    setSelectedKind(scope === 'business' ? 'BUSINESS_PURCHASE_INVOICE' : 'RECEIPT_IMAGE');
  }, [workspaceHeaders.workspaceKey, scope]);

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];

    if (file.size > MAX_UPLOAD_BYTES) {
      toast.error('File exceeds the 10 MB maximum size limit.');
      return;
    }

    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    if (file.type && !allowed.includes(file.type.toLowerCase())) {
      toast.error('Unsupported file type. Upload JPEG, PNG, WebP images or PDF documents only.');
      return;
    }

    setUploading(true);
    setUploadProgressLabel(`Uploading "${file.name}" to private encrypted vault...`);

    try {
      // Step 1: Real multipart upload -> persisted privately in UPLOADED state
      const uploadResult = await uploadWorkspaceDocument(workspaceHeaders, {
        file,
        autoExtract: false,
        documentKind: selectedKind,
        availableCategories: workspaceCategories,
      });

      await loadDocuments();

      if (!autoExtractOnUpload) {
        toast.success(
          `Uploaded "${uploadResult.document.fileName}" privately in ${workspaceHeaders.workspaceName}.`
        );
        return;
      }

      // Step 2: Transition UPLOADED -> PROCESSING and run real Gemini multimodal OCR
      setUploadProgressLabel(`Processing "${file.name}" with Gemini AI OCR...`);
      setDocuments((prev) =>
        prev.map((d) =>
          d.id === uploadResult.document.id ? { ...d, status: 'PROCESSING' } : d
        )
      );

      const scanResult = await retryWorkspaceDocumentExtraction(
        workspaceHeaders,
        uploadResult.document.id,
        workspaceCategories
      );

      await loadDocuments();

      if (scanResult.extractionError) {
        toast.warning(
          `Uploaded "${scanResult.document.fileName}", but AI extraction failed: ${scanResult.extractionError}`
        );
        setReviewDoc(scanResult.document);
      } else {
        toast.success(
          `Extracted receipt details for "${scanResult.document.fileName}". Review and confirm to save.`
        );
        setReviewDoc(scanResult.document);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'File upload failed.');
    } finally {
      setUploading(false);
      setUploadProgressLabel(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleConfirmCreateFinancialRecord = async (
    payload: ConfirmFinancialRecordPayload
  ): Promise<{ transactionId: string; transactionLabel: string }> => {
    const desc = payload.invoiceNumber
      ? `${payload.merchantName} (${payload.invoiceNumber})`
      : payload.merchantName;
    const txNotes = [
      payload.notes,
      payload.taxAmount !== null ? `Tax: ${formatMoney(payload.taxAmount, payload.currency)}` : '',
      `Verified receipt: ${payload.document.fileName}`,
    ]
      .filter(Boolean)
      .join(' · ');

    if (scope === 'business') {
      const created = await addBusinessTransaction({
        date: payload.transactionDate,
        description: desc,
        counterparty: payload.merchantName,
        category: payload.category,
        amount: payload.totalAmount,
        type: 'expense',
        accountName: payload.accountName,
        notes: txNotes,
      });
      if (!created) {
        throw new Error('Unable to create business transaction record.');
      }
      const label = `${payload.transactionDate} · ${desc} (${formatMoney(payload.totalAmount, payload.currency)})`;
      return {
        transactionId: `biz-doc-${payload.document.id}`,
        transactionLabel: label,
      };
    }

    const created = await addTransaction({
      date: payload.transactionDate,
      description: desc,
      merchant: payload.merchantName,
      category: payload.category,
      amount: payload.totalAmount,
      type: 'expense',
      accountId: payload.accountId !== 'default-wallet' ? payload.accountId : undefined,
      accountName: payload.accountName,
      workspace: 'personal',
      notes: txNotes,
    });
    if (!created) {
      throw new Error('Unable to create personal transaction record.');
    }
    const label = `${payload.transactionDate} · ${desc} (${formatMoney(payload.totalAmount, payload.currency)})`;
    return {
      transactionId: `pers-doc-${payload.document.id}`,
      transactionLabel: label,
    };
  };

  const handleOpenPreview = async (doc: DocumentRecordDto) => {
    try {
      const signed = await requestSignedDocumentLink(workspaceHeaders, doc.id, 'inline');
      setPreviewModal({
        doc,
        signedUrl: signed.url,
        expiresAt: signed.expiresAt,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to generate temporary preview link.');
    }
  };

  const handleRetryExistingScan = async (doc: DocumentRecordDto) => {
    if (retryingDocId) return;
    setRetryingDocId(doc.id);
    setDocuments((prev) =>
      prev.map((d) => (d.id === doc.id ? { ...d, status: 'PROCESSING', processingError: null } : d))
    );
    try {
      const scanResult = await retryWorkspaceDocumentExtraction(
        workspaceHeaders,
        doc.id,
        workspaceCategories
      );
      await loadDocuments();
      if (scanResult.extractionError) {
        toast.warning(`AI extraction failed again: ${scanResult.extractionError}`);
      } else {
        toast.success(`Extracted details for "${scanResult.document.fileName}". Ready for review.`);
      }
      setReviewDoc(scanResult.document);
    } catch (err) {
      await loadDocuments();
      toast.error(err instanceof Error ? err.message : 'Retry AI scan failed.');
    } finally {
      setRetryingDocId(null);
    }
  };

  const handleSecureDownload = async (doc: DocumentRecordDto) => {
    try {
      const signed = await requestSignedDocumentLink(workspaceHeaders, doc.id, 'attachment');
      const anchor = window.document.createElement('a');
      anchor.href = signed.url;
      anchor.download = signed.fileName;
      window.document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      toast.success(`Downloading "${doc.fileName}" via temporary access link.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to generate download link.');
    }
  };

  const openAttachDialog = (doc: DocumentRecordDto) => {
    setAttachDoc(doc);
    setAttachTxId(doc.attachedTransactionId ?? '');
    setAttachInvoiceId(doc.attachedInvoiceId ?? '');
  };

  const handleSaveAttachment = async () => {
    if (!attachDoc) return;
    setAttaching(true);
    try {
      const txMatch = workspaceTransactions.find((t) => t.id === attachTxId);
      const invMatch = workspaceInvoices.find((i) => i.id === attachInvoiceId);

      const { document: updated } = await attachWorkspaceDocument(workspaceHeaders, attachDoc.id, {
        transactionId: attachTxId || null,
        transactionLabel: txMatch?.label ?? null,
        ...(scope === 'business'
          ? {
              invoiceId: attachInvoiceId || null,
              invoiceLabel: invMatch?.label ?? null,
            }
          : {}),
      });

      if (workspaceHeaders.authWorkspaceId) {
        if (scope === 'business') {
          await retryBusinessSync();
        } else {
          await refreshPersonalWorkspace();
        }
      } else if (txMatch) {
        const attachmentPayload = {
          fileName: attachDoc.fileName,
          mimeType: attachDoc.mimeType,
          fileSizeBytes: attachDoc.fileSizeBytes,
          storageUrl: updated.previewUrl,
        };
        if (scope === 'business') {
          await addBusinessTransactionAttachment(txMatch.id, attachmentPayload);
        } else {
          await addTransactionAttachment(txMatch.id, attachmentPayload);
        }
      }

      setDocuments((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      setAttachDoc(null);
      toast.success('Document linkage updated.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to attach document.');
    } finally {
      setAttaching(false);
    }
  };

  const handleArchiveToggle = async (doc: DocumentRecordDto, archive: boolean) => {
    try {
      await archiveWorkspaceDocument(workspaceHeaders, doc.id, archive);
      setArchiveConfirmDoc(null);
      await loadDocuments();
      toast.success(archive ? `Archived "${doc.fileName}".` : `Restored "${doc.fileName}".`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update archive status.');
    }
  };

  // Organize documents chronologically by Month (YYYY-MM)
  const groupedByMonth = useMemo(() => {
    const groups = new Map<string, DocumentRecordDto[]>();
    for (const doc of documents) {
      const dateStr = doc.transactionDate ?? doc.createdAt.slice(0, 10);
      const monthKey = dateStr.slice(0, 7);
      const list = groups.get(monthKey) ?? [];
      list.push(doc);
      groups.set(monthKey, list);
    }
    return Array.from(groups.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [documents]);

  if (scope === 'business' && !hasBusinessWorkspaces) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200/80 bg-white px-6 py-16 text-center shadow-xs dark:border-violet-400/20 dark:bg-[#0E1430]">
        <Building2 className="h-10 w-10 text-violet-500" />
        <h2 className="mt-3 text-lg font-bold text-slate-900 dark:text-white">
          Create a Business Workspace First
        </h2>
        <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
          Company receipts and purchase invoices are stored privately per company workspace.
        </p>
        <button
          type="button"
          onClick={() => setAddBusinessOpen(true)}
          className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500 cursor-pointer"
        >
          Create Business Workspace
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-violet-600 dark:text-cyan-400">
            {scope === 'business' ? (
              <Building2 className="h-3.5 w-3.5" />
            ) : (
              <User className="h-3.5 w-3.5" />
            )}
            <span>
              {scope === 'business'
                ? `${activeBusiness.name} · Isolated Company Vault`
                : 'Personal Finance · Private Vault'}
            </span>
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            AI Receipt Scanner & Documents
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Upload receipts, bills, or PDFs for real Gemini AI extraction, verify before saving, and manage private documents.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadDocuments()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#111738] dark:text-slate-200 dark:hover:bg-white/10 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 via-purple-600 to-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-violet-600/30 hover:brightness-110 disabled:opacity-60 cursor-pointer"
          >
            {uploading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ScanLine className="h-4 w-4" />
            )}
            Upload & Scan Receipt
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-violet-400/18 dark:bg-[#0E1430]">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Active Documents</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {summary.totalActive}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">Stored privately per workspace</p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-violet-400/18 dark:bg-[#0E1430]">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Review Required</p>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
            {summary.reviewRequired}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">Awaiting user confirmation</p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-violet-400/18 dark:bg-[#0E1430]">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Confirmed Records</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {summary.confirmed}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">Verified & posted to ledger</p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-violet-400/18 dark:bg-[#0E1430]">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Archived</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-700 dark:text-slate-300 tabular-nums">
            {summary.archived}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">
            {summary.failed > 0 ? `${summary.failed} failed scan(s)` : 'Zero failed scans'}
          </p>
        </div>
      </div>

      {/* Real Multipart Upload & AI Scanner Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragOver(false);
          void handleFilesSelected(e.dataTransfer.files);
        }}
        className={`rounded-2xl border-2 border-dashed p-5 transition-colors ${
          isDragOver
            ? 'border-violet-500 bg-violet-50/70 dark:border-cyan-400 dark:bg-violet-500/15'
            : 'border-slate-300 bg-white dark:border-violet-400/25 dark:bg-[#0E1430]'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPTED_MIME_STRING}
          aria-label="Upload receipt image or PDF document"
          className="hidden"
          onChange={(e) => void handleFilesSelected(e.target.files)}
        />

        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-violet-600/15 text-violet-600 dark:bg-violet-500/20 dark:text-cyan-300">
              {uploading ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <Upload className="h-5 w-5" />
              )}
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                {uploadProgressLabel ?? 'Drop a receipt image, shopping bill, purchase invoice, or PDF'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Supports JPEG, PNG, WebP, and PDF up to 10 MB. Files are validated by binary signature and stored privately outside public directories.
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs">
                <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoExtractOnUpload}
                    onChange={(e) => setAutoExtractOnUpload(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-violet-600"
                  />
                  <Sparkles className="h-3.5 w-3.5 text-violet-500 dark:text-cyan-400" />
                  Run Gemini AI OCR Extraction immediately
                </label>

                <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <span>Type:</span>
                  <select
                    value={selectedKind}
                    onChange={(e) => setSelectedKind(e.target.value as DocumentKind)}
                    className="h-7 rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs text-slate-800 dark:border-white/15 dark:bg-[#111738] dark:text-slate-100"
                  >
                    <option value="RECEIPT_IMAGE">Receipt Image</option>
                    <option value="SHOPPING_BILL">Shopping Bill</option>
                    <option value="EXPENSE_RECEIPT">Expense Receipt</option>
                    <option value="BUSINESS_PURCHASE_INVOICE">Business Purchase Invoice</option>
                    <option value="PDF_DOCUMENT">PDF Document</option>
                  </select>
                </label>
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="shrink-0 rounded-xl border border-violet-300 bg-violet-50 px-4 py-2.5 text-xs font-semibold text-violet-700 hover:bg-violet-100 disabled:opacity-60 dark:border-violet-400/35 dark:bg-violet-500/15 dark:text-violet-200 dark:hover:bg-violet-500/25 cursor-pointer"
          >
            Choose File
          </button>
        </div>
      </div>

      {/* Search, Category, Status & Archive Filter Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 sm:flex-row sm:flex-wrap sm:items-center dark:border-violet-400/18 dark:bg-[#0E1430]">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by merchant, file name, invoice #, category..."
            className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-violet-500 focus:outline-none dark:border-white/15 dark:bg-[#111738] dark:text-white"
          />
        </div>

        <select
          aria-label="Filter by category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-800 dark:border-white/15 dark:bg-[#111738] dark:text-slate-100"
        >
          <option value="all">All Categories</option>
          {workspaceCategories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by processing status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as DocumentProcessingStatus | '')}
          className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-800 dark:border-white/15 dark:bg-[#111738] dark:text-slate-100"
        >
          <option value="">All Statuses</option>
          <option value="UPLOADED">Uploaded</option>
          <option value="PROCESSING">Processing</option>
          <option value="REVIEW_REQUIRED">Review Required</option>
          <option value="CONFIRMED">Confirmed</option>
          <option value="FAILED">Failed</option>
        </select>

        <div className="inline-flex rounded-xl border border-slate-200 p-0.5 text-xs dark:border-white/15">
          <button
            type="button"
            onClick={() => setViewArchived(false)}
            className={`rounded-lg px-3 py-1.5 font-medium transition-colors cursor-pointer ${
              !viewArchived
                ? 'bg-violet-600 text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            Active ({summary.totalActive})
          </button>
          <button
            type="button"
            onClick={() => setViewArchived(true)}
            className={`rounded-lg px-3 py-1.5 font-medium transition-colors cursor-pointer ${
              viewArchived
                ? 'bg-violet-600 text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            Archived ({summary.archived})
          </button>
        </div>
      </div>

      {/* Document List Organized Chronologically by Date */}
      {loading ? (
        <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white py-14 text-sm text-slate-500 dark:border-white/10 dark:bg-[#0E1430] dark:text-slate-400">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-violet-500" />
          Loading {workspaceHeaders.workspaceName} documents...
        </div>
      ) : groupedByMonth.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center dark:border-violet-400/18 dark:bg-[#0E1430]">
          <ScanLine className="mx-auto h-9 w-9 text-slate-300 dark:text-slate-600" />
          <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
            {viewArchived
              ? 'No archived documents in this workspace'
              : `No documents in ${workspaceHeaders.workspaceName} yet`}
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
            {viewArchived
              ? 'Archived receipts and invoices remain safely isolated in this workspace and can be restored anytime.'
              : 'Upload a receipt image, shopping bill, or PDF invoice above to scan with Gemini AI and verify before saving to your ledger.'}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {groupedByMonth.map(([monthKey, monthDocs]) => (
            <section key={monthKey} className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <Calendar className="h-3.5 w-3.5 text-violet-500 dark:text-cyan-400" />
                <span>{formatMonthGroupLabel(monthKey)}</span>
                <span className="font-mono text-[11px] font-normal text-slate-400">
                  ({monthDocs.length})
                </span>
              </div>

              <div className="divide-y divide-slate-200/70 overflow-hidden rounded-2xl border border-slate-200/80 bg-white dark:divide-white/10 dark:border-violet-400/18 dark:bg-[#0E1430]">
                {monthDocs.map((doc) => {
                  const statusMeta = renderStatusLabel(doc.status);
                  const isPdf = doc.mimeType === 'application/pdf';
                  return (
                    <div
                      key={doc.id}
                      className="flex flex-col gap-3 p-4 transition-colors hover:bg-slate-50/70 sm:flex-row sm:items-center sm:justify-between dark:hover:bg-white/[0.02]"
                    >
                      <div className="flex min-w-0 items-start gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-violet-600 dark:border-white/10 dark:bg-[#131A3D] dark:text-cyan-300">
                          {isPdf ? (
                            <FileText className="h-5 w-5" />
                          ) : (
                            <FileImage className="h-5 w-5" />
                          )}
                        </div>

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                              {doc.merchantName || doc.fileName}
                            </p>
                            <span
                              className={`inline-flex items-center gap-1.5 text-xs font-medium ${statusMeta.className}`}
                            >
                              <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dot}`} />
                              {statusMeta.text}
                            </span>
                          </div>

                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                            <span className="truncate max-w-[220px]">{doc.fileName}</span>
                            <span>{doc.transactionDate ?? doc.createdAt.slice(0, 10)}</span>
                            <span>{formatFileSize(doc.fileSizeBytes)}</span>
                            {(doc.category || doc.suggestedCategory) && (
                              <span className="font-medium text-violet-600 dark:text-cyan-400">
                                {doc.category || doc.suggestedCategory}
                              </span>
                            )}
                            {doc.invoiceNumber && (
                              <span className="font-mono text-[11px]">#{doc.invoiceNumber}</span>
                            )}
                          </div>

                          {(doc.attachedTransactionLabel || doc.attachedInvoiceLabel) && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-emerald-700 dark:text-emerald-300">
                              {doc.attachedTransactionLabel && (
                                <span className="inline-flex items-center gap-1">
                                  <Link2 className="h-3 w-3" />
                                  Tx: {doc.attachedTransactionLabel}
                                </span>
                              )}
                              {doc.attachedInvoiceLabel && (
                                <span className="inline-flex items-center gap-1">
                                  <Link2 className="h-3 w-3" />
                                  Invoice: {doc.attachedInvoiceLabel}
                                </span>
                              )}
                            </div>
                          )}

                          {doc.status === 'FAILED' && doc.processingError && (
                            <p className="mt-1 flex items-center gap-1 text-[11px] text-rose-600 dark:text-rose-400">
                              <AlertCircle className="h-3 w-3 shrink-0" />
                              <span className="truncate max-w-md">{doc.processingError}</span>
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 sm:justify-end">
                        <div className="text-left sm:text-right">
                          <p className="font-mono text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                            {formatMoney(doc.totalAmount, doc.currency)}
                          </p>
                          {doc.taxAmount !== null && doc.taxAmount > 0 && (
                            <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                              Tax: {formatMoney(doc.taxAmount, doc.currency)}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {doc.status === 'FAILED' && (
                            <button
                              type="button"
                              onClick={() => void handleRetryExistingScan(doc)}
                              disabled={retryingDocId !== null}
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-60 dark:border-amber-400/35 dark:bg-amber-500/15 dark:text-amber-200 dark:hover:bg-amber-500/25 cursor-pointer"
                            >
                              {retryingDocId === doc.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <RefreshCw className="h-3.5 w-3.5" />
                              )}
                              Retry Scan
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setReviewDoc(doc)}
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                              doc.status === 'REVIEW_REQUIRED' || doc.status === 'FAILED'
                                ? 'bg-violet-600 text-white hover:bg-violet-500'
                                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-white/15 dark:bg-white/5 dark:text-slate-200 dark:hover:bg-white/10'
                            }`}
                          >
                            {doc.status === 'CONFIRMED' ? (
                              <>
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                                Details
                              </>
                            ) : (
                              <>
                                <Sparkles className="h-3.5 w-3.5" />
                                Review & Confirm
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleOpenPreview(doc)}
                            title="Preview document"
                            aria-label={`Preview ${doc.fileName}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-white/15 dark:text-slate-300 dark:hover:bg-white/10 cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => openAttachDialog(doc)}
                            title="Attach to transaction or invoice"
                            aria-label={`Attach ${doc.fileName}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-white/15 dark:text-slate-300 dark:hover:bg-white/10 cursor-pointer"
                          >
                            <Link2 className="h-3.5 w-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleSecureDownload(doc)}
                            title="Download via temporary signed link"
                            aria-label={`Download ${doc.fileName}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-white/15 dark:text-slate-300 dark:hover:bg-white/10 cursor-pointer"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>

                          {doc.isArchived ? (
                            <button
                              type="button"
                              onClick={() => void handleArchiveToggle(doc, false)}
                              title="Restore document"
                              aria-label={`Restore ${doc.fileName}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-emerald-600 hover:bg-emerald-50 dark:border-white/15 dark:text-emerald-400 dark:hover:bg-emerald-500/15 cursor-pointer"
                            >
                              <ArchiveRestore className="h-3.5 w-3.5" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setArchiveConfirmDoc(doc)}
                              title="Archive document"
                              aria-label={`Archive ${doc.fileName}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:border-white/15 dark:text-slate-400 dark:hover:bg-rose-500/15 dark:hover:text-rose-400 cursor-pointer"
                            >
                              <Archive className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Review & Confirm Modal */}
      <ReceiptReviewModal
        open={Boolean(reviewDoc)}
        document={reviewDoc}
        workspaceHeaders={workspaceHeaders}
        availableCategories={workspaceCategories}
        categoryRecords={
          scope === 'personal'
            ? personalCategories
                .filter((c) => c.kind === 'expense')
                .map((c) => ({ id: c.id, name: c.name }))
            : undefined
        }
        accounts={workspaceAccounts}
        onClose={() => setReviewDoc(null)}
        onDocumentUpdated={(updated) => {
          setReviewDoc(updated);
          void loadDocuments();
        }}
        onConfirmCreateRecord={handleConfirmCreateFinancialRecord}
        onAtomicConfirmed={scope === 'business' ? retryBusinessSync : refreshPersonalWorkspace}
      />

      {/* Secure Temporary Preview Modal */}
      {previewModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Document Preview"
        >
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-violet-400/25 dark:bg-[#0D122C]">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-white/10">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                  {previewModal.doc.fileName}
                </p>
                <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                  Temporary signed link · Expires {new Date(previewModal.expiresAt).toLocaleTimeString()}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleSecureDownload(previewModal.doc)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:text-slate-200 dark:hover:bg-white/10 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewModal(null)}
                  aria-label="Close preview"
                  className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-white/10 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex flex-1 items-center justify-center overflow-auto bg-slate-100 p-4 dark:bg-[#070B1E]">
              <div className="w-full overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-white/10 dark:bg-[#0D1330]">
                <PrivateDocumentPreview
                  documentId={previewModal.doc.id}
                  fileName={previewModal.doc.fileName}
                  mimeType={previewModal.doc.mimeType}
                  initialSignedUrl={previewModal.signedUrl}
                  workspaceHeaders={workspaceHeaders}
                  heightClassName="h-[72vh]"
                  onDownload={() => void handleSecureDownload(previewModal.doc)}
                  onSignedUrlRefreshed={(url, expiresAt) =>
                    setPreviewModal((prev) =>
                      prev ? { ...prev, signedUrl: url, expiresAt } : prev
                    )
                  }
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Attach Document Modal */}
      {attachDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Attach Document"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-violet-400/25 dark:bg-[#0D122C]">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Attach Document to Financial Record
              </h3>
              <button
                type="button"
                onClick={() => setAttachDoc(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Link <strong>{attachDoc.fileName}</strong> to records inside{' '}
              <strong>{workspaceHeaders.workspaceName}</strong> only.
            </p>

            <div className="mt-4 space-y-3">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-200">
                  Attach to Transaction
                </span>
                <select
                  value={attachTxId}
                  onChange={(e) => setAttachTxId(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 dark:border-white/15 dark:bg-[#111738] dark:text-white"
                >
                  <option value="">— None —</option>
                  {workspaceTransactions.map((tx) => (
                    <option key={tx.id} value={tx.id}>
                      {tx.label}
                    </option>
                  ))}
                </select>
              </label>

              {scope === 'business' && (
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-200">
                    Attach to Business Invoice ({activeBusiness.name})
                  </span>
                  <select
                    value={attachInvoiceId}
                    onChange={(e) => setAttachInvoiceId(e.target.value)}
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 dark:border-white/15 dark:bg-[#111738] dark:text-white"
                  >
                    <option value="">— None —</option>
                    {workspaceInvoices.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAttachDoc(null)}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:text-slate-200 dark:hover:bg-white/10 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={attaching}
                onClick={() => void handleSaveAttachment()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-500 disabled:opacity-60 cursor-pointer"
              >
                {attaching && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Save Attachment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Archive Confirmation Modal */}
      {archiveConfirmDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Archive Document"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-violet-400/25 dark:bg-[#0D122C]">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Archive Document?
            </h3>
            <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
              Move <strong>{archiveConfirmDoc.fileName}</strong> to the archived vault for{' '}
              <strong>{workspaceHeaders.workspaceName}</strong>? Linked financial records remain untouched and you can restore the file later.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setArchiveConfirmDoc(null)}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:text-slate-200 dark:hover:bg-white/10 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleArchiveToggle(archiveConfirmDoc, true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 cursor-pointer"
              >
                <Archive className="h-3.5 w-3.5" />
                Archive Document
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
