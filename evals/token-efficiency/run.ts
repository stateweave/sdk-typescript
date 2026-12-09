import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Agent } from "../../src/agent/agent.js";
import { AnthropicModel } from "../../src/llm/anthropicModel.js";
import type { Model } from "../../src/llm/model.js";
import { NaiveBaselineAgent } from "../../src/evals/naiveBaseline.js";

const MODEL = "claude-haiku-5-5";
const PRICE = { input: 0.1 / 1e6, output: 0.5 / 1e6 };
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")));
const SESSIONS = Number(args.sessions ?? 19);
const dataDir = args.data ?? `${process.env.HOME}/.cache/stateweave-lab-data`;
const outDir = args.out ?? `.claude/hillclimb/token-efficiency/baseline-s${SESSIONS}`;
const limit = Number(args.limit ?? 30);
const concurrency = Number(args.concurrency ?? 4);
const arms = (args.arms ?? "stateweave,messages").split(",");

type Turn = { speaker: string; text: string };
type Case = { id: string; split: "train" | "validation" | "test"; sessions: string[]; question: string; answer: string };

export function buildCases(): Case[] {
  const convs = JSON.parse(readFileSync(join(dataDir, "locomo__locomo10.json"), "utf8")) as any[];
  const cases: Case[] = [];
  convs.forEach((c, ci) => {
    const conv = c.conversation;
    const sessions = Array.from({ length: SESSIONS }, (_, i) => i + 1).filter((n) => conv[`session_${n}`]?.length).map((n) => {
      const turns = conv[`session_${n}`] as Turn[];
      const i = n - 1;
      return `Session ${i + 1} (${conv[`session_${i + 1}_date_time`]}):\n${turns.map((t) => `${t.speaker}: ${t.text}`).join("\n")}`;
    });
    const qs = (c.qa as any[]).filter((q) => [1, 2, 4].includes(q.category) && q.answer !== undefined
      && q.evidence?.length && q.evidence.every((e: string) => Number(/^D(\d+):/.exec(e)?.[1]) <= SESSIONS));
    [0, 1, 2].map((k) => qs[Math.floor((k * qs.length) / 3)]).filter(Boolean).forEach((q, qi) => {
      const split = ci < 6 ? "train" : ci < 8 ? "validation" : "test";
      cases.push({ id: `${c.sample_id}-q${qi}`, split, sessions, question: q.question, answer: String(q.answer) });
    });
  });
  return cases.slice(0, limit);
}

const numbers = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/)
  .map((w) => (numbers.includes(w) ? String(numbers.indexOf(w)) : w))
  .filter((w) => w && !["a", "an", "the", "and", "of", "in", "on"].includes(w));
export function f1(pred: string, gold: string): number {
  const p = norm(pred), g = norm(gold);
  if (!p.length || !g.length) return 0;
  const counts = new Map<string, number>(); g.forEach((w) => counts.set(w, (counts.get(w) ?? 0) + 1));
  let same = 0; for (const w of p) { const n = counts.get(w) ?? 0; if (n > 0) { same++; counts.set(w, n - 1); } }
  if (!same) return 0;
  const pr = same / p.length, rc = same / g.length;
  return (2 * pr * rc) / (pr + rc);
}

const ingest = (s: string) => `Remember this conversation for later questions. Reply only FINAL: noted.\n\n${s}`;
const ask = (q: string) => `Answer from the conversations you were given. Reply with a short answer (a few words), no explanation.\n\nQuestion: ${q}`;

async function runArm(arm: string, model: Model, c: Case) {
  let input = 0, output = 0, calls = 0, peak = 0;
  let answer = "";
  if (arm === "stateweave") {
    const agent = new Agent({ model, tools: [], maxIterations: 4, enforceCompletionEvidence: false });
    for (const [i, text] of [...c.sessions.map(ingest), ask(c.question)].entries()) {
      const r = await agent.run(text);
      input += r.metadata.totalInputTokens; output += r.metadata.outputTokens; calls += r.metadata.modelCalls;
      peak = Math.max(peak, r.metadata.peakContextTokens);
      if (i === c.sessions.length) answer = r.finalAnswer;
    }
  } else {
    const agent = new NaiveBaselineAgent({ model, systemPrompt: "You are a helpful assistant with perfect memory of this conversation." });
    for (const [i, text] of [...c.sessions.map(ingest), ask(c.question)].entries()) {
      const r = await agent.run(text);
      input += r.tokenEstimate; output += r.outputTokenCount; calls++; peak = Math.max(peak, r.tokenEstimate);
      if (i === c.sessions.length) answer = r.answer.replace(/^FINAL:\s*/i, "");
    }
  }
  const score = f1(answer, c.answer);
  return { case: c.id, split: c.split, arm, model: MODEL, question: c.question, gold: c.answer, answer, f1: score, pass: score >= 0.5,
    usage: { input_tokens: input, output_tokens: output, model_calls: calls, peak_context_tokens: peak },
    cost_usd: input * PRICE.input + output * PRICE.output };
}

async function main() {
  if (args.regrade) {
    for (const dir of String(args.regrade).split(",")) {
      const file = join(dir, "results.jsonl");
      const rows = readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
      writeFileSync(file, rows.map((r) => { const score = f1(r.answer, r.gold); return JSON.stringify({ ...r, f1: score, pass: score >= 0.5 }); }).join("\n") + "\n");
    }
    return;
  }
  if (args.dry) { const c = buildCases(); console.log(c.length, c.filter((x) => x.split === "train").length, c.filter((x) => x.split === "test").length, c[0].question, "|", c[0].answer, c[0].sessions.join("").length); return; }
  const apiKey = readFileSync(`${process.env.HOME}/.cache/stateweave-secrets/anthropic.key`, "utf8").trim();
  const model = new AnthropicModel({ apiKey, model: MODEL, maxTokens: 1024, temperature: undefined });
  mkdirSync(outDir, { recursive: true });
  const file = join(outDir, "results.jsonl");
  const done = new Set(existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => { const r = JSON.parse(l); return `${r.case}|${r.arm}`; }) : []);
  const jobs = buildCases().flatMap((c) => arms.map((arm) => ({ c, arm }))).filter((j) => !done.has(`${j.c.id}|${j.arm}`));
  let next = 0, finished = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < jobs.length) {
      const { c, arm } = jobs[next++];
      try {
        const row = await runArm(arm, model, c);
        appendFileSync(file, JSON.stringify(row) + "\n");
      } catch (error) {
        appendFileSync(join(outDir, "errors.jsonl"), JSON.stringify({ case: c.id, arm, error: String(error).slice(0, 500) }) + "\n");
      }
      console.log(`${++finished}/${jobs.length} done`);
    }
  }));
  const rows = readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const summary: Record<string, unknown> = {};
  for (const arm of arms) for (const split of ["train", "validation", "test", "all"]) {
    const r = rows.filter((x) => x.arm === arm && (split === "all" || x.split === split));
    if (!r.length) continue;
    const mean = (f: (x: any) => number) => r.reduce((s, x) => s + f(x), 0) / r.length;
    summary[`${arm}/${split}`] = { n: r.length, f1: +mean((x) => x.f1).toFixed(3), pass: +mean((x) => +x.pass).toFixed(3),
      input_tokens: Math.round(mean((x) => x.usage.input_tokens)), cost_usd: +r.reduce((s, x) => s + x.cost_usd, 0).toFixed(4) };
  }
  writeFileSync(join(outDir, "summary.json"), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
}

if (process.argv[1]?.endsWith("run.ts")) main();
