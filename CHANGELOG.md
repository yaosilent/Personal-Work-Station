# 变更记录

> 每次迭代用 `npm run log -- "一句话说明"` 自动追加，最新在最上面。
> 只记「做了什么、为什么、影响范围」，不抄 commit diff。

<!-- changelog:entries -->

## 2026-11-26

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
