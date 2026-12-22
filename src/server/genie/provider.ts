import { google } from "@ai-sdk/google";
import { groq } from "@ai-sdk/groq";
import type { LanguageModel } from "ai";

export interface ModelSpec {
  provider: "google" | "groq";
  modelId: string;
  model: LanguageModel;
}

function buildModel(provider: "google" | "groq", modelId: string): LanguageModel {
  if (provider === "groq") {
    return groq(modelId);
  }
  return google(modelId);
}

export function getPrimaryAndFallbackModels(): {
  primary: ModelSpec;
  fallback: ModelSpec;
} {
  const primaryProvider =
    process.env.LLM_PROVIDER?.toLowerCase() === "groq" ? "groq" : "google";
  const primaryModelId =
    process.env.LLM_MODEL ||
    (primaryProvider === "groq" ? "openai/gpt-oss-120b" : "gemini-3.5-flash-lite");

  const fallbackProvider =
    process.env.LLM_FALLBACK_PROVIDER?.toLowerCase() === "google" ? "google" : "groq";
  const fallbackModelId =
    process.env.LLM_FALLBACK_MODEL ||
    (fallbackProvider === "google" ? "gemini-3.5-flash-lite" : "openai/gpt-oss-120b");

  return {
    primary: {
      provider: primaryProvider,
      modelId: primaryModelId,
      model: buildModel(primaryProvider, primaryModelId),
    },
    fallback: {
      provider: fallbackProvider,
      modelId: fallbackModelId,
      model: buildModel(fallbackProvider, fallbackModelId),
    },
  };
}

export function isRateLimitError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  const status =
    err && typeof err === "object"
      ? (err as { statusCode?: number; status?: number }).statusCode ??
        (err as { statusCode?: number; status?: number }).status
      : undefined;
  return (
    status === 429 ||
    status === 503 ||
    msg.includes("429") ||
    msg.includes("503") ||
    msg.includes("rate limit") ||
    msg.includes("quota") ||
    msg.includes("resource exhausted") ||
    msg.includes("high demand") ||
    msg.includes("unavailable") ||
    msg.includes("overloaded")
  );
}
