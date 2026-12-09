"""Measure messages[] replay cost without prompt caching on Hugging Face samples.

Usage: python -I lab/dataset-stats.py <download-dir> <out.json>
Tokens are estimated as characters / 4. Every model call resends the whole prior history.
"""
import json
import statistics
import sys
from datetime import datetime, timezone
from pathlib import Path

import pyarrow.parquet as pq

BUDGET = 8_000


def tokens(text):
    return max(1, len(text or "") // 4)


def measure(messages):
    """messages: list of (is_call, text). A call's input is every earlier message."""
    history = replay = bounded = calls = 0
    for is_call, text in messages:
        if is_call:
            calls += 1
            replay += history
            bounded += min(history, BUDGET)
        history += tokens(text)
    return {"messages": len(messages), "calls": calls, "history": history, "replay": replay, "bounded": bounded}


def summarize(rows):
    rows = [r for r in rows if r["calls"]]
    med = lambda k: int(statistics.median(r[k] for r in rows))
    replay = sum(r["replay"] for r in rows)
    calls = sum(r["calls"] for r in rows)
    return {
        "items": len(rows),
        "medianMessages": med("messages"),
        "medianCalls": med("calls"),
        "medianHistoryTokens": med("history"),
        "medianReplayTokens": med("replay"),
        "replayToHistory": round(replay / sum(r["history"] for r in rows), 1),
        "totalBoundedTokens": sum(r["bounded"] for r in rows),
        "totalReplayTokens": replay,
        "totalCalls": calls,
        "curve": curve(rows),
    }


def curve(rows):
    longest = max(rows, key=lambda r: r["calls"])
    return longest.get("series", [])


def series(messages):
    out, history = [], 0
    for is_call, text in messages:
        if is_call:
            out.append(history)
        history += tokens(text)
    step = max(1, len(out) // 60)
    return [[i + 1, out[i]] for i in range(0, len(out), step)]


def with_series(messages):
    row = measure(messages)
    row["series"] = series(messages)
    return row


def longmemeval(path):
    for item in json.load(open(path)):
        msgs = [(m["role"] == "assistant", m["content"]) for s in item["haystack_sessions"] for m in s]
        msgs.append((False, item["question"]))
        msgs.append((True, ""))
        yield with_series(msgs)


def locomo(path):
    for item in json.load(open(path)):
        conv = item["conversation"]
        b = conv["speaker_b"]
        n = 1
        msgs = []
        while f"session_{n}" in conv:
            msgs += [(t["speaker"] == b, t.get("text", "")) for t in conv[f"session_{n}"]]
            n += 1
        yield with_series(msgs)


def swe_smith(path):
    for batch in pq.ParquetFile(path).iter_batches(columns=["messages"], batch_size=256):
        for raw in batch.column("messages").to_pylist():
            msgs = json.loads(raw)
            yield with_series([(m["role"] == "assistant", text_of(m.get("content"))) for m in msgs])


def nebius(path):
    for batch in pq.ParquetFile(path).iter_batches(columns=["trajectory"], batch_size=256):
        for traj in batch.column("trajectory").to_pylist():
            yield with_series([(m["role"] == "ai", (m.get("system_prompt") or "") + (m.get("text") or "")) for m in traj])


def text_of(content):
    if isinstance(content, list):
        return "".join(part.get("text", "") for part in content if isinstance(part, dict))
    return content or ""


SOURCES = [
    {
        "id": "xiaowu0162/longmemeval-cleaned",
        "name": "LongMemEval (cleaned)",
        "license": "MIT",
        "file": "longmemeval-cleaned__longmemeval_s_cleaned.json",
        "sample": "longmemeval_s_cleaned.json (all 500 questions)",
        "role": "Answer quality: one question at the end of ~50 chat sessions. Already used by native-recall-v1.",
        "reader": longmemeval,
    },
    {
        "id": "SWE-bench/SWE-smith-trajectories",
        "name": "SWE-smith trajectories",
        "license": "MIT",
        "file": "SWE-smith-trajectories__tool-00004-of-00008.parquet",
        "sample": "tool split, shard 4 of 8",
        "role": "Tool-output growth: real coding-agent tool calls, where history grows fastest.",
        "reader": swe_smith,
    },
    {
        "id": "nebius/SWE-agent-trajectories",
        "name": "Nebius SWE-agent trajectories",
        "license": "CC-BY-4.0",
        "file": "SWE-agent-trajectories__train-00006-of-00012.parquet",
        "sample": "train shard 6 of 12",
        "role": "Second coding-agent source, different scaffold and models.",
        "reader": nebius,
    },
    {
        "id": "KimmoZZZ/locomo",
        "name": "LoCoMo",
        "license": "None listed (internal use only)",
        "file": "locomo__locomo10.json",
        "sample": "locomo10.json (all 10 conversations)",
        "role": "Very long two-person conversations across many sessions.",
        "reader": locomo,
    },
]


def memory_agent_bench(path):
    rows = pq.read_table(path, columns=["context", "questions"]).to_pylist()
    return {
        "id": "ai-hyz/MemoryAgentBench",
        "name": "MemoryAgentBench · Conflict Resolution",
        "license": "MIT",
        "sample": "Conflict_Resolution split (all rows)",
        "role": "Fact updates: tests that corrections supersede old facts. One large context per row, not turn-based.",
        "items": len(rows),
        "questions": sum(len(r["questions"]) for r in rows),
        "medianContextTokens": int(statistics.median(tokens(r["context"]) for r in rows)),
    }


def main():
    root, out = Path(sys.argv[1]), Path(sys.argv[2])
    datasets = []
    for source in SOURCES:
        rows = list(source["reader"](root / source["file"]))
        stats = summarize(rows)
        datasets.append({k: v for k, v in source.items() if k not in ("reader", "file")} | stats)
        print(source["name"], {k: v for k, v in stats.items() if k != "curve"}, file=sys.stderr)
    out.write_text(json.dumps({
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "tokenEstimate": "characters / 4",
        "budgetTokens": BUDGET,
        "replay": datasets,
        "memory": memory_agent_bench(root / "MemoryAgentBench__Conflict_Resolution-00000-of-00001.parquet"),
    }, indent=1))


if __name__ == "__main__":
    main()
