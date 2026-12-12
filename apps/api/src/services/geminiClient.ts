import {
  GoogleGenAI,
  ThinkingLevel,
  type Content,
  type FunctionDeclaration,
  type GenerateContentResponse,
  type Schema,
  type Tool,
} from '@google/genai';

export const FINTRACK_GEMINI_MODEL = 'gemini-4-hydrogen';

export type GeminiErrorCode =
  | 'GEMINI_API_KEY_MISSING'
  | 'GEMINI_PERMISSION_DENIED'
  | 'GEMINI_QUOTA_EXCEEDED'
  | 'GEMINI_TIMEOUT'
  | 'GEMINI_UPSTREAM_ERROR';

export class GeminiServiceError extends Error {
  public readonly statusCode: number;
  public readonly code: GeminiErrorCode;

  constructor(code: GeminiErrorCode, message: string, statusCode = 502) {
    super(message);
    this.name = 'GeminiServiceError';
    this.code = code;
    this.statusCode = statusCode;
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

function resolveGeminiTimeoutMs(): number {
  const raw = Number(process.env.GEMINI_TIMEOUT_MS || 20000);
  if (!Number.isFinite(raw)) return 20000;
  return Math.max(3000, Math.min(45000, Math.round(raw)));
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(
            new GeminiServiceError(
              'GEMINI_TIMEOUT',
              'Gemini AI took too long to respond. Your core FinTrack ledger and analytics remain available — please try again shortly.',
              504
            )
          );
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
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

function classifyGeminiError(err: unknown): GeminiServiceError {
  if (err instanceof GeminiServiceError) return err;
  const msg = err instanceof Error ? err.message : String(err ?? 'Unknown Gemini error');
  const lower = msg.toLowerCase();

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    lower.includes('403')
  ) {
    return new GeminiServiceError(
      'GEMINI_PERMISSION_DENIED',
      'The configured server GEMINI_API_KEY was rejected by the Gemini API. Please verify the key in your backend environment configuration.',
      502
    );
  }

  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return new GeminiServiceError(
      'GEMINI_QUOTA_EXCEEDED',
      'Gemini API free-tier rate limit or daily quota reached. Your core FinTrack features remain available — please wait a moment and try again.',
      429
    );
  }

  if (lower.includes('timeout') || lower.includes('aborted')) {
    return new GeminiServiceError(
      'GEMINI_TIMEOUT',
      'Gemini AI request timed out. Please try again in a moment.',
      504
    );
  }

  return new GeminiServiceError(
    'GEMINI_UPSTREAM_ERROR',
    'Unable to reach Gemini AI right now. Core ledger, reporting, and analytics features continue working normally.',
    502
  );
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function generateGeminiWithRetry(params: {
  contents: string | Content[];
  systemInstruction: string;
  functionDeclarations?: FunctionDeclaration[];
  maxRetries?: number;
}): Promise<GenerateContentResponse> {
  const client = getServerGeminiClient();
  const maxRetries = params.maxRetries ?? 1;
  const timeoutMs = resolveGeminiTimeoutMs();
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return await withTimeout(
        client.models.generateContent({
          model: FINTRACK_GEMINI_MODEL,
          contents: params.contents,
          config: {
            systemInstruction: params.systemInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            ...(params.functionDeclarations && params.functionDeclarations.length > 0
              ? { tools: [{ functionDeclarations: params.functionDeclarations }] }
              : {}),
          },
        }),
        timeoutMs
      );
    } catch (err) {
      lastError = err;
      const classified = classifyGeminiError(err);
      const retryable =
        classified.code === 'GEMINI_QUOTA_EXCEEDED' ||
        classified.code === 'GEMINI_UPSTREAM_ERROR';
      if (!retryable || attempt === maxRetries) {
        throw classified;
      }
      await sleep(350 * Math.pow(2, attempt));
    }
  }

  throw classifyGeminiError(lastError);
}

export async function generateGeminiStructuredJsonWithRetry(params: {
  contents: Content[];
  systemInstruction: string;
  responseSchema: Schema;
  maxRetries?: number;
}): Promise<GenerateContentResponse> {
  const client = getServerGeminiClient();
  const maxRetries = params.maxRetries ?? 1;
  const timeoutMs = resolveGeminiTimeoutMs();
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return await withTimeout(
        client.models.generateContent({
          model: FINTRACK_GEMINI_MODEL,
          contents: params.contents,
          config: {
            systemInstruction: params.systemInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: params.responseSchema,
          },
        }),
        timeoutMs
      );
    } catch (err) {
      lastError = err;
      const classified = classifyGeminiError(err);
      const retryable =
        classified.code === 'GEMINI_QUOTA_EXCEEDED' ||
        classified.code === 'GEMINI_UPSTREAM_ERROR';
      if (!retryable || attempt === maxRetries) {
        throw classified;
      }
      await sleep(350 * Math.pow(2, attempt));
    }
  }

  throw classifyGeminiError(lastError);
}
