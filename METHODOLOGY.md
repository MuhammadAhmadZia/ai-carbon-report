# Methodology

This page explains every number `ai-carbon-report` uses, where it comes from, and how far to trust it. It is written so that an auditor, a sustainability lead or a reviewer can check each step.

## 1. What is being estimated

The electricity used in a provider's data centre to answer your model API calls, and the greenhouse gas emissions and cooling water that go with it.

- **Included:** accelerators (GPUs or TPUs), the host servers, idle capacity kept ready for traffic, networking inside the data centre, and facility overhead (PUE).
- **Excluded:** training the model, manufacturing the hardware (embodied emissions), sending data over the internet, your users' devices, water used off-site to generate the electricity, and image, audio or video generation.

The figures are estimates built from published measurements. They are not metered data from your provider.

## 2. Where it sits in a GHG inventory

| How you use the model | GHG Protocol | Notes |
|---|---|---|
| Through a provider's API (OpenAI, Anthropic, Google, Bedrock, Azure, OpenRouter) | Scope 3, Category 1: purchased goods and services | The default. |
| On your own servers or rented bare metal you control | Scope 2 (electricity) | Use `--hosting self`. Measure the electricity instead if you can (power meters, `nvidia-smi`, RAPL); estimates are a stop-gap. |

The GHG Protocol Scope 3 guidance lists four methods for Category 1: supplier-specific, hybrid, average-data and spend-based. This tool uses:

- **supplier-specific** when you enter a provider's own per-token figures in the config,
- **average-data** (activity data, here tokens, times secondary factors) for everything else,
- **spend-based** only as a cross-check (section 7).

The report states what share of the energy came from each data type, because the GHG Protocol asks companies to disclose the share calculated with supplier data.

For EU reporting: ESRS E1 covers gross Scope 1, 2 and 3 emissions, and the revised ESRS adopted by the Commission on 3 July 2026 give companies more flexibility on GHG reporting boundaries. Companies under the 1,000-employee threshold that use the Voluntary Standard (adopted the same day, in force since 24 September 2026) report Scope 1 and location-based Scope 2 in disclosure B3; Scope 3 there is optional and, if given, should follow the 15 GHG Protocol categories.

## 3. Energy per output token

Most of the energy of a chat-style call goes into generating output tokens, one after another.

The anchor is **Oviedo et al. (2026), "Energy use of AI inference: efficiency pathways and test-time compute", Joule 102430** (arXiv:2509.20241v2). They estimate full-node energy, including PUE, for production-style serving on 8x H100 at FP8, with a 500-token prompt and a median 300-token answer. Table 1 medians per query:

| Model | Active parameters | Wh per query | Wh per output token |
|---|---:|---:|---:|
| Mixtral 8x22B | 39B | 0.06 | 0.000200 |
| Llama 3.1 70B | 70B | 0.09 | 0.000300 |
| Llama 3.1 405B | 405B | 0.39 | 0.001300 |
| Frontier baseline (three models above 200B) | not published | 0.31 (IQR 0.16 to 0.60) | 0.001033 |

**Models with a published size** (open-weight models such as Llama, Qwen, Mistral, Gemma, DeepSeek, gpt-oss): a straight line through the two dense-model points, by active parameters `P` in billions:

```
Wh per output token = 0.0000910 + 0.00000299 x P
```

It predicts Mixtral 8x22B, which was not used to fit it, at 0.0622 Wh per query against 0.06 measured (+4%).

**Models without a published size** (GPT, Claude, Gemini, Grok and most hosted models) get a size class, each tied to a measurement:

| Class | Matches | Wh per output token | Anchor |
|---|---|---:|---|
| frontier | GPT-4o, GPT-4.1, GPT-5, o1, o3, Claude Sonnet and Opus, Gemini Pro, Grok | 0.001033 | Oviedo et al. frontier baseline |
| mid | names with mini, Haiku, Flash | 0.000300 | Oviedo et al. Llama 3.1 70B |
| small | nano, Flash-Lite | 0.000115 | the line above at 8B (extrapolated) |

The class is a proxy. Providers do not publish sizes, and a "mini" model may be bigger or smaller than 70B. If your provider gives you a per-token figure, or you know the size, put it in the config and the estimate moves to supplier-specific or average-data. Unknown model names are counted as frontier (the cautious choice) and listed in the report.

**Mixture-of-experts models** are estimated from active parameters. Oviedo et al. measured DeepSeek-R1 (37B active, 671B total) well above what its active size suggests, so for MoE models the high end of the range is raised to the estimate at total size.

**Reasoning tokens** ("thinking") are output tokens and count in full. The report shows their share.

## 4. Energy per input token

Reading the prompt (prefill) is done in parallel and is compute-bound, so each input token costs less than an output token. It is not free: a 20,000-token prompt can use more energy than the answer. EcoLogits, a widely used estimator, models output tokens only; this tool adds input.

Two lines of evidence put an input token at about a quarter of an output token or less:

1. **Physics for dense models.** 2 FLOP per parameter per token, H100 FP8 at 1,979 TFLOP/s dense, 40% utilisation, 1,275 W per GPU including its host (Oviedo et al.'s 10.2 kW 8-GPU node) and PUE 1.2: 0.25 of an output token for a 70B model and 0.33 for 405B.
2. **List prices.** Providers charge 1/8 to 1/4 as much for input as for output tokens.

The tool uses **0.2** (range 0.1 to 0.33).

Two corrections keep this consistent with the calibration:

- **Calibration prompt.** The anchor queries already include a 500-token prompt, so for calls that produce output, the first 500 input tokens are treated as already counted. Aggregated rows with a request count get 500 per request. Rows without a count (the Anthropic usage report has none) get no allowance, which errs high.
- **Cached input.** A cache hit skips prefill. What remains (keeping and moving the cache) is taken as 10% of a normal input token, matching the 90% discount most providers give on cache reads. This is an assumption; there is no published measurement. Cache writes count as normal input.

**Embedding models** only read input. Their sizes are rarely published; the tool assumes a 1B-parameter encoder and uses the prefill physics above (about 0.0000011 Wh per token).

**Long prompts.** Attention cost grows with the square of prompt length, which a per-token model cannot capture. Calls above 32,000 input tokens are flagged and should be read as a lower bound.

## 5. The range

Every result has a low, central and high value. The central value is the method above. The low and high values multiply it by the interquartile spread Oviedo et al. report for frontier models (0.16 and 0.60 around 0.31, so 0.52x and 1.94x; their 70B spread is almost the same), and use the low and high input ratios. Supplier figures are reported without a range.

Report the central value and show the range next to it, so readers can see the uncertainty.

## 6. Emissions and water

**Location-based emissions** = energy x average grid intensity of the country where the model runs. Intensities are Ember's yearly averages (CC BY-SA 4.0) as packaged in CO2.js 0.19 by the Green Web Foundation. Set the country or cloud region with `--grid` or per provider in the config; the default is the world average, which the report flags. Country averages hide large differences inside big countries (Virginia and Oregon, for example).

**Market-based emissions** are shown only when you give a supplier factor (gCO2e/kWh) for every provider you use. Providers that buy clean energy may publish one.

**Water** = IT energy (total energy divided by an assumed PUE of 1.2) x the provider's published on-site water use effectiveness (litres per kWh of IT energy):

| Provider | WUE (L/kWh) | Source |
|---|---:|---|
| AWS (Bedrock) | 0.12 | Amazon, 2025 |
| Microsoft Azure, OpenAI | 0.27 | Microsoft, FY2025 (OpenAI runs mainly on Azure; an assumption) |
| Google | 1.15 | Google fleet figure compiled by Amazon; Elsworth et al. (2025) give 0.26 mL per 0.24 Wh |
| Others, including Anthropic (AWS and Google) | 0.56 | Industry-average consumption WUE cited by Amazon |

## 7. Spend-based cross-check

If you pass `--prices` (or your logs carry a cost, as OpenRouter's do), the report also shows the spend-based result with the US EPA Supply Chain GHG Emission Factors v1.3 for NAICS 518210, Data Processing, Hosting and Related Services: **0.093 kg CO2e per 2022 US dollar**. It is compared with the activity-based figure for the same rows.

Spend-based factors average over all hosting services and do not know which model you used, so they often differ a lot from an activity-based estimate. The comparison helps you explain your choice of method. Adjust for inflation if you use it as your main method (the factor is in 2022 dollars).

## 8. Checks against other published figures

| Check | Published | This tool | Notes |
|---|---:|---:|---|
| Frontier model, 500-token prompt, 300-token answer | 0.31 Wh (Oviedo et al.) | 0.31 Wh | Calibration point |
| Mixtral 8x22B, same query | 0.06 Wh (Oviedo et al.) | 0.062 Wh | Not used to fit the line |
| GPT-4o-size model, 10,000-token prompt, 500-token answer | about 2.4 Wh (Epoch AI) | 2.48 Wh (0.77 to 7.3) | Epoch's estimate is independent and assumes low utilisation |
| Same, 100,000-token prompt | about 40 Wh (Epoch AI) | 21 Wh (5.6 to 67) | Flagged as long prompt; quadratic attention not modelled |
| Frontier model, 5,000-token reasoning answer | 3.91 Wh, IQR 2.15 to 7.05 (Oviedo et al.) | 5.2 Wh (2.7 to 10) | Within their range; per token slightly high for long answers |
| Llama 3.1 70B per output token | 0.00066 Wh (EcoLogits formulas, our calculation) | 0.00030 Wh | EcoLogits is about twice as high, near our high end |

Published per-prompt figures shown in the report for context, not used in the calculation: Google's median Gemini Apps text prompt 0.24 Wh, 0.03 gCO2e and 0.26 mL (Elsworth et al. 2025); OpenAI's average ChatGPT query 0.34 Wh and about 0.32 mL (Altman 2025); Mistral Large 2, 1.14 gCO2e and 45 mL for a 400-token answer on a life-cycle basis (Mistral AI with Carbone 4 and ADEME, 2025). They use different boundaries and unknown token counts, so they are only a sense check.

## 9. Known limits

- Hardware and software differ between providers and change fast. Oviedo et al. estimate that efficiency gains of 8 to 20 times are within reach; figures for 2026 may overstate 2027 use.
- Batch APIs, flex tiers and speculative decoding usually use less energy per token than interactive serving. The tool does not discount them.
- Size classes for closed models are the weakest link. Supplier figures replace them.
- Grid intensity is a yearly country average, not the hour and site where your request ran.
- Image, audio and video tokens are counted as ordinary tokens if they appear in the usage numbers; image and video generation are not covered.

## Sources

- Oviedo F. et al. (2026). Energy use of AI inference: efficiency pathways and test-time compute. Joule, 102430. https://arxiv.org/abs/2509.20241
- Elsworth C. et al. (2025). Measuring the environmental impact of delivering AI at Google scale. https://arxiv.org/abs/2508.15734
- You J. (2025). How much energy does ChatGPT use? Epoch AI. https://epoch.ai/gradient-updates/how-much-energy-does-chatgpt-use
- EcoLogits, LLM inference methodology (CC BY-SA 4.0). https://ecologits.ai/latest/methodology/llm_inference/
- Altman S. (2025). The Gentle Singularity. https://blog.samaltman.com/the-gentle-singularity
- Mistral AI (2025). Our contribution to a global environmental standard for AI. https://mistral.ai/news/our-contribution-to-a-global-environmental-standard-for-ai
- Ember, yearly electricity data, via CO2.js. https://ember-climate.org/data/data-explorer/
- Amazon (2026). Water stewardship. https://sustainability.aboutamazon.com/water
- Microsoft. Datacenter efficiency. https://datacenters.microsoft.com/sustainability/efficiency/
- US EPA (2024). Supply Chain Greenhouse Gas Emission Factors v1.3 by NAICS-6. https://catalog.data.gov/dataset/supply-chain-greenhouse-gas-emission-factors-v1-3-by-naics-6
- GHG Protocol (2013). Technical Guidance for Calculating Scope 3 Emissions. https://ghgprotocol.org/scope-3-calculation-guidance-2
- EFRAG (2026). Voluntary Standard, disclosure B3. https://knowledgehub.efrag.org/eng/interactive/voluntary-standard
