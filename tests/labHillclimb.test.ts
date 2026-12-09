import { describe, expect, it } from "vitest";
import { checkRounds, parseRun, type ClimbRun } from "../web/src/hillclimb.js";

const run: ClimbRun = {
  name: "tokens-v1",
  goal: "Cut input tokens per call",
  metric: "accuracy",
  baseline: { train: 0.6, test: 0.6 },
  rounds: [
    { round: 1, change: "both improve", train: 0.65, test: 0.62, kept: true },
    { round: 2, change: "train only", train: 0.7, test: 0.62, kept: false },
    { round: 3, change: "kept despite flat test", train: 0.72, test: 0.62, kept: true },
    { round: 4, change: "improves on last kept", train: 0.75, test: 0.66, kept: true }
  ]
};

describe("lab Hill Climb rule check", () => {
  it("keeps a round only when train and test both beat the last kept version", () => {
    expect(checkRounds(run).map((c) => [c.expected, c.matches])).toEqual([
      [true, true],
      [false, true],
      [false, false],
      [true, true]
    ]);
  });

  it("rejects malformed runs", () => {
    expect(() => parseRun({ name: "x", rounds: [] })).toThrow(/baseline/);
    expect(() => parseRun({ ...run, rounds: [{ round: 1, train: 1, test: 1 }] })).toThrow(/kept/);
    expect(parseRun(JSON.parse(JSON.stringify(run))).rounds).toHaveLength(4);
  });
});
