# Debrief | V1 specification

**Status:** Approved for V1 on 8 December 2026. **Depends on:** [Session](SPEC-session.md), [findings](SPEC-findings.md), and [exposure assessment](SPEC-exposure-assessment.md). See the [approved map and shared commands, structure, and conventions](capability-map.md).

## Current implementation

After a finished or incomplete search, the receipt preserves matched facts and citations. It marks which findings reached an encounter, labels provisional matches, and can show an estimated exposure score. Ending during discovery or a question returns an interrupted receipt. The optional remediation actions and prepared examples below remain part of the earlier proposal. [Current receipt contract](../breadcrumbs/server/discovery/README.md#game-session-api)

## Objective and interface

Answer the player's questions at the end of the walk: What did this session find? Where did each detail come from? Which detail deserves my attention, and what could I do about it? Read the full set of attributed findings available at session end, the assessment, the search status, and the mode. Make the exact source or sources inspectable and offer a practical action appropriate to the source. A player can also keep the information public.

## Acceptance and verification

1. Supply five findings, reveal one in the world, and end the session. The debrief includes all five exactly once, with source evidence, an assessment explanation, and an applicable action. Replay the same five with a different encounter order and verify the same assessment.
2. Inspect a finding supported by two public pages. The player can reach both exact pages and see what each contributed. A prepared replay identifies its earlier evidence; fictional examples retain their illustrative labels.
3. Compare a completed empty search, an interrupted search with one verified finding, and a completed sparse search. Each reports its actual coverage. The interrupted session retains the verified finding. None implies that the player is safe.
4. Ask a volunteer to explain how the NPC knew one detail and what they could do about it. They can find the evidence and finish without changing any settings.

## Boundaries and open questions

- **Always** preserve mode, coverage, and evidence when the UI is refined. An early exit must not turn the encounter count into an exposure score.
- **Ask the team** how to display the eventual exposure assessment and which details or source previews can be shown on a projector. The rubric, public display policy, and final layout remain open.
- **Never** imply that the game removed information or that making a change is required to succeed. Automated remediation is deferred.
