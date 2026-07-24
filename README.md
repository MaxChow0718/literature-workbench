# Literature Workbench / 文献工作台

面向高校学生、研究生、博士生、教师和科研人员的文献处理 Web MVP。应用覆盖“文献获取 -> 阅读理解 -> 翻译改写 -> 摘录笔记 -> 标签归档 -> 观点证据链 -> 知识网络 -> 引用导出”的科研工作流。

> 当前版本：`0.1.0-alpha`。项目采用 [Apache License 2.0](LICENSE)，目前仍是研究预览版，不承诺自动生成可投稿论文。参见 [开源准备清单](docs/OPEN_SOURCE_READINESS.md)、[贡献说明](CONTRIBUTING.md)、[安全策略](SECURITY.md)和[变更记录](CHANGELOG.md)。

## 项目结构

```text
literature-workbench/
  prisma/
    schema.prisma              # Prisma + SQLite 数据模型
    dev.db                     # 本地开发数据库
  storage/
    pdfs/                      # 用户上传 PDF，本地保存，不暴露真实服务器路径
  src/
    app/                       # Next.js App Router 页面和 API Routes
      api/                     # Auth、文献、PDF、AI、检索、证据链、导出等接口
      library/                 # 文献库
      papers/[id]/             # 文献详情
      reader/                  # PDF 阅读页
      knowledge/               # 知识树
      evidence/                # 观点证据链
      review/                  # 文献矩阵和综述素材
      settings/                # 术语表、引用格式、AI/OCR/Zotero 预留配置
    components/                # 页面组件和基础 UI
    lib/                       # Prisma、Auth、PDF、AI、BibTeX、引用和导出服务层
```

## 安装与运行

```bash
npm install
copy .env.example .env
npm run db:init
npm run dev
```

打开 `http://localhost:3000`。

## 检查命令

```bash
npm run lint
npm run build
npm test
npm run audit:data
```

生产构建启动后，可运行 `npm run test:smoke` 检查八个主页面、`/api/health` 和 `/api/papers` 的响应结构。`npm run health` 在应用不可达或健康检查失败时会返回非零退出码，适合接入自动化质量门。

文献内容与研究材料可运行专项门禁：

```bash
npm run quality:audit-review
npm run quality:audit-knowledge
npm run quality:audit-evidence
```

证据页码可根据分页正文进行高置信回填。默认命令只预览；确认预览无误后才显式应用，匹配不到或跨页重复的内容不会猜测页码：

```bash
npm run quality:backfill-evidence-pages
npm run quality:backfill-evidence-pages -- --apply
```

## 数据库初始化

本项目使用 Prisma ORM + SQLite：

```bash
npm run db:init
npm run db:generate
```

`DATABASE_URL` 默认使用 `.env` 中的 `file:./dev.db`。初次访问时会自动创建默认工作区、基础标签、文件夹、引用样式和术语表种子数据。

## 已实现页面

- Dashboard：首页统计、最近文献、最近摘录、最近笔记、知识树节点和 AI 建议。
- 文献库：上传单个/多个 PDF，或上传包含 PDF 的 ZIP；导入后自动解析、生成摘要、抽取关键信息、归档到“自动解析”，并支持手动录入、BibTeX 导入、搜索、筛选、批量打标签、加入文件夹和导出。
- 文献详情：元数据编辑、PDF 预览、文本提取、摘录、笔记、翻译、改写、关键内容提取确认、引用预览，以及基于开放元数据的前向/后向引文发现。
- PDF 阅读页：三栏布局，支持选中文本保存摘录、翻译、改写、本地库搜索、关联观点和知识树节点。
- 知识树：创建主题、理论、方法、变量、结论等节点，AI 建议需确认，支持关联文献和摘录。
- 观点证据链：观点、原文语句、解释、来源文献、适用位置和导出。
- 文献矩阵：选择文献生成矩阵，支持 CSV、Markdown、Word 原生引用文档和引用导出。
- 设置页：术语表、引用格式模板、真实 AI Provider、OCR、Zotero 双向题录同步，以及数据导出入口。

## API 路由概览

- `POST /api/auth/register`、`POST /api/auth/login`、`POST /api/auth/logout`、`GET /api/auth/me`
- `GET/POST /api/papers`，`GET/PATCH/DELETE /api/papers/[id]`
- `POST /api/papers/[id]/extract-text`，`GET /api/papers/[id]/file`
- `GET/POST /api/papers/[id]/notes`，`GET/POST /api/papers/[id]/excerpts`
- `POST /api/papers/[id]/translations`，`POST /api/papers/[id]/rewrites`
- `GET/POST /api/papers/[id]/key-info`，`POST /api/papers/[id]/key-info/confirm`
- `GET/POST /api/papers/[id]/citation-discovery`
- `GET/POST /api/search`
- `GET/POST /api/knowledge-nodes`，`PATCH/DELETE /api/knowledge-nodes/[id]`
- `POST /api/knowledge-nodes/[id]/link-paper`，`POST /api/knowledge-nodes/[id]/link-excerpt`
- `GET/POST /api/claims`，`POST /api/claims/[id]/evidence`
- `POST /api/review/matrix`
- `POST /api/bibtex`，`POST /api/ris`
- `GET /api/zotero/status`，`GET/POST /api/zotero/import`，`POST /api/zotero/sync-paper`
- `GET /api/export/bibtex`，`GET /api/export/ris`，`GET /api/export/matrix`，`GET /api/export/evidence`，`GET /api/export/excerpts`，`GET /api/export/word`
- `GET/POST /api/settings/glossary`，`GET/POST /api/settings/citation-styles`

## AI Service

AI 统一封装在 `src/lib/ai-service.ts`，页面和 API 不直接写死模型调用。系统支持 OpenAI、DeepSeek、通义、智谱及 OpenAI-compatible Provider；没有配置密钥或真实调用失败时，会回退到本地规则，并明确标记需要人工复核。

已预留函数：

- `translateText(input)`
- `rewriteAcademicText(input)`
- `extractKeyInfoFromPaper(input)`
- `suggestTags(input)`
- `suggestFolder(input)`
- `suggestKnowledgeNodes(input)`
- `suggestClaims(input)`
- `findRelatedExcerpts(input)`
- `generateLiteratureMatrix(input)`
- `generateReviewMaterial(input)`
- `explainTheory(input)`
- `identifyMethods(input)`
- `comparePapers(input)`
- `searchLocalLibrary(input)`

所有 AI 结果都带有人工复核提示，不自动覆盖用户正式字段，不生成虚假 DOI、页码或文献。

## 导出能力

- 单篇文献笔记：Markdown
- 摘录：Markdown
- 证据链：Markdown / CSV
- 文献矩阵：CSV / Markdown
- Word：包含来源列表、可更新引用字段和参考文献字段的 `.docx`；仍可用 `?format=markdown` 导出纯文本素材
- 参考文献：BibTeX / RIS
- 引用格式：APA、GB/T 7714、BibTeX 基础生成

## 合规与安全边界

- PDF 仅支持用户上传或用户已有合法访问权限的文件。
- 本地文件通过受控 API 预览，不向前端暴露真实服务器路径。
- 删除文献时，关联笔记、摘录、翻译、改写、证据、知识树关系会随 Prisma 级联清理。
- 不实现绕过 CNKI、Web of Science、Elsevier、Springer、Wiley、JSTOR 等平台权限或付费墙的下载功能。
- Semantic Scholar 引文结果只作为外部候选；用户确认后才导入题录，系统不会自动下载受限全文。
- 文献来源记录 `sourceType`，包括 `user_upload`、`manual_entry`、`doi_lookup`、`open_access_link`、`external_database_link`。

## 已完成清单

- Next.js + React + TypeScript + Tailwind CSS Web MVP
- Prisma + SQLite schema，含 User、Workspace、Paper、Author、Folder、Tag、Note、Excerpt、Translation、Rewrite、KeyInfoExtraction、Claim、Evidence、KnowledgeNode、CitationStyle、GlossaryTerm、ImportRecord、ExportRecord、AiSuggestion 等模型
- 注册、登录、退出和用户独立文献库
- PDF 上传、本地保存、受控预览和文本提取
- 元数据录入、编辑、检索、筛选、归档
- 标签、文件夹、阅读状态、收藏、核心文献
- 摘录、笔记、翻译、改写和 AI 关键内容提取
- 本地文献库关键词/简单相似度搜索
- 观点证据链、知识树基础功能、AI 节点建议确认
- 文献矩阵、综述素材和多格式导出
- `.env.example` 和开发说明

## 已实现但仍需加强

- OCR Service：已支持页面级文本提取、质量判断和 Tesseract OCR；扫描版长文仍需人工抽查页码和识别质量。
- 向量检索：当前为关键词与简单相似度，后续可接入 embeddings 和本地/云向量库。
- 真实 AI Provider：已接入统一 Provider 层，但所有提取、综述和研究空白仍是候选，不能替代人工核验。
- Zotero：已提供状态检查和单篇同步接口；批量双向同步、冲突合并和 OAuth 仍需完善。
- 团队协作权限：已预留 Workspace/WorkspaceMember，后续扩展 owner/editor/viewer。
- Word 导出：已有导出路由，正式投稿前仍需检查引用格式、图表和版式。
- 浏览器插件和移动端：后续可复用现有 API Routes。

## 后续路线图

1. 为真实 AI 调用增加更清晰的费用边界、失败重试和可审计结果状态。
2. 完善页面坐标定位和人工页码确认，使证据可回到“文献—原句—页码—PDF”。
3. 增加向量检索与相似观点聚类，提升本地库搜索和证据链合并质量。
4. 完善知识树可视化、节点证据强度评分和研究问题视图。
5. 增加 Zotero 同步、团队协作权限、云同步和对象存储。
6. 增加 Word 插件、浏览器插件和移动端采集入口。

## 数据、版本与 KeyInfo 生命周期

- `prisma/dev.db` 和 `storage/pdfs/` 是用户真实数据，只能进入私有、带哈希的异盘备份，不能进入 Git 或朋友试用包。
- `.env` 可能包含真实 API Key，永远不提交；仓库只保存无密钥的 `.env.example`。
- `npm run build` 会生成并净化 Next.js standalone 包：复制浏览器静态资源，同时阻止 `.env`、数据库、PDF、证书和已配置运行时密钥值进入可部署目录；本机用 `npm start` 从项目根目录加载运行时配置。
- 项目已初始化本地 Git，但没有配置远程仓库。每次重要修改应在 `npm test`、`npm run lint` 和 `npm run build` 通过后提交。
- 每篇文献最多保留一个 `confirmed` 版本和一个 `pending/needs_review` 草稿。生成新草稿会淘汰旧草稿；确认新草稿时会在同一事务内淘汰旧确认版本和其他草稿，历史记录只改为 `superseded`，不物理删除。
- 完整维护、备份和恢复规则见 `docs/MAINTENANCE.md`。

## 真实 AI 与 OCR 配置

当前 AI Service 已支持真实模型接入。默认 `AI_SERVICE_PROVIDER=mock`，应用会继续使用本地规则回退；如需启用真实模型，在 `.env` 中配置：

```bash
AI_SERVICE_PROVIDER="openai"
OPENAI_API_KEY="sk-..."
OPENAI_MODEL="gpt-4.1-mini"
```

也可以使用 OpenAI-compatible 供应商：

```bash
AI_SERVICE_PROVIDER="compatible"
AI_API_KEY="your-key"
AI_BASE_URL="https://your-provider.example/v1"
AI_MODEL="your-model"
```

已预置 DeepSeek、通义千问兼容模式和智谱的环境变量。API Key 只在服务端读取，不会返回给浏览器。真实模型调用失败时，系统会自动回退到本地规则结果，避免上传和阅读流程中断。

OCR 流程已增强：

- PDF 文字层提取现在按页保存，并带质量评分。
- 扫描版或文字层乱码时，上传流程会自动 OCR；详情页和阅读页也可点击 `OCR` 手动重跑。
- OCR 使用 `pdftoppm` 将 PDF 转图片，再用 `tesseract.js` 识别。
- 默认识别前 20 页，可通过 `OCR_MAX_PAGES` 调整。

Windows 本地需要可执行 `pdftoppm`。如果设置页显示 `pdftoppm 未检测到`，请安装 Poppler 并把 `bin` 目录加入系统 PATH。

本地重测数据：

- `npm run data:reset` 会先把 `storage/pdfs` 中的非示例 PDF 备份到项目外的 `literature-workbench-backups`，再清空文献、摘录、证据链、知识节点和上传文件。
- `npm run data:import-core -- --dir=<备份目录>` 会把备份 PDF 重新批量导入，并标记为核心文献、自动 OCR 和自动解析。

## 发给朋友试用

如果只是让朋友体验，不要把你当前的数据库和 PDF 一起发出去。先构建，再生成干净试用包：

```bash
npm run build
npm run share:package
```

生成位置：`share/LiteratureWorkbench-FriendTrial.zip`。这个包会：

- 清空文献、摘录、证据链、知识节点和上传文件；
- 使用安全 `.env`，默认 `AI_SERVICE_PROVIDER=mock`，不包含你的 API Key；
- 自带 Windows 启动脚本，朋友解压后双击 `一键启动.bat` 即可打开；
- 默认是空库，适合让朋友上传自己的 PDF 测试；后续如需展示库，可再单独放 1-2 篇公开或已获授权的示例文献。
