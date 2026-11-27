# 技术栈、编码规范与工程约束

> 面向所有协作者（人类与 AI）。改代码前先读本文件；与本文冲突的「顺手写法」一律不采纳。
> 最后更新：2026-11-26

## 1. 技术栈（锁定）

| 层   | 选型                                      | 说明                                                                 |
| ---- | ----------------------------------------- | -------------------------------------------------------------------- |
| 构建 | Vite 8 + TypeScript 7                     | `tsc -b` 做类型检查，`vite build` 产出                               |
| UI   | React 19 + React Router 7                 | **HashRouter**，静态托管无需重写规则                                 |
| 样式 | 原生 CSS + 设计令牌                       | `src/styles/tokens.css`，语义类名；不引 Tailwind/CSS-in-JS/UI 组件库 |
| 数据 | IndexedDB + Dexie 4                       | `src/db/db.ts` 唯一 schema；`dexie-react-hooks` 订阅                 |
| 校验 | Zod 4                                     | 表单与导入边界统一走 `src/db/validation.ts`                          |
| 日期 | date-fns + 本地日期工具                   | 业务日期用 `YYYY-MM-DD` 字符串，时间戳用毫秒                         |
| 压缩 | fflate                                    | `.studybox` ZIP 与合并包，无 Node 依赖                               |
| AI   | fetch + Zod                               | Mock / OpenAI 兼容 BYOK；不引 SDK，密钥只存 sessionStorage           |
| PWA  | vite-plugin-pwa / Workbox                 | 只在生产构建启用 SW                                                  |
| 图标 | lucide-react                              | 不手写重复 SVG                                                       |
| 测试 | Vitest + Testing Library + fake-indexeddb | 纯函数与数据层优先                                                   |
| 质量 | oxlint + Prettier                         | 0 error 为通过线                                                     |

禁止引入：Node 后端、PostgreSQL/MySQL、Redis、消息队列、微服务、大型全局状态库（Redux/MobX）、重型 UI 框架、需要服务端渲染的方案。

## 2. 目录与分层

```text
src/
  app/            路由、应用装配
  components/     ui（Toast/Modal/StatusBadge）、layout（AppShell/ErrorBoundary）
  features/       按业务域组织的页面与局部组件
  db/
    db.ts         Dexie schema 与版本
    validation.ts Zod schema
    repositories/ 数据访问（唯一允许直接碰 db 的地方）
  services/       跨仓储的业务流程（markdown-import、studybox）
  domain/         无 IO 的纯领域逻辑（timer）
  hooks/          React 复用逻辑
  utils/          日期、错误等纯工具
  types/          domain.ts 实体类型
  styles/         设计令牌与样式
```

硬边界：

- **UI 不直接操作 IndexedDB/Dexie**；只能调用 `db/repositories/*` 或 `services/*`。
- 跨表事务放在 repository/service；组件不拼事务。
- 纯计算（计时、解析、统计）与 React/DB 解耦，便于单测。
- 一个 feature 不 import 另一个 feature 的内部组件；共享能力上移到 `components/` 或 `hooks/`。

## 3. 命名与代码风格

- 组件文件与组件名 `PascalCase`；函数/变量 `camelCase`；类型/接口 `PascalCase`；常量 `SCREAMING_SNAKE_CASE`。
- 文件名：组件 `PascalCase.tsx`；模块 `kebab-case.ts`；测试 `*.test.ts(x)`。
- 导入顺序：React/第三方 → `@/` 绝对路径 → 相对路径 → 类型（`import type`）。
- 使用 `@/` 别名，禁止 `../../../` 深层相对路径。
- Prettier 配置为准：无分号、单引号、尾逗号、行宽 100。提交前 `npm run format`。
- 不写 `any`；确实未知用 `unknown` 并收窄。不使用 `@ts-ignore`，必要时 `@ts-expect-error` 并写原因。
- 不保留未使用变量/参数（`noUnusedLocals`/`noUnusedParameters` 已开）。
- 注释解释「为什么/约束」，不复述代码；关键取舍写入 `docs/architecture.md` 或 `docs/pitfalls.md`。

## 4. 数据规则（不可协商）

1. 所有实体有稳定 `id`（`createId(prefix)`）、`createdAt`、`updatedAt`、`deletedAt`。
2. 删除一律软删除；查询默认过滤 `deletedAt !== null`。需要恢复的 UI 提供撤销。
3. 时间统一毫秒时间戳；业务日期用本地 `YYYY-MM-DD`。禁止用 `new Date(string)` 解析 `YYYY-MM-DD`（会按 UTC）。
4. schema 变更只能**追加** `db.version(n+1)`；禁止修改已发布版本的 stores；升级不得清库；任何 schema 变更同步更新 `docs/data-model.md`。
5. 多表写入必须在 `db.transaction('rw', ...)` 内；失败回滚，不允许半写状态。
6. 不用 `localStorage`/`sessionStorage` 存业务数据；设置项也走 `settings` 表。
7. 完整备份/恢复是整体替换，不是 merge；`.studybox` 必须校验 manifest、版本、表名、结构与 checksum。合并包（formatVersion=2）只走 `buildMergePreview → applyMerge`，不得调用恢复入口。
8. 合并不静默采用任一方：冲突默认跳过，用户逐项选择；追加型实体按 ID 去重；写入必须单事务。
9. 不把 API Key、笔记全文、题目内容写进日志或错误上报。AI Key 只能放 `sessionStorage`，不得进入 IndexedDB/备份包。

## 5. 计时规则（最容易写错）

- 状态只存时间戳与累计值：`startedAt`、`accumulatedSeconds`、`lastResumedAt`、`pausedAt`、`targetSeconds`。
- 展示秒数调用 `getElapsedSeconds/getRemainingSeconds/getProgress`；**禁止**用 `setInterval` 自增作为事实来源。
- 暂停时把当前区间累加进 `accumulatedSeconds` 并清空 `lastResumedAt`；恢复时写新的 `lastResumedAt`。
- 同设备只允许一个活动会话；开启前查 `findActiveSession()`。
- 跨午夜、刷新、锁屏、休眠都按时间戳计算；`segments` 记录运行区间，日用统计按自然日交集切分；测试必须覆盖。
- 到点自动结算只作为体验增强；失败要提示用户手动结束，不能丢记录。

## 5.1 AI 规则

- 默认 Mock，不联网；真实 provider 必须由用户显式选择并填 Base URL / 模型 / Key。
- Key 只进 `sessionStorage` + 内存兜底；禁止写日志、IndexedDB、`.studybox`。
- 只发送当前请求所需的最小上下文，不自动附带全量笔记/错题。
- 输出必须可拒绝；AI 不得直接写任务/复习/掌握度，必须先展示、由用户确认。
- 捕获 401/403 与 CORS/网络错误并给可读提示，不吞错。

## 6. React 规范

- 函数组件 + hooks；不写 class 组件（错误边界除外）。
- 派生数据在渲染中计算，不用 `useEffect` 同步 state。
- 数据订阅统一 `useLiveQuery(() => repositoryFn(args), [deps])`；查询函数必须是纯读取。
- 异步动作统一走 `useAsyncAction` 或局部 `busy`，按钮禁用防重复提交。
- 列表 key 用稳定 id，不用数组下标。
- 表单：受控组件、label 绑定、提交前 Zod 校验、错误就地展示。
- 所有 `<button>` 明确 `type="button"`（表单提交除外）；图标按钮必须有 `aria-label`。
- 弹窗用原生 `<dialog>` + `Modal`；关闭时恢复焦点；危险操作二次确认。
- 不引入全局状态；跨页共享靠 IndexedDB 与 URL/路由。

## 7. 样式与响应式

- 颜色、间距、圆角、阴影只用 `tokens.css` 变量；禁止散落魔法色值。
- 断点：手机 `<768px` 单列 + 底部导航；`768–1199px` 双栏；`>=1200px` 侧栏。
- 触控目标不小于 44px；重要操作不依赖 hover；`hover` 样式放在 `@media (hover: hover)` 内。
- 禁止横向溢出；长标题/长单词要 `overflow-wrap`；表格在窄屏转卡片。
- 状态色必须配文字/图标，不能只靠颜色表达。
- 支持 `prefers-reduced-motion`；动效只用于反馈，不阻塞操作。
- 模态框与底部导航要考虑 `env(safe-area-inset-bottom)`。

## 8. 可访问性与文案

- 页面有唯一 `h1`；标题层级不跳级。
- 表单控件有 label；错误信息与控件关联；`aria-live` 用于 toast。
- 空状态说明「为什么空 + 下一步做什么」，不只写「暂无数据」。
- 中文文案直接、具体；不用夸张承诺；不把估算写成事实。
- 时间、数字、百分比格式统一走 `utils/date.ts` 或本地格式化函数。

## 9. PWA 与离线

- Manifest、图标、主题色、`start_url`、`scope` 必须与 HashRouter 兼容。
- SW 只在生产构建生成；开发阶段 `devOptions.enabled=false`，避免缓存干扰。
- 缓存分三层：应用壳（precache）、静态资源、用户数据（IndexedDB）。**IndexedDB 不是 SW Cache**。
- 首次访问不保证离线；离线提示要说明「已缓存的部分可用」。
- 通知、后台同步、安装提示都是渐进增强，能力检测失败时静默降级。

## 10. 测试要求

- 新增纯逻辑必须带单元测试；修 bug 先写能复现的用例。
- 必测：计时状态/跨午夜、Markdown 解析与去重、导入事务、备份 schema/校验、软删除过滤、统计口径。
- 数据层测试用 `fake-indexeddb`；每个用例前清表，不依赖执行顺序。
- 组件测试只测行为，不测实现细节；查询优先用 role/label/text。
- 手工验收按 `docs/requirements.md` 的「验收日」执行；无真机必须在交付说明中写明。
- 最低通过线：`npm run typecheck && npm run lint && npm run test && npm run build`。

## 11. 依赖与安全

- 新增依赖前先问：能否用现有依赖/原生 API 完成？会被打包进首屏吗？维护活跃吗？
- 锁定版本用 `^` 需谨慎；升级依赖单独提交，并跑完整验证。
- 不把密钥写入仓库、示例数据或 `VITE_*` 环境变量（前端环境变量不是秘密）。
- 导入文件、备份包都视为不可信输入：限制大小、校验结构、捕获异常、给中文错误。
- 不在日志中打印完整笔记、题目、答案、API Key。

## 12. Git 与迭代

- 一个提交只做一件事；消息用 `type(scope): 描述`，如 `feat(planner): 支持 Markdown 预览勾选`。
- 不提交 `dist/`、`.preview-*.png`、`.chrome-profile/`、本地数据库、`.env*`。
- 每次功能/修复/重构/文档变更，必须执行：
  1. 更新 `docs/tasks.md` 的状态；
  2. 运行 `npm run log -- "..."` 追加 `CHANGELOG.md`；
  3. 若踩坑或留 workaround，更新 `docs/pitfalls.md`；
  4. 涉及结构/契约，更新 `docs/architecture.md` 或 `docs/data-model.md`。
- 未验证的功能不能标记为完成；未做真机验证要标明「模拟器/浏览器验证」。

## 13. 明确禁做

- ❌ 用 `setInterval` 累加作为计时事实来源。
- ❌ UI 组件直接 `db.tasks.put(...)` 或绕过 repository。
- ❌ 修改已发布 Dexie 版本的 stores；在 upgrade 中清库。
- ❌ 静默覆盖用户数据；导入/恢复不做预览与确认；合并冲突自动采用任一方。
- ❌ 用学习时长推算掌握度，或伪造正确率/掌握分。
- ❌ 把 AI 输出直接写入掌握状态或永久修改计划。
- ❌ 引入后端、云数据库、账号体系、自动云同步。
- ❌ 用 `localStorage` 存业务数据。
- ❌ 为「好看」引入重型 UI/动画/图表库而不评估包体。
- ❌ 把密钥、笔记、题目写进日志或提交到仓库。
- ❌ 删除/重写用户原始 Markdown；只保存原文与解析结果。
- ❌ 在未跑通 typecheck/lint/test/build 时声称完成。

## 14. 完成定义（Definition of Done）

一个任务算完成，必须同时满足：

- [ ] 行为符合 `docs/requirements.md`，边界情况有处理。
- [ ] 类型检查、lint、相关测试、生产构建通过。
- [ ] 移动端 390px 与桌面宽度无横向溢出，主要操作可键盘/触控完成。
- [ ] 空状态、加载、错误、离线状态有合理反馈。
- [ ] 数据写入在事务内，失败不留下半成品；删除可撤销或可恢复。
- [ ] 文档/任务清单/CHANGELOG 已更新；新坑已记录。
- [ ] 交付说明写清「已验证 / 未验证 / 已知限制」。
