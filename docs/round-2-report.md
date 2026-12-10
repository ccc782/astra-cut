# AstraCut 第二轮开发交付报告

> 补录说明：本报告写于 2026-12-10，依据第二轮 `docs/research-round2.md`、`docs/test-report.md`、`test-output/round2-e2e.json`、截图和 Git 记录整理。未测量的指标如实标注“未采集”。

## 1. 本轮完成情况

- 本轮开发目标：以 ADu、Edigent 为对照，找到可复用的成熟 AI 剪辑能力，打通“真实视频 → 理解 → 方案 → Agent 操作真实时间线”的最小闭环。
- 实际完成的功能：
  - faster-whisper 词级中文转写。
  - PySceneDetect 镜头切点检测。
  - FFmpeg `silencedetect` 停顿检测。
  - 规则评分 + 本地 Ollama `qwen2.5:3b` 排序，生成 `RoughCutPlan`。
  - 粗剪面板：分析、生成方案、应用到时间线。
  - Agent 新增 `media.analyze`、`roughcut.plan`、`roughcut.apply`，工具总数 17。
  - 修复连续片段导出的 PTS 位移问题，消除黑帧。
  - 应用粗剪后播放头落在第一个片段内，预览不再黑屏。
- 未完成的功能：画面语义理解、说话人分离、字幕烧录、花字/贴纸/音效/动画包装、GPU 推理、安装包。
- 当前软件版本：`package.json` 为 `0.1.0`；功能轮次对应 v0.2。

## 2. 技术实现

- 新增文件：
  - `electron/core/analysis/pipeline.js`、`python.js`、`roughcut.js`、`scenes.js`
  - `python/transcribe.py`、`python/analyze_scenes.py`
  - `src/components/RoughCutPanel.tsx`
  - `tests/analysis.mjs`、`tests/round2-e2e.mjs`、`tests/export-project.mjs`
- 修改文件：
  - `electron/main.js`、`electron/preload.cjs`、`electron/core/settings.js`、`electron/core/ffmpeg.js`
  - `src/store.ts`、`src/tools.ts`、`src/types.ts`、`src/App.tsx`、`src/components/SettingsDialog.tsx`
  - `README.md`、`docs/architecture.md`、`docs/test-report.md`
- 核心架构 / 模块变化：
  - 分析层独立于 UI：Python worker 产出转写/镜头，Node 侧做停顿检测与候选节拍。
  - 评分分两层：规则评分保证时间顺序、非重叠、叙事覆盖；LLM 只做候选排序，失败可降级。
  - 方案通过 `roughcut.apply` 一次性写入真实时间线，不生成假数据。
- 复用的开源项目、模型、组件：

| 项目 / 组件 | 版本 | 许可证 | 复用位置 | 复用方式 |
| --- | --- | --- | --- | --- |
| faster-whisper | 1.2.1 | MIT | `python/transcribe.py`、`electron/core/analysis/python.js` | 直接调用，CPU `int8` |
| Whisper small 模型 | Systran/faster-whisper-small | 模型权重 MIT | 同上 | 本地 HF 缓存 |
| PySceneDetect | 0.7.3 | BSD-3-Clause | `python/analyze_scenes.py` | 直接调用 |
| FFmpeg `silencedetect` | 7.1 | LGPL/GPL（按构建） | `electron/core/analysis/scenes.js` | 调用系统可执行文件 |
| Ollama | 0.33.2 | MIT | `electron/core/analysis/roughcut.js` judge 层 | 本地 HTTP 调用 |
| Qwen2.5-3B | 本地 `qwen2.5:3b` | Apache-2.0 | 同上 | 本地推理，只做候选排序 |

- 复用 / 适配 / 自研的边界：
  - 直接复用：faster-whisper、PySceneDetect、FFmpeg silencedetect、Ollama、Qwen2.5。
  - 适配层：Python worker 的 JSON 协议、候选节拍切分、规则评分、方案到时间线的映射。
  - 自研：`RoughCutPlan` 结构、粗剪面板、三个 Agent 工具、PTS 修复。
  - ADu：MIT，但定位是 DOM/Chromium 动效包装模板，与 FFmpeg 时间线不同栈，本轮**未复用代码**。
  - Edigent：安装包为加密字节码，`NOTICE.txt` 明确禁止复制/修改/再分发，**未复用代码**；只参考了其 MCP → 本地 HTTP → worker 的工具组织方式。

## 3. AI 能力验证

- 使用的模型及版本：faster-whisper 1.2.1 `small`（CPU int8）；Ollama 0.33.2 + `qwen2.5:3b`。
- 输入素材及长度：`93分钟连麦直播切片 - 完整故事版 3分39 1080p.mp4`，219.07s，1920×1080，30fps，有音轨。
- AI 实际识别 / 理解的内容：
  - 转写：83 段 / 923 词，语言 `zh`。
  - 镜头切点：3 个（双人口播，切点少符合预期）。
  - 停顿：48 段。
  - 候选节拍：18 个（语义分句 + 非重叠）。
- AI 生成的剪辑方案：
  - 独立管线：4 段 / 50.53s，覆盖 0–61s 与 161–175s。
  - 桌面端 E2E：6 段 / 47.98s，源区间 0–6.64、6.44–13.44、13.92–20.66、20.46–28.28、86.59–98.55、155.58–163.40。
  - 模型返回 8 个 picks，规则层补足叙事覆盖；冷启动那次总时长 52.44s，存在轻微随机性。
- Agent 实际执行的操作：`media.analyze` → `roughcut.plan` → `roughcut.apply`，把 6 个片段写入真实视频轨，并保存 `.aivep`。
- 不能完成或容易出错的情况：
  - ASR 同音字/人名错误，例如“人设”被识别成“搜的人设”。
  - 3B 模型排序能力有限，需要规则兜底。
  - 冷启动 58–67s；缓存命中 3–10s。
  - 不理解画面内容，不做说话人分离。

## 4. 真实测试

- 测试素材：上述 3m39s 真实口播视频。
- 测试步骤：
  1. `npm test`。
  2. `node tests/analysis.mjs "<视频>" 50` 跑独立管线。
  3. `npm run build`，启动 Electron，`node tests/round2-e2e.mjs "<视频>" 45`。
  4. 导出后用 FFmpeg `signalstats` 抽帧测亮度、`volumedetect` 测响度。
- 测试结果：
  - 单元测试 8/8 通过。
  - 独立管线：冷启动 67.1s，缓存 3.0s。
  - 桌面端：冷启动 58.1s，缓存 10s；6 片段 / 47.98s。
  - 导出 `test-output/round2-export.mp4`：47.98s，14.74 MB，H.264 1920×1080 30fps + AAC 48kHz 双声道，渲染错误 0。
- 实际耗时：见上；ASR 是主要耗时。
- CPU / GPU 使用情况：仅 CPU（faster-whisper `device=cpu`、`compute_type=int8`），未使用 GPU；CPU 利用率未采集。
- 内存占用：未采集。
- 导出文件信息：见上。
- 测试截图与日志位置：
  - `docs/assets/round2-roughcut.png`
  - `docs/assets/round2-panel-live.png`
  - `docs/assets/round2-export-frame.jpg`
  - `docs/assets/round2-export-frame-late.jpg`
  - `test-output/round2-e2e.json`、`test-output/roughcut-plan.json`

## 5. 成片质量

- 成片与原素材对比：6 个片段均来自源片真实区间；47s 处黑区与源片 160s 帧一致，不是渲染丢失。
- 错误裁切：未发现越界裁切；片段区间不重叠。
- 黑帧 / 静音 / 音画不同步：
  - 首版 12s 处纯黑，定位为 overlay 未做片段 PTS 位移，已修复。
  - 修复后抽帧 YAVG：0.5s=109.2、3s=106.6、8s=110.4、15s=113.3、25s=108.4、35s=107.7、43s=74.0、47s=77.2（纯黑≈16）。
  - 音频 `mean_volume -34.8 dB`、`max_volume -16.0 dB`，非静音。
  - 音画同步未做逐帧人工听感检查。
- 叙事连贯性：基本连贯，但由 3B 模型 + 规则决定，不等同人工剪辑。
- 重复或无价值片段：候选节拍非重叠，未发现重复片段；价值判断仍有限。
- 当前剪辑质量不足：没有画面理解、说话人分离、字幕与包装；转写错误会影响选段。

## 6. 回归测试

- `npm test`：8/8 通过（新增 3 项分析层测试）。
- TypeScript 检查：`npx tsc --noEmit` 通过。
- 构建测试：`npm run build` 通过（JS 193.18 KB / CSS 19.59 KB）。
- 原有功能回归：导入、预览、移动/裁切/分割/删除、保存、导出均通过 E2E。
- 新增功能测试：独立分析管线、粗剪面板、三个 Agent 工具、PTS 修复抽帧验证。

## 7. Git

- Commit ID：`4d077cb`（分析层）、`24a3f3a`（粗剪 UI 与工具）、`cc29bf5`（PTS 修复与 E2E）、`5bd10c1`（预览落点修正）。
- 是否推送成功：未推送；仓库没有配置 remote。
- 当前分支：`master`。
- 工作区是否干净：写报告前干净；报告提交后保持干净。

## 8. 下一轮

- 当前最重要的缺陷：没有画面语义理解与说话人分离，选段仍以台词/停顿为主。
- 下一轮建议解决的问题：字幕轨与字幕烧录、画面理解、包装层、版本号与安装包。
- 尚未完成的任务：GPU 推理、长视频性能、代理媒体、并发分析、4K 测试。

## 9. 结论

- 已实际完成并验证：真实视频转写、镜头/停顿检测、规则 + LLM 方案、Agent 落时间线、真实导出、黑帧修复。
- 已实现但尚未验证：`large-v3` 模型质量（已缓存但未作为默认）；真实云端模型评分。
- 仅有设计或接口：包装层（ADu 方向）只有研究结论，没有代码。
- 尚未实现：画面理解、说话人分离、字幕、花字/贴纸/音效/动画、GPU、安装包。
