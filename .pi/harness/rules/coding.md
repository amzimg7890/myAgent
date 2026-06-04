---
tags: [always, coding]
description: "编码规则 — 始终加载，定义代码风格、命名规范、文件组织、依赖管理等通用编码约束"
---

# Coding Rules

## 代码风格

- 遵循项目现有风格，不引入新的不一致
- 使用项目配置的 formatter（Prettier/Biome/dprint），不要手动格式化
- 函数长度 ≤ 60 行（不含注释和空行）
- 嵌套深度 ≤ 4 层
- 禁止魔法数字，使用命名常量

## 命名规范

- **文件**: `kebab-case.ts`（如 `user-service.ts`）
- **类/接口/类型**: `PascalCase`（如 `UserService`, `LoginRequest`）
- **函数/变量**: `camelCase`（如 `getUserById`, `isAuthenticated`）
- **常量**: `UPPER_SNAKE_CASE`（如 `MAX_RETRY_COUNT`）
- **私有成员**: 不加 `_` 前缀，使用 TypeScript `private` 关键字

## 导入顺序

1. Node.js 内置模块（`node:fs`, `node:path`）
2. 第三方包（`express`, `zod`）
3. 内部模块（`@/utils`, `@/types`）
4. 相对路径导入（`./helper`, `../config`）

每组之间空一行。

## 文件组织

```
src/
├── features/<name>/
│   ├── types.ts          # 类型定义
│   ├── <name>.ts         # 核心逻辑
│   ├── <name>.test.ts    # 单元测试
│   └── index.ts          # 公共导出
├── shared/
│   ├── utils/
│   ├── types/
│   └── middleware/
└── config/
```

## 禁止事项

- ❌ `any` 类型（除非有明确理由并加 `// eslint-disable-next-line @typescript-eslint/no-explicit-any` 注释）
- ❌ `var` 声明
- ❌ `==` 比较（始终使用 `===`）
- ❌ `console.log` 在生产代码中（使用结构化 logger）
- ❌ 未处理的 Promise rejection
- ❌ 同步阻塞调用（`fs.readFileSync` 等）在请求处理路径中
- ❌ 新增依赖时需在 PR 中说明理由
