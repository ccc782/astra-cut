# AstraCut 第一轮开发交付报告

> 补录说明：本报告写于 2026-12-10，依据第一轮当时的 `docs/test-report.md`、`docs/architecture.md`、截图和 Git 记录整理。未测量的指标如实标注“未采集”。

## 1. 本轮完成情况

- 本轮开发目标：从零建立独立的桌面视频剪辑工程，完成真实导入、预览、多轨时间线编辑、工程保存和 FFmpeg 导出，并预留 Agent 工具口。
- 实际完成的功能：
  - Electron 桌面壳 + React 工作台，软件可正常启动。
  - 新建 / 打开 / 保存 `.aivep` 工程。
  - 导入真实视频，ffprobe 读取时长、分辨率、帧率并生成缩略图。
  - 素材池展示、视频预览与播放控制。
  - 真正的多轨时间线：视频轨 / 音频轨、片段移动、左右裁切、分割、删除。
  - 时间线编辑结果写入工程 JSON，可重新打开。
  - FFmpeg 真实导出 MP4（H.264 + AAC）。
  - 本地 Agent HTTP 工具口（14 个工具），工具调用落到真实工程和时间线。
- 未完成的功能：AI 素材理解、智能粗剪、字幕、花字、贴纸、音效、动画包装、撤销/重做、安装包。
- 当前软件版本：`package.json` 为 `0.1.0`；功能轮次对应 v0.1。

## 2. 技术实现

- 新增文件（第一轮三个提交合计）：
  - 主进程：`electron/main.js`、`electron/preload.cjs`、`electron/core/agentServer.js`、`electron/core/ffmpeg.js`、`electron/core/llm.js`、`electron/core/settings.js`
  - 共享模型：`shared/model.js`、`shared/model.d.ts`
  - 渲染层：`src/App.tsx`、`src/store.ts`、`src/tools.ts`、`src/api.ts`、`src/components/*`、`src/styles.css`
  - 工程配置：`package.json`、`vite.config.ts`、`tsconfig.json`、`index.html`
  - 测试与文档：`tests/unit.test.mjs`、`tests/e2e.mjs`、`tests/cdp-*.mjs`、`tests/mock-llm.mjs`、`README.md`、`docs/architecture.md`、`docs/test-report.md`
- 核心架构 / 模块变化：
  - `shared/model.js` 定义工程、轨道、片段、素材和时间线不变量，主进程与渲染层共用。
  - 渲染层 Zustand store 持有唯一活动工程；Agent 工具与 UI 按钮走同一组 store action。
  - 主进程负责文件对话框、素材探测、缩略图、FFmpeg 渲染和本地 HTTP 工具口。
  - 预览使用多路 `<video>/<audio>` 由主时钟驱动，不依赖假时间线。
- 复用的开源项目、模型、组件：

| 项目 / 组件 | 版本 | 许可证 | 复用位置 | 复用方式 |
| --- | --- | --- | --- | --- |
| Electron | 40.10.6（本机安装） | MIT | `electron/main.js`、`preload.cjs` | 桌面壳、窗口、IPC、自定义 `aive-media://` 协议 |
| React | 18.3.1 | MIT | `src/` | 工作台 UI |
| Zustand | 5.x | MIT | `src/store.ts` | 工程与时间线状态 |
| Vite | 5.4.x | MIT | 开发服务器与构建 | 开发 / 生产构建 |
| FFmpeg / ffprobe | 7.1 / 4.0.2（本机） | LGPL/GPL（按构建） | `electron/core/ffmpeg.js` | 探测、缩略图、导出，调用系统可执行文件，未静态链接 |
| Node.js | 24.18.0 | MIT | 主进程运行时 | Electron 内置 Node |

- 复用 / 适配 / 自研的边界：
  - 直接复用：Electron、React、Zustand、Vite、FFmpeg。
  - 适配层：`electron/core/ffmpeg.js` 把工程模型翻译成 FFmpeg filter graph；`electron/core/agentServer.js` 把 HTTP 请求转成渲染层工具调用。
  - 自研：时间线数据模型与不变量、UI、工具 schema、工程格式 `.aivep`、预览时钟。

## 3. AI 能力验证

- 使用的模型及版本：本轮**没有接真实模型**。只用 `tests/mock-llm.mjs` 模拟 OpenAI 兼容接口，验证模型调用协议与工具循环。
- 输入素材及长度：两段合成测试视频（4s 640×360、3s 960×540），非真实业务素材。
- AI 实际识别 / 理解的内容：无。mock 只按预设返回工具调用。
- AI 生成的剪辑方案：无。
- Agent 实际执行的操作：`timeline.list` → `timeline.split_clip`，片段数 3 → 4，结果写回真实时间线。
- 不能完成或容易出错的情况：真实模型未验证；没有素材理解与剪辑决策能力。

## 4. 真实测试

- 测试素材：`tests/e2e.mjs` 生成的 clip-a / clip-b；Agent 路径导入的两段真实视频。
- 测试步骤：
  1. `npm test`。
  2. `node tests/e2e.mjs`：生成素材 → 编辑 → 保存 → 导出 → ffprobe。
  3. `electron . --remote-debugging-port=9333`（当时记录为 9222，后统一改 9333）。
  4. CDP 布局测量与真实鼠标事件。
  5. Agent 工具口导入、编辑、保存、重开、导出。
- 测试结果：
  - 单元测试 5/5 通过。
  - E2E PASS：4.3s 工程，2 个视频片段，导出 `test-output/e2e-export.mp4` 513,642 bytes，H.264 1280×720 + AAC。
  - 时间线拖动、裁切、播放/暂停均通过 CDP 实测。
  - Agent 保存后重新打开 SHA256 一致：`01928B9EED6D0A15BA6FE3E248FEF0962F0920218E9F417489CA984513A4CD46`。
  - Agent 导出 `test-output/agent-export.mp4`：6.5s，1920×1080，1,020,536 bytes。
- 实际耗时：单元测试约 159ms；E2E 与导出的总耗时未单独记录。
- CPU / GPU 使用情况：未采集。导出为 FFmpeg CPU 编码，未使用 GPU。
- 内存占用：未采集。
- 导出文件信息：见上；编码 H.264 + AAC。
- 测试截图与日志位置：`docs/assets/main-ui.png`、`docs/assets/agent-chat.png`、`docs/test-report.md`。

## 5. 成片质量

- 成片与原素材对比：使用合成测试片，只验证时间线顺序、裁切点和编码结果，不评价叙事。
- 错误裁切：E2E 的 2.0s 分割、-0.5s 出点、1.8s 移动均按预期。
- 黑帧 / 静音 / 音画不同步：本轮未做逐帧亮度与响度检测；黑帧缺陷在第二轮连续片段导出时才暴露。
- 叙事连贯性：不适用（合成素材）。
- 重复或无价值片段：不适用。
- 当前剪辑质量不足：没有 AI 粗剪，完全依赖手工；没有字幕与包装。

## 6. 回归测试

- `npm test`：第一轮 5/5；当前仓库已扩展为 8/8。
- TypeScript 检查：`npx tsc --noEmit` 通过。
- 构建测试：`npm run build` 通过。
- 原有功能回归：新建/打开/保存、导入、预览、移动/裁切/分割/删除、导出均有真实运行记录。
- 新增功能测试：Agent 14 工具、mock 模型工具循环、CDP 交互。

## 7. Git

- Commit ID：`f9b0625`（核心与渲染引擎）、`2353575`（多轨编辑器 UI）、`1cea009`（测试、文档、截图）。
- 是否推送成功：未推送；仓库没有配置 remote。
- 当前分支：`master`。
- 工作区是否干净：写报告前干净；报告提交后保持干净。

## 8. 下一轮

- 当前最重要的缺陷：没有素材理解与剪辑决策，用户仍需手工挑片段。
- 下一轮建议解决的问题：接入 ASR、镜头切点、停顿检测和规则/LLM 评分，生成可落到真实时间线的粗剪方案。
- 尚未完成的任务：字幕、包装、撤销/重做、安装包、性能优化。

## 9. 结论

- 已实际完成并验证：桌面启动、工程 CRUD、真实导入与预览、多轨编辑、FFmpeg 导出、Agent 工具口、mock 工具循环。
- 已实现但尚未验证：真实云端模型调用（本轮未接）。
- 仅有设计或接口：无。
- 尚未实现：AI 粗剪、字幕、花字/贴纸/音效/动画、撤销/重做、安装包。
