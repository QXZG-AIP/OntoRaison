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
  <strong>Make data analysis accessible to people who know their business—not data science or programming.</strong>

  OntoRaison provides AI agents with a business framework for understanding business logic and data, so they can deliver more accurate analysis in the right context. **At heart, it gives an organization a "cognitive layer"**—pinning down its shared business consensus so both people and agents read the same definitions. That's the groundwork for becoming an AI-native organization. Business users can get started with what they already know—without deep data-analysis or programming skills—and use an agent to answer everyday questions quickly. The open-source edition publishes our definition of AOL (Agent Native Ontology Language), for anyone to reference, use, and build on.
</p>

<p align="center">
  <strong>Open source</strong> · <strong>Ontology building and editing</strong> · <strong>Customize the source</strong>
</p>

## Four steps to get started

<table width="100%">
  <tr><th width="60%">Step</th><th width="40%">Video</th></tr>
  <tr>
    <td width="60%" valign="middle">
      <strong>1. Install OntoRaison</strong>
      <p>Send the <a href="#installation-prompt">installation prompt</a> below to your AI assistant.</p>
      <p>For manual setup, see the <a href="docs/DEVELOPMENT.md">developer guide</a>.</p>
    </td>
    <td width="40%" align="center" valign="middle"><a href="Assets/demo-install.gif"><img src="Assets/demo-install.gif" alt="Installing OntoRaison and its agent skills in WorkBuddy using the README prompt" width="220" /></a></td>
  </tr>
  <tr>
    <td width="60%" valign="middle">
      <strong>2. Build an ontology</strong>
      <p>Use <code>/aol-creator</code> to describe your business and draft an ontology. Validate and publish it in the editor.</p>
    </td>
    <td width="40%" align="center" valign="middle"><a href="Assets/demo-ontology.gif"><img src="Assets/demo-ontology.gif" alt="Validating and publishing a production-line ontology" width="220" /></a></td>
  </tr>
  <tr>
    <td width="60%" valign="middle">
      <strong>3. Connect a data source</strong>
      <p>Open Data sources in the editor, add and save your database connection, then select Test connection.</p>
    </td>
    <td width="40%" align="center" valign="middle"><a href="Assets/demo-datasource.gif"><img src="Assets/demo-datasource.gif" alt="Adding and testing a SQLite demo connection" width="220" /></a></td>
  </tr>
  <tr>
    <td width="60%" valign="middle">
      <strong>4. Put it to use</strong>
      <p>Ask a business question with <code>/aol-analyzer</code>. The agent analyzes the data using the definitions in your ontology.</p>
    </td>
    <td width="40%" valign="middle"></td>
  </tr>
</table>

### Installation prompt

```text
Please install OntoRaison and its agent skills from this repository.
https://github.com/QXZG-AIP/OntoRaison

Read AGENTS.md at the repository root first and follow the installation instructions. After installation, recommend walking through a case as my first step and tell me to say 【walk me through a case】 in a new chat.
```

## What you can do with the open-source edition

Designed for everyday business questions, metric interpretation, and small-scale analysis, OntoRaison helps agents connect familiar business rules with data so the results are easier to get and more relevant to the business.

- **Shape business context:** Organize business concepts, metrics, entities, and relationships into a structure agents can use.
- **Build with AI assistance:** Get basic AI support for creating and editing this business framework.
- **Analyze in context:** Support data analysis across most small-ontology scenarios using business semantics.
- **Build on the source:** Modify and extend the source code for your own needs.

<p align="center">
  <img src="Assets/ontology_semantic_architecture.en.svg" alt="OntoRaison ontology layer and semantic layer architecture" width="960" />
</p>

- [Browse the OntoRaison source](https://github.com/QXZG-AIP/OntoRaison)
- [View releases and downloads](https://github.com/QXZG-AIP/OntoRaison/releases)
- [Share feedback or report an issue](https://github.com/QXZG-AIP/OntoRaison/issues)

## Try it: the e-commerce channel review case

Say 【walk me through a case】 in an agent chat with the skills installed, then choose 【E-commerce channel review】. The guide prepares the local platform and a read-only SQLite practice database, then queries the orders to answer a few review questions. You can see how the company measures performance, open its ontology in the workspace, and run the same questions again. After comparing the answers, follow relationships across products, orders, and channels while staying within the business definitions you set in the ontology.

To connect your own file, choose SQLite in the ontology editor and enter its path within the API server's `data/datasources` directory.

For a hands-on session, start with the [case brief](examples/ecom-channel-review/brief/brief.en.md), then check your work against the [walkthrough and reference answers](examples/ecom-channel-review/guide.en.md).

### With vs. without an ontology

Same database, same question—if the definitions aren't pinned down, the conclusion flips.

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

Four points where guessing and fixing diverge—and the answers differ completely:

| Point of divergence | Without an ontology (guessed) | With an ontology (fixed) |
|---|---|---|
| What "sales" means | Went with `gmv` (gross order value) | Effective orders' paid amount **minus refunds** |
| What counts as an order | Every order counted | Excludes test orders, gift orders, unpaid / cancelled / refunded |
| Which month it belongs to | Went with `created_at` | `paid_at` (payment time) |
| How average order value is derived | Averaging the ready-made price column = 501 | Settled sales ÷ effective order count = 697 |

### What the ontology actually solves

It isn't about making the agent "smarter"—it's about **pinning the definitions down**, so the same business question gets the same answer from anyone, on any model, at any time.

Note that the columns these definitions need are right there in the tables, and the agent may well guess correctly this time. The problem isn't whether it's right once; it's that which column to use, which timestamp to attribute by, and how to compute average order value have **no single answer**—change the model or the wording and the conclusion can change.

### Why not just put the definitions in the prompt?

Writing that definitions table into the prompt does fix this one answer, but it doesn't solve these:

- **It only lasts for this one run.** A prompt is an ad-hoc agreement for this conversation: change the model, change who asks, or start a fresh session tomorrow, and you have to restate it all. The answer isn't reproducible.
- **It can't guarantee the right columns.** With definitions in prose, nothing ensures the agent maps them to the right table, column, timestamp, and filters. The ontology makes definitions **executable**—class→table, property→column, relationship→foreign key, metric→computation and dimensions, standard→banding rules—so which column a definition lands on is definite.
- **It can't be validated or versioned.** A wrong prompt goes unnoticed; an ontology can be checked with `aol-validate`, published as a version, and reviewed, with every change visible.
- **It can't be kept or reused.** A prompt is tied to one person's one conversation; an ontology is a team asset—in this case, all seven scenario questions share one ontology, new questions need no restating, and a new hire can read the whole business from it.

That's the point of the whole OntoRaison workflow: **definitions aren't a one-off prompt—they're a business asset to be pinned down, validated, and reused.**

## OntoRaison Philosophy

- **People who know the business should be the ones using the data:** No more exporting tables, wrestling with Excel, or waiting in the data team's queue—you know the business, so you can pull insights straight from the data.
- **Business knowledge deserves to be kept:** An ontology is your business projected into the digital world—and one of your company's most valuable assets. Going AI-native rests on exactly this layer of shared, agent-readable consensus. Even a new hire can use it to grasp the whole business fast.
- **An ontology is "grown", not "built":** Don't aim for everything at once. Take one real need at a time, get just enough each round.
- **Only by building together can we share together:** An ontology is never one person's job—everyone builds it and uses it together.

<p align="center">
  <img src="Assets/edition-comparison.en.svg" alt="E-commerce example: an ontology defines buyer, order, and product relationships; a business fact becomes linked instances of Alice, a specific order, and wireless earbuds" width="960" />
</p>

**Commercial edition:** Adds online ontology sharing and version management, more accurate retrieval, enterprise-scale storage, and more precise AI-assisted ontology creation and updates. Learn more at [qxzg-ai.com](https://qxzg-ai.com).

## Uninstall OntoRaison

Copy the prompt below into your AI assistant, or follow the [uninstall guide](docs/UNINSTALL.md#english) to do it yourself.

```text
Please uninstall the user-level OntoRaison skills for my current AI assistant.
https://github.com/QXZG-AIP/OntoRaison

Find my original OntoRaison installation directory and follow docs/UNINSTALL.md in the repository.
Keep the local checkout, configuration, and ontology data. Tell me what was removed when you're done.
```

## Development & Community

Developer documentation (architecture, installation, deployment, and extending the source): [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

Contributing and open-source policy:

- [Contributing](CONTRIBUTING.en.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [Security](SECURITY.md)
- [Open-source readiness](docs/OPEN_SOURCE.en.md) · [Dependency licenses](docs/DEPENDENCY_LICENSES.md)
- [Changelog](CHANGELOG.md)

### Contributors

<a href="https://github.com/QXZG-AIP/OntoRaison/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=QXZG-AIP/OntoRaison" alt="OntoRaison project contributors" />
</a>

### Star History

<p align="center">
  <img src="https://api.star-history.com/svg?repos=QXZG-AIP/OntoRaison&type=Date" alt="GitHub star history for the OntoRaison project" width="880" />
</p>

## License

The OntoRaison open-source edition is released under the [Apache License 2.0](LICENSE).

If you build on or redistribute this project, please keep the [NOTICE](NOTICE) file and clearly credit the origin as the OntoRaison project, with a link to [https://github.com/QXZG-AIP/OntoRaison](https://github.com/QXZG-AIP/OntoRaison), in your documentation, an "About" page, or another prominent location.
