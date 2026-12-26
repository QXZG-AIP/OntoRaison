<!--
  OntoRaison README (English).
  Chinese version: README.md (default) —— keep both files in sync on every change.
-->

<h1 align="center">
  <a href="https://github.com/QXZG-AIP/OntoRaison">
    <img src="Assets/readme-title.svg" alt="RAISON" width="222" height="60" />
  </a>
</h1>

<!-- Badges: stars / downloads / license / supported platforms -->
<p align="center">
  <a href="https://github.com/QXZG-AIP/OntoRaison"><img src="https://img.shields.io/github/stars/QXZG-AIP/OntoRaison?style=flat&label=%E2%98%85&color=08C" alt="GitHub stars" /></a>
  <a href="https://github.com/QXZG-AIP/OntoRaison/releases"><img src="https://img.shields.io/github/downloads/QXZG-AIP/OntoRaison/total?style=flat&color=08C" alt="Total downloads across all releases" /></a>
  <img src="https://img.shields.io/badge/license-Apache%202.0-08C?style=flat" alt="License: Apache-2.0" />
  <img src="https://img.shields.io/badge/macOS%20%7C%20Windows%20%7C%20Linux-4493F8?style=flat-square" alt="Supported platforms: macOS, Windows, and Linux" />
</p>

<!-- Language switcher: Chinese README.md is the default, English README.en.md is the alternative -->
<p align="center">
  <sub><a href="README.md">中文</a> · <a href="README.en.md">English</a></sub>
</p>

<p align="center">
  <strong>Let AI agents grow a business brain.</strong>
</p>

<p align="center">
  <sub>Start from real business needs: let AI understand your business, retain knowledge, and keep reusing it.</sub>
</p>

<p align="center">
  <a href="#quick-experience"><strong>Quick start (install) →</strong></a>　·　<a href="#what-it-helps-you-do">What it helps you do</a>　·　<a href="#why-ai-needs-business-cognition">Why AI needs business cognition</a>
</p>

## What it helps you do

You can use it to:

- Let agents understand your business rules and processes.
- Let business people define business knowledge step by step, in natural language.
- Let AI discover, build, and validate business knowledge as it solves problems.
- Reuse confirmed business knowledge across tasks and agents.
- Keep building up business knowledge instead of starting from scratch every time.

These capabilities map to real business needs:

| Business need | Concrete application |
| :--- | :--- |
| **Business analysis** | Operating analysis, performance reviews, anomaly hunting, opportunity discovery |
| **Business decisions** | Business-rule judgment, option evaluation, decision support |
| **Business automation** | Let agents understand business processes and carry out specific tasks |
| **Business app development** | Build analysis tools, business logic, and applications from business knowledge |
| **Knowledge retention** | Turn tacit business experience into reusable knowledge assets |

> Business analysis (operating analysis, performance reviews) already has complete, runnable cases; business decisions, automation, and app development are directions in progress—defer to what is actually implemented.

### A bit abstract?

Send this to your agent; it will show, with examples, where RAISON can help—no need to install first.

```text
Use this guide and our past work to explain what RAISON could help me do.
https://raw.githubusercontent.com/QXZG-AIP/OntoRaison/HEAD/docs/explain-raison.md
```

## Quick experience

Start from a real business problem—three steps:

1. **Install** — send a prompt to your AI assistant, no command line needed.
2. **Ask a business question** — tell the agent what to solve, or hand over data.
3. **Get results, retain knowledge** — the agent understands the business on demand, finishes the task, and retains the confirmed knowledge.

### Install

**Option 1: Install via prompt (recommended, no command line needed)**

Send the prompt below to your AI assistant; it will install OntoRaison and its agent skills:

```text
Please install OntoRaison and its agent skills.
https://github.com/QXZG-AIP/OntoRaison
(If cloning from GitHub is slow or fails, use the Gitee mirror: https://gitee.com/QXZG-AIP/onto-raison/)

Read AGENTS.md at the repository root first and follow the installation instructions.
After installation, briefly confirm it is done and take me through a first business problem: tell me to just ask a business question or provide data; use a practice dataset if there is none.
```

**Option 2: Install manually**

Follow the instructions in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

**Option 3: Project-level install (use it inside one specific project)**

You usually work with your agent inside one business project; skip the global install and send this:

```text
Please install OntoRaison into this project (project-level, not global):
1. Clone https://github.com/QXZG-AIP/OntoRaison (use the Gitee mirror https://gitee.com/QXZG-AIP/onto-raison/ if GitHub is slow)
2. Read the "智能体自己要做什么" section of AGENTS.md in the repo, and install the aol skill into the current project with --project
3. When done, ask me a business question and walk me through a first business problem
```

It only writes the skill folder, a local pointer, and the data directory inside the project—nothing global. Works with Claude Code, Codex, Cursor, Gemini CLI, Copilot, pi, and more—see [docs/project-init.md](docs/project-init.md).

**Upgrade to the latest version**

Just say "upgrade to the latest version" or "check for updates" in chat; `aol` fetches the latest `main` and reinstalls. It backs up the business database first and rolls back if installation fails. Upgrades run only when you ask.

### Try it: your first business problem

With the skills installed, raise a real business need—for example:

- Analyze why sales dropped this month.
- Help me understand our order-handling process.
- Figure out which customers need close follow-up.

The agent first understands your goal and role, identifies the knowledge needed, asks about rules and finds data as needed, finishes the task, then retains the confirmed knowledge for reuse.

**No database yet? You can still start from business knowledge and processes; when you have a database, connect to it step by step.**

No data? Say 【walk me through a case】, choose 【E-commerce channel review】, and the same flow runs on a practice dataset.

For a hands-on session, start with the [case brief](examples/ecom-channel-review/brief/brief.en.md), then check your work against the [walkthrough and reference answers](examples/ecom-channel-review/guide.en.md).

### Four steps

| Step | Demos and practice |
| :--- | :--- |
| **1. Install OntoRaison**<br>Send the [prompt above](#install) to your AI assistant, or [install manually](docs/DEVELOPMENT.md). | [<img src="Assets/demo-install.gif" alt="Installing OntoRaison and its agent skills using the README prompt" width="480" />](Assets/demo-install.gif) |
| **2. Retain business knowledge as a business logic map (ontology)**<br>Describe your business question and where the data is in plain words, check the definitions, then save them as a business logic map (ontology). Not sure what an ontology is? [Read this section](#why-ai-needs-business-cognition). | [<img src="Assets/demo-ontology.gif" alt="Watch how to validate and save a production-line ontology" width="480" />](Assets/demo-ontology.gif) |
| **3. Connect a data source**<br>With a database, save the connection in **Data sources** and select **Test connection**. With only Excel/CSV, hand the file to the agent. No database? [The case guide](#try-it-your-first-business-problem) sets up a read-only practice library. | [<img src="Assets/demo-datasource.gif" alt="Watch how to add and test the demo data connection" width="480" />](Assets/demo-datasource.gif) |
| **4. Start solving business problems**<br>Just ask, and the agent analyzes by the definitions in your business logic map (ontology). Or use a command: `/aol` on Claude Code, `/skill:aol` on pi. | [**Try the e-commerce case →**](#try-it-your-first-business-problem) |

## Why AI needs business cognition

AI needs to know not just where the data is, but what it means for the business:

- What counts as a valid order?
- When is a delivery complete?
- Which period does a refund belong to?
- Which anomalies need escalation?
- When does a metric have business meaning?

These aren't field mappings—they're business knowledge.

Take data analysis: for the same question a database often has several "correct-looking" answers—which column counts as sales, which orders qualify, which month a record belongs to. Those rules aren't written down, so an LLM asked directly can only guess—and a wrong guess becomes a polished but wrong report.

OntoRaison pins the "how to compute" rules into an ontology, so every later analysis pulls data by the same logic—same answer no matter who asks, on what model, or when.

Want to see "guessing" vs "pinning down"? [Your first business problem](#try-it-your-first-business-problem) has a real side-by-side: same database, same question—opposite conclusions.

### Why business knowledge can't live only in conversations

- **Rules you tell one agent today must be re-explained to another tomorrow.**
- **Different people may read the same business question differently.**
- **When rules change, old analyses and apps may still use the old rules.**

This knowledge needs a structured carrier machines can understand, execute, validate, revise, and reuse—the **ontology**.

OntoRaison uses **AOL (Agent Native Ontology Language)** to express business concepts, properties, relationships, metrics, and rules as a structure agents can understand and execute: class→table, property→column, relationship→foreign key, metric→computation and dimensions, standard→banding rules.

So you meet the ontology because you understand why knowledge needs retaining—not because you were forced to learn a technology first.

## How OntoRaison works

OntoRaison's core mechanism is **Progressive Business Cognition**:

1. **Driven by business needs** — start from a real business problem, not a complete data dictionary or governance checklist.
2. **AI understands on demand** — the agent identifies the knowledge the task needs, asking as it goes.
3. **Knowledge building** — express business rules, definitions, and processes in a structured form.
4. **Validation** — business people confirm each item; AI structures, humans judge.
5. **Retention** — confirmed knowledge is saved as an editable, versioned ontology—a team asset.
6. **Evolution** — later tasks reuse and update it as the business changes, instead of starting over.

## Core principles

**Business-driven, not governance-driven.** Start from a real business problem—no need to finish data governance and ontology building first.

**Built on demand, not all at once.** AI discovers and builds knowledge task by task—no need to build a full model upfront.

**Business people in the loop, not dependent on specialist modelers.** Business people build and confirm knowledge in natural language; AI handles the structuring—reducing reliance on dedicated data-governance and ontology engineers.

**Continually retained, not one-time use.** Validated knowledge can be saved, edited, and versioned, and reused across tasks and agents.

The fuller philosophy:

- **People who know the business should be the ones using the data.** No more exporting tables, wrestling with Excel, or waiting on the data team—you know the business, so you can pull insights directly.
- **Business knowledge deserves to be kept.** An ontology is your business logic projected into the digital world—one of your most valuable assets, and the layer that makes going AI-native possible. New hires can use it to learn the business fast.
- **An ontology is "grown", not "built".** Don't aim for everything at once; take one real need at a time and get just enough each round.
- **Only by building together can we share together.** An ontology is never one person's job—everyone builds it and uses it together.

## Technical architecture

OntoRaison connects business rules with data, so the agent stays closer to how the business actually works:

- **Shape business context:** Organize business concepts, metrics, entities, and relationships into a structure the agent can read.
- **Build with AI assistance:** Get basic AI help drafting and editing that structure.
- **Analyze in context:** Covers data analysis across most small-ontology scenarios.
- **Build on the source:** Read the source and extend it for your own needs.

<p align="center">
  <img src="Assets/ontology_semantic_architecture.en.svg" alt="OntoRaison ontology layer and semantic layer architecture" width="960" />
</p>

- [Browse the OntoRaison source](https://github.com/QXZG-AIP/OntoRaison)
- [View releases and downloads](https://github.com/QXZG-AIP/OntoRaison/releases)
- [Share feedback or report an issue](https://github.com/QXZG-AIP/OntoRaison/issues)

### The AOL language

We didn't just build a tool—we also defined what an ontology should look like: **AOL (Agent Native Ontology Language)**.

AOL writes a business's concepts, properties, relationships, metrics, and standards into a structure an agent can read, validate, and version: class→table, property→column, relationship→foreign key, metric→computation and dimensions, standard→banding rules. It turns "business definitions" from prose into a contract a machine can execute deterministically.

The open-source edition fully publishes the AOL definition for anyone to reference, use, and build on.

## Real-world cases and solutions

### E-commerce channel review (bundled case)

A complete real-world business-problem example covering the full flow of "raise a business question → understand the business → connect data → retain an ontology → reuse":

- [Case brief](examples/ecom-channel-review/brief/brief.en.md): understand the business context and the problem to solve.
- [Walkthrough and reference answers](examples/ecom-channel-review/guide.en.md): work through it and check your results.

### Explore AI solutions together

We want people to share not just code, but **real business problems and their solutions**:

- Share the real problem you hit, and how the agent understood and handled it.
- Share reusable business ontologies and AOL examples.
- Explore together how to lower the cost of data and knowledge governance in AI applications.

An e-commerce practitioner can contribute an e-commerce ontology, an operator can share an agent application, and a business person can share their own rules and real problems—OntoRaison's open-source ecosystem is not only a code ecosystem, but a business-knowledge and solutions ecosystem.

## Developers and community

Developer documentation (architecture, installation, deployment, and extending the source): [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

Contributing and open-source policy:

- [Contributing](CONTRIBUTING.en.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [Security](SECURITY.md)
- [Open-source readiness](docs/OPEN_SOURCE.en.md) · [Dependency licenses](docs/DEPENDENCY_LICENSES.md)
- [Changelog](CHANGELOG.md)

### WeChat Group

Scan the QR code below with WeChat to join the OntoRaison community group.

<img src="./Assets/wechat-group-qr.png" alt="QR code for the OntoRaison WeChat group" width="240" />

### Contributors

<a href="https://github.com/QXZG-AIP/OntoRaison/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=QXZG-AIP/OntoRaison&anon=1" alt="OntoRaison project contributors" />
</a>

### Star History

<p align="center">
  <a href="https://www.star-history.com/?repos=QXZG-AIP%2FOntoRaison&type=date&legend=top-left">
    <img src="https://api.star-history.com/chart?repos=QXZG-AIP/OntoRaison&type=date&legend=top-left" alt="GitHub star history for the OntoRaison project" width="880" />
  </a>
</p>

## Commercial edition and License

**Commercial edition:** Adds online ontology sharing and version management, more accurate retrieval, enterprise-scale storage, and more precise AI-assisted ontology creation and updates. Learn more at [qxzg-ai.com](https://qxzg-ai.com).

<p align="center">
  <img src="Assets/edition-comparison.en.svg" alt="E-commerce example: an ontology defines buyer, order, and product relationships; a business fact becomes linked instances of Alice, a specific order, and wireless earbuds" width="720" />
</p>

The OntoRaison open-source edition is released under the [Apache License 2.0](LICENSE).

If you build on or redistribute this project, please keep the [NOTICE](NOTICE) file and clearly credit the origin as the OntoRaison project, with a link to [https://github.com/QXZG-AIP/OntoRaison](https://github.com/QXZG-AIP/OntoRaison), in your documentation, an "About" page, or another prominent location.
