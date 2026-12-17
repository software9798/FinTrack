/**
 * Spreadsheet-safe CSV serialization utilities.
 * Neutralizes Excel / Google Sheets / LibreOffice Calc formula injection
 * (DDE / macro payloads starting with =, +, -, @, \t, or \r) on string cells
 * while preserving numeric values cleanly.
 */

export function sanitizeCsvCell(value: string | number | boolean | null | undefined): string | number {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  const raw = String(value);
  return /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
}

export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const safe = String(sanitizeCsvCell(value));
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildSafeCsvRow(
  cells: ReadonlyArray<string | number | boolean | null | undefined>
): string {
  return cells.map((cell) => escapeCsvCell(cell)).join(',');
}
