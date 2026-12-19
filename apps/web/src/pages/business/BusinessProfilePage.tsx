import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  Bell,
  Building2,
  Calendar,
  Download,
  FileText,
  Globe,
  KeyRound,
  Mail,
  MapPin,
  Phone,
  Plus,
  Settings,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { ConfirmDialog } from '../../components/ui/confirm-dialog';
import { Input } from '../../components/ui/input';
import { Switch } from '../../components/ui/switch';
import { useFinanceStore } from '../../hooks/useFinanceStore';
import {
  ApiClientError,
  financeApiClient,
  type NotificationPreferencesPayload,
} from '../../services/financeApiClient';
import type { InvoiceSettingsPayload } from '../../services/systemApiClient';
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

const DEFAULT_INVOICE_CFG: InvoiceSettingsPayload = {
  prefix: 'INV-',
  nextInvoiceNumber: 105,
  paymentTermsDays: 15,
  defaultGstRatePct: 18,
  showGstinOnInvoice: true,
  autoRemindDueDays: 3,
  footerNotes:
    'Thank you for your business. Please remit payment before the due date referencing the invoice number.',
};

const DEFAULT_BIZ_NOTIFS: NotificationPreferencesPayload = {
  inAppEnabled: true,
  emailDigestEnabled: false,
  billReminders: true,
  invoiceDueReminders: true,
  paymentReceivedAlerts: true,
  overduePaymentAlerts: true,
  budgetThresholdAlerts: true,
  savingsGoalAlerts: false,
  aiAnomalyAlerts: true,
  monthlyReportAlerts: true,
};

export function BusinessProfilePage() {
  const {
    activeBusiness,
    businesses,
    archivedBusinesses,
    personalDataSource,
    updateCompanyProfile,
    archiveBusinessWorkspace,
    setAddBusinessOpen,
    navigate,
  } = useFinanceStore();

  const isDbMode = personalDataSource === 'mysql';

  const [name, setName] = useState(activeBusiness.name);
  const [legalName, setLegalName] = useState(activeBusiness.legalName ?? activeBusiness.name);
  const [businessType, setBusinessType] = useState<BusinessEntityType>(
    activeBusiness.businessType ?? 'Private Limited'
  );
  const [industry, setIndustry] = useState(activeBusiness.industry);
  const [gstin, setGstin] = useState(activeBusiness.gstin);
  const [pan, setPan] = useState('');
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

  const [memberRole, setMemberRole] = useState<'OWNER' | 'ADMIN' | 'ACCOUNTANT' | 'EMPLOYEE'>('OWNER');
  const [canEdit, setCanEdit] = useState(true);
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  // Invoice & notification settings (backend persisted per company workspace)
  const [invoiceSettings, setInvoiceSettings] = useState<InvoiceSettingsPayload>(DEFAULT_INVOICE_CFG);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferencesPayload>(DEFAULT_BIZ_NOTIFS);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingInvoiceCfg, setSavingInvoiceCfg] = useState(false);
  const [savingNotifs, setSavingNotifs] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    setName(activeBusiness.name);
    setLegalName(activeBusiness.legalName ?? activeBusiness.name);
    setBusinessType(activeBusiness.businessType ?? 'Private Limited');
    setIndustry(activeBusiness.industry);
    setGstin(activeBusiness.gstin);
    setPan('');
    setAddress(activeBusiness.address ?? '');
    setCity(activeBusiness.city ?? '');
    setCountry(activeBusiness.country ?? 'India');
    setContactEmail(activeBusiness.contactEmail ?? '');
    setContactPhone(activeBusiness.contactPhone ?? '');
    setWebsite(activeBusiness.website ?? '');
    setCurrency(activeBusiness.currency ?? 'INR');
    setFiscalYearStartMonth(activeBusiness.fiscalYearStartMonth ?? 4);
    setArchiveConfirmOpen(false);
    setLoadError(null);

    if (!isDbMode || !activeBusiness.id) {
      setCanEdit(true);
      setMemberRole('OWNER');
      setInvoiceSettings(DEFAULT_INVOICE_CFG);
      setNotifPrefs(DEFAULT_BIZ_NOTIFS);
      return;
    }

    let cancelled = false;
    setLoadingSettings(true);
    financeApiClient
      .getBusinessSettings(activeBusiness.id)
      .then((res) => {
        if (cancelled || !res.data) return;
        const d = res.data;
        setMemberRole(d.role);
        setCanEdit(Boolean(d.canEdit));
        setName(d.business.displayName || activeBusiness.name);
        setLegalName(d.business.legalName || d.business.displayName || activeBusiness.name);
        if (d.business.businessType) {
          setBusinessType(d.business.businessType as BusinessEntityType);
        }
        setIndustry(d.business.industry || '');
        setGstin(d.business.taxId || '');
        setPan(d.business.panNumber || '');
        setAddress(d.business.addressLine1 || '');
        setCity(d.business.city || '');
        setCountry(d.business.country || 'India');
        setContactEmail(d.business.contactEmail || '');
        setContactPhone(d.business.contactPhone || '');
        setWebsite(d.business.website || '');
        if (d.business.baseCurrency) {
          setCurrency(d.business.baseCurrency as BusinessCurrency);
        }
        if (d.business.fiscalYearStartMonth) {
          setFiscalYearStartMonth(d.business.fiscalYearStartMonth);
        }
        if (d.invoiceSettings) {
          setInvoiceSettings(d.invoiceSettings);
        }
        if (d.notificationPreferences) {
          setNotifPrefs({ ...DEFAULT_BIZ_NOTIFS, ...d.notificationPreferences });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(
          err instanceof Error ? err.message : 'Unable to load settings for this business workspace.'
        );
      })
      .finally(() => {
        if (!cancelled) setLoadingSettings(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeBusiness.id, activeBusiness.name, activeBusiness.legalName, activeBusiness.businessType, activeBusiness.industry, activeBusiness.gstin, activeBusiness.address, activeBusiness.city, activeBusiness.country, activeBusiness.contactEmail, activeBusiness.contactPhone, activeBusiness.website, activeBusiness.currency, activeBusiness.fiscalYearStartMonth, isDbMode, reloadTick]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) {
      toast.error('Only business owners and admins can edit company settings.');
      return;
    }
    if (name.trim().length < 2) {
      toast.error('Business name must be at least 2 characters.');
      return;
    }
    if (website.trim() && !/^https?:\/\//i.test(website.trim())) {
      toast.error('Website URL must start with https:// or http://');
      return;
    }
    if (pan.trim() && !/^[A-Z]{5}[0-9]{4}[A-Z]$/i.test(pan.trim())) {
      toast.error('PAN must follow the 10-character format (e.g., ABCDE1234F).');
      return;
    }

    setSavingProfile(true);
    try {
      if (isDbMode) {
        await financeApiClient.updateBusinessSettings(activeBusiness.id, {
          companyName: name.trim(),
          legalName: legalName.trim() || name.trim(),
          businessType,
          industry: industry.trim() || 'General',
          gstin: gstin.trim().toUpperCase(),
          pan: pan.trim().toUpperCase(),
          address: address.trim(),
          city: city.trim(),
          country: country.trim() || 'India',
          contactEmail: contactEmail.trim(),
          contactPhone: contactPhone.trim(),
          website: website.trim(),
          defaultCurrency: currency,
          fiscalYearStartMonth,
        });
      }

      await updateCompanyProfile({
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
    } catch (err) {
      toast.error(
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Failed to save business settings.'
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveInvoiceSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    if (!invoiceSettings.prefix.trim()) {
      toast.error('Invoice prefix is required.');
      return;
    }
    if (!isDbMode) {
      toast.info('Connect a database to persist invoice configuration.');
      return;
    }
    setSavingInvoiceCfg(true);
    try {
      const res = await financeApiClient.updateBusinessSettings(activeBusiness.id, {
        invoiceSettings: {
          prefix: invoiceSettings.prefix.trim().toUpperCase(),
          nextInvoiceNumber: Math.max(1, Math.round(invoiceSettings.nextInvoiceNumber)),
          paymentTermsDays: Math.max(0, Math.min(365, Math.round(invoiceSettings.paymentTermsDays))),
          defaultGstRatePct: Math.max(0, Math.min(100, Number(invoiceSettings.defaultGstRatePct))),
          showGstinOnInvoice: invoiceSettings.showGstinOnInvoice,
          autoRemindDueDays: Math.max(0, Math.min(60, Math.round(invoiceSettings.autoRemindDueDays))),
          footerNotes: invoiceSettings.footerNotes.trim(),
        },
      });
      if (res.data?.invoiceSettings) {
        setInvoiceSettings(res.data.invoiceSettings);
      }
      toast.success(`Invoice settings saved for ${activeBusiness.name}.`);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Unable to save invoice settings.');
    } finally {
      setSavingInvoiceCfg(false);
    }
  };

  const handleSaveBusinessNotifs = async () => {
    if (!isDbMode) {
      toast.info('Connect a database to persist business notification preferences.');
      return;
    }
    setSavingNotifs(true);
    try {
      const res = await financeApiClient.updateNotificationPreferences(
        notifPrefs,
        activeBusiness.id
      );
      if (res.data?.preferences) {
        setNotifPrefs({ ...DEFAULT_BIZ_NOTIFS, ...res.data.preferences });
      }
      toast.success(`Notification preferences saved for ${activeBusiness.name}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save notification preferences.');
    } finally {
      setSavingNotifs(false);
    }
  };

  const handleExportCompanyData = async () => {
    if (!isDbMode) {
      toast.info('Company data export requires an authenticated database session.');
      return;
    }
    setExporting(true);
    try {
      const res = await financeApiClient.exportBusinessData(activeBusiness.id);
      if (!res.data) throw new Error('Export payload was empty.');
      const slug = activeBusiness.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'business';
      const dateStr = new Date().toISOString().slice(0, 10);
      const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `fintrack-${slug}-export-${dateStr}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Exported data for ${activeBusiness.name}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to export company data.');
    } finally {
      setExporting(false);
    }
  };

  const memberCount = activeBusiness.team?.length ?? 0;

  return (
    <div className="space-y-5">
      <BusinessPageHeader
        icon={Settings}
        title="Business Profile & Settings"
        subtitle="Legal entity details, GSTIN, invoice numbering, financial year, team governance, and workspace lifecycle"
        action={
          <Button type="button" size="sm" onClick={() => setAddBusinessOpen(true)}>
            <Plus className="h-4 w-4" />
            New Business Profile
          </Button>
        }
      />

      {loadError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-700 dark:text-rose-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{loadError}</span>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => setReloadTick((v) => v + 1)}>
            Retry
          </Button>
        </div>
      )}

      {isDbMode && !canEdit && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-200">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <span>
            You are viewing <strong>{activeBusiness.name}</strong> with role{' '}
            <strong>{memberRole}</strong>. Only business owners and admins can modify company or invoice settings.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-8">
          <Card className="p-5">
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
                    disabled={!canEdit || loadingSettings}
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value)}
                    placeholder="e.g., 29AABCA4512R1Z8"
                    className="font-mono uppercase placeholder:normal-case"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="bp-pan"
                    className="text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    Company PAN (Optional)
                  </label>
                  <Input
                    id="bp-pan"
                    disabled={!canEdit || loadingSettings}
                    value={pan}
                    onChange={(e) => setPan(e.target.value.toUpperCase())}
                    placeholder="e.g., ABCDE1234F"
                    maxLength={10}
                    className="font-mono uppercase placeholder:normal-case"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="bp-currency"
                    className="text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    Default Currency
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
                <Button type="submit" disabled={!canEdit || loadingSettings || savingProfile}>
                  <Building2 className="h-4 w-4" />
                  {savingProfile ? 'Saving Profile...' : 'Save Business Profile'}
                </Button>
              </div>
            </form>
          </Card>

          {/* Invoice Configuration Card */}
          <Card className="p-5">
            <form onSubmit={handleSaveInvoiceSettings} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                    <FileText className="h-4 w-4 text-violet-500" />
                    Invoice & Billing Configuration
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Controls automatic invoice numbering, payment terms, GST defaults, and payment instructions for {activeBusiness.name}.
                  </p>
                </div>
                <span className="rounded-lg bg-violet-500/10 px-2.5 py-1 font-mono text-xs font-semibold text-violet-600 dark:text-cyan-300">
                  Next: {invoiceSettings.prefix}
                  {String(invoiceSettings.nextInvoiceNumber).padStart(4, '0')}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="inv-prefix"
                    className="text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    Invoice Prefix
                  </label>
                  <Input
                    id="inv-prefix"
                    value={invoiceSettings.prefix}
                    onChange={(e) =>
                      setInvoiceSettings((prev) => ({ ...prev, prefix: e.target.value }))
                    }
                    placeholder="INV-"
                    className="font-mono uppercase"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="inv-next-no"
                    className="text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    Next Sequence #
                  </label>
                  <Input
                    id="inv-next-no"
                    type="number"
                    min={1}
                    value={invoiceSettings.nextInvoiceNumber}
                    onChange={(e) =>
                      setInvoiceSettings((prev) => ({
                        ...prev,
                        nextInvoiceNumber: Number(e.target.value) || 1,
                      }))
                    }
                    className="font-mono"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="inv-terms"
                    className="text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    Default Terms (Days)
                  </label>
                  <Input
                    id="inv-terms"
                    type="number"
                    min={0}
                    max={365}
                    value={invoiceSettings.paymentTermsDays}
                    onChange={(e) =>
                      setInvoiceSettings((prev) => ({
                        ...prev,
                        paymentTermsDays: Number(e.target.value) || 0,
                      }))
                    }
                    className="font-mono"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="inv-gst"
                    className="text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    Default GST Rate (%)
                  </label>
                  <Input
                    id="inv-gst"
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={invoiceSettings.defaultGstRatePct}
                    onChange={(e) =>
                      setInvoiceSettings((prev) => ({
                        ...prev,
                        defaultGstRatePct: Number(e.target.value) || 0,
                      }))
                    }
                    className="font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label
                    htmlFor="inv-remind-days"
                    className="text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    Auto Invoice Due Reminder (Days Before Due)
                  </label>
                  <Input
                    id="inv-remind-days"
                    type="number"
                    min={0}
                    max={60}
                    value={invoiceSettings.autoRemindDueDays}
                    onChange={(e) =>
                      setInvoiceSettings((prev) => ({
                        ...prev,
                        autoRemindDueDays: Number(e.target.value) || 0,
                      }))
                    }
                    className="font-mono"
                  />
                </div>

                <div className="flex items-center justify-between rounded-xl border border-slate-200/80 px-3.5 py-2.5 dark:border-violet-400/15">
                  <div>
                    <p className="text-xs font-semibold text-slate-900 dark:text-white">
                      Display GSTIN on Invoices
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Include tax registration number on PDF exports
                    </p>
                  </div>
                  <Switch
                    checked={invoiceSettings.showGstinOnInvoice}
                    onCheckedChange={(v) =>
                      setInvoiceSettings((prev) => ({ ...prev, showGstinOnInvoice: v }))
                    }
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="inv-footer"
                  className="text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  Invoice Footer & Bank Remittance Notes
                </label>
                <textarea
                  id="inv-footer"
                  rows={2}
                  value={invoiceSettings.footerNotes}
                  onChange={(e) =>
                    setInvoiceSettings((prev) => ({ ...prev, footerNotes: e.target.value }))
                  }
                  placeholder="Bank NEFT/RTGS details, UPI handle, or late fee terms..."
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-violet-500/40 dark:border-violet-400/25 dark:bg-[#0B0F26] dark:text-white"
                />
              </div>

              <div className="flex justify-end">
                <Button type="submit" disabled={!canEdit || loadingSettings || savingInvoiceCfg}>
                  <FileText className="h-4 w-4" />
                  {savingInvoiceCfg ? 'Saving Invoice Settings...' : 'Save Invoice Settings'}
                </Button>
              </div>
            </form>
          </Card>

          {/* Business Notification Preferences */}
          <Card className="p-5 space-y-4">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <Bell className="h-4 w-4 text-violet-500" />
                Business Notification Preferences
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Alerts scoped specifically to {activeBusiness.name}.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {(
                [
                  { key: 'invoiceDueReminders', label: 'Invoice Due Reminders' },
                  { key: 'paymentReceivedAlerts', label: 'Payment Received Alerts' },
                  { key: 'overduePaymentAlerts', label: 'Overdue Payment Alerts' },
                  { key: 'billReminders', label: 'Vendor Bill Reminders' },
                  { key: 'budgetThresholdAlerts', label: 'Budget Threshold Alerts' },
                  { key: 'monthlyReportAlerts', label: 'Monthly Report Prompts' },
                ] as const
              ).map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between rounded-xl border border-slate-200/80 px-3.5 py-2.5 dark:border-violet-400/15"
                >
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                    {item.label}
                  </span>
                  <Switch
                    checked={notifPrefs[item.key]}
                    disabled={!isDbMode}
                    onCheckedChange={(v) => setNotifPrefs((prev) => ({ ...prev, [item.key]: v }))}
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-end">
              <Button
                type="button"
                size="sm"
                disabled={!isDbMode || savingNotifs}
                onClick={() => void handleSaveBusinessNotifs()}
              >
                {savingNotifs ? 'Saving...' : 'Save Notification Preferences'}
              </Button>
            </div>
          </Card>
        </div>

        <div className="space-y-5 lg:col-span-4">
          <Card className="p-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Team & Role Governance
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Manage employee invitations, company roles, and RBAC permission boundaries for{' '}
              <strong>{activeBusiness.name}</strong>.
            </p>
            <div className="mt-4 space-y-2.5">
              <button
                type="button"
                onClick={() => navigate('/business/team')}
                className="flex w-full items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/80 px-3.5 py-3 text-left transition hover:border-violet-500/40 dark:border-violet-400/15 dark:bg-[#111738]"
              >
                <div className="flex items-center gap-3">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-500/15 text-violet-600 dark:text-violet-300">
                    <Users className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-xs font-semibold text-slate-900 dark:text-white">
                      Team Member Management
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {memberCount} member{memberCount === 1 ? '' : 's'} · Invite or revoke access
                    </p>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-slate-400" />
              </button>

              <button
                type="button"
                onClick={() => navigate('/business/roles')}
                className="flex w-full items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/80 px-3.5 py-3 text-left transition hover:border-violet-500/40 dark:border-violet-400/15 dark:bg-[#111738]"
              >
                <div className="flex items-center gap-3">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-600 dark:text-cyan-300">
                    <KeyRound className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-xs font-semibold text-slate-900 dark:text-white">
                      Role & Permission Matrix
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Owner, Admin, Accountant & Employee RBAC
                    </p>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-slate-400" />
              </button>

              <button
                type="button"
                onClick={() => navigate('/security')}
                className="flex w-full items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/80 px-3.5 py-3 text-left transition hover:border-violet-500/40 dark:border-violet-400/15 dark:bg-[#111738]"
              >
                <div className="flex items-center gap-3">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-300">
                    <ShieldCheck className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-xs font-semibold text-slate-900 dark:text-white">
                      Company Audit Trail
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Isolated audit history for {activeBusiness.name}
                    </p>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-slate-400" />
              </button>
            </div>
          </Card>

          <Card className="p-5">
            <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
              <ShieldCheck className="h-4 w-4" />
              <h2 className="text-sm font-semibold">Workspace Data Isolation</h2>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              All accounts, invoices, payments, customers, vendors, budgets, audit logs, and reports for{' '}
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
            <div className="mt-4 space-y-2.5">
              <Button
                type="button"
                variant="outline"
                disabled={!isDbMode || !canEdit || exporting}
                onClick={() => void handleExportCompanyData()}
                className="w-full"
              >
                <Download className="h-4 w-4" />
                {exporting ? 'Exporting Company Data...' : 'Export Company Data (JSON)'}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!canEdit || businesses.length <= 1}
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
