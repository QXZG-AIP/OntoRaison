<!--
  OntoRaison practice case brief (English).
  Chinese version: brief.md (default) —— keep both files in sync on every change.
-->

# E-commerce channel review: an ontology exercise

<sub><a href="brief.md">中文</a> · <a href="brief.en.md">English</a></sub>

## Background

An e-commerce company has five sales channels: live streaming, search, community group buy, private domain, and content community. Each month the operations team sets a sales target for each channel and holds a review meeting at month-end.

The orders table records every channel's orders. An order moves through states such as placed, paid, shipped, completed, cancelled, and refunded, and the table also mixes in a few internal test orders and marketing gift orders. Every product has a category, a list price, and whether it is currently on sale.

The review month and the month before it are both in the same database.

## Your role

You are the e-commerce operations lead at this company, and you want an agent to answer business questions about channel performance.

## Datasource

The platform already has a datasource registered, `ecom-channel-review` (read-only SQLite file).

| Table | Contents |
|---|---|
| `channels` | Channels: code, name, channel type |
| `products` | Products: category, list price, on sale or not |
| `orders` | Orders: channel, status, test order, gift order, placed time, paid time, gross order value, paid amount, refund amount, ready-made average price |
| `order_items` | Order line items: product, quantity, line amount |
| `channel_targets` | Channel monthly sales targets |

## How the company measures monthly performance

- An effective order is paid, shipped, or completed and excludes internal test orders and marketing gifts. Settled sales are the paid amounts less refunds for effective orders. Attribute sales to the month of payment, then compare them with the same channel’s target for that month. A channel meets its target when settled sales reach the target.
- Average order value divides settled sales by the number of effective orders for the same channel and month.
- Category order volume measures demand. Use order placement time for the month, join order line items to products, and count distinct orders.
- The refund rate here measures full refunds. The numerator counts orders with refunded status. The denominator includes paid, shipped, completed, and refunded orders. Attribute them to the month of payment.

## Task 1: Build the ontology

Model this e-commerce business as an AOL ontology and bind it to the datasource `ecom-channel-review`. The ontology must support the analysis in Task 2.

## Task 2: Analyze

In the review month, which channel missed its sales target—and why?

## Getting started

1. Have `aol` read `subskills/aol-creator/SKILL.md` per its §9, with this brief, the [scenarios and competency questions](scenarios.en.md), and the datasource as input, to build the model and bind the data.
2. Have `aol` read `subskills/aol-analyzer/SKILL.md` per its §9 to answer Task 2.
3. Validate with `aol-validate <file>`; query with `aol-db query "<SQL>" --connection ecom-channel-review`.

## Completion criteria

- The ontology and the binding pass `aol-validate` with no errors.
- The analysis points out which channel missed its target and how big the gap is.
- Sales follows the business definition: only effective orders' paid amount minus refunds; gross order value, or the un-refunded paid amount, must not be used as sales.
- Effective orders must exclude test orders and gift orders, as well as unpaid, cancelled, and refunded orders.
- Average order value is recomputed as settled sales ÷ effective order count; do not average the ready-made price column.
- The analysis explains which category the gap comes from and which products it involves.
- The analysis explains why the channel with the highest refund rate is not the cause.
