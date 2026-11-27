# Study Desk

移动端优先、Local-first 的个人学习工作台。把「计划 → 任务 → 真实专注 → 知识点 → 测试/错题证据 → 复习」串成一个闭环，数据只保存在当前设备的浏览器里。

> 当前版本：`0.3.0`。在线使用：<https://yaosilent.github.io/Personal-Work-Station/>（HTTPS，可安装、离线、更新）。完整需求见 [docs/requirements.md](docs/requirements.md)，协作约束见 [AGENTS.md](AGENTS.md)，发布流程见 [docs/deployment.md](docs/deployment.md)。

## 现在能做什么

- **今日工作台**：今日任务、完成率、实际专注时长、待重新安排、最近专注、近 7 天统计。
- **计划与任务**：按天查看/切换日期；任务新建、编辑、完成、取消、软删除与撤销；未完成任务进入「待重新安排」，不静默顺延。
- **Markdown 导入**：确定性解析 `# 日期` / `## 科目` / `- [ ] 任务 | 分钟 | 优先级 | 时间 | 知识点`；导入前预览、逐条勾选、改标题、缺科目提示、重复检测；保存来源原文。
- **专注计时**：25/45/60/90 分钟预设；暂停/继续/结束；用 `startedAt + accumulatedSeconds` 时间戳推导，刷新或锁屏不丢时间；同设备只允许一个活动会话。
- **知识中心**：科目与树形知识点 CRUD、移动、软删除、搜索、状态与笔记；任务可关联多个知识点。
- **复习与错题**：记录题目、我的答案、正确答案、错因；每次作答追加 Attempt；简单间隔复习（困难 1 天 / 一般翻倍 / 容易三倍）；正确率证据不足时明确显示「暂无足够数据」。
- **统计**：计划完成率、实际专注时长、科目时间分配、知识点状态、测试正确率分开呈现，不互相换算。
- **备份、合并与恢复**：`.studybox` ZIP（manifest + data + checksum）完整导出；导入前预览记录数，确认后事务性整体恢复；另可导出只读 JSON 快照。M6 起支持单独的「合并包」：按实体对比、删除优先、冲突逐项选择后事务合并，不静默覆盖。
- **AI 接口边界**：设置页可选「本地 Mock」或「OpenAI 兼容 BYOK」。Mock 不联网；真实调用只把当前输入发给所填服务，密钥仅存当前标签页 `sessionStorage`，关闭即失效；AI 不会自动写任务、复习或掌握度。
- **PWA**：Manifest、Service Worker、离线壳、安装入口、图标；HashRouter 适配静态托管；五个页面路由级懒加载。

## 快速开始

要求 Node.js >= 22（开发使用 Node 24）。

```bash
npm install
npm run dev        # http://localhost:5173
```

其他命令：

```bash
npm run typecheck  # tsc -b
npm run lint       # oxlint
npm run format     # prettier --write .
npm run test       # vitest run
npm run build      # 类型检查 + 生产构建（生成 PWA）
npm run preview    # 预览 dist，http://localhost:4173
npm run log -- "完成 xxx"   # 向 CHANGELOG 追加一条迭代记录
```

首次打开是空状态，可点「载入示例数据」体验完整闭环；示例数据只允许在空库时载入，之后可在「我的 → 危险操作」清空。

### 在线使用与部署

线上站点由 GitHub Pages 托管，`main` 分支推送后由 GitHub Actions 自动构建部署：

- 地址：<https://yaosilent.github.io/Personal-Work-Station/>
- 构建子路径由 `APP_BASE_PATH=/Personal-Work-Station/` 注入；本地与局域网构建仍为 `/`。
- 首次部署需在仓库 **Settings → Pages** 把 **Source** 选为 **GitHub Actions**。
- 发布、回滚、备份纪律与安全核查见 [docs/deployment.md](docs/deployment.md)。

### 安装为 PWA

安装只会在**安全上下文**出现：`https://` 或 `http://localhost`。用 `http://192.168.x.x` 这类局域网 IP 打开时，浏览器不会提供安装，也不会启用 Service Worker。

- **手机在线使用**：直接打开上面的 HTTPS 地址即可安装、离线与更新，不需要连接电脑。
- **电脑 Chrome**：地址栏的安装图标可能被浏览器隐藏。点右上角 `⋮` → “投射、保存和分享” → “安装页面为应用”。应用内「我的 → 安装到设备」在浏览器允许时会出现安装按钮。
- **安卓**：用 Chrome 打开，`⋮` → “安装应用”。夸克等浏览器可能只创建桌面快捷方式，不支持独立安装与离线。
- **安卓 + 本机 localhost**：`adb reverse tcp:4173 tcp:4173` 后，手机 Chrome 打开 `http://localhost:4173`，即可安装与离线。

> 注意：安装、Service Worker 与离线缓存只认 HTTPS/localhost；但 `.studybox` 合并包的导入/导出不依赖安全上下文。手机在安全上下文导出的 SHA-256 包，在局域网 HTTP 的电脑上会走纯 JS SHA-256 校验，不会降级成 FNV。

## 技术栈

React 19 · TypeScript 7 · Vite 8 · React Router 7（HashRouter）· Dexie 4 / IndexedDB · Zod 4 · date-fns · fflate · vite-plugin-pwa · Vitest + Testing Library · oxlint + Prettier。样式为原生 CSS 设计令牌 + 语义类名，不引入 UI 框架。

详细取舍与边界见 [docs/architecture.md](docs/architecture.md)，编码约束见 [docs/engineering-standards.md](docs/engineering-standards.md)。

## 目录

```text
src/
  app/            路由与应用入口
  components/     ui / layout 通用组件
  features/       today / planner / focus / knowledge / review / analytics / settings
  db/             schema、校验、repositories（唯一数据访问层）
  services/       markdown-import、studybox 备份、sync 合并、ai provider
  domain/         计时等纯领域逻辑
  hooks/          useLiveQuery 封装与通用 hooks
  styles/         设计令牌与页面样式
  test/           Vitest setup
docs/             需求、架构、数据模型、测试、坑位、任务
scripts/          图标生成、CHANGELOG 追加
```

## 数据与隐私

- 业务数据只写入 IndexedDB（数据库 `study-desk`），不使用 `localStorage` 存业务数据。
- 不包含账号、云数据库、自动云同步；跨设备迁移靠手动导出/导入 `.studybox`。
- 完整备份是**整体替换**，不是合并；导入会先清空本机数据再写入，失败整体回滚。「合并包」才做实体级合并，冲突默认跳过、由你逐项选择。
- AI 是可选 BYOK：密钥只放 `sessionStorage`，不进 IndexedDB / `.studybox` / 日志；浏览器直连可能被 CORS 拦截。
- 浏览器存储可能被系统回收。建议在「我的」里申请持久化存储，并定期导出 `.studybox`。

## 当前边界

- 同步是**文件包合并**，不是后台/实时同步；v3 起支持 changeLog 增量包，基线不一致或 seq 缺口时自动回退整包对比。
- AI 已接入「解析计划 / 出题 / 错题归因」建议流程，全部需要人工逐条确认；不自动写任务、复习或掌握度。
- 不含 FSRS、通知/后台计时、OCR、番茄 ToDo 联动。
- 通知与后台属于渐进增强；计时的正确性只依赖时间戳，不依赖页面常开。
- Android Chrome 真机已通过安装、离线、锁屏计时、双设备合并包往返与快速切页；HarmonyOS 平板未单独验证。
- 入口 JS 约 275 kB（gzip 89 kB），五个页面已按路由拆包；设置页因包含备份与 AI 逻辑仍是较大 chunk。

## 文档索引

| 文档                                                           | 内容                              |
| -------------------------------------------------------------- | --------------------------------- |
| [docs/requirements.md](docs/requirements.md)                   | 总需求、目标、范围、验收标准      |
| [docs/engineering-standards.md](docs/engineering-standards.md) | 技术栈、编码规范、约束、禁做事项  |
| [docs/tasks.md](docs/tasks.md)                                 | 任务清单、进度、优先级            |
| [CHANGELOG.md](CHANGELOG.md)                                   | 变更记录（每次迭代追加）          |
| [docs/pitfalls.md](docs/pitfalls.md)                           | 已知坑、workaround、待重构点      |
| [docs/architecture.md](docs/architecture.md)                   | 分层、关键决策、目录职责          |
| [docs/data-model.md](docs/data-model.md)                       | 实体、索引、迁移规则              |
| [docs/testing.md](docs/testing.md)                             | 测试策略、用例与手工验收          |
| [docs/deployment.md](docs/deployment.md)                       | Pages 发布、回滚、备份与安全核查  |
| [AGENTS.md](AGENTS.md)                                         | AI/人类协作者的操作约束与完成定义 |
