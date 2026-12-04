import { SOURCES, ASSUMED_PUE, CALIBRATION_PROMPT, INPUT_RATIO, CACHED_INPUT_FACTOR, BAND } from './factors.js';

const sig = (x, d = 3) => {
  if (x === 0) return '0';
  const a = Math.abs(x);
  if (a >= 1000) return Math.round(x).toLocaleString('en-US');
  return Number(x.toPrecision(d)).toString();
};
const unit = (x, steps) => {
  for (const [div, u] of steps) if (Math.abs(x) >= div) return `${sig(x / div)} ${u}`;
  const [div, u] = steps[steps.length - 1];
  return `${sig(x / div)} ${u}`;
};
export const fmtWh = (wh) => unit(wh, [[1e6, 'MWh'], [1e3, 'kWh'], [1, 'Wh'], [1e-3, 'mWh']]);
export const fmtG = (g) => unit(g, [[1e6, 't CO2e'], [1e3, 'kg CO2e'], [1, 'g CO2e'], [1e-3, 'mg CO2e']]);
export const fmtMl = (ml) => unit(ml, [[1e6, 'm3'], [1e3, 'L'], [1, 'mL']]);
const range = (r, f) => `${f(r.central)} (${f(r.low)} to ${f(r.high)})`;
const pct = (x) => `${Math.round(x * 100)}%`;
const usd = (x) => `$${x >= 100 ? Math.round(x).toLocaleString('en-US') : x >= 0.01 || x === 0 ? x.toFixed(2) : x.toPrecision(2)}`;
const tok = (n) => (n >= 1e9 ? `${sig(n / 1e9)}B` : n >= 1e6 ? `${sig(n / 1e6)}M` : n >= 1e3 ? `${sig(n / 1e3)}k` : String(n));

const QUALITY = { 'supplier-specific': 'supplier figures', 'average-data': 'published model size', proxy: 'size class (model size not published)' };

function context(r) {
  if (r.medianCallWh === undefined) return [];
  return [`Your median call: ${fmtWh(r.medianCallWh)}. Published figures for comparison (different boundaries, not used in the estimate):`,
    ...r.disclosures.filter((d) => d.wh).map((d) => `  ${d.who}: ${d.wh} Wh`)];
}

export function formatText(r) {
  const t = r.totals;
  const L = [];
  L.push('AI carbon report');
  L.push(`Period: ${r.period.from || '?'} to ${r.period.to || '?'}    Scope: ${r.scope.label}`);
  L.push(`Grid: ${r.grids.map((g) => `${g.area} ${sig(g.gPerKwh)} g/kWh`).join(', ') || 'n/a'}`);
  L.push('');
  if (!t.rowsWithoutCallCount && !t.calls) { L.push('No usage records with token counts were found.'); return L.join('\n'); }
  L.push(`Energy:     ${range(t.energyWh, fmtWh)}`);
  L.push(`Emissions:  ${range(t.co2g, fmtG)}  location-based`);
  if (t.co2gMarket !== undefined) L.push(`            ${fmtG(t.co2gMarket)}  market-based (supplier factor)`);
  L.push(`Water:      ${fmtMl(t.waterMl)}  on-site cooling`);
  L.push(`Calls:      ${t.calls.toLocaleString('en-US')}${t.rowsWithoutCallCount ? ` (+${t.rowsWithoutCallCount} rows without a call count)` : ''}    Tokens: ${tok(t.prefillTokens)} input, ${tok(t.cachedTokens)} cached, ${tok(t.outputTokens)} output${t.reasoningTokens ? ` (${tok(t.reasoningTokens)} reasoning)` : ''}`);
  if (t.costUsd !== undefined) L.push(`Spend:      ${usd(t.costUsd)}${t.costCoverage < 1 ? ` (${pct(t.costCoverage)} of rows priced)` : ''}`);
  L.push('');
  L.push('By model (central estimate):');
  const name = (k) => (k.length > 34 ? `${k.slice(0, 33)}…` : k).padEnd(34);
  const calls = (n) => `${n.toLocaleString('en-US').padStart(9)} call${n === 1 ? ' ' : 's'}`;
  for (const m of r.byModel) {
    L.push(`  ${name(m.key)} ${fmtWh(m.energyWh.central).padStart(11)} ${fmtG(m.co2g.central).padStart(14)} ${calls(m.calls)}  ${m.whPerCall !== undefined ? `${fmtWh(m.whPerCall)}/call` : ''}`);
    L.push(`    ${m.label}${m.note ? `, ${m.note}` : ''}`);
  }
  if (r.byFeature.length) {
    L.push('');
    L.push('By feature:');
    for (const f of r.byFeature.slice(0, 10)) L.push(`  ${name(f.key)} ${fmtWh(f.energyWh.central).padStart(11)} ${fmtG(f.co2g.central).padStart(14)}  ${pct(f.energyWh.central / (t.energyWh.central || 1))}`);
  }
  if (r.byMonth.length > 1) {
    L.push('');
    L.push('By month:');
    for (const m of r.byMonth) L.push(`  ${m.key}  ${fmtWh(m.energyWh.central).padStart(11)} ${fmtG(m.co2g.central).padStart(14)}`);
  }
  L.push('');
  L.push('Where the energy goes:');
  L.push(`  Generating output: ${pct(r.split.outputShare)}${r.split.reasoningShare ? ` (reasoning tokens alone ${pct(r.split.reasoningShare)})` : ''}`);
  L.push(`  Reading input:     ${pct(r.split.inputShare)}`);
  if (r.split.cachedSavedWh > 0) L.push(`  Prompt caching saved about ${fmtWh(r.split.cachedSavedWh)}.`);
  if (r.longContext.calls) L.push(`  ${r.longContext.calls} call(s) with prompts over 32k tokens: ${pct(r.longContext.share)} of the energy.`);
  L.push('');
  L.push('Data quality (share of energy):');
  for (const [k, v] of Object.entries(r.dataQuality)) if (v > 0) L.push(`  ${pct(v).padStart(4)} ${QUALITY[k]}`);
  const c = context(r);
  if (c.length) { L.push(''); L.push(...c); }
  if (r.spendBased) {
    L.push('');
    const sb = r.spendBased;
    L.push(`Spend-based cross-check${sb.coverage < 1 ? ` (priced rows only, ${pct(sb.coverage)})` : ''}: ${fmtG(sb.kgCO2e * 1000)} with the US EPA factor of ${sb.factor.value} ${sb.factor.unit}, against ${fmtG(sb.activityBasedG)} activity-based for the same rows.`);
    const ratio = (sb.kgCO2e * 1000) / (sb.activityBasedG || 1);
    if (sb.activityBasedG && ratio > 1.5) L.push(`  That is ${sig(ratio, 2)}x the activity-based estimate. Spend-based factors average all hosting services; the activity-based figure is more specific to your usage.`);
  }
  if (r.warnings.length) { L.push(''); L.push('Notes:'); for (const w of r.warnings) L.push(`  - ${w}`); }
  L.push('');
  L.push('Estimates from published measurements, not metered data. Ranges reflect the spread in those measurements. See METHODOLOGY.md.');
  return L.join('\n');
}

function table(rows, head, left = 1) {
  return [`| ${head.join(' | ')} |`, `|${head.map((h, i) => (i >= left ? '---:' : '---')).join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
}

/** Markdown section you can paste into a sustainability report or an appendix. */
export function formatMarkdown(r) {
  const t = r.totals;
  const md = [];
  md.push('## Energy, emissions and water from AI model use');
  md.push('');
  md.push(`Reporting period: ${r.period.from || 'not stated'} to ${r.period.to || 'not stated'}. Classification: ${r.scope.label}. ${r.scope.note}`);
  md.push('');
  md.push(table([
    ['Energy', fmtWh(t.energyWh.central), `${fmtWh(t.energyWh.low)} to ${fmtWh(t.energyWh.high)}`],
    ['GHG emissions, location-based', fmtG(t.co2g.central), `${fmtG(t.co2g.low)} to ${fmtG(t.co2g.high)}`],
    ...(t.co2gMarket !== undefined ? [['GHG emissions, market-based (supplier factor)', fmtG(t.co2gMarket), '']] : []),
    ['Water, on-site cooling', fmtMl(t.waterMl), ''],
    ['Model calls', t.calls.toLocaleString('en-US') + (t.rowsWithoutCallCount ? ` + ${t.rowsWithoutCallCount} aggregated rows` : ''), ''],
  ], ['Metric', 'Estimate', 'Range']));
  md.push('');
  md.push('### By model');
  md.push('');
  md.push(table(r.byModel.map((m) => [m.key, m.label, m.calls.toLocaleString('en-US'), fmtWh(m.energyWh.central), fmtG(m.co2g.central), fmtMl(m.waterMl)]), ['Model', 'Basis', 'Calls', 'Energy', 'CO2e', 'Water'], 2));
  if (r.byFeature.length) {
    md.push('');
    md.push('### By feature');
    md.push('');
    md.push(table(r.byFeature.map((f) => [f.key, f.calls.toLocaleString('en-US'), fmtWh(f.energyWh.central), fmtG(f.co2g.central)]), ['Feature', 'Calls', 'Energy', 'CO2e']));
  }
  if (r.byMonth.length > 1) {
    md.push('');
    md.push('### By month');
    md.push('');
    md.push(table(r.byMonth.map((m) => [m.key, fmtWh(m.energyWh.central), fmtG(m.co2g.central)]), ['Month', 'Energy', 'CO2e']));
  }
  md.push('');
  md.push('### Method and boundary');
  md.push('');
  md.push(`- **Method:** activity-based estimate from token counts (GHG Protocol Scope 3 average-data method, or supplier-specific where the provider gave figures). Share of energy by data type: ${Object.entries(r.dataQuality).filter(([, v]) => v > 0).map(([k, v]) => `${pct(v)} ${QUALITY[k]}`).join(', ')}.`);
  md.push(`- **Energy per token:** full data-centre energy per output token from Oviedo et al. (2026), Joule: a straight line through their Llama 3.1 70B and 405B medians by active parameters, or their frontier-model median for models whose size is not published. Input tokens beyond the ${CALIBRATION_PROMPT}-token calibration prompt count as ${INPUT_RATIO.central} of an output token; cached input as ${CACHED_INPUT_FACTOR} of an input token. The range uses the interquartile spread reported by Oviedo et al. (${sig(BAND.low, 2)}x to ${sig(BAND.high, 2)}x).`);
  md.push(`- **Emissions:** energy times location-based grid intensity (${r.grids.map((g) => `${g.area} ${sig(g.gPerKwh)} gCO2e/kWh`).join('; ')}, Ember yearly averages via CO2.js).${t.co2gMarket !== undefined ? ' The market-based figure uses the supplier factor you supplied.' : ''}`);
  md.push(`- **Water:** IT energy (total divided by an assumed PUE of ${ASSUMED_PUE}) times the provider's published on-site water use effectiveness.`);
  md.push('- **Included:** electricity to run the model for your requests in the provider data centre, including servers, idle capacity, networking inside the data centre and cooling.');
  md.push('- **Excluded:** model training, manufacturing of hardware (embodied emissions), data transfer over the internet, end-user devices, off-site water used to generate electricity, image, audio and video generation.');
  if (r.spendBased) md.push(`- **Cross-check:** the spend-based method (US EPA Supply Chain GHG Emission Factors v1.3, NAICS 518210, ${r.spendBased.factor.value} ${r.spendBased.factor.unit}) gives ${fmtG(r.spendBased.kgCO2e * 1000)} for the ${r.spendBased.coverage < 1 ? `${pct(r.spendBased.coverage)} of rows with a known price` : 'same usage'}, against ${fmtG(r.spendBased.activityBasedG)} activity-based.`);
  if (r.warnings.length) { md.push(''); md.push('### Limitations'); md.push(''); for (const w of r.warnings) md.push(`- ${w}`); }
  md.push('');
  md.push('### Sources');
  md.push('');
  for (const s of Object.values(SOURCES)) md.push(`- ${s.cite}. ${s.url}`);
  md.push('');
  md.push('_Generated with [ai-carbon-report](https://www.ahmadzia.com/tools/ai-carbon-report)._');
  return md.join('\n');
}

const csvCell = (v) => (v === undefined || v === null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

/** One row per model (and per month when dates are known), in kWh, kg CO2e and litres, for carbon accounting tools. */
export function formatCsv(r, { monthly = true } = {}) {
  const rowsByMonth = monthly && r.byMonthModel?.length ? r.byMonthModel : null;
  const head = ['period', 'model', 'provider', 'basis', 'data_quality', 'calls', 'input_tokens', 'cached_tokens', 'output_tokens', 'energy_kwh', 'energy_kwh_low', 'energy_kwh_high', 'co2e_kg_location', 'co2e_kg_location_low', 'co2e_kg_location_high', 'co2e_kg_market', 'water_l', 'spend_usd', 'scope'];
  const rows = (rowsByMonth?.map((m) => ({ period: m.month, ...m, key: m.model })) || r.byModel.map((m) => ({ period: `${r.period.from || ''}/${r.period.to || ''}`, ...m }))).map((m) => [
    m.period, m.key, m.provider, m.label, m.quality, m.calls, m.prefillTokens, m.cachedTokens, m.outputTokens,
    m.energyWh.central / 1000, m.energyWh.low / 1000, m.energyWh.high / 1000,
    m.co2g.central / 1000, m.co2g.low / 1000, m.co2g.high / 1000, m.co2gMarket !== undefined ? m.co2gMarket / 1000 : '',
    m.waterMl / 1000, m.costUsd !== undefined ? m.costUsd : '', r.scope.label,
  ].map((v) => (typeof v === 'number' ? Number(v.toPrecision(6)) : v)));
  return [head, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
}
