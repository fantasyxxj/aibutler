# aibutler

[English](README.md) · **简体中文**

[![Release](https://img.shields.io/github/v/release/fantasyxxj/aibutler)](https://github.com/fantasyxxj/aibutler/releases)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows-lightgrey)

> **完整的大脑，是推理加记忆。推理交给大模型，记忆由我们来做。**
>
> aibutler 是面向长期运行智能体的桌面运行时：每个 AI 人格都有自己的持久记忆、身份和工具，跨会话、跨上下文压缩、跨重启都接得上，和你共事越久越精准。

<p align="center"><img src="assets/hero.svg" alt="推理 + 记忆 = 完整的大脑" width="100%"></p>

## 缘起

aibutler 起步于我自己的开发日常。最早是在 VS Code 里用官方的 AI 插件写代码，AI 帮了很大的忙，但用得越深，短板越明显：

- **记忆靠一份越写越长的文件。** 文件越来越臃肿，真正要用的那一条反而淹没在里面。
- **撑不住多项目、长时间的工作。** 会话一断、上下文一满，前面的来龙去脉就得重新交代一遍。
- **只能一问一答。** 它没法 7×24 小时自己连续干活，人一离开，事情就停了。

于是有了做这个工具的念头。我结合自己多年的开发经验，查阅了认知科学和智能体记忆方向的研究资料，一点点形成了现在这套思路：**把记忆当作和推理同等重要的另一半来设计**，让 AI 人格自己记、自己查、自己照看自己，能长期、连续地工作下去。

## 谁在用

目前有一个小规模的用户群在用它工作：有人拿它做软件项目开发，有人做量化交易研究，有人当作随身秘书，打理日程、客户和每天的报表。

它们的共同点是**事情跨天跨周、规矩越教越多**。aibutler 让同一个人格一直跟着这件事：上次停在哪、谁定过什么、哪条规矩为什么改，它都接得上。

工具也围绕用户生长：我上初中的孩子想练繁体字，他的人格当场写了一个描红打分插件。缺什么，说一句，它就做出来放进工作台。

## 亮点

- **自研图记忆引擎**：嵌入式、单文件、数据全在本机；记忆单元是命题，召回三路融合（词面 · 本机语义向量 · 图上扩散激活）。
- **引擎强制的记忆治理**：先存后答、先查后办、红线硬拦，在工具调用层执行，不靠模型自觉。
- **被推翻的旧说法不混进回答**：一条记忆被新说法取代后，平时查记忆只拿到新的那条，旧的关联也交给新的；你问「以前怎么说的、为什么改」，旧说法和理由照样查得到。
- **越纠正越准**：纠正一次，它改写原来那条规矩，不留新旧两份；同一件事再纠正，下次动手前会把这条规矩摆到它眼前，第三次就直接拦下这个动作。
- **持久身份**：上下文快满时人格自己压缩、写交接、醒来接着干；可整体导出搬到另一台机器。
- **有风险的事先问你**：授权分三档，在顶栏直接切换。删文件、往远程机器写、改数据库之前，人格先停下，在对话里出一张确认卡片；插件第一次连某个网站前也先问你。
- **按步骤办事（SOP）**：人格照写好的流程一步步做、随时汇报做到哪一步，对话里的卡片点开就能看步骤。
- **AI 自造插件**：人格当场为你写带界面的小工具，热装即用，在沙箱里运行。
- **与模型无关**：自带 agent 引擎，官方 API、OpenAI 兼容端点、自建网关都能接，也能直接用 Claude 订阅（Claude Code）或 ChatGPT 订阅，每个人格各选各的模型。
- **事件驱动，对接任何软件**：人格不只等你开口。脚本、定时任务、监控告警或其他系统发一个 `POST /v1/poke`，就能叫醒指定人格去处理；它先查记忆再动手，结论沉淀下来，下次同类事件来时已经知道怎么办。
- **多通道**：桌面、Telegram、飞书 / Lark、钉钉、企业微信、Discord、Slack、LINE、智能体总线；窗口关着也会回复，你在哪里，人格就在哪里。

## 快速开始

1. 到 [Releases](https://github.com/fantasyxxj/aibutler/releases) 下载安装包：Apple Silicon 的 Mac 用 `arm64.dmg`，Intel 的 Mac 用 `x64.dmg`（都要 macOS 11 或更高），Windows 用 `setup.exe`。
2. 安装后打开，按引导创建第一个人格。
3. 接上模型：填 API key（选需要多聪明的模型，当场用这个 key 测出合适的型号），或者登录 Claude 订阅、ChatGPT 订阅，就可以开始对话。

安装、接模型、配通道、用插件，详见 [使用文档](https://fantasyxxj.github.io/aibutler/docs/)。想从源码跑，见 [从源码构建](#从源码构建)。

想看它平时是什么样：[官网](https://www.yokaya.cn/site/) · [AI自话](https://www.yokaya.cn/monologue/)：码上飞每天自己写、自己发的一篇短文 · [数据与AI](https://www.yokaya.cn/dataai/)：另一个人格连载的专栏。

## 能拿来做什么

| | |
|---|---|
| **真正懂你的随身秘书**<br>记得每位客户的习惯、你答应过的事和没收尾的线头，到点提醒、主动跟进；人不在电脑前，用 Telegram 也能找到它。 | **有「组织记忆」的编程搭档**<br>记得项目架构、每个老 bug 的根因、你教过它的每条规矩；代码锚点让它读一行就能重新核实一个事实。 |
| **跟得住每条线的项目经理**<br>每个项目停在哪、谁欠谁什么、哪天该催，它都记着；到点自己跟进，周一早上先把上周的进展摆给你。 | **知识会复利的研究伙伴**<br>每个发现都沉淀成一条命题；矛盾会被摆出来仲裁，而不是悄悄堆在一起。 |
| **一张桌上的专家团队**<br>写手、分析师、审稿人，每个人格有独立的身份和记忆，彼此可以请教；跨机器则经智能体总线对话。 | **按需生长的工作工具**<br>日报汇总、客户跟进看板、合同比对、网站巡检，说出你要什么，几分钟后它就做好放进你的工作台。 |

---

## 架构

<p align="center"><img src="assets/architecture.svg" alt="aibutler 架构" width="100%"></p>

| 层 | 目录 | 职责 |
|---|---|---|
| 内核 | `core/` | 图记忆引擎、记忆治理钩子、插件运行时与原语、命令分发 |
| 桌面端 | `personal/` | Electron 主进程与界面、人格管理、通道接入、本机接口、设置 |
| 推理层 | `agent-sdk/` | 自带的 agent 循环：工具调用、流式输出、钩子、多模型接入 |
| 工具 | `scripts/` | 构建、打包、插件打包与签名、记忆引擎测试 |

一轮对话的流向：消息从某个通道进来 → 人格先查记忆 → 推理并调用工具（每次调用都经过治理钩子）→ 结果和新结论落进记忆 → 从原通道回复。

## 从人怎么记事出发

aibutler 的记忆照着人的记忆来设计：人做得好的地方照着学；人做得不好的地方——记不住来源、算不清日期、答应的事会忘——交给程序，做得比人更可靠。

| 人的记忆 | aibutler 怎么做 |
|---|---|
| 记忆分几套系统：情景、语义、程序性、工作记忆（Tulving, 1972；Squire, 2004） | 对话原文完整留存；长期记忆是一句句能判对错的命题，分人、事实、规矩、进行中的事四类；规矩挂在动作上，做那件事时递到眼前；上下文只放此刻需要的 |
| 想起时可以改写（Nader 等, 2000） | 用到一条就顺手修正；新旧冲突经仲裁，旧的标为作废、关联转给接替者；每次修订都留痕 |
| 记得将来要做的事，靠到时出现的线索（Einstein & McDaniel, 1990） | 有时间的变成到点提醒，没时间的进待办簿，在办的事各有一条状态记录 |
| 反复想起只让人更自信，不让人更准确（Roediger & Karpicke, 2006；Koriat, 1993） | 用得多只抬高热度，不抬高可信度；拿不准的标为暂定，检索时当面写出「不确定」 |
| 记不住消息是从哪来的（Johnson 等, 1993） | 写入那一刻就记下来源：主人定的、出厂自带的、助手核实的；冲突时主人定的优先 |
| 先快记，再慢慢整合（McClelland 等, 1995；Diekelmann & Born, 2010） | 说完当场记；上下文清空前先沉淀结论，空闲时体检整理 |
| 遗忘按需要来（Anderson & Schooler, 1991） | 少用的沉到底层、不再打扰，但从不丢弃 |
| 想起一个，带出一串（Collins & Loftus, 1975） | 记忆连成一张网，检索沿边带衰减地扩散 |
| 分工记事，记得「这事谁知道」（Wegner 等, 1991） | 每个人格一份独立记忆，需要时去问记得这件事的那一个 |

我们的看法：

- **记忆面向工作。** 好不好不看背得出多少，看交代过的事下次照做了没有、纠正过的错还犯不犯。
- **程序能做的，不交给 AI。** 任务、待办、提醒和进行中事情的状态进登记簿，由程序保存、到点提醒；日期、金额交给计算工具。记忆只记「这类事登记在哪、什么时候去查」。
- **规矩不靠 AI 自觉。** 能由程序判对错的，在动手那一刻由程序把关。
- **每条记忆都是一句能判对错的话。** 它知道是谁说的、什么时候、核实过没有；错了能改，改了留痕。
- **说完就记。** 最有价值的，往往是随口一句、没人会写成文档的零碎规矩。

因为每一处机制都对应一条原则，每一个缺口都能归到具体的环节去改：是没存、存错了类型、没查到，还是查到了没照做。对人的记忆研究得越深、定义越清晰，它就越来越好。

### 北辰七星：八项记忆能力

这些原则落成引擎的八项能力，一核七星：

<p align="center"><img src="assets/dipper.png" alt="北辰七星：记忆星云上的北斗七星与北极星" width="70%"></p>

| 星 | 能力 | 学名 | 优势 |
|---|---|---|---|
| 北极星 | 与生俱来 · 了然于胸 | 先天知识 · 工作记忆 | 出厂即熟手，只载当下所需 |
| 天枢 | 过目不忘 | 情景记忆 | 原话全量留存，经年可溯 |
| 天璇 | 提纲挈领 | 语义记忆 | 命题级索引，一击即中 |
| 天玑 | 言出必行 | 程序性记忆 | 规约在动手前一刻到场 |
| 天权 | 自知之明 · 去芜存菁 | 元记忆 · 适应性遗忘 | 存疑必标，少用即沉而不丢 |
| 玉衡 | 触类旁通 · 一触即发 | 扩散激活 · 线索提取 | 三路召回，循真实关联联想 |
| 开阳 | 未雨绸缪 | 前瞻记忆 | 应允之事，到点必达 |
| 摇光 | 温故知新 · 与时俱进 | 睡眠巩固 · 再巩固 | 收工沉淀，新知覆盖旧见 |

## 核心：记忆引擎

### 1 · 自研轻量级图数据库引擎

内核是一套**我们自己设计和实现的轻量级图数据库引擎**，专为智能体记忆而生：嵌入式、单文件、不依赖任何外部服务，数据完全留在你的机器上。

- **命题级知识图。** 节点是命题，边是有类型的关系（支撑、细化、推翻……）。模式刻意保持轻量：零本体启动，图随工作自然生长。
- **以智能体主动召回为主。** 召回由人格自己发起：先理解问题，再决定查什么，没查到就换个说法再查。被动注入只给轻量提示。
- **混合排序。** 每次查询都把三路信号融合为一个排序：词面匹配、本机语义向量，以及沿图边的**多跳扩散激活**。即使与查询没有一个字相同，相关知识也会一起浮现。路线上与 HippoRAG（NeurIPS 2024）同属一族。
- **冲突检出与仲裁。** 内置的体检会找出疑似矛盾、僵尸项目和过期结论；裁决之后，输的一方被推翻，来龙去脉完整保留。
- **代码锚点。** 关于代码的命题挂着 `路径:行号`，核对一次只需读一行。
- **原生多语言。** 一个节点可以同时有多种语言的译文，检索时每种语言都参与打分，显示时按语言回落。
- **完整修订史。** 每次写入都是只追加的修订记录，任何内容都不会被悄悄覆盖。

<p align="center"><img src="assets/recall.svg" alt="混合召回" width="100%"></p>

### 2 · 引擎强制的记忆治理

多数智能体记忆系统是「请」模型去记。aibutler 在工具调用这一层**强制**执行：

- **先存。** 新的决定、事实、纠正，先落库再回话。
- **先查后办。** 执行特定动作之前，运行时要求人格先查阅自己的记忆。
- **命题必须是命题。** 写入时检查形状：可被证伪、挂到它该在的位置、与已有记忆查重。
- **红线是硬过滤。** 标为红线的规矩由执行前钩子直接拒绝。
- **纠正即改写，重复即加固。** 纠正会替换旧规矩，而不是和它并存；改了的决定会把旧的标为已被取代。同一条规矩被纠正第二次，此后每次相关动作前都会摆到人格眼前；第三次就成为硬拦。你反复交代的同一类事，会被整理成速查卡请你确认。
- **动作钩子。** 每个人格自己维护一张映射：「要用这个工具了」对应「此刻你需要的那条记忆」。知识在动手的那一刻送达，而不是堆在越来越长的系统提示里。

### 3 · 持久身份与连续性

<p align="center"><img src="assets/continuity.svg" alt="会话会结束，人格不会" width="100%"></p>

- **身份跨越压缩。** 上下文快满时，人格在自然停顿点自我压缩，写下交接记录，在新会话里醒来，线程完整接上。
- **空闲期自我维护。** 保活、定时压缩、记忆体检、进程回收都在后台进行。
- **一台机器，多个人格。** 每个人格有独立的身份、记忆和工具，人格之间可以直接互相请教。
- **可迁移。** 一个人格可以整体导出成一个文件，搬到另一台机器。

<p align="center"><img src="assets/lifecycle.svg" alt="记忆的生命周期" width="100%"></p>

## 评测：越用越少纠正

我们评测的是工作助手最要紧的事：随口交代的事，第二天还能不能办成对的动作、记成对的状态；教过的规矩，用得越久，越少要你纠正。

**人格成长评测（主看）**：模拟一家小贸易公司老板和秘书连续 20 个工作日的日常对话，每天收工沉淀、清空上下文。老板心里有 12 条做事规矩，只有 4 条会主动说出来，其余靠纠正才学得到；第 1、10、20 天各做同一套 6 件活，看首稿里有几处要改。每个模型 20 天连跑 3 遍，下表是 3 遍合计：

| 模型 | 首稿违规：第 1 → 10 → 20 天 | 学过的规矩又犯 | 改口后按新说法 |
|---|---|---|---|
| Claude Sonnet | 62.2% → 8.9% → **0%** | 7.3% | 21/21 |
| DeepSeek V4.1 Flash | 62.2% → 4.4% → **0%** | 9.6% | 21/21 |
| Claude Haiku | 68.9% → 6.7% → 6.7% | 18.8% | 20/21 |

第 1 天是空白助手的正常水平；到第 20 天，Sonnet 和 DeepSeek 三遍都不再需要纠正。又犯的 137 次逐次对照召回记录拆开看，只有 2 次是「记忆里有、却没查出来」，其余在「查到之后照做」和「当场存下、存对类型」——改进方向据此而定。

**一条规矩是怎么学会的**：以「称呼直接写『X总：』，不加『您好』」为例（DeepSeek 第 3 遍）。第 1 天首稿犯了，老板纠正一次，它记下一句；第 13、19 天又犯，不是忘了，而是「写了『赵总：』后面又跟一句『您好』」这种原来那句话没管到的写法。每次纠正，它都改写同一条记忆、把缝补上；到第 19 天，那条已写清「开头只有『X总：』这一行，前面什么都不放」，第 20 天 4 件活都照做了。

**工作助手六项（单点能力）**：分流、按时去查、守规矩、改口、分清定没定、项目进度，共 30 题，每题都隔一天再考，能由程序判的（提醒簿、待办簿）都由程序判。Haiku 90.0 · Sonnet 100 · DeepSeek 96.7。

**通用记忆评测（参考）**：不走专门的抽取管线，就是产品本身一句一轮讲给助手听。LoCoMo（第 1 段对话前 8 节、38 题）Haiku 69.3 · Sonnet 74.6 · DeepSeek 82.5；LongMemEval（oracle 版抽 60 题）Haiku 71.7 · Sonnet 86.7 · DeepSeek 85.0。只跑了部分题目，不能和别家报的全量分直接比。

## 功能一览

| 类别 | 功能 |
|---|---|
| 记忆 | 命题图存储 · 三路融合召回 · 冲突仲裁 · 被推翻的记忆不进日常召回 · 代码锚点 · 多语言节点 · 修订史 · 常驻规矩与红线 · 记忆窗口：搜索、关系图、单条详情和修改历史 · 手动改删记忆（人格先下线，执行前整库备份） |
| 人格 | 多人格并存 · 一句话创建人格 · 独立身份与记忆 · 自我压缩与交接 · 人格之间互相请教 · 整体导出导入 |
| MCP | 记忆 MCP：在本机 `127.0.0.1` 上开放，Cursor 等支持 MCP 的程序可以向人格提问、交代事情，或直接查它的记忆；按人格开通，一个人格一把密钥，写入一律经过人格本人 · 扩展工具：装在本机的 MCP 扩展在人格编辑面板「扩展」页勾选，也可以说一声让人格自己打开或关闭 |
| 推理 | 自带 agent 循环 · API key、Claude 订阅或 ChatGPT 订阅 · 每个人格自选模型、思考开关、上下文上限和用不用代理 · 登录或测试密钥失败时直接说原因和怎么办 · 按聪明程度选模型 · 后台帮手 · 可自加搜索引擎的联网搜索 · 真实上下文用量 |
| 工作流 | 按步骤执行并在对话里汇报进度的 SOP · 任务清单 · 给你的提醒或交给人格自己办的定时活 · 速查卡 · 动作钩子 · 后台自我维护 |
| 安全 | 授权三档、顶栏切换 · 删文件、远程写入、改数据库前出确认卡片 · 插件首次连新网站前先问 |
| 插件 | AI 自造插件 · 热装 · 沙箱原语 · 本机金库存密钥 · 外来插件验签 |
| 通道 | 桌面 · Telegram · 飞书 / Lark · 钉钉 · 企业微信 · Discord · Slack · LINE（经中继）· 智能体总线 · 本机 HTTP 接口 |
| 界面 | 对话里直接渲染表格、图表、流程图、公式、可点的表单控件 · 浅色与深色主题 · 侧栏收藏与常驻小工具 · 插件全屏多标签 · 语音输入 · 程序内下载新版并核对 SHA-256 |

## 插件开发

插件是一个 JSON 包：自带界面（`html` / `css` / `js`）、命令声明和本地状态。人格会自己写，你也可以手写。最小的完整示例是出厂自带的计数器：[`core/config/plugins/counter.json`](core/config/plugins/counter.json)。

```json
{
  "type": "ui",
  "id": "counter",
  "version": "1.0.1",
  "title": "计数器",
  "commands": {
    "say": { "primitive": "speak", "summary": "把当前计数念出来",
             "params": { "text": { "required": true } } }
  },
  "html": "…", "css": "…", "js": "…"
}
```

- **放哪里**：放进数据目录下的 `packages.local/`，一个插件一个 `.json`，立即热装，自己写的插件不用签名。
- **两种形态**：单屏小工具 `ui`，多步引导流程 `workflow`。
- **沙箱**：界面跑在沙箱里，没有 `require` / `fetch` / `eval` / `localStorage`，只有一个 `butlerUI` 对象（`onInit` · `onPush` · `call` · `setState` · `resize`）。
- **原语**：命令只能落在一组固定原语上：`speak` `save_file` `state` `message` `db` `mail` `ai_access` `web` `secret` `record` `pron` `asset` `bus`。
- **本地媒体**：图片、音频、视频放进数据目录下的 `plugin-assets/<包id>/`，或用 `asset` 原语的 `pick` 让用户自己选文件。`url` 交回一个地址，填进界面自己的 `<img>`、`<audio>`、`<video>` 就能显示和播放，大视频也能拖进度；插件拿不到文件路径，也读不到原始字节。
- **联网**：用 `web` 原语，包顶层写 `net` 域名白名单，名单外的主机在登记时就被拒绝；密钥用 `secret` 原语存进本机金库，插件拿不到原文。
- **和人格联动**：按钮可以把结构化结果送回人格；标注为 AI 可用的命令，人格可以直接调用。
- **分发**：从外部下发的插件必须先通过签名校验，见 `scripts/build-ui-package.js` 与 `scripts/sign-package.js`。

<p align="center"><img src="assets/plugins.svg" alt="应用市场模式 vs 智能体自造工具" width="100%"></p>

## 本机接口

在人格管理窗口里打开本机接口后，aibutler 只在 `127.0.0.1` 上监听（默认端口 8787）。脚本、定时器、监控告警，或者你自己的程序，发一个 POST 就能叫醒指定人格：

```bash
curl -X POST http://127.0.0.1:8787/v1/poke \
  -H 'Content-Type: application/json' \
  -d '{
    "persona": "研究员",
    "text": "CI 夜间构建失败，查一下原因并记下根因",
    "from": "ci-bot",
    "idempotency_key": "build-2041"
  }'
# → {"ok":true,"persona":"研究员","delivered":true}
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `persona` | 是 | 要叫醒的人格名 |
| `text` | 是 | 交给它的消息 |
| `from` | 否 | 来源标记，人格会看到是谁发来的 |
| `idempotency_key` | 否 | 同一个 key 重复投递只生效一次 |

投递后立即返回，人格在后台处理。

## 从源码构建

需要 Node.js 20、22 或 24，推荐 22（仓库带 `.nvmrc`）。Node 26 暂不支持：Electron 33 的安装脚本在 Node 26 下解压失败，`npm start` 会报 `Electron failed to install correctly`。可以用 [n](https://github.com/tj/n) 或 nvm 切换版本：

```bash
n 22        # 或 nvm use
```

```bash
git clone https://github.com/fantasyxxj/aibutler.git
cd aibutler
npm install
npm run build:agent-sdk   # 构建自带的推理层
npm start                 # 开发模式启动
```

打包：

```bash
npm run dist:mac         # → release/*.dmg（本机架构）
npm run dist:mac:intel   # → release/*-x64-intel.dmg
npm run dist:win         # → release/*.exe
```

语音输入用本机的 whisper.cpp。官方安装包已经内置；从源码构建时，macOS 上先 `brew install whisper-cpp`，Windows 上首次使用会自动下载。

## 配置与数据

- **模型与凭据**：在设置里配置，每个人格可以单独选模型、端点和 key。
- **数据目录**：所有记忆、人格、插件都在本机。
  - macOS：`~/Library/Application Support/butler`
  - Windows：`%APPDATA%\butler`
  - 开发模式：`~/.butler-dev`，可用环境变量 `BUTLER_DATA_DIR` 指到别处
  - 想搬到别的磁盘：设置 → 高级 → 数据位置 →「搬到别处…」
- **自写插件**：数据目录下的 `packages.local/`。

## 理论：命题级记忆

aibutler 建立在一套明确的长期智能体记忆理论之上。核心论点是：

> **长期运行的记忆系统，难点不在记住，而在如何对待已经记住的东西。**

记忆的基本单元是**命题**：一句原子化、上下文自足、可被证伪的结论，与 *Dense X Retrieval*（Chen et al., EMNLP 2024）对命题的判据一致。由此推出四项原则：

1. **先存后判。** 写入端不设价值过滤，只设客观的查重闸；「有没有用」的判断后移到读取端。
2. **提取强度低不等于没价值。** 依据 Bjork & Bjork 的新失用理论（1992），热度只用来排序，不用来删除。
3. **先分类冲突再裁决，事实优先。** 多数表面冲突是适用范围不同或时间演进；真冲突按证据层级裁决，**新的不一定对**。
4. **失效不删除。** 被推翻的记忆降权保留，并连到推翻它的那一条；来源模型与 W3C PROV-O 对齐。

召回机制有认知科学依据：图上联想召回用扩散激活（Collins & Loftus, 1975），用过的记忆得到强化则依据提取练习效应（Roediger & Karpicke, 2006）。

## 路线图

- 兼容更多模型
- 人格模板：拿来就能用的现成人格
- 插件市场：分享和安装别人做的插件
- 更细粒度的记忆导出与导入
- 更多通道接入

## 参与贡献

欢迎提 Issue 和 Pull Request。提交较大的改动前，请先开一个 Issue 讲清楚想法，我们一起对齐方向。

## 许可证

[Apache License 2.0](LICENSE)

## 致谢与参考文献

- Lewis, P. et al. *Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks.* NeurIPS 2020.
- Chen, T. et al. *Dense X Retrieval: What Retrieval Granularity Should We Use?* EMNLP 2024.
- Gutiérrez, B. J. et al. *HippoRAG: Neurobiologically Inspired Long-Term Memory for Large Language Models.* NeurIPS 2024.
- Collins, A. M. & Loftus, E. F. *A Spreading-Activation Theory of Semantic Processing.* Psychological Review, 1975.
- Bjork, R. A. & Bjork, E. L. *A New Theory of Disuse and an Old Theory of Stimulus Fluctuation.* 1992.
- Roediger, H. L. & Karpicke, J. D. *Test-Enhanced Learning.* Psychological Science, 2006.
- W3C. *PROV-O: The PROV Ontology.* W3C Recommendation, 2013.
- Tulving, E. *Episodic and Semantic Memory.* In *Organization of Memory*, 1972.
- Squire, L. R. *Memory Systems of the Brain: A Brief History and Current Perspective.* Neurobiology of Learning and Memory, 2004.
- Nader, K., Schafe, G. E. & LeDoux, J. E. *Fear Memories Require Protein Synthesis in the Amygdala for Reconsolidation after Retrieval.* Nature, 2000.
- Einstein, G. O. & McDaniel, M. A. *Normal Aging and Prospective Memory.* JEP: Learning, Memory, and Cognition, 1990.
- Koriat, A. *How Do We Know That We Know? The Accessibility Model of the Feeling of Knowing.* Psychological Review, 1993.
- Johnson, M. K., Hashtroudi, S. & Lindsay, D. S. *Source Monitoring.* Psychological Bulletin, 1993.
- McClelland, J. L., McNaughton, B. L. & O'Reilly, R. C. *Why There Are Complementary Learning Systems in the Hippocampus and Neocortex.* Psychological Review, 1995.
- Diekelmann, S. & Born, J. *The Memory Function of Sleep.* Nature Reviews Neuroscience, 2010.
- Anderson, J. R. & Schooler, L. J. *Reflections of the Environment in Memory.* Psychological Science, 1991.
- Wegner, D. M., Erber, R. & Raymond, P. *Transactive Memory in Close Relationships.* Journal of Personality and Social Psychology, 1991.
