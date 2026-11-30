import {
  GoogleGenAI,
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

export function getServerGeminiClient(): GeminiClientLike {
  if (testClientOverride) {
    return testClientOverride;
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new GeminiServiceError(
      'GEMINI_API_KEY_MISSING',
      'Gemini AI is not configured on the server. Set GEMINI_API_KEY in Settings > Secrets to enable AI assistant responses.',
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
      'The configured server GEMINI_API_KEY was rejected by the Gemini API. Please check your key in Settings > Secrets.',
      502
    );
  }

  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return new GeminiServiceError(
      'GEMINI_QUOTA_EXCEEDED',
      'Gemini API rate limit or quota reached. Please wait a moment and try again, or check your API key quota in Settings > Secrets.',
      429
    );
  }

  return new GeminiServiceError(
    'GEMINI_UPSTREAM_ERROR',
    'Unable to reach Gemini AI right now. Please try again in a moment.',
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
  const maxRetries = params.maxRetries ?? 2;
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return await client.models.generateContent({
        model: FINTRACK_GEMINI_MODEL,
        contents: params.contents,
        config: {
          systemInstruction: params.systemInstruction,
          ...(params.functionDeclarations && params.functionDeclarations.length > 0
            ? { tools: [{ functionDeclarations: params.functionDeclarations }] }
            : {}),
        },
      });
    } catch (err) {
      lastError = err;
      const classified = classifyGeminiError(err);
      const retryable =
        classified.code === 'GEMINI_QUOTA_EXCEEDED' || classified.code === 'GEMINI_UPSTREAM_ERROR';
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
  const maxRetries = params.maxRetries ?? 2;
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return await client.models.generateContent({
        model: FINTRACK_GEMINI_MODEL,
        contents: params.contents,
        config: {
          systemInstruction: params.systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: params.responseSchema,
        },
      });
    } catch (err) {
      lastError = err;
      const classified = classifyGeminiError(err);
      const retryable =
        classified.code === 'GEMINI_QUOTA_EXCEEDED' || classified.code === 'GEMINI_UPSTREAM_ERROR';
      if (!retryable || attempt === maxRetries) {
        throw classified;
      }
      await sleep(350 * Math.pow(2, attempt));
    }
  }

  throw classifyGeminiError(lastError);
}

