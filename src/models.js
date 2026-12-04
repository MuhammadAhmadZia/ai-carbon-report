import { CLASSES, EMBEDDING } from './factors.js';

// Open-weight models with published sizes (billions of parameters, from the model cards).
// Mixture-of-experts models list active and total parameters. Order matters: the first match wins.
const S = (size) => `(?:^|[^0-9.])${size}(?:$|[^a-z0-9])`;
const OPEN = [
  [/llama.?4.*scout/, 17, 109, 'Llama 4 Scout'],
  [/llama.?4.*maverick/, 17, 400, 'Llama 4 Maverick'],
  [/qwen3.*235b/, 22, 235, 'Qwen3 235B-A22B'],
  [/qwen3.*480b/, 35, 480, 'Qwen3 Coder 480B-A35B'],
  [/qwen3.*30b.*a3b/, 3.3, 30.5, 'Qwen3 30B-A3B'],
  [/qwen3.*next.*80b/, 3, 80, 'Qwen3 Next 80B-A3B'],
  [/gpt-oss-120b/, 5.1, 117, 'gpt-oss-120b'],
  [/gpt-oss-20b/, 3.6, 21, 'gpt-oss-20b'],
  [/mixtral.*8x22b/, 39, 141, 'Mixtral 8x22B'],
  [/mixtral.*8x7b|open-mixtral|^mixtral$/, 12.9, 46.7, 'Mixtral 8x7B'],
  [/kimi.?k2/, 32, 1040, 'Kimi K2'],
  [/glm-4\.[56]-?air/, 12, 106, 'GLM-4.5-Air'],
  [/glm-4\.[56]/, 32, 355, 'GLM-4.5/4.6'],
  [new RegExp(`llama.*${S('405b')}`), 405, 405, 'Llama 3.1 405B'],
  [new RegExp(`llama.*${S('90b')}`), 88.6, 88.6, 'Llama 3.2 90B Vision'],
  [new RegExp(`llama.*${S('70b')}`), 70.6, 70.6, 'Llama 3.x 70B'],
  [new RegExp(`llama.*${S('11b')}`), 10.7, 10.7, 'Llama 3.2 11B Vision'],
  [new RegExp(`llama.*${S('8b')}`), 8.03, 8.03, 'Llama 3.x 8B'],
  [new RegExp(`llama.*${S('3b')}`), 3.21, 3.21, 'Llama 3.2 3B'],
  [new RegExp(`llama.*${S('1b')}`), 1.24, 1.24, 'Llama 3.2 1B'],
  [new RegExp(`qwen.*${S('72b')}`), 72.7, 72.7, 'Qwen 72B'],
  [new RegExp(`qwen.*${S('32b')}`), 32.8, 32.8, 'Qwen 32B'],
  [new RegExp(`qwen.*${S('14b')}`), 14.8, 14.8, 'Qwen 14B'],
  [new RegExp(`qwen.*${S('8b')}`), 8.2, 8.2, 'Qwen 8B'],
  [new RegExp(`qwen.*${S('7b')}`), 7.6, 7.6, 'Qwen 7B'],
  [/deepseek-?(v3|r1|chat|reasoner)/, 37, 671, 'DeepSeek V3 / R1'],
  [new RegExp(`ministral.*${S('8b')}`), 8, 8, 'Ministral 8B'],
  [new RegExp(`ministral.*${S('3b')}`), 3, 3, 'Ministral 3B'],
  [/mistral-?nemo/, 12.2, 12.2, 'Mistral NeMo 12B'],
  [/mistral-small/, 24, 24, 'Mistral Small 3.x (24B)'],
  [/mistral-large-?(2407|2411|2\b|instruct-2)/, 123, 123, 'Mistral Large 2 (123B)'],
  [new RegExp(`mistral.*${S('7b')}`), 7.3, 7.3, 'Mistral 7B'],
  [/codestral/, 22, 22, 'Codestral 22B'],
  [new RegExp(`gemma.*${S('27b')}`), 27, 27, 'Gemma 27B'],
  [new RegExp(`gemma.*${S('12b')}`), 12, 12, 'Gemma 12B'],
  [new RegExp(`gemma.*${S('9b')}`), 9.2, 9.2, 'Gemma 9B'],
  [new RegExp(`gemma.*${S('4b')}`), 4.3, 4.3, 'Gemma 4B'],
  [new RegExp(`gemma.*${S('2b')}`), 2.6, 2.6, 'Gemma 2B'],
  [new RegExp(`gemma.*${S('1b')}`), 1, 1, 'Gemma 1B'],
  [/phi-?4/, 14.7, 14.7, 'Phi-4'],
  [/phi-?3.*medium/, 14, 14, 'Phi-3 Medium'],
  [/phi-?3.*mini/, 3.8, 3.8, 'Phi-3 Mini'],
  [/command-r-?plus/, 104, 104, 'Command R+'],
  [/command-a/, 111, 111, 'Command A'],
  [/command-r-?7b/, 7, 7, 'Command R7B'],
  [/command-r/, 35, 35, 'Command R'],
];

// Closed models: no published size, so a size class tied to a measured anchor.
const CLOSED = [
  [/nano|flash-lite|-lite\b|flash-8b/, 'small'],
  [/(?<!ge)mini|haiku|flash|mistral-medium|magistral-small/, 'mid'],
  [/^(gpt|chatgpt|o1|o3|o4|claude|gemini|grok|mistral-large|magistral|command|sonar|nova|jamba|reka)/, 'frontier'],
];

/** Lower-case model id without a vendor path, Bedrock region and vendor prefixes or version suffix. */
export function normalizeModel(model) {
  let n = String(model || '').toLowerCase().trim();
  n = n.replace(/^.*\//, '');
  n = n.replace(/^(us|eu|apac|global|us-gov)\./, '').replace(/^(anthropic|meta|amazon|mistral|cohere|ai21|deepseek|qwen|openai|google|moonshotai|zai)\.(?=[a-z])/, '');
  n = n.replace(/[_:]/g, '-').replace(/-v\d+(-\d+)?$/, '');
  n = n.replace(/llama(\d)-(\d)(?=-)/, 'llama$1.$2').replace(/llama(\d)/, 'llama-$1');
  return n;
}

/** Which company serves the model, for water defaults. Uses record.provider when given. */
export function providerOf(model, provider) {
  if (provider) return String(provider).toLowerCase();
  const raw = String(model || '').toLowerCase();
  if (/^azure[/:]|azure-openai/.test(raw)) return 'azure';
  if (/^(us|eu|apac|global)\.|^(anthropic|meta|amazon|mistral|cohere|ai21|deepseek|qwen|openai)\.[a-z]|^arn:aws/.test(raw)) return 'aws';
  if (/^vertex[/_]|^projects\/.+\/publishers\//.test(raw)) return 'google';
  const vendor = raw.includes('/') ? raw.split('/')[0] : '';
  if (vendor === 'openai') return 'openai';
  if (vendor === 'anthropic') return 'anthropic';
  if (vendor === 'google' && /gemini/.test(raw)) return 'google';
  const n = normalizeModel(raw);
  if (/^gpt-oss/.test(n)) return 'unknown';
  if (/^(gpt|chatgpt|o1|o3|o4|text-embedding-3|text-embedding-ada|davinci|babbage|dall-e|tts|whisper)/.test(n)) return 'openai';
  if (/^claude/.test(n)) return 'anthropic';
  if (/^(gemini|text-embedding-00|text-multilingual-embedding)/.test(n)) return 'google';
  if (/^(mistral|mixtral|ministral|codestral|magistral|pixtral|open-mistral|open-mixtral)/.test(n)) return 'mistral';
  if (/^grok/.test(n)) return 'xai';
  if (/^deepseek/.test(n) && !vendor) return 'deepseek';
  if (/^(command|embed-(english|multilingual))/.test(n)) return 'cohere';
  return 'unknown';
}

function override(model, overrides) {
  if (!overrides || !model) return null;
  if (overrides[model]) return overrides[model];
  const key = Object.keys(overrides).filter((k) => String(model).startsWith(k)).sort((a, b) => b.length - a.length)[0];
  return key ? overrides[key] : null;
}

/**
 * Decide how to estimate a model.
 * @param {string} model
 * @param {Object} [overrides] config.models: { name: { whPerOutputToken, whPerInputToken?, source? } |
 *   { activeParamsB, totalParamsB? } | { class: 'frontier'|'mid'|'small' } }
 * @returns {{model, method, quality, activeB?, totalB?, class?, whOut?, whIn?, label, note?, unknown?}}
 *   method: 'supplier' | 'params' | 'class'
 *   quality: GHG Protocol data type: 'supplier-specific' | 'average-data' | 'proxy'
 */
export function resolveModel(model, overrides) {
  const o = override(model, overrides);
  if (o) {
    if (typeof o.whPerOutputToken === 'number') {
      return { model, method: 'supplier', quality: 'supplier-specific', whOut: o.whPerOutputToken, whIn: o.whPerInputToken, label: o.label || 'supplier figure', note: o.source };
    }
    if (typeof o.activeParamsB === 'number') {
      return { model, method: 'params', quality: 'average-data', activeB: o.activeParamsB, totalB: o.totalParamsB ?? o.activeParamsB, label: o.label || `${o.activeParamsB}B active (your config)` };
    }
    if (o.class && CLASSES[o.class]) {
      return { model, method: 'class', quality: 'proxy', class: o.class, whOut: CLASSES[o.class].whOut, label: CLASSES[o.class].label, note: 'class set in your config' };
    }
    throw new Error(`Config for model "${model}" needs whPerOutputToken, activeParamsB or class (frontier, mid, small)`);
  }
  const n = normalizeModel(model);
  if (/embed|^bge-|^e5-|^gte-|minilm|mpnet/.test(n)) {
    return { model, method: 'class', quality: 'proxy', class: 'embedding', whOut: 0, whIn: EMBEDDING.whIn, label: EMBEDDING.label, note: 'size not published' };
  }
  for (const [re, activeB, totalB, label] of OPEN) {
    if (re.test(n)) return { model, method: 'params', quality: 'average-data', activeB, totalB, label };
  }
  for (const [re, cls] of CLOSED) {
    if (re.test(n)) return { model, method: 'class', quality: 'proxy', class: cls, whOut: CLASSES[cls].whOut, label: CLASSES[cls].label, note: 'size not published' };
  }
  return { model, method: 'class', quality: 'proxy', class: 'frontier', whOut: CLASSES.frontier.whOut, label: CLASSES.frontier.label, note: 'unknown model, assumed frontier-size', unknown: true };
}
