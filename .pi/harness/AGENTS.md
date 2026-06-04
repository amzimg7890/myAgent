# Harness Agent Bundle for Pi

This directory is the self-contained runtime bundle for the Harness Pi Agent.
It replaces the source repository layout used during development.

## Runtime Layout

```text
.pi/
├── agents/       # Pi delegated agents: planner, coder, reviewer, github
├── prompts/      # Pi slash prompts
├── skills/       # Pi skill entrypoints
└── harness/      # Harness rules, roles, workflows, and memory
```

## Harness Pipeline

```text
IDEA -> @planner(requirements-to-spec) -> SPEC
SPEC -> @planner(spec-to-tasks) -> TASKS
TASKS -> @coder -> DIFF -> @reviewer -> @github -> PR
```

Use the smallest sufficient role:

- `@planner`: raw requirement spec drafting, spec analysis, and task decomposition.
- `@coder`: implementation, focused verification, and repair.
- `@reviewer`: read-only diff and quality review.
- `@github`: branch, commit, changelog, and PR workflow after review approval.

## Load Order

For every Harness task:

1. Read this file.
2. Load `.pi/harness/rules/harness.md` and `.pi/harness/rules/coding.md`.
3. Classify task tags: `architecture`, `testing`, `security`, `db`, `observability`, `ui`, `git`.
4. Load matching files from `.pi/harness/rules/`.
5. Load the matching role from `.pi/harness/roles/`.
6. Route raw requirements to `requirements-to-spec`, and confirmed specs to `spec-to-tasks`.
7. Load the matching workflow from `.pi/harness/workflows/` when needed.
8. Load `.pi/harness/memory/` only when repository memory is relevant.

## Safety

- Do not force push to `main` or `master`.
- Do not commit directly to protected branches.
- Do not read or write secrets such as `.env`, `.env.local`, or `credentials.*`.
- Do not send workspace content to external URLs unless the user explicitly asks.
- Do not update memory or promote rules unless the user asks for Harness evolution.

## Installation Boundary

Installing this agent into a Pi project should copy only `.pi/`.
Do not install or depend on any source-repository directories outside the `.pi/` bundle.
