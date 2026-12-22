# Private Suite

面向个人数字生活、职业档案与每日简报管理的纯静态端到端加密 Web 应用套件，独立托管于 `private.jonathanzhuxh.com` 单 PWA 体系下。

## 核心模块

- **Memory**：个人编年史与专题长文记录（客户端信封解密，支持全文检索与章节目录）。
- **Career**：Local-First 职业履历、项目资产、JD 匹配分析与双语简历导出工具。
- **Newspaper**：每日加密简报与专题阅读器（支持常规/专题视图切换与消息源配置管理）。

## 架构与安全

- 纯静态原生 HTML / CSS / ES Modules 实现，零构建工具与零第三方服务器依赖。
- 统一集成个人端到端加密保险库（PBKDF2-SHA256 + WebAuthn PRF 通行密钥 + AES-GCM-256）、RSA-OAEP 信封加密与单 PWA 安装入口（`scope: "/"`）。
- Service Worker 仅缓存同源静态应用壳子，严格排除加密档案、密钥配置与跨域端点。

## 访问入口

- 统一入口：<https://private.jonathanzhuxh.com/>（需通过个人保险库解锁）
