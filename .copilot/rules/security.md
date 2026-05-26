---
tags: [security]
description: "安全规则 — 任务涉及安全时加载，定义输入验证、认证授权、密钥管理、常见漏洞防范"
---

# Security Rules

## 输入验证

- **所有外部输入必须验证**: 请求体、查询参数、URL 参数、headers、cookies
- 使用 schema 验证库（Zod / Yup / Joi），不要手写验证逻辑
- SQL 查询使用参数化查询（Prepared Statements），绝不拼接字符串
- 文件上传限制：类型白名单、大小上限、病毒扫描（如适用）

## 认证与授权

- JWT: 设置合理的过期时间（access token ≤ 15min, refresh token ≤ 7d）
- 密码: 使用 bcrypt/argon2 哈希，绝不明文存储
- API Key: 从环境变量读取，绝不在代码中硬编码
- CORS: 配置白名单，不使用 `Access-Control-Allow-Origin: *`
- CSRF: 状态变更端点需要 CSRF token（如适用）

## 密钥管理

- 所有密钥/令牌通过环境变量注入，不从文件读取
- `.env` 文件必须在 `.gitignore` 中
- 绝不提交 `.env`、`.env.local`、`credentials.*` 到版本控制
- 日志中绝不输出密钥、令牌、密码

## 常见漏洞防范

| 漏洞 | 防范措施 |
|---|---|
| SQL 注入 | 参数化查询 / ORM |
| XSS | 输出编码、CSP header |
| CSRF | CSRF token、SameSite cookie |
| SSRF | URL 白名单、禁止内网 IP |
| 路径遍历 | 路径规范化 + 白名单校验 |
| ReDoS | 避免用户输入进入正则 |
| 时序攻击 | 使用 `crypto.timingSafeEqual` |
| 批量分配 | 显式白名单字段（如 Zod `.pick()`） |

## 禁止事项

- ❌ 在代码/注释/commit 中硬编码密钥
- ❌ 使用 `eval()` / `new Function()` / `vm.runInNewContext()`
- ❌ 使用 `innerHTML` / `dangerouslySetInnerHTML` 处理用户输入
- ❌ 禁用 HTTPS 或证书验证
- ❌ 在日志中输出敏感信息（密码、令牌、PII）
- ❌ 使用弱哈希算法（MD5、SHA1）做安全用途
