export interface CompletionRequest {
  apiKey: string;
  model: string;
  system: string;
  text: string;
  imageJpeg?: Buffer;
  maxTokens?: number;
  /** Anthropic effort level (ignored by Google) */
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
}

export type CompleteFn = (req: CompletionRequest) => Promise<CompletionResult>;
