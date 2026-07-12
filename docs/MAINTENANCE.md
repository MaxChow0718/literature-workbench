# Literature Workbench 维护与恢复

## 受保护数据

以下内容不得提交到 Git、朋友试用包或公开分享位置：

- `.env`
- `prisma/dev.db` 及 SQLite journal/WAL 文件
- `storage/pdfs/`
- `share/`、`output/` 和临时上传目录

## 恢复点约定

每次高风险变更前，在本机受保护的备份根目录建立带时间戳的恢复点，例如：

`$WORKBENCH_BACKUP_ROOT\literature-workbench\YYYYMMDD_HHMMSS`

恢复点应包含源码、SQLite online backup、受控 PDF、SHA256 清单、环境变量名称清单和恢复说明，但不得包含任何环境变量值。恢复副本必须单独验证 SQLite 完整性、外键、Paper/PDF 映射和文件哈希。

## 修改前检查

1. 确认 D 盘最近恢复点仍可读。
2. `git status --short` 不应出现 `.env`、数据库、PDF、分享包或临时上传文件。
3. 涉及数据库状态变更时，先运行 `npm test` 与 `npm run audit:data`。

## 修改后质量门

```bash
npm test
npm run audit:data
npm run lint
npm run build
```

启动生产构建后：

```bash
npm run test:smoke
npm run health
```

另外运行现有四项库质量审计：

```bash
npm run quality:audit
npm run quality:audit-readable
npm run quality:audit-experience
npm run quality:audit-integrity
```

## Standalone 生产构建

`npm run build` 会按 Next.js standalone 规范生成最小服务、复制 `.next/static`/`public`，并在构建后自动清除和审计 `.env`、数据库、用户 PDF 与证书文件。构建若发现运行时密钥值进入 bundle 会直接失败。

本机使用 `npm start`：启动器会从项目根目录加载本机 `.env`，并把数据库与 PDF 指向项目外部的受保护数据目录；`.next/standalone` 自身不保存真实数据。独立部署时直接运行 `node server.js`，并由运行环境显式提供：

- `DATABASE_URL`
- `WORKBENCH_STORAGE_ROOT`
- `AUTH_SECRET`
- 所需 AI Provider 的运行时密钥

不要把本机 `.env`、`prisma/dev.db` 或 `storage/pdfs/` 复制进 standalone 包。

## KeyInfo 状态规则

- `confirmed`：当前已采用的正式版本，每篇最多一个。
- `pending` / `needs_review`：当前待审草稿，两者合计每篇最多一个。
- `superseded`：被新版本替代的历史记录，保留以便审计。
- `rejected`：明确拒绝的历史记录。

生成草稿不会立即覆盖 Paper 的正式字段；确认时才在事务内更新 Paper、切换 KeyInfo 状态并接受对应建议。

## 恢复验证

恢复后必须确认：

- SQLite `PRAGMA integrity_check` 为 `ok`。
- `PRAGMA foreign_key_check` 返回 0 行。
- Paper 数量、PDF 数量和 SHA256 与备份清单一致。
- `.env` 由本机重新配置，不从分享包或版本历史恢复真实密钥。
- `npm test`、lint、build 和 smoke test 均通过。
