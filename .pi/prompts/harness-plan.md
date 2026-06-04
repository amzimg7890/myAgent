---
description: Decompose a confirmed spec into Harness coder tasks, or draft a spec first when given raw requirements.
argument-hint: "<spec file or requirements>"
---

Use the `@planner` Pi agent to route this request:

- If `$ARGUMENTS` is an existing confirmed spec file or a clear request to decompose a spec, use `spec-to-tasks` and produce ordered, verifiable Harness tasks.
- If `$ARGUMENTS` is raw requirements, a product idea, or a vague feature request, use `requirements-to-spec` first and produce only a `Draft` spec. Do not produce @coder tasks until the user confirms the spec.

$ARGUMENTS
