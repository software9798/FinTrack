import type { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';
import { AppError } from '../utils/appError';
import { sendError } from '../utils/apiResponse';
import { DocumentSecurityError } from '../services/documentSecurity';
import { GeminiServiceError } from '../services/geminiClient';

/**
 * Strips query strings and dynamic token segments from logged paths so tokens
 * or sensitive query parameters never appear in server logs.
 */
function sanitizeLogPath(req: Request): string {
  const raw = (req.originalUrl || req.url || '').split('?')[0];
  return raw.replace(/\/signed\/[^/]+/g, '/signed/[redacted]').slice(0, 200);
}

function logStructuredApiError(
  level: 'warn' | 'error',
  tag: string,
  req: Request,
  res: Response,
  fields: Record<string, unknown>
): void {
  const payload = {
    timestamp: new Date().toISOString(),
    requestId: typeof res.locals?.requestId === 'string' ? res.locals.requestId : undefined,
    method: req.method,
    path: sanitizeLogPath(req),
    ...fields,
  };
  const line = `[FinTrack:${tag}] ${JSON.stringify(payload)}`;
  if (level === 'error') {
    console.error(line);
  } else {
    console.warn(line);
  }
}

/**
 * Global Express error handling middleware.
 * Normalizes AppError, DocumentSecurityError, GeminiServiceError, Zod validation errors, and Prisma MySQL errors into safe JSON payloads.
 */
export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (res.headersSent) return;

  if (err instanceof AppError) {
    if (err.statusCode >= 400) {
      logStructuredApiError(err.statusCode >= 500 ? 'error' : 'warn', 'ApiError', req, res, {
        statusCode: err.statusCode,
        errorCode: err.code,
      });
    }
    sendError(res, err.statusCode, err.code, err.message, err.details);
    return;
  }

  if (err instanceof DocumentSecurityError) {
    logStructuredApiError('warn', 'DocumentSecurity', req, res, {
      statusCode: err.statusCode,
      errorCode: err.code,
    });
    sendError(res, err.statusCode, err.code, err.message);
    return;
  }

  if (err instanceof GeminiServiceError) {
    logStructuredApiError(err.statusCode >= 500 ? 'error' : 'warn', 'GeminiError', req, res, {
      statusCode: err.statusCode,
      errorCode: err.code,
      upstreamStatus: err.upstreamStatus,
    });
    sendError(res, err.statusCode, err.code, err.message);
    return;
  }

  if (err instanceof ZodError) {
    const flattened = err.flatten();
    // Log strictly field paths and Zod issue codes — never raw submitted values, tokens, or PII
    const issueSummaries = err.issues.slice(0, 15).map((issue) => ({
      field: issue.path.length > 0 ? issue.path.join('.') : '_root',
      code: issue.code,
      message: issue.message,
    }));

    logStructuredApiError('warn', 'Validation', req, res, {
      statusCode: 400,
      errorCode: 'VALIDATION_ERROR',
      issueCount: err.issues.length,
      fields: issueSummaries.map((item) => ({ field: item.field, code: item.code })),
    });

    sendError(res, 400, 'VALIDATION_ERROR', 'Request validation failed.', {
      fieldErrors: flattened.fieldErrors,
      formErrors: flattened.formErrors,
      issues: issueSummaries,
    });
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    logStructuredApiError('warn', 'DatabaseError', req, res, {
      prismaCode: err.code,
      target: err.meta?.target,
    });

    if (err.code === 'P2002') {
      sendError(
        res,
        409,
        'UNIQUE_CONSTRAINT_VIOLATION',
        'A record with this unique value already exists.',
        { target: err.meta?.target }
      );
      return;
    }
    if (err.code === 'P2025') {
      sendError(res, 404, 'RECORD_NOT_FOUND', 'Requested record was not found.');
      return;
    }
    if (err.code === 'P2003') {
      sendError(
        res,
        400,
        'FOREIGN_KEY_CONSTRAINT',
        'Referenced related record does not exist or cannot be removed while in use.'
      );
      return;
    }
    if (err.code === 'P1001' || err.code === 'P1002') {
      sendError(
        res,
        503,
        'DATABASE_UNREACHABLE',
        'Unable to reach MySQL database server. Verify DATABASE_URL and ensure MySQL is running.'
      );
      return;
    }
  }

  if (
    err instanceof Prisma.PrismaClientInitializationError ||
    err instanceof Prisma.PrismaClientValidationError
  ) {
    logStructuredApiError('error', 'DatabaseInit', req, res, {
      statusCode: 503,
      errorCode: 'DATABASE_INITIALIZATION_ERROR',
      errorName: err.name,
    });
    sendError(
      res,
      503,
      'DATABASE_INITIALIZATION_ERROR',
      'Failed to initialize MySQL connection. Verify DATABASE_URL starts with mysql:// and migrations are applied.'
    );
    return;
  }

  logStructuredApiError('error', 'UnhandledError', req, res, {
    statusCode: 500,
    errorCode: 'INTERNAL_SERVER_ERROR',
    errorName: err instanceof Error ? err.name : 'UnknownError',
  });
  sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'An unexpected server error occurred.');
}

export function notFoundHandler(req: Request, res: Response): void {
  sendError(
    res,
    404,
    'ROUTE_NOT_FOUND',
    `API endpoint ${req.method} ${sanitizeLogPath(req)} does not exist.`
  );
}
