---
description: "Use when: creating a pull request, managing git branches, preparing reviewed code for merge, running GitHub CLI commands, generating changelogs, setting up CI-friendly commit sequences"
user-invocable: true
argument-hint: "Action, e.g. '创建 PR' or '为当前改动生成 changelog'"
---

# Git Workflow — GitHub CLI 工作流

## 功能

在 @reviewer 审查通过后，通过 GitHub CLI 将代码变更转化为规范的 PR。

## 前置条件

- [ ] @reviewer 已完成审查
- [ ] 审查报告结论为 `Safe to merge?: yes`
- [ ] 当前不在 `main`/`master` 分支

## 工作流

### Step 1: 读取审查报告

从上下文或最近的 @reviewer 输出中提取：
- 变更文件列表
- 变更摘要
- 关联 Issue（如果有）

### Step 2: 创建/确认分支

```bash
# 检查当前分支
git branch --show-current

# 如果在 main/master，创建功能分支
git checkout -b feat/<description>
# 或
git checkout -b fix/<description>
```

分支命名遵循 `.pi/harness/rules/git.md` 的规范。

### Step 3: 查看变更

```bash
git status
git diff --stat
```

确认变更文件与审查报告一致。

### Step 4: 暂存并提交

```bash
# 暂存所有变更
git add .

# 生成符合 Conventional Commits 的提交信息
git commit -m "<type>(<scope>): <description>"
```

提交信息格式：
- `feat(scope): add new feature`
- `fix(scope): resolve memory leak in parser`
- `refactor(scope): extract auth middleware`

### Step 5: 推送到远程

```bash
git push -u origin HEAD
```

### Step 6: 创建 PR

```bash
gh pr create \
  --title "<type>(<scope>): <description>" \
  --body "## 变更说明
<来自审查报告的摘要>

## 变更文件
<来自审查报告的文件列表>

## 验证
- [ ] \`pnpm typecheck\` 通过
- [ ] \`pnpm lint\` 通过
- [ ] \`pnpm test\` 通过
- [ ] @reviewer 审查通过

## 关联 Issue
Closes #<N>" \
  --base main
```

### Step 7: 输出

```markdown
## ✅ PR 已创建

- **分支**: `feat/user-login`
- **PR**: <gh pr URL>
- **提交**: <commit hash> — feat(auth): add login endpoint
- **CI**: <gh pr checks URL>

### 下一步
- 等待 CI 通过
- 请求人工 code review
- CI 通过后可合并
```

## 规则

- 遵守 `.pi/harness/rules/git.md` 的所有约束
- 绝不 force push 到 `main`/`master`
- 绝不 `git commit --no-verify`
- PR 描述使用模板格式
- 关联 Issue 使用 `Closes #N` 语法
