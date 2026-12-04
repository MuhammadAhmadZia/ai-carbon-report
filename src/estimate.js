import { readUsage, costOf } from 'llm-cost-shield';
import {
  outputWhPerToken, BAND, INPUT_RATIO, CALIBRATION_PROMPT, CACHED_INPUT_FACTOR, LONG_CONTEXT,
  ASSUMED_PUE, WUE, SPEND_FACTOR, DISCLOSURES,
} from './factors.js';
import { resolveModel, providerOf } from './models.js';
import { gridIntensity } from './grid.js';

const modelOf = (r) => r.model || r.modelId || r.model_id || r.modelVersion || r.response?.model;

export function dateOf(r) {
  const v = r.ts ?? r.timestamp ?? r.created_at ?? r.createdAt ?? r.created ?? r.time ?? r.date;
  if (v === undefined || v === null || v === '') return undefined;
  const n = Number(v);
  const d = Number.isFinite(n) ? new Date(n < 1e12 ? n * 1000 : n) : new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

function gridFor(record, provider, opts, cache) {
  const where = record.region ?? record.aws_region ?? record.location ?? opts.providers?.[provider]?.grid ?? opts.grid ?? 'WORLD';
  const key = String(where);
  if (!cache.has(key)) cache.set(key, gridIntensity(where));
  return cache.get(key);
}

/**
 * Energy, carbon and water for one call.
 * @param {Object} record  a log line or provider response with token usage (see llm-cost-shield readUsage)
 * @param {Object} [opts]  { grid, providers, models, prices, unknown: 'frontier'|'exclude' }
 * @returns {Object|null}  null when the record has no token usage
 */
export function estimateCall(record, opts = {}, _gridCache = new Map()) {
  // llm-cost-shield onCall events carry an already-normalised usage object; a cache hit made no model call.
  if (record?.cached === true) return null;
  const u = record?.usage;
  const usage = u && typeof u === 'object' && 'uncachedInput' in u && 'output' in u ? u : readUsage(record);
  if (!usage) return null;
  const model = modelOf(record) || 'unknown-model';
  const resolved = resolveModel(model, opts.models);
  if (resolved.unknown && opts.unknown === 'exclude') return { model, excluded: true, resolved };
  const provider = providerOf(model, record.provider);

  const writes = (usage.cacheWrite || 0) + (usage.cacheWrite1h || 0);
  const prefill = (usage.uncachedInput ?? Math.max(0, usage.input - (usage.cachedInput || 0) - writes)) + writes;
  const cached = usage.cachedInput || 0;
  const output = usage.output || 0;
  const reasoning = Math.min(usage.reasoning || 0, output);

  let whOut;
  let whOutHigh;
  if (resolved.method === 'params') {
    whOut = outputWhPerToken(resolved.activeB);
    // Large mixture-of-experts models: decoding may cost more than active parameters suggest
    // (Oviedo et al. measured DeepSeek-R1 well above its active size). Bound by total size.
    whOutHigh = resolved.totalB > resolved.activeB ? outputWhPerToken(resolved.totalB) : undefined;
  } else whOut = resolved.whOut;

  // Aggregated exports (OpenAI Usage API, Anthropic usage report) cover many calls in one row.
  const n = Number(record.requests ?? record.num_model_requests ?? record.request_count ?? record.calls);
  const calls = Number.isFinite(n) && n > 0 ? n : record.aggregate ? undefined : 1;
  const supplier = resolved.method === 'supplier';
  const allowance = !supplier && output > 0 && calls ? Math.min(CALIBRATION_PROMPT * calls, prefill) : 0;
  const extra = prefill - allowance;
  const inWh = (ratio, perOut) => (resolved.whIn !== undefined ? resolved.whIn : perOut * ratio);
  const parts = (ratio, perOut) => {
    const whIn = inWh(ratio, perOut);
    return { output: output * perOut, input: extra * whIn, cached: cached * whIn * CACHED_INPUT_FACTOR };
  };
  const sum = (p) => p.output + p.input + p.cached;
  const central = parts(INPUT_RATIO.central, whOut);
  const centralWh = sum(central);
  let lowWh = centralWh;
  let highWh = centralWh;
  if (!supplier) {
    lowWh = sum(parts(INPUT_RATIO.low, whOut)) * BAND.low;
    highWh = sum(parts(INPUT_RATIO.high, whOut)) * BAND.high;
    if (whOutHigh) highWh = Math.max(highWh, sum(parts(INPUT_RATIO.central, whOutHigh)));
  }

  const grid = gridFor(record, provider, opts, _gridCache);
  const market = opts.providers?.[provider]?.marketGPerKwh ?? opts.marketGPerKwh;
  const wueEntry = opts.providers?.[provider]?.wue !== undefined ? { value: opts.providers[provider].wue, source: 'your figure' } : (WUE[provider] || WUE.default);
  const toG = (wh, g) => (wh * g) / 1000;

  let costUsd;
  if (typeof usage.reportedCost === 'number') costUsd = usage.reportedCost;
  else if (opts.prices) {
    const c = costOf(model, usage, opts.prices, { date: dateOf(record), tier: record.service_tier ?? record.tier ?? usage.tier });
    if (c !== null) costUsd = c;
  }

  return {
    model,
    provider,
    resolved,
    calls,
    feature: record.feature ?? record.metadata?.feature,
    date: dateOf(record),
    tokens: { prefill, cached, output, reasoning, allowance },
    energyWh: { low: lowWh, central: centralWh, high: highWh },
    split: { outputWh: central.output, reasoningWh: output ? central.output * (reasoning / output) : 0, inputWh: central.input, cachedWh: central.cached, cachedSavedWh: cached * inWh(INPUT_RATIO.central, whOut) * (1 - CACHED_INPUT_FACTOR) },
    grid,
    co2g: { low: toG(lowWh, grid.gPerKwh), central: toG(centralWh, grid.gPerKwh), high: toG(highWh, grid.gPerKwh) },
    co2gMarket: typeof market === 'number' ? toG(centralWh, market) : undefined,
    waterMl: (centralWh / ASSUMED_PUE) * wueEntry.value,
    wue: wueEntry,
    costUsd,
    // Embedding requests batch many separate texts, so a large total is not one long sequence.
    longContext: calls && resolved.class !== 'embedding' ? (prefill + cached) / calls > LONG_CONTEXT : false,
  };
}

const zero3 = () => ({ low: 0, central: 0, high: 0 });
const add3 = (a, b) => { a.low += b.low; a.central += b.central; a.high += b.high; };

function bucket(key, extra = {}) {
  return { key, ...extra, calls: 0, rowsWithoutCallCount: 0, rows: 0, prefillTokens: 0, cachedTokens: 0, outputTokens: 0, reasoningTokens: 0, energyWh: zero3(), co2g: zero3(), co2gMarket: 0, marketRows: 0, marketCo2g: 0, waterMl: 0, costUsd: 0, costRows: 0, costCo2g: 0 };
}
function addTo(b, e) {
  b.rows++;
  if (e.calls) b.calls += e.calls; else b.rowsWithoutCallCount++;
  b.prefillTokens += e.tokens.prefill;
  b.cachedTokens += e.tokens.cached;
  b.outputTokens += e.tokens.output;
  b.reasoningTokens += e.tokens.reasoning;
  add3(b.energyWh, e.energyWh);
  add3(b.co2g, e.co2g);
  if (e.co2gMarket !== undefined) { b.co2gMarket += e.co2gMarket; b.marketRows++; b.marketCo2g += e.co2g.central; }
  b.waterMl += e.waterMl;
  if (e.costUsd !== undefined) { b.costUsd += e.costUsd; b.costRows++; b.costCo2g += e.co2g.central; }
}
function finishBucket(b) {
  const out = { ...b, whPerCall: b.calls && !b.rowsWithoutCallCount ? b.energyWh.central / b.calls : undefined };
  if (!b.rowsWithoutCallCount) delete out.rowsWithoutCallCount;
  // Market-based and spend figures are only meaningful when every row has them; otherwise report coverage.
  if (b.marketRows < b.rows) delete out.co2gMarket;
  out.marketCoverage = b.rows ? b.marketRows / b.rows : 0;
  out.costCoverage = b.rows ? b.costRows / b.rows : 0;
  if (!b.costRows) delete out.costUsd;
  for (const k of ['marketRows', 'marketCo2g', 'costRows']) delete out[k];
  return out;
}

// Weighted median of [value, weight] pairs (aggregated rows weigh as many calls as they cover).
const median = (pairs) => {
  if (!pairs.length) return undefined;
  const s = [...pairs].sort((a, b) => a[0] - b[0]);
  const half = s.reduce((t, p) => t + p[1], 0) / 2;
  let acc = 0;
  for (let i = 0; i < s.length; i++) {
    acc += s[i][1];
    if (acc > half) return s[i][0];
    if (acc === half) return (s[i][0] + s[i + 1][0]) / 2;
  }
  return s[s.length - 1][0];
};

/**
 * Estimate energy, emissions and water for a set of LLM usage records.
 * @param {Array<Object>} records
 * @param {Object} [opts]
 * @param {string|number} [opts.grid]  default grid: number g/kWh, ISO alpha-3 country, or cloud region (default WORLD)
 * @param {number} [opts.marketGPerKwh]  supplier market-based factor, if your provider gives one
 * @param {Object} [opts.providers]  per provider { grid, marketGPerKwh, wue }
 * @param {Object} [opts.models]  per model overrides (see resolveModel)
 * @param {Object} [opts.prices]  llm-cost-shield price table, for spend and the spend-based cross-check
 * @param {string} [opts.from]  YYYY-MM-DD, inclusive
 * @param {string} [opts.to]  YYYY-MM-DD, inclusive
 * @param {'api'|'self'} [opts.hosting]  'api' (default): Scope 3 category 1; 'self': your own servers (Scope 2)
 * @param {'frontier'|'exclude'} [opts.unknown]  unknown model names: assume frontier size (default) or leave out
 */
export function estimate(records, opts = {}) {
  const from = opts.from ? new Date(`${opts.from}T00:00:00Z`) : undefined;
  const to = opts.to ? new Date(`${opts.to}T23:59:59.999Z`) : undefined;
  const gridCache = new Map();
  const total = bucket('total');
  const byModel = new Map();
  const byFeature = new Map();
  const byMonth = new Map();
  const byProvider = new Map();
  const byMonthModel = new Map();
  const quality = { 'supplier-specific': 0, 'average-data': 0, proxy: 0 };
  const unknownModels = new Map();
  const excludedModels = new Map();
  const skipped = { noUsage: 0, outOfPeriod: 0, noDate: 0, cacheHits: 0 };
  const grids = new Map();
  const perCall = [];
  const split = { outputWh: 0, reasoningWh: 0, inputWh: 0, cachedWh: 0, cachedSavedWh: 0 };
  let noCallCount = 0;
  let noModel = 0;
  let longCalls = 0;
  let longWh = 0;
  let first;
  let last;

  for (const r of records) {
    if (!r || typeof r !== 'object') continue;
    if (from || to) {
      const d = dateOf(r);
      if (!d) { skipped.noDate++; continue; }
      if ((from && d < from) || (to && d > to)) { skipped.outOfPeriod++; continue; }
    }
    if (r.cached === true) { skipped.cacheHits++; continue; }
    const e = estimateCall(r, opts, gridCache);
    if (!e) { skipped.noUsage++; continue; }
    if (e.excluded) { excludedModels.set(e.model, (excludedModels.get(e.model) || 0) + 1); continue; }
    if (e.resolved.unknown && e.model !== 'unknown-model') unknownModels.set(e.model, (unknownModels.get(e.model) || 0) + 1);

    addTo(total, e);
    const get = (map, key, extra) => { if (!map.has(key)) map.set(key, bucket(key, extra)); return map.get(key); };
    addTo(get(byModel, e.model, { provider: e.provider, label: e.resolved.label, method: e.resolved.method, quality: e.resolved.quality, note: e.resolved.note }), e);
    addTo(get(byProvider, e.provider), e);
    if (e.feature !== undefined && e.feature !== null && e.feature !== '') addTo(get(byFeature, String(e.feature)), e);
    if (e.date) {
      const month = e.date.toISOString().slice(0, 7);
      addTo(get(byMonth, month), e);
      addTo(get(byMonthModel, `${month}|${e.model}`, { month, model: e.model, provider: e.provider, label: e.resolved.label, quality: e.resolved.quality }), e);
      if (!first || e.date < first) first = e.date;
      if (!last || e.date > last) last = e.date;
    }
    quality[e.resolved.quality] += e.energyWh.central;
    grids.set(e.grid.area, e.grid);
    for (const k of Object.keys(split)) split[k] += e.split[k];
    if (e.longContext) { longCalls += e.calls || 1; longWh += e.energyWh.central; }
    if (e.calls) perCall.push([e.energyWh.central / e.calls, e.calls]);
    else noCallCount++;
    if (e.model === 'unknown-model') noModel++;
  }

  const t = finishBucket(total);
  const energy = t.energyWh.central || 1;
  const sortByEnergy = (m) => [...m.values()].map(finishBucket).sort((a, b) => b.energyWh.central - a.energyWh.central);
  const warnings = [];
  if (![...grids.keys()].some((a) => a !== 'WORLD') && t.calls) warnings.push('Grid intensity is the world average. Set --grid to the country or cloud region where your provider runs the model (for example USA, IRL or us-east-1).');
  if (unknownModels.size) warnings.push(`${unknownModels.size} model name(s) were not recognised and were assumed frontier-size: ${[...unknownModels.keys()].slice(0, 5).join(', ')}. Add them to the config to improve the estimate.`);
  if (longCalls) warnings.push(`${longCalls} call(s) had more than ${LONG_CONTEXT.toLocaleString('en-US')} input tokens. Very long prompts cost more than this linear model assumes, so treat those as a lower bound.`);
  if (noCallCount) warnings.push(`${noCallCount} aggregated row(s) have no request count (the Anthropic usage report does not give one), so per-call figures are not shown for them and their first ${CALIBRATION_PROMPT} input tokens per call are counted in full. That errs high.`);
  if (noModel) warnings.push(`${noModel} row(s) had no model name. In the OpenAI Usage API, set group_by=model.`);
  if (skipped.noDate && (from || to)) warnings.push(`${skipped.noDate} record(s) had no timestamp and were left out of the period.`);

  const spendBasedKg = t.costUsd !== undefined ? t.costUsd * SPEND_FACTOR.value : undefined;
  if (t.marketCoverage > 0 && t.marketCoverage < 1) warnings.push(`A market-based factor was given for only ${Math.round(t.marketCoverage * 100)}% of rows, so no market-based total is shown. Give one for every provider you use.`);
  if (t.costCoverage > 0 && t.costCoverage < 1) warnings.push(`Spend is known for ${Math.round(t.costCoverage * 100)}% of rows (add --prices for the rest). The spend-based cross-check covers only those rows.`);

  return {
    period: { from: opts.from || (first && first.toISOString().slice(0, 10)), to: opts.to || (last && last.toISOString().slice(0, 10)) },
    scope: opts.hosting === 'self'
      ? { label: 'Scope 2 (electricity for your own servers)', note: 'For your own hardware, metered electricity beats any estimate. Use this only until you measure.' }
      : { label: 'Scope 3, Category 1 (purchased goods and services)', note: 'Model API calls are a purchased service. GHG Protocol average-data method unless supplier figures were given.' },
    totals: t,
    byModel: sortByEnergy(byModel),
    byProvider: sortByEnergy(byProvider),
    byFeature: sortByEnergy(byFeature),
    byMonth: [...byMonth.values()].map(finishBucket).sort((a, b) => a.key.localeCompare(b.key)),
    byMonthModel: [...byMonthModel.values()].map(finishBucket).sort((a, b) => a.month.localeCompare(b.month) || b.energyWh.central - a.energyWh.central),
    dataQuality: Object.fromEntries(Object.entries(quality).map(([k, v]) => [k, t.calls ? v / energy : 0])),
    split: { ...split, outputShare: split.outputWh / energy, reasoningShare: split.reasoningWh / energy, inputShare: (split.inputWh + split.cachedWh) / energy },
    longContext: { calls: longCalls, share: longWh / energy },
    grids: [...grids.values()],
    medianCallWh: median(perCall),
    spendBased: spendBasedKg !== undefined ? { kgCO2e: spendBasedKg, factor: SPEND_FACTOR, coverage: t.costCoverage, activityBasedG: t.costCo2g } : undefined,
    disclosures: DISCLOSURES,
    unknownModels: Object.fromEntries(unknownModels),
    excludedModels: Object.fromEntries(excludedModels),
    skipped,
    warnings,
  };
}
