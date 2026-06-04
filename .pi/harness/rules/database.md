---
tags: [db]
description: "数据库规则 — 任务涉及数据库时加载，定义 schema 变更、查询优化、事务处理规范"
---

# Database Rules

## Schema 变更

- 所有 schema 变更通过 migration 文件管理
- Migration 文件命名: `YYYYMMDDHHMMSS_<description>.sql`
- 每个 migration 包含 up 和 down（可回滚）
- 生产环境 migration 前备份数据库

## 查询规范

- 使用 ORM/Query Builder（Prisma / Drizzle / Knex），避免裸 SQL
- 必须使用参数化查询
- SELECT 明确列出列名，不使用 `SELECT *`
- 大批量操作使用分页/游标，避免一次性加载全部数据
- 为频繁查询的列创建索引

## 事务处理

- 涉及多表写的操作使用事务包裹
- 事务尽量短，不在事务中进行外部 API 调用
- 使用适当的隔离级别

## 禁止事项

- ❌ SQL 字符串拼接
- ❌ 在生产环境直接修改数据库
- ❌ `DROP TABLE` / `DROP DATABASE` 不加确认
- ❌ 无索引的大表全表扫描（> 10k 行）
