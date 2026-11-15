/**
 * Google Gemini provider over the REST API (no SDK). `responseMimeType: application/json` asks the
 * model for JSON directly; the shared parser still cleans the result.
 */
import { requestImages, type CompletionRequest, type CompletionResult } from './types.js';

export async function googleComplete(req: CompletionRequest): Promise<CompletionResult> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(req.model)}:generateContent?key=${encodeURIComponent(req.apiKey)}`;
  const parts: any[] = [];
  for (const img of requestImages(req)) parts.push({ inlineData: { mimeType: 'image/jpeg', data: img.toString('base64') } });
  parts.push({ text: req.text });
  const body = {
    systemInstruction: { parts: [{ text: req.system }] },
    contents: [{ role: 'user', parts }],
    generationConfig: { responseMimeType: req.json === false ? undefined : 'application/json', temperature: 0.2, maxOutputTokens: req.maxTokens ?? 4096 },
  };
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(req.timeoutMs ?? 90_000) });
  } catch (e) { throw new Error(`Google AI request failed: ${(e as Error).message}`); }
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = j?.error?.message ?? res.statusText;
    if (res.status === 400 && /API key/i.test(msg)) throw new Error('Google rejected the API key');
    if (res.status === 429) throw new Error('Google AI rate limit (429) — try again shortly');
    throw new Error(`Google AI error ${res.status}: ${msg}`);
  }
  const cand = j?.candidates?.[0];
  if (!cand) throw new Error(`Google AI returned no candidates${j?.promptFeedback?.blockReason ? ` (blocked: ${j.promptFeedback.blockReason})` : ''}`);
  const text = (cand.content?.parts ?? []).map((p: any) => p?.text ?? '').join('\n');
  const u = j.usageMetadata ?? {};
  return { text, model: j.modelVersion || req.model, inputTokens: u.promptTokenCount ?? 0, outputTokens: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0), stopReason: cand.finishReason ?? null };
}
