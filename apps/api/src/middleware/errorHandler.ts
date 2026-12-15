import type { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';
import { AppError } from '../utils/appError';
import { sendError } from '../utils/apiResponse';
import { DocumentSecurityError } from '../services/documentSecurity';
import { GeminiServiceError } from '../services/geminiClient';

/**
 * Global Express error handling middleware.
 * Normalizes AppError, DocumentSecurityError, GeminiServiceError, Zod validation errors, and Prisma MySQL errors into safe JSON payloads.
 */
export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (res.headersSent) return;

  if (err instanceof AppError) {
    sendError(res, err.statusCode, err.code, err.message, err.details);
    return;
  }

  if (err instanceof DocumentSecurityError) {
    sendError(res, err.statusCode, err.code, err.message);
    return;
  }

  if (err instanceof GeminiServiceError) {
    sendError(res, err.statusCode, err.code, err.message);
    return;
  }

  if (err instanceof ZodError) {
    sendError(res, 400, 'VALIDATION_ERROR', 'Request validation failed.', {
      fieldErrors: err.flatten().fieldErrors,
      formErrors: err.flatten().formErrors,
    });
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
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
    sendError(
      res,
      503,
      'DATABASE_INITIALIZATION_ERROR',
      'Failed to initialize MySQL connection. Verify DATABASE_URL starts with mysql:// and migrations are applied.'
    );
    return;
  }

  console.error('[FinTrack API Error]', err);
  sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'An unexpected server error occurred.');
}

export function notFoundHandler(req: Request, res: Response): void {
  sendError(
    res,
    404,
    'ROUTE_NOT_FOUND',
    `API endpoint ${req.method} ${req.originalUrl} does not exist.`
  );
}
