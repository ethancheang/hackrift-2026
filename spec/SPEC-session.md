# Session | V1 specification

**Status:** Approved for V1 on 8 December 2026. **Depends on:** None. See the [approved map and shared commands, structure, and conventions](capability-map.md).

## Current implementation

The campus game accepts a first name, an optional middle name, a last name, and consent to a live self-search. The API issues a temporary session ID and accepts yes/no replies to the current question. A finished receipt ends the session. Host-bound profile URLs, prepared modes, and skip controls below belong to the approved prototype specification. [Current session API](../breadcrumbs/server/discovery/README.md#game-session-api)

## Objective and interface

Let a player knowingly choose between exploring their own public trail and experiencing a prepared demonstration. Live onboarding asks for their name and LinkedIn URL and describes the public search and how its results will be used in the game. Age and gender are unnecessary for this flow.

Supply the selected mode to findings, the game, and the debrief. A prepared session identifies its material as a replay or a fictional example. Ending the session establishes the cut-off for the debrief. Starting again creates a fresh session.

For a live hackathon run, the volunteer privately shows the demo host their own signed-in LinkedIn profile with its edit control. The host binds the confirmed name and profile URL to this session through a host-only control. The session service keeps that binding server-side, checks opt-in and the submitted pair at start, and supplies the bound pair to discovery. Ending the session expires the binding. Prepared sessions need no identity check.

When findings requests clarification, the session snapshot exposes `pendingClarification` as either `null` or `{ promptId, question }`. The NPC displays the neutral question. For the active session and matching prompt ID, the session forwards one answer or skip to findings and clears the prompt in the next snapshot. Duplicate or stale replies have no effect. Findings owns the attribution decision.

## Acceptance and verification

1. With a recording discovery provider, attempt a live start without a host binding, without consent, and with a substituted name or URL sent directly to the service after confirmation. Each attempt produces zero provider calls. With consent and the confirmed pair, starting twice produces one call for that session. After session end, attempt to reuse its binding in a fresh session and verify zero calls.
2. Start a prepared fictional session without entering a real identity. The mode is visible before entry, during play, and at the debrief. Repeat with a labelled replay.
3. Simulate a failed live search. The session records an incomplete search. If the volunteer chooses a prepared demo, the game identifies the new mode and keeps its findings separate.
4. End a live session and start a different session. Its dialogue and debrief contain only findings belonging to the current session.
5. Emit a neutral question for a fictional same-name case. Verify the same ID and question reach the UI, then answer and observe one reply at discovery and a cleared snapshot. Repeat with skip, then replay the old reply and verify it cannot resolve a later prompt.
6. Attempt to create or replace the host binding from an ordinary player session. Verify that the service rejects the attempt and preserves the original binding.

## Boundaries and open questions

- **Always** use affirmative opt-in before a live self-search and preserve the source of the session's data.
- **Ask the team** how consent and presentation controls should work for projected or voiced details. The public display policy is open.
- **Never** silently substitute prepared data into a live result. Accounts and searches on other people are outside V1.
