---
name: ai-carbon-report
description: "Estimates energy, CO2e and water of a codebase's LLM API use from usage logs, with ranges and sources, for Scope 3 reporting. Use for AI footprint, carbon or sustainability report questions."
license: MIT
metadata:
  author: Ahmad Zia (https://www.ahmadzia.com)
  version: "0.1.0"
  companion-package: ai-carbon-report
---

# Report the footprint of AI features

Turn the project's LLM usage into energy, emissions and water figures that can go into a sustainability report or a customer questionnaire, with the method stated. Never present the result as measured data: it is an estimate from published measurements, with a range.

## Step 1: Find the usage data

Look for, in this order:

1. Provider usage exports the user can download: the OpenAI Usage API (`/v1/organization/usage/completions?group_by=model&bucket_width=1d`) and the Anthropic usage report (`/v1/organizations/usage_report/messages`, grouped by model). These cover all traffic, including calls outside this codebase. Both need an admin key, so ask the user to run the request or export the file.
2. Existing call logs in the codebase: JSONL or database rows with model and token counts, llm-cost-shield `onCall` logs, OpenRouter generation logs, exports from observability tools such as Langfuse or Helicone (convert them to rows with `model`, `input_tokens`, `output_tokens`, `ts`).
3. If there are no logs, add logging at the place the app calls the model (store `ts`, `model`, the provider's `usage` object, and a `feature` name) and come back after a few weeks. With llm-cost-shield already installed, append its `onCall` events to a JSONL file.

## Step 2: Find out where the models run

Ask the user, or check the code and infrastructure config, for the region: Bedrock and Vertex region names, Azure OpenAI resource locations, EU data residency settings, Anthropic `inference_geo`. Without it the report uses the world average and says so.

If the user's provider publishes per-token energy figures or a market-based emission factor, put them in a config file (see the package's `examples/carbon.config.example.json`). Do not invent them. Also add sizes for fine-tuned or self-hosted open models.

## Step 3: Run the report

```bash
npx ai-carbon-report@latest usage.jsonl --grid us-east-1 --year 2026 --md ai-carbon.md --csv ai-carbon.csv
```

Add `--config carbon.json` for the details from Step 2 and `--prices prices.json` for the spend-based cross-check. Use `--hosting self` when the models run on the user's own servers (then it is Scope 2, and metering the electricity is better than any estimate).

## Step 4: Read it with the user

- Lead with the central value and the range, not one number.
- Point out the data-quality line: closed models (GPT, Claude, Gemini) are estimated from a size class because their size is not published. Supplier figures would improve it.
- Explain any warnings: unknown model names, world-average grid, very long prompts, rows without request counts.
- Use "Where the energy goes" to suggest reductions the code can make: cap reasoning effort or `max_tokens` where long thinking is not needed, trim long prompts and retrieved context, turn on prompt caching for repeated system prompts, move simple features to smaller models. Estimate the effect by rerunning the report on the expected new token counts, and say it is an estimate.

## Step 5: Put it in the report

Use the generated `ai-carbon.md` section: it states the boundary (inference only; training, hardware manufacture and networks excluded), the method, limitations and sources. Classify API use as GHG Protocol Scope 3, Category 1. Do not describe the figures as audited or as the provider's own data, and do not claim the AI features are "carbon neutral" or "green" on the basis of this report.
