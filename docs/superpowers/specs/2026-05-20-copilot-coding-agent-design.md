# VS Code Copilot Coding Agent — Design Spec

**Date**: 2026-05-20
**Status**: Revisions in review (§1-§5 approved; §6-§9 revised across four review rounds; sixth-round self-audit applied)
**Type**: Greenfield

## 1. Goal

Build a VS Code Copilot Chat extension `@coder` that acts as a **Coding Executor** — given a task spec (natural language + `#file` references), it modifies code in the workspace through a multi-round agentic loop with self-repair, then leaves the result in the working tree for the user to review.

The agent is **not** a planner, spec author, or git operator. It executes well-scoped coding tasks under explicit constraints.

## 2. Non-Goals

- Spec authoring or requirements decomposition (handled upstream by humans or other agents).
- Long-running task scheduling, DAG orchestration, cross-session memory.
- No git write operations (commit / branch / push). Only read-only `git status` / `git diff` are allowed in the terminal allowlist for state inspection. PR creation is a separate, user-triggered action outside this spec.
- BYOK (bring-your-own-key). Only the VS Code Language Model API is supported.
- Multi-agent dispatch within the extension. The agent is a single chat participant.

## 3. Locked Decisions

| ID | Decision | Rationale |
|---|---|---|
| Q1 | VS Code Copilot extension (Chat Participant + Language Model Tools API) | Chosen platform |
| Q2 | Coding Executor role only | Smallest useful unit; planner / spec-agent live elsewhere |
| Q3 | Multi-round agentic loop with repair | Required for "generate → test → fail → repair" closure |
| Q4 | VS Code Language Model API (no BYOK) | Lowest friction, reuses Copilot subscription |
| Q5 | File edit + terminal execution tools | Required for repair loop to observe lint/test results |
| Q6 | Natural language + `#file` references | Combines free-form chat with structured spec input |
| Q7 | `.copilot/rules/*.md` with `AGENTS.md` as entry | Layered, on-demand rule loading |
| Q8 | Hard cap 5 iterations + soft stop on 2 rounds without progress | Bounded worst case + waste reduction |
| Q9 | Leave changes in working tree; user-triggered `gh pr create` later | Clean separation of coding and git |
| Q10 | Three-layer cache (long / mid / short term context) | Token budget discipline |
| Q11 | Fork `microsoft/vscode-extension-samples/chat-sample` | Minimal runnable starting point |

## 4. Architecture

```
┌──────────────────────────────────────────────────────┐
│ VS Code Copilot Chat (user types @coder ...)         │
└────────────────────────┬─────────────────────────────┘
                         │ ChatRequest (prompt + #file refs)
                         ▼
┌──────────────────────────────────────────────────────┐
│ Chat Participant: @coder                             │
│ ┌──────────────────────────────────────────────────┐ │
│ │ ContextBuilder (3-layer cache)                   │ │
│ │   long:  AGENTS.md + always-on rules             │ │
│ │   mid:   task spec + repo map + selected rules   │ │
│ │   short: per-turn tool outputs                   │ │
│ └──────────────────────────────────────────────────┘ │
│ ┌──────────────────────────────────────────────────┐ │
│ │ StateMachine (Coding Executor)                   │ │
│ │   PLAN → CODE ⇄ CODE' (nudge, ≤1) →               │ │
│ │     REPLAN? → VERIFY →                            │ │
│ │     REPAIR → DONE/ABORTED                         │ │
│ └──────────────────────────────────────────────────┘ │
│ ┌──────────────────────────────────────────────────┐ │
│ │ ToolRegistry (sole side-effect surface)          │ │
│ │   readFile / searchWorkspace                     │ │
│ │   applyEdit (workspace.applyEdit)                │ │
│ │   runShellCommand (allowlist + spawn + timeout)│ │
│ └──────────────────────────────────────────────────┘ │
└────────────────────────┬─────────────────────────────┘
                         │ vscode.lm.sendRequest()
                         ▼
                   VS Code LM API
```

**Boundaries**:

- Participant is the **sole entry point** for user interaction.
- StateMachine is the **sole control flow**. **State transitions are determined by code, not by model output.** Models contribute outputs (plans, edits, etc.) within the bounds each state defines, but never decide which state runs next.
- ToolRegistry is the **sole side-effect surface**. State implementations do not call `vscode.workspace.fs` directly.
- LM API calls happen **only inside state implementations**.

## 5. Components

### 5.1 Participant (`src/participant.ts`)

- Registers `@coder` via `vscode.chat.createChatParticipant`.
- Parses `ChatRequest`: prompt text, `#file` references, `#selection`.
- Calls ContextBuilder, then runs StateMachine, streaming output to chat UI.
- Honors `CancellationToken`.
- Does not call LM API or filesystem directly.

### 5.2 ContextBuilder (`src/context/builder.ts`)

```typescript
interface ContextBuilder {
  buildSystemContext(): Promise<SystemContext>;          // long
  buildTaskContext(req: ChatRequest): Promise<TaskContext>; // mid
  appendToolResult(result: ToolResult): void;            // short
  snapshot(): LayeredContext;
}
```

- Long layer loaded once at activation; cached until `deactivate`.
- Mid layer rebuilt per request; selects rules by detected task tags (db, ui, security, testing).
- Short layer is a per-request buffer cleared at `DONE` / `ABORTED`.

### 5.3 StateMachine (`src/sm/machine.ts` + `src/sm/states/*.ts`)

States: `PLAN | CODE | REPLAN | VERIFY | REPAIR | DONE | ABORTED`

- Holds `iteration` counter and `progressLog` (a `ProgressEntry[]` ring buffer; entry shape defined in §6.2).
- Transitions are explicit code, not model decisions.
- Each state's responsibilities defined in §6.
- Termination rules:
  - `iteration >= coder.maxIterations` (default 5) → `ABORTED(MAX_ITERATIONS)`
  - Last `coder.softStopWindow` (default 2) `progressLog` entries' signatures equal → `ABORTED(NO_PROGRESS)`
  - All `verify_cmds` exit 0 → `DONE`
- **Iteration accounting** (canonical list; resolves sixth-round audit M7):
  - Increments `iteration`: REPAIR entry, REPLAN entry, CODE→CODE' replan nudge re-entry.
  - Does **not** increment: PLAN's one-shot JSON repair retry (§6.5), LM transport retries (§7.3), readFile/applyEdit/runShellCommand tool calls within a single state.

```typescript
interface StateMachine {
  run(
    ctx: LayeredContext,
    stream: ChatResponseStream,
    cancel: CancellationToken
  ): Promise<TerminalState>;
}
```

### 5.4 ToolRegistry (`src/tools/registry.ts` + `src/tools/*.ts`)

Tools registered via `vscode.lm.registerTool`:

- `readFile(path)` — read file contents.
- `searchWorkspace(query, glob?)` — ripgrep-style search.
- `applyEdit(edits: WorkspaceEdit)` — apply edits via `vscode.workspace.applyEdit`. **New file creation is a two-step composition** in stable API: `WorkspaceEdit.createFile(uri, { ignoreIfExists: false })` followed by `WorkspaceEdit.insert(uri, new Position(0, 0), initialContents)` in the same edit. (The proposed `WorkspaceEditMetadata` `contents` field is not in stable API; do not depend on it.) Modifies existing files via `replace`/`insert`/`delete`. No separate `writeFile` tool is needed.
- `requestReplan(args: { add_files: string[]; add_new_files: string[]; reason: string })` — a tool the model calls when CODE encounters edits whose target is not in `ChangePlan.files ∪ ChangePlan.new_files`. The tool itself does not mutate state — it records the request on the run state. The state machine inspects the recorded request only when at least one `applyEdit` was rejected for plan-violation in the same CODE turn (see §6.4). Standalone calls without a corresponding rejection are recorded and ignored. Modeling REPLAN as a tool (rather than a structured response field) avoids the assumption that the LM API allows free-form structured data alongside tool calls.
- `runShellCommand(cmd, cwd?)` — run shell command, return `{stdout, stderr, exitCode, timedOut, durationMs}`. **Implementation uses Node.js `child_process.spawn`**, not `vscode.window.createTerminal` (the Terminal API does not expose stdout/stderr or exit codes). `cwd` defaults to `vscode.workspace.workspaceFolders[0].uri.fsPath`. Each invocation bound by `coder.terminalTimeoutMs` (default 120000 = 2 min). On timeout: send SIGTERM, wait 2s, SIGKILL if still alive; return `timedOut: true` with whatever stdout/stderr was captured. Timeouts are reported as `VerifyFailure` (signature uses the literal token `<TIMEOUT>` to ensure consecutive timeouts on the same command produce identical signatures and trigger soft stop).
  - **Spawn invocation shape**: do **not** pass `shell: true`. Tokenize with `shell-quote` (the same parser used by the allowlist, §5.4 below) and call `spawn(argv[0], argv.slice(1), { cwd, env, windowsHide: true, windowsVerbatimArguments: false })`. Reusing the parsed `argv` removes the second-parser problem (the shell would re-interpret operators we already rejected) and removes Windows `cmd.exe` quoting hazards. On Windows, `spawn` looks up `argv[0]` against `PATHEXT` automatically, so `npm` resolves to `npm.cmd`. The cost is that shell features (`~` expansion, brace expansion, env-var interpolation in the command string) are unavailable; users who need them must wrap the command in an `npm` script or equivalent — consistent with the §5.4 allowlist policy of rejecting `op` tokens.
  - **PATH and environment**: `env` is `{ ...process.env, ...userOverrides }` where `userOverrides` comes from `coder.terminalEnv` (a `Record<string, string>` setting, default `{}`). The extension host's `PATH` is what VS Code itself was launched with — for users who manage Node.js via `nvm` / `fnm` / `volta`, this can differ from their interactive shell `PATH`, causing `vitest: command not found` style failures even when the shell would resolve it. Document this as a known limitation in the README and surface it in the failure message when `spawn` returns `ENOENT`: "command not found in extension host PATH; if your runner is shell-managed (nvm/fnm/volta), launch VS Code from the same shell or set `coder.terminalEnv.PATH` explicitly."
  - **`cwd` policy**: always the workspace root (`workspaceFolders[0].uri.fsPath`). The agent does not track or use the user's interactive-terminal `cwd`. If a verify command is package-relative in a monorepo, the user must invoke it as `pnpm --filter <pkg> test` or supply `cwd` via the (model-callable) parameter. Workspace-root anchoring is required for the allowlist's path-resolution semantics to be predictable.
  - **User visibility**: each invocation is mirrored to a dedicated VS Code `Pseudoterminal` named "@coder verify" — the agent reads from `spawn`, the user watches from the terminal. Mirroring is best-effort; if the pseudoterminal write fails, the spawn result is still authoritative.
  - **Alternative considered**: `vscode.tasks` API + `onDidEndTaskProcess` provides exit codes via the Tasks panel, but stdout capture is awkward. Listed in §9 as a future option for users who prefer Tasks panel UX.

Constraints:

- All tool calls go through the registry; results piped into ContextBuilder's short layer (subject to short-layer caps in §6.3).
- `runShellCommand` checks `coder.terminalAllowlist`. Off-list commands prompt user confirmation.
- **Default allowlist** (subcommand-scoped): `npm test`, `npm run`, `pnpm test`, `pnpm run`, `yarn test`, `git status`, `git diff`, `tsc`, `eslint`, `vitest`, `jest`, `playwright`. Notably excluded by default: `npm install` / `pnpm install` / `yarn install` (network downloads, postinstall scripts, can exceed timeout, mutate `node_modules`); `npm publish`, `npm unpublish`, `npm version`, `git push`, `git commit`, `git checkout`, anything that mutates remote or branch state. Users who need install commands during a verify cycle can add them in settings, accepting the longer timeout and side effects.
- **Allowlist matching rule**: parse the command with the [`shell-quote`](https://www.npmjs.com/package/shell-quote) library to get a token array (handles quotes / escapes / nested operators correctly — naive whitespace split fails on `vitest --testNamePattern="foo; rm -rf /"`). The entry must match the leading tokens (prefix match on word boundaries). `git status` allows `git status --short` but not `git push`. Single-word entry like `tsc` allows any `tsc ...`. If `shell-quote` returns any token of type `'op'` (operators: `|`, `&&`, `||`, `;`, `>`, `<`, `>>`), or any control characters, or contains command substitution markers, the command is **not** considered allowlisted and prompts user confirmation. Rationale: pipe itself is benign, but `... | sh` / `... | curl` / `cmd && rm -rf` all depend on it; safer to require explicit confirmation. If a complex pipeline is genuinely needed, wrap it in an `npm` script and allowlist that script.

**Trust boundary** (must be documented in user-facing README): the allowlist is **not a sandbox**. Allowing `npm test` or `pnpm run build` means trusting whatever the workspace's `package.json` scripts execute — those scripts run with the extension host's privileges and can do anything the user can do. The allowlist's job is to prevent the *agent* from running off-allowlist commands without confirmation; it does **not** isolate the workspace's own scripts. If a user does not trust a workspace's `package.json` scripts, they should not be running `@coder` against that workspace.

### 5.5 RulesLoader (`src/rules/loader.ts`)

- Parses `AGENTS.md` to discover rule files under `.copilot/rules/`.
- Each rule file has frontmatter `tags: [...]`. Tags: `always`, `db`, `ui`, `security`, `testing`, `observability`, `architecture`.
- `selectRules(taskTags: string[]): string[]` returns rule files where any tag matches `taskTags` ∪ `['always']`.
- Missing rule files: warn, continue.
- **Missing `AGENTS.md` fallback**: when the configured `coder.rulesEntry` does not exist in the workspace, load a built-in default rule set (shipped with the extension) tagged `always`. Defaults cover: keep edits minimal, do not introduce new dependencies without justification, do not write secrets to source, do not weaken existing tests, prefer the project's existing patterns. The Participant streams a one-line notice on first activation in such workspaces: `ℹ no AGENTS.md found — using built-in defaults (see "@coder: Show Rules" command to view).` This makes empty long-layer impossible: every run has at least the defaults.

### 5.6 Configuration (`package.json` `contributes.configuration`)

- `coder.maxIterations` (default `5`)
- `coder.softStopWindow` (default `2`)
- `coder.maxReplansPerRun` (default `1`) — see §6.4 REPLAN state
- `coder.terminalAllowlist` (default: see §5.4)
- `coder.terminalTimeoutMs` (default `120000` — 2 minutes per command)
- `coder.terminalEnv` (default `{}`, type `Record<string, string>`) — environment overrides merged into `process.env` for spawned child processes; intended for `PATH` overrides when Node.js is shell-managed (nvm/fnm/volta). See §5.4.
- `coder.shortLayerSnapshotMaxFiles` (default `50`) — code snapshot capacity (per-path, deduped)
- `coder.shortLayerLogMaxEntries` (default `20`) — tool log FIFO size
- `coder.shortLayerEntryMaxChars` (default `8000`) — single-entry head/tail truncation threshold
- `coder.normalizeStrategy` (default `'aggressive'`, options `'aggressive' | 'conservative'`)
- `coder.rulesEntry` (default `AGENTS.md`)
- `coder.logLevel` (default `'info'`, options `'off' | 'info' | 'debug'`) — verbosity of the `@coder debug` OutputChannel; see §5.8.

### 5.7 Streaming output protocol

The Participant streams human-readable status to the chat UI through `ChatResponseStream`. Each state emits a fixed set of markers so the UX is predictable.

| State | Stream output |
|---|---|
| (entry) | `🟢 starting: <user prompt summary>` |
| PLAN end (success, `cmds`) | Markdown block: bold `summary`, bullet list of `files`, bullet list of `new_files` (if any), code block with `verify_cmds` |
| PLAN end (success, `none`) | Same as above but the verify section is replaced with a callout: `> ⚠️ verification skipped — <verify_skip_reason>. Inspect changes in Source Control before accepting.` Rendered as a blockquote so it visually pops; the `none` strategy is intentionally surfaced loudly because it removes the loop's safety net. |
| PLAN end (BAD_PLAN) | `❌ plan rejected: <reason>` followed by raw model output in a code block, head/tail truncated to `coder.shortLayerEntryMaxChars` (default 8000) with a `… [truncated <K> chars] …` marker so a pathological multi-megabyte response cannot flood the chat surface |
| CODE per applyEdit | `✏️ <relative path>` (one line per file successfully edited); failures: `⚠️ <path> failed: <ToolError>` |
| REPLAN nudge (§6.4) | `↩ replan nudge: edits outside plan — <paths>; asking the model to choose` |
| REPLAN | `🔄 replan: adding <files> + <new_files> — <reason>` (one line; REPLAN is a code-driven merge with no LM call, see §6.4) |
| VERIFY per cmd | each command is rendered as **two adjacent stream chunks**: first the start line `▶ <cmd>` (terminated with newline), then on completion a status line `  ↳ ✅` / `  ↳ ❌ (exit <code>)` / `  ↳ ⏱ TIMEOUT`. The two-chunk shape is deterministic against `ChatResponseStream`'s append-only contract — no buffering of the start line, no in-place mutation. |
| REPAIR | `🔁 retry <iteration>/<max>: <signature first 8 chars> — <first failure cmd>` |
| DONE (`cmds`) | `✅ done — <N> files changed; review in Source Control` (or compare files manually if git is not initialized) |
| DONE (`none`) | `✅ done — <N> files changed (⚠️ verification was skipped: <verify_skip_reason>); review in Source Control` — the skip reminder is repeated at DONE so a user scanning only the result line still sees it |
| ABORTED | `⛔ aborted: <reason>` followed by the per-reason template (§7.2) |

Long outputs (e.g. failing `stderr`) are folded behind `<details>` blocks so the chat surface stays scannable. Markdown links to changed files use `vscode://` URIs so a user click jumps straight to the file.

### 5.8 Debug logging (`src/debug/log.ts`)

A dedicated `vscode.OutputChannel` named `@coder debug` records every state transition, tool call, and LM call for local diagnostics. **No outbound telemetry**; logs stay on the user's machine.

What gets logged (each entry = one line, JSON for grep-ability):

- `state.enter` / `state.exit` with state name, iteration, replanCount, timestamp
- `tool.call` with tool name, args summary (paths only, no file contents), result kind, durationMs
- `lm.call` with role, message count, response kind (text / tool-call / both), durationMs, tokensIn/Out (if available)
- `transition` with from-state, to-state, reason
- `abort` with `AbortReason` payload

What is NOT logged: file contents, model output text, user prompts beyond the first 80 chars, secrets. The point is "why did the run go this way," not "what did the model say."

Verbosity controlled by `coder.logLevel` (default `'info'`, options `'off' | 'info' | 'debug'`). Debug adds raw arg payloads (still no file contents). Off disables the channel entirely for users who find it noisy.

This addresses the third-round review item #19: in production, "why did this run go to REPAIR instead of DONE" is a recurring debugging question that requires structured visibility into transitions.

## 6. Data Flow

### 6.1 Happy path

```
User: @coder 实现积分兑换 #file:specs/points.yaml
  │
  ▼
Participant
  ├─ buildSystemContext()      → long layer (cached, watcher-driven dirty flag — §6.3)
  ├─ buildTaskContext(req)     → mid layer
  └─ machine.run(ctx, stream, cancel)
        │
        ▼
   PLAN ─── LM call → ChangePlan{summary, files, new_files,
        │                         verify_cmds, verify_strategy, task_tags}
        ▼
   CODE ─── LM call (readFile/applyEdit available) → edits applied
        │
        ├── verify_strategy === 'none' ──────────────► DONE  (skip VERIFY)
        │
        ▼
   VERIFY ── runShellCommand(verify_cmds, serial, timeout) → VerifyResult
        │
        ▼ pass
       DONE  (changes left in working tree;
              user reviews via VS Code Source Control panel,
              accepts or discards individual hunks there)
```

### 6.2 Repair path

```
   VERIFY ── failed
        │
        ▼
   REPAIR
     ├─ compute failure signature for each input (VerifyFailure from
     │   VERIFY, or synthetic CODE_TOOL_FAIL from §6.4's CODE→REPAIR
     │   partial-success / all-failed routing)
     ├─ append RepairContext{failures, signature, attempt} to short layer
     ├─ append ProgressEntry{signature, failureSummary, cmd, exitCode,
     │   timedOut, timestamp} to progressLog (§6.2 entry shape below)
     ├─ stale-snapshot invalidation: for any path that produced an
     │   `applyEdit` conflict in the just-finished CODE step, evict its
     │   entry from the short-layer code-snapshot map (§6.3) so the next
     │   CODE round cannot reuse a stale baseline
     ├─ iteration++
     └─ transition:
          iteration >= coder.maxIterations           → ABORTED(MAX_ITERATIONS)
          last coder.softStopWindow signatures equal → ABORTED(NO_PROGRESS)
          else                                       → CODE
```

**ProgressEntry shape** (resolves fifth-round review #9): `progressLog` stores objects, not raw signature strings, so `ABORTED(NO_PROGRESS)` rendering has full context without re-reading the short-layer log:

```typescript
interface ProgressEntry {
  signature: string;        // 16-hex sha256 prefix; the comparison key for soft-stop
  failureSummary: string;   // first 200 chars of normalized stderr (or "<TIMEOUT>" / "<CODE_TOOL_FAIL: paths>")
  cmd: string;              // verify_cmd that failed, or synthetic "CODE_TOOL_FAIL" sentinel
  exitCode: number;         // -1 for timeout, -2 for synthetic CODE_TOOL_FAIL
  timedOut: boolean;
  timestamp: number;        // Date.now() at REPAIR entry; used in the ABORT render to show cadence
}
```

Soft-stop comparison still keys on `signature` only (the whole point of normalization). The other fields are for the human-facing render: when `NO_PROGRESS` fires, the ABORT message prints both entries' `cmd` + `failureSummary` + delta (`Δ <N>s`) so the user immediately sees what loop was stuck. Capacity is bounded by `coder.softStopWindow + 3` entries (we only need the most recent to compare; the +3 is for the render context).

REPAIR itself does **not** call the LM. Its job is bookkeeping and termination.
The next CODE round picks up `RepairContext` from the short layer and **must**
inject it into its prompt as "previous attempt failed because: …; current
edits do not address: …". This makes the model's task in repair rounds
explicitly different from a fresh CODE round.

**Stale-snapshot guard** (resolves third-round review #4): when a CODE step
produces `applyEdit` conflicts (the file changed since the snapshot the model
was reading from), the next CODE round's prompt **prepends a hard directive**
to the rebuilt short layer for each invalidated path: "File `<path>` changed
on disk since your last view; you MUST call `readFile('<path>')` before
proposing edits to it. Edits proposed without a fresh read will be rejected."
The state machine enforces this by tagging each invalidated path in
`RunState.staleAfterRepair` and rejecting `applyEdit` for any path in that set
that has not been re-read in the current CODE turn (`ToolError` →
re-enters REPAIR). The set clears on successful re-read or on transition out
of REPAIR.

### 6.3 Cache layer lifecycle

| Layer | Filled | Read | Discarded |
|---|---|---|---|
| Long | activation (and on rules-file change events) | every LM call (system prompt) | extension deactivate |
| Mid | per `buildTaskContext` | every LM call | request end |
| Short — code snapshots | `readFile` results, `applyEdit` post-image | every LM call (model's view of current code) | DONE / ABORTED |
| Short — tool log | `searchWorkspace` results, `runShellCommand` output, `applyEdit` ack/error, `RepairContext` | next LM call | DONE / ABORTED |

**Why short layer is split** (resolves second-round review #4): if both code state and tool logs share one FIFO, late-loop REPAIR rounds can evict the original code snapshots — the model then hallucinates a baseline. The split keeps code state stable while letting transient log entries roll over.

**Long layer freshness via watcher** (resolves second-round review #5): instead of `stat`-ing rules files on every LM call, register file-system watchers at activation. Use `vscode.RelativePattern` rooted at `workspaceFolders[0]` (cross-platform glob behavior; bare `**/...` strings vary across platforms): `new vscode.RelativePattern(folder, 'AGENTS.md')` and `new vscode.RelativePattern(folder, '.copilot/rules/**')`. On any change/create/delete event, set a `dirty` flag. The next `buildSystemContext()` checks the flag, rebuilds long layer if set, then clears the flag. Zero I/O on the LM call hot path; works correctly on WSL, remote containers, and network-mounted workspaces where `stat` can be slow.

**Mid-run rule edits**: rule files edited *during* an in-flight run do **not** affect the current run — the long layer was snapshotted at the start of the request via `buildSystemContext()` and is read by reference for the duration. The watcher's `dirty` flag is consulted at the *next* request entry, so changes take effect on the next run. This avoids non-deterministic behavior where a REPAIR round suddenly sees different rules than its preceding CODE round.

**Short — code snapshots** (capacity rules):
- Indexed by workspace-relative path. New `readFile`/`applyEdit` for the same path overwrites the prior entry.
- Capacity is **dynamic**: `effectiveCap = Math.max(coder.shortLayerSnapshotMaxFiles, plan.files.length + plan.new_files.length + 20)`. The `+20` headroom covers neighbour files the model reads for context (imports, tests, sibling modules). The static default (50) is the floor for tasks where the plan is small but exploration is wide; the dynamic ceiling kicks in for monorepo-scale plans where 50 would evict declared files mid-loop.
- When exceeded, evict the path that was *touched* (read or edited) least recently. (Not pure FIFO — touch order is the lifetime signal.) Paths in `plan.files ∪ plan.new_files` are **pinned**: they cannot be evicted while the plan still references them, even if untouched. This prevents the eviction policy from dropping a declared file the model hasn't re-read recently but is about to edit.
- Per-entry size still bounded by `coder.shortLayerEntryMaxChars` (head/tail truncation, see below).

**Short — tool log** (capacity rules):
- Plain FIFO. Capacity = `coder.shortLayerLogMaxEntries` (default 20). Oldest evicted.
- Per-entry size: outputs longer than `coder.shortLayerEntryMaxChars` (default 8000) are head/tail truncated — keep first 4000 + last 4000 chars, replace middle with `… [truncated <K> chars] …`. Truncation flagged in entry metadata for debugging.

**Why these caps**: the code-snapshot cap (50 files) is generous because a typical task touches < 10 files; only pathological wide-context tasks approach the limit. The log cap (20 entries) is tight because logs are noise: a 5-iteration repair loop produces ~15 entries (PLAN + 5×CODE + 5×VERIFY + ~5 misc), and we want the most recent ones to fit comfortably.

### 6.4 State transition guards

States: `PLAN | CODE | REPLAN | VERIFY | REPAIR | DONE | ABORTED`

- `PLAN → CODE`: requires valid `ChangePlan` (§6.5). Else `ABORTED(BAD_PLAN)`.
- `CODE → VERIFY`: routing depends on edit outcome (resolves sixth-round audit C1):
  - **All proposed edits succeeded** → VERIFY.
  - **Partial success** (≥1 succeeded, ≥1 failed with `ToolError` conflict/lock/etc.) → REPAIR. Reason: VERIFY against a half-applied workspace would burn an iteration on a known-broken state; REPAIR's job is exactly to absorb the known-broken edits and re-plan with fresh context. Successful files are kept on disk (§7.4); the synthetic CODE-fail signature is appended so soft-stop tracks repeated partial failures.
  - **Zero edits in response** (empty CODE output) → `ABORTED(NO_EDITS)`. REPAIR cannot rescue "model did nothing"; this is a planning or context failure.
  - **All proposed edits failed** with `ToolError` → REPAIR (one retry chance), not `ABORTED`. Conflicts often resolve on a fresh read of the current file state.
  - For the partial-success and all-failed cases, the state machine **synthesizes** a failure signature as `sha256("CODE_TOOL_FAIL\n" + sortedFailedPaths.join("\n"))` truncated to 16 hex chars and appends a `ProgressEntry` (§6.2) with `cmd: "CODE_TOOL_FAIL"`, `exitCode: -2`, `failureSummary: "<CODE_TOOL_FAIL: " + sortedFailedPaths.join(",") + ">"`. This ensures a CODE-only loop (e.g., the model keeps proposing the same broken edit) still trips soft-stop after `coder.softStopWindow` identical iterations.
- `CODE → REPLAN`: triggered when **all** of these hold:
  - At least one `applyEdit` was rejected because the target path is not in `ChangePlan.files` ∪ `ChangePlan.new_files`.
  - The model invoked the `requestReplan` tool (see §5.4) naming the missing paths and a one-line reason. (REPLAN is a tool call, not a free-form structured field, so it travels alongside `applyEdit` in the same response without a separate parsing path.)
  - And `runState.replanCount < coder.maxReplansPerRun` (default 1).
- `CODE → CODE'` (one-shot replan nudge, resolves fifth-round review #4): when an `applyEdit` was rejected for plan-violation but the model **did not** invoke `requestReplan`, the state machine does not abort immediately. Instead, if `runState.replanNudges < 1` (one nudge per run), it consumes one `iteration`, sets `runState.replanNudges = 1`, and re-enters CODE with an injected directive: `"Your previous response edited files outside the plan (<paths>). To extend the plan, call the requestReplan tool with the missing paths. To stay within the plan, do not edit those files. Choose now."` If the next CODE step still has plan-violations and no `requestReplan` call → `ABORTED(BAD_PLAN)`. The nudge is a single technical correction for a known LM omission failure mode (forgetting a structured tool call); it is rate-limited so a misbehaving model cannot use it to extend the loop.
- `CODE → DONE`: shortcut path when `ChangePlan.verify_strategy === 'none'` (see §6.5). Skips VERIFY entirely. **Guard**: requires at least one successful `applyEdit` in this CODE step (same `successfulEditCount > 0` predicate that gates `CODE → VERIFY`). Strategy `'none'` does not unlock a zero-edit success — a docs-only plan that produces no file changes is still `ABORTED(NO_EDITS)`.
- `REPLAN → CODE`: REPLAN is a **code-driven merge**, not an LM call (resolves sixth-round audit M5). The model already supplied `add_files` / `add_new_files` / `reason` via the `requestReplan` tool; REPLAN merges those into `plan.files` / `plan.new_files` (set-union semantics, dedupe), validates the resulting plan against §6.5, then resumes CODE. `verify_strategy`, `verify_cmds`, `verify_skip_reason`, `summary`, and `task_tags` are preserved byte-for-byte — REPLAN cannot weaken verification by construction. Increment `runState.replanCount` and `runState.iteration`. If the merged plan fails §6.5 validation (e.g., `add_new_files` contains a path that already exists in `plan.files`, or paths violate workspace-relative format) → `ABORTED(BAD_PLAN)`. Skipping the second LM call shaves a round-trip and removes a class of "the model rewrote the plan in unexpected ways" failure modes; the original `requestReplan` tool call is the model's only chance to influence the amendment.
- `VERIFY → DONE`: all `verify_cmds` exit 0 (and not timed out).
- `VERIFY → REPAIR`: any `verify_cmd` failed or timed out.
- `REPAIR → CODE`: `iteration < coder.maxIterations` AND last `coder.softStopWindow` signatures are not all equal.
- `REPAIR → ABORTED`: hard cap or soft stop triggered.

**Why REPLAN exists** (resolves second-round review #6): rigid plans abort the run when the model discovers a missing file dependency mid-CODE; allowing the model to silently expand the plan would erase the "models do not decide next steps" boundary. REPLAN is a narrow, accounted-for crack in the plan's rigidity: it is a discrete, code-driven transition (not model self-direction), it is rate-limited per run, and it cannot weaken verification.

### 6.5 ChangePlan schema

PLAN must produce a JSON object matching this schema. Validation rejects anything else.

```typescript
interface ChangePlan {
  summary: string;                 // one-line description, shown to user
  files: string[];                 // existing files to modify (workspace-relative paths)
  new_files: string[];             // files to create; must be non-empty to permit creation
  verify_strategy: 'cmds' | 'none';
  verify_cmds: string[];           // required when strategy='cmds', else must be []
  verify_skip_reason?: string;     // required when strategy='none', e.g. "docs only"
  task_tags: TaskTag[];            // drives mid-layer rule selection in §5.5
}

type TaskTag = 'db' | 'ui' | 'security' | 'testing' | 'observability' | 'architecture';
```

**CODE-state response shape**: when CODE invokes the LM, the model responds with a sequence of tool calls drawn from the §5.4 registry (`readFile`, `searchWorkspace`, `applyEdit`, `runShellCommand`, `requestReplan`). To request a REPLAN (§6.4), the model invokes the `requestReplan` tool (defined in §5.4) with arguments:

```typescript
interface RequestReplanArgs {
  add_files: string[];             // existing files the plan missed
  add_new_files: string[];         // new files the plan missed
  reason: string;                  // why the original plan was insufficient
}
```

A `requestReplan` call is a no-op at tool-execution time (it records the request into `RunState.replanRequest`); the state machine inspects the recorded request only when at least one `applyEdit` was rejected for plan-violation in the same CODE step. A `requestReplan` call with no plan-violation rejection is ignored, and a plan-violation with no `requestReplan` call goes to `ABORTED(BAD_PLAN)`. Routing through a tool (rather than a free-form JSON field) means REPLAN does not require a separate response-parsing path and works uniformly across LM providers that do not support structured outputs alongside tool calls.

**RunState** (held by the StateMachine, not the model):

```typescript
interface RunState {
  iteration: number;             // bumps in REPAIR and REPLAN
  replanCount: number;           // bumps in REPLAN, capped by coder.maxReplansPerRun
  replanNudges: number;          // bumps when CODE re-enters CODE for the one-shot replan nudge (§6.4); capped at 1
  progressLog: ProgressEntry[];  // last N entries (verify failures + synthetic CODE-fail signatures); see §6.2
  plan: ChangePlan;              // current plan; mutated only by REPLAN, never by CODE
  replanRequest?: RequestReplanArgs; // populated by `requestReplan` tool during CODE; cleared on each new CODE step
  staleAfterRepair: Set<string>; // workspace-relative paths invalidated by REPAIR (§6.2 stale-snapshot guard)
}
```

`replanRequest` is set when the model invokes `requestReplan` and read by the state machine after the CODE step completes. It is cleared at the start of every CODE step (and after a successful REPLAN amendment) so a stale request from an earlier iteration cannot drive a transition.

**Validation rules**:
- `summary` is non-empty.
- If `verify_strategy === 'cmds'`: `verify_cmds` is non-empty AND every entry passes allowlist matching (§5.4) at PLAN time. Failing any of these → `ABORTED(BAD_PLAN)` with the offending command. Validating at PLAN time prevents the loop from getting stuck on user confirmation prompts mid-VERIFY.
- If `verify_strategy === 'none'`: `verify_cmds` must be `[]` AND `verify_skip_reason` must be non-empty AND `verify_skip_reason.trim().length >= 12` AND match `/\b(docs?|readme|comment|format(?:ting)?|rename|whitespace|typo)\b/i`. The keyword whitelist is intentionally narrow: `'none'` is reserved for changes that cannot meaningfully be tested. Plans that fail the keyword check → `ABORTED(BAD_PLAN)` so the model is forced to either justify with a recognized category or fall back to `'cmds'`. The skip reason is also surfaced in chat (§5.7) so users can audit it. **Whitelist evolution policy**: any addition to this regex requires a design-review note in the spec — the narrowness is the safety property, and broadening it silently would erode the loop's verification guarantee. Legitimate-looking categories that are intentionally excluded today (config-only changes, test-fixture data updates, build-script bumps) should use `'cmds'` with a fast no-op-style verify (e.g., `tsc --noEmit`) rather than `'none'`.
- `new_files` semantics: empty array means CODE may not create files (modify-only); non-empty means CODE may create exactly the listed files. Any new-file creation outside `new_files` during CODE is a `ToolError` (path-not-declared); if the model also invokes the `requestReplan` tool (§5.4) in the same CODE turn, this is a candidate REPLAN trigger (see §6.4).
- **VERIFY-time allowlist re-check** (resolves fifth-round review #3, refined by sixth-round audit C3): PLAN-time allowlist validation is necessary but not sufficient — CODE can edit `package.json` scripts (or any file that resolves a `verify_cmd`) between PLAN and VERIFY, and the new script body bypasses the original check. Real-world `test` scripts are commonly compound (`tsc --noEmit && vitest run`, `eslint . && jest`), so re-running the full allowlist matcher would falsely reject most projects after any `package.json` edit. The check is therefore **delta-based**:
  1. **Trigger**: CODE modified `package.json` / `pnpm-workspace.yaml` / `.npmrc` / `.yarnrc.yml`, AND at least one `verify_cmd` has leading token `npm` / `pnpm` / `yarn` / `npx` / `pnpx`.
  2. **Diff**: read both the pre-CODE and post-CODE `package.json` (the pre-CODE copy is preserved as a code snapshot in the short layer the moment CODE starts editing it, §6.3). For each `verify_cmd` resolved to a `scripts` entry, compute the parsed-token diff.
  3. **Decision**:
     - Script body byte-identical to pre-CODE → no prompt (compound operators that existed before VERIFY are grandfathered).
     - Script body changed but the **leading token** is still allowlisted (e.g., `vitest run` → `vitest run --reporter=verbose`) and no **new** `op` tokens were introduced → no prompt.
     - Script body introduced a new `op` token (`|`, `&&`, `||`, `;`, `>`, `<`, `>>`, backticks, `$(...)`) that wasn't in the pre-CODE body, OR the leading token changed to a non-allowlisted command, OR the script now invokes a path-relative binary (`./scripts/foo`, `node ./...`) → prompt the user with a diff view of the script body; on denial, → `ABORTED(TOOL_DENIED)`.
  4. **Fail-safe**: if the pre-CODE snapshot is unavailable (e.g., `package.json` was created during CODE, so there is no "before"), fall back to running the new body through the full PLAN-time matcher and prompt on any operator. New scripts get the strict treatment; pre-existing compound scripts are grandfathered.
  
  The REPAIR prompt also includes a hard rule: "do not modify `package.json` `scripts`, `pnpm-workspace.yaml`, or shell-config files; they affect verification trust." This rule is advisory (the model can still violate it), but the dirty-check provides the technical enforcement.
- **REPLAN amendment validation**: REPLAN is a code-driven merge (§6.4), not an LM call. The merged plan's `files` is `priorPlan.files ∪ requestReplan.add_files` and `new_files` is `priorPlan.new_files ∪ requestReplan.add_new_files` (deduped). All other fields (`verify_strategy`, `verify_cmds`, `verify_skip_reason`, `summary`, `task_tags`) are preserved byte-for-byte. Then the merged plan is re-validated against the rules above (workspace-relative paths, no path appearing in both `files` and `new_files`, etc.). Any validation failure → `ABORTED(BAD_PLAN)` with the offending path. This makes "REPLAN cannot weaken verification" a structural property: there is no code path that lets verification fields change during REPLAN.

**JSON parsing repair**: LM JSON output is unreliable (missing brackets, trailing commas, hallucinated fields). The PLAN state allows **one** repair attempt:

1. Try `JSON.parse` on the model output (after stripping markdown fences).
2. On failure, send the raw output + parse error back to the LM with a "fix this JSON to match the schema, return JSON only" prompt.
3. If the second attempt also fails to parse or fails schema validation → `ABORTED(BAD_PLAN)`.

This repair attempt does **not** count against `iteration` (it's a PLAN-internal retry, not a repair-loop round). If the LM API exposes a structured-output / JSON mode flag, prefer that over free-form prompting.

### 6.6 Failure signature

```typescript
import { createHash } from 'node:crypto';

function signatureOf(failure: VerifyFailure, strategy: NormalizeStrategy): string {
  const body = failure.timedOut
    ? `${failure.cmd}\n<TIMEOUT>`                      // timeouts always collide on same cmd
    : `${failure.cmd}\n${normalize(failure.cmd, failure.stderr, strategy)}`;
  return createHash('sha256').update(body).digest('hex').slice(0, 16);
}

type NormalizeStrategy = 'aggressive' | 'conservative';
type Runner = 'vitest' | 'jest' | 'eslint' | 'tsc' | 'unknown';

// Runner detection: prefer stderr content over the command string. The command alone is
// unreliable because `npm test` / `pnpm test` / `yarn test` are wrappers that delegate to whatever
// the package's `test` script invokes (vitest, jest, mocha, etc.). We sniff the stderr first and
// fall back to the command tokens only when stderr gives us no signal.
function detectRunner(cmd: string, stderr: string): Runner {
  // Stderr-content sniffs (ordered by specificity).
  if (/Vitest|vitest\/dist|RUN  v\d+\.\d+/.test(stderr)) return 'vitest';
  if (/Jest|PASS\s|FAIL\s.+\.test\.|Tests:\s+\d+ failed/.test(stderr)) return 'jest';
  if (/\d+:\d+\s+(error|warning)\s+\S+.*\([\w/-]+\)\s*$/m.test(stderr)) return 'eslint';
  if (/error TS\d+:/.test(stderr)) return 'tsc';

  // Command-token fallback (only fires when stderr was empty or unrecognized).
  if (/\bvitest\b/.test(cmd)) return 'vitest';
  if (/\bjest\b/.test(cmd)) return 'jest';
  if (/\beslint\b/.test(cmd)) return 'eslint';
  if (/\btsc\b/.test(cmd)) return 'tsc';
  return 'unknown';
}

// Strip the wrapper prelude that npm/pnpm/yarn emit before delegating to the actual runner:
//   > project@1.0.0 test
//   > vitest run
// These lines change with version and pollute the signature; remove them before extraction.
//
// Important: only strip the *contiguous leading block* that matches the npm-script-echo shape.
// A line that starts with "> " in the middle of the output is almost certainly real diagnostic
// content (some custom tools prefix their messages with "> ") and must be preserved.
function stripWrapperPrelude(lines: string[]): string[] {
  let i = 0;
  while (
    i < lines.length &&
    (lines[i].trim() === '' ||
      // npm/pnpm script-echo shape: "> " followed by either a package@version+script header
      // or a single command-line. We accept at most 2 such "> " lines (the header and the
      // delegated command echo) before requiring real content.
      /^>\s/.test(lines[i]) ||
      /^[\w-]+@\S+\s+\S+/.test(lines[i].trim()))
  ) {
    i++;
    // Cap the prelude at 4 lines (blank + header + ">" echo + blank). Beyond that, treat the
    // remaining "> " lines as real output, not script echo.
    if (i >= 4) break;
  }
  const stripped = lines.slice(i);
  // Safety valve: if stripping leaves nothing, the prelude detector mis-fired (or the entire
  // output was script-echo shaped). Fall back to the original lines so the signature has
  // *something* to hash; better a noisy signature than a collapsed one.
  return stripped.length > 0 ? stripped : lines;
}

// Banner lines are progress / structure indicators that don't identify the failure.
// Includes plain separators, "Running tests...", PASS/FAIL summary lines, vitest's tree glyphs,
// jest's progress, and lines that are pure decoration.
const BANNER_PATTERNS: RegExp[] = [
  /^[=\-.\s]+$/,                              // ===, ---, ..., whitespace
  /^(?:Running|Starting|Executing)\s+/i,      // "Running tests..."
  /^(?:PASS|FAIL|RUNS|SKIP)\s+/,              // jest per-file status banners
  /^\s*[❯✓✗×]\s/,                              // vitest/jest tree glyphs
  /^Test Files?\s/,                            // vitest summary
  /^Tests?\s+\d+\s+(?:passed|failed|skipped)/i,
  /^Duration\s/,                                // vitest "Duration  1.23s"
  /^Snapshots:\s/,                              // jest snapshot summary
  /^Time:\s/,                                   // jest "Time: 1.234s"
  /^Ran all test suites/,                       // jest tail
];

function isBanner(line: string): boolean {
  return BANNER_PATTERNS.some(re => re.test(line));
}

function extractRelevant(runner: Runner, lines: string[]): string[] {
  switch (runner) {
    case 'vitest':
    case 'jest': {
      // Keep AssertionError, "Expected"/"Received", "expect(", and stack frames pointing into the workspace.
      const matched = lines.filter(l =>
        /AssertionError|Expected:|Received:|expect\(|^\s+at .+\.(t|j)sx?:/.test(l)
      );
      // Empty-extraction guard: vitest/jest can fail without an assertion line (timeout exceeded,
      // unhandled rejection, beforeAll throw). Falling back to "" would collapse all such failures
      // to one signature; instead, fall back to the unknown-runner extraction so the signature
      // tracks whatever diagnostic the runner did emit.
      return matched.length > 0 ? matched : extractRelevant('unknown', lines);
    }
    case 'eslint':
      // ESLint formatters vary: 'stylish' emits "  1:5  error  ..." (leading space), 'compact' emits
      // "<file>: line 1, col 5, Error - ...", 'codeframe' emits "error: ... at <file>:1:5". Match the
      // common "<line>:<col>  (error|warning)" pair anywhere on the line, plus the "<N> problem(s)" tail.
      return lines.filter(l =>
        /\b\d+:\d+\b.*\b(error|warning)\b/i.test(l) ||
        /^\s*\d+\s+problems?\b/.test(l)
      );
    case 'tsc':
      // tsc emits "<file>(<line>,<col>): error TS<num>: <msg>" (with parens) or
      // "<file>:<line>:<col> - error TS<num>: <msg>" (with --pretty). Match both.
      return lines.filter(l => /\berror TS\d+:/.test(l));
    case 'unknown':
    default:
      // Unknown runner: take first 8 non-banner lines.
      return lines.filter(l => l.trim() && !isBanner(l)).slice(0, 8);
  }
}

function normalize(cmd: string, text: string, strategy: NormalizeStrategy): string {
  const rawLines = text.split('\n');
  const unwrapped = stripWrapperPrelude(rawLines);
  const runner = detectRunner(cmd, text);
  const relevant = extractRelevant(runner, unwrapped);
  // Cap at 8 lines after extraction so a noisy failure does not blow the signature input out.
  let t = relevant.slice(0, 8).join('\n');

  // Conservative: strip only timestamps and absolute paths.
  t = t.replace(/[A-Z]:\\[^\s:]+|\/(?:Users|home|workspaces|tmp)\/[^\s:]+/g, '<path>');
  t = t.replace(/\d{4}-\d{2}-\d{2}T[\d:.Z]+/g, '<ts>');

  if (strategy === 'aggressive') {
    // Also collapse line/column numbers and hex addresses, lowercase.
    t = t.replace(/:\d+(:\d+)?/g, ':<n>');
    t = t.replace(/\b0x[0-9a-f]+\b/gi, '<hex>');
    t = t.toLowerCase();
  }

  return t;
}
```

**Why runner-aware**: the previous "first 3 lines of stderr" heuristic produced false collisions for runners that print a banner before the actual failure (vitest header, jest progress) and false negatives for runners that emit one error per line (eslint, tsc) where line 4+ contains the only signal. Detecting the runner from the *stderr content* (not just the command, since `npm test` / `pnpm test` / `yarn test` are opaque wrappers) and pulling the runner's failure-shaped lines makes the signature track the actual diagnostic.

**Wrapper handling** (resolves fourth-round review #7): `stripWrapperPrelude` removes the `> project@1.0.0 test` / `> vitest run` lines that npm-family wrappers emit, and `detectRunner` sniffs stderr before falling back to command tokens. Together they make `npm test` produce the same signature as a direct `vitest` invocation against the same failure.

**Empty-extraction guard** (resolves fourth-round review #8): vitest/jest can fail without an assertion-shaped line — a `--testTimeout` exceeded, an unhandled promise rejection, a `beforeAll` throw. The previous `filter` would return `[]` and the signature would collapse to `sha256("<cmd>\n")`, falsely tripping `NO_PROGRESS`. The guard falls back to the unknown-runner extraction, preserving whatever diagnostic the runner did emit.

**Banner expansion** (resolves fourth-round review #9): the unknown-runner fallback now uses `BANNER_PATTERNS` to filter out PASS/FAIL summary lines, vitest tree glyphs, jest progress, and timing tails — not just pure separators. This widens stability without changing the "first 8 non-banner lines" contract.

**Type safety** (resolves fourth-round review #10): `extractRelevant` accepts the literal `Runner` union (not `string`), so adding a runner without a corresponding `case` is a compile error rather than a silent fall-through to unknown extraction.

**Strategy default**: `coder.normalizeStrategy = 'aggressive'`. Aggressive maximizes signature stability (good for soft-stop detection) at the cost of occasional false collisions. Conservative is for users seeing false `NO_PROGRESS` aborts on tasks where line/column changes really do represent progress.

**False-positive escape hatch**: when soft stop fires, the rendered ABORT message includes both rounds' raw `stderr` (un-normalized, side-by-side or as a small diff) so the user can immediately see whether the two failures were genuinely the same. If they look different, the user can switch to `'conservative'` and rerun.

## 7. Error Handling

### 7.1 Error categories

Errors are conditions that abort or pause the run. `VerifyFailure` is intentionally not in this table — it is the normal **driver** of REPAIR (a control-flow signal, not an error). It is documented separately in §7.1.1.

| Category | Source | Recoverable | Example |
|---|---|---|---|
| InputError | Participant | No | `#file` not found, empty prompt |
| ContextError | ContextBuilder | No | Malformed `AGENTS.md` |
| PlanError | PLAN | One repair attempt (§6.5) | Model output not valid `ChangePlan` |
| ToolError | ToolRegistry | See sub-rules below | `applyEdit` conflict, off-allowlist denied |
| SystemError | Tool runtime / FS | No | Disk full, EACCES, ENOSPC, OS-level child-process failure |
| LMError | LM API | Network/timeout: 2 retries; refusal/quota: no | quota, network, refusal |
| UserCancel | CancellationToken | — | user pressed stop |

**ToolError sub-rules**:
- `applyEdit` conflict (target file changed since last read) → REPAIR. Next CODE round re-reads file state.
- `applyEdit` rejected because target outside `files`/`new_files` declaration → routed by §6.4's `CODE → REPLAN` / `CODE → CODE'` / `CODE → ABORTED(BAD_PLAN)` ladder. Not a flat abort — the model gets one chance to call `requestReplan` (REPLAN), or one nudge round (CODE') if it forgot, before the run aborts. See §6.4 for the full guard.
- `runShellCommand` user denial (off-allowlist + user clicked "deny") → ABORTED(TOOL_DENIED).
- `runShellCommand` allowlist match but command exits non-zero → that's a `VerifyFailure` (§7.1.1), not a `ToolError`.

**SystemError**: filesystem IO errors (disk full, permission denied, file not found at the OS level after pre-flight succeeded) and child-process spawn failures (ENOENT for the shell binary, EAGAIN, OS resource exhaustion). These don't recover from a fresh CODE round and are not the model's fault, so they map to `ABORTED(SYSTEM_ERROR)` (§7.2) with the underlying `errno`/`code` attached. Distinguishing this from `TOOL_DENIED` matters for telemetry and for the user-facing message: `TOOL_DENIED` reads as "the agent was blocked from doing X," while `SYSTEM_ERROR` reads as "your environment failed."

#### 7.1.1 REPAIR drivers (not errors)

`VerifyFailure` is the data type that flows from `runShellCommand` (verify-cmd execution) into the REPAIR loop. It is **not** an error — a `VerifyFailure` is the expected, working-as-designed input to REPAIR. It is captured here for completeness:

```typescript
interface VerifyFailure {
  cmd: string;
  exitCode: number;        // non-zero
  stdout: string;
  stderr: string;
  timedOut: boolean;
  durationMs: number;
}
```

A `VerifyFailure` becomes an error only when the loop terminates without resolving it (`MAX_ITERATIONS` or `NO_PROGRESS`); at that point it is surfaced as part of the `AbortReason` payload. While the loop is running, it is just a signal.

### 7.2 ABORTED reasons

```typescript
type AbortReason =
  | { kind: 'MAX_ITERATIONS'; lastEntries: ProgressEntry[] }
  | { kind: 'NO_PROGRESS'; signature: string; rounds: number; lastEntries: ProgressEntry[] }
  | { kind: 'BAD_PLAN'; raw: string }
  | { kind: 'NO_EDITS'; reason: string }
  | { kind: 'TOOL_DENIED'; tool: string; cmd?: string }
  | { kind: 'SYSTEM_ERROR'; tool: string; code: string; message: string }
  | { kind: 'LM_ERROR'; error: Error }
  | { kind: 'USER_CANCEL' };
```

Each rendered to chat as **summary + detail + suggestion** (template per category). `SYSTEM_ERROR` carries the underlying `errno`/`code` (e.g., `ENOSPC`, `EACCES`) and the failing tool so the user can act on the environment, not on the agent. `TOOL_DENIED` is reserved for user-driven denials and policy refusals — it never carries an OS error code.

`MAX_ITERATIONS` and `NO_PROGRESS` carry `ProgressEntry[]` (not `VerifyFailure[]`) so the render works uniformly whether the terminating loop was driven by `verify_cmd` failures or by synthetic `CODE_TOOL_FAIL` signatures (resolves sixth-round audit M4). `ProgressEntry.failureSummary` already covers both shapes; the renderer formats VERIFY-driven entries with `cmd + exitCode + stderr excerpt` and CODE-driven entries with `cmd: "CODE_TOOL_FAIL" + paths`.

### 7.3 LM transport retry

For network / timeout class `LMError` only:

- Retry 1: wait 1s
- Retry 2: wait 4s
- Retry 3: `ABORTED(LM_ERROR)`
- Retries do **not** increment `iteration`.

### 7.4 Partial CODE success

This section describes what happens **on disk and in chat** when some files succeed and others fail. The state-machine routing (which state runs next) is in §6.4's `CODE → VERIFY` guard.

**Atomicity granularity**: per-file, not per-edit. All operations targeting the same file (any combination of `replace` / `insert` / `delete`, plus a `createFile` for new files) are bundled into **one** `WorkspaceEdit` and submitted as **one** `applyEdit` call. `vscode.workspace.applyEdit` is all-or-nothing per call, so this guarantees that either every edit to file X lands or none do — no half-applied file state. Different files get different `applyEdit` calls so per-file success is independently observable.

This is the only sensible split: bundling multiple files into one call would lose per-file observability (one failed file would roll back successful files); splitting per-edit within a file would let a single file end up half-edited (e.g., a `replace` succeeds but a follow-up `insert` fails). Per-file is the unit the model reasons about anyway.

If 3 of 5 files succeed and the 4th fails:

- Issue each file's bundle as a **separate** `applyEdit` call so per-file partial success is observable.
- Do **not** roll back successful files; user may want to keep them.
- Report state to user: "edited a.ts, b.ts; failed c.ts (FILE_LOCKED)". List paths as clickable `vscode://` links so the user can jump to each file.
- **Cross-file dependency warning**: when reporting partial success, do a lightweight static scan of each *successfully-edited* file for `import`/`require`/`from` statements that resolve (by relative path) to any *failed* file. If any are found, append a warning block: "⚠ a.ts imports c.ts, which failed to apply. The workspace is in an inconsistent state until REPAIR completes or you discard a.ts." This is a heuristic — it covers the most common JS/TS import shapes only and is **not a safety feature**, just a UX nudge. Parse failures or non-JS/TS files skip silently. Other ecosystems (CSS `@import`, HTML `<script src>`, Python `import`, dynamic `import()`, `tsconfig.json` `references`) are not scanned. See §7.4.1 below for the full list of unhandled shapes.
- Transition to `REPAIR` so next CODE round knows what's done.
- **On terminal abort with partial edits**, the ABORTED chat output appends a footer: "To discard partial changes: `git checkout -- <paths>` from a terminal, or use the Source Control panel's per-file Discard Changes." The agent itself never runs `git checkout` (Q9: no git write operations from §2). Listing the paths and the user-runnable command satisfies the recovery story without violating the trust boundary.

#### 7.4.1 Cross-file scan: known unhandled shapes

The dependency-warning scan is intentionally narrow. The following are **not** detected and may surface as the next compile/runtime error rather than as a partial-success warning:

- CSS `@import url(...)`, `@use`, `@forward`
- HTML `<script src>`, `<link href>`, `<img src>`
- Python `import` / `from … import` (different syntax, not implemented for v1)
- Dynamic `import('...')` calls and `require(variable)` (the path is not a string literal)
- `tsconfig.json` `references` / `paths` mappings
- TypeScript path aliases (`@/foo`, `~/foo`, `@app/...`) — the heuristic only resolves relative paths, so aliased imports of failed files are silently missed
- Build-config references (`vite.config.ts`, `webpack.config.js`, `package.json` `exports`)

This is acceptable because (a) the warning is UX-only and (b) the next REPAIR round's verify step will surface real breakage anyway. Documented here so the limitation is explicit, not a hidden bug.

### 7.5 Cancellation points

Check `cancel.isCancellationRequested` before:

- Each LM call (PLAN, CODE, and PLAN's one-shot JSON repair retry; REPLAN is a code-driven merge with no LM call, so it has no LM-call checkpoint of its own — but the surrounding state transition is a checkpoint)
- Each tool call
- Each state transition (including REPAIR entry, REPLAN entry, and the CODE→CODE' nudge re-entry)

On cancel: stop current LM stream, allow in-flight tool to complete (avoid half-written files), enter `ABORTED(USER_CANCEL)`.

## 8. Testing Strategy

### 8.1 Pyramid

- **Unit** ~70% — Vitest, no `vscode` import.
- **Integration** ~25% — `@vscode/test-electron` with fake LM.
- **E2E** ~5% — real LM, opt-in via `CODER_E2E=1`.

### 8.2 Unit coverage targets

- `src/sm/**` and `src/utils/**`: 90% line coverage.
- Other `src/**`: 80%.

### 8.3 Key unit cases

- StateMachine transitions (every guard in §6.4).
- `normalize()`: per-runner extraction (vitest / jest / eslint / tsc / unknown), npm-wrapper unwrapping, banner stripping, path / line / timestamp / hex / case substitutions; regression cases from real vitest / jest / eslint / tsc / `npm test` output stored at `test/fixtures/failures/*.txt`. Each fixture pairs raw stderr with the expected normalized signature input.
- `RulesLoader.selectRules()`: tag filtering, missing files, malformed frontmatter.
- ContextBuilder: long-layer memoization, `#file` expansion, no leakage of unreferenced workspace files, short-layer reset on terminal state.

### 8.4 Integration cases

- `@coder` participant registered and visible.
- Full request → DONE happy path with FakeLanguageModel.
- Tools registered in `vscode.lm.tools`.
- `applyEdit` actually modifies workspace files.
- `runShellCommand` returns real exit codes from spawned child process; pseudoterminal mirroring shows the same output to the user.
- Allowlist: in-list commands skip confirmation; out-list trigger it.
- Cancel mid-stream → `ABORTED(USER_CANCEL)` with no half-written files.

### 8.5 E2E (opt-in via `CODER_E2E=1`)

Real LM, runnable locally or on a trusted CI runner that has Copilot login configured. CI default is skip; setting the env var enables the suite. Cases:

- Real LM, real spec → DONE or ABORTED. Asserts only that a terminal state is reached and the chat stream contains the expected markers from §5.7.
- Force-failing lint scenario → assert reaches `ABORTED(MAX_ITERATIONS)` at exactly 5 rounds.
- Two-round identical failure scenario → assert `normalize()` produces matching signatures and triggers `ABORTED(NO_PROGRESS)`.

Tests are deterministic about state transitions and counts; they make **no** assertions about LM output content (which varies run to run).

### 8.6 CI

- PR checks: `pnpm typecheck`, `pnpm lint`, `pnpm test:unit`, `pnpm test:integration` (xvfb on Linux).
- E2E skipped on CI (requires Copilot login).
- Total runtime budget: < 2 minutes.

### 8.7 Repository layout

```
src/
  participant.ts
  context/
    builder.ts
    builder.test.ts
  sm/
    machine.ts
    machine.test.ts
    states/
      plan.ts
      plan.test.ts
      code.ts
      code.test.ts
      verify.ts
      verify.test.ts
      repair.ts
      repair.test.ts
  tools/
    registry.ts
    runShellCommand.ts
    runShellCommand.test.ts
  rules/
    loader.ts
    loader.test.ts
  utils/
    normalize.ts
    normalize.test.ts

test/
  fixtures/
    sample-project/
      AGENTS.md
      .copilot/rules/
      specs/
      src/
    failures/
      vitest-balance-undefined.txt
      vitest-timeout-no-assertion.txt
      jest-snapshot-mismatch.txt
      eslint-no-any.txt
      eslint-codeframe-formatter.txt
      tsc-error-pretty.txt
      tsc-error-classic.txt
      npm-test-wrapping-vitest.txt
  integration/
    activation.test.ts
    full-flow.test.ts
    cancel.test.ts
  e2e/
    real-lm.test.ts            # default skip
```

**Runtime dependencies** (declared in `package.json`):

| Package | Used by | Why |
|---|---|---|
| `shell-quote` (^1.8.x) | `tools/registry.ts`, `tools/runShellCommand.ts` | Tokenize commands for the §5.4 allowlist matcher and for the `spawn` argv (no `shell: true`). Naive whitespace split mishandles quoted args and operator characters. |

**Dev dependencies** (test/build only): `@types/vscode`, `@types/node`, `@types/shell-quote`, `vitest`, `@vitest/coverage-v8`, `@vscode/test-electron`, `typescript`, `eslint`, `@typescript-eslint/*`, `esbuild` (or `tsup`) for bundling.

The runtime dependency list is kept short on purpose — every added package is supply-chain surface for an extension that already has broad workspace access. New runtime deps require explicit justification in their PR.

### 8.8 FakeLanguageModel interface

Integration tests need a deterministic stand-in for `vscode.LanguageModelChat`. We implement only the surface our code actually calls:

```typescript
import * as vscode from 'vscode';

interface ScriptedTurn {
  // The matcher inspects the outgoing prompt; first matching turn wins.
  match: (messages: vscode.LanguageModelChatMessage[]) => boolean;
  // The response is streamed token-by-token; tool calls are emitted as
  // LanguageModelToolCallPart, free text as LanguageModelTextPart.
  response: Array<vscode.LanguageModelTextPart | vscode.LanguageModelToolCallPart>;
  // Optional delay between chunks to exercise streaming/cancel paths.
  chunkDelayMs?: number;
}

class FakeLanguageModel implements Partial<vscode.LanguageModelChat> {
  readonly id = 'fake-lm';
  readonly name = 'Fake LM';
  readonly vendor = 'test';
  readonly family = 'fake';
  readonly version = '1';
  readonly maxInputTokens = 100_000;

  constructor(private readonly script: ScriptedTurn[]) {}

  sendRequest(
    messages: vscode.LanguageModelChatMessage[],
    options: vscode.LanguageModelChatRequestOptions,
    token: vscode.CancellationToken
  ): Promise<vscode.LanguageModelChatResponse> {
    const turn = this.script.find(t => t.match(messages));
    if (!turn) throw new Error('FakeLM: no matching scripted turn');
    return Promise.resolve(this.makeResponse(turn, token));
  }

  // Production code uses countTokens to budget prompt size. Returning 0 would make the budget
  // checks vacuously pass, which masks regressions where a real prompt would have overflowed.
  //
  // Heuristic: ~4 chars/token for ASCII (close enough for English source + JSON), and ~1 token per
  // non-ASCII codepoint as a *rough lower bound* (real BPE tokenizers commonly split CJK into 2-3
  // tokens per character; emoji ZWJ sequences can be even denser). The estimate is intentionally
  // low: tests should exercise the budget logic by setting tight `maxInputTokens`, not by relying
  // on this fake to predict real-model token counts.
  //
  // This is a *structural* approximation for integration tests — it ensures the StateMachine's
  // budget logic exercises both "fits" and "overflows" branches against a fake. It is NOT a
  // substitute for the real tokenizer; production code that needs exact counts must call
  // `vscode.LanguageModelChat.countTokens` against the real model.
  countTokens(text: string | vscode.LanguageModelChatMessage): Promise<number> {
    const s = typeof text === 'string'
      ? text
      : (Array.isArray(text.content) ? text.content.map(p => 'value' in p ? String(p.value) : '').join('') : '');
    let ascii = 0;
    let nonAscii = 0;
    // Iterate by codepoint (handles surrogate pairs correctly via the string iterator).
    for (const ch of s) {
      if (ch.codePointAt(0)! < 128) ascii++;
      else nonAscii++;
    }
    return Promise.resolve(Math.ceil(ascii / 4) + nonAscii);
  }

  // Test hook: assertion helper for "did the model see the right prompt?"
  lastMessages?: vscode.LanguageModelChatMessage[];
}
```

**Test injection point**: the StateMachine accepts a `LanguageModelChat` via constructor, defaulting to `vscode.lm.selectChatModels(...)[0]` in production. Tests construct it with a `FakeLanguageModel(script)` directly. No global stubs, no module mocking — plain DI.

**Script library**: common scripts live in `test/integration/scripts/` — e.g. `happy-path.ts` (PLAN→CODE→VERIFY→DONE), `repair-then-pass.ts`, `max-iterations.ts`, `bad-plan.ts`. Tests compose from these to keep individual cases short.

**Note on schema drift**: when VS Code bumps the `LanguageModelChat` shape, only `FakeLanguageModel` needs updating; production code is unaffected. The fake's `Partial<>` typing surfaces missing methods at compile time.

## 9. Open Items / Out of Scope

- **PR creation slash command** (`/pr`): a separate user-triggered action that runs `git checkout -b → add → commit → push -u → gh pr create`. Designed in a follow-up spec.
- **Sub-participant dispatch** (`@coder.backend`, etc.): explicitly deferred (YAGNI).
- **MCP server integration**: defer; ToolRegistry interface designed to allow MCP tools to be added later without state-machine changes.
- **BYOK**: deferred.
- **Multi-root workspaces**: v1 supports single-root only. On activation, if `vscode.workspace.workspaceFolders.length > 1`, the participant emits a one-time warning to chat ("Multi-root workspaces are not supported in v1; the agent will operate against the first folder: `<name>`. Open a single-folder workspace for full support.") and pins all path resolution, the rules watcher, and `applyEdit` targets to `workspaceFolders[0]`. A future multi-root mode would need per-folder `ChangePlan` scoping and per-folder rule layers; tracked here for v2.
- **LSP diagnostics as a verify input**: future tool (`getDiagnostics`) backed by `vscode.languages.getDiagnostics(uri)`. Would let `verify_strategy` include "no new diagnostics introduced" without spawning a child compiler. Not in v1 because the diagnostic *snapshot* is synchronous, but the language servers that *populate* it run asynchronously after a file change — calling `getDiagnostics` immediately after `applyEdit` returns whatever was computed before the server re-analyzed, which races. There is no public "diagnostics are now up to date for this URI" signal; workarounds (debounce + re-poll, `onDidChangeDiagnostics` with a quiet-period heuristic) all need their own design pass to integrate cleanly with the state machine. v2 territory.
- **`vscode.tasks` API as an alternative to `child_process.spawn`**: considered for runShellCommand. Rejected for v1 because (a) tasks are user-defined in `tasks.json` and we can't guarantee one exists for the verify command we want to run, (b) capturing exit codes from tasks requires `vscode.tasks.onDidEndTaskProcess` which has no per-task isolation when multiple agent runs overlap, and (c) tasks render in the user's Task panel, polluting their UI. Listed here so the v2 design can revisit if Microsoft adds a programmatic-task API with isolated capture.

## 10. Acceptance Criteria

- `@coder <prompt>` in Copilot Chat invokes the agent.
- A failing-then-passing scenario completes within 5 iterations on a fixture project.
- `coder.maxIterations` and `coder.softStopWindow` settings honored.
- Terminal commands outside the allowlist trigger user confirmation.
- Cancel produces `ABORTED(USER_CANCEL)` with no orphaned edits.
- Workspaces without `AGENTS.md` still function: built-in default rules load, the activation notice is shown once, and a happy-path run reaches DONE.
- **REPLAN happy path** (resolves sixth-round audit P3): a fixture where CODE encounters one missing file and calls `requestReplan` reaches DONE within `coder.maxIterations` iterations, with `runState.replanCount === 1` (REPLAN counts toward iteration, so a single replan + successful retry uses 2 iterations).
- **CODE' replan nudge**: a fixture where the model edits an outside-plan path *without* calling `requestReplan` triggers exactly one nudge (`runState.replanNudges === 1`), and the next CODE round either calls `requestReplan` (→ REPLAN) or stays within plan (→ VERIFY); a second omission aborts as `BAD_PLAN`.
- **Partial CODE success rendering**: a fixture where 2 of 3 files succeed produces chat output listing both successful and failed paths as `vscode://` links and emits a cross-file dependency warning when a successful file imports a failed one.
- **`verify_strategy='none'` shortcut**: a docs-only fixture with valid `verify_skip_reason` reaches DONE without spawning any child process; the chat output renders the skip reminder both at PLAN end and at DONE.
- **VERIFY-time allowlist re-check**: a fixture where CODE rewrites the `test` script to introduce a new `&&` operator (compared to pre-CODE) prompts the user; denial routes to `ABORTED(TOOL_DENIED)`; pre-existing compound scripts that CODE did not modify do not prompt.
- Unit + integration tests pass on CI in < 2 minutes.
- Coverage gates met (90% / 80%).
