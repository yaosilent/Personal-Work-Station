# 已知坑、临时 Workaround 与待重构点

> 目的：让下一个人少踩同样的坑。新增坑位请带「现象 / 原因 / 处理 / 是否彻底解决」。
> 最后更新：2026-11-27（阶段 2B 真机问题修复）

## A. 工程与环境

### A-01 TypeScript 7 移除 `baseUrl`

- **现象**：`tsc -b` 报 `TS5102: Option 'baseUrl' has been removed` / `TS5090`。
- **原因**：TS 7 不再支持 `baseUrl`，`paths` 必须相对 `tsconfig` 文件解析。
- **处理**：删除 `"baseUrl": "."`，改为 `"paths": { "@/*": ["./src/*"] }`。
- **状态**：已解决。

### A-02 Vite 配置里的 `__dirname`

- **现象**：Vite 8 提示 `__dirname` 不被 native config loader 支持，未来会报错。
- **处理**：`vite.config.ts` 改用 `path.resolve(import.meta.dirname, './src')`。
- **状态**：已解决；`tsconfig.node.json` 的 `types: ["node"]` 需保留。

### A-03 无头浏览器截图停在「正在读取本地数据」

- **现象**：用 `chrome --headless --screenshot --virtual-time-budget` 截图，IndexedDB 查询一直不返回，页面停在加载态。
- **原因**：虚拟时间/一次性截图在 IDB 回调完成前就截取；不是应用死锁。
- **处理**：用 CDP（`--remote-debugging-port`）连接后 `Runtime.evaluate` 等待并读取 DOM；或直接看真实浏览器。
- **状态**：验证方法已修正；应用本身正常。

### A-04 Lint 扫描到临时浏览器目录

- **现象**：本地跑 Chrome 调试后 `oxlint` 报 3000+ warnings（扫描 `.chrome-profile` 里的扩展压缩文件）。
- **处理**：删除 `.chrome-profile`；`.gitignore` 应忽略本地调试产物。当前 `npm run lint` 为 0 error / 26 warning，均为 React hooks 规则提示。
- **状态**：临时目录已清理；后续不要把调试 profile 放项目根目录。

### A-05 单 chunk 偏大

- **现象**：路由拆包前生产 JS 约 589 kB（gzip 183 kB），Vite 提示超过 500 kB。
- **原因**：所有页面静态 import，未做路由级拆分。
- **处理**：`React.lazy` + `Suspense` 拆五个页面，入口降至约 274 kB（gzip 88 kB）。
- **状态**：已解决（P0-15）；设置页因备份/AI 逻辑仍是较大 chunk，可继续按功能拆。

## B. 数据与 Dexie

### B-01 Dexie 版本号与 IndexedDB 版本号不是一回事

- **现象**：DevTools 里数据库 version 显示 `20`，代码里 `SCHEMA_VERSION = 2`。
- **原因**：Dexie 将声明版本 ×10 作为底层 IDB 版本。
- **处理**：只改 `db.version(n)` 与 `SCHEMA_VERSION`，不要手改 IDB 版本。
- **状态**：正常行为，记录避免误判。

### B-02 修改已发布 schema 会破坏老用户

- **风险**：直接改 `this.version(1).stores({...})` 在已安装用户上不会触发迁移，索引与代码不一致。
- **约束**：只能追加 `version(n+1)`；升级中不得清库；变更同步 `docs/data-model.md`。
- **状态**：已写入 `db.ts` 顶部注释与工程规范。

### B-03 `useLiveQuery` 查询函数里写库

- **现象**：页面无限刷新、事务嵌套报错。
- **原因**：liveQuery 依赖表变化，写入又触发查询。
- **处理**：查询函数只读；写入放事件 handler/repository。
- **状态**：约定，评审时检查。

### B-04 软删除过滤容易漏

- **现象**：删掉的科目/知识点仍出现在下拉框或统计里。
- **原因**：Dexie 没有全局软删除过滤，每个查询都要自己排除 `deletedAt !== null`。
- **处理**：仓储统一过滤；新增查询必须写测试。
- **状态**：当前主要查询已处理；新增查询仍需注意。

### B-05 备份校验算法不一致

- **现象**：在 HTTPS 环境导出（SHA-256），到非安全上下文导入时若用 FNV 重算，必然校验失败。
- **处理**：导入按 manifest 声明的算法重算；SHA-256 优先用 `crypto.subtle`，不可用时用 `utils/sha256.ts` 的纯 JS 实现，算法不变、不降级。FNV 仅用于兼容旧包。
- **状态**：已修复并加测试（缺表、记录数不一致、篡改、无 subtle 的 SHA 包均覆盖）。

### B-06 恢复是整体替换，不是合并

- **风险**：用户以为「导入」会合并两台设备的数据，结果本机被清空。
- **处理**：导入前预览记录数与导出时间，危险确认文案明确「完整替换，不合并」；事务失败回滚。另提供独立「合并包」入口，按实体对比并在预览中逐项处理冲突。
- **状态**：替换与合并已分流；文案在设置页说明。

### B-08 合并包的两个隐蔽 bug

- **现象 1**：两台设备数据完全相同，却因为对象键顺序不同被列为冲突。
- **处理 1**：比较前递归按 key 排序（`canonical()`），只比内容。
- **现象 2**：科目被删除后，任务仍引用其子知识点；清理逻辑把刚软删的节点又算成 active。
- **处理 2**：`isNodeReachable` 沿父链（含环检测）判断可达性，整棵子树软删；`activeNodeIds` 只收仍可达节点。
- **状态**：已修复，sync.test 覆盖键顺序与级联清理。

### B-09 当前合并是整包快照，不是 changeLog 增量

- **现状**：v3 已实现 changeLog 增量导出/应用，整包快照保留为基线不一致、seq 缺口、>5000 条变化时的降级路径。
- **影响**：首次同步/基线失效时仍会传完整快照；changeLog 尚未裁剪。
- **状态**：已按 `docs/sync-design.md` 实现（阶段 2B）。

### B-11 整体恢复不清理孤儿知识点，UI 又把它们藏起来

- **现象**：手机上删除「数据结构」子树后导入备份/合并包，知识页看起来少了节点或树不完整；库里可能存在 `deletedAt=null` 但父级已删除/不在当前科目的知识点。
- **根因**：
  1. 合并路径（`applyMerge`）会调用 `cleanupDanglingRelations`，但 v1 整体恢复（`restoreStudyBox`）之前没有调用，坏备份里的孤儿会原样写回。
  2. 知识页只从 `parentId=null` 开始渲染，父级不在当前科目活节点集合里的节点永远不可达，既不显示也无法在树里操作。
- **处理**：恢复事务末尾也执行 `cleanupDanglingRelations`；知识页用 `buildKnowledgeForest` 把不可达活节点临时提升为顶层并显示提示，用户可重新指定上级或归档。
- **验证**：`knowledge-sync.test.ts` 覆盖「删除子树 + 增量导入新子节点不留活孤儿」「tombstone 不复活」「坏备份恢复自动清理」；`tree.test.ts` 覆盖孤儿提升。
- **状态**：已修复。已存在的孤儿不需要迁移：新版本打开知识页即可看到并处理；也可重新导出/导入一次当前数据让清理落库。

### B-07 备份包只校验顶层形状

- **风险**：checksum 正确但字段类型异常的包，可能写入脏数据或触发索引错误。
- **处理**：当前依赖 Dexie 索引写入失败回滚 + 表/数量校验。
- **待办**：按表做轻量 Zod/字段校验，尤其是日期、枚举、ID 引用。
- **状态**：未彻底解决（架构债）。

## C. 计时

### C-01 用 `setInterval` 累加必错

- **现象**：锁屏/切后台/刷新后少算时间。
- **原因**：浏览器会节流/暂停定时器。
- **处理**：只存时间戳；`tick` 仅触发重绘；`getElapsedSeconds` 现算。
- **状态**：已实现并有单测（暂停、恢复、跨午夜、到点）。

### C-02 到点自动结算的重复触发

- **现象**：剩余 0 时 effect 可能多次执行，重复写完成记录。
- **处理**：`finishingRef` 同步锁 + `finishFocusSession` 内部只处理活动会话；结束后 session 状态变化会停止 effect。
- **状态**：已缓解；后续可把「自动结算」放进 service 并加幂等键。

### C-03 跨午夜的活动会话归属

- **现象**：23:50 开始、00:20 结束的会话，早期版本在「今日」统计里整段算到结束日。
- **原因**：起初按 `endedAt`/`startedAt` 落日统计，没有按区间切分。
- **处理**：`StudySession.segments` 记录每次运行区间；`getSessionSecondsWithinRange` 与自然日求交集，今日统计、近 7 天统计、已完成会话列表都按交集归账。旧记录无 `segments` 时退回 `startedAt..endedAt` 近似，仍能正确切分。
- **状态**：已修复；sessions.test 覆盖「活动中的会话」与「已结束的会话」两种跨午夜场景。

### C-04 提前结束的会话

- **行为**：点「结束并记录」按实际 `elapsedSeconds` 写入 `completed`，不因未到目标而丢弃。
- **注意**：不要把它标成 `abandoned` 后又不计入统计；当前统计只算 `completed`。

## D. Markdown 导入

### D-01 重复检测是启发式

- **规则**：`日期 | 科目 | 标题` 相同视为重复（文件内与库内都查）。
- **风险**：同名任务在不同知识点下可能误判；改标题后再次导入会新建。
- **处理**：预览中默认不勾选重复项，用户可手动选中覆盖（当前仍会跳过，不覆盖）。
- **待办**：引入稳定外部键/来源行号，或允许「更新已有任务」。
- **状态**：MVP 可接受，文档已说明。

### D-02 知识点按标题精确匹配

- **行为**：同一科目下标题完全一致才关联；同名多义只给 warning，不猜。
- **风险**：用户写「二叉树 遍历」与「二叉树遍历」不会匹配。
- **处理**：预览显示「未找到知识点」，导入后可在任务编辑里补。
- **状态**：有意保守，避免错连。

### D-03 缺失科目自动创建

- **行为**：默认 `createMissingSubjects: true`，用默认色创建；预览可关闭。
- **风险**：拼写错误会生成多余科目。
- **处理**：预览列出将创建的科目；导入后可在知识页合并/删除。
- **状态**：可接受。

### D-04 Plan 原文只写不读

- **现状**：`plans` 表保存 rawText/sourceName/taskIds，但 UI 没有「历史导入」列表与重新导入。
- **待办**：计划页增加导入历史与「查看原文」；重新导入必须重新预览。
- **状态**：数据已就位，UI 待做。

## E. PWA 与浏览器

### E-01 开发环境没有 Service Worker

- **现象**：`npm run dev` 下断网刷新打不开，或改了代码没有缓存更新。
- **原因**：`devOptions.enabled=false`，避免 SW 干扰 HMR。
- **处理**：离线/安装验证用 `npm run build && npm run preview`。
- **状态**：设计如此。

### E-02 旧 Service Worker 缓存

- **现象**：部署新版本后页面仍是旧资源。
- **处理**：改为 `registerType: 'prompt'`；新 SW 进入 waiting，不自动接管。`services/pwa-update.ts` 广播 `needRefresh`，全局 Toast / 设置页显示「有新版本」，用户点击后 `updateSW(true)` 才 skipWaiting + 刷新。
- **不要**：把 `workbox.skipWaiting` 改回 `true`，否则 `onNeedRefresh` 永远不触发，且旧页会混用新旧 chunk。
- **验证**：两次 build + preview，旧页保持旧 `index-*.js` 并收到提示；点击后切到新 chunk。
- **状态**：已实现并实测。

### E-09 preview 服务会动态读取 `dist`

- **行为**：`vite preview` 不会把 dist 内容缓存在内存；替换 `dist` 后刷新即可拿到新文件。
- **用途**：PWA 更新验证可以在同一 origin 上「旧构建 → 替换 dist → 重载」完成，不需要两个端口（不同端口是不同 origin，SW 不互通）。
- **注意**：验证完要确认 `dist` 是最新构建，不要留下旧产物。

### E-03 HashRouter 的分享链接

- **行为**：所有页面在 `index.html` 后带 `#/path`；静态托管不需要重写。
- **注意**：`start_url: './'` 与 `scope: './'` 必须保持相对；部署到子路径时不要写死 `/`。
- **状态**：正常。

### E-04 存储可能被回收

- **现象**：长期不用后 IndexedDB 数据被浏览器清理（尤其存储压力大时）。
- **处理**：设置页提供 `navigator.storage.persist()`；提示定期导出 `.studybox`；备份后记录时间。
- **限制**：持久化不保证永不清理；Safari/Firefox 行为不同。
- **状态**：已提供入口与文案，无法根治。

### E-05 `crypto.subtle` 只在安全上下文可用

- **行为**：HTTPS/localhost 有 `crypto.subtle`；普通 HTTP 局域网地址没有。
- **处理**：导出始终生成 SHA-256；校验优先用原生 subtle，缺失时用 `src/utils/sha256.ts` 纯 JS 实现。局域网 HTTP 也能导入手机在安全上下文导出的合并包，算法不变、不降级。
- **限制**：纯 JS 对大包（接近 100 MB）会占用主线程更久；安装与 Service Worker 仍要求 HTTPS/localhost。
- **状态**：已实现，`sha256.test.ts` + studybox 无 subtle 用例覆盖。

### E-06 AI BYOK 的密钥与 CORS

- **密钥**：只存 `sessionStorage`（`study-desk.ai.byok`）+ 模块内存兜底，不进 IndexedDB、`.studybox`、日志；关闭标签页即失效。
- **CORS**：浏览器直连第三方 API 可能被拦截，错误提示需区分“网络/CORS”和“Key 无效”，不能静默失败。
- **数据范围**：请求只发送用户当前输入与 system prompt；不自动附带本地笔记/错题全集。
- **状态**：已实现；真实 provider 依赖对方 CORS 配置，无法在本机保证。

### E-07 `beforeinstallprompt` 会被懒加载弄丢

- **现象**：设置页在「我的」路由才懒加载；浏览器可能在首屏就触发 `beforeinstallprompt`，监听器挂载时事件已经过去，安装按钮永远不出现。
- **处理**：在 `src/main.tsx` 调用 `initInstallPrompt()`，模块级捕获并缓存事件，设置页只订阅状态（`useInstallPrompt`）。
- **验证**：`install-prompt.test.ts` 模拟“设置页打开前触发”，仍能拿到事件；真机安装入口仍需复核。
- **状态**：已修复。

### E-08 安装入口受浏览器与安全上下文限制

- **Chrome 桌面**：安装图标可能被隐藏，入口在 `⋮ → 投射、保存和分享 → 安装页面为应用`；无 HTTPS/localhost 时不提供安装。
- **Quark 等安卓浏览器**：可能只创建快捷方式，不支持 WebAPK/离线；应改用 Chrome。
- **局域网 HTTP IP**：不是安全上下文，既没有安装，也没有 Service Worker。
- **状态**：属于浏览器行为，应用内已给出分流说明。

## F. UI / 交互

### F-01 移动端顶部日期重复

- **现象**：手机端 topbar 与今日 hero 都显示日期，略显重复。
- **处理**：可接受；后续可在 `<768px` 隐藏 topbar 日期或 hero eyebrow。
- **状态**：美化项，未改。

### F-02 Toast 遮挡底部内容

- **现象**：toast 固定在底部时盖住任务最后一行/底部导航上方内容。
- **处理**：toast 有 safe-area 与最大宽度；短时自动消失。
- **待办**：为页面底部增加动态 padding 或把 toast 移到导航上方固定区域。
- **状态**：轻微，未改。

### F-03 弹窗表单的 `set-state-in-effect`

- **现象**：oxlint 报 `react(set-state-in-effect)`，多发生在「打开弹窗时用 props 初始化表单」。
- **处理**：改为父组件 `key={open ? entityId : 'closed'}` 强制重挂载，表单在 `useState` 初始化器里读 props；设置页/专注卡改为渲染期派生（`draft ?? saved ?? default`）。
- **状态**：已消除，0 warning。

### F-04 `children` prop 命名

- **现象**：`TreeRow` 把子节点映射命名为 `children`，触发 `react(no-children-prop)`。
- **处理**：改名为 `childNodes`。
- **状态**：已消除。

### F-05 知识树递归渲染的性能

- **风险**：知识点很多时递归渲染 + 每次搜索全量过滤可能卡顿。
- **处理**：默认 `expanded` 为空，只渲染根节点，逐层展开；`TreeRow` 用 `memo`，回调用 `useCallback`，子节点 map 用 `useMemo`；搜索命中截断为 100 条并提示。
- **验证**：500 个节点初始 11 行，展开一个根后 60 行；搜索 490 条命中只渲染 100 条。
- **状态**：已缓解；虚拟列表仍不做（不引新依赖）。

### F-07 弹窗用 key 重挂载会丢焦点恢复

- **现象**：为了重置表单给弹窗加 `key={open ? id : 'closed'}`，关闭时组件直接卸载，`open=false` 的 effect 不再执行，焦点回到 `body`。
- **处理**：`Modal` 增加卸载清理，把开弹窗时记录的触发元素（`isConnected` 时）重新 focus；另外 Esc 由原生 `cancel` 先关闭 dialog，不能只靠 `element.open` 判断是否恢复。
- **验证**：无头键盘实测 Esc 后焦点回到「新建任务」，危险确认默认焦点「取消」。
- **状态**：已修复。

### F-08 弹窗 body 高度按视口算，footer 被 `overflow:hidden` 裁掉

- **现象**：桌面端编辑知识点时看不到「保存」，弹窗也不能滚。
- **原因**：`.dialog` 有 `max-height: min(86vh, 760px)` + `overflow: hidden`，但 `.dialog-body` 用 `max-height: calc(86vh - 150px)` 单独计算。1080p 下 body 上限 778px 超过 dialog 的 760px，头/脚总高溢出被裁；body 自身没到 max-height，也不会滚动。
- **处理**：`.dialog` 改 `display:flex; flex-direction:column`；head/foot `flex:none`；body `flex:1 1 auto; min-height:0; overflow-y:auto`，不再用视口公式。
- **验证**：桌面实测 footer 可见、body `scrollHeight 884 > clientHeight 348`；390px 档（实际 innerWidth 374）保存按钮可见、滚动后仍在、无横向溢出。
- **状态**：已修复。

### F-09 知识点删除入口只藏在详情里

- **现象**：用户找不到知识点删除按钮，移动端尤其明显。
- **原因**：树行只有「新增子节点 / 编辑」图标，归档按钮只在选中节点后的详情卡里；移动端不会 hover。
- **处理**：树行直接增加「归档」图标（`aria-label="归档“标题”"`），与编辑并列；移动端 `.tree-actions` 常显，触控目标 44px。
- **状态**：已修复。

### F-06 快速连点底栏的触控延迟

- **现象**：手机上快速连续点底部导航，偶尔最后一次不切换；无头浏览器用真实触摸事件在 1x/4x/6x CPU 下 18 轮未复现。
- **可能原因**：移动浏览器把第二次轻点识别为双击缩放/手势，或首个路由 chunk 尚未加载完。
- **缓解**：底栏/侧栏链接加 `touch-action: manipulation`，关闭双击缩放等待；首屏空闲后预加载五个路由 chunk（`RoutePreloader`）。
- **待办**：真机（Chrome/Quark）复核；若仍出现，记录机型、浏览器版本与复现步骤。
- **状态**：已缓解，待真机确认。

### A-06 Vitest + jsdom worker 启动超时

- **现象**：默认并发下偶发 `Failed to start forks worker`，8 个文件通过、3 个 worker 超时；重跑可能通过。
- **处理**：`vite.config.ts` 固定 `test.maxWorkers: 2`，稳定性优先；全量约 130s。
- **注意**：不要为了提速改回无限并发；如需临时提速可命令行覆盖，但提交前用默认配置跑一遍。

### B-10 直接写 IndexedDB 的数据不会触发 liveQuery

- **现象**：压测时用浏览器 IndexedDB API 直接 `put` 1000 条，页面不刷新。
- **原因**：Dexie `liveQuery` 只跟踪经 Dexie 的写入。
- **处理**：外部写入后 `location.reload()` 再断言；这仅用于临时压测，产品内不要绕过 repository。

## H. 阶段 6（一天一条线）

### H-01 三层知识不是“删掉子级”

- **现象**：新建第三层会报错；旧深层节点编辑保存时可能报「不能移动」。
- **原因**：v4 起模型封顶两层；`legacy` 节点层级只读，改父级必须走「提升为小章节」。
- **处理**：`createKnowledgeNode` 在父级不是 `chapter` 时拒绝；`updateKnowledgeNode` 只在父级真正变化时校验子节点，原地改标题/笔记不受影响；提升只改自己，不迁移子孙。
- **验证**：`repositories.test.ts` 覆盖拒绝第四层、legacy 只读、提升到最近 chapter。

### H-02 旧备份包缺少新表

- **现象**：v4 后导入 v3 的 `.studybox`，以前会整包拒绝「缺少数据表 masteryAssessments」。
- **处理**：`manifest.schemaVersion < SCHEMA_VERSION` 时，缺失的新表按空表处理；恢复/合并后按 parentId 补齐 `level/source`。当前 schema 的包缺表仍然拒绝。
- **注意**：不要把所有缺表都放行，否则当前包损坏也会被静默接受。
- **验证**：`studybox.test.ts` 同时覆盖旧包放行与当前包拒绝。

### H-03 大纲导入的重复与折叠

- **规则**：同名（同科目/同父级，大小写与空白归一）复用不新建；`###` 及更深折叠为小章节并提示；纯文本缩进不规范时降级为大章节并提示。
- **风险**：用户以为“导入 = 全量重建”，实际只补缺失项；导入结果会报告新增/复用数量。
- **处理**：预览中已存在项默认不勾选；确认后单事务写入，失败整体回滚。
- **状态**：有意保守，避免覆盖用户手写内容。

### H-04 AI 记忆的边界

- **上限**：4000 字存储；注入 prompt 只取前 1200 字。
- **同步**：`ai.memory` 随同步迁移；`ai.provider/baseUrl/model` 仍是设备本地设置。
- **禁止**：任何 AI 写回记忆的路径。AI 只能读；设置页保存才是唯一写入口。
- **验证**：`memory.test.ts` 覆盖上限、空记忆不注入、截断。

### H-05 掌握度“不造分”

- **门槛**：`getMasteryEvidence` 全 0 时禁止 AI 评估，界面显示「暂无足够数据」。
- **写入**：档位变更必须与 `masteryAssessments` 同事务；手动改档也写 `source=manual` 记录。
- **历史**：只追加，不更新、不软删；AI 记录保留 `isMock` 与模型名。
- **风险**：评估记录会持续增长，当前无裁剪策略（已列入后续）。

### H-06 Mock 结果必须显式标注

- **现象**：Mock 返回结构合理的 JSON，容易被误当成真实模型结论。
- **处理**：`AiSuggestion.isMock` 透传到 UI（「Mock AI 建议」徽章）与 `masteryAssessments.ai.isMock`；测试断言 Mock 标记。

## G. 待重构点（按优先级）

1. **路由级代码分割**：✅ 五页已 `lazy` + `Suspense`，入口从 589 kB 降至 278.67 kB（gzip 89.68 kB）；可继续拆设置页内部的备份/AI 逻辑。
2. **`TodayPage` 拆分**：查询与派生数据抽 `useTodayData`，展示拆 `TodayHeader/Stats/TaskList/RecentSessions`。
3. **计时结算服务化**：把「到点自动结束」从 `FocusCard` effect 移到 `services/focus.ts`，加幂等与失败重试。
4. **跨午夜统计**：✅ 已完成；`segments` + `getSessionSecondsWithinRange` 按自然日交集计算，覆盖今日与近 7 天。
5. **备份字段级校验**：为每张表定义轻量 schema，导入前逐行校验/修正，拒绝脏数据。
6. **导入历史 UI**：展示 `plans`，支持查看原文与重新预览导入。
7. **统一错误文案**：`AppError` 之外的未知错误目前多为兜底文案，后续加错误码便于排查。
8. **测试补齐**：✅ 已补仓储软删除/级联、计时集成、备份往返、合并分类/幂等、TaskItem 组件；仍缺弹窗焦点、复习间隔上限。
9. **演示数据 fixtures 化**：`demo.ts` 手写种子易漏字段，改为 JSON fixtures + 类型校验。
10. **Lint 警告清零**：优先修 `no-children-prop` 与可缓存的 `useMemo` 依赖；`set-state-in-effect` 逐项评估。
