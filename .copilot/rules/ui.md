---
tags: [ui]
description: "UI 规则 — 任务涉及前端/UI 时加载，定义组件规范、状态管理、可访问性、性能优化"
---

# UI Rules

## 组件规范

- 每个组件一个文件，文件名与组件名一致（`PascalCase.tsx`）
- 组件拆分：容器组件（业务逻辑）与展示组件（纯渲染）分离
- Props 使用 TypeScript interface 定义，不内联
- 使用 composition 而非 inheritance

## 状态管理

- 服务端数据: 使用 React Query / SWR 缓存，不手动管理 loading/error 状态
- 客户端状态: 优先 useState/useReducer，复杂场景使用 Zustand/Jotai
- URL 状态: 搜索参数、分页、筛选条件存储在 URL search params 中
- 避免 prop drilling > 2 层

## 可访问性 (A11y)

- 所有交互元素可键盘操作（Tab、Enter、Escape）
- 图片有 `alt` 属性（装饰性图片使用 `alt=""`）
- 表单输入有 `<label>` 关联
- 使用语义化 HTML（`<button>` 而非 `<div onClick>`）
- 颜色对比度 ≥ 4.5:1（正文）

## 性能

- 图片懒加载（`loading="lazy"`）
- 大列表使用虚拟滚动
- 代码分割: `React.lazy` + `Suspense`
- 避免在渲染路径中进行复杂计算（使用 `useMemo`）
- Bundle 大小: 单页面 < 200KB（gzip 后）

## 禁止事项

- ❌ `any` 类型的 props
- ❌ 在 `useEffect` 中做同步状态更新（会导致额外渲染）
- ❌ 直接操作 DOM（使用 React 声明式方式）
- ❌ 缺少 `key` 属性或使用数组 index 作为 key（列表会重排序时）
- ❌ 内联 style 对象（使用 CSS Modules / Tailwind / styled-components）
