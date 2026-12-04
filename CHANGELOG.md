# Changelog

## 0.1.0 (unreleased)

- First release: energy, location-based and market-based emissions, and on-site water for LLM API usage, with low, central and high values. Calibrated to Oviedo et al. (2026, Joule) production-serving measurements; input, cached-input and reasoning tokens handled separately. Reads call logs, raw provider responses (OpenAI, Anthropic, Gemini, Bedrock, OpenRouter, AI SDK), the OpenAI Usage API export, the Anthropic usage report and llm-cost-shield events. Breakdowns by model, provider, feature and month; GHG Protocol Scope 3 Category 1 labelling with data-quality shares; spend-based cross-check (US EPA v1.3); text, Markdown, CSV and JSON output; METHODOLOGY.md with every factor and its source.
