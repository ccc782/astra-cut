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

启动：`electron . --remote-debugging-port=9222`（生产构建 `dist/`）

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
