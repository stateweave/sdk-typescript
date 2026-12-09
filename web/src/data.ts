import { asset, compact, escape, html, lineChart } from "./dom.js";

interface ReplayDataset {
  id: string;
  name: string;
  license: string;
  sample: string;
  role: string;
  items: number;
  medianMessages: number;
  medianCalls: number;
  medianHistoryTokens: number;
  medianReplayTokens: number;
  replayToHistory: number;
  totalReplayTokens: number;
  totalBoundedTokens: number;
  totalCalls: number;
  curve: Array<[number, number]>;
}

interface DatasetReport {
  generatedAt: string;
  tokenEstimate: string;
  budgetTokens: number;
  replay: ReplayDataset[];
  memory: { id: string; name: string; license: string; sample: string; role: string; items: number; questions: number; medianContextTokens: number };
}

const hf = (id: string) => `https://huggingface.co/datasets/${id}`;

export async function renderData(root: HTMLElement): Promise<void> {
  const report = (await (await fetch(asset("datasets.json"))).json()) as DatasetReport;
  const ratios = report.replay.map((d) => d.replayToHistory);
  const cap = compact(report.budgetTokens);

  root.append(html(`
    <section class="hero">
      <p class="eyebrow">Efficiency without prompt caching</p>
      <h1>A <code>messages[]</code> agent pays for its history ${Math.round(Math.min(...ratios))}–${Math.round(Math.max(...ratios))}× over.</h1>
      <p class="lede">With no cache, every model call resends the whole history, so total input grows with the square of the conversation length. StateWeave's job is to keep each call's input bounded. These public Hugging Face datasets let us measure that.</p>
    </section>
    <section class="cards" id="replay-cards"></section>
    <section class="panel">
      <div class="panel-head">
        <h2>Input per call, longest item</h2>
        <label>Dataset <select id="curve-pick">${report.replay.map((d, i) => `<option value="${i}">${escape(d.name)}</option>`).join("")}</select></label>
      </div>
      <div id="curve"></div>
      <p class="note">The dashed line is a fixed ${cap}-token working context per call. It is a reference budget, not a StateWeave measurement.</p>
    </section>
    <section class="panel">
      <h2>All datasets</h2>
      <div class="table-wrap"><table>
        <thead><tr><th>Dataset</th><th>License</th><th>Items</th><th>Median calls</th><th>Median history</th><th>Median replay</th><th>Replay ÷ history</th><th>Total calls</th><th>Total replay</th><th>Total with ${cap} cap</th></tr></thead>
        <tbody>${report.replay.map((d) => `<tr><td><a href="${hf(d.id)}" target="_blank" rel="noreferrer">${escape(d.name)}</a><small>${escape(d.sample)}</small></td><td>${escape(d.license)}</td><td>${d.items.toLocaleString()}</td><td>${d.medianCalls}</td><td>${compact(d.medianHistoryTokens)}</td><td>${compact(d.medianReplayTokens)}</td><td>${d.replayToHistory}×</td><td>${compact(d.totalCalls)}</td><td>${compact(d.totalReplayTokens)}</td><td>${compact(d.totalBoundedTokens)}</td></tr>`).join("")}
        <tr><td><a href="${hf(report.memory.id)}" target="_blank" rel="noreferrer">${escape(report.memory.name)}</a><small>${escape(report.memory.sample)}</small></td><td>${escape(report.memory.license)}</td><td>${report.memory.items}</td><td colspan="7">${report.memory.questions} questions · median context ${compact(report.memory.medianContextTokens)} tokens · not turn-based</td></tr>
        </tbody>
      </table></div>
      <p class="note">Tokens are estimated as ${escape(report.tokenEstimate)}. A call happens at every assistant turn and receives every earlier message. Generated ${escape(new Date(report.generatedAt).toUTCString())} by <code>lab/dataset-stats.py</code>.</p>
    </section>
  `));

  const cards = root.querySelector("#replay-cards")!;
  for (const d of [...report.replay, report.memory]) {
    const replay = "replayToHistory" in d;
    cards.append(html(`
      <article class="card">
        <h3><a href="${hf(d.id)}" target="_blank" rel="noreferrer">${escape(d.name)}</a></h3>
        <p class="role">${escape(d.role)}</p>
        ${replay
          ? `<div class="big">${d.replayToHistory}×</div><p class="big-label">input resent vs. history size · medians, tokens</p>
             <dl><dt>History</dt><dd>${compact(d.medianHistoryTokens)}</dd><dt>Replay</dt><dd>${compact(d.medianReplayTokens)}</dd><dt>Calls</dt><dd>${d.medianCalls}</dd></dl>`
          : `<div class="big">${d.questions}</div><p class="big-label">fact-update questions · median context, tokens</p>
             <dl><dt>Context</dt><dd>${compact(d.medianContextTokens)}</dd><dt>Rows</dt><dd>${d.items}</dd></dl>`}
        <p class="license">${escape(d.license)}</p>
      </article>`));
  }

  const pick = root.querySelector<HTMLSelectElement>("#curve-pick")!;
  const draw = () => {
    const d = report.replay[Number(pick.value)];
    const points = d.curve;
    const capped = points.map(([x, y]): [number, number] => [x, Math.min(y, report.budgetTokens)]);
    root.querySelector("#curve")!.replaceChildren(lineChart(
      [
        { name: "messages[] replay", slot: 1, points },
        { name: `${cap} cap`, slot: 2, points: capped, dashed: true }
      ],
      { label: `Input tokens per call for the longest ${d.name} item`, xLabel: "Call", yFormat: compact }
    ));
  };
  pick.addEventListener("change", draw);
  draw();
}
