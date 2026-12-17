import { Prisma } from '@prisma/client';
import type { Response } from 'express';

function isPlainDecimalObject(
  value: Record<string, unknown>
): value is { s: 1 | -1; e: number; d: number[] } {
  if (!('s' in value) || !('e' in value) || !('d' in value)) {
    return false;
  }
  const keys = Object.keys(value);
  if (keys.length !== 3) {
    return false;
  }
  const { s, e, d } = value;
  if (s !== 1 && s !== -1) {
    return false;
  }
  if (typeof e !== 'number' || !Number.isInteger(e)) {
    return false;
  }
  if (!Array.isArray(d) || d.length === 0) {
    return false;
  }
  return d.every(
    (word) =>
      typeof word === 'number' &&
      Number.isInteger(word) &&
      word >= 0 &&
      word < 10_000_000
  );
}

function trySerializeDecimal(value: unknown): string | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  if (Prisma.Decimal.isDecimal(value)) {
    return value.isZero() ? '0' : value.toString();
  }

  const record = value as Record<string, unknown>;

  // Handle Decimal instances from bundled/duplicate decimal.js copies whose constructor name is minified
  if (
    'toFixed' in record &&
    typeof record.toFixed === 'function' &&
    's' in record &&
    'e' in record &&
    'd' in record &&
    typeof record.toString === 'function'
  ) {
    const str = (record as { toString: () => string }).toString();
    if (str === '-0' || str === '-0.0') {
      return '0';
    }
    return str;
  }

  // Reconstruct stripped/spread plain { s, e, d } Prisma.Decimal objects cleanly
  if (isPlainDecimalObject(record)) {
    const reconstructed = Object.assign(new Prisma.Decimal(0), {
      s: record.s,
      e: record.e,
      d: [...record.d],
    });
    if (!reconstructed.isFinite()) {
      return null;
    }
    return reconstructed.isZero() ? '0' : reconstructed.toString();
  }

  return null;
}

/**
 * Recursively serializes BigInt primary keys, Dates, and Prisma Decimal values
 * (including minified-constructor instances and stripped {s,e,d} shapes)
 * into JSON-safe canonical primitives.
 */
export function serializeForJson<T>(value: T): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) return value.toISOString();

  const decimalString = trySerializeDecimal(value);
  if (decimalString !== null) {
    return decimalString;
  }

  if (Array.isArray(value)) {
    return value.map((item) => serializeForJson(item));
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = serializeForJson(v);
      }
    }
    return out;
  }

  return value;
}

export interface ApiMeta {
  timestamp: string;
  requestId?: string;
  pagination?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  [key: string]: unknown;
}

function getResponseRequestId(res: Response): string | undefined {
  const raw = res.locals?.requestId;
  return typeof raw === 'string' && raw.length > 0 ? raw : undefined;
}

export function sendSuccess<T>(
  res: Response,
  data: T,
  statusCode = 200,
  extraMeta?: Record<string, unknown>
): void {
  const requestId = getResponseRequestId(res);
  const meta: ApiMeta = {
    timestamp: new Date().toISOString(),
    ...(requestId ? { requestId } : {}),
    ...extraMeta,
  };
  res.status(statusCode).json({
    success: true,
    data: serializeForJson(data),
    meta,
  });
}

export function sendCreated<T>(
  res: Response,
  data: T,
  extraMeta?: Record<string, unknown>
): void {
  sendSuccess(res, data, 201, extraMeta);
}

export function sendPaginated<T>(
  res: Response,
  items: T[],
  page: number,
  limit: number,
  total: number
): void {
  sendSuccess(res, items, 200, {
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / Math.max(1, limit))),
    },
  });
}

export function sendError(
  res: Response,
  statusCode: number,
  code: string,
  message: string,
  details?: unknown
): void {
  const requestId = getResponseRequestId(res);
  res.status(statusCode).json({
    success: false,
    error: {
      code,
      message,
      ...(details !== undefined ? { details: serializeForJson(details) } : {}),
    },
    meta: {
      timestamp: new Date().toISOString(),
      ...(requestId ? { requestId } : {}),
    },
  });
}
