---
description: "Use when: summarizing a coding session, extracting lessons learned, updating project memory, evolving coding rules from observed patterns, running periodic harness maintenance, analyzing what worked and what didn't across recent sessions"
user-invocable: true
argument-hint: "Session to evolve, e.g. '总结本次会话并更新记忆'"
---

# Harness Evolve — 记忆进化引擎

## 功能

分析最近的会话历史，从成功和失败中提取模式，自动更新项目记忆和规则文件。这是 harness 的"自学习"层。

## 工作流

### Step 1: 收集数据

读取以下来源：
- `.pi/harness/memory/evolution-log.md` — 历史会话记录
- `.pi/harness/memory/patterns.md` — 已提取的模式
- `.pi/harness/memory/project-profile.md` — 项目画像

### Step 2: 模式检测

对 `evolution-log.md` 中最近 10 条记录：
- 查找重复出现的"关键发现"关键词
- 查找重复出现的失败原因（如 `ABORTED(MAX_ITERATIONS)` 的 `failureSummary`）
- 查找重复出现的文件路径模式（如总是修改 `src/api/` 下的文件）

### Step 3: 分类与计数

对每个候选模式：
- 匹配已有 `patterns.md` 条目 → 增加观测次数
- 无匹配 → 创建新的 `[observed]` 条目（观测次数 = 1）

### Step 4: 进化操作

| 观测次数 | 操作 |
|---|---|
| 1-2 | 保持 `[observed]`，仅记录 |
| 3-4 | 提升为 `pattern` 状态，补充示例代码 |
| ≥5 | 提升为规则文件，写入 `.pi/harness/rules/` |
| >30天未出现 | 标记 `[stale]` |
| >90天未出现 | 移动到 `.pi/harness/memory/archive/` |

### Step 5: 输出报告

```markdown
## 🧬 Harness Evolution Report — <日期>

### 📈 本次会话统计
- **Agent 调用**: @coder ×N, @reviewer ×N, @planner ×N, @github ×N
- **成功率**: <DONE数>/<总数> (<百分比>)
- **文件变更**: N 个文件

### 🆕 新发现模式
| 模式 | 类型 | 观测次数 | 动作 |
|---|---|---|---|
| <名称> | coding | 3→4 | 保持 pattern |
| <名称> | security | 1 | 新增 observed |

### 📐 已晋升规则
- `pattern-X` → `.pi/harness/rules/X.md`（5 次确认）

### ⚠️ 衰减警告
- `pattern-Y`: 32 天未出现 → 标记 [stale]
- `pattern-Z`: 95 天未出现 → 已归档

### 🎯 建议
- <基于模式分析的行动建议>
```

## 进化规则

### 什么值得提取

✅ **提取**:
- 重复的 bug 类型（如"忘记 await"出现 3 次）
- 重复的 lint 违规模式（如"总是用 any 类型"）
- 有效的修复策略（如"XX 类错误用 YY 方法修复成功 5 次"）
- 项目特有的约定（如"本项目的错误处理都用 Result<T> 模式"）
- 频繁修改的文件/模块（表示热点区域，值得加测试规则）

❌ **不提取**:
- 一次性的特殊案例
- 外部依赖的 bug（不在项目控制范围内）
- 用户个人偏好（存储在用户记忆，非项目记忆）
- 纯文档/注释改动
- LM 随机性导致的差异

### 冲突处理

如果新模式与已有规则冲突：
1. 检查新旧模式各自的观测次数
2. 如果新模式观测次数更多 → 更新规则
3. 如果旧规则观测次数更多 → 保留规则，新模式标记为 `[conflict]`
4. 如果无法判断 → 报告给用户，不自动修改

## 内存文件结构

```
.pi/harness/memory/
├── repo/
│   ├── project-profile.md    # 项目画像
│   ├── evolution-log.md      # 进化日志
│   └── patterns.md           # 已提取模式
└── archive/                  # 归档（90天+未出现）
    └── YYYY-MM/
        └── pattern-X.md
```
