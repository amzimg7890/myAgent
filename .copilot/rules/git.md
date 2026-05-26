---
tags: [git]
description: "Git 工作流规则 — 分支命名、commit 规范、PR 模板、GitHub CLI 使用约定"
---

# Git Workflow Rules

## 分支命名

```
<type>/<issue-ref>-<short-description>
```

| Type | 用途 | 示例 |
|---|---|---|
| `feat/` | 新功能 | `feat/#42-user-login` |
| `fix/` | Bug 修复 | `fix/#87-memory-leak` |
| `refactor/` | 重构 | `refactor/auth-module-split` |
| `docs/` | 文档 | `docs/api-reference-update` |
| `chore/` | 杂项 | `chore/update-deps` |
| `hotfix/` | 紧急修复 | `hotfix/critical-auth-bypass` |

## Commit 规范

遵循 [Conventional Commits](https://www.conventionalcommits.org/):

```
<type>(<scope>): <description>

[body]

[footer]
```

- **type**: `feat` | `fix` | `refactor` | `docs` | `test` | `chore` | `perf` | `style`
- **scope**: 可选，受影响的模块名
- **description**: 祈使语气，≤72 字符

## PR 创建流程

1. **前置检查**: @reviewer 必须已出具 `Safe to merge?: yes`
2. **分支**: 从 `main`/`master` 切出，rebase 到最新
3. **标题**: 与 commit 规范一致
4. **描述模板**:
   ```markdown
   ## 变更说明
   <一句话描述>

   ## 变更文件
   - `src/path/file.ts` — <改动说明>

   ## 验证
   - [ ] `pnpm typecheck` 通过
   - [ ] `pnpm lint` 通过
   - [ ] `pnpm test` 通过
   - [ ] @reviewer 审查通过

   ## 关联 Issue
   Closes #<N>
   ```

## GitHub CLI 命令

使用 `gh` CLI 而非 git 裸命令以确保 PR 与 Issue 自动关联：

```bash
# 创建 PR
gh pr create --title "feat(auth): add login endpoint" --body-file .github/pr-template.md --base main

# 查看 PR 状态
gh pr status

# 查看 CI 状态
gh pr checks
```

## 禁止操作

- **禁止** force push 到 `main`/`master`
- **禁止** 直接 commit 到 `main`/`master`
- **禁止** squash merge 用于多作者分支（保留提交历史）
- **禁止** `git commit --no-verify`（绕过 hooks）
