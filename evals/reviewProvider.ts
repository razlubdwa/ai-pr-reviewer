import type { ApiProvider, CallApiContextParams, ProviderOptions, ProviderResponse } from "promptfoo";
import { reviewDiff } from "../src/review-agent.ts";

interface ReviewProviderConfig {
  model?: string;
}

function readVar(vars: CallApiContextParams["vars"] | undefined, key: string): string {
  const value = vars?.[key];
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`Eval: missing variable ${key}`);
  }
  return value;
}

export default class ReviewEvalProvider implements ApiProvider {
  private readonly modelId: string;

  constructor(options: ProviderOptions<ReviewProviderConfig> = {}) {
    const model = options.config?.model;
    if (typeof model !== "string" || model.length === 0) {
      throw new Error("reviewProvider requires config.model");
    }
    this.modelId = model;
  }

  id(): string {
    return `ai-pr-reviewer:${this.modelId}`;
  }

  async callApi(_prompt: string, context?: CallApiContextParams): Promise<ProviderResponse> {
    const run = await reviewDiff({
      diff: readVar(context?.vars, "diff"),
      title: typeof context?.vars.title === "string" ? context.vars.title : undefined,
      body: typeof context?.vars.body === "string" ? context.vars.body : undefined,
      model: this.modelId,
    });
    return {
      output: JSON.stringify(run.review),
      cost: run.metrics.costUsd ?? undefined,
      tokenUsage: {
        prompt: run.metrics.inputTokens,
        completion: run.metrics.outputTokens,
        total: run.metrics.totalTokens,
        numRequests: 1,
      },
    };
  }
}
