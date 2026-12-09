import { asset, escape, html, lineChart } from "./dom.js";

export interface ClimbRound {
  round: number;
  change: string;
  train: number;
  test: number;
  kept: boolean;
}

export interface ClimbRun {
  name: string;
  goal: string;
  metric: string;
  baseline: { train: number; test: number };
  rounds: ClimbRound[];
}

export interface RoundCheck {
  round: ClimbRound;
  expected: boolean;
  matches: boolean;
}

const storageKey = "stateweave-lab-hillclimb-runs";
const source = "https://claude.dev/blog/automating-eval-design-and-hillclimbing/";

export function checkRounds(run: ClimbRun): RoundCheck[] {
  let best = run.baseline;
  return run.rounds.map((round) => {
    const expected = round.train > best.train && round.test > best.test;
    if (round.kept) best = { train: round.train, test: round.test };
    return { round, expected, matches: expected === round.kept };
  });
}

export function parseRun(value: unknown): ClimbRun {
  const run = value as ClimbRun;
  const finite = (n: unknown) => typeof n === "number" && Number.isFinite(n);
  if (!run || typeof run.name !== "string" || !Array.isArray(run.rounds) || !finite(run.baseline?.train) || !finite(run.baseline?.test)) {
    throw new Error("A run needs name, baseline.train, baseline.test and rounds[].");
  }
  for (const r of run.rounds) {
    if (!finite(r.round) || !finite(r.train) || !finite(r.test) || typeof r.kept !== "boolean" || typeof r.change !== "string") {
      throw new Error("Each round needs round, change, train, test and kept.");
    }
  }
  return { name: run.name, goal: String(run.goal ?? ""), metric: String(run.metric ?? "score"), baseline: run.baseline, rounds: run.rounds };
}

function localRuns(): ClimbRun[] {
  try {
    return (JSON.parse(localStorage.getItem(storageKey) ?? "[]") as unknown[]).map(parseRun);
  } catch {
    return [];
  }
}

async function serverRuns(): Promise<ClimbRun[]> {
  try {
    const response = await fetch(asset("api/hillclimb/runs"));
    if (!response.ok) return [];
    return ((await response.json()) as { runs: unknown[] }).runs.flatMap((run) => {
      try {
        return [parseRun(run)];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

const steps = [
  ["Pick the goal", "Claude asks what to optimize, such as quality, or cost while quality holds. It splits the eval cases at random into train and test."],
  ["Check the noise", "Before round 1, it confirms eval noise is smaller than the smallest gain worth acting on. If not, it adds repeats or cases."],
  ["One change", "Each round reads the last train transcripts and proposes one root-cause patch: prompt, skill, tool description, model, effort or harness code."],
  ["Keep or revert", "Keep only when train and test both improve. Train up with test flat is overfitting, so it reverts, as it does for any regression."],
  ["Triage stalls", "After two or three flat rounds it sorts every remaining train failure by cause without editing, and only real failures feed later rounds."],
  ["Finish on test", "The code ends at the best version on the held-out test set, reported against baseline with confidence intervals."]
] as const;

const stateweaveGoal = "Cut input tokens per model call with prompt caching off, while LongMemEval accuracy holds.";

export async function renderHillClimb(root: HTMLElement): Promise<void> {
  root.append(html(`
    <section class="hero">
      <p class="eyebrow">Claude Code · claude-api skill</p>
      <h1>Hill Climb: improve the SDK one measured change at a time.</h1>
      <p class="lede"><code>/claude-api build-eval</code> interviews you and builds an eval inside the repo. <code>/claude-api hillclimb</code> then changes the code one patch per round and keeps a patch only when the held-out score agrees. Described by Lance Martin in <a href="${source}" target="_blank" rel="noreferrer">Automating eval design and hillclimbing with Claude</a>.</p>
    </section>

    <section class="panel">
      <h2>Start a climb</h2>
      <ol class="commands">
        <li><span>Update Claude Code; the skill ships inside it.</span><code>claude update</code><button data-copy="claude update">Copy</button></li>
        <li><span>Build the eval in the SDK repo.</span><code>/claude-api build-eval</code><button data-copy="/claude-api build-eval">Copy</button></li>
        <li><span>Climb against it.</span><code>/claude-api hillclimb</code><button data-copy="/claude-api hillclimb">Copy</button></li>
      </ol>
      <div class="goal"><b>Proposed StateWeave goal</b><p>${escape(stateweaveGoal)}</p><button data-copy="${escape(stateweaveGoal)}">Copy goal</button>
      <p class="note">Eval data: LongMemEval for answer quality, SWE-smith for tool-output growth. See the <a href="#data">Data</a> tab.</p></div>
    </section>

    <section class="panel">
      <h2>The loop</h2>
      <ol class="loop">${steps.map(([title, body], i) => `<li><span class="n">${i + 1}</span><b>${escape(title)}</b><p>${escape(body)}</p></li>`).join("")}</ol>
    </section>

    <section class="panel">
      <div class="panel-head"><h2>Runs</h2><select id="run-pick" aria-label="Run"></select></div>
      <div id="run-view"></div>
      <details class="import">
        <summary>Import a run</summary>
        <p class="note">Paste or drop a run JSON. Imports stay in this browser. Server runs come from <code>/data/hillclimb/*.json</code>.</p>
        <textarea id="run-json" rows="8" spellcheck="false" placeholder='{"name":"tokens-v1","goal":"…","metric":"accuracy","baseline":{"train":0.62,"test":0.6},"rounds":[{"round":1,"change":"…","train":0.66,"test":0.63,"kept":true}]}'></textarea>
        <div class="row"><input type="file" id="run-file" accept="application/json" /><button id="run-add">Add run</button><span id="run-error" role="alert"></span></div>
      </details>
    </section>

    <section class="panel">
      <h2>Published results</h2>
      <div class="cards two">
        <article class="card"><h3>claude-api skill, eval built from the docs</h3><div class="big">66% → ~88%</div>
          <ul class="milestones"><li>66% baseline</li><li>74%: coverage for eight missing features</li><li>77%: fixed C# and Java type tables</li><li>80%: after a stall, a table mapping old API patterns to current ones</li><li>~88%: fixed two bad graders, more skill edits</li></ul></article>
        <article class="card"><h3>Customer support, cost goal</h3><div class="big">78.6% → 90.5%</div>
          <p class="role">Held-out accuracy on 14 of 44 tickets, at about one fifth of the original cost per ticket, after moving to a smaller model at low effort.</p></article>
      </div>
      <p class="note">Source: <a href="${source}" target="_blank" rel="noreferrer">claude.dev</a>, Sep 28 2026.</p>
    </section>
  `));

  root.querySelectorAll<HTMLButtonElement>("[data-copy]").forEach((button) => button.addEventListener("click", async () => {
    await navigator.clipboard.writeText(button.dataset.copy ?? "");
    const label = button.textContent;
    button.textContent = "Copied";
    setTimeout(() => (button.textContent = label), 1200);
  }));

  const pick = root.querySelector<HTMLSelectElement>("#run-pick")!;
  const view = root.querySelector<HTMLElement>("#run-view")!;
  const error = root.querySelector<HTMLElement>("#run-error")!;
  const text = root.querySelector<HTMLTextAreaElement>("#run-json")!;
  const server = await serverRuns();
  let runs: ClimbRun[] = [];

  const refresh = (select?: string) => {
    runs = [...server, ...localRuns()];
    pick.innerHTML = runs.map((run, i) => `<option value="${i}">${escape(run.name)}</option>`).join("");
    pick.hidden = runs.length === 0;
    if (select) pick.value = String(runs.findIndex((run) => run.name === select));
    show();
  };

  const show = () => {
    const run = runs[Number(pick.value)];
    view.replaceChildren(run ? runView(run) : html(`<div class="empty"><b>No runs yet.</b><p>Run <code>/claude-api hillclimb</code>, then import its round scores below to see train vs. test and check every keep/revert decision.</p></div>`));
  };

  const add = (raw: string) => {
    try {
      const run = parseRun(JSON.parse(raw));
      const saved = localRuns().filter((r) => r.name !== run.name);
      localStorage.setItem(storageKey, JSON.stringify([...saved, run]));
      error.textContent = "";
      text.value = "";
      refresh(run.name);
    } catch (cause) {
      error.textContent = cause instanceof Error ? cause.message : "Not valid JSON.";
    }
  };

  pick.addEventListener("change", show);
  root.querySelector("#run-add")!.addEventListener("click", () => add(text.value));
  root.querySelector<HTMLInputElement>("#run-file")!.addEventListener("change", async (event) => {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (file) add(await file.text());
  });
  text.addEventListener("drop", async (event) => {
    event.preventDefault();
    const file = event.dataTransfer?.files[0];
    if (file) add(await file.text());
  });
  refresh();
}

function scoreRange(values: number[]): { yMin: number; yMax: number } {
  const unit = Math.max(...values) <= 1 ? 0.05 : 5;
  const yMin = Math.max(0, Math.floor(Math.min(...values) / unit - 1) * unit);
  const yMax = Math.ceil(Math.max(...values) / unit + 1) * unit;
  return { yMin, yMax: unit < 1 ? Math.min(1, yMax) : yMax };
}

function runView(run: ClimbRun): DocumentFragment {
  const checks = checkRounds(run);
  const kept = checks.filter((c) => c.round.kept);
  const best = kept.reduce((top, c) => (c.round.test > top.test ? c.round : top), run.baseline);
  const mismatches = checks.filter((c) => !c.matches).length;
  const pct = (v: number) => (v <= 1 ? `${(v * 100).toFixed(1)}%` : v.toFixed(1));
  const series = (key: "train" | "test"): Array<[number, number]> => [[0, run.baseline[key]], ...run.rounds.map((r): [number, number] => [r.round, r[key]])];
  const fragment = html(`
    <div class="run-head">
      <div><p class="eyebrow">${escape(run.metric)}</p><p>${escape(run.goal || "No goal recorded")}</p></div>
      <dl class="stats"><dt>Best test</dt><dd>${pct(best.test)}</dd><dt>Baseline test</dt><dd>${pct(run.baseline.test)}</dd><dt>Kept</dt><dd>${kept.length} / ${run.rounds.length}</dd><dt>Rule check</dt><dd class="${mismatches ? "warn" : "ok"}">${mismatches ? `⚠️ ${mismatches} off-rule` : "✅ all match"}</dd></dl>
    </div>
    <div class="run-chart"></div>
    <div class="table-wrap"><table>
      <thead><tr><th>Round</th><th>Change</th><th>Train</th><th>Test</th><th>Decision</th><th>Rule</th></tr></thead>
      <tbody>${checks.map(({ round, expected, matches }) => `<tr><td>${round.round}</td><td>${escape(round.change)}</td><td>${pct(round.train)}</td><td>${pct(round.test)}</td><td>${round.kept ? "Kept" : "Reverted"}</td><td>${matches ? "✅" : `⚠️ rule says ${expected ? "keep" : "revert"}`}</td></tr>`).join("")}</tbody>
    </table></div>`);
  fragment.querySelector(".run-chart")!.append(lineChart(
    [{ name: "Train", slot: 1, points: series("train") }, { name: "Test (held out)", slot: 2, points: series("test") }],
    {
      label: `${run.name}: train and test score per round`,
      xLabel: "Round",
      yFormat: pct,
      ...scoreRange([...series("train"), ...series("test")].map(([, y]) => y)),
      markers: run.rounds.map((r) => ({ x: r.round, y: r.test, tone: r.kept ? "kept" : "reverted", note: `${r.kept ? "Kept" : "Reverted"}: ${r.change}` }))
    }
  ));
  return fragment;
}
