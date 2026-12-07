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
  <strong>一个装进智能体的「认知插件」：按你定义的业务逻辑分析数据，不再靠猜。</strong>
</p>

<p align="center">
  <sub>业绩复盘 · 经营分析 · 异常排查 · 机会挖掘　|　不用懂数据库</sub>
</p>

<p align="center">
  <a href="#安装提示词"><strong>直接安装 →</strong></a>　·　<a href="#它能帮你做什么">它能帮你做什么</a>　·　<a href="#为什么结果可靠">为什么结果可靠</a>
</p>

## 它能帮你做什么

数据你不缺，缺的是一个听得懂业务、又不乱猜的分析助手。

用 OntoRaison，直接把问题问出来，智能体会按你理解的业务逻辑去分析：

- **业绩复盘**：哪个渠道、哪个品类没达标，缺口出在哪。
- **经营分析**：增长、转化、客单价、退款，都放进同一套业务逻辑里看。
- **异常排查**：数字为什么变了，问题可能出在哪个环节。
- **机会挖掘**：哪些信号值得跟进，下一步该看什么。

## 为什么结果可靠

我们已经靠它服务过真实客户、赚到了钱，但还是决定开源，就是想让更多做数据分析的人也能用上。

把数据直接丢给大模型，它会替你猜业务逻辑：销售额怎么算、一单算不算、算到哪个月。同一个问题，换个模型、换个问法，结论就可能不一样。

先看个真实案例。同一个库、同一句提问，区别只在有没有把业务逻辑固定下来——也就是后面要讲的「本体」。

**没有本体**（智能体自己猜，可能的结果：销售额取 `gmv`、按 `created_at` 归月、所有订单一起算）：

| 渠道 | 目标 | 销售额 | 达成率 | 是否达标 |
|---|---|---|---|---|
| 直播 | 120,000 | 145,001 | 1.21 | ✅ |
| 搜索 | 130,000 | 213,296 | 1.64 | ✅ |
| 社区团购 | 27,000 | 46,600 | 1.73 | ✅ |
| 私域 | 43,000 | 54,315 | 1.26 | ✅ |
| 内容社区 | 43,000 | 62,011 | 1.44 | ✅ |

**结论（错的）：五个渠道全部达标，复盘会没什么问题。**

**有本体**（固定为：有效订单的实付金额扣退款，按支付时间归月）：

| 渠道 | 目标 | 结算销售额 | 达成率 | 是否达标 |
|---|---|---|---|---|
| **直播** | 120,000 | **88,572** | **0.74** | ❌ **缺 31,428** |
| 搜索 | 130,000 | 152,583 | 1.17 | ✅ |
| 社区团购 | 27,000 | 29,500 | 1.09 | ✅ |
| 私域 | 43,000 | 45,587 | 1.06 | ✅ |
| 内容社区 | 43,000 | 48,073 | 1.12 | ✅ |

**结论（对的）：只有直播没达标，缺口来自美妆品类 10 月 16 日起整档断货。**

四个分歧点，是猜的还是定下来的，结果天差地别：

| 分歧点 | 没有本体（靠猜） | 有本体（固定） |
|---|---|---|
| 「销售额」是什么 | 猜成 `gmv`（下单毛额） | 有效订单的实付金额**扣退款** |
| 「一单」算不算 | 全部订单一起算 | 排除压测单、赠品单、未支付 / 已取消 / 已退款 |
| 归属哪个月 | 猜成 `created_at` | 按 `paid_at`（支付时间） |
| 客单价怎么来 | 对现成的均价列取平均 = 501 | 结算销售额 ÷ 有效订单数 = 697 |

业务逻辑一旦定清楚，换谁问、用什么模型、什么时候问，答案都一样：100% 不猜，结果可复现。想亲手跑出这组对照？[用练习数据走一遍 →](#上手体验第一次数据分析)

## 快速开始

### 安装提示词

把下面这段话发给你的 AI 助手，它会按仓库说明装好 OntoRaison 和配套技能（也可以[手动安装](docs/DEVELOPMENT.md)）：

```text
请帮我安装 OntoRaison 和配套技能。
https://github.com/QXZG-AIP/OntoRaison

请先阅读仓库根目录的 AGENTS.md，按说明安装。
装好后，请简短告诉我安装完成，并带我做一次数据分析体验：让我直接问一个业务问题，或提供数据；没有数据就用练习数据。
```

### 上手体验：第一次数据分析

在装好技能的智能体对话里直接问一个业务问题（比如「上个月哪个渠道没达标」），或者把数据交给它。入口技能会先问你数据在哪（业务系统 / Excel 或 CSV 文件 / 同事取数 / 还没有数据）；拿到数据后先算一版，并把这次用到的口径逐条列出来请你确认。确认后，它会把这些规则存成一份业务逻辑图（本体），发布并打开编辑器给你看。之后还会用你的业务场景带一遍新建、修改和页面操作。

手头没有数据也能先走一遍：发送【带我做案例】，选【电商渠道复盘】，会用一份练习数据走同一套流程——上面那组「没有本体 / 有本体」的对照，你可以亲手在自己的对话里跑出来。

想自己动手时，可以从[案例简报](examples/ecom-channel-review/brief/brief.md)开始，做完再看[带参考答案的手把手走查](examples/ecom-channel-review/guide.md)。

### 四步上手你自己的数据

| 步骤 | 演示与练习 |
| :--- | :--- |
| **1. 安装 OntoRaison**<br>将[上方提示词](#安装提示词)发给 AI 助手，或按[指引手动安装](docs/DEVELOPMENT.md)。 | [<img src="Assets/demo-install.gif" alt="使用 README 提示词安装 OntoRaison 和配套技能" width="480" />](Assets/demo-install.gif) |
| **2. 把业务规则存成业务逻辑图（本体）**<br>用 `/aol` 描述业务问题和数据位置，先看一版结果、核对口径，再存成业务逻辑图（本体）。不知道本体是什么？[先看这一节](#本体到底解决什么问题)。 | [<img src="Assets/demo-ontology.gif" alt="观看在编辑器中校验并发布产线本体的演示" width="480" />](Assets/demo-ontology.gif) |
| **3. 连接数据源**<br>有数据库就在编辑器的「数据源」中保存连接，再选择「测试连接」；只有 Excel / CSV 文件时，直接把文件交给智能体分析。还没有数据库？[案例向导](#上手体验第一次数据分析)会准备一份只读练习库。 | [<img src="Assets/demo-datasource.gif" alt="观看添加示例数据源并测试连接的演示" width="480" />](Assets/demo-datasource.gif) |
| **4. 开始分析**<br>用 `/aol` 提出业务问题，智能体会按业务逻辑图（本体）里定义的口径分析数据。 | [**体验电商渠道复盘 →**](#上手体验第一次数据分析) |

### 桌宠 Raison

<img src="Assets/raison-preview.png" alt="Raison 的雾银椭圆外壳和青色机器人面屏" width="180" />

在 Windows 或 macOS 上安装 OntoRaison 时，安装器会将 Raison 导入 OpenPets，并打开可拖动的透明面屏。已有 OpenPets 会被复用。服务器或只需技能的环境可在安装时加 `--no-pet`。

在线待机时，Raison 先显示表情 5 秒，再显示「同步器就绪」2 秒，循环交替。Agent 使用本体时，面屏逐个显示选定的词，保留最近的上下文。关系定义给出两端时，面屏会把它们连成一条带名称的箭头。本轮展示结束后短暂显示「认知已同步」。连接中断时持续显示「已断开连接」。右键面屏，打开「尺寸」可选大、中、小，默认为大。Raison 会记住上次选择。选择「关闭 Raison」或运行 `npm run pet:disable` 可关闭桌宠。

## 为什么是本体

到这里你已经能上手了。下面说说 OntoRaison 的底层设计：这些业务逻辑（下文叫「口径」）为什么该固定成一份本体，而不是写进提示词就行。

### 本体到底解决什么问题

本体要解决的不是「智能体够不够聪明」，而是把口径固定下来：同一句业务问题，谁来问、用哪个模型、什么时候问，都按同一套口径得到同一个答案。

要注意，这些口径要用的列名就摆在表里，智能体这一次很可能就猜对了。真正的麻烦不在「这次对不对」，而在挑哪一列、按哪个时间、怎么算客单价本来就没有唯一答案。

### 为什么不是「把口径写进提示词」就行

把上面那张表直接写进提示词，这一次的答案确实会变对，但下面这几件事它管不了：

- **只对这一次有效。** 提示词只是这轮对话里的临时约定：换个模型、换个人来问、第二天重开一轮，都得重新交代一遍，答案不可复现。
- **落不到正确的列上。** 用自然语言描述口径，没人能保证机器真的把它映射到对的表、列、时间字段和过滤条件。本体把口径写成**可执行**的结构——类→表、属性→列、关系→外键、指标→计算方式与维度、评判标准→分档规则，口径落在哪一列是确定的。
- **不能校验，也不能版本化。** 提示词写错了没人发现；本体可以用 `aol-validate` 校验，可以发布版本、可以评审，改了什么一目了然。
- **不能沉淀，也不能复用。** 提示词绑在某个人的某次对话里；本体是团队资产——案例里 7 个场景问题共用一个本体，新问题不用重新交代口径，新人打开就能看懂整个业务。

这也正是 OntoRaison 整套流程的落点：口径不是一次性的提示词，而是要被固定、校验、复用的业务资产。

### OntoRaison 的理念

- **懂业务的人，最该用得上数据。** 不用再导表、拼 Excel、等排期；你懂业务，就能直接从数据里拿到洞察。
- **业务知识，值得沉淀。** 本体是业务逻辑的数字化投影，也是企业最值钱的资产之一。组织想走向 AI 原生，靠的就是这层能被智能体读懂的感知层；新人也能借它快速熟悉业务。
- **本体是「长」出来的，不是「造」出来的。** 不求一次做全，跟着真实需求逐轮梳理，够用就好。
- **共建，才能共享。** 本体不是一个人的事，全公司一起建、一起用。

**商业版：** 提供在线本体共享与版本管理、更准确的检索查询、企业级本体存储，以及更精确的智能化本体构建和更新服务。详情请访问 [qxzg-ai.com](https://qxzg-ai.com)。

<p align="center">
  <img src="Assets/edition-comparison.svg" alt="电商案例：本体定义买家、订单和商品的关系，业务事实实例化为张三、具体订单和蓝牙耳机" width="720" />
</p>

## 技术一览

OntoRaison 把业务规则和数据接起来，让智能体的分析更贴近实际业务：

- **梳理业务框架：** 把业务概念、指标、实体和关系整理成智能体能读的结构。
- **智能辅助构建：** 用基础智能化能力帮你起草和编辑这份业务结构。
- **基于业务语境分析：** 覆盖大多数小型本体场景的数据分析。
- **开放源码：** 可以读源码、按需二次开发。

<p align="center">
  <img src="Assets/ontology_semantic_architecture.svg" alt="OntoRaison 本体层与语义层架构总览" width="960" />
</p>

- [浏览 OntoRaison 源码](https://github.com/QXZG-AIP/OntoRaison)
- [查看版本与下载](https://github.com/QXZG-AIP/OntoRaison/releases)
- [提交问题或需求](https://github.com/QXZG-AIP/OntoRaison/issues)

## 思想：AOL 语言

我们不只是做了个工具，还定义了本体应该长什么样——**AOL（Agent Native Ontology Language）**。

AOL 把业务的概念、属性、关系、指标和评判标准写成智能体可读、可校验、可版本化的结构：类→表、属性→列、关系→外键、指标→计算方式与维度、评判标准→分档规则。它让「业务口径」从一段自然语言，变成一份机器能确定性执行的契约。

开源版完整开放了 AOL 的定义，供大家参考、使用与二次开发。

## 开发与社区

开发者文档（架构、安装、部署与二次开发）：[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)。

参与贡献与开源规范：

- [贡献指南](CONTRIBUTING.md) · [行为准则](CODE_OF_CONDUCT.md) · [安全报告](SECURITY.md)
- [开源发布自检清单](docs/OPEN_SOURCE.md) · [依赖许可证审计](docs/DEPENDENCY_LICENSES.md)
- 版本记录：[CHANGELOG.md](CHANGELOG.md)

### 微信群

使用微信扫描下方二维码加入 OntoRaison 交流群。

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

## License

OntoRaison 开源版基于 [Apache License 2.0](LICENSE) 发布。

基于本项目进行二次开发或再分发时，请保留 [NOTICE](NOTICE) 文件，并在文档、关于页面或其他显著位置注明来源为 OntoRaison 项目，并附上项目地址 [https://github.com/QXZG-AIP/OntoRaison](https://github.com/QXZG-AIP/OntoRaison)。
