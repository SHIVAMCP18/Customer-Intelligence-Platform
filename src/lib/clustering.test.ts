import { describe, expect, it } from "vitest";
import { joinThresholdDistance, parseVector, shouldLabelTheme } from "./clustering";

describe("parseVector", () => {
  it("passes through a real array unchanged", () => {
    expect(parseVector([0.1, 0.2, 0.3])).toEqual([0.1, 0.2, 0.3]);
  });

  it("parses a pgvector text representation", () => {
    expect(parseVector("[0.1,0.2,0.3]")).toEqual([0.1, 0.2, 0.3]);
  });

  it("throws for an unexpected shape", () => {
    expect(() => parseVector(42)).toThrow(/Unexpected vector column shape/);
    expect(() => parseVector(null)).toThrow(/Unexpected vector column shape/);
  });
});

describe("joinThresholdDistance", () => {
  it("defaults to 0.35", () => {
    expect(joinThresholdDistance(undefined)).toBe(0.35);
    expect(joinThresholdDistance("")).toBe(0.35);
  });
  it("accepts a sensible override", () => {
    expect(joinThresholdDistance("0.45")).toBe(0.45);
  });
  it("ignores nonsense values", () => {
    expect(joinThresholdDistance("abc")).toBe(0.35);
    expect(joinThresholdDistance("0")).toBe(0.35);
    expect(joinThresholdDistance("5")).toBe(0.35);
  });
});

describe("shouldLabelTheme", () => {
  it("labels new themes", () => {
    expect(shouldLabelTheme(null, 1)).toBe(true);
  });
  it("relabels at growth milestones only", () => {
    expect(shouldLabelTheme("Checkout issues", 2)).toBe(false);
    expect(shouldLabelTheme("Checkout issues", 3)).toBe(true);
    expect(shouldLabelTheme("Checkout issues", 4)).toBe(false);
    expect(shouldLabelTheme("Checkout issues", 10)).toBe(true);
  });
});
