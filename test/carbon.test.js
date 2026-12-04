import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  estimate, estimateCall, resolveModel, normalizeModel, providerOf, gridIntensity,
  formatText, formatMarkdown, formatCsv, parseCsv, loadRecords, factors,
} from '../src/index.js';
import { flattenUsageExport } from '../src/load.js';

const here = dirname(fileURLToPath(import.meta.url));
const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} != ${b}`);
const F = factors;

test('output energy line passes through the two Oviedo et al. dense-model medians', () => {
  close(F.outputWhPerToken(70), 0.09 / 300);
  close(F.outputWhPerToken(405), 0.39 / 300);
  // Out-of-sample check: Mixtral 8x22B (39B active) measured 0.06 Wh per 300 tokens.
  const mixtral = F.outputWhPerToken(39) * 300;
  assert.ok(Math.abs(mixtral - 0.06) / 0.06 < 0.05, `Mixtral prediction ${mixtral}`);
  close(F.CLASSES.frontier.whOut, 0.31 / 300);
});

test('a frontier call with a 500-token prompt and 300-token answer reproduces the 0.31 Wh median', () => {
  const e = estimateCall({ model: 'gpt-5', input_tokens: 500, output_tokens: 300 });
  close(e.energyWh.central, 0.31);
  close(e.energyWh.low, 0.16);
  close(e.energyWh.high, 0.60);
  assert.equal(e.resolved.quality, 'proxy');
});

test('input beyond the calibration prompt is added at 0.2 of an output token', () => {
  const e = estimateCall({ model: 'claude-opus-4-1', input_tokens: 10500, output_tokens: 300 });
  const per = 0.31 / 300;
  close(e.energyWh.central, 300 * per + 10000 * 0.2 * per);
  // Cross-check with Epoch AI: about 2.4 Wh for 10k input + 500 output on a GPT-4o-sized model.
  const epoch = estimateCall({ model: 'gpt-4o', input_tokens: 10000, output_tokens: 500 }).energyWh.central;
  assert.ok(epoch > 2 && epoch < 3, `10k-input call ${epoch} Wh`);
  close(e.split.inputWh, 10000 * 0.2 * per);
});

test('cached input costs a tenth of a normal input token; cache writes count as input', () => {
  const per = 0.09 / 300;
  const e = estimateCall({ model: 'claude-haiku-4-5', usage: { input_tokens: 100, cache_read_input_tokens: 1000, cache_creation_input_tokens: 200, output_tokens: 5 } });
  assert.equal(e.tokens.prefill, 300);
  assert.equal(e.tokens.allowance, 300);
  close(e.energyWh.central, 5 * per + 1000 * 0.2 * per * 0.1);
  close(e.split.cachedSavedWh, 1000 * 0.2 * per * 0.9);
});

test('embedding calls have no output, so every input token counts', () => {
  const e = estimateCall({ model: 'text-embedding-3-large', usage: { prompt_tokens: 1000, total_tokens: 1000 } });
  assert.equal(e.resolved.class, 'embedding');
  assert.equal(e.tokens.allowance, 0);
  close(e.energyWh.central, 1000 * F.prefillWhPerToken(1));
  assert.ok(e.energyWh.central < 0.01);
});

test('reasoning tokens are output and are reported separately', () => {
  const e = estimateCall({ model: 'o3', usage: { prompt_tokens: 400, completion_tokens: 5000, completion_tokens_details: { reasoning_tokens: 4500 } } });
  close(e.energyWh.central, 5000 * 0.31 / 300);
  close(e.split.reasoningWh, 4500 * 0.31 / 300);
  const g = estimateCall({ model: 'gemini-2.5-pro', usageMetadata: { promptTokenCount: 400, candidatesTokenCount: 500, thoughtsTokenCount: 1500 } });
  assert.equal(g.tokens.output, 2000);
  assert.equal(g.tokens.reasoning, 1500);
});

test('open-weight models use published sizes; MoE high bound uses total size', () => {
  const r = resolveModel('deepseek-ai/DeepSeek-R1');
  assert.deepEqual([r.method, r.activeB, r.totalB, r.quality], ['params', 37, 671, 'average-data']);
  const e = estimateCall({ model: 'deepseek-reasoner', input_tokens: 500, output_tokens: 300 });
  close(e.energyWh.central, 300 * F.outputWhPerToken(37));
  close(e.energyWh.high, 300 * F.outputWhPerToken(671));
  // Dense model: high is just the band.
  const d = estimateCall({ model: 'llama-3.1-70b', input_tokens: 500, output_tokens: 300 });
  close(d.energyWh.high, d.energyWh.central * F.BAND.high);
});

test('model names from Bedrock, Ollama, OpenRouter, Vertex and Azure resolve', () => {
  assert.equal(normalizeModel('meta.llama3-1-70b-instruct-v1:0'), 'llama-3.1-70b-instruct');
  assert.equal(resolveModel('meta.llama3-1-70b-instruct-v1:0').activeB, 70.6);
  assert.equal(resolveModel('us.meta.llama3-2-3b-instruct-v1:0').activeB, 3.21);
  assert.equal(resolveModel('llama3.1:8b').activeB, 8.03);
  assert.equal(resolveModel('qwen3:235b-a22b').activeB, 22);
  assert.equal(resolveModel('deepseek-r1-distill-llama-70b').activeB, 70.6);
  assert.equal(resolveModel('deepseek-r1-distill-qwen-32b').activeB, 32.8);
  assert.equal(resolveModel('openai/gpt-oss-120b').activeB, 5.1);
  assert.equal(resolveModel('mistralai/mixtral-8x22b-instruct').totalB, 141);
  assert.equal(resolveModel('llama-3.2-11b-vision-instruct').activeB, 10.7);
  assert.equal(resolveModel('gpt-4o-mini').class, 'mid');
  assert.equal(resolveModel('gpt-5-nano').class, 'small');
  assert.equal(resolveModel('gemini-2.5-flash-lite').class, 'small');
  assert.equal(resolveModel('gemini-2.5-flash').class, 'mid');
  assert.equal(resolveModel('gemini-2.5-pro').class, 'frontier', '"gemini" must not match "mini"');
  assert.equal(resolveModel('gemini-3-pro-preview').class, 'frontier');
  assert.equal(resolveModel('o4-mini').class, 'mid');
  assert.equal(resolveModel('anthropic/claude-sonnet-4.5').class, 'frontier');
  assert.equal(resolveModel('us.anthropic.claude-haiku-4-5-20251001-v1:0').class, 'mid');
  assert.equal(providerOf('us.anthropic.claude-haiku-4-5-20251001-v1:0'), 'aws');
  assert.equal(providerOf('anthropic/claude-sonnet-4.5'), 'anthropic');
  assert.equal(providerOf('gpt-5'), 'openai');
  assert.equal(providerOf('openai/gpt-oss-120b'), 'openai');
  assert.equal(providerOf('gpt-oss-120b'), 'unknown');
  assert.equal(providerOf('gemini-2.5-pro'), 'google');
  assert.equal(providerOf('meta-llama/llama-3.3-70b-instruct'), 'unknown');
  assert.equal(providerOf('anything', 'Azure'), 'azure');
  const u = resolveModel('totally-new-model');
  assert.equal(u.unknown, true);
  assert.equal(u.class, 'frontier');
});

test('config overrides: supplier figures, sizes, classes', () => {
  const models = {
    'acme-1': { whPerOutputToken: 0.001, whPerInputToken: 0.0001, source: 'Acme report' },
    'my-ft': { activeParamsB: 8 },
    'odd-': { class: 'small' },
  };
  const s = estimateCall({ model: 'acme-1', input_tokens: 1000, output_tokens: 100 }, { models });
  close(s.energyWh.central, 100 * 0.001 + 1000 * 0.0001);
  assert.equal(s.energyWh.low, s.energyWh.central);
  assert.equal(s.resolved.quality, 'supplier-specific');
  assert.equal(resolveModel('my-ft', models).activeB, 8);
  assert.equal(resolveModel('odd-model-7', models).class, 'small');
  assert.throws(() => resolveModel('x', { x: { foo: 1 } }), /needs whPerOutputToken/);
});

test('grid intensity from numbers, countries and cloud regions', () => {
  assert.equal(gridIntensity(100).gPerKwh, 100);
  assert.equal(gridIntensity('250').gPerKwh, 250);
  assert.equal(gridIntensity('usa').area, 'USA');
  assert.equal(gridIntensity('europe-north1').area, 'FIN (europe-north1)');
  assert.equal(gridIntensity('swedencentral').gPerKwh, gridIntensity('SWE').gPerKwh);
  assert.ok(gridIntensity('WORLD').gPerKwh > 300);
  assert.throws(() => gridIntensity('Narnia'), /Unknown grid/);
  assert.throws(() => gridIntensity(-5), /out of range/);
  const e = estimateCall({ model: 'gpt-5', input_tokens: 500, output_tokens: 300, region: 'eu-north-1' });
  close(e.co2g.central, 0.31 * gridIntensity('SWE').gPerKwh / 1000);
});

test('water uses the provider WUE on IT energy', () => {
  const g = estimateCall({ model: 'gemini-2.5-pro', input_tokens: 500, output_tokens: 300 });
  close(g.waterMl, (0.31 / 1.2) * 1.15);
  const a = estimateCall({ model: 'us.anthropic.claude-opus-4-1-v1:0', input_tokens: 500, output_tokens: 300 });
  close(a.waterMl, (0.31 / 1.2) * 0.12);
  const o = estimateCall({ model: 'gpt-5', input_tokens: 500, output_tokens: 300 }, { providers: { openai: { wue: 0.5 } } });
  close(o.waterMl, (0.31 / 1.2) * 0.5);
});

test('totals, breakdowns and market-based coverage', () => {
  const recs = [
    { model: 'gpt-5', input_tokens: 500, output_tokens: 300, ts: '2026-01-10', feature: 'chat' },
    { model: 'gpt-5', input_tokens: 500, output_tokens: 300, ts: '2026-02-10', feature: 'chat' },
    { model: 'llama-3.1-70b', input_tokens: 500, output_tokens: 300, ts: '2026-02-11', feature: 'copy' },
  ];
  const r = estimate(recs, { grid: 100, providers: { openai: { marketGPerKwh: 0 } } });
  close(r.totals.energyWh.central, 2 * 0.31 + 300 * F.outputWhPerToken(70.6));
  assert.equal(r.totals.calls, 3);
  assert.equal(r.byMonth.length, 2);
  assert.equal(r.byFeature[0].key, 'chat');
  assert.equal(r.byModel[0].key, 'gpt-5');
  assert.equal(r.byModel[0].co2gMarket, 0);
  assert.equal(r.totals.co2gMarket, undefined, 'no market total when one provider has no factor');
  assert.ok(r.warnings.some((w) => /market-based factor was given for only 67%/.test(w)));
  assert.equal(r.byMonthModel.length, 3);
  close(r.dataQuality.proxy + r.dataQuality['average-data'], 1);
  close(r.medianCallWh, 0.31);
  const all = estimate(recs, { grid: 100, marketGPerKwh: 50 });
  close(all.totals.co2gMarket, all.totals.energyWh.central * 50 / 1000);
});

test('reporting period filters and records without dates', () => {
  const recs = [
    { model: 'gpt-5', input_tokens: 10, output_tokens: 10, ts: '2025-12-31T23:00:00Z' },
    { model: 'gpt-5', input_tokens: 10, output_tokens: 10, ts: 1767225600 }, // 2026-01-01 in seconds
    { model: 'gpt-5', input_tokens: 10, output_tokens: 10 },
  ];
  const r = estimate(recs, { from: '2026-01-01', to: '2026-12-31' });
  assert.equal(r.totals.calls, 1);
  assert.deepEqual(r.skipped, { noUsage: 0, outOfPeriod: 1, noDate: 1, cacheHits: 0 });
  assert.ok(r.warnings.some((w) => /no timestamp/.test(w)));
  assert.ok(r.warnings.some((w) => /world average/.test(w)));
});

test('OpenAI Usage API buckets: request counts scale the calibration allowance', () => {
  const page = { object: 'page', data: [{ object: 'bucket', start_time: 1767225600, end_time: 1767312000, results: [
    { object: 'organization.usage.completions.result', model: 'gpt-4.1', input_tokens: 60000, input_cached_tokens: 10000, output_tokens: 30000, num_model_requests: 100 },
  ] }] };
  const recs = flattenUsageExport(page);
  assert.equal(recs[0].requests, 100);
  const r = estimate(recs);
  const per = 0.31 / 300;
  // prefill 50,000 uncached; allowance 100 x 500 = 50,000, so nothing extra; cached 10,000.
  close(r.totals.energyWh.central, 30000 * per + 10000 * 0.2 * per * 0.1);
  assert.equal(r.totals.calls, 100);
  close(r.medianCallWh, r.totals.energyWh.central / 100);
  assert.equal(r.period.from, '2026-01-01');
});

test('Anthropic usage report: no request count, so no allowance and a warning', () => {
  const report = { data: [{ starting_at: '2026-03-01T00:00:00Z', ending_at: '2026-03-02T00:00:00Z', results: [
    { model: 'claude-sonnet-4-5', uncached_input_tokens: 2000, cache_read_input_tokens: 5000, cache_creation: { ephemeral_5m_input_tokens: 1000, ephemeral_1h_input_tokens: 0 }, output_tokens: 600, inference_geo: 'us', workspace_id: 'wrkspc_1' },
  ] }], has_more: false };
  const r = estimate(flattenUsageExport(report));
  const per = 0.31 / 300;
  close(r.totals.energyWh.central, 600 * per + 3000 * 0.2 * per + 5000 * 0.2 * per * 0.1);
  assert.equal(r.totals.rowsWithoutCallCount, 1);
  assert.equal(r.byModel[0].whPerCall, undefined);
  assert.equal(r.grids[0].area, 'USA');
  assert.ok(r.warnings.some((w) => /no request count/.test(w)));
  assert.equal(r.byFeature[0].key, 'wrkspc_1');
});

test('unknown models: counted as frontier with a warning, or excluded', () => {
  const recs = [{ model: 'mystery-9000', input_tokens: 500, output_tokens: 300 }];
  const a = estimate(recs);
  close(a.totals.energyWh.central, 0.31);
  assert.ok(a.warnings.some((w) => /mystery-9000/.test(w)));
  const b = estimate(recs, { unknown: 'exclude' });
  assert.equal(b.totals.calls, 0);
  assert.deepEqual(b.excludedModels, { 'mystery-9000': 1 });
});

test('spend-based cross-check compares like with like', () => {
  const recs = [
    { model: 'openrouter-x', provider: 'openrouter', usage: { prompt_tokens: 500, completion_tokens: 300, cost: 10 } },
    { model: 'gpt-5', input_tokens: 500, output_tokens: 300 },
  ];
  const r = estimate(recs, { grid: 400 });
  close(r.spendBased.kgCO2e, 10 * 0.093);
  close(r.spendBased.coverage, 0.5);
  close(r.spendBased.activityBasedG, 0.31 * 400 / 1000);
  assert.ok(r.warnings.some((w) => /Spend is known for 50%/.test(w)));
  const priced = estimate([{ model: 'm', input_tokens: 1e6, output_tokens: 1e6 }], { prices: { m: { input: 1, output: 2 } } });
  close(priced.totals.costUsd, 3);
});

test('long prompts are flagged', () => {
  const r = estimate([{ model: 'gpt-5', input_tokens: 120000, output_tokens: 200 }]);
  assert.equal(r.longContext.calls, 1);
  assert.ok(r.warnings.some((w) => /32,000/.test(w)));
});

test('self-hosting changes the scope label', () => {
  const r = estimate([{ model: 'llama-3.1-8b', input_tokens: 100, output_tokens: 100 }], { hosting: 'self' });
  assert.match(r.scope.label, /Scope 2/);
});

test('text, Markdown and CSV reports', () => {
  const recs = [
    { model: 'gpt-5', input_tokens: 500, output_tokens: 300, ts: '2026-01-10', feature: 'chat' },
    { model: 'llama-3.1-70b', input_tokens: 500, output_tokens: 300, ts: '2026-02-11' },
  ];
  const r = estimate(recs, { grid: 'IRL' });
  const txt = formatText(r);
  assert.match(txt, /Scope 3, Category 1/);
  assert.match(txt, /IRL \d+/);
  assert.match(txt, /Your median call/);
  const md = formatMarkdown(r);
  assert.match(md, /### Method and boundary/);
  assert.match(md, /Excluded:\*\* model training/);
  assert.match(md, /arxiv\.org\/abs\/2509\.20241/);
  const csv = formatCsv(r).split('\n');
  assert.equal(csv.length, 3);
  assert.match(csv[0], /^period,model,provider/);
  assert.match(csv[1], /^2026-01,gpt-5,openai/);
  assert.equal(formatCsv(r, { monthly: false }).split('\n').length, 3);
  assert.match(formatText(estimate([])), /No usage records/);
});

test('CSV parsing and file loading', async () => {
  const rows = parseCsv('model,input_tokens,output_tokens,feature\r\n"gpt-5",10,5,"a, ""b"""\n\nllama-3.1-8b,20,1,\n');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].feature, 'a, "b"');
  assert.equal(rows[1].feature, undefined);
  const dir = mkdtempSync(join(tmpdir(), 'acr-'));
  const pretty = join(dir, 'usage.json');
  writeFileSync(pretty, JSON.stringify({ data: [{ start_time: 1767225600, results: [{ object: 'organization.usage.completions.result', model: 'gpt-5', input_tokens: 10, output_tokens: 5, num_model_requests: 1 }] }] }, null, 2));
  assert.equal((await loadRecords(pretty)).length, 1);
  const lines = join(dir, 'usage.jsonl');
  writeFileSync(lines, '{"model":"gpt-5","input_tokens":1,"output_tokens":1}\n\n{"model":"o3","input_tokens":1,"output_tokens":1}\n');
  assert.equal((await loadRecords(lines)).length, 2);
  writeFileSync(lines, '{"model":"gpt-5"}\nnot json\n');
  await assert.rejects(loadRecords(lines), /line 2/);
  assert.equal((await loadRecords(join(here, '..', 'examples', 'usage.example.jsonl'))).length, 8);
});

test('CLI prints a report and writes files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'acr-cli-'));
  const bin = join(here, '..', 'bin', 'ai-carbon-report.js');
  const ex = join(here, '..', 'examples');
  const out = execFileSync(process.execPath, [bin, join(ex, 'usage.example.jsonl'), '--config', join(ex, 'carbon.config.example.json'), '--year', '2026', '--md', join(dir, 'r.md'), '--csv', join(dir, 'r.csv')], { encoding: 'utf8' });
  assert.match(out, /AI carbon report/);
  assert.match(out, /Period: 2026-01-01 to 2026-12-31/);
  const json = JSON.parse(execFileSync(process.execPath, [bin, join(ex, 'usage.example.jsonl'), '--grid', 'DEU', '--json'], { encoding: 'utf8' }));
  assert.equal(json.totals.calls, 8);
  assert.throws(() => execFileSync(process.execPath, [bin, join(ex, 'usage.example.jsonl'), '--grid', 'Narnia'], { stdio: 'pipe' }));
});

test('works on llm-cost-shield onCall events', async () => {
  const { createCostShield } = await import('llm-cost-shield');
  const events = [];
  const shield = createCostShield({ prices: { 'gpt-5': { input: 1, output: 2 } }, onCall: (e) => events.push(e), cacheTtlMs: 60000 });
  const call = async () => ({ model: 'gpt-5', usage: { prompt_tokens: 500, completion_tokens: 300 } });
  await shield.run({ model: 'gpt-5', request: { messages: [{ role: 'user', content: 'hi' }] } }, call);
  await shield.run({ model: 'gpt-5', request: { messages: [{ role: 'user', content: 'hi' }] } }, call);
  assert.equal(events.length, 2);
  const e = estimateCall(events[0]);
  close(e.energyWh.central, 0.31);
  assert.equal(estimateCall({ ...events[0], cached: true }), null);
  const r = estimate(events);
  assert.equal(r.totals.calls, events.filter((x) => !x.cached).length);
});
