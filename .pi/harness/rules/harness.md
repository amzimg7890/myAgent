---
tags: [always]
description: "Harness 系统规则 — 始终加载，定义 agent 协作协议、记忆进化策略、安全边界"
---

# Harness Engineering Rules

## Agent 协作协议

### 管道顺序

```
@planner(requirements-to-spec) → @planner(spec-to-tasks) → @coder → @reviewer → @github
```

- **@planner(requirements-to-spec)** 的输出是用户确认用的 Draft spec
- **@planner(spec-to-tasks)** 的输出是 @coder 的输入（任务 spec）
- **@coder** 的输出是 @reviewer 的输入（working tree diff）
- **@reviewer** 的输出是人类决策（合入 / 返修）
- **@github** 仅在人类确认后调用（PR 创建）

### 交接规范

1. **planner(spec)→planner(tasks)**: 原始需求必须先产出 `Status: Draft` 的 spec，用户确认后才能进入任务分解。

2. **planner→coder**: planner 产出的任务必须包含 `#file` 引用和验证命令。格式：
   ```
   ## 任务 N: <标题>
   **文件**: `src/path/file.ts`
   **验证**: `pnpm test -- --reporter=verbose`
   **描述**: <具体要做什么>
   ```

3. **coder→reviewer**: coder 完成后，reviewer 自动审查 `git diff`。用户无需手动传文件。

4. **reviewer→github**: reviewer 报告中的 `Safe to merge?: yes` 是 @github 的前置条件。若为 `no` 或 `with fixes`，@github 应拒绝创建 PR。

### 冲突解决

- 同一文件被多个 agent 盯上时，按管道顺序：planner 声明意图 → coder 执行 → reviewer 只读
- 任何 agent 不得覆盖前序 agent 的输出（reviewer 不修改 coder 的代码，github 不修改 reviewer 的报告）

## 记忆进化策略

### 触发条件

`harness-evolve` skill 在以下时机被调用：
- 用户手动触发：`@harness-evolve 总结本次会话`
- 每个 DONE 状态的 @coder 运行结束后（自动建议）
- 每天首次会话开始时（检查是否有待进化的模式）

### 提取规则

| 观测次数 | 动作 |
|---|---|
| 1-2 次 | 记录到 `evolution-log.md`，标记 `[observed]` |
| 3-4 次 | 提取到 `patterns.md`，创建模式条目 |
| ≥5 次 | 提升为 `.pi/harness/rules/` 中的规则，通知用户 |
| >30 天未出现 | 标记 `[stale]` |
| >90 天未出现 | 移动到 `archive/` |

### 模式格式

```markdown
## 模式: <名称>
- **分类**: coding | testing | security | style | architecture | git
- **观测次数**: N
- **首次观测**: YYYY-MM-DD
- **最近观测**: YYYY-MM-DD
- **描述**: <一句话描述>
- **示例**: <代码片段>
- **状态**: observed | pattern | rule | stale
```

## 安全边界

### 硬限制（不可配置）

- 任何 agent 不得执行 `git push --force` 到 `main`/`master`
- 任何 agent 不得在非安装/进化任务中修改 `.pi/harness/` 运行时文件
- 任何 agent 不得读取 `.env`、`.env.local`、`credentials.*` 文件
- 任何 agent 不得向外部 URL 发送工作区内容

### 软限制（可配置）

- 终端命令默认 allowlist（见 `coder.agent.md`）
- PR 目标分支默认 `main`/`master`（可在 `git.md` 规则中覆盖）
- 单次会话最大 agent 角色调用链深度：4（planner→coder→reviewer→github；planner 内部可先 requirements-to-spec 再 spec-to-tasks）

## 项目自动检测

首次激活时，harness 自动检测并记录到 `project-profile.md`：
- **包管理器**: 检测 `pnpm-lock.yaml` / `yarn.lock` / `package-lock.json`
- **语言**: 检测 `tsconfig.json` / `pyproject.toml` / `go.mod` / `Cargo.toml`
- **框架**: 检测 `next.config.*` / `vite.config.*` / `tailwind.config.*`
- **测试框架**: 检测 `vitest.config.*` / `jest.config.*` / `pytest.ini`
- **Lint 工具**: 检测 `.eslintrc.*` / `.prettierrc.*` / `biome.json`
- **Git 工作流**: 检测 `.github/workflows/` 内容
