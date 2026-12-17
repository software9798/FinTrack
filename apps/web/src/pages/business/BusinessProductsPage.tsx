import React, { useMemo, useState } from 'react';
import { Edit3, Package, Plus, Search } from 'lucide-react';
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
import { Switch } from '../../components/ui/switch';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import type { BusinessProduct } from '../../types/business';
import { BusinessPageHeader, formatMoneyForCompany } from './BusinessPageHeader';

const TAX_SLABS = [0, 5, 12, 18, 28];

export function BusinessProductsPage() {
  const {
    activeBusiness,
    addBusinessProduct,
    updateBusinessProduct,
    toggleBusinessProductActive,
  } = useFinanceStore();

  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'Product' | 'Service' | 'SaaS'>('all');
  const [query, setQuery] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<BusinessProduct | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [togglingProductId, setTogglingProductId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [description, setDescription] = useState('');
  const [type, setType] = useState<BusinessProduct['type']>('Service');
  const [unitPrice, setUnitPrice] = useState('');
  const [gstRate, setGstRate] = useState('18');
  const [active, setActive] = useState(true);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return activeBusiness.products.filter((p) => {
      if (statusFilter === 'active' && !p.active) return false;
      if (statusFilter === 'inactive' && p.active) return false;
      if (typeFilter !== 'all' && p.type !== typeFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.description ?? '').toLowerCase().includes(q)
      );
    });
  }, [activeBusiness.products, query, statusFilter, typeFilter]);

  const activeCount = activeBusiness.products.filter((p) => p.active).length;
  const inactiveCount = activeBusiness.products.length - activeCount;

  const openAdd = () => {
    setEditing(null);
    setName('');
    setSku(`SKU-${String(activeBusiness.products.length + 101)}`);
    setDescription('');
    setType('Service');
    setUnitPrice('');
    setGstRate('18');
    setActive(true);
    setFormOpen(true);
  };

  const openEdit = (prod: BusinessProduct) => {
    setEditing(prod);
    setName(prod.name);
    setSku(prod.sku);
    setDescription(prod.description ?? '');
    setType(prod.type);
    setUnitPrice(String(prod.unitPrice));
    setGstRate(String(prod.gstRate));
    setActive(prod.active);
    setFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const price = Number(unitPrice);
    const tax = Number(gstRate);
    if (name.trim().length < 2 || sku.trim().length < 2) {
      toast.error('Item name and SKU are required.');
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      toast.error('Selling price must be zero or greater.');
      return;
    }
    if (!Number.isFinite(tax) || tax < 0 || tax > 100) {
      toast.error('Tax rate must be between 0% and 100%.');
      return;
    }

    setSubmitting(true);
    try {
      const ok = editing
        ? await updateBusinessProduct(editing.id, {
            sku: sku.trim().toUpperCase(),
            name: name.trim(),
            description: description.trim() || undefined,
            type,
            unitPrice: price,
            gstRate: tax,
            active,
          })
        : await addBusinessProduct({
            sku: sku.trim().toUpperCase(),
            name: name.trim(),
            description: description.trim() || undefined,
            type,
            unitPrice: price,
            gstRate: tax,
            active,
          });
      if (ok) {
        setFormOpen(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleProduct = async (productId: string) => {
    if (togglingProductId) return;
    setTogglingProductId(productId);
    try {
      await toggleBusinessProductActive(productId);
    } finally {
      setTogglingProductId(null);
    }
  };

  return (
    <div className="space-y-5">
      <BusinessPageHeader
        icon={Package}
        title="Products & Services"
        subtitle="Manage billable products, services, SKUs, selling prices, tax/GST slabs, and active status"
        action={
          <Button type="button" size="sm" onClick={openAdd}>
            <Plus className="h-4 w-4" />
            Add Product / Service
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Catalog Items</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {activeBusiness.products.length}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Active (Invoice-Ready)</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {activeCount}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Inactive / Archived</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-500 dark:text-slate-300 tabular-nums">
            {inactiveCount}
          </p>
        </Card>
      </div>

      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[220px] flex-1 max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search SKU, item name, description..."
              className="pl-9"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by catalog type"
              value={typeFilter}
              onChange={(e) =>
                setTypeFilter(e.target.value as 'all' | 'Product' | 'Service' | 'SaaS')
              }
              className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-800 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-slate-100"
            >
              <option value="all">All Types</option>
              <option value="Product">Product</option>
              <option value="Service">Service</option>
              <option value="SaaS">SaaS</option>
            </select>

            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-violet-400/20 dark:bg-[#0D1330]">
              {(['all', 'active', 'inactive'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold capitalize cursor-pointer ${
                    statusFilter === st
                      ? 'bg-violet-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-violet-400/15 dark:text-slate-400">
                <th className="pb-2.5 font-medium">SKU</th>
                <th className="pb-2.5 font-medium">Product / Service</th>
                <th className="pb-2.5 font-medium">Type</th>
                <th className="pb-2.5 text-right font-medium">Selling Price</th>
                <th className="pb-2.5 text-right font-medium">Tax / GST</th>
                <th className="pb-2.5 text-center font-medium">Status</th>
                <th className="pb-2.5 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-violet-400/10">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-slate-500">
                    No catalog items match your filters.
                  </td>
                </tr>
              ) : (
                filtered.map((prod) => (
                  <tr key={prod.id} className={!prod.active ? 'opacity-65' : undefined}>
                    <td className="py-3 pr-3 font-mono text-xs font-semibold text-violet-600 dark:text-violet-300">
                      {prod.sku}
                    </td>
                    <td className="py-3 pr-3">
                      <p className="font-medium text-slate-900 dark:text-white">{prod.name}</p>
                      {prod.description && (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {prod.description}
                        </p>
                      )}
                    </td>
                    <td className="py-3 pr-3 text-xs text-slate-600 dark:text-slate-300">
                      {prod.type}
                    </td>
                    <td className="py-3 pr-3 text-right font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                      {formatMoneyForCompany(prod.unitPrice, activeBusiness.currency)}
                    </td>
                    <td className="py-3 pr-3 text-right font-mono text-xs text-slate-500 dark:text-slate-400">
                      {prod.gstRate}%
                    </td>
                    <td className="py-3 pr-3 text-center">
                      <div className="inline-flex items-center gap-2">
                        <Switch
                          checked={prod.active}
                          disabled={togglingProductId === prod.id}
                          onCheckedChange={() => void handleToggleProduct(prod.id)}
                          aria-label={`Toggle active status for ${prod.name}`}
                        />
                        <span
                          className={`text-xs font-semibold ${
                            prod.active
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {prod.active ? 'Active' : 'Inactive'}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => openEdit(prod)}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Edit
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editing ? 'Edit Product / Service' : 'Add Product or Service'}
            </DialogTitle>
            <DialogDescription>
              Active catalog items appear directly in invoice line-item selectors for{' '}
              {activeBusiness.name}.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="prod-name" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Name *
                </label>
                <Input
                  id="prod-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Managed Cloud Support"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="prod-sku" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  SKU *
                </label>
                <Input
                  id="prod-sku"
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  placeholder="e.g., SRV-CLD-01"
                  className="font-mono uppercase"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="prod-desc" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Description
              </label>
              <Input
                id="prod-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Scope, deliverables, or product specifications"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <label htmlFor="prod-type" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Type
                </label>
                <select
                  id="prod-type"
                  value={type}
                  onChange={(e) => setType(e.target.value as BusinessProduct['type'])}
                  className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
                >
                  <option value="Service">Service</option>
                  <option value="Product">Product</option>
                  <option value="SaaS">SaaS</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="prod-price" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Selling Price ({activeBusiness.currency})
                </label>
                <Input
                  id="prod-price"
                  type="number"
                  min="0"
                  step="0.01"
                  value={unitPrice}
                  onChange={(e) => setUnitPrice(e.target.value)}
                  placeholder="25000"
                  className="font-mono tabular-nums"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="prod-gst" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Tax / GST (%)
                </label>
                <select
                  id="prod-gst"
                  value={gstRate}
                  onChange={(e) => setGstRate(e.target.value)}
                  className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
                >
                  {TAX_SLABS.map((slab) => (
                    <option key={slab} value={slab}>
                      {slab}% GST
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <label className="flex items-center justify-between rounded-xl border border-slate-200/80 px-3 py-2.5 text-xs dark:border-violet-400/20">
              <span className="font-medium text-slate-700 dark:text-slate-200">
                Active in catalog (available when creating invoices)
              </span>
              <Switch checked={active} onCheckedChange={setActive} />
            </label>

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
                {submitting ? 'Saving...' : editing ? 'Save Changes' : 'Add to Catalog'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
