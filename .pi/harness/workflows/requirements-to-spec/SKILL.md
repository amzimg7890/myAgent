---
description: "Use when: turning raw user ideas, rough requirements, or design notes into a confirmable Draft design spec before task decomposition"
user-invocable: true
argument-hint: "Raw requirements, e.g. '为会员系统增加积分兑换能力'"
---

# Requirements-to-Spec — 用户输入生成 Design Spec

## 功能

把用户的粗需求、想法、设计笔记或 `#file` 引用整理为可确认的 `Draft` 设计 spec。该 workflow 只负责产出规范草案，不输出 @coder 任务，不写代码，不运行命令，不做 git 操作。

## 适用边界

- 如果输入是粗需求、模糊功能描述、产品想法或设计讨论，使用本 workflow。
- 如果输入已经是确认过的 spec 文件，交给 `spec-to-tasks`。
- 如果 spec 中仍有阻塞问题，先询问用户；非阻塞未知项写入 `Assumptions`。

## 工作流

### Step 1: 读取上下文

读取用户输入、显式 `#file`、`AGENTS.md`、`.pi/harness/AGENTS.md`、项目画像和相关规则。只使用只读能力理解项目边界和既有约定。

### Step 2: 需求识别

识别：
- 目标用户和使用场景
- 核心目标和非目标
- 涉及的实体、API、UI、权限、数据和集成点
- 安全、隐私、性能、可观测性、测试约束

### Step 3: 头脑风暴

先给出 2-3 个可选方案，并标注推荐方案：
- MVP：最小可用范围
- Standard：推荐实现范围
- Complete：完整但成本更高的范围

不要直接进入任务拆解。

### Step 4: 澄清与假设

- 只有阻塞 spec 成立的问题才询问用户。
- 可以合理推进但未确认的内容写入 `Assumptions`。
- 不得把假设伪装成已确认需求。

### Step 5: 输出 Draft Spec

输出固定结构：

```markdown
# <Feature Name> — Design Spec

**Status**: Draft
**Type**: Feature | Bugfix | Refactor | Research
**Owner Input**: <用户原始需求摘要>

## 1. Goal
## 2. Non-Goals
## 3. User Stories / Use Cases
## 4. Functional Requirements
## 5. Data / API / UI Contract
## 6. Edge Cases and Failure Modes
## 7. Security / Privacy / Permissions
## 8. Testing Strategy
## 9. Acceptance Criteria
## 10. Open Questions
## 11. Assumptions
```

### Step 6: 确认门禁

在输出末尾明确说明：该 spec 是 `Draft`，用户确认前不得交给 `spec-to-tasks` 或 @coder。

## 规则

- 不输出 @coder 调用示例。
- 不拆分 implementation tasks。
- 不新增需求；只从用户输入、项目上下文和明确假设中整理需求。
- 不确定且会影响架构、数据模型、权限、安全或验收标准时，先问用户。
