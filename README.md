# AstraCut

AI 原生桌面视频剪辑工作站。v0.1 打通了“真实素材 → 多轨时间线 → 工程保存 → FFmpeg 导出 → Agent 工具调用”；v0.2 接入**真实 AI 粗剪**：语音转写 → 镜头/停顿分析 → 片段价值判断 → 生成方案 → Agent 操作真实时间线。

![AstraCut 主界面](docs/assets/main-ui.png)

## 已实现（v0.1）

| 能力 | 状态 | 实现位置 |
| --- | --- | --- |
| 软件启动（Electron 桌面端） | ✅ 已运行 | `electron/main.js` |
| 新建 / 打开 / 保存 `.aivep` 工程 | ✅ 已实测（含 Agent 路径打开） | `shared/model.js`、`electron/main.js` |
| 导入真实视频并显示素材池 | ✅ 已实测（ffprobe + 缩略图） | `electron/core/ffmpeg.js`、`src/components/MediaPool.tsx` |
| 播放 / 暂停 / 逐帧 / 跳转预览 | ✅ 已实测（CDP 验证视频 `currentTime` 前进） | `src/components/Player.tsx` |
| 真正的多轨时间线（视频 / 音频） | ✅ 已实现，可加轨 | `src/components/Timeline.tsx` |
| 片段放入时间线 | ✅ 双击 / 拖拽 / Agent 工具 | `src/store.ts`、`src/tools.ts` |
| 移动 / 裁切 / 分割 / 删除 | ✅ 拖拽与工具均已实测 | `src/components/Timeline.tsx`、`shared/model.js` |
| 编辑结果保存到工程 | ✅ 保存后重开哈希一致 | `electron/main.js` |
| 导出真实 MP4 | ✅ FFmpeg 实际渲染 + ffprobe 验证 | `electron/core/ffmpeg.js` |
| Agent 操作真实工程 | ✅ HTTP 工具口 + 渲染进程工具层 | `electron/core/agentServer.js`、`src/tools.ts` |
| 可配置云端模型 / MAGPIE 预留 | ✅ OpenAI 兼容接口，mock 实测工具循环 | `electron/core/llm.js`、`src/components/AgentPanel.tsx` |

## 本轮新增（v0.2 · AI 粗剪）

| 能力 | 状态 | 实现位置 |
| --- | --- | --- |
| 语音转写（词级时间戳，中文） | ✅ faster-whisper，真实 3m39s 素材 83 段 / 923 词 | `python/transcribe.py` |
| 镜头切点 | ✅ PySceneDetect 0.7.3（BSD-3） | `python/analyze_scenes.py` |
| 语音停顿 | ✅ FFmpeg `silencedetect` | `electron/core/analysis/scenes.js` |
| 候选片段 | ✅ 语义分句 + 非重叠节拍（18 个 / 3m39s） | `electron/core/analysis/roughcut.js` |
| 内容价值判断 | ✅ 规则评分 + LLM 排序（Ollama `qwen2.5:3b`，可换云端） | 同上 |
| 结构化剪辑方案 | ✅ `RoughCutPlan`：源区间、理由、评分、总时长 | `electron/core/analysis/pipeline.js` |
| 方案落到真实时间线 | ✅ Agent 工具 `roughcut.apply`，一次落 6 段 / 48s（目标 45s） | `src/tools.ts`、`src/store.ts` |
| 多段顺序导出 | ✅ 修复 v0.1 黑帧问题（PTS 位移） | `electron/core/ffmpeg.js` |

![AI 粗剪面板](docs/assets/round2-roughcut.png)

研究与选型证据见 [docs/research-round2.md](docs/research-round2.md)；本轮实测数据见 [docs/test-report.md](docs/test-report.md)。

每轮开发结束的完整交付报告：

- [Round 1（v0.1 底座）](docs/round-1-report.md)
- [Round 2（v0.2 AI 粗剪）](docs/round-2-report.md)
- [Round 3（v0.3 启动加固）](docs/round-3-report.md)
- 模板：[docs/round-report-template.md](docs/round-report-template.md)

## 快速启动

环境要求：

- Node.js ≥ 20（本机 24.18.0）
- FFmpeg / ffprobe 在 `PATH`，或在设置里填写绝对路径
- 本机验证版本：FFmpeg 7.1（`D:\ffmpeg\bin\ffmpeg.exe`）；ffprobe 为 4.0.2，建议换成与 FFmpeg 同版本的 7.x

```powershell
npm install
npm run dev      # Vite + Electron，开发模式

# 或生产构建后启动
npm run build
npm start
```

首次启动会在 `%APPDATA%\astra-cut\settings.json` 生成设置与本地 Agent Token。

启动边界：窗口只允许加载 Vite 开发地址或 `dist/index.html`，外链一律交给系统浏览器，渲染层远程请求全部熔断；同一时间只允许一个 AstraCut 实例。相关排障记录见 [docs/boot-incident.md](docs/boot-incident.md)。

测试：

```powershell
npm test                 # 工程模型 + Agent HTTP + 粗剪算法单测（8 项）
node tests/e2e.mjs       # 生成素材 → 编辑 → 保存 → FFmpeg 导出 → ffprobe 验证
node tests/analysis.mjs "<video>" 50   # 独立跑 ASR + 镜头 + 方案（无需 UI）
node tests/round2-e2e.mjs "<video>" 45 # 真实导入 → AI 粗剪 → 落时间线 → 保存 → 导出
node tests/boot-check.mjs --port 9333 --shot docs/assets/boot-dev.png --expect "http://127.0.0.1:5173"  # 启动 + 劫持回归
npm run typecheck
```

分析依赖（Python 侧）：

```powershell
python -m pip install faster-whisper scenedetect
# 评分模型默认走本机 Ollama：ollama pull qwen2.5:3b
```

## 操作

- 导入视频后，双击素材或拖到轨道上；拖动片段改位置，拖左右边缘裁切。
- `Space` 播放/暂停，`S` 在播放头分割，`Delete` 删除选中片段。
- `Ctrl+S` 保存、`Ctrl+O` 打开、`Ctrl+E` 导出。
- 右侧「AI 剪辑」里填好模型接口即可让 Agent 调工具；没有 Key 也可以用外部 Agent 直接打本地工具口。

## 技术底座

| 项目 | 角色 | 复用方式 | 结论 |
| --- | --- | --- | --- |
| **FFmpeg 7.1 / ffprobe** | 媒体引擎 | 子进程调用：探测、缩略图、时间线滤镜图渲染、编码 | **直接作为底座**，已实测导出 H.264/AAC |
| **Electron 40** | 桌面壳 | 主进程、IPC、自定义媒体协议（支持 Range） | **直接作为底座**，已实际启动 |
| **React 18 + Zustand 5 + Vite 5** | 界面与状态 | 渲染层、工程状态机 | **直接作为底座** |
| **OpenCut（MIT，TypeScript）** | 完整 Web 剪辑器 | 未集成 | 暂不采用：直接继承会带入其整套 Web 应用架构，与本轮「桌面端 + 本地 FFmpeg 渲染 + Agent 工具层」目标冲突；后续可参考其交互 |
| **MLT（LGPL-2.1，C）** | 成熟时间线/渲染引擎 | 未集成 | 暂不采用，保留为渲染适配层的替换候选；当前用 FFmpeg 滤镜图已能产出真实成片 |
| **RefCut** | 既有项目 | 未使用 | 按任务要求不作为技术基础 |
| **OpenTimelineIO** | 时间线交换格式 | 未集成 | 下一轮可作为 `.otio` 导入导出层 |

选择原则是「能力可用 + 可验证」：本轮实际验证的是 FFmpeg 渲染、ffprobe 探测、Electron 运行、React 交互、Agent HTTP 工具循环。没有把未跑通的项目写成已复用。

## 架构

```text
┌──────────────────────── Renderer (React + Zustand) ────────────────────────┐
│ 素材池 │ 预览播放器 │ 多轨时间线 │ 属性面板 │ Agent 对话                   │
│                    ↕ window.api (contextBridge)                            │
└────────────────────────────────────────────────────────────────────────────┘
                                   │ IPC
┌──────────────────────── Electron main ─────────────────────────────────────┐
│ 工程读写 │ ffprobe/缩略图 │ FFmpeg 导出 │ 本地 Agent HTTP │ LLM 代理        │
│                                   │ spawn                                  │
│                               FFmpeg / ffprobe                             │
└────────────────────────────────────────────────────────────────────────────┘
                                   ▲
                   外部 Agent ────┘ POST /tool + x-agent-token
```

- **共享工程模型**：`shared/model.js`，纯函数，渲染层、主进程、测试共用，负责片段不重叠、裁切、分割等不变量。
- **渲染适配层**：`electron/core/ffmpeg.js` 的 `buildExportArgs()` / `exportProject()`。以后换 MLT 或其他引擎只替换这一层。
- **Agent 工具层**：`src/tools.ts` 是唯一工具面；UI 与 Agent 调同一组 store 动作，不存在「Agent 只给建议」的旁路。
- **数据格式**：`.aivep` 为 JSON，含工程参数、素材绝对路径、轨道与片段入出点。

详见 [docs/architecture.md](docs/architecture.md)。

## Agent 接入

启动后监听 `http://127.0.0.1:39217`，只绑定本机，请求需带设置里的 `x-agent-token`。

```bash
curl -s http://127.0.0.1:39217/tool \
  -H "content-type: application/json" \
  -H "x-agent-token: <TOKEN>" \
  -d '{"name":"timeline.list","args":{}}'
```

工具：`project.get/create/open/save/export`、`media.import`、`timeline.add_clip/add_track/move_clip/trim_clip/split_clip/delete_clip/list`、`playhead.set`，以及第二轮新增的 `media.analyze`、`roughcut.plan`、`roughcut.apply`。

`roughcut.apply` 是真正的编辑动作：先跑转写/镜头/评分，生成方案，然后清空目标视频轨并按方案顺序添加、裁切片段，返回新的 `timeline.list`。分析类工具的超时单独放宽到 30 分钟。

设置里的「AI 分析与粗剪」可以改转写模型、评分接口与模型；选「关闭」则只用规则评分，不依赖任何模型。

模型侧使用 OpenAI 兼容 `/chat/completions`；设置里可填写 Base URL / Key / Model。MAGPIE 作为预留网关：勾选后优先使用其配置，也支持 `MAGPIE_BASE_URL` / `MAGPIE_API_KEY` / `MAGPIE_MODEL` 环境变量。

![Agent 工具循环](docs/assets/agent-chat.png)

## 已知限制 / 未完成

- 没有撤销/重做、多选、波纹编辑、转场与关键帧。
- 字幕烧录、花字、贴纸、音效、动画包装尚未进入本轮（ASR 已就绪，字幕轨是下一轮）。
- 画面语义理解、说话人分离未接入；当前价值判断依赖台词 + 规则，不理解画面内容。
- 评分为本地 3B 模型，质量低于云端大模型；ASR `small` 仍有人名/同音字错误。
- 预览是多路 `<video>/<audio>` 由主时钟驱动；复杂多轨或大量片段时性能有限，未做代理媒体与 GPU 合成。
- 导出是全量重编码；长素材耗时高，未做硬件编码与分段渲染。
- 未配置 electron-builder 安装包；当前通过 `npm start` 运行。
- 模型 Key 以明文存于本机 `settings.json`；本轮未接系统钥匙串。
- 真实云端模型尚未用实际 Key 验证；工具循环已用本地 mock 的 OpenAI 兼容服务跑通。

更完整的测试记录见 [docs/test-report.md](docs/test-report.md)。

交付报告规则：每轮开发结束必须按 `docs/round-report-template.md` 生成 `docs/round-N-report.md`；未执行的测试写“未执行”，未采集的指标写“未采集”，不得把计划或模拟写成真实结果。
