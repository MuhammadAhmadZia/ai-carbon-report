# ai-carbon-report

<!-- badges -->
[![npm](https://img.shields.io/npm/v/ai-carbon-report?color=3a7a4e&label=npm)](https://www.npmjs.com/package/ai-carbon-report) [![CI](https://github.com/MuhammadAhmadZia/ai-carbon-report/actions/workflows/ci.yml/badge.svg)](https://github.com/MuhammadAhmadZia/ai-carbon-report/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-0d2018)](LICENSE) [![Agent skill](https://img.shields.io/badge/agent%20skill-ai--carbon--report-c5dfc9)](skills/ai-carbon-report/SKILL.md) [![Guide](https://img.shields.io/badge/guide-ahmadzia.com-3a7a4e)](https://www.ahmadzia.com/tools/ai-carbon-report)

**Find out the energy, carbon and water footprint of your AI features, in a form you can put in a sustainability report.** Point it at your LLM usage logs or your provider's usage export. It gives totals per model, feature and month, with a low-to-high range, the GHG Protocol scope and category, the share of the figure that rests on supplier data, and a source for every factor.

```bash
npx ai-carbon-report usage.jsonl --grid USA --md ai-carbon.md --csv ai-carbon.csv
```

```
AI carbon report
Period: 2026-10-03 to 2026-11-09    Scope: Scope 3, Category 1 (purchased goods and services)
Grid: USA 384 g/kWh

Energy:     9.79 Wh (4.31 Wh to 22.6 Wh)
Emissions:  3.76 g CO2e (1.65 g CO2e to 8.66 g CO2e)  location-based
Water:      4.15 mL  on-site cooling
Calls:      8    Tokens: 104k input, 13k cached, 8.52k output (5.9k reasoning)

By model (central estimate):
  o3                                     5.93 Wh    2.27 g CO2e         1 call   5.93 Wh/call
    frontier (>200B-class), size not published
  gemini-2.5-flash                       2.32 Wh    888 mg CO2e         1 call   2.32 Wh/call
  ...

Where the energy goes:
  Generating output: 70% (reasoning tokens alone 53%)
  Reading input:     30%
  Prompt caching saved about 2.29 Wh.
```

(Trimmed output from the sample file in `examples/`, which has only eight calls.)

## Why

Customers, investors and large buyers now ask suppliers about the footprint of their AI use, and AI calls are a growing line in many companies' purchased services. Most teams either leave AI out, or multiply their AI bill by an average "per dollar" factor that knows nothing about which model they used. This tool works from what actually drives the energy: how many tokens each model read and wrote.

It is built on the most recent measured figures (Oviedo et al. 2026 in *Joule*, for production serving on H100s, with Google's and others' published numbers as checks) and it is open about its limits: every result has a range, the report says which part rests on a known model size and which on a size class, and [METHODOLOGY.md](METHODOLOGY.md) shows each derivation.

## What it reads

Any mix of:

- **Your own call logs** as JSON Lines, JSON or CSV with `model`, `input_tokens`, `output_tokens` and, if you have them, `cached_tokens`, `ts`, `feature`, `region`, `provider`. `prompt_tokens` and `completion_tokens` work too.
- **Raw API responses** or usage objects from OpenAI (Chat Completions and Responses), Anthropic, Google Gemini, Amazon Bedrock, OpenRouter and the Vercel AI SDK, including cache and reasoning tokens.
- **The OpenAI Usage API export** (`/v1/organization/usage/completions` with `group_by=model`). Its request counts are used.
- **The Anthropic usage report** (`/v1/organizations/usage_report/messages` with `group_by=model`). `inference_geo: us` sets the grid to the US.
- **[llm-cost-shield](https://www.ahmadzia.com/tools/llm-cost-shield) events**, so you can log as you go (below).

## What you get

- Energy (Wh to MWh), location-based emissions (g to t CO2e) and on-site water, each with a central value and a range.
- Breakdowns by model, provider, feature and month.
- Where the energy goes: output, reasoning, input, and how much prompt caching saved.
- Data quality: the share of energy estimated from supplier figures, from a published model size, or from a size class.
- A spend-based cross-check (US EPA factor for data processing and hosting) for the same rows, when prices or costs are known.
- Your median call next to the per-prompt figures Google, OpenAI and the Joule study have published.
- `--md`: a section for your report with the method, boundary, limitations and sources written out.
- `--csv`: rows per month and model in kWh, kg CO2e and litres, ready for carbon accounting software.

## Options

```
--grid <where>        Country (USA, IRL, DEU, PAK), cloud region (us-east-1, europe-west4,
                      swedencentral) or g/kWh. Default: world average
--config <file>       Per-provider grid, market-based factor and water; per-model sizes or supplier figures
--prices <file>       llm-cost-shield price table, for spend and the spend-based cross-check
--from / --to         Reporting period (YYYY-MM-DD), or --year 2026
--hosting self        You run the models on your own servers (Scope 2)
--unknown exclude     Leave out unrecognised model names (default: count them as frontier-size)
--json, --md <file>, --csv <file>
```

Set the grid. Where the data centre is matters as much as which model you use: the same call is about ten times cleaner in Sweden than in the US average.

## Make it more accurate

Put what you know in a config file (`examples/carbon.config.example.json`):

```json
{
  "grid": "USA",
  "providers": {
    "google": { "grid": "us-central1" },
    "aws": { "wue": 0.12 }
  },
  "models": {
    "my-finetuned-llama": { "activeParamsB": 8 },
    "acme-internal-model": { "class": "mid" },
    "vendor-model": { "whPerOutputToken": 0.0006, "whPerInputToken": 0.00008, "source": "Vendor report 2026, table 4" }
  }
}
```

- A provider's own per-token figures (`whPerOutputToken`) make that model supplier-specific data, the best kind under the GHG Protocol.
- A known size (`activeParamsB`, plus `totalParamsB` for mixture-of-experts) replaces a size class.
- `marketGPerKwh` (per provider, in gCO2e/kWh, from the provider's own disclosure) gives a market-based figure. It is shown only when every provider in the period has one.

## Use it in code

```js
import { estimate, estimateCall, formatMarkdown } from 'ai-carbon-report';

const call = estimateCall(openaiResponse, { grid: 'IRL' });
console.log(call.energyWh.central, call.co2g.central, call.waterMl);

const report = estimate(records, { grid: 'USA', from: '2026-01-01', to: '2026-12-31' });
await writeFile('ai-carbon.md', formatMarkdown(report));
```

With llm-cost-shield, log every call and run the report each month:

```js
import { createCostShield } from 'llm-cost-shield';
import { appendFile } from 'node:fs/promises';

const shield = createCostShield({
  prices,
  onCall: (e) => appendFile('ai-usage.jsonl', JSON.stringify({ ts: Date.now(), ...e }) + '\n'),
});
```

```bash
npx ai-carbon-report ai-usage.jsonl --grid USA --year 2026 --md ai-carbon.md
```

Cache hits from llm-cost-shield are skipped, since no model ran.

## How it estimates (short version)

1. **Output tokens:** full data-centre energy per token from Oviedo et al. (2026), a line through their Llama 3.1 70B and 405B medians for models with a published size, or their frontier-model median (0.31 Wh for a 300-token answer) for closed models. Mini, Haiku and Flash models use the 70B figure.
2. **Input tokens** cost 0.2 of an output token beyond the 500-token prompt already in the calibration; cache reads cost a tenth of that.
3. **Range:** the interquartile spread Oviedo et al. report (0.52x to 1.94x).
4. **Emissions:** energy times the grid's average intensity (Ember data via CO2.js). **Water:** IT energy times the provider's published water use effectiveness.

Checks against independent estimates (full table in METHODOLOGY.md): Mixtral 8x22B is predicted within 4% without being used to fit; a GPT-4o-size call with a 10,000-token prompt comes out at 2.48 Wh against Epoch AI's 2.4 Wh.

## Limits

- These are estimates from published measurements, not your provider's metered data. Report them with the range and the method note the `--md` output gives you.
- Closed models (GPT, Claude, Gemini) do not publish their size, so they get a size class. That is the weakest part; supplier figures fix it.
- Training, hardware manufacturing, internet transfer and user devices are outside the boundary. Image and video generation are not covered.
- Very long prompts (over 32,000 tokens) are flagged as a lower bound.
- Batch and flex tiers are not discounted, although they usually use less energy per token.

## Which reporting rules this helps with

- **GHG Protocol:** API use is Scope 3, Category 1 (purchased goods and services). The report labels the method (average-data or supplier-specific) and the share of each, which the Scope 3 Standard asks you to disclose.
- **EU CSRD and ESRS E1:** gross Scope 3 emissions by category. Companies with up to 1,000 employees that answer customers through the EU Voluntary Standard can add Scope 3 as an optional disclosure next to B3.
- **Customer questionnaires** (CDP supply chain, EcoVadis, large buyers' supplier surveys) that ask for the footprint of digital services.

## SDG alignment

This tool supports **SDG target 12.6** (encourage companies, especially large and transnational companies, to adopt sustainable practices and integrate sustainability information into their reporting cycle): it turns AI usage, a fast-growing and mostly unreported source of emissions, into reportable figures with a documented method. It also supports **target 7.3** (double the global rate of improvement in energy efficiency) by showing where AI energy goes, so teams can cut reasoning tokens, shorten prompts, cache more and move work to smaller models, and **target 9.4** (upgrade infrastructure for resource efficiency and clean technology) by making the grid and data-centre location visible in the result.

## Related tools

- [llm-cost-shield](https://www.ahmadzia.com/tools/llm-cost-shield): budgets, caching and cost analysis for the same logs.
- [greeninfer](https://www.ahmadzia.com/tools/greeninfer): measure the energy of models you run yourself.
- [green-site-audit](https://www.ahmadzia.com/tools/green-site-audit): carbon per page view of your website.

## About

Built by [Ahmad Zia](https://www.ahmadzia.com), an AI and e-commerce consultant and green-AI researcher working on the energy cost of model inference. MIT licensed. Factor sources keep their own licences (Ember data CC BY-SA 4.0).

<!-- ahmadzia-links -->
## Guide, help and author

- **Full guide with examples and FAQs:** [www.ahmadzia.com/tools/ai-carbon-report](https://www.ahmadzia.com/tools/ai-carbon-report)
- **Background reading:** [How much energy does an AI query use?](https://www.ahmadzia.com/blog/ai-energy-consumption-per-query)
- **All 30 free tools and agent skills:** [ahmadzia.com/tools](https://www.ahmadzia.com/tools) · [ahmadzia.com/skills](https://www.ahmadzia.com/skills)
- **Want it set up, fixed or tuned for your store?** [Book a free call](https://www.ahmadzia.com/contact)

Built by **[Ahmad Zia](https://www.ahmadzia.com)** (Muhammad Ahmad Zia), an AI consultant for ecommerce since 2020 and green AI researcher at the University of Lahore. [Research](https://www.ahmadzia.com/research) · [Google Scholar](https://scholar.google.com/citations?user=sqjdX2EAAAAJ&hl=en) · [ORCID](https://orcid.org/0000-0002-3208-6246) · [LinkedIn](https://www.linkedin.com/in/muhammad-ahmadzia/) · [GitHub](https://github.com/MuhammadAhmadZia)
<!-- /ahmadzia-links -->

## More compliance and sustainability tools

- [dpp-readiness](https://github.com/MuhammadAhmadZia/dpp-readiness): Is your store ready for EU digital product passports and GPSR?
- [green-claims-check](https://github.com/MuhammadAhmadZia/green-claims-check): Find greenwashing risks in your product pages before regulators do
- [returns-reducer](https://github.com/MuhammadAhmadZia/returns-reducer): Find out why products come back and what to fix first
- [green-site-audit](https://github.com/MuhammadAhmadZia/green-site-audit): Measure the carbon footprint of a web page or online store
- [sdg-alignment](https://github.com/MuhammadAhmadZia/sdg-alignment): Map products, papers and grants to UN SDG targets, with evidence

All 30 tools and agent skills: [github.com/MuhammadAhmadZia](https://github.com/MuhammadAhmadZia) · [ahmadzia.com/tools](https://www.ahmadzia.com/tools)
