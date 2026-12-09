# Findings | V1 specification

**Status:** Approved for V1 on 8 December 2026. **Depends on:** [Session](SPEC-session.md). See the [approved map and shared commands, structure, and conventions](capability-map.md).

## Current implementation

The live workflow starts from a consented name. It checks original public pages and can use grounded work, education, and other public credits. Provisional claims can appear in source-attributed dialogue and the receipt. The campus workflow looks for three distinct sourced reveals and reports any shortfall. The earlier host-binding and skip requirements below document the approved prototype. [Current evidence and coverage](../breadcrumbs/server/discovery/README.md#evidence-and-coverage) · [Coverage decision](../docs/decisions/001-campus-reveal-coverage.md)

## Objective and interface

Find public evidence about a consenting player beyond the profile they supplied. AI can connect details across sources where the evidence supports the connection. Each attributed finding carries a stable identity within the session, a supported claim, the exact supporting page or pages, and its live or prepared origin. Consumers must be able to distinguish pending, completed, and incomplete searches.

When an initial match is ambiguous, request a neutral clarification before gathering more about that candidate. Send its prompt ID and question to the session. Accept an answer or skip for that session and prompt ID. The NPC receives the question through the session snapshot. Findings decides whether the available evidence supports attribution. Unresolved material stays out of personal dialogue, scoring, and the debrief.

## Acceptance and verification

1. Start an opted-in live run with the teammate’s host-confirmed name and LinkedIn URL from the session service. The app discovers at least one additional public page they never supplied in this test; the teammate can open it and verify the detail. This is a demonstration criterion for a pretested volunteer, not a guarantee for every player.
2. Use a fictional same-name case. The game asks a neutral question without revealing another person's private details. A skip or inconclusive answer leaves the candidate unresolved. A clarifying answer only releases claims supported by the matched sources.
3. Use a claim that depends on two pages. Both sources travel with it. Drop one necessary source and verify the unsupported connection is withheld. Repeated retrieval of the same evidence does not create duplicate findings.
4. Run a completed empty search and an interrupted search. Consumers can distinguish the two. In prepared mode, simulate unavailable live search and verify the fixture or replay still loads with its original label.

## Boundaries and open questions

- **Always** preserve evidence and provenance through the end of the session. Sources in a fictional example must be recognisable as illustrative.
- **Ask the team** what evidence is sufficient to resolve an ambiguous candidate and which neutral prompts are suitable for public display.
- **Never** promote an AI guess or a name match alone to an attributed claim. Comprehensive same-name resolution and exhaustive web coverage are deferred.

## Evidence-led discovery and personal dialogue

The player enters their first, middle (optional), and last names and consents to a self-search. The first pass looks for the full name on original pages. A later search can use a named public activity from an original, such as a race, club project, or event. Searching both name orders and keeping compound names intact improves coverage.

| Responsibility | Evidence required | Result |
| --- | --- | --- |
| Search for a related page | A clue attributable to a full name on an original | Record the clue, originating URL, and reason for the next query. Bound expansion to one hop. |
| Link the page to the player | A source-specific player confirmation or an attributable link that identifies the same profile | Keep the evidence for the link. A common sport, surname, or copied article can guide retrieval but cannot establish identity by itself. |
| Review a personal disclosure | An attributable, first-person original, with enough text to support the particular fact | A signed caption can establish that its author shared a photo. Descriptions of people pictured, photographic dates, and family identities require their own evidence. Keep only the excerpt needed for the claim. |
| Tell the player a finding | Grounded evidence for the claim and a supported match | Gemma writes a short Singlish line using the whole first-name field. A record of participation supports a line about attending. Congratulations for winning require a source recording a win. |
| Review an uncertain match | Public original with an unresolved identity | Give the reviewer the claim, byline, URL, and match status. Source-only language can describe what a page says. The individual verdict still controls scoring. |

The graph records relations between public sources, claims, and identity decisions. A search result is a lead; a fetched original supplies evidence. An explicit player confirmation applies to its own source or credit. Another person can still share the same name and interest. This follows the distinction between false links and missed links in record linkage and the distinction between attribution and derivation in provenance modelling. [UK government guidance on linkage quality](https://www.gov.uk/government/publications/joined-up-data-in-government-the-future-of-data-linking-methods/quality-assessment-in-data-linkage) · [W3C PROV primer](https://www.w3.org/TR/prov-primer/)

Run `node --test breadcrumbs/server/discovery/*.test.mjs` to check namesakes with a common clue, cancellation and provider failure, exact bylines, misleading dialogue, signed personal captions, and the local review tables. Review the notebook end to end with its fictional inputs before using a live account. Historical interviews retain their actual answers. Reports identify the origin of the NPC wording separately from the evidence for the claim.
