<!--
  OntoRaison README（中文，默认版本）
  英文版本：README.en.md —— 每次修改请同步更新两份文件。
-->

<h1 align="center">
  <a href="https://github.com/QXZG-AIP/OntoRaison">
    <img src="Assets/readme-title.svg" alt="RAISON" width="222" height="60" />
  </a>
</h1>

<!-- 徽章区：stars / 最近提交 / 许可证 / 支持平台 -->
<p align="center">
  <a href="https://github.com/QXZG-AIP/OntoRaison"><img src="https://img.shields.io/github/stars/QXZG-AIP/OntoRaison?style=flat&label=%E2%98%85&color=08C" alt="GitHub stars" /></a>
  <a href="https://github.com/QXZG-AIP/OntoRaison/commits"><img src="https://img.shields.io/github/last-commit/QXZG-AIP/OntoRaison?style=flat&label=last%20commit&color=08C" alt="Last commit" /></a>
  <img src="https://img.shields.io/badge/license-Apache%202.0-08C?style=flat" alt="License: Apache-2.0" />
  <img src="https://img.shields.io/badge/macOS%20%7C%20Windows%20%7C%20Linux-4493F8?style=flat-square" alt="Supported platforms: macOS, Windows, and Linux" />
</p>

<!-- 多语言入口：默认中文 README.md，英文 README.en.md -->
<p align="center">
  <sub><a href="README.md">中文</a> · <a href="README.en.md">English</a></sub>
</p>

<p align="center">
  <strong>让 AI Agent 长出业务大脑。</strong>
</p>

<p align="center">
  <sub>从真实业务需求出发，让 AI 理解业务、沉淀知识、持续复用。</sub>
</p>

<p align="center">
  <a href="#快速体验"><strong>快速开始（安装）→</strong></a>　·　<a href="#它能帮你做什么">它能帮你做什么</a>　·　<a href="#为什么-ai-需要业务认知">为什么 AI 需要业务认知</a>
</p>

## 它能帮你做什么

你可以用它：

- 让 Agent 理解自己的业务规则和业务流程。
- 让业务人员用自然语言逐步定义业务知识。
- 让 AI 在解决问题中发现、构建、验证业务知识。
- 让确认过的业务知识在不同任务和 Agent 之间复用。
- 让业务知识持续积累，而不是每次从零开始。

这些能力落在真实的业务需求上：

| 业务需求 | 具体应用 |
| :--- | :--- |
| **业务分析** | 经营分析、业绩复盘、异常排查、机会挖掘 |
| **业务决策** | 业务规则判断、方案评估、辅助决策 |
| **业务自动化** | 让 Agent 理解业务流程，执行具体任务 |
| **业务应用开发** | 基于业务知识生成分析工具、业务逻辑和应用 |
| **知识沉淀** | 将隐性业务经验转化为可复用的知识资产 |

> 业务分析（经营分析、业绩复盘）已有完整可运行案例；业务决策、自动化、应用开发为推进中的方向，以实际实现为准。

### 有点抽象？

把下面这段话发给你的智能体，它会举例说明 RAISON 能帮上什么，不用先安装。

```text
请按这份指引，结合我们做过的事，说说 RAISON 能帮我什么。
https://raw.githubusercontent.com/QXZG-AIP/OntoRaison/HEAD/docs/explain-raison.md
```

## 快速体验

从一个真实业务问题开始，三步：

1. **安装**——把提示词发给 AI 助手，无需命令行。
2. **提出业务问题**——告诉 Agent 想解决什么，或直接给数据。
3. **获得结果并沉淀知识**——Agent 按需理解业务、完成任务，并沉淀确认过的知识。

### 安装

**方式一：提示词安装（推荐，无需懂命令行）**

把下面这段话发给 AI 助手，它会装好 OntoRaison 和配套技能：

```text
请帮我安装 OntoRaison 和配套技能。
https://github.com/QXZG-AIP/OntoRaison
（GitHub 克隆慢或失败时，用 Gitee 镜像：https://gitee.com/QXZG-AIP/onto-raison/）

请先阅读仓库根目录的 AGENTS.md，按说明安装。
装好后，请简短告诉我安装完成，并带我从一个真实业务问题开始：让我直接提出业务问题或提供数据；没有数据就用练习数据。
```

**方式二：手动安装**

按 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) 说明安装。

**方式三：项目级安装（在单个项目里用）**

大部分时候你在某个业务项目里和智能体协作，这时不用全局安装：

```text
请在本项目里安装 OntoRaison（项目级，不要全局安装）：
1. 克隆 https://github.com/QXZG-AIP/OntoRaison（GitHub 慢或失败时，用 Gitee 镜像：https://gitee.com/QXZG-AIP/onto-raison/）
2. 读仓库 AGENTS.md 的「智能体自己要做什么」，用 --project 把 aol 技能装进当前项目
3. 装好后直接问我一个业务问题，带我从一个真实业务问题开始
```

只在项目内写入技能目录、本地指针和数据目录，不碰全局配置；支持 Claude Code、Codex、Cursor、Gemini CLI、Copilot、pi 等，详见 [docs/project-init.md](docs/project-init.md)。

**升级到最新版本**

对话里说「升级到最新版」或「检查更新」即可，`aol` 会拉取最新 `main` 并重新安装；升级前备份业务数据库，失败自动回退。只在主动要求时升级。

### 上手体验：第一个业务问题

装好后，提出一个真实业务需求，例如：

- 分析为什么本月销售额下降。
- 帮我理解公司的订单处理流程。
- 判断哪些客户需要重点跟进。

Agent 会先理解你的业务目标和角色，再识别所需业务知识，按需询问规则、发现数据，完成任务后沉淀确认过的知识供复用。

**没有数据库，也可以先从业务知识和流程开始；有数据库，再逐步连接数据。**

没有数据也能走一遍：发送【带我做案例】，选【电商渠道复盘】，用练习数据跑同一套流程。

想自己动手，从[案例简报](examples/ecom-channel-review/brief/brief.md)开始，做完对照[带参考答案的手把手走查](examples/ecom-channel-review/guide.md)。

### 四步上手

| 步骤 | 演示与练习 |
| :--- | :--- |
| **1. 安装 OntoRaison**<br>将[上方提示词](#安装)发给 AI 助手，或[手动安装](docs/DEVELOPMENT.md)。 | [<img src="Assets/demo-install.gif" alt="使用 README 提示词安装 OntoRaison 和配套技能" width="480" />](Assets/demo-install.gif) |
| **2. 沉淀业务知识为业务逻辑图（本体）**<br>用大白话描述业务问题和数据位置，核对口径后存成业务逻辑图（本体）。不知道本体？[先看这一节](#为什么-ai-需要业务认知)。 | [<img src="Assets/demo-ontology.gif" alt="观看在编辑器中校验并保存产线本体的演示" width="480" />](Assets/demo-ontology.gif) |
| **3. 连接数据源**<br>有数据库就在「数据源」里保存连接并「测试连接」；只有 Excel / CSV 就直接交给智能体。没数据库？[案例向导](#上手体验第一个业务问题)会准备只读练习库。 | [<img src="Assets/demo-datasource.gif" alt="观看添加示例数据源并测试连接的演示" width="480" />](Assets/demo-datasource.gif) |
| **4. 开始解决业务问题**<br>直接提问，智能体按业务逻辑图（本体）口径分析；也可用命令：Claude Code 打 `/aol`，pi 打 `/skill:aol`。 | [**体验电商渠道复盘 →**](#上手体验第一个业务问题) |

## 为什么 AI 需要业务认知

AI 不仅要知道数据在哪，还要知道数据背后的业务含义：

- 什么是有效订单？
- 什么情况算完成交付？
- 退款归属哪个业务期间？
- 哪些异常需要升级？
- 什么情况下指标才有业务意义？

这些不是字段映射，而是业务知识。

以数据分析为例：同一句问题，数据库往往有好几种「算得通」的答案——销售额取哪个字段、哪些订单算数、按哪个时间归月，这些规则没写进库，直接问大模型只能靠猜，猜错就是一张漂亮但错误的报表。

OntoRaison 的做法是把「怎么算」固定成本体，之后每次分析按同一套逻辑取数，谁问、用什么模型、什么时候问，答案都一样。

想看「猜」和「定」差多少？[第一个业务问题](#上手体验第一个业务问题)里有真实对照：同一个库、同一句提问，两者结论正好相反。

### 为什么业务知识不能只存在于对话里

- 今天告诉 Agent 的规则，明天换个 Agent 还得重讲。
- 不同人对同一业务问题的理解可能不一致。
- 业务规则变了，旧分析和应用可能还在用旧规则。

这些知识需要机器能理解、执行、验证、修改、复用的结构化载体——这就是本体。

OntoRaison 用 **AOL（Agent Native Ontology Language）** 把业务概念、属性、关系、指标、规则表达为 Agent 可理解执行的结构：类→表、属性→列、关系→外键、指标→计算方式与维度、评判标准→分档规则。

于是你先理解了「知识要沉淀」的问题，才认识本体，而不是被迫先学一套技术。

## OntoRaison 如何工作

核心机制是渐进式业务认知（Progressive Business Cognition）：

1. **业务需求驱动**——从真实业务问题开始，而非完整数据字典或治理清单。
2. **AI 按需理解**——Agent 识别任务所需业务知识，边做边问。
3. **知识构建**——把业务规则、口径、流程结构化表达。
4. **验证**——懂业务的人逐项确认，AI 结构化、人来判断。
5. **沉淀**——确认的知识存为可编辑、可版本化的本体，成为团队资产。
6. **演化**——后续任务复用并随业务更新，而非每次从零开始。

## 核心理念

**业务驱动，而非治理驱动。** 从真实业务问题开始，不必先完成数据治理和本体建设。

**按需构建，而非一次建全。** AI 按任务逐步发现、构建知识，不必一开始建完整模型。

**业务人员参与，而非依赖专业建模。** 让懂业务的人用自然语言参与构建和确认，AI 负责结构化，降低对专业数据治理和本体工程人员的依赖。

**持续沉淀，而非一次性使用。** 验证过的知识可保存、编辑、版本化，跨任务和 Agent 复用。

更完整的理念：

- **懂业务的人，最该用得上数据。** 不用再导表、拼 Excel、等排期；你懂业务，就能直接拿到洞察。
- **业务知识，值得沉淀。** 本体是业务逻辑的数字化投影，是企业最值钱的资产之一；走向 AI 原生靠的就是这层智能体能读懂的感知层，新人也能借它快速熟悉业务。
- **本体是「长」出来的，不是「造」出来的。** 不求一次做全，跟着真实需求逐轮梳理，够用就好。
- **共建，才能共享。** 本体不是一个人的事，全公司一起建、一起用。

## 技术架构

OntoRaison 把业务规则和数据接起来，让智能体更贴近实际业务：

- **梳理业务框架：** 把业务概念、指标、实体、关系整理成智能体能读的结构。
- **智能辅助构建：** 用基础智能化能力起草、编辑业务结构。
- **基于业务语境分析：** 覆盖多数小型本体场景的数据分析。
- **开放源码：** 可读源码、按需二次开发。

<p align="center">
  <img src="Assets/ontology_semantic_architecture.svg" alt="OntoRaison 本体层与语义层架构总览" width="960" />
</p>

- [浏览 OntoRaison 源码](https://github.com/QXZG-AIP/OntoRaison)
- [查看版本与下载](https://github.com/QXZG-AIP/OntoRaison/releases)
- [提交问题或需求](https://github.com/QXZG-AIP/OntoRaison/issues)

### AOL 语言

我们不只是做了个工具，还定义了本体应该长什么样——**AOL（Agent Native Ontology Language）**。

AOL 把业务的概念、属性、关系、指标、评判标准写成智能体可读、可校验、可版本化的结构：类→表、属性→列、关系→外键、指标→计算方式与维度、评判标准→分档规则。它让「业务口径」从自然语言变成机器能确定性执行的契约。

开源版完整开放 AOL 定义，供参考、使用与二次开发。

## 真实案例与解决方案

### 电商渠道复盘（自带案例）

一份完整案例，覆盖「提出问题 → 理解业务 → 连接数据 → 沉淀本体 → 复用」全流程：

- [案例简报](examples/ecom-channel-review/brief/brief.md)：理解业务背景和问题。
- [带参考答案的手把手走查](examples/ecom-channel-review/guide.md)：跟着做完并对照。

### 一起探索 AI 解决方案

我们希望分享的不只是代码，更是真实业务问题及解决方案：

- 分享真问题，以及 Agent 如何理解和处理。
- 分享可复用的业务本体和 AOL 示例。
- 共同探索如何降低 AI 应用里的数据和知识治理成本。

电商从业者可贡献业务本体，运营可分享 Agent 应用，业务人员可分享自己的规则和问题——OntoRaison 不只是代码生态，也是业务知识与解决方案生态。

## 开发者与社区

开发者文档（架构、安装、部署与二次开发）：[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)。

参与贡献与开源规范：

- [贡献指南](CONTRIBUTING.md) · [行为准则](CODE_OF_CONDUCT.md) · [安全报告](SECURITY.md)
- [开源发布自检清单](docs/OPEN_SOURCE.md) · [依赖许可证审计](docs/DEPENDENCY_LICENSES.md)
- 版本记录：[CHANGELOG.md](CHANGELOG.md)

### 微信群

用微信扫下方二维码加入 OntoRaison 交流群。

<img src="./Assets/wechat-group-qr.png" alt="OntoRaison 微信交流群二维码" width="240" />

### 贡献者

<a href="https://github.com/QXZG-AIP/OntoRaison/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=QXZG-AIP/OntoRaison&anon=1" alt="OntoRaison 项目贡献者" />
</a>

### Star 增长

<p align="center">
  <a href="https://www.star-history.com/?repos=QXZG-AIP%2FOntoRaison&type=date&legend=top-left">
    <img src="https://api.star-history.com/chart?repos=QXZG-AIP/OntoRaison&type=date&legend=top-left" alt="OntoRaison 项目的 GitHub Star 增长曲线" width="880" />
  </a>
</p>

## 商业版本与 License

**商业版：** 提供在线本体共享与版本管理、更准的检索、企业级存储，以及更精确的智能化本体构建与更新。详情见 [qxzg-ai.com](https://qxzg-ai.com)。

<p align="center">
  <img src="Assets/edition-comparison.svg" alt="电商案例：本体定义买家、订单和商品的关系，业务事实实例化为张三、具体订单和蓝牙耳机" width="720" />
</p>

OntoRaison 开源版基于 [Apache License 2.0](LICENSE) 发布。

二次开发或再分发时，请保留 [NOTICE](NOTICE) 文件，并在文档、关于页或显著位置注明来源为 OntoRaison 项目，附上 [https://github.com/QXZG-AIP/OntoRaison](https://github.com/QXZG-AIP/OntoRaison)。
