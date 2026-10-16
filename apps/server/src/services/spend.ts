import { newId } from '@inventory/shared';
import { all, run } from '../db/index.js';
import type { DB } from '../db/index.js';
import { nowIso } from '../lib/time.js';

export function recordSpend(db: DB, e: { provider: string; model: string; purpose: string; input_tokens: number; output_tokens: number; cost_usd: number }): void {
  run(db, 'INSERT INTO ai_spend (id, at, provider, model, purpose, input_tokens, output_tokens, cost_usd) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', newId(), nowIso(), e.provider, e.model, e.purpose, e.input_tokens, e.output_tokens, e.cost_usd);
}

function startOfDay(d: Date): Date { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function startOfWeek(d: Date): Date { const x = startOfDay(d); const day = (x.getDay() + 6) % 7; x.setDate(x.getDate() - day); return x; }
function startOfMonth(d: Date): Date { const x = startOfDay(d); x.setDate(1); return x; }

export function aiSpendSummary(db: DB): { today: Period; week: Period; month: Period; all_time: Period; by_provider: Array<{ provider: string; cost_usd: number; calls: number }> } {
  const now = new Date();
  const period = (since: Date | null): Period => {
    const rows = since ? all<any>(db, 'SELECT provider, COUNT(*) calls, SUM(cost_usd) cost, SUM(input_tokens) i, SUM(output_tokens) o FROM ai_spend WHERE at >= ? GROUP BY provider', since.toISOString()) : all<any>(db, 'SELECT provider, COUNT(*) calls, SUM(cost_usd) cost, SUM(input_tokens) i, SUM(output_tokens) o FROM ai_spend GROUP BY provider');
    const out: Period = { cost_usd: 0, calls: 0, input_tokens: 0, output_tokens: 0, providers: {} };
    for (const r of rows) { out.cost_usd += r.cost ?? 0; out.calls += r.calls; out.input_tokens += r.i ?? 0; out.output_tokens += r.o ?? 0; out.providers[r.provider] = { cost_usd: r.cost ?? 0, calls: r.calls }; }
    out.cost_usd = Math.round(out.cost_usd * 10000) / 10000;
    return out;
  };
  const byProv = all<any>(db, 'SELECT provider, SUM(cost_usd) cost_usd, COUNT(*) calls FROM ai_spend GROUP BY provider').map((r) => ({ provider: r.provider, cost_usd: Math.round((r.cost_usd ?? 0) * 10000) / 10000, calls: r.calls }));
  return { today: period(startOfDay(now)), week: period(startOfWeek(now)), month: period(startOfMonth(now)), all_time: period(null), by_provider: byProv };
}
interface Period { cost_usd: number; calls: number; input_tokens: number; output_tokens: number; providers: Record<string, { cost_usd: number; calls: number }> }
