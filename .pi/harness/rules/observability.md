---
tags: [observability]
description: "可观测性规则 — 任务涉及日志/监控/追踪时加载，定义结构化日志、错误追踪、性能指标规范"
---

# Observability Rules

## 日志规范

- 使用结构化日志（JSON 格式），不使用 `console.log`
- 日志级别: `trace` < `debug` < `info` < `warn` < `error` < `fatal`
- 请求日志包含: `requestId`, `method`, `path`, `statusCode`, `durationMs`
- 错误日志包含: `error.message`, `error.stack`, `error.code`, 上下文参数
- 绝不日志输出: 密码、令牌、完整信用卡号、PII

## 错误追踪

- 所有 `error` 级别日志自动上报到错误追踪系统
- 未捕获的异常和 Promise rejection 必须被全局处理器捕获
- 错误上下文信息量足以定位根因而无需复现

## 性能指标

- API 端点记录 P50/P95/P99 延迟
- 数据库查询记录耗时（> 100ms 标记 slow query）
- 关键业务操作记录计数和成功率

## 禁止事项

- ❌ `console.log` 在生产代码中
- ❌ `try { ... } catch (e) { }` — 空 catch 块
- ❌ 不包含上下文的错误日志（只有 `error.message` 没有参数）
