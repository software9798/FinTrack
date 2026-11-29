import React, { useEffect, useState } from 'react';
import {
  Archive,
  Building2,
  Calendar,
  Globe,
  Mail,
  MapPin,
  Phone,
  Plus,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import { Input } from '../../components/ui/input';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import type { BusinessCurrency, BusinessEntityType } from '../../types/business';
import { BusinessPageHeader } from './BusinessPageHeader';

const ENTITY_TYPES: BusinessEntityType[] = [
  'Private Limited',
  'LLP',
  'Sole Proprietorship',
  'Partnership',
  'Public Limited',
  'LLC / Corporation',
];

const CURRENCIES: { code: BusinessCurrency; label: string }[] = [
  { code: 'INR', label: 'INR (₹) — Indian Rupee' },
  { code: 'USD', label: 'USD ($) — US Dollar' },
  { code: 'EUR', label: 'EUR (€) — Euro' },
  { code: 'GBP', label: 'GBP (£) — British Pound' },
];

const MONTHS = [
  { value: 1, label: 'January – December (Calendar Year)' },
  { value: 4, label: 'April – March (India / UK Financial Year)' },
  { value: 7, label: 'July – June (Australia Financial Year)' },
  { value: 10, label: 'October – September' },
];

export function BusinessProfilePage() {
  const {
    activeBusiness,
    businesses,
    archivedBusinesses,
    updateCompanyProfile,
    archiveBusinessWorkspace,
    setAddBusinessOpen,
  } = useFinanceStore();

  const [name, setName] = useState(activeBusiness.name);
  const [legalName, setLegalName] = useState(activeBusiness.legalName ?? activeBusiness.name);
  const [businessType, setBusinessType] = useState<BusinessEntityType>(
    activeBusiness.businessType ?? 'Private Limited'
  );
  const [industry, setIndustry] = useState(activeBusiness.industry);
  const [gstin, setGstin] = useState(activeBusiness.gstin);
  const [address, setAddress] = useState(activeBusiness.address ?? '');
  const [city, setCity] = useState(activeBusiness.city ?? '');
  const [country, setCountry] = useState(activeBusiness.country ?? 'India');
  const [contactEmail, setContactEmail] = useState(activeBusiness.contactEmail ?? '');
  const [contactPhone, setContactPhone] = useState(activeBusiness.contactPhone ?? '');
  const [website, setWebsite] = useState(activeBusiness.website ?? '');
  const [currency, setCurrency] = useState<BusinessCurrency>(activeBusiness.currency ?? 'INR');
  const [fiscalYearStartMonth, setFiscalYearStartMonth] = useState<number>(
    activeBusiness.fiscalYearStartMonth ?? 4
  );
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);

  useEffect(() => {
    setName(activeBusiness.name);
    setLegalName(activeBusiness.legalName ?? activeBusiness.name);
    setBusinessType(activeBusiness.businessType ?? 'Private Limited');
    setIndustry(activeBusiness.industry);
    setGstin(activeBusiness.gstin);
    setAddress(activeBusiness.address ?? '');
    setCity(activeBusiness.city ?? '');
    setCountry(activeBusiness.country ?? 'India');
    setContactEmail(activeBusiness.contactEmail ?? '');
    setContactPhone(activeBusiness.contactPhone ?? '');
    setWebsite(activeBusiness.website ?? '');
    setCurrency(activeBusiness.currency ?? 'INR');
    setFiscalYearStartMonth(activeBusiness.fiscalYearStartMonth ?? 4);
    setArchiveConfirmOpen(false);
  }, [activeBusiness]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      toast.error('Business name must be at least 2 characters.');
      return;
    }
    if (website.trim() && !/^https?:\/\//i.test(website.trim())) {
      toast.error('Website URL must start with https:// or http://');
      return;
    }
    updateCompanyProfile({
      name: name.trim(),
      legalName: legalName.trim() || name.trim(),
      businessType,
      industry: industry.trim() || 'General',
      gstin: gstin.trim().toUpperCase(),
      address: address.trim(),
      city: city.trim(),
      country: country.trim() || 'India',
      contactEmail: contactEmail.trim(),
      contactPhone: contactPhone.trim(),
      website: website.trim() || undefined,
      currency,
      fiscalYearStartMonth,
    });
  };

  return (
    <div className="space-y-5">
      <BusinessPageHeader
        icon={Settings}
        title="Business Profile & Settings"
        subtitle="Legal entity details, GSTIN, currency, financial year settings, and workspace lifecycle"
        action={
          <Button type="button" size="sm" onClick={() => setAddBusinessOpen(true)}>
            <Plus className="h-4 w-4" />
            New Business Profile
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Card className="p-5 lg:col-span-8">
          <form onSubmit={handleSave} className="space-y-5">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Entity & Tax Identification
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Appears on generated client invoices, PDF headers, and GST reports for this company only.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="bp-name"
                  className="text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  Business Name *
                </label>
                <Input
                  id="bp-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., ABC Technologies"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="bp-legal-name"
                  className="text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  Registered Legal Name
                </label>
                <Input
                  id="bp-legal-name"
                  value={legalName}
                  onChange={(e) => setLegalName(e.target.value)}
                  placeholder="e.g., ABC Technologies Private Limited"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="bp-type"
                  className="text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  Business Type
                </label>
                <select
                  id="bp-type"
                  value={businessType}
                  onChange={(e) => setBusinessType(e.target.value as BusinessEntityType)}
                  className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
                >
                  {ENTITY_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="bp-industry"
                  className="text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  Industry
                </label>
                <Input
                  id="bp-industry"
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  placeholder="e.g., B2B SaaS & IT Services"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="bp-gstin"
                  className="text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  GSTIN / Tax Registration Number
                </label>
                <Input
                  id="bp-gstin"
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value)}
                  placeholder="e.g., 29AABCA4512R1Z8"
                  className="font-mono uppercase"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="bp-currency"
                  className="text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  Reporting Currency
                </label>
                <select
                  id="bp-currency"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as BusinessCurrency)}
                  className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
                >
                  {CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="border-t border-slate-200/70 pt-4 dark:border-violet-400/15">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <MapPin className="h-4 w-4 text-violet-500" />
                Registered Address & Contact Details
              </h3>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <label
                    htmlFor="bp-address"
                    className="text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    Business Address
                  </label>
                  <Input
                    id="bp-address"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Street, building, floor, suite"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="bp-city"
                    className="text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    City / State
                  </label>
                  <Input
                    id="bp-city"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="e.g., Bengaluru, Karnataka"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="bp-country"
                    className="text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    Country
                  </label>
                  <Input
                    id="bp-country"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    placeholder="India"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="bp-email"
                    className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    <Mail className="h-3.5 w-3.5" />
                    Contact Email
                  </label>
                  <Input
                    id="bp-email"
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="finance@company.com"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="bp-phone"
                    className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    <Phone className="h-3.5 w-3.5" />
                    Contact Phone
                  </label>
                  <Input
                    id="bp-phone"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder="+91 80 4123 9900"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="bp-website"
                    className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    <Globe className="h-3.5 w-3.5" />
                    Website
                  </label>
                  <Input
                    id="bp-website"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    placeholder="https://company.example"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="bp-fy"
                    className="flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    <Calendar className="h-3.5 w-3.5" />
                    Financial Year Setting
                  </label>
                  <select
                    id="bp-fy"
                    value={fiscalYearStartMonth}
                    onChange={(e) => setFiscalYearStartMonth(Number(e.target.value))}
                    className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
                  >
                    {MONTHS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <Button type="submit">
                <Building2 className="h-4 w-4" />
                Save Business Profile
              </Button>
            </div>
          </form>
        </Card>

        <div className="space-y-5 lg:col-span-4">
          <Card className="p-5">
            <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
              <ShieldCheck className="h-4 w-4" />
              <h2 className="text-sm font-semibold">Workspace Data Isolation</h2>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              All accounts, invoices, payments, customers, vendors, budgets, and reports for{' '}
              <strong>{activeBusiness.name}</strong> are strictly scoped to workspace ID{' '}
              <span className="font-mono text-[11px]">{activeBusiness.id}</span>. Personal finance
              data and other company workspaces are never mixed.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3 dark:border-violet-400/15 dark:bg-[#111738]">
                <p className="text-slate-500 dark:text-slate-400">Active Companies</p>
                <p className="mt-0.5 font-mono text-lg font-bold text-slate-900 dark:text-white">
                  {businesses.length}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3 dark:border-violet-400/15 dark:bg-[#111738]">
                <p className="text-slate-500 dark:text-slate-400">Currency / FY</p>
                <p className="mt-0.5 font-mono text-sm font-bold text-violet-600 dark:text-cyan-400">
                  {activeBusiness.currency} · M{activeBusiness.fiscalYearStartMonth}
                </p>
              </div>
            </div>
          </Card>

          <Card className="border-rose-500/30 p-5">
            <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
              <Archive className="h-4 w-4" />
              <h2 className="text-sm font-semibold">Archive Business Profile</h2>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Archiving <strong>{activeBusiness.name}</strong> revokes pending invitations, hides
              the company from active switching, and returns you safely to Personal Finance.
            </p>
            <div className="mt-4">
              <Button
                type="button"
                variant="outline"
                disabled={businesses.length <= 1}
                onClick={() => setArchiveConfirmOpen(true)}
                className="w-full border-rose-500/40 text-rose-600 hover:bg-rose-500/10 dark:text-rose-300"
              >
                <Archive className="h-4 w-4" />
                Archive {activeBusiness.name}
              </Button>
              {businesses.length <= 1 && (
                <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                  Create another business workspace before archiving your last active company.
                </p>
              )}
            </div>
          </Card>

          {archivedBusinesses.length > 0 && (
            <Card className="p-5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Archived Companies ({archivedBusinesses.length})
              </h3>
              <ul className="mt-2.5 space-y-2 text-xs">
                {archivedBusinesses.map((ab) => (
                  <li
                    key={ab.id}
                    className="flex items-center justify-between rounded-lg border border-slate-200/70 px-3 py-2 dark:border-violet-400/15"
                  >
                    <span className="font-medium text-slate-700 dark:text-slate-200">{ab.name}</span>
                    <span className="font-mono text-[11px] text-slate-400">{ab.gstin || 'Archived'}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={archiveConfirmOpen}
        onOpenChange={setArchiveConfirmOpen}
        title={`Archive ${activeBusiness.name}?`}
        description="Pending team invitations will be revoked and this company workspace will be hidden from active switching. Historical financial records remain preserved."
        confirmLabel="Archive Business"
        variant="danger"
        onConfirm={() => archiveBusinessWorkspace(activeBusiness.id)}
      />
    </div>
  );
}
