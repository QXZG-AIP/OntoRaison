<!--
  OntoRaison README（中文，默认版本）
  英文版本：README.en.md —— 每次修改请同步更新两份文件。
-->

<h1 align="center">
  <a href="https://github.com/QXZG-AIP/OntoRaison">
    <img src="Assets/readme-title.svg" alt="RAISON" width="222" height="60" />
  </a>
</h1>

<!-- 徽章区：stars / 下载量 / 许可证 / 支持平台 -->
<p align="center">
  <a href="https://github.com/QXZG-AIP/OntoRaison"><img src="https://img.shields.io/github/stars/QXZG-AIP/OntoRaison?style=flat&label=%E2%98%85&color=08C" alt="GitHub stars" /></a>
  <a href="https://github.com/QXZG-AIP/OntoRaison/releases"><img src="https://img.shields.io/github/downloads/QXZG-AIP/OntoRaison/total?style=flat&color=08C" alt="Total downloads across all releases" /></a>
  <img src="https://img.shields.io/badge/license-Apache%202.0-08C?style=flat" alt="License: Apache-2.0" />
  <img src="https://img.shields.io/badge/macOS%20%7C%20Windows%20%7C%20Linux-4493F8?style=flat-square" alt="Supported platforms: macOS, Windows, and Linux" />
</p>

<!-- 多语言入口：默认中文 README.md，英文 README.en.md -->
<p align="center">
  <sub><a href="README.md">中文</a> · <a href="README.en.md">English</a></sub>
</p>

<p align="center">
  <strong>让懂业务的人，也能轻松用智能体分析数据。</strong>

  OntoRaison 为智能体提供理解业务逻辑与数据的业务框架，让智能体基于正确的业务语境提供更准确的数据分析。**本质上，这是在帮组织立一层「认知层」**：把业务共识固定下来，让智能体和人都读得懂同一套口径。这也是企业走向 AI 原生，要先打好的地基。熟悉业务即可上手，无需深入掌握数据分析或编程，也能借助智能体快速、简单地完成日常分析。开源版开放了我们定义的 AOL（Agent Native Ontology Language）定义，供大家参考、使用与二次开发。
</p>

<p align="center">
  <strong>开源版</strong> · <strong>本体构建与编辑</strong> · <strong>支持源码二次开发</strong>
</p>

## 使用步骤

<table width="100%">
  <tr><th width="60%">步骤</th><th width="40%">操作视频</th></tr>
  <tr>
    <td width="60%" valign="middle">
      <strong>1. 安装 OntoRaison</strong>
      <p>将下方的<a href="#安装提示词">安装提示词</a>发给 AI 助手。</p>
      <p>手动安装见 <a href="docs/DEVELOPMENT.md">开发者文档</a>。</p>
    </td>
    <td width="40%" align="center" valign="middle"><a href="Assets/demo-install.gif"><img src="Assets/demo-install.gif" alt="在 WorkBuddy 中使用 README 提示词安装 OntoRaison 和配套技能" width="220" /></a></td>
  </tr>
  <tr>
    <td width="60%" valign="middle">
      <strong>2. 建立本体</strong>
      <p>用 <code>/aol-creator</code> 描述业务并生成草稿，在编辑器中校验后发布。</p>
    </td>
    <td width="40%" align="center" valign="middle"><a href="Assets/demo-ontology.gif"><img src="Assets/demo-ontology.gif" alt="在编辑器中校验并发布产线本体" width="220" /></a></td>
  </tr>
  <tr>
    <td width="60%" valign="middle">
      <strong>3. 连接数据源</strong>
      <p>在编辑器中打开「数据源」，添加数据库连接并保存，再选择「测试连接」。</p>
    </td>
    <td width="40%" align="center" valign="middle"><a href="Assets/demo-datasource.gif"><img src="Assets/demo-datasource.gif" alt="添加 SQLite 示例数据源并测试连接" width="220" /></a></td>
  </tr>
  <tr>
    <td width="60%" valign="middle">
      <strong>4. 开始使用</strong>
      <p>用 <code>/aol-analyzer</code> 提出业务问题，智能体会按本体定义的口径分析数据。</p>
    </td>
    <td width="40%" valign="middle"></td>
  </tr>
</table>

### 安装提示词

```text
请帮我安装 OntoRaison 和配套技能。
https://github.com/QXZG-AIP/OntoRaison

请先阅读仓库根目录的 AGENTS.md，按说明安装。装好后，请先推荐我跟着案例走一遍，告诉我在新对话里发送【带我做案例】。
```

## 开源版能做什么

面向日常业务问题、指标解读和小型数据分析场景，OntoRaison 帮助智能体结合业务人员熟悉的规则与数据来理解问题，让分析更容易上手、更贴近实际业务。

- **梳理业务框架：** 将业务概念、指标、实体和关系整理为智能体可使用的业务结构。
- **智能辅助构建：** 使用基础智能化能力辅助业务框架的构建与编辑。
- **基于业务语境分析：** 支持大多数小型本体场景的数据分析。
- **开放源码：** 可基于源代码进行二次开发，按需扩展。

<p align="center">
  <img src="Assets/ontology_semantic_architecture.svg" alt="OntoRaison 本体层与语义层架构总览" width="960" />
</p>

- [浏览 OntoRaison 源码](https://github.com/QXZG-AIP/OntoRaison)
- [查看版本与下载](https://github.com/QXZG-AIP/OntoRaison/releases)
- [提交问题或需求](https://github.com/QXZG-AIP/OntoRaison/issues)

## 上手体验：电商渠道复盘案例

在装好技能的智能体对话里说【带我做案例】，再选【电商渠道复盘】。向导会准备本地平台和只读 SQLite 练习库，先直接查订单回答一组复盘问题。接着你可以看公司怎么算业绩、打开工作区里的本体，再按同一组问题重算。看完对照，你可以沿商品、订单和渠道之间的关系自由探索数据，并且始终不偏离你在本体中定义好的业务口径。

已有 SQLite 文件时，在本体编辑器的「数据源」里选择 SQLite，并填写 API 服务端 `data/datasources` 目录中的文件路径。

想自己动手时，可以从[案例简报](examples/ecom-channel-review/brief/brief.md)开始，做完再看[带参考答案的手把手指南](examples/ecom-channel-review/guide.md)。

### 有本体、没本体，差在哪

同一个库、同一句提问，口径没被固定，结论就完全相反。

**没有本体**（智能体自己猜口径：销售额取 `gmv`、按 `created_at` 归月、所有订单一起算）：

| 渠道 | 目标 | 销售额 | 达成率 | 是否达标 |
|---|---|---|---|---|
| 直播 | 120,000 | 145,001 | 1.21 | ✅ |
| 搜索 | 130,000 | 213,296 | 1.64 | ✅ |
| 社区团购 | 27,000 | 46,600 | 1.73 | ✅ |
| 私域 | 43,000 | 54,315 | 1.26 | ✅ |
| 内容社区 | 43,000 | 62,011 | 1.44 | ✅ |

**结论（错的）：五个渠道全部达标，复盘会没什么问题。**

**有本体**（口径固定为：有效订单的实付金额扣退款，按支付时间归月）：

| 渠道 | 目标 | 结算销售额 | 达成率 | 是否达标 |
|---|---|---|---|---|
| **直播** | 120,000 | **88,572** | **0.74** | ❌ **缺 31,428** |
| 搜索 | 130,000 | 152,583 | 1.17 | ✅ |
| 社区团购 | 27,000 | 29,500 | 1.09 | ✅ |
| 私域 | 43,000 | 45,587 | 1.06 | ✅ |
| 内容社区 | 43,000 | 48,073 | 1.12 | ✅ |

**结论（对的）：只有直播没达标，缺口来自美妆品类 10 月 16 日起整档断货。**

四个分歧点，是猜还是被固定，结果天差地别：

| 分歧点 | 没有本体（靠猜） | 有本体（固定口径） |
|---|---|---|
| 「销售额」是什么 | 猜成 `gmv`（下单毛额） | 有效订单的实付金额**扣退款** |
| 「一单」算不算 | 全部订单一起算 | 排除压测单、赠品单、未支付 / 已取消 / 已退款 |
| 归属哪个月 | 猜成 `created_at` | 按 `paid_at`（支付时间） |
| 客单价怎么来 | 对现成的均价列取平均 = 501 | 结算销售额 ÷ 有效订单数 = 697 |

### 本体到底解决什么问题

本体不是「让智能体变聪明」，而是**把口径固定下来**：同一句业务问题，无论谁问、用哪个模型、什么时候问，都按同一套口径得到同一个答案。

要注意的是，**这些口径用的列名就摆在表里，智能体很可能这次就猜对了**。问题不在「这一次对不对」，而在于挑哪一列、按哪个时间、怎么算客单价**没有唯一答案**——换个模型或换个问法，结论可能就变了。

### 为什么不是「把口径写进提示词」就行

把上面那张口径表直接写进提示词，确实能让这一次的答案变对，但它解决不了这几件事：

- **只对这一次有效。** 提示词是这一轮对话里的临时约定：换个模型、换个人来问、第二天重新开一轮，都得重新交代一遍，答案不可复现。
- **无法保证落到正确的列上。** 用自然语言描述口径，没人能保证机器真的把它映射到正确的表、列、时间字段和过滤条件；本体把口径写成**可执行**的结构——类→表、属性→列、关系→外键、指标→计算方式与维度、评判标准→分档规则——口径落在哪一列是确定的。
- **不能校验、不能版本化。** 提示词写错了没人发现；本体可以用 `aol-validate` 校验，可以发布版本、可以评审，改了什么一目了然。
- **不能沉淀、不能复用。** 提示词绑在某个人的某次对话里；本体是团队资产——案例里 7 个场景问题共用一个本体，新问题不用重新交代口径，新人打开就能看懂整个业务。

这也正是 OntoRaison 整套流程的落点：**口径不是一次性的提示词，而是要被固定、校验、复用的业务资产。**

## OntoRaison 的理念

- **懂业务的人，最该用得上数据：** 不用再导表、拼 Excel、等排期——你懂业务，就能直接从数据里拿到洞察。
- **业务知识，值得沉淀：** 本体是业务在数字世界的投影，也是企业最值钱的资产——组织想 AI 原生，靠的就是这层能被智能体读懂的共识；新人借它就能快速看懂整个业务。
- **本体是“长”出来的，不是“造”出来的：** 不求一次做全，跟着真实需求逐轮梳理，够用就好。
- **共建，才能共享：** 本体不是一个人的事，全公司一起建、一起用。

<p align="center">
  <img src="Assets/edition-comparison.svg" alt="电商案例：本体定义买家、订单和商品的关系，业务事实实例化为张三、具体订单和蓝牙耳机" width="960" />
</p>

**商业版：** 提供在线本体共享与版本管理、更准确的检索查询、企业级本体存储，以及更精确的智能化本体构建和更新服务。详情请访问 [qxzg-ai.com](https://qxzg-ai.com)。

## 卸载 OntoRaison

把下面的提示词复制给你的 AI 助手，或按[卸载指引](docs/UNINSTALL.md)自行操作。

```text
请帮我卸载当前 AI 助手的用户级 OntoRaison 技能。
https://github.com/QXZG-AIP/OntoRaison

请找到原来的 OntoRaison 安装目录，按仓库中的 docs/UNINSTALL.md 执行卸载。
保留本地仓库、配置和本体数据，完成后告诉我卸载了哪些内容。
```

## 开发与社区

开发者文档（架构、安装、部署与二次开发）：[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)。

参与贡献与开源规范：

- [贡献指南](CONTRIBUTING.md) · [行为准则](CODE_OF_CONDUCT.md) · [安全报告](SECURITY.md)
- [开源发布自检清单](docs/OPEN_SOURCE.md) · [依赖许可证审计](docs/DEPENDENCY_LICENSES.md)
- 版本记录：[CHANGELOG.md](CHANGELOG.md)

### 贡献者

<a href="https://github.com/QXZG-AIP/OntoRaison/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=QXZG-AIP/OntoRaison" alt="OntoRaison 项目贡献者" />
</a>

### Star 增长

<p align="center">
  <img src="https://api.star-history.com/svg?repos=QXZG-AIP/OntoRaison&type=Date" alt="OntoRaison 项目的 GitHub Star 增长曲线" width="880" />
</p>

## License

OntoRaison 开源版基于 [Apache License 2.0](LICENSE) 发布。

基于本项目进行二次开发或再分发时，请保留 [NOTICE](NOTICE) 文件，并在文档、关于页面或其他显著位置注明来源为 OntoRaison 项目，并附上项目地址 [https://github.com/QXZG-AIP/OntoRaison](https://github.com/QXZG-AIP/OntoRaison)。
