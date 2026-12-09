import { prepareRecall, selectRecall } from "../../src/core/recallProjection.js";
import { readFileSync } from "node:fs";
const convs = JSON.parse(readFileSync(`${process.env.HOME}/.cache/stateweave-lab-data/locomo__locomo10.json`, "utf8"));
const strip = process.env.STRIP === "1";
let hit = 0, total = 0;
for (const c of convs) {
  const conv = c.conversation;
  const qs = c.qa.filter((x: any) => [1,2,4].includes(x.category) && x.answer !== undefined && x.evidence?.length && x.evidence.every((e: string) => Number(/^D(\d+):/.exec(e)?.[1]) <= 19));
  const nodes = Array.from({ length: 19 }, (_, i) => i + 1).filter((n) => conv[`session_${n}`]?.length).map((n) => ({ id: `s${n}`, kind: "goal", parents: [], sequence: n, payload: `Remember this conversation for later questions. Reply only FINAL: noted.\n\nSession ${n} (${conv[`session_${n}_date_time`]}):\n${conv[`session_${n}`].map((t: any) => `${t.speaker}: ${t.text}`).join("\n")}` }));
  for (const qa of qs) {
    const q = strip ? qa.question : `Answer from the conversations you were given. Reply with a short answer (a few words), no explanation.\n\nQuestion: ${qa.question}`;
    const sel = selectRecall(prepareRecall({ nodes } as any, q));
    const ok = qa.evidence.every((e: string) => { const s = Number(/^D(\d+):/.exec(e)![1]); const t = conv[`session_${s}`].find((x: any) => x.dia_id === e)?.text ?? ""; return sel.windows.some((w) => w.nodeId === `s${s}` && w.text.includes(t.slice(0, 60))); });
    hit += +ok; total++;
  }
}
console.log(strip ? "question only" : "full task", "evidence recalled", hit, "/", total, (hit / total).toFixed(3));
