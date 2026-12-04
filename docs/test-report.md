# AstraCut 第一轮测试记录

日期：2026-12-04  
环境：Windows，Node 24.18.0，npm 11.16.0，Electron 40.10.6，FFmpeg 7.1（ffprobe 4.0.2），Git 2.55.0

## 1. 单元测试

命令：`npm test`

结果：5/5 通过（约 159ms）

覆盖：

- 工程默认值、时长计算、同轨重叠拒绝
- 裁切 / 分割 / 移动 / 删除不变量
- 轨道顺序、占用素材删除保护、空轨删除
- `.aivep` JSON 保存/重载校验
- 本地 Agent HTTP：健康检查、无 token 401、带 token 分发

## 2. 无头端到端渲染

命令：`node tests/e2e.mjs`

结果：`E2E PASS`

| 项 | 实际值 |
| --- | --- |
| 生成素材 | clip-a 4s 640×360；clip-b 3s 960×540，均 H.264 + AAC |
| 编辑 | 添加 → 2.0s 分割 → 删除右段 → 新建视频轨 → 叠加 B → 出点 -0.5s → 移到 1.8s |
| 工程总长 | 4.3s |
| 导出 | 2 个视频片段、3 个输入、4.3s |
| 输出 | `test-output/e2e-export.mp4`，513,642 bytes |
| ffprobe | 4.3s，H.264 1280×720，AAC |

## 3. 桌面端实际运行

启动：`electron . --remote-debugging-port=9333`（生产构建 `dist/`；AstraCut 专用端口，避免与 9222 上的浏览器自动化互相劫持）

CDP 布局测量（1484×921 视口）：

- `body` 1484×921，无横向溢出
- 素材池 292px / 播放器 848px / 右侧面板 344px
- 时间线 1484×330，轨道头 132px

截图使用渲染进程 `Page.captureScreenshot`，不是屏幕截图：

- `docs/assets/main-ui.png`
- `docs/assets/agent-chat.png`

## 4. 时间线交互（CDP 真实鼠标事件）

命令：`node tests/cdp-interact.mjs`

| 操作 | 结果 |
| --- | --- |
| 拖动 clip-b +90px | 起点 4.0 → 5.0 |
| 拖回 -90px | 5.0 → 4.0 |
| 拖右边缘 -27px | 时长 2.5 → 2.2 |
| 拖回 +27px | 2.2 → 2.5 |
| 点击播放 1.3s | 可见视频 `currentTime=3.69`，`paused=false`，播放头 00:03:24 |
| 再点暂停 | 所有视频 `paused=true` |

## 5. Agent 工具口（真实运行进程）

经 `POST /tool` 执行：

1. `media.import` 导入两段真实视频（ffprobe + 缩略图）。
2. `timeline.add_clip`：A 0–4s，B 4–7s。
3. `timeline.split_clip`：A 在 2.0s 分割；`timeline.trim_clip`：B 出点 -0.5s。
4. `project.save` → `test-output/agent-demo.aivep`。
5. `project.create` → 空工程 2 轨。
6. `project.open` → 重开 6.5s / 2 素材 / 3 片段工程。
7. 再次 `project.save` → SHA256 与打开前完全一致：`01928B9EED6D0A15BA6FE3E248FEF0962F0920218E9F417489CA984513A4CD46`。
8. `project.export` → `test-output/agent-export.mp4`，6.5s，1920×1080，H.264/AAC，1,020,536 bytes。

## 6. Agent 对话循环（mock OpenAI 兼容服务）

本机启动 `tests/mock-llm.mjs`（端口 8899），把设置指到 `http://127.0.0.1:8899/v1`，在真实界面输入：

> 读取时间线，把第一段切一刀，然后告诉我结果

观察到的工具链：

```text
timeline.list → timeline.split_clip → assistant "已完成…"
```

结果：片段数 3 → 4，时间线出现 1s / 1s / 2s / 2.5s 四个片段；回复显示在 Agent 面板。

说明：这是对模型调用协议与工具循环的验证，不是对某个真实云模型的验证。

## 7. 构建与类型检查

- `npx tsc --noEmit`：通过
- `npm run build`：通过，产物 `dist/`（JS 约 184KB，CSS 约 17KB）

## 8. 未执行 / 未验证

- 未使用真实云端模型 Key 调用（mock 已覆盖协议与工具循环）。
- 未手动点击系统「打开/保存」对话框（Agent 路径与 IPC 已覆盖同一读写逻辑；对话框本身依赖人工交互）。
- 未做长时间播放的音频听感检查；已确认视频时钟、播放/暂停状态。
- 未做 4K/长素材性能、硬件编码、代理媒体测试。
- 未生成安装包。

---

# 第二轮测试记录（AI 粗剪）

日期：2026-12-04  
追加环境：Python 3.12.10、faster-whisper 1.2.1、PySceneDetect 0.7.3、Ollama 0.33.2（本地 `qwen2.5:3b`）

## R2-1 单元测试

命令：`npm test`

结果：**8/8 通过**（新增 3 项分析层测试）

新增覆盖：

- 转写词 → 语义句单元，单元之间不重叠
- 语义句 → 非重叠“节拍”，单段 ≤ 12.2s
- 纯规则方案：按时间排序、不重复素材、`timelineStart` 连续、总时长不超过目标的 1.35 倍

`npx tsc --noEmit` 通过；`npm run build` 通过（JS 193.18 KB / CSS 19.59 KB）。

## R2-2 管线独立运行（不经 UI）

命令：

```powershell
node tests/analysis.mjs "$env:USERPROFILE\Videos\93分钟连麦直播切片 - 完整故事版 3分39 1080p.mp4" 50
```

冷启动结果（`test-output/roughcut-plan.json`）：

| 阶段 | 实测 |
| --- | --- |
| 素材 | 219.07s，1920×1080，30fps，有音轨 |
| 语音转写 | faster-whisper `small`，**83 段 / 923 词**，语言 `zh` |
| 镜头切点 | PySceneDetect 0.7.3，**3 个**（双人口播画面，切点少符合预期） |
| 停顿 | FFmpeg silencedetect，**48 段** |
| 候选节拍 | **18 个**（语义分句 + 非重叠） |
| 评分 | 本地 `qwen2.5:3b`，返回 8 个 picks；规则层补足叙事覆盖 |
| 方案 | 4 段 / 50.53s，覆盖 0–61s 与 161–175s |
| 耗时 | 冷启动 **67.1s**；命中缓存后 **3.0s** |

## R2-3 桌面端端到端（真实视频 → 时间线 → 导出）

命令：

```powershell
npm run build
electron . --remote-debugging-port=9333
node tests/round2-e2e.mjs "<同上视频>" 45
```

结果：`ROUND2 E2E PASS`（`test-output/round2-e2e.json`）

| 项 | 实际值 |
| --- | --- |
| 导入 | `med_44b36a406747`，219.067s |
| AI 分析 + 方案 + 落时间线 | 冷启动 58.1s（含 ASR）；缓存命中 10s |
| 时间线 | **6 个片段 / 47.98s**（模型带轻微随机性，冷启动那次为 52.44s） |
| 片段源区间 | 0–6.64、6.44–13.44、13.92–20.66、20.46–28.28、86.59–98.55、155.58–163.40 |
| 工程 | `test-output/round2-roughcut.aivep` |
| 导出 | `test-output/round2-export.mp4`，47.98s，14.74 MB，H.264 1920×1080 30fps + AAC 48kHz 双声道 |
| 渲染错误 | 0 |
| 总耗时 | 冷启动 58.1s / 缓存命中 10s |

截图：

- `docs/assets/round2-roughcut.png`（粗剪面板 + 真实时间线）
- `docs/assets/round2-export-frame.jpg`（成片 15s 帧）
- `docs/assets/round2-export-frame-late.jpg`（成片 47s 帧）

## R2-4 导出黑帧缺陷与修复

首轮粗剪导出（`test-output/round2-export.mp4`）在 12s 处取帧为纯黑。定位：v0.1 的 overlay 没有做片段 PTS 位移，只有“片段都从 0 开始”时才正确。

修复后按时间点抽帧测亮度（`signalstats YAVG`，纯黑≈16）：

| 时间 | 0.5s | 3s | 8s | 15s | 25s | 35s | 43s | 47s |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| YAVG | 109.2 | 106.6 | 110.4 | 113.3 | 108.4 | 107.7 | 74.0 | 77.2 |

音频响度：`mean_volume -34.8 dB`，`max_volume -16.0 dB`（非静音）。

对照源片 160s 帧，成片 47s 的黑区与源片一致，不是渲染丢失。

## R2-5 未完成 / 已知限制

- ASR 使用 `small` 模型（CPU）；同音字/人名仍有错误（例如“人设”被识别为“搜的人设”）。`large-v3` 已缓存但 CPU 推理明显更慢，未作为默认。
- 评分模型是 3B 本地模型，排序能力有限；已用规则评分、非重叠节拍、叙事覆盖三层兜底，但不等同于人工剪辑。
- 画面理解、说话人分离、字幕烧录、花字/贴纸/音效包装未做。
- 未做 GPU 推理、代理媒体、长视频（>1h）性能测试。
- 未测试并发分析任务；同一时刻只允许一个分析任务。
