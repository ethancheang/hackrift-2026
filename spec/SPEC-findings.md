# Findings | V1 specification

**Status:** Approved for V1 on 8 December 2026. **Depends on:** [Session](SPEC-session.md). See the [approved map and shared commands, structure, and conventions](capability-map.md).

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
