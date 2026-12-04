# 第二轮研究：ADu / Edigent 对照与可复用能力核查

本文只记录**本机可复现的证据**。每条结论都附了来源、版本或许可证；没有跑过的东西标成“未验证”。

核查时间：2026-12-04

---

## 1. ADu（adunext/adu-motion-video）

### 1.1 实际是什么

| 项 | 证据 |
| --- | --- |
| 仓库 | `github.com/adunext/adu-motion-video` |
| 版本 | `SKILL.md` front-matter：`version: "3.14.2-rc.1"` |
| 许可证 | `THIRD_PARTY.md`：工具代码与文档为 **MIT**，copyright 2026 阿杜Next |
| 文件规模 | jsDelivr 目录接口返回 **448 个文件** |
| 运行依赖 | `requirements-runtime.txt`：numpy、pillow、scipy、opencv-python-headless、fonttools；渲染侧用 Playwright Core（Apache-2.0）+ Chromium |

读取的核心文件（已下载到本地临时目录核对）：

```
SKILL.md                      20,135 B
AGENTS.md                      8,688 B
THIRD_PARTY.md                 6,318 B
references/api.md              3,383 B
references/tooling.md          5,933 B
references/projects.md         4,342 B
references/rules.md            4,444 B
```

### 1.2 能力定位（结论）

ADu 是**口播/知识讲解类视频的动效包装模板库 + Agent 工作流规范**，不是剪辑决策引擎。

- `AGENTS.md` 的入口流程是：选模板（01-B、02-A…）→ 读 pack 清单 → 把新文案适配到已有镜头组 → 构建工程 → 导出 MP4。
- 模板实现是 DOM/CSS/JavaScript + Canvas2D，由 Playwright 驱动 Chromium 逐帧渲染；`.motion` 是其工程/模板格式。
- 没有素材理解、语音转写、镜头价值判断、粗剪或时间线编辑能力。
- 官方也明确区分：`TPL` 只是 quick-start；完整效果依赖 pack + 适配 profile。

### 1.3 对 AstraCut 的实际价值

| 可复用点 | 结论 |
| --- | --- |
| 动效包装渲染（花字/贴纸/代码动画） | **代码不直接复用**。它是 DOM + Chromium 渲染，与 AstraCut 的 FFmpeg 时间线渲染是两套体系；强行接入等于内嵌一个浏览器渲染器。列为第三轮“包装层”候选，需单独适配工程格式。 |
| Agent Skill 组织方式 | **思路已采纳**：`SKILL.md` + `AGENTS.md` + `references/` 的分层，对应本项目的 `docs/` + 工具 schema。未复制其文本。 |
| 模板参数化 / 适配 profile | 记录为包装层的设计参考，未实现。 |
| 中文口播处理经验 | 只作参考，不构成代码复用。 |

**没有把 ADu 的代码写进 AstraCut。** 原因：能力域不匹配（包装 ≠ 粗剪），且运行栈不同。这一条按“未复用”如实记录。

---

## 2. Edigent（本机安装，v1.0.3）

### 2.1 安装与产物

| 项 | 证据 |
| --- | --- |
| 快捷方式 | `C:\Users\xinwang\Desktop\Edigent.lnk` → `wscript.exe "C:\AI\launcher.vbs"` |
| 安装目录 | `C:\AI` |
| 版本 | `version.json`：`{"version":"1.0.3","build":202611271926}` |
| 产物 | `%USERPROFILE%\Videos\Edigent\红果短剧售后开庭剪辑 3_包装_1128-1056.mp4`（796 MB）、`..._AI后台实况_1128-1055.mp4`（103 MB） |
| 许可声明 | `NOTICE.txt`：软件本身“版权所有，未经许可不得复制、修改、反编译或再分发” |

### 2.2 架构（从安装目录直接读出的结构）

```text
C:\AI
├─ server.js            入口：AES-256-CTR 解密 engine/core.bin 后以 V8 cachedData 运行
├─ engine/
│  ├─ core.bin          2.1 MB 加密字节码（不可读、不可复用）
│  ├─ mcp.js            1.6 KB 明文：MCP stdio 桥
│  ├─ asr_worker.pyc    语音识别 worker
│  ├─ cutsnap.pyc       剪口吸附（时间定位）
│  ├─ timemap.pyc       时间映射
│  ├─ export.pyc        FFmpeg / Remotion 导出
│  ├─ separate.pyc      人声分离（Spleeter）
│  ├─ matte.pyc / cutout.pyc   人像抠像（U2Net）
│  ├─ fx.pyc / mediafx.pyc     效果
│  └─ remotion_job.mjs  Remotion 渲染任务
├─ models/
│  ├─ sensevoice-small/model.int8.onnx   239 MB（SenseVoice，Apache-2.0）
│  ├─ spleeter-2stems/*.onnx            人声/伴奏分离（MIT）
│  └─ u2net_human_seg.onnx              176 MB（人像分割）
└─ public/              渲染层前端
   ├─ abilities.js      12.7 KB：AI 能力注册表
   ├─ timemap.js        15 KB：时间线模型
   ├─ guide-map.json    42.9 KB：界面元素索引（供 Agent 定位）
   ├─ render.js / render.html  Remotion 渲染入口
   └─ app.js / panel.js / studio.js …
```

### 2.3 工具组织与执行机制（关键证据）

`engine/mcp.js` 是一个 **stdio JSON-RPC MCP server**，本身不含业务逻辑：

```js
// 摘自 C:\AI\engine\mcp.js（压缩后原文）
// initialize -> capabilities.tools
// tools/list -> GET  http://127.0.0.1:7802/api/agent/tools
// tools/call -> POST http://127.0.0.1:7802/api/agent/call
//               { turn, name, args }，头 x-edigent-token
```

也就是说 Edigent 的执行链是：

```text
外部 Agent（Claude Code / Codex / …）
  ⇄ MCP stdio（engine/mcp.js）
  ⇄ 本机 HTTP 127.0.0.1:7802/api/agent
  ⇄ 加密主进程（core.bin）
  ⇄ Python workers（asr / cutsnap / export / separate / matte）
  ⇄ FFmpeg / Remotion / ONNX Runtime
```

`public/abilities.js` 是面向用户的能力注册表，按五类标注实现方式与成本：

- 感知理解：语音识别（SenseVoice / Whisper / 豆包 / 阿里）、台词理解（主 agent）、画面理解（主 agent）、视频理解（Gemini / 豆包视觉 / 通义视觉）、说话人识别、人物跟踪。
- 素材处理：剪辑/变速/转场、调色、响度统一、**剪口修整（SenseVoice + 波形分析）**、人像抠像（U2Net）、人声分离（Spleeter）、降噪、代码处理素材。
- 包装设计：花字/贴纸/人名条、自由画、**代码动画（Remotion）**、镜头运动、字幕——全部由主 agent 完成。

`public/guide-map.json`（42.9 KB）把界面元素编成索引，供 Agent 点击/定位；这说明它的 Agent 不仅能调后端工具，还能按图操作 UI。

### 2.4 对 AstraCut 的实际价值

**代码层面：不可复用。** `core.bin` 是加密的 V8 字节码，`NOTICE.txt` 明确禁止复制/修改/反编译/再分发。`public/` 与 `engine/*.pyc` 属于同一受版权保护的分发物，不能搬进 AstraCut。

**架构层面：三项已采纳。**

1. **工具桥接方式**：MCP/HTTP 工具口 → 主进程 → 引擎。AstraCut v0.1 已有本地 HTTP 工具口；本轮把分析能力注册成同一层的 `media.analyze / roughcut.plan / roughcut.apply`。
2. **能力注册表思路**：每种能力标注“本地模型 / 内置 / 主 agent / 外部模型”和成本。AstraCut 在 `docs/research-round2.md` 与设置面板中按同样口径标注，不假装所有能力都已具备。
3. **流水线拆分**：ASR → 剪口/时间定位 → 方案 → 导出。AstraCut 对应为 `transcribe.py → scenes.js/roughcut.js → apply → ffmpeg.js`。

**组件层面：选择开源等价物，而不是复制它的二进制。**

| Edigent 用的组件 | AstraCut 选择 | 原因 |
| --- | --- | --- |
| SenseVoice-small（Apache-2.0，ONNX） | faster-whisper（MIT，CTranslate2） | 本机已缓存 small / large-v3，中文词级时间戳直接可用；不引入 sherpa-onnx 运行时 |
| Spleeter 2stems（MIT） | 本轮未接 | 人声分离不是粗剪必需；后续做降噪/混音时再接 |
| U2Net 人像分割 | 本轮未接 | 抠像属于包装层 |
| Remotion | 未采用 | Remotion 需商业授权；AstraCut 用 FFmpeg 渲染，避免许可证风险 |
| FFmpeg 6.0 static | 系统 FFmpeg 7.1 | 只调用可执行文件，不静态链接 |

---

## 3. 论文与开源实现核查

只列本轮**实际安装、实际调用**的组件：

| 项目 | 版本（本机） | 许可证 | 在 AstraCut 中的位置 | 验证方式 |
| --- | --- | --- | --- | --- |
| faster-whisper | 1.2.1 | MIT | `python/transcribe.py`、`electron/core/analysis/python.js` | 真实 40s 片段 8.7s 转写完成；3m39s 全片 83 段 / 923 词 |
| Whisper（模型） | Systran/faster-whisper-small（HF 缓存） | MIT（代码）/ 模型权重 MIT | 同上 | 中文转写输出人工可读 |
| PySceneDetect | 0.7.3 | BSD-3-Clause | `python/analyze_scenes.py` | 40s 测试片 0 切点；3m39s 片 3 个切点，符合口播素材特征 |
| FFmpeg `silencedetect` | 7.1 | LGPL/GPL（按构建） | `electron/core/analysis/scenes.js` | 3m39s 片检测到 48 段停顿 |
| Ollama + qwen2.5:3b | Ollama 0.33.2 / 模型本地 | 模型 Apache-2.0 | `electron/core/analysis/roughcut.js` 的 judge 层 | 18 个候选 → 模型返回 8 个 picks，生成的方案落到真实时间线 |
| OpenAI 兼容 `/chat/completions` | — | — | `llm.js`（对话）、`roughcut.js`（评分） | 两处都支持自定义 Base URL；本地 Ollama 可零 Key 使用 |

未采用（附原因）：

| 候选 | 原因 |
| --- | --- |
| WhisperX | 依赖 torch + pyannote，安装体积与 CPU 推理成本高；faster-whisper 已给出词级时间戳 |
| VideoAgent / LAVE 等端到端剪辑 Agent 论文 | 未找到可复现、许可证清晰的工程实现；论文指标不能当工程能力 |
| Remotion | 商业授权，且与 FFmpeg 时间线重复 |
| MLT | 仍是渲染层替换候选；本轮没有重构 v0.1 的 FFmpeg 管线 |

---

## 4. AstraCut 差距表（第二轮前后）

| 能力 | v0.1 | 第二轮后 | 证据 |
| --- | --- | --- | --- |
| 素材导入 / 预览 / 多轨编辑 / 导出 | ✅ | ✅ 保留 | v0.1 测试 + 本轮 E2E |
| 语音转写（词级时间戳） | ❌ | ✅ faster-whisper | `asr.segmentCount=83`、`wordCount=923` |
| 镜头切点 | ❌ | ✅ PySceneDetect | 3 个切点（口播双人画面，切点少属正常） |
| 停顿检测 | ❌ | ✅ FFmpeg silencedetect | 48 段 |
| 片段候选生成 | ❌ | ✅ 语义分句 + 非重叠节拍 | 18 个候选 / 3m39s |
| 内容价值判断 | ❌ | ✅ 规则评分 + LLM 排序 | qwen2.5:3b 选中 8 段，规则补足叙事覆盖 |
| 粗剪方案结构化输出 | ❌ | ✅ `RoughCutPlan` JSON | `test-output/roughcut-plan.json` |
| Agent 操作真实时间线 | 部分（基础剪辑） | ✅ `roughcut.apply` 一次落 6 段 | `round2-e2e.json` |
| 工程保存 / 导出 | ✅ | ✅ 修复多段顺序导出的黑帧问题 | 见第 5 节 |
| 画面语义理解（人物/动作/场景分类） | ❌ | ❌ 仍未做 | 需要视觉模型；本机无 GPU，未选到可复现实现 |
| 说话人分离 | ❌ | ❌ | Edigent 用本地模型；AstraCut 未接 |
| 字幕烧录 / 花字 / 贴纸 | ❌ | ❌ | 属包装层，按任务要求本轮不堆 |
| 剪口吸附到波形零交叉 | ❌ | ⚠️ 仅吸附到停顿中点 | `snapToSilence()` 已实现但当前方案未强制使用 |

---

## 5. 本轮修复的既有缺陷

**多段顺序时间线导出黑帧。**

- 现象：v0.1 的 overlay 滤镜没有给片段做 PTS 位移，只有“所有片段从 0 开始”时才对；粗剪把片段排到 6.64s / 13.38s 后，这些区间只剩黑底。
- 复现：`ffmpeg -ss 12 ... round2-export.mp4` 取帧，`signalstats YAVG≈16`（纯黑）。
- 修复：`electron/core/ffmpeg.js` 中改为
  `setpts=PTS-STARTPTS+${start}/TB`，overlay 加 `eof_action=pass:repeatlast=0`。
- 验证：同一工程重导后，0.5/3/8/15/25/35/47/51s 八个时间点 `YAVG` 为 74–113，无黑帧；截图见 `docs/assets/round2-export-frame.jpg` 与 `round2-export-frame-late.jpg`。

---

## 6. 结论

1. **ADu 不是剪辑决策引擎**，是动效包装模板库；本轮没有复用其代码，只借鉴了 Agent Skill 的文档分层。
2. **Edigent 的代码不可复用**（加密 + 许可禁止），但它的工具桥接、能力注册表、ASR→剪口→导出的流水线拆分被采纳为架构参考。
3. **真正落地的复用**是四个开源组件：faster-whisper、PySceneDetect、FFmpeg silencedetect、Ollama 上的 qwen2.5。
4. **没有把论文当能力**：所有写进 README 的结论都有本机运行记录；没跑过的（画面理解、说话人分离、包装层）明确列为缺失。
