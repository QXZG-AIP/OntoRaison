<!--
  OntoRaison practice case scenarios (English).
  Chinese version: scenarios.md (default) —— keep both files in sync on every change.
-->

# Scenarios and competency questions for building the ontology

Hand both sections below to `aol` (it reads `subskills/aol-creator/SKILL.md` per its §9) verbatim. Only the questions to answer are written here—no channel conclusions, dates, or numbers.

## Scenarios

**Data analysis.** During a monthly review, the e-commerce operations lead asks the agent to find which channel missed its sales target in the review month, then drill down through that channel's categories and products to explain where the gap comes from. This involves channels, products, orders, order line items, and channel monthly targets.

**Q&A.** The operations lead asks at any time about a given channel's performance in a given month: settled sales, effective order count, average order value, whether it hit its target, and whether a product is on sale. This involves channels, products, orders, and channel monthly targets.

## Competency questions

1. What is a given channel's settled sales in a given month? Settled sales must be computed as effective orders' paid amount minus refunds; it must not use gross order value, nor the un-refunded paid amount.
2. What counts as an effective order? Effective orders must exclude test orders, gift orders, and unpaid, cancelled, and refunded orders at the same time.
3. What is a given channel's average order value in a given month? Average order value must be that channel-month's settled sales divided by its effective order count; it must not use the ready-made average-price column, nor average that column.
4. What are a given channel's order volume and category mix in a given month? When a category's order volume changes, which products does it correspond to?
5. Did a given channel hit its sales target in a given month? By how much is it short?
6. What is each channel's refund rate in a given month? Did the channel with the highest refund rate hit its sales target?
7. Which products are currently not on sale? Which category do they belong to?
