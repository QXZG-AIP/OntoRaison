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
  <a href="#installation-prompt"><strong>Install now →</strong></a>　·　<a href="#what-it-helps-you-do">What it helps you do</a>　·　<a href="#why-the-results-are-reliable">Why the results are reliable</a>
</p>

## What it helps you do

You don't lack data. What's missing is an assistant that understands your business and doesn't make things up.

With OntoRaison, you ask questions the way you'd chat, and the agent analyzes them by the business logic as you understand it:

- **Performance reviews:** which channel or category missed its target, and where the gap comes from.
- **Business analysis:** growth, conversion, average order value, refunds—all read through the same business logic.
- **Anomaly hunting:** why a number moved, and which step the problem is most likely in.
- **Opportunity discovery:** which signals are worth following up, and what to look at next.

## Why the results are reliable

We've already used it to serve real customers and earn real revenue—but we still chose to open-source it, so more people doing data analysis can use it too.

Hand your data straight to an LLM and it will guess the business logic for you: how sales is computed, whether an order counts, which month it lands in. Ask the same question on a different model or with different wording, and the answer can change.

Here's a real case. Same database, same question—the only difference is whether the business logic was pinned down, which is what we'll call an "ontology" later on.

**Without an ontology** (the agent guesses: sales from `gmv`, month by `created_at`, every order counted):

| Channel | Target | Sales | Attainment | On target? |
|---|---|---|---|---|
| Live | 120,000 | 145,001 | 1.21 | ✅ |
| Search | 130,000 | 213,296 | 1.64 | ✅ |
| Community group buy | 27,000 | 46,600 | 1.73 | ✅ |
| Private domain | 43,000 | 54,315 | 1.26 | ✅ |
| Content community | 43,000 | 62,011 | 1.44 | ✅ |

**Conclusion (wrong): all five channels hit their targets—the review meeting has nothing to discuss.**

**With an ontology** (definitions fixed: settled sales = paid amount minus refunds on effective orders, attributed by payment time):

| Channel | Target | Settled sales | Attainment | On target? |
|---|---|---|---|---|
| **Live** | 120,000 | **88,572** | **0.74** | ❌ **31,428 short** |
| Search | 130,000 | 152,583 | 1.17 | ✅ |
| Community group buy | 27,000 | 29,500 | 1.09 | ✅ |
| Private domain | 43,000 | 45,587 | 1.06 | ✅ |
| Content community | 43,000 | 48,073 | 1.12 | ✅ |

**Conclusion (right): only Live missed its target, and the gap comes from the entire beauty category going out of stock on October 16.**

Four points where guessing and defining part ways—and the results differ completely:

| Point of divergence | Without an ontology (guessed) | With an ontology (fixed) |
|---|---|---|
| What "sales" means | Went with `gmv` (gross order value) | Effective orders' paid amount **minus refunds** |
| What counts as an order | Every order counted | Excludes test orders, gift orders, unpaid / cancelled / refunded |
| Which month it belongs to | Went with `created_at` | `paid_at` (payment time) |
| How average order value is derived | Averaging the ready-made price column = 501 | Settled sales ÷ effective order count = 697 |

Once the business logic is pinned down, the answer is the same no matter who asks, which model runs it, or when: 100% guess-free and reproducible. Want to reproduce this yourself? [Run it on a practice dataset →](#try-your-first-data-analysis)

## Quick start

### Installation prompt

Send the prompt below to your AI assistant. It will install OntoRaison and its agent skills by following the repo instructions (or [install manually](docs/DEVELOPMENT.md)):

```text
Please install OntoRaison and its agent skills.
https://github.com/QXZG-AIP/OntoRaison

Read AGENTS.md at the repository root first and follow the installation instructions.
After installation, briefly confirm it is done and take me through a first data analysis: tell me to just ask a business question or provide data; use a practice dataset if there is none.
```

### Try it: your first data analysis

Ask a business question in an agent chat with the skills installed (for example, "which channel missed its target last month?"), or hand over your data. The entry skill asks where the data lives (a business system, Excel/CSV files, a data colleague, or no data yet). It computes a first pass, then lists the business definitions it guessed and asks you to confirm them. Once confirmed, it records those rules as a business logic map (ontology), publishes it, and opens the editor. It then walks you through creating, editing, and browsing pages with your own business scenario.

No data yet? Say 【walk me through a case】 and choose 【E-commerce channel review】—the same flow runs on a practice dataset, so you can reproduce the "without an ontology / with an ontology" comparison above in your own chat.

For a hands-on session, start with the [case brief](examples/ecom-channel-review/brief/brief.en.md), then check your work against the [walkthrough and reference answers](examples/ecom-channel-review/guide.en.md).

### Four steps to your own data

| Step | Demos and practice |
| :--- | :--- |
| **1. Install OntoRaison**<br>Send the [prompt above](#installation-prompt) to your AI assistant, or [install manually](docs/DEVELOPMENT.md). | [<img src="Assets/demo-install.gif" alt="Installing OntoRaison and its agent skills using the README prompt" width="480" />](Assets/demo-install.gif) |
| **2. Record the rules as a business logic map (ontology)**<br>Use `/aol` with your question and data location, check the first pass and confirm the business definitions, then save them as a business logic map (ontology). Not sure what an ontology is? [Read this section](#what-the-ontology-actually-solves). | [<img src="Assets/demo-ontology.gif" alt="Watch how to validate and publish a production-line ontology" width="480" />](Assets/demo-ontology.gif) |
| **3. Connect a data source**<br>With a database, save the connection in **Data sources** and select **Test connection**. With only Excel/CSV files, hand the file to the agent directly. No database yet? [The case guide](#try-your-first-data-analysis) sets up a read-only practice library for you. | [<img src="Assets/demo-datasource.gif" alt="Watch how to add and test the demo data connection" width="480" />](Assets/demo-datasource.gif) |
| **4. Analyze your data**<br>Ask `/aol` a business question. It analyzes by the business definitions recorded in your business logic map (ontology). | [**Try the e-commerce case →**](#try-your-first-data-analysis) |

### Raison desktop pet

<img src="Assets/raison-preview.png" alt="Raison's silver oval shell and cyan face display" width="180" />

On Windows and macOS, the OntoRaison installer imports Raison into OpenPets and opens a draggable, transparent face display. It reuses an existing OpenPets installation. Use `--no-pet` for a headless or skills-only installation.

While online and idle, the face alternates between its eyes for five seconds and “同步器就绪” (ready) for two seconds. During ontology use, it displays selected terms with recent context. A named arrow connects the endpoints of a declared relationship. After the sequence it briefly displays “认知已同步” (synchronized). A disconnected face persists until the service returns. Right-click the face and open “尺寸” (Size) to choose large, medium, or small. Raison starts at large and remembers your selection. Choose “关闭 Raison” or run `npm run pet:disable` to close it.

## Why an ontology

By now you can already get going. What follows is OntoRaison's underlying design: why this business logic (which we'll call "definitions" below) should be pinned down as an ontology, rather than just written into a prompt.

### What the ontology actually solves

The ontology isn't about making the agent smarter. It pins the definitions down: the same business question gets the same answer from anyone, on any model, at any time.

Note that the columns these definitions need are sitting right there in the tables, and the agent may well guess right this time. The real trouble isn't whether it's right once—it's that which column to use, which timestamp to attribute by, and how to compute average order value have no single answer.

### Why not just put the definitions in the prompt?

Writing that table straight into the prompt does fix this one answer, but it can't handle these:

- **It only lasts for this one run.** A prompt is just an ad-hoc agreement for this conversation: change the model, change who asks, or start a fresh run tomorrow, and you have to restate it all. The answer isn't reproducible.
- **It can't land on the right columns.** With definitions in prose, nothing ensures the agent maps them to the right table, column, timestamp, and filters. The ontology makes definitions **executable**—class→table, property→column, relationship→foreign key, metric→computation and dimensions, standard→banding rules—so which column a definition lands on is definite.
- **It can't be validated or versioned.** A wrong prompt goes unnoticed; an ontology can be checked with `aol-validate`, published as a version, and reviewed, with every change visible.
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
