---
tags: [always, architecture]
description: "架构规则 — 始终加载，定义项目模块边界、分层架构、依赖方向、接口设计原则"
---

# Architecture Rules

## 分层架构

```
┌─────────────────────────────────┐
│  Handler / Router (HTTP/WS 层)   │  ← 请求解析、响应格式化
├─────────────────────────────────┤
│  Service / Use Case (业务逻辑层) │  ← 核心业务、事务编排
├─────────────────────────────────┤
│  Repository / Data Access (数据层)│  ← 数据持久化、查询
├─────────────────────────────────┤
│  Domain / Entity (领域层)        │  ← 纯类型、纯函数、无副作用
└─────────────────────────────────┘
```

**依赖方向**: Handler → Service → Repository → Domain（单向，下层不依赖上层）

## 模块边界

- 每个 feature 模块通过 `index.ts` 导出公共 API
- 模块内部实现细节不对外暴露（不使用 `export * from './internal'`）
- 跨模块引用只通过公共 API，不直接引用内部文件
- 共享代码放在 `src/shared/`，不放在某个 feature 下

## 接口设计

- 公共 API 优先使用 interface 而非 type（更好的扩展性）
- 函数参数 > 3 个时使用对象参数
- 异步函数返回 `Promise<T>`，不返回 `Promise<any>`
- 使用 Result 模式或 checked exception 处理可恢复错误，而非 throw

## 依赖管理

- 核心业务逻辑零框架依赖（不 import express/next/fastify 到 service 层）
- 使用依赖注入（函数参数或 DI 容器），而非全局单例
- 第三方库通过 adapter/wrapper 隔离，方便替换

## 禁止事项

- ❌ 循环依赖（A import B, B import A）
- ❌ Service 层直接访问 `req`/`res` 对象
- ❌ Domain 层引用框架/数据库特定类型
- ❌ 在 `src/shared/` 中引用 `src/features/` 的代码
- ❌ 全局可变状态
