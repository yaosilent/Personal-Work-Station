# AGENTS.md — Study Desk 协作约定

> 面向所有 AI 编码代理（也适用于人类）。开始任务前先读本文件，再按需读 `docs/`。
> 项目根目录：仓库根；包管理器：npm；技术栈：React 19 + TS 7 + Vite 8 + Dexie 4。

## 1. 先读什么

| 你要做的事       | 必读                                           |
| ---------------- | ---------------------------------------------- |
| 任何改动         | 本文件 + `docs/engineering-standards.md`       |
| 产品行为/验收    | `docs/requirements.md`                         |
| 找活/更新进度    | `docs/tasks.md`                                |
| 数据/schema/迁移 | `docs/data-model.md` + `src/db/db.ts`          |
| 架构/分层/ADR    | `docs/architecture.md`                         |
| 踩坑/兼容        | `docs/pitfalls.md`                             |
| 测试             | `docs/testing.md`                              |
| 同步/合并        | `docs/sync-design.md` + `src/services/sync.ts` |

## 2. 常用命令

```bash
npm install
npm run dev
npm run typecheck
npm run lint
npm run test
npm run build
npm run preview
npm run format
npm run log -- "一句话说明本次迭代"
```

最低通过线：`typecheck && lint && test && build`。没跑通不得声称完成。

## 3. 不可违反的硬约束

1. **数据不丢**：多表写入必须事务；删除用软删除；备份/恢复先校验后写入；失败回滚。
2. **UI 不直接碰 Dexie**：只能调 `src/db/repositories/*` 或 `src/services/*`。
3. **schema 只追加版本**：禁止改已发布 `db.version(n)`；不得在升级中清库；同步 `docs/data-model.md`。
4. **计时只信时间戳**：禁止用 `setInterval` 累加作为事实；必须处理暂停/刷新/跨午夜；同设备单会话。
5. **统计不造假**：完成率、专注时长、掌握度分开；证据不足显示「暂无足够数据」。
6. **导入/合并/删除不静默覆盖**：Markdown 导入必须预览确认；恢复必须危险确认；合并冲突默认跳过并逐项选择；删除提供撤销或可恢复。
7. **不引入后端**：无 Node 服务、云数据库、账号、自动云同步；跨设备只走文件包。
8. **不用 `localStorage` 存业务数据**；AI Key 只放 `sessionStorage`，不进 IndexedDB/备份/日志。
9. **不把密钥/笔记/题目写进日志或仓库**。
10. **移动优先**：390px 无横向溢出；触控目标约 44px；重要操作不依赖 hover。
11. **AI 不自动写数据**：只给建议，必须人工确认；不得直接改掌握度/计划。

## 4. 改动流程

1. **定位**：在 `docs/tasks.md` 找对应任务；没有就先加一条（含验收标准）。
2. **读代码**：先读同 feature 的现有实现与相关 repository，不重复造轮子。
3. **设计**：涉及 schema/公共 API/跨 feature，先改 `docs/architecture.md` 或 `docs/data-model.md` 的草案，再动代码。
4. **实现**：小步提交；组件拆小；纯逻辑放 `domain/`/`services/`；数据访问放 repository。
5. **验证**：跑四条命令；移动/桌面各看一次；边界（空/错/离线/重复）走一遍。
6. **收尾**：
   - 更新 `docs/tasks.md` 状态与验证方式；
   - `npm run log -- "..."` 追加 `CHANGELOG.md`；
   - 新坑写 `docs/pitfalls.md`；
   - 行为变化同步 `docs/requirements.md`（如验收标准变了）。
7. **交付说明**：写清「已完成 / 未完成 / 已验证方式 / 未验证（真机等）/ 已知限制」。

## 5. 代码约定速查

- 路径别名 `@/`；组件 `PascalCase.tsx`；模块 `kebab-case.ts`；测试 `*.test.ts(x)`。
- 不写 `any`、不 `@ts-ignore`；用 `unknown` + 收窄。
- 颜色/间距只用 `src/styles/tokens.css` 变量；不引 UI 框架。
- 数据订阅 `useLiveQuery(() => repo(...), [deps])`；查询函数只读。
- 表单 Zod 校验（`src/db/validation.ts`），错误就地展示。
- 图标按钮要有 `aria-label`；弹窗用 `Modal`；危险操作 `ConfirmDialog`。
- 日期用 `utils/date.ts`；不要 `new Date('YYYY-MM-DD')`。

## 6. 当前状态（2026-11-27，阶段 6 完成，v0.3.0）

- 闭环：导入 → 今日 → 专注 → 知识三层 → 错题/复习 → 统计 → `.studybox` → 合并包 → AI 建议/掌握度评估。
- 验证：typecheck ✅、lint 0 error/0 warning、test 157 passed（28 files）、build ✅（入口 279.31 kB / gzip 89.94 kB，precache 35）。
- 阶段 6 已做（v0.3.0，schema v4）：
  - 主导航收敛为今日/计划/我的；知识/复习为下一层，旧路由与深链保留；
  - 今日条目操作台（开始/暂停/结束、更新知识、录错题、结束面板）；
  - 计时挂科目（未分类不阻塞）、今日总时长与各科目时长；
  - 知识三层封顶（chapter/section，旧深层 legacy 可手动提升）、大纲 Markdown/纯文本导入 + AI 定位草稿；
  - AI 记忆 `ai.memory`（结构化、限长、导出 memory.md、只读注入、随同步迁移）；
  - 掌握度 AI 评估（证据门槛、确认后档位 + `masteryAssessments` 同事务、只追加）。
- 未做 / 挂起：学习热力图（先调研）、docx 大纲导入（需批准依赖）、changeLog 裁剪、真实 AI provider 连通性、HarmonyOS/iOS 真机。
- 已知限制见 `docs/pitfalls.md`；不要把它们悄悄「修」成假象。

## 7. 禁止的「聪明」做法

- ❌ 为了让测试过而改断言/删用例。
- ❌ 为了快而跳过事务、直接 `db.tasks.put`。
- ❌ 用 `localStorage` 缓存业务数据「临时顶一下」。
- ❌ 在导入失败时保留半写数据。
- ❌ 把 AI 输出直接写掌握状态/永久改计划。
- ❌ 用时长推算掌握度或伪造正确率。
- ❌ 未验证就更新 tasks 为完成。
- ❌ 大范围重写样式/目录而不说明理由。

## 8. 需要先问人的情况

- 要改 schema 且涉及破坏性迁移。
- 要引入新依赖（尤其 >50 kB 或改变架构）。
- 要改变产品口径（完成率/掌握度/复习间隔）。
- 要执行 `git init`、删除文件、重置数据、提交/推送。
- 真机行为无法验证，但需求要求「必须支持」。

## 9. 交付模板

```markdown
## 本次完成

- ...

## 验证

- npm run typecheck / lint / test / build：...
- 手工：390px / 桌面 / 离线 / 边界

## 未完成 / 已知限制

- ...

## 文档

- docs/tasks.md、CHANGELOG.md、docs/pitfalls.md 已更新
```
