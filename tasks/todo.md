# HackRift V1 team checklist

[Implementation plan, shared interface, and demo scripts](plan.md) · [Approved specifications](../spec/capability-map.md)

Each task has one owner. Every numbered prerequisite belongs to that owner. Local checks use the shared examples in the plan. The final section records tests that exercise more than one person’s work. File hints are relative to the prototype’s `breadcrumbs/` directory or describe proposed adjacent files. S covers one or two files and M covers three to five.

This checklist records the original division of work and proposed acceptance checks. The live campus guide and session API describe the integrated behaviour. [Playtest](../breadcrumbs/README.md#playtest) · [Session API](../breadcrumbs/server/discovery/README.md#game-session-api)

## Jiro’s workstream

### T1 Compare live discovery approaches

**Owner:** Jiro

**Dependencies:** None

**Scope:** S · **Likely files:** Discovery adapter and trial notes

- [ ] **Acceptance.** Compare two approaches with the same consenting volunteer, inputs, and time window. Record distinct supported findings, duplicates, unresolved matches, and time to first verified finding.
- [ ] **Verify locally.** Use a local caller. Inspect each claimed discovery with the volunteer at its exact source. A trial with no verified result can still inform the comparison. Record its outcome.

### T4 Handle the live search lifecycle

**Owner:** Jiro

**Dependencies:** T1

**Scope:** S · **Likely files:** Discovery adapter and its tests

- [ ] **Acceptance.** Handle start, completion, interruption, and session end. An interrupted run preserves verified evidence and reports incomplete coverage.
- [ ] **Verify locally.** Use a local caller that models the session gate. Inspect the provider input on an authorised start and confirm it receives only the bound name and URL. Interrupt after one result and deliver a late event from the old session. Check session isolation.

### T7 Resolve attribution and preserve supporting pages

**Owner:** Jiro

**Dependencies:** T4

**Scope:** S · **Likely files:** Discovery adapter and evidence examples

- [ ] **Acceptance.** Unresolved matches produce a neutral prompt. Answer and skip have distinct outcomes. Duplicate records collapse and a combined claim keeps every supporting source.
- [ ] **Verify locally.** Use fictional same-name candidates. Skip once, then answer in a fresh session. Remove one essential source from a two-source claim and verify that the claim is withheld.

### T10 Own prepared replay and the discovery-failure test

**Owner:** Jiro

**Dependencies:** T4, T7

**Scope:** M · **Likely files:** Replay loader, sample data, and discovery-failure test

- [ ] **Acceptance.** Supply replay and fictional runs independently of the live provider. A replay preserves the original source evidence. A failed live run retains its own mode, evidence, and incomplete status.
- [ ] **Verify locally.** Using the local caller, interrupt after one verified finding. Explicitly start a fresh replay with the provider disabled. Compare mode, session IDs, sources, and results across both runs. Test the fictional option separately.

## Siang Woo’s workstream

### T2 Build the playable route and screens

**Owner:** Siang Woo

**Dependencies:** None

**Scope:** M · **Likely files:** index.html, game.js, and debrief view

- [ ] **Acceptance.** Display mode, two walkable landmarks, one approachable NPC, and a debrief using the shared fictional example. The player can dismiss the line and resume walking with voice disabled.
- [ ] **Verify locally.** Use local data to walk from the Food Court to Campus Green, end after the first encounter, and open the illustrative source.

### T5 Wire the screens and game loop to the session

**Owner:** Siang Woo

**Dependencies:** T2

**Scope:** M · **Likely files:** Frontend session adapter, game.js, and debrief view

- [ ] **Acceptance.** Own the real UI bindings for start, snapshot updates, NPC lines, and end. The debrief displays all available findings exactly once. A pending session leaves the player free to roam.
- [ ] **Verify locally.** Inject a session double that records calls. Check consent and start, emit zero, one, two, and three assessed findings, then end early. For three ready findings verify the preferred 3, 2, 1 order. Inspect the full snapshot rendered at exit.

### T8 Wire clarification prompts and fallback choices

**Owner:** Siang Woo

**Dependencies:** T5

**Scope:** S · **Likely files:** Frontend session adapter and encounter UI

- [ ] **Acceptance.** Read `pendingClarification` from the snapshot, display its `question`, and submit the answer or skip with its `promptId`. Show incomplete status on failure and require an explicit choice to start replay or fictional mode.
- [ ] **Verify locally.** Drive both clarification branches and an interrupted session from a local double. Check the question appears, the callback receives its ID, and a `null` prompt dismisses the NPC question. Check the new mode label and cleared results on restart.

### T11 Check presentation on the demo machine

**Owner:** Siang Woo

**Dependencies:** T8

**Scope:** S · **Likely files:** Encounter UI and voice presentation

- [ ] **Acceptance.** Text remains usable when voice fails. The fictional walk remains usable under delayed discovery. Record where first verification and the third assessment become visible.
- [ ] **Verify locally.** Run silent, delayed, and early-exit examples with the local session. Use fictional material for projector checks pending the display decision. At the shared demo, select Ethan’s actual session through the adapter used in T5.

## Ethan’s workstream

### T3 Build the session model and discovery connection

**Owner:** Ethan

**Dependencies:** None

**Scope:** M · **Likely files:** Session module, discovery interface binding, and session tests

- [ ] **Acceptance.** Expose the UI operations from the plan. For live runs, bind the host-confirmed identity server-side, check consent, and start discovery once for the bound pair. Expose `pendingClarification`, forward its answer or skip once, clear it, and return all available evidence at session end. Keep mode and session ID intact across the flow.
- [ ] **Verify locally.** Use an in-memory discovery provider and a local UI caller. Attempt direct live starts with no binding, no consent, and a substituted name or URL. Verify zero provider calls. Retry with the bound pair and consent and verify one call across duplicate starts. Exercise answer and skip separately and inspect prompt delivery, clearing, and rejection of stale replies. Check prepared modes and the full two-record snapshot on early exit. Start afresh and reject late results from the prior session.

### T6 Prepare rubric calibration

**Owner:** Ethan

**Dependencies:** None

**Scope:** S · **Likely files:** Assessment examples and rubric notes

- [ ] **Acceptance.** Draft consequence and evidence criteria, classify fictional cases, and prepare a blind copy for the second reviewer. Keep the scoring method open until team review.
- [ ] **Verify locally.** Apply the draft to a sparse consequential case, a completed empty search, and an interrupted search. Record the supporting evidence and any ambiguous rules. Collect the second independent judgement at the assessment checkpoint.

### T9 Generate grounded lines and assessed debrief data

**Owner:** Ethan

**Dependencies:** T3, T6

**Scope:** M · **Likely files:** Dialogue, assessment, and debrief modules and focused tests

- [ ] **Acceptance.** Generate lines traceable to a finding ID and its sources. Return rationales, coverage, and available actions for the full session. Use illustrative priority bands until the rubric is approved.
- [ ] **Verify locally.** Exercise the session directly with five findings, one reveal, and reversed arrival order. Verify each line against its source, both sources for a combined claim, the unchanged assessment, and distinct empty and interrupted outcomes.

### T12 Dry-run the pitch and test script

**Owner:** Ethan

**Dependencies:** T9

**Scope:** S · **Likely files:** Rehearsal script and notes

- [ ] **Acceptance.** Prepare the pitch and a pass/fail record for prepared, replay, and live modes. Identify which claims need verification on the integrated build.
- [ ] **Verify locally.** Dry-run the session with the local provider and caller. Include a failed search followed by explicit replay selection. Leave integrated outcomes open for the joint rehearsal.

## Shared demo checks

- [ ] **First playable loop.** Siang Woo connects the UI to Ethan’s real session with fictional findings. Walk, reveal one, end early, and inspect both sources. Repeat in reverse order.
- [ ] **Private live walkthrough.** Run the same UI and session with Jiro’s live provider. The volunteer checks an independently discovered source against the NPC line and debrief. Record live evidence and timing separately.
- [ ] **Attribution and assessment.** Trace the same prompt ID from discovery through the session snapshot to the NPC and back. Exercise answer and skip separately and verify the prompt clears. Ethan and a second teammate independently classify the same examples and review disagreements before approving a rubric.
- [ ] **Submission rehearsal.** Jiro demonstrates the discovery-failure test and starts a labelled prepared replay. Siang Woo operates the game and checks the UI bindings. Ethan checks scoring, coordinates the pitch, and records results by mode. Review the public display policy and measured timings before a projected live run.
