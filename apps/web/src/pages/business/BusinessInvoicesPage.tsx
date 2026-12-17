import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Download,
  Edit3,
  FileText,
  Plus,
  Share2,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import type { CompanyInvoice, CompanyInvoiceStatus } from '../../types/business';
import { computeInvoiceLineTotals } from '../../utils/businessCalculations';
import { downloadInvoicePdf, shareInvoiceDetails } from '../../utils/invoicePdf';
import {
  BusinessPageHeader,
  formatMoneyForCompany,
  getInvoiceStatusMeta,
} from './BusinessPageHeader';

interface EditableLine {
  productId?: string;
  description: string;
  quantity: number;
  unitPrice: number;
  taxRatePct: number;
}

export function BusinessInvoicesPage() {
  const {
    activeBusiness,
    setAddInvoiceOpen,
    updateCompanyInvoice,
    setRecordingPaymentInvoiceId,
  } = useFinanceStore();

  const [activeTab, setActiveTab] = useState<'invoices' | 'payments'>('invoices');
  const [statusFilter, setStatusFilter] = useState<'all' | CompanyInvoiceStatus>('all');
  const [editingInvoice, setEditingInvoice] = useState<CompanyInvoice | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Edit invoice form state
  const [editInvoiceNumber, setEditInvoiceNumber] = useState('');
  const [editCustomerId, setEditCustomerId] = useState('');
  const [editClientName, setEditClientName] = useState('');
  const [editIssueDate, setEditIssueDate] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [editDiscount, setEditDiscount] = useState('0');
  const [editNotes, setEditNotes] = useState('');
  const [editLines, setEditLines] = useState<EditableLine[]>([]);

  const customers = useMemo(
    () => activeBusiness.parties.filter((p) => p.role === 'customer'),
    [activeBusiness.parties]
  );
  const activeProducts = useMemo(
    () => activeBusiness.products.filter((p) => p.active),
    [activeBusiness.products]
  );

  const filteredInvoices = useMemo(() => {
    if (statusFilter === 'all') return activeBusiness.invoices;
    return activeBusiness.invoices.filter((i) => i.status === statusFilter);
  }, [activeBusiness.invoices, statusFilter]);

  const invoicePayments = useMemo(
    () => activeBusiness.payments.filter((p) => p.direction === 'inbound'),
    [activeBusiness.payments]
  );

  const collectedTotal = useMemo(
    () => activeBusiness.invoices.reduce((s, i) => s + i.amountPaid, 0),
    [activeBusiness.invoices]
  );
  const outstandingTotal = useMemo(
    () => activeBusiness.invoices.reduce((s, i) => s + i.balanceDue, 0),
    [activeBusiness.invoices]
  );
  const overdueTotal = useMemo(
    () =>
      activeBusiness.invoices
        .filter((i) => i.status === 'overdue')
        .reduce((s, i) => s + i.balanceDue, 0),
    [activeBusiness.invoices]
  );

  const editComputed = useMemo(
    () => computeInvoiceLineTotals(editLines, Number(editDiscount) || 0),
    [editDiscount, editLines]
  );

  const openEditInvoice = (inv: CompanyInvoice) => {
    if (inv.status === 'paid') {
      toast.error('Fully paid invoices cannot be edited.');
      return;
    }
    setEditingInvoice(inv);
    setEditInvoiceNumber(inv.invoiceNumber);
    setEditCustomerId(inv.customerId ?? '');
    setEditClientName(inv.clientName);
    setEditIssueDate(inv.issueDate);
    setEditDueDate(inv.dueDate);
    setEditDiscount(String(inv.discountTotal ?? 0));
    setEditNotes(inv.notes ?? '');
    setEditLines(
      inv.items.length > 0
        ? inv.items.map((item) => ({
            productId: item.productId,
            description: item.description,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            taxRatePct: item.taxRatePct,
          }))
        : [
            {
              description: 'Consulting / Services',
              quantity: 1,
              unitPrice: inv.amount,
              taxRatePct: 0,
            },
          ]
    );
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingInvoice || submitting) return;
    if (!editClientName.trim() || editLines.length === 0) {
      toast.error('Client name and at least one line item are required.');
      return;
    }
    setSubmitting(true);
    try {
      const ok = await updateCompanyInvoice(editingInvoice.id, {
        invoiceNumber: editInvoiceNumber.trim() || editingInvoice.invoiceNumber,
        customerId: editCustomerId || undefined,
        clientName: editClientName.trim(),
        issueDate: editIssueDate,
        dueDate: editDueDate,
        discountTotal: Math.max(0, Number(editDiscount) || 0),
        notes: editNotes.trim() || undefined,
        items: editLines,
      });
      if (ok) {
        setEditingInvoice(null);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadPdf = (inv: CompanyInvoice) => {
    downloadInvoicePdf(activeBusiness, inv, activeBusiness.payments);
    toast.success(`Downloaded ${inv.invoiceNumber}.pdf`);
  };

  const handleShareInvoice = async (inv: CompanyInvoice) => {
    const mode = await shareInvoiceDetails(activeBusiness, inv);
    if (mode === 'shared') {
      toast.success(`Shared ${inv.invoiceNumber}`);
    } else {
      toast.success(`Copied ${inv.invoiceNumber} invoice summary to clipboard`);
    }
  };

  return (
    <div className="space-y-5">
      <BusinessPageHeader
        icon={FileText}
        title="Invoices & Payments"
        subtitle="Create and edit multi-line invoices, generate PDFs, record partial or full payments, and track receivables"
        action={
          <Button type="button" size="sm" onClick={() => setAddInvoiceOpen(true)}>
            <Plus className="h-4 w-4" />
            Create Invoice
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Collected Payments</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatMoneyForCompany(collectedTotal, activeBusiness.currency)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {invoicePayments.length} recorded customer payment(s)
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Outstanding Receivables</p>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-600 dark:text-amber-300 tabular-nums">
            {formatMoneyForCompany(outstandingTotal, activeBusiness.currency)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Includes unpaid & partially paid balances
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Overdue Receivables</p>
          <p className="mt-1 font-mono text-2xl font-bold text-rose-600 dark:text-rose-400 tabular-nums">
            {formatMoneyForCompany(overdueTotal, activeBusiness.currency)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Invoices require a recorded payment to settle
          </p>
        </Card>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 dark:border-violet-400/20 dark:bg-[#101533]">
          <button
            type="button"
            onClick={() => setActiveTab('invoices')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
              activeTab === 'invoices'
                ? 'bg-violet-600 text-white'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Invoices ({activeBusiness.invoices.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('payments')}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold cursor-pointer ${
              activeTab === 'payments'
                ? 'bg-violet-600 text-white'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Payment History ({invoicePayments.length})
          </button>
        </div>

        {activeTab === 'invoices' && (
          <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-violet-400/20 dark:bg-[#0D1330]">
            {(['all', 'unpaid', 'partially_paid', 'overdue', 'paid'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                  statusFilter === st
                    ? 'bg-violet-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {st === 'all'
                  ? 'All'
                  : st === 'partially_paid'
                    ? 'Partially Paid'
                    : st.charAt(0).toUpperCase() + st.slice(1)}
              </button>
            ))}
          </div>
        )}
      </div>

      {activeTab === 'invoices' ? (
        <Card className="p-5">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-violet-400/15 dark:text-slate-400">
                  <th className="pb-2.5 font-medium">Invoice #</th>
                  <th className="pb-2.5 font-medium">Customer</th>
                  <th className="pb-2.5 font-medium">Issue / Due</th>
                  <th className="pb-2.5 font-medium">Status</th>
                  <th className="pb-2.5 text-right font-medium">Total</th>
                  <th className="pb-2.5 text-right font-medium">Paid</th>
                  <th className="pb-2.5 text-right font-medium">Balance Due</th>
                  <th className="pb-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-violet-400/10">
                {filteredInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-xs text-slate-500">
                      No invoices match the selected filter.
                    </td>
                  </tr>
                ) : (
                  filteredInvoices.map((inv) => {
                    const badge = getInvoiceStatusMeta(inv.status);
                    return (
                      <tr key={inv.id}>
                        <td className="py-3 pr-3">
                          <p className="font-mono text-xs font-semibold text-violet-600 dark:text-violet-300">
                            {inv.invoiceNumber}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            {inv.items.length} line {inv.items.length === 1 ? 'item' : 'items'}
                          </p>
                        </td>
                        <td className="py-3 pr-3 font-medium text-slate-900 dark:text-white">
                          {inv.clientName}
                        </td>
                        <td className="py-3 pr-3 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          <p>{inv.issueDate}</p>
                          <p className="text-[11px]">Due {inv.dueDate}</p>
                        </td>
                        <td className="py-3 pr-3">
                          <span
                            className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-semibold ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                        </td>
                        <td className="py-3 pr-3 text-right font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                          {formatMoneyForCompany(inv.amount, activeBusiness.currency)}
                        </td>
                        <td className="py-3 pr-3 text-right font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {formatMoneyForCompany(inv.amountPaid, activeBusiness.currency)}
                        </td>
                        <td className="py-3 pr-3 text-right font-mono text-xs font-semibold text-amber-600 dark:text-amber-300 tabular-nums">
                          {formatMoneyForCompany(inv.balanceDue, activeBusiness.currency)}
                        </td>
                        <td className="py-3 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              title="Download Invoice PDF"
                              aria-label={`Download PDF for ${inv.invoiceNumber}`}
                              onClick={() => handleDownloadPdf(inv)}
                              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-violet-400/20 dark:text-slate-300 dark:hover:bg-white/10 cursor-pointer"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Share Invoice"
                              aria-label={`Share ${inv.invoiceNumber}`}
                              onClick={() => void handleShareInvoice(inv)}
                              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-violet-400/20 dark:text-slate-300 dark:hover:bg-white/10 cursor-pointer"
                            >
                              <Share2 className="h-3.5 w-3.5" />
                            </button>
                            {inv.status !== 'paid' && (
                              <button
                                type="button"
                                title="Edit Invoice"
                                aria-label={`Edit ${inv.invoiceNumber}`}
                                onClick={() => openEditInvoice(inv)}
                                className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-violet-400/20 dark:text-slate-300 dark:hover:bg-white/10 cursor-pointer"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {inv.status === 'paid' ? (
                              <span className="inline-flex items-center gap-1 px-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Settled
                              </span>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                onClick={() => setRecordingPaymentInvoiceId(inv.id)}
                              >
                                <CreditCard className="h-3.5 w-3.5" />
                                Record Payment
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <Card className="p-5">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-violet-400/15 dark:text-slate-400">
                  <th className="pb-2.5 font-medium">Payment Date</th>
                  <th className="pb-2.5 font-medium">Invoice #</th>
                  <th className="pb-2.5 font-medium">Customer</th>
                  <th className="pb-2.5 font-medium">Method & Account</th>
                  <th className="pb-2.5 font-medium">Reference</th>
                  <th className="pb-2.5 text-right font-medium">Amount Received</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-violet-400/10">
                {invoicePayments.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-xs text-slate-500">
                      No customer invoice payments recorded yet.
                    </td>
                  </tr>
                ) : (
                  invoicePayments.map((pay) => (
                    <tr key={pay.id}>
                      <td className="py-3 pr-3 font-mono text-xs text-slate-500 dark:text-slate-400">
                        {pay.date}
                      </td>
                      <td className="py-3 pr-3 font-mono text-xs font-semibold text-violet-600 dark:text-violet-300">
                        {pay.referenceLabel}
                      </td>
                      <td className="py-3 pr-3 font-medium text-slate-900 dark:text-white">
                        {pay.counterparty}
                      </td>
                      <td className="py-3 pr-3 text-xs text-slate-600 dark:text-slate-300">
                        {pay.method} · {pay.accountName}
                      </td>
                      <td className="py-3 pr-3 font-mono text-xs text-slate-500 dark:text-slate-400">
                        {pay.referenceNo || '—'}
                      </td>
                      <td className="py-3 text-right font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                        +{formatMoneyForCompany(pay.amount, activeBusiness.currency)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Edit Multi-line Invoice Modal */}
      <Dialog open={Boolean(editingInvoice)} onOpenChange={(o) => !o && setEditingInvoice(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Invoice {editingInvoice?.invoiceNumber}</DialogTitle>
            <DialogDescription>
              Update line items, discount, taxes, or dates. Paid status updates automatically only
              when payments are recorded.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <label htmlFor="einv-num" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Invoice Number
                </label>
                <Input
                  id="einv-num"
                  value={editInvoiceNumber}
                  onChange={(e) => setEditInvoiceNumber(e.target.value)}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="einv-issue" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Issue Date
                </label>
                <Input
                  id="einv-issue"
                  type="date"
                  value={editIssueDate}
                  onChange={(e) => setEditIssueDate(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="einv-due" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Due Date
                </label>
                <Input
                  id="einv-due"
                  type="date"
                  value={editDueDate}
                  onChange={(e) => setEditDueDate(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="einv-cust" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Customer Directory
                </label>
                <select
                  id="einv-cust"
                  value={editCustomerId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setEditCustomerId(id);
                    const found = customers.find((c) => c.id === id);
                    if (found) setEditClientName(found.organization);
                  }}
                  className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
                >
                  <option value="">Custom Client Name</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.organization}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="einv-client" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Bill-To Client Name *
                </label>
                <Input
                  id="einv-client"
                  value={editClientName}
                  onChange={(e) => setEditClientName(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Products & Services Line Items
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setEditLines((prev) => [
                      ...prev,
                      { description: '', quantity: 1, unitPrice: 0, taxRatePct: 18 },
                    ])
                  }
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Line
                </Button>
              </div>

              <div className="space-y-2">
                {editLines.map((line, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-12 gap-2 rounded-xl border border-slate-200/80 p-2.5 dark:border-violet-400/15"
                  >
                    <div className="col-span-12 sm:col-span-5 space-y-1">
                      <select
                        aria-label={`Select catalog item for line ${idx + 1}`}
                        value={line.productId ?? ''}
                        onChange={(e) => {
                          const prod = activeProducts.find((p) => p.id === e.target.value);
                          setEditLines((prev) =>
                            prev.map((l, i) =>
                              i === idx
                                ? prod
                                  ? {
                                      ...l,
                                      productId: prod.id,
                                      description: prod.name,
                                      unitPrice: prod.unitPrice,
                                      taxRatePct: prod.gstRate,
                                    }
                                  : { ...l, productId: undefined }
                                : l
                            )
                          );
                        }}
                        className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-violet-400/20 dark:bg-[#0B0F26] dark:text-white"
                      >
                        <option value="">Custom item...</option>
                        {activeProducts.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.sku} · {p.name}
                          </option>
                        ))}
                      </select>
                      <Input
                        value={line.description}
                        onChange={(e) =>
                          setEditLines((prev) =>
                            prev.map((l, i) => (i === idx ? { ...l, description: e.target.value } : l))
                          )
                        }
                        placeholder="Item description"
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <label className="text-[10px] text-slate-400">Qty</label>
                      <Input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={line.quantity}
                        onChange={(e) =>
                          setEditLines((prev) =>
                            prev.map((l, i) =>
                              i === idx ? { ...l, quantity: Number(e.target.value) || 0 } : l
                            )
                          )
                        }
                        className="h-8 font-mono text-xs"
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <label className="text-[10px] text-slate-400">Unit Price</label>
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        value={line.unitPrice}
                        onChange={(e) =>
                          setEditLines((prev) =>
                            prev.map((l, i) =>
                              i === idx ? { ...l, unitPrice: Number(e.target.value) || 0 } : l
                            )
                          )
                        }
                        className="h-8 font-mono text-xs"
                      />
                    </div>
                    <div className="col-span-3 sm:col-span-2">
                      <label className="text-[10px] text-slate-400">Tax %</label>
                      <Input
                        type="number"
                        min="0"
                        max="100"
                        value={line.taxRatePct}
                        onChange={(e) =>
                          setEditLines((prev) =>
                            prev.map((l, i) =>
                              i === idx ? { ...l, taxRatePct: Number(e.target.value) || 0 } : l
                            )
                          )
                        }
                        className="h-8 font-mono text-xs"
                      />
                    </div>
                    <div className="col-span-1 flex items-end justify-end">
                      <button
                        type="button"
                        disabled={editLines.length <= 1}
                        onClick={() => setEditLines((prev) => prev.filter((_, i) => i !== idx))}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/10 hover:text-rose-500 disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="einv-disc" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Discount ({activeBusiness.currency})
                </label>
                <Input
                  id="einv-disc"
                  type="number"
                  min="0"
                  step="0.01"
                  value={editDiscount}
                  onChange={(e) => setEditDiscount(e.target.value)}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="einv-notes" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Invoice Notes
                </label>
                <Input
                  id="einv-notes"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Bank instructions or payment terms"
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3 text-xs dark:border-violet-400/20 dark:bg-[#111738]">
              <div className="flex justify-between">
                <span className="text-slate-500">Subtotal</span>
                <span className="font-mono">
                  {formatMoneyForCompany(editComputed.subtotal, activeBusiness.currency)}
                </span>
              </div>
              <div className="mt-1 flex justify-between">
                <span className="text-slate-500">Tax / GST</span>
                <span className="font-mono">
                  {formatMoneyForCompany(editComputed.taxTotal, activeBusiness.currency)}
                </span>
              </div>
              <div className="mt-1 flex justify-between">
                <span className="text-slate-500">Discount</span>
                <span className="font-mono text-rose-500">
                  -{formatMoneyForCompany(editComputed.discountTotal, activeBusiness.currency)}
                </span>
              </div>
              <div className="mt-2 flex justify-between border-t border-slate-200 pt-2 text-sm font-bold dark:border-violet-400/20">
                <span>Invoice Total</span>
                <span className="font-mono text-violet-600 dark:text-cyan-300">
                  {formatMoneyForCompany(editComputed.totalAmount, activeBusiness.currency)}
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                disabled={submitting}
                onClick={() => setEditingInvoice(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Saving...' : 'Save Invoice'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
