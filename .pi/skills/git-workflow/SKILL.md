---
name: git-workflow
description: Use when preparing branches, commits, changelogs, or pull requests after Harness reviewer approval.
---

# Git Workflow Adapter for Pi

This is the Pi Agent adapter for the repository Harness Git workflow skill.

When this skill is used:

1. Read `.pi/harness/workflows/git-workflow/SKILL.md`.
2. Read `.pi/harness/roles/github.agent.md`.
3. Read `.pi/harness/rules/git.md`.
4. Confirm the latest review says `Safe to merge?: yes` before committing or creating a PR.

Never force push to `main` or `master`, bypass hooks, merge PRs, or modify source files.
