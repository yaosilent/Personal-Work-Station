# 部署与发布运维（GitHub Pages）

> 目标：手机不连电脑，直接用 HTTPS 域名打开就能安装、离线、更新。
> 站点只是「应用壳」；业务数据仍只存在各自的浏览器（IndexedDB），部署与发布不改用户数据。

## 1. 运行形态

| 场景     | 地址                                               | 路径前缀                | 安装 / 离线 / 更新        |
| -------- | -------------------------------------------------- | ----------------------- | ------------------------- |
| 线上     | https://yaosilent.github.io/Personal-Work-Station/ | `/Personal-Work-Station/` | 支持（HTTPS 安全上下文） |
| 本地开发 | http://localhost:5173                              | `/`                     | 支持（localhost 例外）    |
| 局域网   | http://192.168.x.x:5173                            | `/`                     | 不支持（HTTP 非安全上下文） |

- 子路径由环境变量 `APP_BASE_PATH` 控制：本地与局域网不设置时回退 `/`；CI 构建注入 `/Personal-Work-Station/`。
- 路由使用 HashRouter，静态托管不需要额外的 404 回退配置。
- PWA 的 `manifest` / `start_url` / `scope` 使用相对路径，Service Worker 作用域随 base 落在子路径下。

## 2. 发布流程（自动）

1. 本地完成改动，按 `AGENTS.md` 跑四项校验：

   ```bash
   npm run typecheck
   npm run lint
   npm run test
   npm run build
   ```

2. 更新 `docs/tasks.md`、`CHANGELOG.md`（`npm run log -- "一句话"`）等相关文档。
3. 提交并推送 `main`。
4. GitHub Actions 工作流 [`.github/workflows/pages.yml`](../.github/workflows/pages.yml) 自动执行：
   `npm ci` → `typecheck` → `lint` → `test` → `build`（带 `APP_BASE_PATH`）→ 上传 artifact → 部署 Pages。
5. 在 Actions 页面确认工作流为绿色（四项校验任一失败都不会发布），再打开线上地址验收。

> 并发组 `pages` 保证同一时间只有一个部署，避免站点半更新；不使用 `cancel-in-progress`。

## 3. 首次仓库设置（需用户操作）

1. 打开仓库 **Settings → Pages**。
2. **Build and deployment → Source** 选择 **GitHub Actions**（不要选 “Deploy from a branch”，本项目产物由 Actions 上传）。
3. 若首次部署停在等待审批，检查 **Settings → Environments → github-pages** 的部署分支规则。
4. 仓库需为公开（Public），或账号具备私有仓库 Pages 权限；当前为 Public。

> 注意：在完成第 2 步之前，首次推送会让工作流在 **Configure Pages** 步骤失败（build 阶段的四项校验仍会通过）。
> 设置好 Source 后，到 **Actions → 最近一次运行 → Re-run all jobs** 即可完成首次发布；之后每次推送自动部署。

## 4. 回滚到上一版

优先用「代码回滚 + 重新部署」，保留完整历史：

```bash
git revert <出问题的提交>
git push origin main
```

推送后 Actions 会自动重新构建并部署上一个稳定状态。

应急方案（不想改代码时）：

1. 打开 **Actions → Deploy to GitHub Pages → 上一次成功的运行**。
2. 选择 **Re-run all jobs**，用当次构建重新部署。
3. 注意 artifact 有保留期限（默认 90 天），过期后只能走 `git revert`。

约束：

- 不 force push、不改写已发布的 tag（`v0.1.0` 只读保留）。
- 回滚只影响应用壳，不影响用户浏览器里的数据；但旧壳可能与新数据结构不兼容，回滚前先确认数据版本（当前 schema v4 只追加，向前兼容；v4 新增表与字段，回滚到 v3 壳会忽略这些字段）。

## 5. 备份纪律（硬要求）

- **每周至少导出一次** `.studybox`（「我的 → 导出完整备份」）。
- **升级或发布前必须强制导出一次**；恢复会整体替换本机数据，失败会回滚，但无法找回已被覆盖的旧数据。
- **备份保留两份，且至少一份放在项目目录之外**（例如网盘、另一台设备、加密 U 盘）。
- 备份文件是普通 ZIP，含个人笔记与题目，不要提交到仓库或公开分享。

## 6. 发布前安全核查（无密钥入仓）

```bash
# 1. 工作区干净，无临时文件待提交
git status --short

# 2. 确认敏感文件没有被跟踪
git ls-files | Select-String -Pattern "\.env|\.studybox|trae-html-share-packages"

# 3. 确认没有真实密钥字面量（应只出现在设置页说明与 sessionStorage 逻辑里）
git grep -n -E "sk-[A-Za-z0-9]{10,}|Bearer [A-Za-z0-9]{20,}" -- . ":(exclude)package-lock.json"
```

- AI Key 只存在运行期 `sessionStorage`，不进 IndexedDB、备份、日志与构建产物。
- `dist/`、`.trae-html-share-packages/` 已在 `.gitignore` 中，不参与提交与发布。

## 7. 手机端验收（需用户操作，各验一次）

1. **安装**：手机 Chrome 打开线上地址 → `⋮` → “安装应用 / 添加到主屏幕”；桌面图标可独立打开（standalone）。
2. **离线**：联网打开一次，等待 Service Worker 安装完成 → 开飞行模式 → 从桌面图标重开，应用壳与今日页应可正常显示（写操作会留在本机）。
3. **更新**：发布新版本后，保持旧页面打开或切回前台，5 分钟内应出现「有新版本可用」提示；点「立即刷新」后加载新版本。也可杀掉应用重开验证。
4. iOS Safari：分享 → 添加到主屏幕；离线能力与更新行为受系统限制，不保证与 Android 一致。

## 8. 已知边界与风险

- Pages 是纯静态托管：无账号、无后端、无自动云同步；跨设备仍靠 `.studybox` 文件包。
- 浏览器存储可能被系统回收；已支持持久化存储申请，但不等于永久保存，备份仍是唯一可靠手段。
- 依赖 GitHub Actions 与 Pages 的可用性；发布失败时线上保持上一版，不会变成空白站点。
- 免费账号的私有仓库 Pages 受限；仓库可见性变化会影响站点是否可访问。