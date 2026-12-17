import React, { useMemo, useState } from 'react';
import {
  Building2,
  Edit3,
  Eye,
  Mail,
  Phone,
  Plus,
  Search,
  Truck,
  Users,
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
import type { BusinessParty } from '../../types/business';
import {
  getInvoiceCustomerMetrics,
  getVendorPurchaseMetrics,
} from '../../utils/businessCalculations';
import {
  BusinessPageHeader,
  formatMoneyForCompany,
  getInvoiceStatusMeta,
} from './BusinessPageHeader';

export function BusinessContactsPage() {
  const { activeBusiness, addBusinessParty, updateBusinessParty, setRecordingPaymentInvoiceId } =
    useFinanceStore();

  const [roleTab, setRoleTab] = useState<'all' | 'customer' | 'vendor'>('all');
  const [query, setQuery] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingParty, setEditingParty] = useState<BusinessParty | null>(null);
  const [detailParty, setDetailParty] = useState<BusinessParty | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [role, setRole] = useState<'customer' | 'vendor'>('customer');
  const [organization, setOrganization] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [gstin, setGstin] = useState('');
  const [paymentTermsDays, setPaymentTermsDays] = useState('15');

  const parties = useMemo(() => {
    const q = query.trim().toLowerCase();
    return activeBusiness.parties.filter((p) => {
      if (roleTab !== 'all' && p.role !== roleTab) return false;
      if (!q) return true;
      return (
        p.organization.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.email.toLowerCase().includes(q) ||
        p.gstin.toLowerCase().includes(q)
      );
    });
  }, [activeBusiness.parties, query, roleTab]);

  const customersCount = activeBusiness.parties.filter((p) => p.role === 'customer').length;
  const vendorsCount = activeBusiness.parties.filter((p) => p.role === 'vendor').length;

  const openAdd = (defaultRole: 'customer' | 'vendor') => {
    setEditingParty(null);
    setRole(defaultRole);
    setOrganization('');
    setName('');
    setEmail('');
    setPhone('');
    setAddress('');
    setGstin('');
    setPaymentTermsDays('15');
    setFormOpen(true);
  };

  const openEdit = (p: BusinessParty) => {
    setEditingParty(p);
    setRole(p.role);
    setOrganization(p.organization);
    setName(p.name);
    setEmail(p.email);
    setPhone(p.phone ?? '');
    setAddress(p.address ?? '');
    setGstin(p.gstin);
    setPaymentTermsDays(String(p.paymentTermsDays ?? 15));
    setFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (organization.trim().length < 2 || name.trim().length < 2) {
      toast.error('Organization name and primary contact name are required.');
      return;
    }
    if (!email.includes('@')) {
      toast.error('Enter a valid contact email address.');
      return;
    }
    const terms = Math.max(0, Math.min(365, Number(paymentTermsDays) || 15));
    setSubmitting(true);
    try {
      const ok = editingParty
        ? await updateBusinessParty(editingParty.id, {
            role,
            organization: organization.trim(),
            name: name.trim(),
            email: email.trim(),
            phone: phone.trim() || undefined,
            address: address.trim() || undefined,
            gstin: gstin.trim().toUpperCase(),
            paymentTermsDays: terms,
          })
        : await addBusinessParty({
            role,
            organization: organization.trim(),
            name: name.trim(),
            email: email.trim(),
            phone: phone.trim() || undefined,
            address: address.trim() || undefined,
            gstin: gstin.trim().toUpperCase(),
            paymentTermsDays: terms,
          });
      if (ok) {
        setFormOpen(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const detailMetrics = useMemo(() => {
    if (!detailParty) return null;
    if (detailParty.role === 'customer') {
      return {
        kind: 'customer' as const,
        data: getInvoiceCustomerMetrics(activeBusiness, detailParty.organization, detailParty.id),
      };
    }
    return {
      kind: 'vendor' as const,
      data: getVendorPurchaseMetrics(activeBusiness, detailParty.organization, detailParty.id),
    };
  }, [activeBusiness, detailParty]);

  return (
    <div className="space-y-5">
      <BusinessPageHeader
        icon={Users}
        title="Customers & Vendors"
        subtitle="Manage B2B clients, supplier profiles, invoice history, purchase history, and outstanding balances"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => openAdd('vendor')}>
              <Truck className="h-3.5 w-3.5" />
              Add Vendor
            </Button>
            <Button type="button" size="sm" onClick={() => openAdd('customer')}>
              <Plus className="h-4 w-4" />
              Add Customer
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-[220px] flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search organization, contact, email, GSTIN..."
            className="pl-9"
          />
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 dark:border-violet-400/20 dark:bg-[#101533]">
          {(['all', 'customer', 'vendor'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setRoleTab(tab)}
              className={`rounded-md px-3 py-1 text-xs font-semibold capitalize cursor-pointer ${
                roleTab === tab
                  ? 'bg-violet-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {tab === 'all'
                ? `All (${activeBusiness.parties.length})`
                : tab === 'customer'
                  ? `Customers (${customersCount})`
                  : `Vendors (${vendorsCount})`}
            </button>
          ))}
        </div>
      </div>

      {parties.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="text-sm text-slate-500 dark:text-slate-400">
            No matching customers or vendors in {activeBusiness.name}.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {parties.map((party) => {
            const custMetrics =
              party.role === 'customer'
                ? getInvoiceCustomerMetrics(activeBusiness, party.organization, party.id)
                : null;
            const vendMetrics =
              party.role === 'vendor'
                ? getVendorPurchaseMetrics(activeBusiness, party.organization, party.id)
                : null;

            return (
              <Card key={party.id} className="flex flex-col justify-between p-5">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Building2 className="h-4 w-4 shrink-0 text-violet-500" />
                        <p className="truncate text-base font-semibold text-slate-900 dark:text-white">
                          {party.organization}
                        </p>
                      </div>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                        {party.name}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <Mail className="h-3 w-3" />
                          {party.email}
                        </span>
                        {party.phone && (
                          <span className="inline-flex items-center gap-1">
                            <Phone className="h-3 w-3" />
                            {party.phone}
                          </span>
                        )}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold capitalize ${
                        party.role === 'customer'
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-sky-500/15 text-sky-700 dark:text-cyan-300'
                      }`}
                    >
                      {party.role}
                    </span>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-2.5 rounded-xl border border-slate-200/70 bg-slate-50/70 p-3 text-xs dark:border-violet-400/15 dark:bg-[#111738]/75">
                    {custMetrics ? (
                      <>
                        <div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Total Invoiced ({custMetrics.invoices.length})
                          </p>
                          <p className="mt-0.5 font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                            {formatMoneyForCompany(
                              custMetrics.totalBilled || party.volume,
                              activeBusiness.currency
                            )}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Outstanding Invoices
                          </p>
                          <p
                            className={`mt-0.5 font-mono font-bold tabular-nums ${
                              custMetrics.outstandingAmount > 0
                                ? 'text-amber-600 dark:text-amber-300'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {formatMoneyForCompany(
                              custMetrics.outstandingAmount,
                              activeBusiness.currency
                            )}
                          </p>
                        </div>
                      </>
                    ) : (
                      <>
                        <div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Total Purchases ({vendMetrics?.bills.length ?? 0})
                          </p>
                          <p className="mt-0.5 font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                            {formatMoneyForCompany(
                              vendMetrics?.totalPurchased || party.volume,
                              activeBusiness.currency
                            )}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Outstanding Payments
                          </p>
                          <p
                            className={`mt-0.5 font-mono font-bold tabular-nums ${
                              (vendMetrics?.outstandingPayables ?? 0) > 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {formatMoneyForCompany(
                              vendMetrics?.outstandingPayables ?? 0,
                              activeBusiness.currency
                            )}
                          </p>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs dark:border-violet-400/15">
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    GSTIN: {party.gstin || 'N/A'} · Net {party.paymentTermsDays ?? 15}d
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setDetailParty(party)}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      History
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => openEdit(party)}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Add / Edit Customer or Vendor Modal */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editingParty
                ? `Edit ${editingParty.role === 'customer' ? 'Customer' : 'Vendor'}`
                : `Add ${role === 'customer' ? 'Customer' : 'Vendor'}`}
            </DialogTitle>
            <DialogDescription>
              Saved strictly under {activeBusiness.name}&apos;s directory.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            {!editingParty && (
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1 dark:bg-white/[0.05]">
                {(['customer', 'vendor'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRole(r)}
                    className={`rounded-lg py-1.5 text-xs font-semibold capitalize cursor-pointer ${
                      role === r ? 'bg-violet-600 text-white' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="p-org" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Company / Organization *
                </label>
                <Input
                  id="p-org"
                  value={organization}
                  onChange={(e) => setOrganization(e.target.value)}
                  placeholder="e.g., Horizon FinServ Ltd"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="p-name" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Primary Contact Name *
                </label>
                <Input
                  id="p-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Priya Nair"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="p-email" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Email *
                </label>
                <Input
                  id="p-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="billing@partner.com"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="p-phone" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Phone
                </label>
                <Input
                  id="p-phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98450 00000"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="p-gstin" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  GSTIN / Tax ID
                </label>
                <Input
                  id="p-gstin"
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value)}
                  placeholder="27AABCH8812N1Z4"
                  className="font-mono uppercase"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="p-terms" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Payment Terms (Days)
                </label>
                <Input
                  id="p-terms"
                  type="number"
                  min="0"
                  max="365"
                  value={paymentTermsDays}
                  onChange={(e) => setPaymentTermsDays(e.target.value)}
                  className="font-mono"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <label htmlFor="p-addr" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Billing Address
                </label>
                <Input
                  id="p-addr"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Street, city, postal code"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                disabled={submitting}
                onClick={() => setFormOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Saving...' : editingParty ? 'Save Changes' : 'Save Contact'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Customer Invoice History / Vendor Purchase History Modal */}
      <Dialog open={Boolean(detailParty)} onOpenChange={(o) => !o && setDetailParty(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {detailParty?.organization} —{' '}
              {detailParty?.role === 'customer' ? 'Customer History & Outstanding Invoices' : 'Vendor Purchase History & Outstanding Payments'}
            </DialogTitle>
            <DialogDescription>
              {detailParty?.name} · {detailParty?.email}
              {detailParty?.phone ? ` · ${detailParty.phone}` : ''}
              {detailParty?.address ? ` · ${detailParty.address}` : ''}
            </DialogDescription>
          </DialogHeader>

          {detailMetrics?.kind === 'customer' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3 text-xs">
                <div className="rounded-xl border border-slate-200/80 p-3 dark:border-violet-400/15">
                  <p className="text-slate-500">Total Billed</p>
                  <p className="mt-0.5 font-mono text-base font-bold text-slate-900 dark:text-white">
                    {formatMoneyForCompany(detailMetrics.data.totalBilled, activeBusiness.currency)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200/80 p-3 dark:border-violet-400/15">
                  <p className="text-slate-500">Collected</p>
                  <p className="mt-0.5 font-mono text-base font-bold text-emerald-600 dark:text-emerald-400">
                    {formatMoneyForCompany(detailMetrics.data.paidAmount, activeBusiness.currency)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200/80 p-3 dark:border-violet-400/15">
                  <p className="text-slate-500">Outstanding</p>
                  <p className="mt-0.5 font-mono text-base font-bold text-amber-600 dark:text-amber-300">
                    {formatMoneyForCompany(
                      detailMetrics.data.outstandingAmount,
                      activeBusiness.currency
                    )}
                  </p>
                </div>
              </div>

              <div className="max-h-[320px] overflow-y-auto">
                {detailMetrics.data.invoices.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">
                    No invoices issued to this customer yet.
                  </p>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 dark:border-violet-400/15">
                        <th className="pb-2 font-medium">Invoice #</th>
                        <th className="pb-2 font-medium">Due Date</th>
                        <th className="pb-2 font-medium">Status</th>
                        <th className="pb-2 text-right font-medium">Total</th>
                        <th className="pb-2 text-right font-medium">Balance Due</th>
                        <th className="pb-2 text-right font-medium">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-violet-400/10">
                      {detailMetrics.data.invoices.map((inv) => {
                        const badge = getInvoiceStatusMeta(inv.status);
                        return (
                          <tr key={inv.id}>
                            <td className="py-2.5 font-mono font-semibold text-violet-600 dark:text-violet-300">
                              {inv.invoiceNumber}
                            </td>
                            <td className="py-2.5 text-slate-500">{inv.dueDate}</td>
                            <td className="py-2.5">
                              <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${badge.className}`}>
                                {badge.label}
                              </span>
                            </td>
                            <td className="py-2.5 text-right font-mono font-semibold text-slate-900 dark:text-white">
                              {formatMoneyForCompany(inv.amount, activeBusiness.currency)}
                            </td>
                            <td className="py-2.5 text-right font-mono font-semibold text-amber-600 dark:text-amber-300">
                              {formatMoneyForCompany(inv.balanceDue, activeBusiness.currency)}
                            </td>
                            <td className="py-2.5 text-right">
                              {inv.status !== 'paid' && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => {
                                    setDetailParty(null);
                                    setRecordingPaymentInvoiceId(inv.id);
                                  }}
                                >
                                  Record Payment
                                </Button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          ) : detailMetrics?.kind === 'vendor' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3 text-xs">
                <div className="rounded-xl border border-slate-200/80 p-3 dark:border-violet-400/15">
                  <p className="text-slate-500">Total Purchases</p>
                  <p className="mt-0.5 font-mono text-base font-bold text-slate-900 dark:text-white">
                    {formatMoneyForCompany(
                      detailMetrics.data.totalPurchased,
                      activeBusiness.currency
                    )}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200/80 p-3 dark:border-violet-400/15">
                  <p className="text-slate-500">Paid to Vendor</p>
                  <p className="mt-0.5 font-mono text-base font-bold text-emerald-600 dark:text-emerald-400">
                    {formatMoneyForCompany(detailMetrics.data.paidAmount, activeBusiness.currency)}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200/80 p-3 dark:border-violet-400/15">
                  <p className="text-slate-500">Outstanding Payables</p>
                  <p className="mt-0.5 font-mono text-base font-bold text-rose-600 dark:text-rose-400">
                    {formatMoneyForCompany(
                      detailMetrics.data.outstandingPayables,
                      activeBusiness.currency
                    )}
                  </p>
                </div>
              </div>

              <div className="max-h-[320px] overflow-y-auto">
                {detailMetrics.data.bills.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">
                    No vendor bills or purchase entries logged for this vendor yet.
                  </p>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 dark:border-violet-400/15">
                        <th className="pb-2 font-medium">Entry</th>
                        <th className="pb-2 font-medium">Type</th>
                        <th className="pb-2 font-medium">Due Date</th>
                        <th className="pb-2 font-medium">Status</th>
                        <th className="pb-2 text-right font-medium">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-violet-400/10">
                      {detailMetrics.data.bills.map((bill) => (
                        <tr key={bill.id}>
                          <td className="py-2.5 font-medium text-slate-900 dark:text-white">
                            {bill.title}
                          </td>
                          <td className="py-2.5 text-slate-500">
                            {bill.entryType === 'purchase' ? 'Purchase' : 'Vendor Bill'}
                          </td>
                          <td className="py-2.5 text-slate-500">{bill.dueDate}</td>
                          <td className="py-2.5 capitalize font-semibold">
                            <span
                              className={
                                bill.status === 'paid'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : bill.status === 'overdue'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-amber-600 dark:text-amber-300'
                              }
                            >
                              {bill.status.replace('_', ' ')}
                            </span>
                          </td>
                          <td className="py-2.5 text-right font-mono font-semibold text-slate-900 dark:text-white">
                            {formatMoneyForCompany(bill.amount, activeBusiness.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
