export type ReportDatePreset =
  | 'today'
  | 'this_week'
  | 'this_month'
  | 'last_month'
  | 'this_quarter'
  | 'this_year'
  | 'custom';

export interface ResolvedDateRange {
  preset: ReportDatePreset;
  fromIso: string;
  toIso: string;
  fromDate: Date;
  toDate: Date;
  label: string;
  previousFromIso: string;
  previousToIso: string;
  previousFromDate: Date;
  previousToDate: Date;
}

export const REPORT_DATE_PRESETS: { id: ReportDatePreset; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'this_week', label: 'This Week' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
  { id: 'this_quarter', label: 'This Quarter' },
  { id: 'this_year', label: 'This Year' },
  { id: 'custom', label: 'Custom Range' },
];

export function formatIsoDateUtc(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseIsoDateStartUtc(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1, 0, 0, 0, 0));
}

export function parseIsoDateEndUtc(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1, 23, 59, 59, 999));
}

function addUtcDays(date: Date, days: number): Date {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

export function resolveReportDateRange(
  preset: ReportDatePreset = 'this_month',
  options?: { from?: string; to?: string; referenceDate?: Date }
): ResolvedDateRange {
  const ref = options?.referenceDate ?? new Date();
  const refYear = ref.getUTCFullYear();
  const refMonth = ref.getUTCMonth();
  const refDay = ref.getUTCDate();
  const todayStart = new Date(Date.UTC(refYear, refMonth, refDay, 0, 0, 0, 0));

  let fromDate: Date;
  let toDate: Date;
  let label: string;

  switch (preset) {
    case 'today': {
      fromDate = todayStart;
      toDate = parseIsoDateEndUtc(formatIsoDateUtc(todayStart));
      label = `Today (${formatIsoDateUtc(fromDate)})`;
      break;
    }
    case 'this_week': {
      // Monday-start ISO week
      const dayOfWeek = todayStart.getUTCDay();
      const offsetToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
      fromDate = addUtcDays(todayStart, offsetToMonday);
      toDate = parseIsoDateEndUtc(formatIsoDateUtc(todayStart));
      label = `This Week (${formatIsoDateUtc(fromDate)} to ${formatIsoDateUtc(toDate)})`;
      break;
    }
    case 'last_month': {
      const start = new Date(Date.UTC(refYear, refMonth - 1, 1, 0, 0, 0, 0));
      const end = new Date(Date.UTC(refYear, refMonth, 0, 23, 59, 59, 999));
      fromDate = start;
      toDate = end;
      label = `Last Month (${formatIsoDateUtc(start)} to ${formatIsoDateUtc(end)})`;
      break;
    }
    case 'this_quarter': {
      const qStartMonth = Math.floor(refMonth / 3) * 3;
      const start = new Date(Date.UTC(refYear, qStartMonth, 1, 0, 0, 0, 0));
      const end = new Date(Date.UTC(refYear, qStartMonth + 3, 0, 23, 59, 59, 999));
      fromDate = start;
      toDate = end;
      const qNum = Math.floor(refMonth / 3) + 1;
      label = `Q${qNum} ${refYear} (${formatIsoDateUtc(start)} to ${formatIsoDateUtc(end)})`;
      break;
    }
    case 'this_year': {
      const start = new Date(Date.UTC(refYear, 0, 1, 0, 0, 0, 0));
      const end = new Date(Date.UTC(refYear, 11, 31, 23, 59, 59, 999));
      fromDate = start;
      toDate = end;
      label = `Full Year ${refYear}`;
      break;
    }
    case 'custom': {
      const rawFrom = options?.from?.slice(0, 10);
      const rawTo = options?.to?.slice(0, 10);
      const fallbackStart = new Date(Date.UTC(refYear, refMonth, 1, 0, 0, 0, 0));
      const parsedFrom =
        rawFrom && /^\d{4}-\d{2}-\d{2}$/.test(rawFrom)
          ? parseIsoDateStartUtc(rawFrom)
          : fallbackStart;
      const parsedTo =
        rawTo && /^\d{4}-\d{2}-\d{2}$/.test(rawTo)
          ? parseIsoDateEndUtc(rawTo)
          : parseIsoDateEndUtc(formatIsoDateUtc(todayStart));
      if (parsedFrom.getTime() <= parsedTo.getTime()) {
        fromDate = parsedFrom;
        toDate = parsedTo;
      } else {
        fromDate = parseIsoDateStartUtc(formatIsoDateUtc(parsedTo));
        toDate = parseIsoDateEndUtc(formatIsoDateUtc(parsedFrom));
      }
      label = `Custom (${formatIsoDateUtc(fromDate)} to ${formatIsoDateUtc(toDate)})`;
      break;
    }
    case 'this_month':
    default: {
      const start = new Date(Date.UTC(refYear, refMonth, 1, 0, 0, 0, 0));
      const end = new Date(Date.UTC(refYear, refMonth + 1, 0, 23, 59, 59, 999));
      fromDate = start;
      toDate = end;
      label = `This Month (${formatIsoDateUtc(start)} to ${formatIsoDateUtc(end)})`;
      break;
    }
  }

  const spanDays = Math.max(
    1,
    Math.round((toDate.getTime() - fromDate.getTime()) / (24 * 60 * 60 * 1000))
  );
  const previousToDate = parseIsoDateEndUtc(formatIsoDateUtc(addUtcDays(fromDate, -1)));
  const previousFromDate = parseIsoDateStartUtc(
    formatIsoDateUtc(addUtcDays(previousToDate, -(spanDays - 1)))
  );

  return {
    preset,
    fromIso: formatIsoDateUtc(fromDate),
    toIso: formatIsoDateUtc(toDate),
    fromDate,
    toDate,
    label,
    previousFromIso: formatIsoDateUtc(previousFromDate),
    previousToIso: formatIsoDateUtc(previousToDate),
    previousFromDate,
    previousToDate,
  };
}

export function isIsoDateInRange(isoDate: string, fromIso: string, toIso: string): boolean {
  const normalized = isoDate.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) return false;
  return normalized >= fromIso && normalized <= toIso;
}

export function getMonthKey(isoDate: string): string {
  return isoDate.slice(0, 7); // YYYY-MM
}

export function formatMonthShort(yyyyMm: string): string {
  const [y, m] = yyyyMm.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, 1));
  return dt.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
}
