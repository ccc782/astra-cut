# AstraCut 启动进入头条页：定位、修复与验证

日期：2026-12-04

## 1. 现象

启动 AstraCut 后，窗口标题变成「头条号 - 你创作的，就是头条」，地址指向 `mp.toutiao.com`，而不是 AstraCut 工作台。

## 2. 结论（根因）

**不是启动入口写错，也不是工程里藏着头条 URL，而是 BrowserWindow 没有导航边界。**

证据链：

1. `electron/main.js`、`src/`、`shared/`、`index.html` 全文搜索 `toutiao` 为 **0 命中**；入口只有两处：
   - dev：`http://127.0.0.1:5173`
   - prod：`dist/index.html`
2. AstraCut 自己的 Electron 会话目录 `%APPDATA%\astra-cut` 里存在头条站的完整落地痕迹（2026-12-04 19:36）：
   - `Service Worker/CacheStorage/.../index.txt` → `workbox-precache-v2-https://mp.toutiao.com/profile_v4/`
   - `IndexedDB/https_mp.toutiao.com_0.indexeddb.leveldb/LOG`
   - `Session Storage/000003.log` → `namespace-...-https://mp.toutiao.com/`
   - `Local Storage/leveldb/*` → `META:https://mp.toutiao.com`
   - `Network/Cookies` → `.toutiao.com` 的 `ttwid`
3. 这说明是 **AstraCut 的 BrowserWindow 本体**加载了头条页，不是系统浏览器窗口重名。
4. `%APPDATA%\astra-cut\DevToolsActivePort` 记录 `9222`；本机 PowerShell 历史里存在多条 `chrome.exe/msedge.exe --remote-debugging-port=9222`。项目旧的 e2e 脚本也固定用 9222。
5. 原 `electron/main.js` 没有 `will-navigate` / `will-redirect` / `setWindowOpenHandler` 守卫，Chromium 会接受任何外部驱动的导航，并把该站点的 cookie、Service Worker、IndexedDB 写进 AstraCut 的 profile。

因此实际链路是：**AstraCut 以 9222 调试端口运行 → 同机另一套使用 9222 的头条自动化/浏览器脚本把目标页面导航到 `mp.toutiao.com` → AstraCut 窗口接受导航并持久化该站点数据 → 用户看到的就是头条登录页。**

补充排查：

- 桌面/开始菜单没有 AstraCut 快捷方式；`ChatCut`、`OpenChatCut` 两个第三方 Electron 应用存在，但其 `app.asar` 内扫描 `toutiao` 为 0 命中，不是本次来源。
- 工程没有任何窗口状态恢复/历史会话恢复逻辑；Electron 默认也不会自动恢复上次 URL。

## 3. 修改文件

| 文件 | 修改 |
| --- | --- |
| `electron/main.js` | dev 判定、导航白名单、外链处理、远程请求拦截、页面恢复、标题钉死、单实例锁、启动日志、缺少 dist 的错误提示 |
| `package.json` | `npm run dev` 显式传 `--dev` |
| `tests/boot-check.mjs` | 新增启动/CDP 劫持回归脚本 |
| `tests/cdp-agent.mjs` 等 4 个脚本 | CDP 端口从共用 9222 改为 AstraCut 专用 9333（可用 `ASTRACUT_CDP_PORT` 覆盖） |
| `docs/test-report.md` | 同步端口说明 |

## 4. 修复内容

1. **正确的模式判定**
   `isDev = !app.isPackaged && (--dev || ASTRACUT_DEV=1)`；`npm run dev` 现在执行 `electron . --dev`，不再出现“开发命令实际加载 dist”的隐性错误。
2. **导航白名单**
   `will-navigate` / `will-redirect` 只允许 dev 源（`ASTRACUT_DEV_URL` 的 origin）或 `dist/` 下的文件，其余 `preventDefault()`。
3. **窗口只允许一个，外链交给系统浏览器**
   `setWindowOpenHandler` 一律 `deny`，http(s) 外链走 `shell.openExternal`；禁止 `<webview>` 挂载。
4. **渲染层远程请求熔断**
   `webRequest.onBeforeRequest` 拦截所有 `http/https` 请求；生产环境全拦，dev 只放行 Vite origin。头条这类第三方文档在提交前就被取消，无法写入 cookie/Service Worker。
5. **兜底恢复**
   `did-navigate` 检测到非入口页面时立即 `stop()` 并重新加载入口；覆盖 CDP `Page.navigate` 这类不触发 `will-navigate` 的路径。
6. **标题与进程**
   `page-title-updated` 强制窗口标题保持 `AstraCut`；`requestSingleInstanceLock()` 防止多开抢同一 profile。
7. **可取证日志**
   启动打印 `[astra] boot ... isDev=... entry=... userData=...`，导航/拦截/恢复都有日志。
8. **调试端口隔离**
   测试脚本改用 9333，避免与 9222 上的 Chrome/Edge 自动化共用目标。

## 5. 实际验证

环境：Windows，Electron 40.8.5，Vite 5.4.21。

### 5.1 开发环境

```powershell
node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5173
electron . --dev --remote-debugging-port=9333
node tests/boot-check.mjs --port 9333 --shot docs/assets/boot-dev.png --expect "http://127.0.0.1:5173"
```

结果：

- `title=AstraCut`，`url=http://127.0.0.1:5173/`，`window.api` 存在，`#root` 有内容
- 渲染层 `location.href = https://mp.toutiao.com/` → 日志 `[astra] blocked navigation`，URL 不变
- CDP `Page.navigate` 到 `data:` 页 → 日志 `off-entry page detected, restoring` → 自动回到入口，标题 `AstraCut`
- 渲染层 console error 0，未捕获异常 0
- 截图：`docs/assets/boot-dev.png`

### 5.2 生产构建

```powershell
npm start          # vite build && electron .
electron . --remote-debugging-port=9333
node tests/boot-check.mjs --port 9333 --shot docs/assets/boot-prod.png --expect "file:///C:/Users/xinwang/Documents/ChatGPT/AI%20"
```

结果：

- `isDev=false`，入口 `file:///.../dist/index.html`
- 标题 `AstraCut`，工作台正常渲染
- 两种劫持路径均被拦截/恢复，最终 URL 仍为 `dist/index.html`
- 截图：`docs/assets/boot-prod.png`

### 5.3 工程功能

在运行中的生产版上通过 Agent 工具口（`http://127.0.0.1:39217`）验证：

- `project.create` → `启动修复验证`，2 条轨道
- `project.open test-output/round2-roughcut.aivep` → `AstraCut Round2 粗剪`，1 个素材、2 条轨道、6 个片段、47.98s
- `project.get` → 路径与片段数一致
- 截图：`docs/assets/boot-prod-project.png`（时间线真实片段已加载）

### 5.4 回归

- `npm test`：8/8 通过
- `npx tsc --noEmit`：通过
- `npm run build`：通过

## 6. 残留说明

- 事故期间写入 `%APPDATA%\astra-cut` 的头条 Service Worker / IndexedDB / Cookie 仍在磁盘上。它们未被删除，以免误伤工程、素材和设置；由于导航与远程请求都已熔断，这些数据不会被激活。
- 如需彻底清掉，可关闭 AstraCut 后删除以下目录（不影响 `.aivep` 工程文件、素材和 `settings.json`）：
  `Service Worker`、`IndexedDB/https_mp.toutiao.com_0.indexeddb.leveldb`、`Local Storage`、`Session Storage`、`Network/Cookies`。
- 仍未打包安装包（`electron-builder` 未接入）；当前生产运行方式为 `npm start`。
