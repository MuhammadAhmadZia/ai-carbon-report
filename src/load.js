import { readFile } from 'node:fs/promises';

/** CSV with a header row. Handles quoted fields with commas, doubled quotes and line breaks. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x !== '')) rows.push(row);
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] === undefined || r[i] === '' ? undefined : r[i]])));
}

const GEO = { us: 'USA', eu: 'EU' };

/**
 * Flatten provider usage exports into one record per row.
 * - OpenAI Usage API (organization/usage/completions, embeddings): buckets of results with num_model_requests
 * - Anthropic Usage report (organizations/usage_report/messages): buckets with uncached/cached/cache_creation
 * Anything else is passed through (per-call logs and raw API responses).
 */
export function flattenUsageExport(json) {
  const buckets = Array.isArray(json?.data) && json.data.some((b) => Array.isArray(b?.results)) ? json.data
    : Array.isArray(json) && json.some((b) => Array.isArray(b?.results)) ? json : null;
  if (!buckets) return Array.isArray(json) ? json : [json];
  const out = [];
  for (const b of buckets) {
    for (const r of b.results || []) {
      if (r.object && String(r.object).startsWith('organization.usage.')) {
        out.push({
          ts: b.start_time, model: r.model, input_tokens: r.input_tokens, output_tokens: r.output_tokens ?? 0,
          cached_tokens: r.input_cached_tokens, cache_write_tokens: r.input_cache_write_tokens,
          requests: r.num_model_requests, batch: r.batch, feature: r.project_id ?? undefined, provider: 'openai', aggregate: true,
        });
      } else if (r.uncached_input_tokens !== undefined || r.cache_read_input_tokens !== undefined) {
        out.push({
          ts: b.starting_at, model: r.model, input_tokens: r.uncached_input_tokens ?? 0,
          cache_read_input_tokens: r.cache_read_input_tokens ?? 0, cache_creation: r.cache_creation || {},
          output_tokens: r.output_tokens ?? 0, service_tier: r.service_tier, feature: r.workspace_id ?? undefined,
          region: GEO[r.inference_geo], provider: 'anthropic', aggregate: true,
        });
      } else out.push({ ts: b.start_time ?? b.starting_at, ...r, aggregate: true });
    }
  }
  return out;
}

/** Read records from a .jsonl, .json or .csv file. */
export async function loadRecords(file) {
  const text = await readFile(file, 'utf8');
  if (/\.csv$/i.test(file)) return parseCsv(text);
  const t = text.trim();
  if (!t) return [];
  if (t.startsWith('[') || t.startsWith('{')) {
    try { return flattenUsageExport(JSON.parse(t)); } catch { /* not one JSON document: read as JSON Lines */ }
  }
  const out = [];
  for (const [i, line] of t.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    try { out.push(...flattenUsageExport(JSON.parse(line))); } catch { throw new Error(`${file} line ${i + 1} is not valid JSON`); }
  }
  return out;
}
