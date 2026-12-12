import { describe, expect, it } from "vitest";
import { MODEL, reasoningOptions } from "./groq";

describe("groq model settings", () => {
  it("defaults to a model Groq still serves (llama-3.3-70b-versatile was retired 2026-08-16)", () => {
    expect(MODEL).toBe("openai/gpt-oss-120b");
  });

  it("sends reasoning options only to GPT-OSS models, which accept them", () => {
    expect(reasoningOptions("openai/gpt-oss-120b")).toEqual({ reasoning_effort: "low", include_reasoning: false });
    expect(reasoningOptions("openai/gpt-oss-20b")).toEqual({ reasoning_effort: "low", include_reasoning: false });
    expect(reasoningOptions("qwen/qwen3.6-27b")).toEqual({});
  });
});
