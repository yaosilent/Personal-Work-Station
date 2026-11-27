# 变更记录

> 每次迭代用 `npm run log -- "一句话说明"` 自动追加，最新在最上面。
> 只记「做了什么、为什么、影响范围」，不抄 commit diff。

<!-- changelog:entries -->

## 2026-11-28

### 01:02 · 阶段 6：一天一条线（v0.3.0）——三导航与今日条目操作台、计时挂科目与时长统计、知识三层封顶与大纲导入+AI 定位、AI 记忆 memory.md、掌握度 AI 评估与只追加审计（schema v4）
- 分支：`main`

## 2026-11-27

### 23:05 · docs: 阶段 6 设计定稿（底部今日/计划/我的、知识复习下一层、大纲 A、未分类、memory 整值同步；热力图挂起待调研）

- 分支：`main`

### 22:58 · docs: 新增「一天一条线」设计草案与阶段 6 待办索引（今日闭环、科目级计时、统计热力图、大纲导入、AI 记忆、掌握度评估、信息架构减法）

- 分支：`main`

### 22:26 · 记录 2026-11-27 线上真机验收：Pages HTTPS 安装/离线/更新/刷新后数据不丢，及 v3 增量往返

- 分支：`main`

### 21:12 · 阶段 5：GitHub Pages HTTPS 发布（子路径构建、Actions 自动部署、发布/回滚/备份文档），打 tag v0.2.0 并推送

- 分支：`main`

### 21:04 · 阶段 4：复习间隔 60 天封顶与每日 20 条；知识点证据面板；统计 7/30 天四块独立且可展开来源

- 分支：`main`

### 20:52 · 阶段 3：AI 建议层接入（计划并排预览、知识点出题、错题归因），全部人工确认、不自动写掌握度

- 分支：`main`

### 20:14 · 修复真机反馈：知识点树行归档入口、弹窗 flex 滚动与保存可见性、删除/导入后知识树孤儿清理与展示

- 分支：`main`

### 19:29 · 阶段 2B：v3 增量合并包（changeLog 增量导出/应用、基线校验和、seq 缺口回退、tombstone、幂等、1000 条压测与 v1/v2 兼容）

- 分支：`main`

### 19:06 · 阶段 2A：changeLog 写入契约（schema v3 指针表 + 全仓储同事务指针）

- 分支：`main`

### 18:56 · 阶段 1：PWA 更新提示、备份提醒、五页状态统一、弹窗可访问性、大列表性能、暗色对比度、lint 清零与 T-06–T-08 测试

- 分支：`main`

### 17:47 · 真机验收通过；合并包 SHA-256 增加局域网 HTTP 纯 JS 回退

- Android Chrome 真机通过：安装、离线、锁屏计时、快速切页、手机导出合并包 → PC 导入合并。
- 新增 `src/utils/sha256.ts` 纯 JS 实现：无 `crypto.subtle` 的 HTTP 环境仍按 SHA-256 校验，不降级为 FNV；补 5 个标准向量测试。
- `.studybox` 测试增至 6 例（含无 subtle 回退）；总计 10 files / 45 tests。
- 文档同步真机结论、checksum 限制与安装/离线边界。
- 分支：`main`

### 17:16 · 修复 PWA 安装入口事件丢失：启动时捕获 beforeinstallprompt，设置页可直接安装；补充安卓/Chrome 安装指引；底栏与侧栏加入 touch-action 并空闲预加载页面 chunk，缓解快速连点切页；新增安装状态测试（9 files/39 tests）

- 分支：`main`

## 2026-11-26

### 23:32 · feat: 完成 M6 合并包与 M7 AI 边界，跨午夜精确归账；补仓储/合并/组件测试，共 38 例

- 分支：`main`
- 新增 v2 合并包：实体级对比、删除优先、冲突逐项选择、单事务与重复导入幂等；恢复与合并入口分流。
- 新增 AI 设置卡：Mock / OpenAI 兼容、BYOK 仅 sessionStorage、CORS/401 分流；仅建议，不自动写数据。
- 专注 `segments` 支持跨午夜按自然日切分；今日与近 7 天统计都按区间归账。
- 补仓储、合并、AI provider、TaskItem 组件测试；总数 23 → 38。
- 修复合并键顺序假冲突与删除科目后子树悬空引用；修复 CHANGELOG 同日条目空行。

### 23:14 · 路由级 lazy 拆包；移动端 7 档触控/离线审计；补计时与备份集成测试（23 例）

- 五个页面全部改为 `React.lazy` + `Suspense`；入口 JS 589 → 274 kB（gzip 88 kB），页面独立 chunk 13–30 kB。
- 触控目标统一到约 44px（任务勾选、编辑/删除、时长预设、小按钮）；320–1440 七档无横向溢出。
- 断网重载由 Service Worker 命中，应用壳与今日页可正常打开。
- 新增计时集成测试 4 例、`.studybox` 往返测试 1 例，总计 4 files / 23 tests。
- 真机仍待执行，可操作清单见 `docs/testing.md` §5.2.1。

### 23:08 · 最终验证通过：typecheck / lint / 18 例测试 / build

### 23:08 · 补齐五类约束文件与 CHANGELOG 自动化

### 22:50 · MVP 收尾

- 新增 `docs/`：需求、工程规范、任务、架构、数据模型、同步设计、测试、踩坑。
- 新增根 `AGENTS.md`、`CLAUDE.md`、`.cursor/rules/study-desk.mdc`，统一 AI 协作约束。
- `.studybox` 增加 checksum 算法白名单、全表完整性、记录数一致性校验；补 4 个服务测试。
- `vite.config.ts` 用 `import.meta.dirname` 替代 `__dirname`。

### 22:10 · MVP 主流程跑通

- 今日工作台、计划页、Markdown 导入预览、专注计时（暂停/恢复/自动结算）。
- 知识树 CRUD、错题与复习队列、7 天统计、`.studybox` 导出/整体恢复。
- PWA 图标与 manifest 完成；移动端 390px 与桌面 1440px 无横向溢出。
- 测试：timer 6、markdown 8、studybox 4，共 18 例通过。

### 21:30 · 工程初始化

- React 19 + TypeScript 7 + Vite 8 + Dexie 4 + Zod 4；oxlint + Prettier + Vitest。
- HashRouter、原生 CSS 设计系统、五页导航壳、IndexedDB schema v1→v2。
