# Private Suite

面向个人数字生活、职业档案、每日简报与历史制度推演管理的纯静态端到端应用套件，独立托管于 `private.jonathanzhuxh.com` 单 PWA 体系下。

## 核心模块（6 大模块）

- **Accounts**：账号与域名邮箱台账（支持按分级/状态筛选、一键生成私有域名邮箱与直连读写私有数据仓）。
- **Memory**：个人编年史与专题长文记录（直连私有数据仓读取归档，支持全文检索与章节目录）。
- **Resume**：职业档案事实源维护工具（个人信息、职业画像、任职经历、代表项目与方法论，支持双向读写私有数据仓与本地 Markdown 导入）。
- **Career**：求职工作台、双语简历导出（EN/ZH DOCX & MD）、JD 匹配分析、面试问答准备与常用文本库（支持 Gemini AI 辅助与双向读写私有数据仓）。
- **Newspaper**：每日自动化简报与专题阅读器（支持常规/专题视图切换与消息源配置直接写回）。
- **Sandbox**：「架空 2000 年」东亚地理版图与进化型政治制度推演工作台（两行顶栏直达 7 大专题，支持 483 单元边界编辑、军事部署、交通走廊、交互式制度图谱与 Markdown 文库阅读）。

## 架构与安全

- 纯静态原生 HTML / CSS / ES Modules 实现，零构建工具与零第三方服务器依赖。
- 统一集成个人主保险库（PBKDF2-SHA256 + WebAuthn PRF 通行密钥 + AES-GCM-256），解锁后通过统一加密回写令牌（`write-token.enc.json`）经 GitHub API 直连读写私有数据仓库；共用 Gemini 密钥盒（`gemini-key.enc.json`）保留独立 AES-GCM 对称加密。
- Service Worker 仅缓存同源静态应用壳子，严格排除加密配置与跨域 API 端点。

## 访问入口

- 统一入口：<https://private.jonathanzhuxh.com/>（需通过个人保险库解锁）
