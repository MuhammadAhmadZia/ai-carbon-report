// Every number used in an estimate, with where it comes from. METHODOLOGY.md explains the derivations.

export const SOURCES = {
  oviedo2026: {
    cite: 'Oviedo F. et al. (2026). Energy use of AI inference: efficiency pathways and test-time compute. Joule, 102430. arXiv:2509.20241v2',
    url: 'https://arxiv.org/abs/2509.20241',
    usedFor: 'Energy per output token (full facility, PUE included), H100 FP8, 500-token prompts: Llama 3.1 70B 0.09 Wh, Llama 3.1 405B 0.39 Wh, Mixtral 8x22B 0.06 Wh, frontier >200B 0.31 Wh (IQR 0.16-0.60) per 300-token answer',
  },
  elsworth2025: {
    cite: 'Elsworth C. et al. (2025). Measuring the environmental impact of delivering AI at Google scale. arXiv:2508.15734',
    url: 'https://arxiv.org/abs/2508.15734',
    usedFor: 'Comparison only: median Gemini Apps text prompt 0.24 Wh, 0.03 gCO2e, 0.26 mL water (comprehensive boundary)',
  },
  altman2025: {
    cite: 'Altman S. (2025, June). The Gentle Singularity (blog). "The average query uses about 0.34 watt-hours"',
    url: 'https://blog.samaltman.com/the-gentle-singularity',
    usedFor: 'Comparison only: average ChatGPT query 0.34 Wh and about 0.000085 gallons (0.32 mL) of water (no method published)',
  },
  mistral2025: {
    cite: 'Mistral AI with Carbone 4 and ADEME (2025, July). Our contribution to a global environmental standard for AI',
    url: 'https://mistral.ai/news/our-contribution-to-a-global-environmental-standard-for-ai',
    usedFor: 'Comparison only: Le Chat 400-token answer with Mistral Large 2 = 1.14 gCO2e and 45 mL water (life cycle, marginal)',
  },
  ecologits: {
    cite: 'EcoLogits methodology for LLM inference (GenAI Impact, CC BY-SA 4.0)',
    url: 'https://ecologits.ai/latest/methodology/llm_inference/',
    usedFor: 'Cross-check of the per-token approach; it models output tokens only, which is why this tool adds input tokens',
  },
  epoch2025: {
    cite: 'You J. (2025). How much energy does ChatGPT use? Epoch AI, Gradient Updates',
    url: 'https://epoch.ai/gradient-updates/how-much-energy-does-chatgpt-use',
    usedFor: 'Evidence that long inputs dominate: about 2.4 Wh at 10k input tokens and about 40 Wh at 100k input tokens for a GPT-4o-sized model',
  },
  ember: {
    cite: 'Ember yearly electricity data, average grid carbon intensity by country (CC BY-SA 4.0), via CO2.js 0.19 by the Green Web Foundation',
    url: 'https://ember-climate.org/data/data-explorer/',
    usedFor: 'Location-based grid intensity (gCO2e/kWh) by country',
  },
  aws2026: {
    cite: 'Amazon (2026). Water stewardship: AWS global data center WUE 0.12 L/kWh in 2025; industry average consumption WUE 0.56 L/kWh (de Vries-Gao)',
    url: 'https://sustainability.aboutamazon.com/water',
    usedFor: 'On-site water use effectiveness for AWS and the industry-average default',
  },
  microsoft2025: {
    cite: 'Microsoft (2025). Environmental Sustainability Report: data center WUE 0.30 L/kWh (FY2024); 0.27 L/kWh reported for FY2025',
    url: 'https://datacenters.microsoft.com/sustainability/efficiency/',
    usedFor: 'On-site water use effectiveness for Azure (and OpenAI, which runs mainly on Azure)',
  },
  googleWater: {
    cite: 'Elsworth et al. (2025): 0.26 mL per 0.24 Wh median prompt, about 1.1 L/kWh; Google fleet WUE about 1.15 L/kWh as compiled by Amazon (2026)',
    url: 'https://arxiv.org/abs/2508.15734',
    usedFor: 'On-site water use effectiveness for Google Cloud and Gemini',
  },
  epaUseeio: {
    cite: 'US EPA (2024). Supply Chain Greenhouse Gas Emission Factors v1.3 by NAICS-6. NAICS 518210 Data Processing, Hosting, and Related Services: 0.093 kg CO2e per 2022 USD (purchaser price, with margins)',
    url: 'https://catalog.data.gov/dataset/supply-chain-greenhouse-gas-emission-factors-v1-3-by-naics-6',
    usedFor: 'Spend-based cross-check (GHG Protocol Scope 3 category 1 spend-based method)',
  },
  ghgScope3: {
    cite: 'GHG Protocol (2013). Technical Guidance for Calculating Scope 3 Emissions, Category 1: Purchased goods and services (supplier-specific, hybrid, average-data and spend-based methods)',
    url: 'https://ghgprotocol.org/scope-3-calculation-guidance-2',
    usedFor: 'Which scope and category the result belongs to, and the data-quality labels',
  },
};

// Output-token energy, Wh per token, full facility (accelerators, host, idle capacity, networking, PUE).
// Straight line through Oviedo et al. (2026) Table 1 medians for the two dense models, by active parameters
// (billions): Llama 3.1 70B 0.09 Wh / 300 tokens and Llama 3.1 405B 0.39 Wh / 300 tokens.
// It predicts Mixtral 8x22B (39B active) at 0.000207 Wh/token against 0.000200 measured.
const P1 = 70, E1 = 0.09 / 300;
const P2 = 405, E2 = 0.39 / 300;
export const OUT_SLOPE = (E2 - E1) / (P2 - P1); // Wh per token per billion active parameters
export const OUT_INTERCEPT = E1 - OUT_SLOPE * P1; // Wh per token
export const outputWhPerToken = (activeB) => OUT_INTERCEPT + OUT_SLOPE * activeB;

// Size classes for models whose parameter counts are not published. Each is tied to a measured anchor.
export const CLASSES = {
  frontier: { whOut: 0.31 / 300, label: 'frontier (>200B-class)', anchor: 'Oviedo et al. 2026: frontier baseline 0.31 Wh per 300-token answer' },
  mid: { whOut: 0.09 / 300, label: 'mid-size (70B-class)', anchor: 'Oviedo et al. 2026: Llama 3.1 70B 0.09 Wh per 300-token answer' },
  small: { whOut: outputWhPerToken(8), label: 'small (8B-class)', anchor: 'Line through Oviedo et al. 2026 dense models, at 8B (below the measured range)' },
};

// Prefill physics for a dense model of P billion parameters: 2 FLOP per parameter per token on an H100
// (1,979 TFLOP/s FP8 dense) at 40% utilisation, drawing 1,275 W per GPU with its host (Oviedo et al.'s
// 10.2 kW 8-GPU node) times PUE 1.2. Used for embedding models, which only read input.
export const prefillWhPerToken = (activeB, utilisation = 0.4) => ((2 * activeB * 1e9) / (1.979e15 * utilisation)) * (1275 * 1.2) / 3600;
// Embedding models: providers do not publish sizes; open ones range from 0.1B to about 8B. Assume 1B.
export const EMBEDDING = { whIn: prefillWhPerToken(1), label: 'embedding model (1B-class, assumed)', anchor: 'Prefill physics at 1B parameters' };

// Spread of the estimate: Oviedo et al. report an interquartile range of 0.16-0.60 Wh around a 0.31 Wh
// median for frontier models (0.05-0.17 around 0.09 for 70B). We use the same ratios for every call.
export const BAND = { low: 0.16 / 0.31, high: 0.60 / 0.31 };

// Input tokens. Prefill is compute-bound, so per token it costs less than decoding. Dense-model physics
// (2 FLOP per parameter, H100 FP8 1,979 TFLOP/s dense, 40% utilisation, 1,275 W per GPU with host and
// 1.2 PUE) gives 0.25 to 0.36 of an output token for 70B to 400B models; list prices put input at 1/8 to
// 1/4 of output. We use 0.2 (0.1 to 0.33).
export const INPUT_RATIO = { low: 0.1, central: 0.2, high: 0.33 };
// The calibration prompts were 500 tokens long, so the first 500 input tokens of a call that produces
// output are already inside the output-token figure. Only the input beyond that is added.
export const CALIBRATION_PROMPT = 500;
// Cache reads skip the prefill compute. Remaining cost (reading and moving the cache) is taken as 10% of
// a normal input token, in line with the 90% cache-read discount most providers give. An assumption.
export const CACHED_INPUT_FACTOR = 0.1;
// The linear input model underestimates very long prompts, where attention grows with the square of length.
export const LONG_CONTEXT = 32000;

// Facility overhead already inside the energy figures (Oviedo et al. sample PUE from 1.05 to 1.40).
export const ASSUMED_PUE = 1.2;

// On-site water use effectiveness, litres per kWh of IT energy.
export const WUE = {
  aws: { value: 0.12, source: 'aws2026' },
  azure: { value: 0.27, source: 'microsoft2025' },
  openai: { value: 0.27, source: 'microsoft2025', note: 'OpenAI runs mainly on Azure' },
  google: { value: 1.15, source: 'googleWater' },
  default: { value: 0.56, source: 'aws2026', note: 'industry-average consumption WUE' },
};

// Spend-based factor, kg CO2e per USD (2022 dollars).
export const SPEND_FACTOR = { value: 0.093, unit: 'kg CO2e per 2022 USD', source: 'epaUseeio' };

// Published per-prompt figures, shown next to the result for context. Not used in the calculation.
export const DISCLOSURES = [
  { who: 'Google, median Gemini Apps text prompt (2025)', wh: 0.24, gco2e: 0.03, ml: 0.26, source: 'elsworth2025' },
  { who: 'OpenAI, average ChatGPT query (2025)', wh: 0.34, ml: 0.32, source: 'altman2025' },
  { who: 'Oviedo et al., frontier model, 300-token answer (2026)', wh: 0.31, source: 'oviedo2026' },
  { who: 'Mistral Large 2, 400-token answer, life cycle (2025)', gco2e: 1.14, ml: 45, source: 'mistral2025' },
];
