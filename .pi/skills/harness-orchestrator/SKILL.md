---
name: harness-orchestrator
description: Use when routing work through the Harness planner, coder, reviewer, github, or memory-evolution roles inside Pi Agent.
---

# Harness Orchestrator Adapter for Pi

This is the Pi Agent adapter for the repository Harness orchestration skill.

When this skill is used:

1. Read `.pi/harness/AGENTS.md`.
2. Load `.pi/harness/rules/harness.md` and `.pi/harness/rules/coding.md`.
3. Read `.pi/harness/README.md` when you need the bundle map.
4. Route raw requirements to `requirements-to-spec`, and confirmed specs to `spec-to-tasks`.
5. Classify task tags and load matching rule files.
6. Load the matching role playbook from `.pi/harness/roles/`.

Infer the smallest sufficient Harness role when the user does not name one.
