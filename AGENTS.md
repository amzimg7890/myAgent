# AGENTS.md — Harness Orchestration Entry

本文件是 Coding Executor 规则系统的入口，同时也是 **Harness Engineering** 的编排中枢。分级按需加载，支持自动进化。

## Harness 概览

```
IDEA ──► @planner(requirements-to-spec) ──► SPEC
SPEC ──► @planner(spec-to-tasks) ──► tasks
                                       │
                                       ▼ handoff: → @coder
                                   @coder ──► changes
                                       │
                                       ▼ handoff: → @reviewer
                                   @reviewer ◄── diff
                                      │
                                      ├── ✅ approved: handoff → @github ──► PR
                                      └── ❌ issues:  handoff → @coder  ──► 修复

ALL SESSIONS ──► harness-evolve skill ──► 更新记忆 / 进化规则
```

## Agent 清单

| Agent | 文件 | 触发条件 | 角色 | Handoff | 模型自动调用 |
|---|---|---|---|---|---|
| `@planner` | `.github/agents/planner.agent.md` | 原始需求→spec 草案、spec→task 分解 | 规划者 | → @coder | ❌ 仅手动 |
| `@coder` | `.github/agents/coder.agent.md` | 代码执行、bug 修复、功能实现 | 执行者 | → @reviewer | ✅ |
| `@reviewer` | `.github/agents/reviewer.agent.md` | 代码审查、安全审计、质量评估 | 审查者 | → @github / @coder | ❌ 仅手动 |
| `@github` | `.github/agents/github.agent.md` | 分支管理、PR 创建、changelog | Git 操作者 | — (终点) | ❌ 仅手动 |

## Skill 清单

| Skill | 文件 | 触发条件 | 功能 |
|---|---|---|---|
| `requirements-to-spec` | `.github/skills/requirements-to-spec/SKILL.md` | 原始需求、产品想法、模糊功能描述需要生成 spec | 粗需求 → Draft spec |
| `spec-to-tasks` | `.github/skills/spec-to-tasks/SKILL.md` | 有 spec 文件需要分解为任务 | Spec → 有序任务列表 |
| `git-workflow` | `.github/skills/git-workflow/SKILL.md` | 需要创建 PR、管理分支 | GitHub CLI 工作流 |
| `harness-evolve` | `.github/skills/harness-evolve/SKILL.md` | 定期维护、会话后总结 | 记忆进化 + 规则自优化 |

## Hook 清单

| Hook | 文件 | 事件 | 功能 |
|---|---|---|---|
| `pre-tool-use-safety` | `.github/hooks/pre-tool-use-safety.json` | PreToolUse | 拦截危险命令 |
| `session-start-inject` | `.github/hooks/session-start-inject.json` | SessionStart | 注入 harness 状态摘要 |

## 规则索引

| 文件 | 标签 | 加载条件 |
|------|------|----------|
| [harness.md](.copilot/rules/harness.md) | `always` | 始终加载 |
| [coding.md](.copilot/rules/coding.md) | `always`, `coding` | 始终加载 |
| [testing.md](.copilot/rules/testing.md) | `testing` | 任务涉及测试 |
| [security.md](.copilot/rules/security.md) | `security` | 任务涉及安全 |
| [database.md](.copilot/rules/database.md) | `db` | 任务涉及数据库 |
| [observability.md](.copilot/rules/observability.md) | `observability` | 任务涉及可观测性 |
| [ui.md](.copilot/rules/ui.md) | `ui` | 任务涉及前端/UI |
| [git.md](.copilot/rules/git.md) | `git` | Git 相关操作 |

## 记忆系统

| 文件 | 用途 | 进化策略 |
|------|------|----------|
| `.github/memories/repo/project-profile.md` | 自动检测的项目画像（技术栈、规范） | 每次检测到新依赖/配置时更新 |
| `.github/memories/repo/evolution-log.md` | 会话历史和教训 | 每次 `harness-evolve` 追加 |
| `.github/memories/repo/patterns.md` | 提取的代码模式和约定 | N 次观测后提升为规则 |

## 加载策略

```
Task Tags: [db, testing]
  → always:     harness.md, coding.md
  → tag-match:  database.md, testing.md
  → result:     harness.md + coding.md + database.md + testing.md
```

## 上下文分层

| 层 | 内容 | 生命周期 |
|---|---|---|
| Long | 本文件 + `always` 标签规则 + 项目记忆 | 整个会话 |
| Mid | 任务 spec + repo map + 标签命中规则 + 相关文件 | 单次请求 |
| Short | 每轮 tool 输出 + 会话记忆 | 每轮清空 |

## 自动进化策略

1. **模式识别**: 当同一模式在 `evolution-log.md` 中出现 ≥3 次 → 提取到 `patterns.md`
2. **规则提升**: 当 `patterns.md` 中的模式稳定（≥5 次确认无误） → 提升为 `.copilot/rules/` 中的规则
3. **记忆衰减**: 超过 30 天未出现的模式标记为 `[stale]`，90 天自动归档
4. **优先级**: 项目记忆 > 用户记忆 > 内置默认值

## 行为准则铁律 (GLOBAL MANDATORY)

### 1. 不确定的先问别瞎猜
**任何歧义都必须先询问用户，不得自行猜测。**

适用场景：
- 需求理解有歧义
- 技术实现有多种方案
- 文件/路径/参数不确定

### 2. 代码能简短就别写长
**在保证可读性的前提下尽量简洁。**

优先级：可读性 > 简洁性

### 3. 没让你改的地方别碰
**发现任何问题先报告，用户确认后才修改。**

| 情况 | 操作 |
|------|------|
| 格式不一致 | 报告，不修改 |
| 发现 bug | 报告，不修改 |
| 安全隐患 | 报告，不修改 |
| 连带改动（必须） | 先说明，确认后执行 |

### 4. 给目标别给步骤
**目标驱动，围绕验收标准行动。**

复杂任务流程：
1. 先报告计划和验收标准
2. 用户确认计划可行
3. 按计划执行
