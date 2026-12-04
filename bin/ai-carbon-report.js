#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { loadRecords, estimate, formatText, formatMarkdown, formatCsv } from '../src/index.js';

const HELP = `ai-carbon-report - energy, carbon and water of your LLM API use, ready for a sustainability report

Usage:
  npx ai-carbon-report usage.jsonl --grid USA
  npx ai-carbon-report openai-usage.json anthropic-usage.json --year 2026 --md ai-carbon.md --csv ai-carbon.csv

Input (any mix):
  - Your own call logs: JSON Lines, JSON or CSV with model, input_tokens, output_tokens and optional
    cached_tokens, ts, feature, region, provider (prompt_tokens / completion_tokens work too)
  - Raw API responses or usage objects from OpenAI, Anthropic, Gemini, Bedrock, OpenRouter, Vercel AI SDK
  - OpenAI Usage API export (organization/usage/completions, group_by=model)
  - Anthropic usage report (organizations/usage_report/messages, group_by=model)

Options:
  --grid <where>        Where the provider runs the model: ISO country code (USA, IRL, DEU), cloud
                        region (us-east-1, europe-west4, swedencentral) or g/kWh. Default: world average
  --config <file>       Per-provider grid, market-based factor and water, and per-model sizes or supplier
                        figures (see examples/carbon.config.example.json)
  --prices <file>       llm-cost-shield price table, for spend and a spend-based cross-check
  --from <YYYY-MM-DD>   Start of the reporting period
  --to <YYYY-MM-DD>     End of the reporting period
  --year <YYYY>         Same as --from YYYY-01-01 --to YYYY-12-31
  --hosting self        You run the models on your own servers (Scope 2). Default: API (Scope 3 cat. 1)
  --unknown exclude     Leave out model names it does not recognise (default: count them as frontier-size)
  --json                Print JSON
  --md <file>           Save a Markdown section for your report, with method, boundary and sources
  --csv <file>          Save rows per month and model (kWh, kg CO2e, litres) for carbon accounting tools
  -h, --help`;

const args = process.argv.slice(2);
if (!args.length || args.includes('-h') || args.includes('--help')) { console.log(HELP); process.exit(args.length ? 0 : 1); }
const VALUE = new Set(['--grid', '--config', '--prices', '--from', '--to', '--year', '--hosting', '--unknown', '--md', '--csv']);
const val = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : undefined; };
const files = args.filter((a, i) => !a.startsWith('--') && !VALUE.has(args[i - 1]));
const date = (d, f) => { if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) { console.error(`${f} needs YYYY-MM-DD`); process.exit(2); } return d; };

let opts = {};
let records = [];
try {
  if (val('--config')) opts = JSON.parse(await readFile(val('--config'), 'utf8'));
  if (val('--prices')) opts.prices = JSON.parse(await readFile(val('--prices'), 'utf8'));
  for (const f of files) records.push(...(await loadRecords(f)));
} catch (e) {
  console.error(`Could not read input: ${e.message}`);
  process.exit(2);
}
if (!files.length) { console.error('Give at least one usage file.'); process.exit(2); }
if (val('--grid')) opts.grid = val('--grid');
const year = val('--year');
if (year && !/^\d{4}$/.test(year)) { console.error('--year needs YYYY'); process.exit(2); }
opts.from = date(val('--from'), '--from') || (year && `${year}-01-01`) || opts.from;
opts.to = date(val('--to'), '--to') || (year && `${year}-12-31`) || opts.to;
if (val('--hosting')) opts.hosting = val('--hosting');
if (val('--unknown')) opts.unknown = val('--unknown');

let res;
try {
  res = estimate(records, opts);
} catch (e) {
  console.error(e.message);
  process.exit(2);
}
if (args.includes('--json')) console.log(JSON.stringify(res, null, 2));
else console.log(formatText(res));
if (val('--md')) await writeFile(val('--md'), formatMarkdown(res));
if (val('--csv')) await writeFile(val('--csv'), formatCsv(res));
