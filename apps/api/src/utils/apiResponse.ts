import type { Response } from 'express';

/**
 * Recursively serializes BigInt primary keys and Prisma Decimal objects
 * into JSON-safe values so Express responses never fail on BIGINT columns.
 */
export function serializeForJson<T>(value: T): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) return value.toISOString();

  if (
    typeof value === 'object' &&
    value !== null &&
    'toFixed' in value &&
    typeof (value as { toFixed: unknown }).toFixed === 'function' &&
    value.constructor?.name === 'Decimal'
  ) {
    return (value as { toString: () => string }).toString();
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
