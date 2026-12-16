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
  <strong>A "cognitive plugin" for your agent: it analyzes your data by the business logic you define, and never has to guess.</strong>
</p>

<p align="center">
  <sub>Performance reviews · Business analysis · Anomaly hunting · Opportunity discovery　|　No database skills needed</sub>
</p>

<p align="center">
  <a href="#install"><strong>Install via prompt →</strong></a>　·　<a href="docs/DEVELOPMENT.md">Install manually</a>　·　<a href="#what-it-helps-you-do">What it helps you do</a>　·　<a href="#why-the-results-are-reliable">Why the results are reliable</a>
</p>

## What it helps you do

Ask your questions directly and the agent analyzes them by the business logic as you understand it—not by guessing:

- **Performance reviews:** which channel or category missed its target, and where the gap comes from.
- **Business analysis:** growth, conversion, average order value, refunds—all read through the same business logic.
- **Anomaly hunting:** why a number moved, and which step the problem is most likely in.
- **Opportunity discovery:** which signals are worth following up, and what to look at next.

### A bit abstract?

Send the prompt below to the agent you usually work with. It can pick a task you’ve done together and show where RAISON could help. You can ask before installing anything.

```text
Use this guide and our past work to explain what RAISON could help me do.
https://raw.githubusercontent.com/QXZG-AIP/OntoRaison/HEAD/docs/explain-raison.md
```

## Why the results are reliable

We've already used it to serve real customers and earn real revenue—but we still chose to open-source it, so more people doing data analysis can use it too.

For the same business question, a database often has several "correct-looking" answers: which column counts as sales, which orders qualify, which month a record belongs to. None of that is written down, so if you ask an LLM directly, it has to guess—and a wrong guess becomes a polished but wrong report.

OntoRaison's approach is simple: pin down these "how to compute" rules into an ontology before analyzing. From then on, every analysis pulls data by the same rules, so the answer is the same no matter who asks, on what model, or when.

Want to see how much "guessing" vs "pinning down" matters? [Your first data analysis](#try-it-your-first-data-analysis) includes a real side-by-side: same database, same question—and the two answers come to opposite conclusions.

## What makes OntoRaison different

- **Not explaining the database—focusing on the business.** It centers on business rules, definitions, and processes, so the agent analyzes data the way the business understands it, instead of walking the model through every field's "semantic meaning" the traditional way.
- **Not just for technical experts—people who know the business but not databases can use it too.** You don't need to learn ontology engineering, database knowledge, or SQL. Just work with the agent to gradually write down your business logic, and it can analyze the business, write reports, and make decisions.
- **Not a heavy platform, but a lower-barrier, open-source, lightweight solution.** Install it easily on any agent without a complex system. And it's open source, so more people can afford it and use it.

## Quick start

### Install

**Option 1: Install via prompt (recommended, no command line needed)**

Send the prompt below to your AI assistant. It will install OntoRaison and its agent skills by following the repo instructions:

```text
Please install OntoRaison and its agent skills.
https://github.com/QXZG-AIP/OntoRaison
(If cloning from GitHub is slow or fails, use the Gitee mirror: https://gitee.com/QXZG-AIP/onto-raison/)

Read AGENTS.md at the repository root first and follow the installation instructions.
After installation, briefly confirm it is done and take me through a first data analysis: tell me to just ask a business question or provide data; use a practice dataset if there is none.
```

**Option 2: Install manually**

Prefer to do it yourself? Follow the instructions in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

**Option 3: Project-level install (use it inside one specific project)**

Most of the time you work with your agent inside one business project. Skip the global install and send this to your AI assistant:

```text
Please install OntoRaison into this project (project-level, not global):
1. Clone https://github.com/QXZG-AIP/OntoRaison (use the Gitee mirror https://gitee.com/QXZG-AIP/onto-raison/ if GitHub is slow)
2. Read the "智能体自己要做什么" section of AGENTS.md in the repo, and install the aol skill into the current project with --project
3. When done, ask me a business question and walk me through a first data analysis
```

It only writes the skill folder, a machine-local pointer, and the project data directory inside the project (the platform database and datasource files live with the project, isolated from other projects); nothing global is touched. Project-level skill directories are supported for Claude Code, Codex, Cursor, Gemini CLI, Copilot, pi, and more—see [docs/project-init.md](docs/project-init.md).

**Upgrade to the latest version**

No command to remember: ask in the chat to upgrade or check for updates. The `aol` entry fetches the latest `main`, overwrites the checkout, and reinstalls dependencies, builds, and the skill pack; it backs up the business database first and restores the previous code commit if installation fails. Upgrades run only when you ask—there are no background update checks.

### Try it: your first data analysis

Ask a business question in an agent chat with the skills installed (for example, "which channel missed its target last month?"), or hand over your data. The entry skill asks where the data lives (a business system, Excel/CSV files, a data colleague, or no data yet). It computes a first pass, then lists the business definitions it guessed and asks you to confirm them. On first use, it also reads what your current project is about and asks for your role, then drafts a business logic map (ontology) skeleton for you to judge item by item (AI drafts, you decide). Once confirmed, it records those rules as a business logic map (ontology), saves a version with a change description, and opens the editor. Subsequent queries use the latest saved version. It then walks you through creating, editing, and browsing pages with your own business scenario.

No data yet? Say 【walk me through a case】 and choose 【E-commerce channel review】—the same flow runs on a practice dataset, so you can reproduce the "without an ontology / with an ontology" comparison in the case in your own chat.

For a hands-on session, start with the [case brief](examples/ecom-channel-review/brief/brief.en.md), then check your work against the [walkthrough and reference answers](examples/ecom-channel-review/guide.en.md).

### Four steps to your own data

| Step | Demos and practice |
| :--- | :--- |
| **1. Install OntoRaison**<br>Send the [prompt above](#install) to your AI assistant, or [install manually](docs/DEVELOPMENT.md). | [<img src="Assets/demo-install.gif" alt="Installing OntoRaison and its agent skills using the README prompt" width="480" />](Assets/demo-install.gif) |
| **2. Record the rules as a business logic map (ontology)**<br>Just describe your business question and where the data is, in plain words (no command to memorize). Check the first pass and confirm the business definitions, then save them as a business logic map (ontology). Not sure what an ontology is? [Read this section](#what-the-ontology-actually-solves). | [<img src="Assets/demo-ontology.gif" alt="Watch how to validate and save a production-line ontology" width="480" />](Assets/demo-ontology.gif) |
| **3. Connect a data source**<br>With a database, save the connection in **Data sources** and select **Test connection**. With only Excel/CSV files, hand the file to the agent directly. No database yet? [The case guide](#try-it-your-first-data-analysis) sets up a read-only practice library for you. | [<img src="Assets/demo-datasource.gif" alt="Watch how to add and test the demo data connection" width="480" />](Assets/demo-datasource.gif) |
| **4. Analyze your data**<br>Just ask your business question — the agent analyzes by the business definitions recorded in your business logic map (ontology). If you prefer a command: `/aol` on Claude Code, `/skill:aol` on pi, and each host's own skill-command form elsewhere. | [**Try the e-commerce case →**](#try-it-your-first-data-analysis) |

## Why an ontology

By now you can already get going. What follows is OntoRaison's underlying design: why this business logic (which we'll call "definitions" below) should be pinned down as an ontology, rather than just written into a prompt.

### What the ontology actually solves

The ontology isn't about making the agent smarter. It pins the definitions down: the same business question gets the same answer from anyone, on any model, at any time.

Note that the columns these definitions need are sitting right there in the tables, and the agent may well guess right this time. The real trouble isn't whether it's right once—it's that which column to use, which timestamp to attribute by, and how to compute average order value have no single answer.

### Why not just put the definitions in the prompt?

Writing that table straight into the prompt does fix this one answer, but it can't handle these:

- **It only lasts for this one run.** A prompt is just an ad-hoc agreement for this conversation: change the model, change who asks, or start a fresh run tomorrow, and you have to restate it all. The answer isn't reproducible.
- **It can't land on the right columns.** With definitions in prose, nothing ensures the agent maps them to the right table, column, timestamp, and filters. The ontology makes definitions **executable**—class→table, property→column, relationship→foreign key, metric→computation and dimensions, standard→banding rules—so which column a definition lands on is definite.
- **It can't be validated or versioned.** A wrong prompt goes unnoticed; an ontology can be checked with `aol-validate`, saved as a version, and reviewed, with every change visible.
- **It can't be kept or reused.** A prompt is tied to one person's one conversation; an ontology is a team asset—in this case, all seven scenario questions share one ontology, new questions need no restating, and a new hire can read the whole business from it.

That's the point of the whole OntoRaison workflow: definitions aren't a one-off prompt—they're a business asset to be pinned down, validated, and reused.

### The OntoRaison philosophy

- **People who know the business should be the ones using the data.** No more exporting tables, wrestling with Excel, or waiting in the data team's queue—you know the business, so you can pull insights straight from the data.
- **Business knowledge deserves to be kept.** An ontology is your business logic projected into the digital world, and one of your company's most valuable assets. Going AI-native rests on exactly this layer—a perception layer that agents can read. A new hire can use it to learn the business fast.
- **An ontology is "grown", not "built".** Don't aim for everything at once; take one real need at a time and get just enough each round.
- **Only by building together can we share together.** An ontology is never one person's job—everyone builds it and uses it together.

**Commercial edition:** Adds online ontology sharing and version management, more accurate retrieval, enterprise-scale storage, and more precise AI-assisted ontology creation and updates. Learn more at [qxzg-ai.com](https://qxzg-ai.com).

<p align="center">
  <img src="Assets/edition-comparison.en.svg" alt="E-commerce example: an ontology defines buyer, order, and product relationships; a business fact becomes linked instances of Alice, a specific order, and wireless earbuds" width="720" />
</p>

## Technical overview

OntoRaison connects business rules with data, so the agent's analysis stays closer to how the business actually works:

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

## Our thinking: the AOL language

We didn't just build a tool—we also defined what an ontology should look like: **AOL (Agent Native Ontology Language)**.

AOL writes a business's concepts, properties, relationships, metrics, and standards into a structure an agent can read, validate, and version: class→table, property→column, relationship→foreign key, metric→computation and dimensions, standard→banding rules. It turns "business definitions" from a sentence of prose into a contract a machine can execute deterministically.

The open-source edition fully publishes the AOL definition for anyone to reference, use, and build on.

## Development & Community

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

## License

The OntoRaison open-source edition is released under the [Apache License 2.0](LICENSE).

If you build on or redistribute this project, please keep the [NOTICE](NOTICE) file and clearly credit the origin as the OntoRaison project, with a link to [https://github.com/QXZG-AIP/OntoRaison](https://github.com/QXZG-AIP/OntoRaison), in your documentation, an "About" page, or another prominent location.
