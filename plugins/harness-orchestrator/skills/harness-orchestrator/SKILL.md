---
name: harness-orchestrator
description: Use when the user wants to run the repository Harness workflow in Codex, invoke @planner/@coder/@reviewer/@github roles, decompose specs, implement tasks, review diffs, prepare PRs, or update Harness memory.
---

# Harness Orchestrator

This skill adapts the repository Harness design to the Codex plugin runtime.

## Runtime Model

Codex has one primary execution thread by default. Treat the repository files as playbooks:

- `AGENTS.md` is the session entry and routing contract.
- `.github/agents/*.agent.md` are role playbooks.
- `.github/skills/*/SKILL.md` are workflow playbooks.
- `.copilot/rules/*.md` are task-tagged engineering rules.
- `.github/memories/repo/*.md` are long-lived project memory.

Only spawn sub-agents when the user explicitly asks for parallel agents, delegation, or worker/explorer style execution.

## Required Loading Order

For every Harness task:

1. Read `AGENTS.md`.
2. Read `.copilot/rules/harness.md` and `.copilot/rules/coding.md` when present.
3. Classify task tags: `architecture`, `testing`, `security`, `db`, `observability`, `ui`, `git`.
4. Read matching files from `.copilot/rules/`.
5. Read the matching role or skill playbook:
   - Planning or spec decomposition: `.github/agents/planner.agent.md` and `.github/skills/spec-to-tasks/SKILL.md`
   - Implementation or bug fixing: `.github/agents/coder.agent.md`
   - Review, quality, or security audit: `.github/agents/reviewer.agent.md`
   - Branch, commit, PR, or changelog work: `.github/agents/github.agent.md` and `.github/skills/git-workflow/SKILL.md`
   - Session summary or memory evolution: `.github/skills/harness-evolve/SKILL.md`
6. Read `.github/memories/repo/project-profile.md`, `patterns.md`, and `evolution-log.md` when the task needs repository memory.

## Role Routing

Use these triggers:

- `@planner`: produce ordered, verifiable tasks. Do not edit code unless the user redirects.
- `@coder`: implement the requested task, run focused verification, and report changed files.
- `@reviewer`: use code-review posture. Findings first, ordered by severity, with file and line references.
- `@github`: perform branch, commit, PR, changelog, or release workflow after review requirements are satisfied.

When the user does not name a role, infer the smallest sufficient role from the request.

## Output Contracts

Planner output must include:

- Task title
- Primary file
- Dependencies
- Verification command
- Task tags

Coder output must include:

- What changed
- Verification run
- Any blockers or skipped checks

Reviewer output must include:

- Findings first
- Open questions or assumptions
- Brief summary only after findings

Git workflow output must include:

- Branch name
- Commit or PR status
- Verification and CI notes

## Safety

- Do not run destructive Git commands unless the user explicitly asks.
- Do not edit memory or promote rules unless the task is explicitly a Harness evolution task.
- Do not assume plugin hooks are active. Enforce safety through this skill and the loaded rules unless a dedicated hook or MCP layer is installed.
