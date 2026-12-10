# AstraCut 第三轮开发交付报告（启动链路加固）

日期：2026-12-10（工作完成于 2026-12-04）

## 1. 本轮完成情况

- 本轮开发目标：定位并修复“启动 AstraCut 却显示头条号登录页”的故障，锁定窗口导航边界，并实际验证开发环境与生产构建。
- 实际完成的功能：
  - 定位根因：窗口无导航锁 + 调试端口 9222 与头条自动化共用，导致 BrowserWindow 被导航到 `mp.toutiao.com`。
  - `will-navigate` / `will-redirect` 白名单，只允许 Vite origin 或 `dist/` 文件。
  - `setWindowOpenHandler` 拒绝新窗口，外链交给系统浏览器。
  - `webRequest.onBeforeRequest` 熔断渲染层远程 http(s) 请求。
  - `did-navigate` 兜底恢复入口，覆盖 CDP `Page.navigate`。
  - 窗口标题钉死为 `AstraCut`；单实例锁；启动日志；缺少 `dist` 时明确报错。
  - `npm run dev` 显式传 `--dev`，修复“开发命令实际加载 dist”的隐性错误。
  - 测试 CDP 端口从 9222 迁到 9333，新增 `tests/boot-check.mjs`。
- 未完成的功能：
  - 没有清理事故期间写入 `%APPDATA%\astra-cut` 的头条 Service Worker / IndexedDB / Cookie（为避免误伤用户数据，保留并记录手动清理路径）。
  - 没有接入 electron-builder 安装包。
  - `package.json` 版本号仍为 `0.1.0`。
- 当前软件版本：`package.json` 为 `0.1.0`；功能轮次对应 v0.3（启动加固）。

## 2. 技术实现

- 新增文件：
  - `tests/boot-check.mjs`
  - `docs/boot-incident.md`
  - `docs/assets/boot-dev.png`
  - `docs/assets/boot-prod.png`
  - `docs/assets/boot-prod-project.png`
- 修改文件：
  - `electron/main.js`
  - `package.json`
  - `tests/cdp-agent.mjs`、`tests/cdp-capture.mjs`、`tests/cdp-interact.mjs`、`tests/round2-e2e.mjs`
  - `README.md`、`docs/test-report.md`
- 核心架构 / 模块变化：
  - 主进程新增 `getEntryUrl()`、`isInternalUrl()`、`loadEntry()`、`installNavigationGuards()`。
  - dev 判定改为 `!app.isPackaged && (--dev || ASTRACUT_DEV=1)`。
  - 窗口生命周期加入单实例锁和 `second-instance` 聚焦。
- 复用的开源项目、模型、组件：

| 项目 / 组件 | 版本 | 许可证 | 复用位置 | 复用方式 |
| --- | --- | --- | --- | --- |
| Electron | 40.10.6 | MIT | `electron/main.js` | 使用 `will-navigate`、`will-redirect`、`setWindowOpenHandler`、`webRequest`、`requestSingleInstanceLock` |
| Node.js | 24.18.0 | MIT | 测试脚本 | CDP 客户端与文件操作 |

- 复用 / 适配 / 自研的边界：
  - 直接复用：Electron 原生导航/会话 API。
  - 适配层：无新增第三方适配。
  - 自研：导航白名单、请求熔断、入口恢复、启动回归脚本。
  - 本轮**没有新增依赖**。

## 3. AI 能力验证

- 使用的模型及版本：本轮未调用任何模型。
- 输入素材及长度：无；本轮不涉及素材分析。
- AI 实际识别 / 理解的内容：无。
- AI 生成的剪辑方案：无。
- Agent 实际执行的操作：仅用本地 Agent 工具口验证工程功能（`project.create`、`project.open`、`project.get`），不涉及模型。
- 不能完成或容易出错的情况：本轮不适用；AI 链路沿用第二轮结果，未重新验证。

## 4. 真实测试

- 测试素材：无新增视频；工程验证使用 `test-output/round2-roughcut.aivep`。
- 测试步骤：
  1. 关闭全部 Electron 进程。
  2. 启动 Vite `127.0.0.1:5173`，执行 `electron . --dev --remote-debugging-port=9333`。
  3. 运行 `node tests/boot-check.mjs --port 9333 --shot docs/assets/boot-dev.png --expect "http://127.0.0.1:5173"`。
  4. 关闭开发实例，执行 `npm start`（`vite build && electron .`）。
  5. 执行 `electron . --remote-debugging-port=9333`，运行同一脚本，期望 `file:///.../dist/index.html`。
  6. 通过 Agent 工具口新建工程、打开 Round 2 工程。
  7. 启动第二个实例，确认主进程数保持 1。
- 测试结果：
  - 开发环境：`title=AstraCut`、`url=http://127.0.0.1:5173/`、`window.api` 正常、`#root` 有内容。
  - 生产环境：`isDev=false`、`file:///.../dist/index.html`、标题 `AstraCut`。
  - 渲染层 `location.href=https://mp.toutiao.com/` → `[astra] blocked navigation`，URL 不变。
  - CDP `Page.navigate` 到 `data:` → `off-entry page detected, restoring`，自动回到入口。
  - 单实例：主进程数 `1 → 1`，原窗口仍可用。
  - 工程：`project.create` 成功；`project.open` 得到 1 素材、2 轨道、6 片段、47.98s。
- 实际耗时：
  - `npm run build` 约 412ms。
  - 单次 `boot-check` 约 8.5s（含两次劫持测试与等待恢复）。
  - 工程打开 <1s。
- CPU / GPU 使用情况：未采集；本轮无渲染/转码任务，未使用 GPU。
- 内存占用：未采集；测试结束后 `electron=0`、5173 无监听。
- 导出文件信息：本轮未重新导出；Round 2 成片 `test-output/round2-export.mp4` 为 47.98s、14.74MB、H.264 1080p + AAC。
- 测试截图与日志位置：
  - `docs/assets/boot-dev.png`
  - `docs/assets/boot-prod.png`
  - `docs/assets/boot-prod-project.png`
  - `docs/boot-incident.md`
  - 主进程日志中的 `[astra] boot / loaded / blocked / restoring` 行

## 5. 成片质量

- 成片与原素材对比：本轮没有新的剪辑/导出，不重新评价成片；Round 2 的抽帧与响度数据仍然有效。
- 错误裁切：本轮不适用。
- 黑帧 / 静音 / 音画不同步：本轮不适用；Round 2 已修复 PTS 黑帧。
- 叙事连贯性：本轮不适用。
- 重复或无价值片段：本轮不适用。
- 当前剪辑质量不足：本轮不改变剪辑能力；AI 粗剪仍受 ASR 错误和 3B 模型排序限制。

## 6. 回归测试

- `npm test`：8/8 通过。
- TypeScript 检查：`npx tsc --noEmit` 通过。
- 构建测试：`npm run build` 通过。
- 原有功能回归：开发/生产启动、工程新建/打开、真实工程 6 片段加载、预览工作台渲染均通过。
- 新增功能测试：`tests/boot-check.mjs` 覆盖渲染层导航、CDP 导航、标题、`window.api`、根节点渲染；单实例测试通过。

## 7. Git

- Commit ID：`12c91f5` `fix(boot): pin the window to the AstraCut entry`。
- 是否推送成功：未推送；仓库没有配置 remote。
- 当前分支：`master`。
- 工作区是否干净：报告提交后干净。

## 8. 下一轮

- 当前最重要的缺陷：版本号与实际功能轮次脱节（仍为 0.1.0），且没有安装包。
- 下一轮建议解决的问题：
  - 版本升到 `0.3.0` 或 `0.4.0`，在 `app:info` 和 UI 中显示。
  - 把 `tests/boot-check.mjs` 接入 npm 脚本/CI，防止导航边界回归。
  - 按需清理 `%APPDATA%\astra-cut` 里的头条残留数据。
  - 接入 electron-builder，验证安装包启动。
- 尚未完成的任务：字幕、画面理解、包装层、GPU、长视频性能。

## 9. 结论

- 已实际完成并验证：启动故障根因定位、导航白名单、远程请求熔断、CDP 恢复、单实例、开发/生产双环境启动、工程新建/打开。
- 已实现但尚未验证：无新增未验证实现。
- 仅有设计或接口：头条残留数据的手动清理步骤只有文档，没有自动化脚本。
- 尚未实现：安装包、版本号升级、CI 集成。
