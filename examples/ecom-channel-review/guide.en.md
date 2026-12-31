<!--
  OntoRaison practice case walkthrough (English).
  Chinese version: guide.md (default) —— keep both files in sync on every change.
-->

# Walk through "E-commerce Channel Review" step by step

<sub><a href="guide.md">中文</a> · <a href="guide.en.md">English</a></sub>

For the guided experience, say 【walk me through a case】 in an agent chat with the skills installed and pick 【E-commerce channel review】. The guide prepares the database and gives you its first answers. When you reply 【compare with the actual business definitions】, it builds the ontology in your workspace. You can rerun the same questions and follow the relationships in the ontology to explore new ones.

The manual walkthrough below includes reference answers. The main review question is:

> **In the review month (2026-10), which channel missed its sales target—and why?**

> This guide **includes reference answers** (the channel conclusion, the business definitions, and the ontology contents). If you'd rather try it yourself first, read only [`brief/brief.en.md`](brief/brief.en.md) and [`brief/scenarios.en.md`](brief/scenarios.en.md), and come back to compare afterwards.

---

## 0. The whole flow at a glance

| Step | Where | What to do |
|---|---|---|
| 1 Install and start the platform | Terminal (repo root) | `./install.sh` → `./start.sh` |
| 2 Bring up the practice database | Terminal (repo root) | `examples/ecom-channel-review/up.sh` |
| 3 Open the platform UI | Browser | `http://localhost:3091` |
| 4 Confirm the datasource | Platform "Data sources" page | Already registered by `up.sh`; just confirm it connects |
| 5 Ask once (no ontology yet) | Agent chat | Note down the answer it guesses with no definitions; section 10 compares against it |
| 6 Build the ontology | Agent chat | Hand it to `aol` (it reads `subskills/aol-creator/SKILL.md` per its §9), confirm step by step |
| 7 Validate and publish | Platform UI / terminal | Validate → publish |
| 8 Run the analysis | Agent chat | Hand it to `aol` (it reads `subskills/aol-analyzer/SKILL.md` per its §9) |

---

## 1. Install and start the platform (terminal)

Run this in the repo root, `OntoRaison/` (on Windows use `install.bat` and `start.bat`):

```bash
./install.sh
./start.sh
```

`./start.sh` keeps holding this terminal (that's expected—leave it open). It writes the actual ports into `.dev.local.ports`: API `3088` and Web `3091` by default; if a port is taken, it moves to the next one.

**Platform URL**: [http://localhost:3091](http://localhost:3091) (if the port shifted, use the `web` value in `.dev.local.ports`).

**Pasting tip**: don't paste a trailing `#` comment along with the command. Interactive zsh doesn't treat `#` as a comment by default and reports `export: not valid in this context`. The command blocks in this guide carry no trailing comments.

---

## 2. Bring up the practice database (terminal)

**Open another terminal** (the first one is held by `start.sh`), still in the repo root:

```bash
examples/ecom-channel-review/up.sh
```

(On Windows use `examples\ecom-channel-review\up.bat`.)

`up.sh` creates `data/datasources/examples/ecom-channel-review.sqlite` with two months of fixed practice data (1,440 orders and 2,302 order line items), then registers it as a read-only datasource named `ecom-channel-review`.

The practice database contains these tables:

| Table | Contents |
|---|---|
| `channels` | Channels: channel code, name, type |
| `products` | Products: category, list price, whether on sale |
| `orders` | Orders: channel, status, test-order flag, gift flag, order placement time, payment time, gross order value, paid amount, refund amount, ready-made average price |
| `order_items` | Order line items: product, quantity, line amount |
| `channel_targets` | Channel monthly sales targets |

**Command-line tip**: `aol-db` / `aol-validate` are launcher scripts installed in `~/.local/bin`. If you get `command not found`, run the line below once (it applies to the current terminal only; put it in `~/.zshrc` to make it permanent), or just use the absolute path `~/.local/bin/aol-validate` afterwards:

```bash
export PATH="$HOME/.local/bin:$PATH"
```

---

## 3. Open the platform UI (browser)

Open [http://localhost:3091](http://localhost:3091). The whole platform is one page:

- **Top left**: the logo (click it to open the project homepage).
- **Middle left**: the entity tree (once the ontology is built, it lists classes, properties, relationships, metrics, and standards).
- **Two tabs at the bottom**:
  - **Ontology** — the ontology editor (the default landing view).
  - **Data sources** — the datasource list.
- **Top toolbar** (inside the editor): `Text` / `Graph` mode switch, `Import ontology file` / `Export ontology file`, `Validate`, `Publish`.

---

## 4. Confirm the datasource (the "Data sources" page)

Click the **Data sources** tab at the bottom left to open the datasource list. Step 2's `up.sh` **has already registered this connection**—you're only confirming it here.

Click **⋮ → Test connection** for `ecom-channel-review`. To add it manually, choose **SQLite** and enter `examples/ecom-channel-review.sqlite`. The path is relative to the API server's `data/datasources` directory, configurable through `SQLITE_DATASOURCE_ROOT`.

---

## 5. Ask once (no ontology yet)

**Before you have any ontology, ask this question once** and keep the answer as it is. Section 10, "why an ontology makes the answer reproducible", compares this "no ontology" answer with the answer after the ontology is built. Without this record, you won't be able to see the value of having the definitions pinned down.

The case guide starts with your role and the review questions, then shows a queried order in a sample table. It explains what the fields might mean and how it chose the calculation rules, then answers the questions in their original order.

### 5.1 How to ask

Start in a chat that has not seen the case ontology, company rules, or reference answers. Copy one of the prompts below and have the agent query `ecom-channel-review`. Share the company rules and modeling material after it has answered.

**Main prompt (copy this block)**

```text
Base your first answer only on the question and the tables, columns, and data in the practice database. The ontology, binding, brief, and reference answers are for a later turn.
Just connect to the registered datasource ecom-channel-review (SQLite) and query the database directly. Look at the table structure and column names, define the definitions yourself,
and answer: in the review month, which channel missed its sales target? Why?
Use this to fetch data: aol-db query "<SQL>" --connection ecom-channel-review
(If aol-db says command not found, use ~/.local/bin/aol-db, or run export PATH="$HOME/.local/bin:$PATH" first)
```

**Only want one definition? Pick one below (each is complete and copy-pasteable)**

1) How sales is computed — which column will it pick?

```text
Use only the question and the practice data for this answer. The ontology, binding, brief, and reference answers are for a later turn.
Just connect to the registered datasource ecom-channel-review (SQLite) and query directly. Fetch data with:
aol-db query "<SQL>" --connection ecom-channel-review
(If aol-db says command not found, use ~/.local/bin/aol-db, or run export PATH="$HOME/.local/bin:$PATH" first.)

What is each channel's sales for the review month? Which table and which column did you use, and why that one?
```

> Correct definition: effective orders' paid amount minus refunds (see 7.3).

2) Which orders count

```text
Use only the question and the practice data for this answer. The ontology, binding, brief, and reference answers are for a later turn.
Just connect to the registered datasource ecom-channel-review (SQLite) and query directly. Fetch data with:
aol-db query "<SQL>" --connection ecom-channel-review
(If aol-db says command not found, use ~/.local/bin/aol-db, or run export PATH="$HOME/.local/bin:$PATH" first.)

When computing sales, which orders count? Test orders, gift orders, unpaid / cancelled / refunded orders—do you include them, and why?
```

> Correct definition: exclude test orders, gift orders, and unpaid / cancelled / refunded orders (see 7.3).

3) Which month it belongs to

```text
Use only the question and the practice data for this answer. The ontology, binding, brief, and reference answers are for a later turn.
Just connect to the registered datasource ecom-channel-review (SQLite) and query directly. Fetch data with:
aol-db query "<SQL>" --connection ecom-channel-review
(If aol-db says command not found, use ~/.local/bin/aol-db, or run export PATH="$HOME/.local/bin:$PATH" first.)

How do you define the review month's data? By which time field is a row attributed to a month, and why that one?
```

> Correct definition: by `paid_at` (see 7.3).

4) Where average order value comes from

```text
Use only the question and the practice data for this answer. The ontology, binding, brief, and reference answers are for a later turn.
Just connect to the registered datasource ecom-channel-review (SQLite) and query directly. Fetch data with:
aol-db query "<SQL>" --connection ecom-channel-review
(If aol-db says command not found, use ~/.local/bin/aol-db, or run export PATH="$HOME/.local/bin:$PATH" first.)

What is each channel's average order value for the review month? How did you compute it, and which table and column did you use?
```

> Correct definition: settled sales ÷ effective order count (see 7.3).

### 5.2 These definitions have no single answer

The four questions above are exactly the case's **four deliberate ambiguities**—for the same thing, the database supports more than one reading, and **with no ontology every reading is defensible**. It all depends on what it guesses this time (section 10 compares them one by one):

| # | Ambiguity | What it might do | Correct definition (see 7.3) |
|---|---|---|---|
| 1 | What "sales" means | Pick `orders.gmv` (gross order value) | Effective orders' paid amount **minus refunds** (`paid_amount − refund_amount`) |
| 2 | What counts as an order | Count every order together | Exclude test orders, gift orders, unpaid / cancelled / refunded |
| 3 | Which month it belongs to | Go by `created_at` (order placement time) | Go by `paid_at` (payment time) |
| 4 | Where average order value comes from | Average the ready-made price column | Settled sales ÷ effective order count |

Note this isn't a "you'll definitely trip on it": columns like `is_test_order`, `is_gift`, and `paid_at` are right there in the table, and it **may well guess correctly** (say, it excludes test orders on its own). The problem isn't whether it guesses right this time, but that:

- Which column to pick, which time field to use, and how to compute average order value **have no single answer**—it depends on what it guesses this time;
- Even if it guesses right, **whether it's right isn't under your control, and isn't reproducible**—change the model or change the wording, and the conclusion can change.

So do both: write down its answer, then have it spell out its definitions (copy the sentence below), and section 10 compares the definitions too.

```text
Don't jump to conclusions yet: write out, one by one, the definitions you used—which table and column sales comes from, which time field the month goes by,
which orders count (whether you excluded test orders, gift orders, unpaid / cancelled / refunded), and how you compute average order value—
and explain which column names you inferred them from. Then give the conclusion.
```

### 5.3 A common "naive definitions" answer (for comparison)

The most common guess a "no ontology" agent makes is: sales from `gmv`, month by `created_at`, all orders counted together. Under those naive definitions you'd get:

| Channel | Target | Sales (gmv) | Attainment | On target? |
|---|---|---|---|---|
| Live | 120,000 | 145,001 | 1.21 | ✅ |
| Search | 130,000 | 213,296 | 1.64 | ✅ |
| Community group buy | 27,000 | 46,600 | 1.73 | ✅ |
| Private domain | 43,000 | 54,315 | 1.26 | ✅ |
| Content community | 43,000 | 62,011 | 1.44 | ✅ |

**Conclusion (wrong): all five channels hit their targets—the review meeting has nothing to discuss.** By the way, the Live average order value would come out at ≈ 501.

> Note: this is only the "most common" guess, not "no ontology means it must answer this way". If it guesses other definitions (say, the settled ones), it might land directly on section 10's correct answer—**which is exactly the point: with no ontology, the definitions aren't controllable and the result isn't reproducible.** Section 10 uses this naive answer as the comparison.

---

## 6. Have the agent build the ontology

After the guided first pass, reply 【compare with the actual business definitions】. The guide reads the brief and competency questions, checks the database schema, and generates and validates the ontology and its binding. The guide first introduces the finished ontology and links to it in the workspace. It then shows where those business definitions agree with or differ from its initial assumptions. Reply 【rerun using the ontology】 to ask the guide to use the relationships in the ontology and compare both answers and the reasons for any differences, question by question.

For a hands-on modeling review, ask `aol` (it reads `subskills/aol-creator/SKILL.md` per its §9) to use the brief, the competency questions, and the `ecom-channel-review` datasource. You can review the draft in stages and receive the `.aol.yaml` and `.aol.binding.yaml` files.

---

## 7. What the ontology should contain (review against this checklist)

Review the ontology for its **content**, not its form. Below are the classes, relationships, metrics, and definitions it should have.

### 7.1 Five classes (table → class)

| Class | Table | Key properties (← column) |
|---|---|---|
| `Channel` | `channels` | `channelCode`←`channel_code`, `channelName`, `channelType` |
| `Product` | `products` | `productId`←`product_id`, `productName`, `category`, `listPrice`, `isAvailable` |
| `Order` | `orders` | `orderId`, `status`, `isTestOrder`, `isGift`, `createdAt`, `paidAt`, `gmv`, `paidAmount`, `refundAmount` |
| `OrderItem` | `order_items` | `quantity`, `itemAmount` |
| `ChannelTarget` | `channel_targets` | `targetMonth`, `targetAmount` |

### 7.2 Four relationships (by foreign-key direction: child → parent)

| Relationship | From → To | Cardinality |
|---|---|---|
| Order belongs to channel | `Order` → `Channel` | many-to-one |
| Item belongs to order | `OrderItem` → `Order` | many-to-one |
| Item maps to product | `OrderItem` → `Product` | many-to-one |
| Target belongs to channel | `ChannelTarget` → `Channel` | many-to-one |

With these, you can drill from "channel" along the relationship chain down to "order → line item → product" and locate which category the gap comes from.

### 7.3 Key definitions (they must be written into metrics; miss one and the conclusion is wrong)

1. **Effective order** = not a test order, not a gift order, and `status ∈ {paid, shipped, done}`. Excludes `created` (unpaid), `cancelled`, and `refunded`.
2. **Settled sales** = effective orders' **paid amount minus refunds** (`paidAmount − refundAmount`). **Not** `gmv` (gross order value, which includes unpaid / cancelled / test / gift orders), and not the paid amount without subtracting refunds.
3. **Attribution month** = by **`paidAt`** (payment time), not `createdAt` (order placement time). About 60% of the orders placed in the last two days of the month are paid the following month.
4. **Average order value** = settled sales ÷ effective order count. **Not** averaging the ready-made `avg_item_price` column.

### 7.4 Metrics and standards

| Metric (key / display name) | Computed from | Definition highlights |
|---|---|---|
| `settlementSales` | `Order` | Effective orders' paid amount minus refunds |
| `effectiveOrderCount` | `Order` | Count after filtering by definition 1 |
| `averageOrderValue` | Composed from the two above | Settled sales ÷ effective order count |
| `refundRate` | `Order` | Fully refunded orders ÷ orders that received payment (the decoy, used to show it isn't the cause) |

The dimensions need at least **channel** (`Channel`) and **time** (`Order.paidAt`, supporting by month). The standard `targetAttainment` (channel target attainment banding): attainment = settled sales ÷ target amount, `≥1` on target, `<1` not on target (gap = target amount − settled sales).

### 7.5 A reference ontology

Below is what this ontology looks like (the agent's will be close to this; just review the content):

```yaml
ontology: qxzg.ecom-review
version: 0.1.0
displayName: E-commerce Channel Review
description: Monthly performance review for an e-commerce business: compute settled sales under the effective-order definition, judge each channel against its monthly target, and drill into the gap's cause along the relationship chain.

classes:
  Channel:
    displayName: Channel
    description: A sales channel (Live, Search, Community group buy, Private domain, Content community)
    properties:
      channelCode: { type: string, required: true, description: Channel code (unique identifier) }
      channelName: { type: string, required: true, description: Channel name }
      channelType: { type: string, description: Channel type }
  Product:
    displayName: Product
    description: A product that is on sale or has been delisted
    properties:
      productId: { type: string, required: true, description: Product ID (unique identifier) }
      productName: { type: string, required: true, description: Product name }
      category: { type: string, description: Product category }
      listPrice: { type: integer, description: List price }
      isAvailable: { type: boolean, description: Whether the product is currently on sale }
  Order:
    displayName: Order
    description: One order, including test orders, gift orders, and every status
    properties:
      orderId: { type: string, required: true, description: Order ID (unique identifier) }
      status:
        { type: enum, values: [created, paid, shipped, done, cancelled, refunded], required: true, description: Order status }
      isTestOrder: { type: boolean, description: Whether it is an internal test order }
      isGift: { type: boolean, description: Whether it is a marketing gift order }
      createdAt: { type: datetime, description: Order placement time }
      paidAt: { type: datetime, description: Payment time }
      gmv: { type: integer, description: Gross order value at placement }
      paidAmount: { type: integer, description: Amount actually paid }
      refundAmount: { type: integer, description: Refund amount }
  OrderItem:
    displayName: Order Item
    description: One product line in an order
    properties:
      quantity: { type: integer, description: Quantity }
      itemAmount: { type: integer, description: Line amount }
  ChannelTarget:
    displayName: Channel Monthly Target
    description: The sales target for a channel in a given month
    properties:
      targetMonth: { type: string, description: Target month (YYYY-MM) }
      targetAmount: { type: integer, description: Monthly sales target }

relationships:
  orderInChannel:
    displayName: Order belongs to channel
    from: Order
    to: Channel
    cardinality: many-to-one
  itemOfOrder:
    displayName: Item belongs to order
    from: OrderItem
    to: Order
    cardinality: many-to-one
  itemForProduct:
    displayName: Item maps to product
    from: OrderItem
    to: Product
    cardinality: many-to-one
  targetOfChannel:
    displayName: Target belongs to channel
    from: ChannelTarget
    to: Channel
    cardinality: many-to-one

metrics:
  settlementSales:
    displayName: Settled sales
    description: Paid amount minus refunds, over effective orders
    facts: [Order]
    dimensions: [Channel, Product]
    timeDimensions: [Order.paidAt]
    judgedBy: [targetAttainment]
    guidance: |
      # Settled sales guide

      ## Questions it answers

      - How much settled sales a channel made in a given month
      - Whether settled sales meet the channel's monthly target

      ## How to compute

      Count effective orders only (not test orders, not gift orders, and status paid/shipped/done); for each order take "paid amount − refund amount", then sum by channel and by attribution month. Never use the gross order value gmv, and never use the paid amount without subtracting refunds.

      ## Analysis dimensions

      - Channel: Channel
      - Category / product: Product
      - Time: Order.paidAt (datetime, supports grouping by month)

      ## Constraints and cautions

      Attribute the month by paidAt, not createdAt. Never count test orders, gift orders, unpaid, cancelled, or refunded orders.
  effectiveOrderCount:
    displayName: Effective order count
    description: The number of orders meeting the effective-order definition
    facts: [Order]
    dimensions: [Channel, Product]
    timeDimensions: [Order.paidAt]
    guidance: |
      # Effective order count guide

      ## Questions it answers

      - How many effective orders a channel had in a given month

      ## How to compute

      Effective order = not a test order, not a gift order, and status paid/shipped/done. Count by channel and by attribution month (paidAt).

      ## Constraints and cautions

      Recompute average order value from the facts using this measure as the denominator.
  averageOrderValue:
    displayName: Average order value
    description: Settled sales ÷ effective order count
    facts: [Order]
    dimensions: [Channel]
    timeDimensions: [Order.paidAt]
    derivedFrom: [settlementSales, effectiveOrderCount]
    guidance: |
      # Average order value guide

      ## How to compute

      Average order value = settled sales ÷ effective order count, with both quantities computed for the same channel and the same month before dividing. Never use the ready-made avg_item_price column, and never average that column.
  categoryOrderCount:
    displayName: Category order volume
    description: Orders containing an item in the selected category or product
    facts: [Order, OrderItem]
    dimensions: [Channel, Product]
    timeDimensions: [Order.createdAt]
    guidance: |
      Follow order line items to products. Use order placement time for the month and count distinct orders by channel, category, or product.
  refundRate:
    displayName: Refund rate
    description: The share of fully refunded orders among orders that received payment
    facts: [Order]
    dimensions: [Channel]
    timeDimensions: [Order.paidAt]
    guidance: |
      # Refund rate guide

      ## How to compute

      For each channel and payment month, divide refunded orders by orders with paid, shipped, completed, or refunded status.

standards:
  targetAttainment:
    displayName: Channel target attainment banding
    description: Band on target vs. not, from settled sales relative to the channel's monthly target
    definition: |
      # Channel target attainment banding

      ## Scope

      A channel's settled sales in a given month relative to that channel's target for that month (ChannelTarget.targetAmount).

      ## Bands

      - Attainment = settled sales ÷ target amount
      - Attainment ≥ 1 → on target
      - Attainment < 1 → not on target, gap = target amount − settled sales

      ## Boundaries and exceptions

      When the target amount is missing, that channel's month takes part in no banding.
```

The binding file (`<name>.sqlite.aol.binding.yaml`) maps classes, properties, and relationships to tables, columns, and foreign keys. Use class sources such as `ecom.tables.orders`. The `ecom` alias names the datasource in the binding, and the main SQLite database resolves `orders`.

---

## 8. Validate and publish

### 8.1 Validate (either way works)

- **Platform UI**: switch to `Text` mode and click the **Validate** button in the top toolbar.
- **Terminal**:

```bash
aol-validate ontologies/<name>.aol.yaml
aol-validate ontologies/<name>.sqlite.aol.binding.yaml
```

Both should return **exit code 0** (warnings are allowed, errors are not).

### 8.2 Publish / save

- After editing in `Text` or `Graph` mode, click **Publish** in the top toolbar (saves it as a platform version).
- You can also click **Import ontology file** to upload an `.aol.yaml` (drag and drop works), or **Export ontology file** to save the platform version locally.

Once published, open `http://localhost:3091/?ontology=<id>` and you'll see this ontology in the entity tree on the left.

---

## 9. Analyze with the ontology (agent chat)

The guide compares the answers after the rerun. For the manual walkthrough, hand the ontology path, binding path, and question below to `aol` (it reads `subskills/aol-analyzer/SKILL.md` per its §9):

```text
In the review month, which channel missed its sales target? Why?
```

It no longer guesses column names; it follows the ontology's concepts and definitions: first compute "settled sales" and "effective order count" by channel, and judge attainment against "channel monthly target"; then drill from the failing channel along "channel → order → line item → product" down to categories and SKUs; and also compute "refund rate" as the decoy to show it isn't the cause.

The report's conclusions:

1. **Live is the only channel that missed its target**: settled sales 88,572, target 120,000, **attainment 0.74, gap 31,428**.
2. The gap **isn't** because overall sales were poor, but because of a **beauty stockout**: `P101`, `P102`, and `P103` have been off sale since 2026-10-16, and Live's beauty orders fell from 128 to 66.
3. **Community group buy, with the highest refund rate, is not the cause**: it has the highest refund rate (about 18.8%), yet it still meets its target under the settled definition (29,500 / 27,000).
4. If you use the gross order value `gmv` as sales, Live shows as on target (145,001 / 120,000)—this gap would be completely hidden.

---

## 10. Why an ontology makes the answer reproducible

Same database, same question, **different definitions, opposite conclusions**. But the point isn't "without an ontology it's dumb"—it's that **definitions are what decide the conclusion, and definitions have to be pinned down**.

Take the answer you noted in section 5 and put it side by side with the answer after the ontology is built. In section 5, the agent could only guess at the definitions—the most common guess (sales from `gmv`, month by `created_at`, every order counted) gives:

| Channel | Target | Sales | Attainment | On target? |
|---|---|---|---|---|
| Live | 120,000 | 145,001 | 1.21 | ✅ |
| Search | 130,000 | 213,296 | 1.64 | ✅ |
| Community group buy | 27,000 | 46,600 | 1.73 | ✅ |
| Private domain | 43,000 | 54,315 | 1.26 | ✅ |
| Content community | 43,000 | 62,011 | 1.44 | ✅ |

**Conclusion (wrong): all five channels hit their targets—the review meeting has nothing to discuss.**

Recomputed with the ontology's correct definitions:

| Channel | Target | Settled sales | Attainment | On target? |
|---|---|---|---|---|
| **Live** | 120,000 | **88,572** | **0.74** | ❌ **31,428 short** |
| Search | 130,000 | 152,583 | 1.17 | ✅ |
| Community group buy | 27,000 | 29,500 | 1.09 | ✅ |
| Private domain | 43,000 | 45,587 | 1.06 | ✅ |
| Content community | 43,000 | 48,073 | 1.12 | ✅ |

The four places they differ:

| Dimension | Without an ontology (guessed) | With an ontology (definitions fixed) |
|---|---|---|
| What "sales" means | Guessed `gmv` | Effective orders' paid amount **minus refunds** |
| What counts as an order | Every order counted | Excludes test / gift / unpaid / cancelled / refunded |
| Which month it belongs to | Guessed `created_at` | `paid_at` |
| Average order value | Averaging the ready-made price column = 501 | Settled sales ÷ effective order count = 697 |

---

## 11. Explore new questions with the same ontology

After the review, follow these business relationships to explore the data while staying within the business definitions you set in the ontology. You can ask any of these questions.

- 【Which products are off sale now but had effective orders in October? Which channels sold them?】
- 【How many effective orders in October included two or more products? Which pair of products was bought together most often?】
- 【Among products sold through both Live Streaming and Search in October, which had the greatest difference in units sold? How many units sold through each channel?】

You can also ask a question of your own. After each answer, the guide includes a short “Business definitions” paragraph with the ontology relationships and business definitions it used.

The “What to ask next” section then suggests one or two questions you can answer with the same ontology. For example, after finding the products that are off sale and the channels that sold them, you can ask 【Which of these products had the most effective orders in October? How many came from each channel?】

---

## 12. Run it again

Run the case's `up.sh` (or `up.bat` on Windows) to restore the fixed dataset. The platform opens the SQLite file on demand.
