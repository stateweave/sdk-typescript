# AGENTS.md

StateWeave TypeScript SDK is a low-level SDK primitive, not a wrapper around AI-engineering frameworks.

- Keep the public agent runtime centered on `immutable causal graph -> bounded working context -> ordinary model action -> causal graph`.
- Expose exactly one public agent class: `Agent`. Do not reintroduce parallel `StateWeaveAgent` or `CausalWeaveAgent` classes. Historical GraphFrame and benchmark runners may remain internal and unexported for frozen evidence.
- Do not expose `messages[]` as a StateWeave primitive except in traditional comparison utilities (`src/evals/agenticBaseline.ts`, `src/evals/naiveBaseline.ts`).
- CLI/manual inspection should accept one user task input, then show compiled causal context, ordinary model actions, tools, and immutable state transitions; graph visualization should stay dependency-free and low-level.
- Provider adapters should be thin HTTP/model primitives.
- Keep Quick Start minimal: `Agent`, `createModelFromEnv`, built-in workspace tools, `getState()`/`getGraph()`, and optional state import. Use `streamEvents()` only for compiled context/action diagnostics. Default `maxIterations` is 30 with no artificial upper cap in SDK/web/server; exhaustion should suggest increasing `maxIterations`.
- `Agent` includes default workspace tools (`read_file`, `write_file`, `edit_file`, `bash_command`); keep them scoped to the configured workspace and visible in run metadata/tool listings. `bash_command` is a read-only command allowlist: do not restore arbitrary shell execution, redirects, pipes, command substitution, network commands, or arbitrary interpreters.
- Never read `.env`; it may contain real third-party LLM API keys. Let commands load it without printing it.
- Keep code clean, deliberate, and organized; avoid duplicate helpers, orphan files, and abstraction for its own sake.
- Use minimal comments; prefer clear types and names.
- StateWeave SDK npm promotion: `development` branch publishes `stateweave@dev`, `uat` branch publishes `stateweave@uat`, and `main` publishes `stateweave@latest`. Use GitHub Environments `development`, `uat`, and `production`; do not skip promotion stages unless explicitly approved.
- Architecture thesis: immutable causal graph state replaces provider `messages[]`. Every model action records the exact compiled read set as parents. The runtime—not the model—creates content-addressed lineage for goals, inferences, tool calls/results, resource versions, protocol errors, and answers.
- The complete graph stays append-only. Deterministic projection combines the active frontier, current resource heads, recent evidence, bounded operational closure, lexical relevance, and a whole-graph digest. Supersession affects only projection; it never deletes source nodes.
- `AgentState` import must validate node identity, causal parent ordering, sequence integrity, and frontier references. Stateful calls serialize in invocation order and commit only on success; failed/aborted runs preserve diagnostic state on the error without overwriting committed state.
- `GraphFrame`, `GraphOps`, and `StateGraph` utilities remain low-level exports for graph construction, visualization, and historical artifact compatibility. The public `Agent` does not ask the model to author GraphOps and does not use GraphFrame as its memory engine.
- StateWeave runs should expose metadata and streaming internals: run id/timing/retry counts, tool list, exact compiled prompt, provider metadata such as stop reason/usage when available, output tokens, parsed GraphOps, worker scheduler events, retry errors, and final trace.
- Public `Agent` model output uses ordinary `TOOL_CALL {"name":"...","args":{...}}` or `FINAL:` envelopes. Execute only the first valid action, record its lineage automatically, and expose malformed/unsupported actions as protocol-error nodes.
- `/lab` (`web/`, `lab/server.mjs`, `Dockerfile.web`) is a read-only static site with no model access: a Data page built from Hugging Face samples by `lab/dataset-stats.py` (regenerate `web/public/datasets.json`, never hand-edit numbers) and a Hill Climb page for `/claude-api build-eval` and `/claude-api hillclimb` runs. Hill Climb runs load from `/data/hillclimb/*.json` or browser imports; never fabricate results.
