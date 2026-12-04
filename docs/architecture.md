# AstraCut 架构说明（v0.1）

## 1. 底座选择与验证

### 采用

**FFmpeg 7.1（子进程）**

- 本机实测：`D:\ffmpeg\bin\ffmpeg.exe -version` → 7.1-essentials_build；成功渲染 H.264 + AAC MP4。
- 承担：`ffprobe` 元数据、缩略图、时间线滤镜图、最终编码。
- 复用位置：`electron/core/ffmpeg.js`。
- 许可：FFmpeg 为 LGPL/GPL 项目，实际分发需按所选构建遵守其许可；本项目不静态链接 FFmpeg，只调用可执行文件。

**Electron 40**

- 实测启动、窗口渲染、IPC、`protocol.handle` 自定义协议；视频拖动依赖 Range 请求，已在 `serveFile()` 实现 206 分片响应。
- 复用位置：`electron/main.js`、`electron/preload.cjs`。

**React 18 + Zustand 5 + Vite 5**

- 渲染层与工程状态；Vite 生产构建通过。
- 复用位置：`src/`。

### 评估后暂不采用

**OpenCut（MIT，TypeScript）**

- 查证：GitHub 仓库 `OpenCut-app/OpenCut`，MIT，TypeScript，定位开源 CapCut 替代品。
- 不采用原因：它是完整的 Web 应用形态，直接作为底座会把存储、服务端、浏览器端渲染与状态体系一并带入；本轮目标是桌面端、本地文件工程、本地 FFmpeg 渲染和可被外部 Agent 驱动的工具层。强行拼接会违反「理解架构后集成，不机械拼接」的要求。
- 后续：可借鉴其剪辑交互与素材组织；若采用，应作为独立前端模块评估，而不是整体继承。

**MLT（LGPL-2.1，C）**

- 查证：`mltframework/mlt`，LGPL-2.1，C。
- 不采用原因：它是成熟的 C 时间线/渲染引擎，但接入需要处理 C 绑定、帧服务、预览输出与打包；本轮用 FFmpeg 滤镜图已能完成真实多轨合成与导出。保留为 `RenderAdapter` 的替换候选。

**RefCut**

- 按任务明确要求，不作为技术基础，未复用其架构或代码。

**OpenTimelineIO**

- 未集成。`.aivep` 目前是自有 JSON；下一轮可增加 OTIO 映射层做交换格式，不影响现有模型。

## 2. 模块边界

```text
shared/model.js            纯工程模型（无 Node/DOM 依赖）
  ├─ createProject / addMedia / addClip
  ├─ moveClip / trimClip / splitClip / deleteClip
  ├─ addTrack / removeTrack / projectDuration
  └─ validateProject

electron/core/ffmpeg.js    媒体适配层
  ├─ probeMedia
  ├─ makeThumbnail
  ├─ buildExportArgs   ← 可替换为 MLT/其他引擎
  └─ exportProject

electron/core/agentServer.js  本地 HTTP 工具口（127.0.0.1 + token）
electron/core/llm.js          OpenAI 兼容 /chat/completions
electron/core/settings.js     设置、Agent token、MAGPIE 解析

src/store.ts               渲染层唯一写入口
src/tools.ts               UI 与 Agent 共用的工具面
src/components/*           素材池 / 播放器 / 时间线 / 属性 / Agent
```

关键约束：

1. 工程状态只由 renderer 的 store 写；主进程不维护第二份可编辑状态。
2. Agent 的 HTTP 请求经主进程 IPC 转发到 renderer，执行的是同一组 store 动作，因此 UI 会实时更新。
3. 导出时把当前工程快照交给主进程，主进程只读，不反向修改工程。

## 3. 数据模型

```json
{
  "version": 1,
  "id": "prj_...",
  "name": "项目名",
  "width": 1920,
  "height": 1080,
  "fps": 30,
  "tracks": [
    {
      "id": "trk_...",
      "kind": "video",
      "name": "V1",
      "clips": [
        { "id": "clp_...", "mediaId": "med_...", "start": 0, "inSec": 0, "outSec": 4 }
      ]
    }
  ],
  "media": [
    {
      "id": "med_...",
      "path": "C:/media/a.mp4",
      "name": "a.mp4",
      "duration": 4,
      "width": 640,
      "height": 360,
      "fps": 30,
      "hasVideo": true,
      "hasAudio": true,
      "thumbnail": "C:/Users/.../thumb_xxx.jpg"
    }
  ]
}
```

- `tracks[0]` 是最上层视频轨；导出时从最后一条轨道向前叠加，保证上层覆盖下层。
- 同一轨道禁止片段重叠（`OVERLAP`）；跨轨允许重叠，用于画中画/叠加。
- 片段时长 = `outSec - inSec`；时间线终点 = `start + 时长`。

## 4. 导出管线

`buildExportArgs()` 生成一条 FFmpeg filter graph：

1. `color=black` 作为画布，长度等于工程总时长。
2. 每个视频片段：`trim` → `setpts` → `scale`（保持比例）→ `pad`（黑边）→ `rgba`。
3. 按轨道从底到顶 `overlay`，用 `enable='between(t,start,end)'` 控制出现区间。
4. 每个含音频片段：`atrim` → `asetpts` → `adelay`（按时间线起点）→ `apad`。
5. `amix` 混合；没有音频时用 `anullsrc` 补静音。
6. `libx264` + `aac`，`-t 总时长`，`+faststart`。

实测：两条视频轨叠加、音频混合、4.3s 成片、1280×720、H.264/AAC。

## 5. Agent 协议

```text
Agent → POST /tool {name,args}
      → Electron main 校验 token
      → webContents.send('agent:request',{id,name,args})
      → renderer executeTool → store action → React 更新
      → ipcRenderer.send('agent:response',{id,result})
      → HTTP 返回 {ok,result}
```

超时 20s；未知工具返回 400。工具清单见 `GET /tools`。

LLM 面板不直接操作文件：它只发 tool_calls，由 `executeTool` 落到同一套动作。模型请求在主进程发出，避免渲染层 CSP 与密钥暴露到页面网络栈。

## 6. 下一轮扩展点

- **渲染**：在 `electron/core/ffmpeg.js` 旁增加 `renderMlt.js`，保持 `exportProject(project, out, settings, onProgress)` 签名；按能力选择引擎。
- **时间线交换**：新增 `otio.js` 做 `.aivep ↔ .otio` 映射。
- **字幕**：Whisper/faster-whisper 产出词级时间戳，新增 `subtitle` 轨道类型与 ASS/SRT 渲染。
- **效果层**：在模型中加入 per-clip transform/opacity/volume，导出滤镜图扩展。
- **打包**：electron-builder + 固定 FFmpeg 分发策略。
