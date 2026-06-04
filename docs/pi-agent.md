# Running This Harness in Pi Agent

This repository is configured as a Pi Agent workspace.

## What Pi Loads

- `AGENTS.md`: target project instructions, when the target project has one.
- `.pi/settings.json`: project Pi settings.
- `.pi/agents/*.md`: delegated agents provided by the `pi-agents` package.
- `.pi/skills/*/SKILL.md`: Pi-compatible skill adapters.
- `.pi/prompts/*.md`: slash prompt templates.
- `.pi/harness/*`: bundled Harness rules, roles, workflows, and memory.

## Agents

- `@planner`: drafts specs from raw requirements and decomposes confirmed specs into ordered coder tasks.
- `@coder`: implements scoped tasks and verifies changes.
- `@reviewer`: reviews diffs and referenced files, read-only.
- `@github`: handles branch, commit, changelog, and PR workflow after review approval.

## Prompt Templates

Use these from Pi after opening this repository:

- `/harness-spec <idea or requirements>`
- `/harness-plan <spec or requirements>`
- `/harness-code <task>`
- `/harness-review [focus]`
- `/harness-pr <request>`
- `/harness-evolve <session summary>`

## Expected Flow

```text
/harness-spec 做一个积分兑换功能
/harness-plan #file:specs/feature.md
@coder execute task 1
@reviewer review the current diff
@github create a PR
```

`/harness-plan` is a dual-mode entry: confirmed specs are decomposed into tasks, while raw requirements first produce a Draft spec for user confirmation.

The `@github` agent should only commit or create a PR after the reviewer report says `Safe to merge?: yes`.

## Install This Agent Into Another Pi Project

From Linux or WSL, run the installer from this repository:

```bash
bash scripts/install-agent.sh /path/to/target-project
```

Then start Pi in the target project:

```bash
cd /path/to/target-project
pi
```

The installer copies only the cohesive Pi agent bundle into the target project:

- `.pi/`

If a target path already exists, it is backed up under `.harness-agent-backup/<timestamp>/` before installation.
The install marker is written to `.pi/harness-agent.install.json`.

If Pi CLI is not installed in that shell yet, the installer still copies the agent and prints a warning. To skip the Pi CLI check:

```bash
SKIP_PI_CHECK=1 bash scripts/install-agent.sh /path/to/target-project
```

Windows users who keep Pi inside WSL can optionally call the wrapper:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/install-agent-wsl.ps1 -TargetPath E:\Project\my-app
```
