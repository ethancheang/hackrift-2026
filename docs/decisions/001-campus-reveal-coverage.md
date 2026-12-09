# ADR 001 · Require three distinct sourced reveals for a complete campus search

**Status** Accepted in [PR #18](https://github.com/ethancheang/hackrift-2026/pull/18)

**Date** 10 December 2026

## Context

The campus walk aims to give each player three distinct details grounded in public originals. A name-only self-search can return sparse evidence, inaccessible pages, or competing namesakes. Grounded work, education, and other public credits can contribute when personal details are limited.

## Decision

A complete campus search offers three distinct NPC-ready findings with citations. The first pass favours personal facts and can use grounded work, education, and other public credits. When the eligible pool is sparse, make one bounded extra pass with up to four queries, eight distinct original pages, and a 20-second deadline.

Retain the attribution rules for anchoring a candidate. Use source-attributed wording for provisional matches. Count separate facts when the same source supports each of them. Keep duplicate facts, clarification topics, and search notes outside the reveal count.

Show available evidence with an incomplete status if the search falls short after the extra pass. A provider failure can also leave the result incomplete. The notebook keeps its usual search budget and its separate verdict-based scoring hand-off.

## Alternatives considered

- Finish after the first pass. This saves time and leaves more walks below the target.
- Keep searching until every walk reaches three. Public-source access and namesake ambiguity make the wait time and provider usage unpredictable.
- Count search notes or repeat a supported fact. Doing so would turn the count into a dialogue metric.

## Consequences

Sparse walks may take one extra retrieval pass. Players can end the walk at any time. Each actual reveal remains inspectable in the receipt, and the game can disclose gaps when providers or available evidence limit what it can find. Track the distinct reveal count and elapsed time in consented playtests. Use regression cases to check duplicate evidence, namesake isolation, provider failure, and the end-of-run cut-off.

[Campus session API](../../breadcrumbs/server/discovery/README.md#game-session-api)
