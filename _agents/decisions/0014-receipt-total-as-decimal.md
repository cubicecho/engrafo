---
status: accepted
date: 2026-10-23
decision-makers: the owner
---

# A receipt's total is an exact decimal, never a float or minor units

## Context and Problem Statement

Receipts come in currencies with zero, two or three decimals, and often name an amount and no
currency at all. The total is exported to CSV for accounting, so it must keep its digits.

## Considered Options

| Option | Why not |
|---|---|
| Postgres `numeric` with no fixed scale, read and written as a decimal string | Chosen |
| Integer minor units | Mean nothing without a currency, which a receipt often lacks |
| A float | Loses digits |

## Decision Outcome

Chosen option: "`numeric`, as a string", because `12.50`, `1200` and `1.250` all keep their
digits whatever the currency. It is exposed as drizzle-graphql's `Decimal` scalar, and the app
keeps it a string (`app/src/lib/money.ts`); only drawing it goes through a number.

### Consequences

* Good, because exported totals are what the receipt printed.
* Bad, because the app cannot do arithmetic on totals without a decimal library.
