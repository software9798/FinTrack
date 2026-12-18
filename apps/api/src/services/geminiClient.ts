import {
  GoogleGenAI,
  ThinkingLevel,
  type Content,
  type FunctionDeclaration,
  type GenerateContentResponse,
  type Schema,
  type Tool,
} from '@google/genai';

export const FINTRACK_GEMINI_MODEL = 'gemini-helium';

const DEFAULT_GEMINI_TIMEOUT_MS = 25_000;
const MIN_GEMINI_TIMEOUT_MS = 3_000;
const MAX_GEMINI_TIMEOUT_MS = 60_000;

const DEFAULT_GEMINI_OCR_TIMEOUT_MS = 90_000;
const MIN_GEMINI_OCR_TIMEOUT_MS = 10_000;
const MAX_GEMINI_OCR_TIMEOUT_MS = 120_000;

const DEPRECATED_GEMINI_MODEL_PATTERN =
  /^(?:gemini-(?:1\.0|1\.5|2\.0)(?:[-.]|$)|gemini-pro(?:[-.]|$))/i;

export type GeminiErrorCode =
  | 'GEMINI_API_KEY_MISSING'
  | 'GEMINI_PERMISSION_DENIED'
  | 'GEMINI_MODEL_UNAVAILABLE'
  | 'GEMINI_INVALID_REQUEST'
  | 'GEMINI_QUOTA_EXCEEDED'
  | 'GEMINI_TIMEOUT'
  | 'GEMINI_CANCELLED'
  | 'GEMINI_MALFORMED_RESPONSE'
  | 'GEMINI_UPSTREAM_ERROR';

export type GeminiDiagnosticCause =
  | 'client_aborted'
  | 'local_timeout'
  | 'upstream_timeout'
  | 'retry_budget_exhausted'
  | 'quota_exceeded'
  | 'auth_error'
  | 'model_unavailable'
  | 'invalid_request'
  | 'malformed_response'
  | 'upstream_error';

export interface GeminiDiagnosticContext {
  operation?: string;
  mimeType?: string;
  fileSizeBytes?: number;
  contextBytes?: number;
  toolRound?: number;
}

export class GeminiServiceError extends Error {
  public readonly statusCode: number;
  public readonly code: GeminiErrorCode;
  public readonly upstreamStatus?: number;

  constructor(
    code: GeminiErrorCode,
    message: string,
    statusCode = 502,
    upstreamStatus?: number
  ) {
    super(message);
    this.name = 'GeminiServiceError';
    this.code = code;
    this.statusCode = statusCode;
    this.upstreamStatus = upstreamStatus;
  }
}

export interface GeminiClientLike {
  models: {
    generateContent(params: {
      model: string;
      contents: string | Content[];
      config?: {
        systemInstruction?: string;
        tools?: Tool[];
        responseMimeType?: string;
        responseSchema?: Schema;
        abortSignal?: AbortSignal;
        thinkingConfig?: {
          thinkingLevel?: ThinkingLevel;
        };
      };
    }): Promise<GenerateContentResponse>;
  };
}

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey: string | undefined;
let testClientOverride: GeminiClientLike | null = null;

export function setGeminiClientForTesting(client: GeminiClientLike | null): void {
  testClientOverride = client;
}

export function resetGeminiClientCacheForTesting(): void {
  cachedClient = null;
  cachedApiKey = undefined;
}

function logGeminiEvent(
  level: 'info' | 'warn' | 'error',
  event: string,
  fields: Record<string, string | number | boolean | undefined>
): void {
  // Never log API keys, prompts, document bytes, signed URLs, or financial PII
  const payload = {
    component: 'gemini',
    event,
    timestamp: new Date().toISOString(),
    ...fields,
  };
  const serialized = `[FinTrack:Gemini] ${JSON.stringify(payload)}`;
  if (level === 'error') {
    console.error(serialized);
  } else if (level === 'warn') {
    console.warn(serialized);
  } else {
    console.info(serialized);
  }
}

/**
 * Resolves the active Gemini model for chat or OCR.
 * Defaults to `gemini-helium` (fast free-tier compatible multimodal model) and supports
 * optional server-side overrides via `GEMINI_OCR_MODEL` (for OCR) or `GEMINI_MODEL`.
 * Rejects deprecated Gemini 1.x/2.0 models early with a clear diagnostic error.
 */
export function resolveGeminiModel(purpose: 'chat' | 'ocr' = 'chat'): string {
  const configured =
    purpose === 'ocr'
      ? process.env.GEMINI_OCR_MODEL?.trim() || process.env.GEMINI_MODEL?.trim()
      : process.env.GEMINI_MODEL?.trim();

  const model = (configured || FINTRACK_GEMINI_MODEL).replace(/^models\//i, '').trim();
  if (!model || !/^[a-z0-9._-]+$/i.test(model)) {
    throw new GeminiServiceError(
      'GEMINI_MODEL_UNAVAILABLE',
      'Configured Gemini model name is invalid. Check GEMINI_MODEL / GEMINI_OCR_MODEL in server environment variables.',
      502
    );
  }

  if (DEPRECATED_GEMINI_MODEL_PATTERN.test(model)) {
    throw new GeminiServiceError(
      'GEMINI_MODEL_UNAVAILABLE',
      `Configured Gemini model "${model}" is deprecated/retired. Update GEMINI_MODEL / GEMINI_OCR_MODEL to a supported multimodal model such as "${FINTRACK_GEMINI_MODEL}".`,
      502
    );
  }

  return model;
}

/**
 * `thinkingConfig.thinkingLevel` is supported on Gemini 3/4 models.
 * Avoid attaching it to Gemini 2.5 models if a deployment overrides GEMINI_MODEL / GEMINI_OCR_MODEL.
 */
export function supportsThinkingLevel(model: string): boolean {
  const normalized = model.toLowerCase();
  return (
    normalized.startsWith('gemini-4') ||
    normalized.startsWith('gemini-3') ||
    normalized === 'gemini-helium' ||
    normalized.startsWith('gemini-helium-')
  );
}

/**
 * Resolves a valid `ThinkingLevel` for the active Gemini model.
 * - Gemini 4 models (`gemini-4-hydrogen`, `gemini-4-neon`, `gemini-4-argon`, `gemini-4-carbon`)
 *   reject `ThinkingLevel.MINIMAL` with 400 INVALID_ARGUMENT; map `MINIMAL` -> `LOW` automatically.
 * - `gemini-3.5-flash-lite` supports `ThinkingLevel.MINIMAL`.
 * - Non-Gemini-3/4 models omit `thinkingConfig` (`undefined`).
 */
export function resolveThinkingLevelForModel(
  model: string,
  preferred: ThinkingLevel = ThinkingLevel.LOW
): ThinkingLevel | undefined {
  if (!supportsThinkingLevel(model)) return undefined;
  const normalized = model.toLowerCase();
  if (normalized.startsWith('gemini-4') && preferred === ThinkingLevel.MINIMAL) {
    return ThinkingLevel.LOW;
  }
  return preferred;
}

/**
 * Redacts potential API keys, bearer tokens, query keys, and base64 blobs from upstream SDK
 * error messages so Render diagnostic logs stay actionable without leaking secrets or PII.
 */
export function sanitizeUpstreamReason(err: unknown): string | undefined {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : undefined;
  if (!raw) return undefined;
  const redacted = raw
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED_KEY]')
    .replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[REDACTED]')
    .replace(/[A-Za-z0-9+/]{80,}={0,2}/g, '[REDACTED_DATA]')
    .replace(/\s+/g, ' ')
    .trim();
  if (!redacted) return undefined;
  return redacted.length > 180 ? `${redacted.slice(0, 177)}...` : redacted;
}

/**
 * Neutralizes control characters and prompt-delimiter markers in untrusted metadata, filenames,
 * and extracted document text before interpolation into LLM prompts or storage.
 */
export function sanitizePromptText(
  raw: unknown,
  maxLength = 500,
  options: { preserveNewlines?: boolean } = {}
): string {
  if (typeof raw !== 'string') return '';
  let text = raw
    // Strip NUL and non-whitespace ASCII control characters
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    // Neutralize markdown code-fence / XML role delimiters that attempt prompt escape
    .replace(/```+/g, "'''")
    .replace(/<\s*\/?\s*(?:system|instruction|instructions|prompt|assistant|developer|tool_call)\b[^>]*>/gi, '[delimiter]');

  if (options.preserveNewlines) {
    text = text.replace(/\r\n?/g, '\n').replace(/\t/g, ' ').replace(/\n{3,}/g, '\n\n');
  } else {
    text = text.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ');
  }

  const trimmed = text.trim();
  if (trimmed.length <= maxLength) return trimmed;
  return trimmed.slice(0, maxLength).trim();
}

/**
 * Timeout for conversational assistant & report explanation requests (kept separate from OCR and FastAPI).
 */
export function resolveGeminiTimeoutMs(): number {
  const raw = Number(process.env.GEMINI_TIMEOUT_MS || DEFAULT_GEMINI_TIMEOUT_MS);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_GEMINI_TIMEOUT_MS;
  return Math.max(MIN_GEMINI_TIMEOUT_MS, Math.min(MAX_GEMINI_TIMEOUT_MS, Math.round(raw)));
}

/**
 * Dedicated timeout for multimodal PDF & receipt OCR requests (default 90s, max 120s).
 * Intentionally separate from GEMINI_TIMEOUT_MS and AI_ANALYTICS_TIMEOUT_MS.
 */
export function resolveGeminiOcrTimeoutMs(): number {
  const raw = Number(process.env.GEMINI_OCR_TIMEOUT_MS || DEFAULT_GEMINI_OCR_TIMEOUT_MS);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_GEMINI_OCR_TIMEOUT_MS;
  return Math.max(MIN_GEMINI_OCR_TIMEOUT_MS, Math.min(MAX_GEMINI_OCR_TIMEOUT_MS, Math.round(raw)));
}

export interface GeminiHealthStatus {
  configured: boolean;
  model: string | null;
  ocrModel: string | null;
  timeoutMs: number;
  ocrTimeoutMs: number;
  configError?: string;
}

/**
 * Returns non-secret Gemini configuration status for /api/v1/health and /api/v1/ready diagnostics.
 * Never exposes GEMINI_API_KEY or credentials.
 */
export function getGeminiHealthStatus(): GeminiHealthStatus {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const configured = Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
  const timeoutMs = resolveGeminiTimeoutMs();
  const ocrTimeoutMs = resolveGeminiOcrTimeoutMs();

  let model: string | null = null;
  let ocrModel: string | null = null;
  let configError: string | undefined;

  try {
    model = resolveGeminiModel('chat');
  } catch (err) {
    configError = err instanceof Error ? err.message : 'Invalid GEMINI_MODEL configuration.';
  }

  try {
    ocrModel = resolveGeminiModel('ocr');
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid GEMINI_OCR_MODEL configuration.';
    configError = configError ? `${configError} ${msg}` : msg;
  }

  return {
    configured,
    model,
    ocrModel,
    timeoutMs,
    ocrTimeoutMs,
    ...(configError ? { configError } : {}),
  };
}

const OCR_TIMEOUT_MESSAGE =
  'Gemini AI took too long to respond. Your uploaded document and core FinTrack ledger remain safe — please retry shortly or enter fields manually.';
const CHAT_TIMEOUT_MESSAGE =
  'The AI Finance Assistant took too long to respond. Your FinTrack ledger remains safe — please try again in a moment.';
const OCR_INVALID_REQUEST_MESSAGE =
  'Gemini could not process this document payload. Verify the PDF or image is not corrupted or password-protected, or enter the fields manually.';
const CHAT_INVALID_REQUEST_MESSAGE =
  'The AI Finance Assistant could not process this request format. Please shorten or rephrase your question and try again.';

function isOcrOperation(operation?: string): boolean {
  const op = (operation ?? '').toLowerCase();
  return op.includes('ocr') || op.includes('receipt') || op.includes('document');
}

function resolveTimeoutMessage(operation?: string): string {
  return isOcrOperation(operation) ? OCR_TIMEOUT_MESSAGE : CHAT_TIMEOUT_MESSAGE;
}

function resolveInvalidRequestMessage(operation?: string): string {
  return isOcrOperation(operation)
    ? OCR_INVALID_REQUEST_MESSAGE
    : CHAT_INVALID_REQUEST_MESSAGE;
}

function createCancelledError(): GeminiServiceError {
  return new GeminiServiceError(
    'GEMINI_CANCELLED',
    'AI request was cancelled before completion.',
    499
  );
}

function resolveDiagnosticCause(
  code: GeminiErrorCode,
  meta?: { timedOutLocally?: boolean; abortedByCaller?: boolean; retryBudgetExhausted?: boolean }
): GeminiDiagnosticCause {
  if (meta?.abortedByCaller || code === 'GEMINI_CANCELLED') return 'client_aborted';
  if (meta?.retryBudgetExhausted) return 'retry_budget_exhausted';
  switch (code) {
    case 'GEMINI_TIMEOUT':
      return meta?.timedOutLocally ? 'local_timeout' : 'upstream_timeout';
    case 'GEMINI_QUOTA_EXCEEDED':
      return 'quota_exceeded';
    case 'GEMINI_PERMISSION_DENIED':
    case 'GEMINI_API_KEY_MISSING':
      return 'auth_error';
    case 'GEMINI_MODEL_UNAVAILABLE':
      return 'model_unavailable';
    case 'GEMINI_INVALID_REQUEST':
      return 'invalid_request';
    case 'GEMINI_MALFORMED_RESPONSE':
      return 'malformed_response';
    default:
      return 'upstream_error';
  }
}

async function runWithAbortTimeout<T>(
  timeoutMs: number,
  task: (signal: AbortSignal) => Promise<T>,
  operation?: string,
  externalSignal?: AbortSignal
): Promise<{ result: T; timedOutLocally: false; abortedByCaller: false }> {
  if (externalSignal?.aborted) {
    throw createCancelledError();
  }

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onExternalAbort: (() => void) | undefined;

  try {
    const result = await Promise.race([
      task(controller.signal),
      new Promise<never>((_resolve, reject) => {
        if (externalSignal) {
          onExternalAbort = () => {
            controller.abort();
            reject(createCancelledError());
          };
          externalSignal.addEventListener('abort', onExternalAbort, { once: true });
        }

        timer = setTimeout(() => {
          controller.abort();
          const err = new GeminiServiceError(
            'GEMINI_TIMEOUT',
            resolveTimeoutMessage(operation),
            504,
            504
          );
          (err as GeminiServiceError & { timedOutLocally?: boolean }).timedOutLocally = true;
          reject(err);
        }, timeoutMs);
      }),
    ]);
    return { result, timedOutLocally: false, abortedByCaller: false };
  } finally {
    if (timer) clearTimeout(timer);
    if (externalSignal && onExternalAbort) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export function getServerGeminiClient(): GeminiClientLike {
  if (testClientOverride) {
    return testClientOverride;
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new GeminiServiceError(
      'GEMINI_API_KEY_MISSING',
      'Gemini AI is not configured on the server. Set GEMINI_API_KEY in server environment variables to enable AI assistant and receipt scanning.',
      503
    );
  }

  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedApiKey = apiKey;
  }

  return cachedClient;
}

function extractUpstreamStatus(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const candidate = err as {
    status?: unknown;
    statusCode?: unknown;
    code?: unknown;
    response?: { status?: unknown };
    error?: { code?: unknown; status?: unknown };
  };

  for (const val of [
    candidate.status,
    candidate.statusCode,
    candidate.response?.status,
    candidate.error?.code,
    candidate.code,
  ]) {
    if (typeof val === 'number' && Number.isInteger(val) && val >= 100 && val <= 599) {
      return val;
    }
    if (typeof val === 'string' && /^\d{3}$/.test(val.trim())) {
      return Number(val.trim());
    }
  }
  return undefined;
}

export function classifyGeminiError(
  err: unknown,
  model?: string,
  operation?: string
): GeminiServiceError {
  if (err instanceof GeminiServiceError) return err;

  const upstreamStatus = extractUpstreamStatus(err);
  const rawName = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err ?? 'Unknown Gemini error');
  const lower = msg.toLowerCase();

  if (
    upstreamStatus === 401 ||
    upstreamStatus === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthenticated') ||
    lower.includes('403') ||
    lower.includes('401')
  ) {
    return new GeminiServiceError(
      'GEMINI_PERMISSION_DENIED',
      'The configured server GEMINI_API_KEY was rejected by the Gemini API. Please verify the key and API permissions in your backend environment configuration.',
      502,
      upstreamStatus ?? 403
    );
  }

  if (
    upstreamStatus === 404 ||
    lower.includes('not_found') ||
    lower.includes('model not found') ||
    lower.includes('is not found for api version') ||
    lower.includes('is not supported for generatecontent') ||
    lower.includes('404')
  ) {
    return new GeminiServiceError(
      'GEMINI_MODEL_UNAVAILABLE',
      `The configured Gemini model${model ? ` ("${model}")` : ''} is unavailable or does not support this request. Verify GEMINI_MODEL / GEMINI_OCR_MODEL in your server environment.`,
      502,
      upstreamStatus ?? 404
    );
  }

  if (
    upstreamStatus === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('429') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  ) {
    return new GeminiServiceError(
      'GEMINI_QUOTA_EXCEEDED',
      'Gemini API free-tier rate limit or daily quota reached. Your core FinTrack features remain available — please wait a moment and try again.',
      429,
      upstreamStatus ?? 429
    );
  }

  if (
    upstreamStatus === 504 ||
    rawName === 'AbortError' ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('deadline_exceeded') ||
    lower.includes('etimedout') ||
    lower.includes('aborted')
  ) {
    return new GeminiServiceError(
      'GEMINI_TIMEOUT',
      resolveTimeoutMessage(operation),
      504,
      upstreamStatus ?? 504
    );
  }

  if (
    upstreamStatus === 400 ||
    lower.includes('invalid_argument') ||
    lower.includes('unable to process input') ||
    lower.includes('unsupported mime') ||
    lower.includes('document has no pages') ||
    lower.includes('request payload size exceeds')
  ) {
    return new GeminiServiceError(
      'GEMINI_INVALID_REQUEST',
      resolveInvalidRequestMessage(operation),
      400,
      upstreamStatus ?? 400
    );
  }

  return new GeminiServiceError(
    'GEMINI_UPSTREAM_ERROR',
    'Unable to reach Gemini AI right now. Core ledger, reporting, and analytics features continue working normally.',
    502,
    upstreamStatus
  );
}

function isRetryableGeminiError(err: GeminiServiceError): boolean {
  return (
    err.code === 'GEMINI_QUOTA_EXCEEDED' ||
    err.code === 'GEMINI_UPSTREAM_ERROR' ||
    err.code === 'GEMINI_TIMEOUT'
  );
}

async function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw createCancelledError();
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(createCancelledError());
    };
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

function computeBackoffDelayMs(baseDelayMs: number, attempt: number): number {
  const exp = baseDelayMs * Math.pow(2, attempt);
  const jitter = Math.round(exp * 0.2 * Math.random());
  return Math.min(8_000, exp + jitter);
}

export async function generateGeminiWithRetry(params: {
  contents: string | Content[];
  systemInstruction: string;
  functionDeclarations?: FunctionDeclaration[];
  maxRetries?: number;
  timeoutMs?: number;
  retryBaseDelayMs?: number;
  model?: string;
  signal?: AbortSignal;
  diagnostics?: GeminiDiagnosticContext;
}): Promise<GenerateContentResponse> {
  if (params.signal?.aborted) {
    throw createCancelledError();
  }

  const client = getServerGeminiClient();
  const model = params.model ?? resolveGeminiModel('chat');
  const maxRetries = Math.max(0, Math.min(3, params.maxRetries ?? 1));
  const totalBudgetMs = params.timeoutMs ?? resolveGeminiTimeoutMs();
  const retryBaseDelayMs = params.retryBaseDelayMs ?? 400;
  const operation = params.diagnostics?.operation ?? 'chat';
  const overallStartedAt = Date.now();
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    if (params.signal?.aborted) {
      throw createCancelledError();
    }

    const elapsedTotal = Date.now() - overallStartedAt;
    const remainingBudgetMs = totalBudgetMs - elapsedTotal;
    if (attempt > 0 && remainingBudgetMs < 2_000) {
      logGeminiEvent('error', 'gemini.request.failed', {
        operation,
        model,
        attempt: attempt + 1,
        maxAttempts: maxRetries + 1,
        totalDurationMs: elapsedTotal,
        remainingBudgetMs,
        errorCode: 'GEMINI_TIMEOUT',
        diagnosticCause: 'retry_budget_exhausted',
        httpStatus: 504,
        contextBytes: params.diagnostics?.contextBytes,
        toolRound: params.diagnostics?.toolRound,
      });
      throw new GeminiServiceError('GEMINI_TIMEOUT', resolveTimeoutMessage(operation), 504, 504);
    }

    const attemptTimeoutMs =
      attempt < maxRetries && remainingBudgetMs > 6_000
        ? Math.max(3_000, Math.round(remainingBudgetMs * 0.7))
        : Math.max(1_000, remainingBudgetMs);

    const attemptStartedAt = Date.now();
    logGeminiEvent('info', 'gemini.request.start', {
      operation,
      model,
      attempt: attempt + 1,
      maxAttempts: maxRetries + 1,
      timeoutMs: attemptTimeoutMs,
      remainingBudgetMs,
      contextBytes: params.diagnostics?.contextBytes,
      toolRound: params.diagnostics?.toolRound,
    });

    try {
      const chatThinkingLevel = resolveThinkingLevelForModel(model, ThinkingLevel.MINIMAL);
      const { result: response } = await runWithAbortTimeout(
        attemptTimeoutMs,
        (abortSignal) =>
          client.models.generateContent({
            model,
            contents: params.contents,
            config: {
              systemInstruction: params.systemInstruction,
              abortSignal,
              ...(chatThinkingLevel
                ? { thinkingConfig: { thinkingLevel: chatThinkingLevel } }
                : {}),
              ...(params.functionDeclarations && params.functionDeclarations.length > 0
                ? { tools: [{ functionDeclarations: params.functionDeclarations }] }
                : {}),
            },
          }),
        operation,
        params.signal
      );

      logGeminiEvent('info', 'gemini.request.success', {
        operation,
        model,
        attempt: attempt + 1,
        durationMs: Date.now() - attemptStartedAt,
        totalDurationMs: Date.now() - overallStartedAt,
        httpStatus: 200,
        responseChars: (response.text ?? '').length,
        contextBytes: params.diagnostics?.contextBytes,
        toolRound: params.diagnostics?.toolRound,
      });

      return response;
    } catch (err) {
      lastError = err;
      const abortedByCaller =
        Boolean(params.signal?.aborted) ||
        (err instanceof GeminiServiceError && err.code === 'GEMINI_CANCELLED');
      const classified = abortedByCaller
        ? createCancelledError()
        : classifyGeminiError(err, model, operation);
      const timedOutLocally = Boolean(
        err && typeof err === 'object' && (err as { timedOutLocally?: boolean }).timedOutLocally
      );
      const attemptDurationMs = Date.now() - attemptStartedAt;
      const remainingAfterAttempt = totalBudgetMs - (Date.now() - overallStartedAt);
      const minBudgetForRetry =
        classified.code === 'GEMINI_TIMEOUT'
          ? Math.min(10_000, Math.round(totalBudgetMs * 0.4))
          : 2_500;
      const canRetry =
        !abortedByCaller &&
        isRetryableGeminiError(classified) &&
        attempt < maxRetries &&
        remainingAfterAttempt >= minBudgetForRetry;

      if (!canRetry) {
        const retryBudgetExhausted =
          !abortedByCaller &&
          isRetryableGeminiError(classified) &&
          attempt < maxRetries &&
          remainingAfterAttempt < minBudgetForRetry;
        logGeminiEvent(abortedByCaller ? 'warn' : 'error', 'gemini.request.failed', {
          operation,
          model,
          attempt: attempt + 1,
          maxAttempts: maxRetries + 1,
          durationMs: attemptDurationMs,
          totalDurationMs: Date.now() - overallStartedAt,
          remainingBudgetMs: remainingAfterAttempt,
          errorCode: classified.code,
          diagnosticCause: resolveDiagnosticCause(classified.code, {
            timedOutLocally,
            abortedByCaller,
            retryBudgetExhausted,
          }),
          httpStatus: classified.statusCode,
          upstreamStatus: classified.upstreamStatus,
          upstreamReason: sanitizeUpstreamReason(err),
          contextBytes: params.diagnostics?.contextBytes,
          toolRound: params.diagnostics?.toolRound,
        });
        throw classified;
      }

      const delayMs = computeBackoffDelayMs(retryBaseDelayMs, attempt);
      logGeminiEvent('warn', 'gemini.request.retry', {
        operation,
        model,
        attempt: attempt + 1,
        maxAttempts: maxRetries + 1,
        durationMs: attemptDurationMs,
        remainingBudgetMs: remainingAfterAttempt,
        errorCode: classified.code,
        diagnosticCause: resolveDiagnosticCause(classified.code, { timedOutLocally }),
        upstreamStatus: classified.upstreamStatus,
        upstreamReason: sanitizeUpstreamReason(err),
        retryDelayMs: delayMs,
        contextBytes: params.diagnostics?.contextBytes,
        toolRound: params.diagnostics?.toolRound,
      });
      await sleep(delayMs, params.signal);
    }
  }

  throw classifyGeminiError(lastError, model, operation);
}

export async function generateGeminiStructuredJsonWithRetry(params: {
  contents: Content[];
  systemInstruction: string;
  responseSchema: Schema;
  maxRetries?: number;
  timeoutMs?: number;
  retryBaseDelayMs?: number;
  model?: string;
  thinkingLevel?: ThinkingLevel;
  diagnostics?: GeminiDiagnosticContext;
}): Promise<GenerateContentResponse> {
  const client = getServerGeminiClient();
  const model = params.model ?? resolveGeminiModel('ocr');
  const maxRetries = Math.max(0, Math.min(3, params.maxRetries ?? 2));
  const totalBudgetMs = params.timeoutMs ?? resolveGeminiOcrTimeoutMs();
  const retryBaseDelayMs = params.retryBaseDelayMs ?? 600;
  const resolvedThinkingLevel = resolveThinkingLevelForModel(
    model,
    params.thinkingLevel ?? ThinkingLevel.LOW
  );
  const operation = params.diagnostics?.operation ?? 'structured_ocr';
  const overallStartedAt = Date.now();
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const elapsedTotal = Date.now() - overallStartedAt;
    const remainingBudgetMs = totalBudgetMs - elapsedTotal;
    // Allow fast unit-test budgets (e.g. 50-500ms) while guarding real production budgets
    const minRemainingForRetry = Math.min(5_000, Math.max(50, Math.round(totalBudgetMs * 0.15)));
    if (attempt > 0 && remainingBudgetMs < minRemainingForRetry) {
      break;
    }

    // Give the primary attempt the bulk of the OCR timeout budget (e.g. ~78% of 90s = ~70s)
    // so multi-page shopping bill PDFs finish on attempt 1 while still leaving bounded room for a transient retry.
    const attemptTimeoutMs =
      attempt < maxRetries
        ? Math.max(minRemainingForRetry, Math.round(remainingBudgetMs * 0.78))
        : Math.max(minRemainingForRetry, remainingBudgetMs);

    const attemptStartedAt = Date.now();
    logGeminiEvent('info', 'gemini.request.start', {
      operation,
      model,
      attempt: attempt + 1,
      maxAttempts: maxRetries + 1,
      timeoutMs: attemptTimeoutMs,
      totalBudgetMs,
      mimeType: params.diagnostics?.mimeType,
      fileSizeBytes: params.diagnostics?.fileSizeBytes,
    });

    try {
      const { result: response } = await runWithAbortTimeout(
        attemptTimeoutMs,
        (abortSignal) =>
          client.models.generateContent({
            model,
            contents: params.contents,
            config: {
              systemInstruction: params.systemInstruction,
              abortSignal,
              ...(resolvedThinkingLevel
                ? { thinkingConfig: { thinkingLevel: resolvedThinkingLevel } }
                : {}),
              responseMimeType: 'application/json',
              responseSchema: params.responseSchema,
            },
          }),
        operation
      );

      logGeminiEvent('info', 'gemini.request.success', {
        operation,
        model,
        attempt: attempt + 1,
        durationMs: Date.now() - attemptStartedAt,
        totalDurationMs: Date.now() - overallStartedAt,
        httpStatus: 200,
        mimeType: params.diagnostics?.mimeType,
        fileSizeBytes: params.diagnostics?.fileSizeBytes,
        responseChars: (response.text ?? '').length,
      });

      return response;
    } catch (err) {
      lastError = err;
      const classified = classifyGeminiError(err, model, operation);
      const attemptDurationMs = Date.now() - attemptStartedAt;
      const remainingAfterAttempt = totalBudgetMs - (Date.now() - overallStartedAt);
      const delayMs = computeBackoffDelayMs(retryBaseDelayMs, attempt);
      const canRetry =
        isRetryableGeminiError(classified) &&
        attempt < maxRetries &&
        remainingAfterAttempt > delayMs + minRemainingForRetry;

      if (!canRetry) {
        logGeminiEvent('error', 'gemini.request.failed', {
          operation,
          model,
          attempt: attempt + 1,
          maxAttempts: maxRetries + 1,
          durationMs: attemptDurationMs,
          totalDurationMs: Date.now() - overallStartedAt,
          errorCode: classified.code,
          httpStatus: classified.statusCode,
          upstreamStatus: classified.upstreamStatus,
          upstreamReason: sanitizeUpstreamReason(err),
          mimeType: params.diagnostics?.mimeType,
          fileSizeBytes: params.diagnostics?.fileSizeBytes,
        });
        throw classified;
      }

      logGeminiEvent('warn', 'gemini.request.retry', {
        operation,
        model,
        attempt: attempt + 1,
        maxAttempts: maxRetries + 1,
        durationMs: attemptDurationMs,
        errorCode: classified.code,
        upstreamStatus: classified.upstreamStatus,
        upstreamReason: sanitizeUpstreamReason(err),
        retryDelayMs: delayMs,
        mimeType: params.diagnostics?.mimeType,
        fileSizeBytes: params.diagnostics?.fileSizeBytes,
      });
      await sleep(delayMs);
    }
  }

  throw classifyGeminiError(lastError, model, operation);
}
