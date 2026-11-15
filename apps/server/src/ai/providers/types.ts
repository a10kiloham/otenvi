export interface CompletionRequest {
  apiKey: string;
  model: string;
  system: string;
  text: string;
  imageJpeg?: Buffer;
  /** further JPEG images after `imageJpeg` (several photos of one item) */
  images?: Buffer[];
  maxTokens?: number;
  /** Anthropic effort level (OpenRouter: `reasoning.effort`; ignored by Google) */
  effort?: 'low' | 'medium' | 'high';
  /** Google: ask for JSON mime type (default true) */
  json?: boolean;
  timeoutMs?: number;
}

export interface CompletionResult {
  text: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  stopReason: string | null;
  /** USD charged as reported by the provider (OpenRouter `usage.cost`); null/undefined → price from the table */
  costUsd?: number | null;
}

export type CompleteFn = (req: CompletionRequest) => Promise<CompletionResult>;

/** Every image of a request, in order. */
export function requestImages(req: CompletionRequest): Buffer[] {
  return [...(req.imageJpeg ? [req.imageJpeg] : []), ...(req.images ?? [])];
}
