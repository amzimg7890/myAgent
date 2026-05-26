---
tags: [testing]
description: "测试规则 — 任务涉及测试时加载，定义测试框架约定、覆盖率要求、测试组织方式"
---

# Testing Rules

## 测试框架

- 默认使用 Vitest（检测 `vitest.config.*` 自动确认）
- 如有 `jest.config.*` 则使用 Jest
- 遵循项目现有测试框架，不引入新的

## 测试结构

```
src/features/<name>/
├── <name>.test.ts       # 单元测试（与源文件同目录）
└── __tests__/           # 集成测试（可选）
    └── integration.test.ts
```

## 测试规范

### 命名

```
describe('<模块名>', () => {
  it('should <预期行为> when <条件>', () => { ... });
});
```

### 覆盖率要求

- 核心业务逻辑: ≥ 90% 行覆盖率
- 工具函数: ≥ 80% 行覆盖率
- 其他: ≥ 70% 行覆盖率
- 不应为了覆盖率写无意义的测试

### 测试原则

- **每个测试独立**: 不依赖其他测试的状态，不使用共享可变状态
- **测试行为而非实现**: 测试输入→输出，不测试内部调用顺序
- **一个断言一个概念**: 避免在一个 `it` 中测试多个不相关的行为
- **使用 Arrange-Act-Assert 模式**:
  ```typescript
  // Arrange
  const input = { ... };
  // Act
  const result = functionUnderTest(input);
  // Assert
  expect(result).toEqual(expected);
  ```

### 禁止事项

- ❌ 测试之间共享数据库/文件状态
- ❌ 使用真实的网络调用（mock 外部 API）
- ❌ 测试中包含 `setTimeout`/`sleep`
- ❌ 跳过测试而不加 `// TODO: fix by <date>` 注释
- ❌ `expect().toBe(true/false)` — 使用 `toBeTruthy()`/`toBeFalsy()`
