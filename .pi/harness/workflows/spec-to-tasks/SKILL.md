---
description: "Use when: converting an existing confirmed design spec into an ordered task list for @coder, creating implementation plans from spec documents, decomposing #file specs into verifiable task units"
user-invocable: true
argument-hint: "Spec file, e.g. '分解 #file:specs/login.yaml 为 @coder 任务'"
---

# Spec-to-Tasks — Spec 分解为 Coder 任务

## 功能

读取已经确认的设计 spec（自然语言 + 结构化格式），分解为 @coder 可执行的、可验证的、有序的任务列表。

本 workflow 不负责把粗需求补写成 spec。遇到原始需求、模糊功能想法、`Draft` 未确认 spec 或阻塞性 open questions 时，先交给 `requirements-to-spec` 或要求用户确认。

## 工作流

### Step 1: 读取 Spec

读取用户指定并已确认的 spec 文件（`#file` 引用）。理解：
- 目标是什么
- 涉及哪些实体/组件/端点
- 数据流和依赖关系
- 非功能性需求（性能、安全）

如果输入不是明确 spec，或者只是原始需求描述，不要继续拆任务。

### Step 2: 实体映射

从 spec 中提取所有实体并绘制关系：
```mermaid
erDiagram
    User ||--o{ Order : places
    Order ||--|{ LineItem : contains
    Product ||--o{ LineItem : references
```

### Step 3: 文件规划

为每个实体/组件分配文件路径，遵循项目现有结构（从 `project-profile.md` 和 `AGENTS.md` 获取）。

### Step 4: 任务分解

每个任务遵循 @planner 的 Task Unit Rules：
- 单一文件为主
- 可独立验证
- ≤ 1 工时
- 包含 `verify_cmd` 和 `task_tags`

### Step 5: 依赖排序

```
依赖图 → 拓扑排序 → 分层输出
```

- 第 1 层（foundation）：类型定义、配置、数据模型
- 第 2 层（core）：核心业务逻辑
- 第 3 层（integration）：API 路由、中间件、集成
- 第 4 层（polish）：错误处理、日志、文档

### Step 6: 输出

输出 @planner 兼容格式的任务列表。

## 示例

输入 spec:
```yaml
# specs/points.yaml
功能: 积分兑换
实体:
  - User: id, points
  - Reward: id, name, cost
流程:
  1. 用户选择奖励
  2. 检查积分余额
  3. 扣减积分
  4. 发放奖励
```

输出:
```markdown
## 任务分解: 积分兑换

**总任务数**: 4 | **预计迭代**: 2 轮

### 任务 1: 定义积分兑换类型 🔵 foundation
- **文件**: `src/features/points/types.ts`
- **描述**: 定义 PointTransaction, Reward, ExchangeRequest 类型
- **验证**: `pnpm typecheck`
- **标签**: `architecture`

### 任务 2: 积分余额检查 🟢 core
- **文件**: `src/features/points/balance.ts`
- **描述**: 实现 checkBalance(userId, requiredPoints) 函数
- **验证**: `pnpm test -- --reporter=verbose`
- **标签**: `testing`

### 任务 3: 积分扣减 + 奖励发放 🟢 core
- **文件**: `src/features/points/exchange.ts`
- **描述**: 实现 exchangeReward(userId, rewardId) 事务
- **验证**: `pnpm test -- --reporter=verbose`
- **标签**: `testing`, `db`

### 任务 4: API 端点 🟡 integration
- **文件**: `src/features/points/handler.ts`
- **描述**: POST /api/points/exchange 端点
- **验证**: `pnpm test -- --reporter=verbose && pnpm lint`
- **标签**: `testing`, `security`
```

## 规则

- 使用 `read` 工具读取 spec 文件和项目结构
- 使用 `search` 工具查找已有代码模式和约定
- 只消费已确认 spec；不要从粗需求中自行补写需求并继续拆任务
- spec 标记为 `Draft` 时，必须先获得用户确认
- 不要猜测项目结构 — 从 `project-profile.md` 和实际文件树获取
- 每个任务标签驱动 `.pi/harness/rules/` 的规则加载
- 如果 spec 的某个部分无法分解为独立任务（耦合太紧），合并为一个大任务并标注 `⚠️ 大任务`
