# CLAUDE.md

本项目的协作约定集中在 [AGENTS.md](./AGENTS.md)，请先完整阅读。

要点（完整版以 AGENTS.md 为准）：

- 技术栈：React 19 + TypeScript 7 + Vite 8 + Dexie 4 + Zod 4；无后端、无账号、无自动云同步。
- 数据：IndexedDB（Dexie）；UI 只能通过 `src/db/repositories/*` 或 `src/services/*` 访问数据。
- 计时：只信时间戳（`startedAt` / `pausedAt` / `accumulatedSeconds`），禁止用 `setInterval` 累加。
- 提交前必须通过：`npm run typecheck && npm run lint && npm run test && npm run build`。
- 改动后更新 `docs/tasks.md`，并执行 `npm run log -- "..."` 追加 `CHANGELOG.md`。
- 不要为了让测试通过而改断言；不要静默覆盖用户数据；不要伪造掌握度。
- 产品/验收看 `docs/requirements.md`，架构看 `docs/architecture.md`，坑看 `docs/pitfalls.md`。
