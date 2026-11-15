import { all, one, run } from '../db/index.js';
import type { Ctx } from '../context.js';
import { nowIso } from '../lib/time.js';
import type { SettingPublic } from '@inventory/shared';

/** Known settings with defaults. Secrets never leave the server. */
export const SETTING_DEFS: Array<{ key: string; secret: boolean; default?: string; env?: string; group: string; label: string }> = [
  { key: 'public_url', secret: false, group: 'general', label: 'Public URL' },
  { key: 'backup_enabled', secret: false, default: '1', group: 'general', label: 'Back up the database every 24 hours' },
  { key: 'default_item_label_size_id', secret: false, default: 'ls_1x1', group: 'labels', label: 'Default item label size' },
  { key: 'label_owner_initials', secret: false, default: '', group: 'labels', label: 'Initials printed on container labels' },
  { key: 'label_header_text', secret: false, default: 'WORKSHOP', group: 'labels', label: 'Header text on large container labels' },
  { key: 'auto_print_on_save', secret: false, default: '0', group: 'labels', label: 'Auto print item label on save' },
  { key: 'ai_default_provider', secret: false, default: 'anthropic', group: 'ai', label: 'Default AI provider' },
  { key: 'ai_anthropic_model', secret: false, default: 'claude-sonnet-5-5', group: 'ai', label: 'Anthropic model' },
  { key: 'ai_google_model', secret: false, default: 'gemini-2.5-flash', group: 'ai', label: 'Google model' },
  { key: 'ai_openrouter_model', secret: false, default: 'anthropic/claude-sonnet-5.5', group: 'ai', label: 'OpenRouter model' },
  { key: 'ai_classify_fallback', secret: false, default: '1', group: 'ai', label: 'Use AI to classify low-confidence supplier results' },
  { key: 'anthropic_api_key', secret: true, env: 'ANTHROPIC_API_KEY', group: 'ai', label: 'Anthropic API key' },
  { key: 'google_ai_api_key', secret: true, env: 'GOOGLE_AI_API_KEY', group: 'ai', label: 'Google AI API key' },
  { key: 'openrouter_api_key', secret: true, env: 'OPENROUTER_API_KEY', group: 'ai', label: 'OpenRouter API key' },
  { key: 'digikey_client_id', secret: true, env: 'DIGIKEY_CLIENT_ID', group: 'suppliers', label: 'Digi-Key client id' },
  { key: 'digikey_client_secret', secret: true, env: 'DIGIKEY_CLIENT_SECRET', group: 'suppliers', label: 'Digi-Key client secret' },
  { key: 'mouser_api_key', secret: true, env: 'MOUSER_API_KEY', group: 'suppliers', label: 'Mouser API key' },
  { key: 'nexar_client_id', secret: true, env: 'NEXAR_CLIENT_ID', group: 'suppliers', label: 'Nexar / Octopart client id' },
  { key: 'nexar_client_secret', secret: true, env: 'NEXAR_CLIENT_SECRET', group: 'suppliers', label: 'Nexar / Octopart client secret' },
  { key: 'lcsc_api_key', secret: true, env: 'LCSC_API_KEY', group: 'suppliers', label: 'LCSC API key (optional)' },
  { key: 'lcsc_api_secret', secret: true, env: 'LCSC_API_SECRET', group: 'suppliers', label: 'LCSC API secret (optional)' },
  { key: 'supplier_enabled_rs', secret: false, default: '1', group: 'suppliers', label: 'RS enabled' },
  { key: 'supplier_enabled_lcsc', secret: false, default: '1', group: 'suppliers', label: 'LCSC enabled' },
  { key: 'supplier_enabled_digikey', secret: false, default: '1', group: 'suppliers', label: 'Digi-Key enabled' },
  { key: 'supplier_enabled_mouser', secret: false, default: '1', group: 'suppliers', label: 'Mouser enabled' },
  { key: 'supplier_enabled_octopart', secret: false, default: '1', group: 'suppliers', label: 'Octopart enabled' },
  { key: 'supplier_country', secret: false, default: 'GB', group: 'suppliers', label: 'Country for pricing' },
  { key: 'supplier_currency', secret: false, default: 'GBP', group: 'suppliers', label: 'Currency' },
  { key: 'scrape_user_agent', secret: false, default: '', group: 'suppliers', label: 'Browser user agent for supplier pages' },
  { key: 'scrape_tls_profile', secret: false, default: '', group: 'suppliers', label: 'curl-impersonate profile (blank = newest Chrome)' },
  { key: 'labelary_enabled', secret: false, default: '1', group: 'labels', label: 'Use Labelary for PNG previews' },
  { key: 'item_labels_enabled', secret: false, default: '0', group: 'labels', label: 'Offer item labels (labels normally go on containers only)' },
  { key: 'label_show_header', secret: false, default: '0', group: 'labels', label: 'Print header text and initials on container labels' },
];

const defByKey = new Map(SETTING_DEFS.map((d) => [d.key, d]));

interface Row { key: string; value: string | null; is_secret: number; key_fingerprint: string | null; updated_at: string }

export function getSetting(ctx: Ctx, key: string): string | null {
  const row = one<Row>(ctx.db, 'SELECT * FROM settings WHERE key = ?', key);
  const def = defByKey.get(key);
  if (!row) {
    if (def?.env && process.env[def.env]) return process.env[def.env] ?? null;
    return def?.default ?? null;
  }
  if (!row.is_secret) return row.value;
  if (row.value === null) return null;
  if (row.key_fingerprint && row.key_fingerprint !== ctx.secrets.fingerprint) return null; // needs re-entry
  try { return ctx.secrets.decrypt(row.value); } catch { return null; }
}

export function getBool(ctx: Ctx, key: string): boolean {
  const v = getSetting(ctx, key);
  return v === '1' || v === 'true' || v === 'yes';
}

export function setSetting(ctx: Ctx, key: string, value: string | null): void {
  const def = defByKey.get(key);
  const secret = def ? def.secret : /key|secret|token|password/i.test(key);
  const stored = secret && value ? ctx.secrets.encrypt(value) : value;
  run(ctx.db, `INSERT INTO settings (key, value, is_secret, key_fingerprint, updated_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, is_secret = excluded.is_secret, key_fingerprint = excluded.key_fingerprint, updated_at = excluded.updated_at`,
    key, stored, secret ? 1 : 0, secret ? ctx.secrets.fingerprint : null, nowIso());
}

export function deleteSetting(ctx: Ctx, key: string): void {
  run(ctx.db, 'DELETE FROM settings WHERE key = ?', key);
}

export function listSettingsPublic(ctx: Ctx): Array<SettingPublic & { group: string; label: string }> {
  const rows = new Map(all<Row>(ctx.db, 'SELECT * FROM settings').map((r) => [r.key, r]));
  const out: Array<SettingPublic & { group: string; label: string }> = [];
  const keys = new Set([...SETTING_DEFS.map((d) => d.key), ...rows.keys()]);
  for (const key of keys) {
    const def = defByKey.get(key);
    const row = rows.get(key);
    const isSecret = def?.secret ?? !!row?.is_secret;
    if (isSecret) {
      let configured = false, last4: string | null = null, needs = false;
      if (row?.value) {
        if (row.key_fingerprint && row.key_fingerprint !== ctx.secrets.fingerprint) needs = true;
        else {
          try { const plain = ctx.secrets.decrypt(row.value); configured = true; last4 = plain.slice(-4); } catch { needs = true; }
        }
      } else if (def?.env && process.env[def.env]) {
        configured = true; last4 = (process.env[def.env] ?? '').slice(-4);
      }
      out.push({ key, value: null, is_secret: true, configured, last4, needs_reentry: needs, updated_at: row?.updated_at ?? null, group: def?.group ?? 'other', label: def?.label ?? key });
    } else {
      out.push({ key, value: row?.value ?? def?.default ?? null, is_secret: false, configured: !!(row?.value ?? def?.default), last4: null, needs_reentry: false, updated_at: row?.updated_at ?? null, group: def?.group ?? 'other', label: def?.label ?? key });
    }
  }
  return out.sort((a, b) => a.group.localeCompare(b.group) || a.key.localeCompare(b.key));
}
