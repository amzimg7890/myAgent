# Harness Pi Bundle Map

This bundle keeps all Pi Agent runtime assets under `.pi/`.

## Paths

- `.pi/agents/`: Pi delegated agents.
- `.pi/skills/`: Pi skill entrypoints.
- `.pi/prompts/`: Pi slash prompts.
- `.pi/harness/AGENTS.md`: Harness entry instructions.
- `.pi/harness/rules/`: task-tagged engineering rules.
- `.pi/harness/roles/`: detailed role playbooks.
- `.pi/harness/workflows/`: workflow playbooks.
- `.pi/harness/memory/`: project memory templates.

## Planning Flow

```text
IDEA -> requirements-to-spec -> SPEC -> spec-to-tasks -> TASKS
```

Raw requirements produce a Draft spec first. Confirmed specs can then be decomposed into coder-ready tasks.

## Install Boundary

Target projects should receive only `.pi/` from the installer. All Harness runtime
instructions, rules, roles, workflows, memory templates, prompts, and skills live
inside that directory.
