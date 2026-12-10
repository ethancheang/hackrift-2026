# HackRift V1 implementation plan

**Status:** Proposed for team review, 8 December 2026. [Approved capability map](../spec/capability-map.md) · [Task checklist](todo.md)

This plan records the original HackRift V1 milestones, owners, and proposed checks. Use the current run guide and session contract for the integrated name-only campus game. [Run guide](../breadcrumbs/README.md) · [Session API](../breadcrumbs/server/discovery/README.md#game-session-api)

## First milestone

A player enters the prepared fictional demo, walks between two Campus Heart landmarks, hears or reads one grounded NPC line, and opens the debrief to see where it came from. In parallel, test the riskiest assumption privately: can a willing teammate verify a genuinely new source discovered from just their name and LinkedIn URL? A successful prepared run and a successful live run answer different questions.

## Three parallel workstreams

Each person owns both the prerequisite and the task that consumes it within their stream. Start T1, T2, and T3 together. The examples and interface below are available to all three from the outset. Each person can implement and test their stream locally. The combined tests later in this plan establish whether the pieces work together.

| Owner | First task and scope | Local task order |
|---|---|---|
| Jiro | Compare public-web discovery approaches on an opted-in volunteer. Own source attribution, coverage, prepared replay, and the discovery-failure test. | T1 → T4 → T7 → T10 |
| Siang Woo | Build the Campus Heart route and the player-facing screens. Own all wiring from onboarding, the game loop, clarification prompts, and the debrief to Ethan’s session data. | T2 → T5 → T8 → T11 |
| Ethan | Build the session model with a fictional source, draft the rubric, and generate grounded dialogue and debrief data. Own demo coordination. | Start T3 and T6 independently. Both feed T9, then T12. |

**Working base.** Use the prototype at `2f4a1a2` and the [V1 specifications in this PR](../spec/capability-map.md). Jiro owns the discovery adapter and replay data. Ethan owns the session, assessment, and dialogue modules, including connecting the session to the discovery adapter. Siang Woo owns the frontend session adapter, `breadcrumbs/client/index.html`, and the scene loop in `breadcrumbs/client/campus/game.js`. Each owner controls the connection on their side.

## Shared example and interface for day one

Use these illustrative values in each stream’s local tests. Nobody needs to deliver a fixture file before another person starts.

| Finding ID | Fictional source and supported claim | Example NPC line |
|---|---|---|
| `club-exhibition` | A labelled showcase programme lists the player as a poster exhibitor. | “I saw your poster at the showcase.” |
| `club-quiz` | A labelled club newsletter credits the player with writing quiz questions. | “You wrote the questions for the club quiz?” |

- **Live start.** For a live run, the host privately confirms the volunteer controls their signed-in profile and binds the name and URL to the session on the server. Ethan’s service checks this binding and consent before calling Jiro’s adapter with the bound pair. Siang Woo’s player UI cannot create or edit that binding. Prepared modes work without it.
- **Discovery to session.** A run carries a session ID, mode (live, replay, or fictional), and search state (pending, complete, or incomplete). A verified finding carries its ID, claim, origin, and exact source pages. A clarification event carries the session ID, `promptId`, and neutral `question`. Jiro tests these outputs with a local caller. Ethan can feed matching events into his session using an in-memory discovery adapter.
- **Session to UI.** The UI can start a mode with consent where applicable, subscribe to snapshots, answer or skip a prompt, and end a session. Each snapshot supplies the mode, search state, all available findings, and eligible NPC lines keyed by finding ID. It also carries `pendingClarification`, initially `null`. For example, `{ promptId: 'club-1', question: 'Did you exhibit at the student showcase?' }` lets the NPC render the question. For the current session and prompt ID, forward one answer or skip to discovery and publish a snapshot with the prompt cleared. Ignore replies for resolved prompts or previous sessions. Assessed entries carry a priority and rationale. Ending returns the full debrief at the cut-off, including sources and available actions. Siang Woo owns calling this interface from the screens and game loop. Ethan owns its implementation and exercises it with a small caller.
- **Wiring check.** Siang Woo uses an interchangeable local session with the same interface, including predictable delays, early exit, and a skipped clarification. At the shared walkthrough, Siang Woo selects Ethan’s real session implementation through the same frontend adapter. Fixture-only passes count as local checks. The combined walkthrough is the evidence for real integration.

## Shared checkpoints

These checks run when their inputs are available. Nobody pauses their own stream to wait for a checkpoint.

| Checkpoint | What the team combines | Evidence |
|---|---|---|
| First playable loop | Siang Woo’s real UI bindings and Ethan’s session model with the two fictional findings. Jiro’s live search can still be in progress. | Run the four-step walkthrough below and check the source for each finding. |
| Private live walkthrough | Jiro’s live provider, Ethan’s session, and Siang Woo’s connected game. | An opted-in teammate verifies a newly discovered page, a grounded NPC line, and the same source in the debrief. |
| Attribution and assessment | A same-name example, a two-source claim, and a session ended after one reveal. | Trace the answer or skip through all layers. Compare two independent rubric reviews and resolve or record disagreements. |
| Demo rehearsal | Jiro’s replay and failure test, Siang Woo’s presentation controls, and Ethan’s rehearsal script. | Record live, replay, and fictional results separately. Rehearse a provider failure and the volunteer’s explicit choice to start a new prepared session. |

## First end-to-end demo test

**Setup.** Ethan runs `npm --prefix breadcrumbs start` from the current checkout and opens `http://localhost:8765`. Siang Woo selects Ethan’s actual session model with the fictional provider through the frontend adapter. Use the two fictional findings above, disable live search and ElevenLabs, and leave the browser text visible. The prototype declares a start script only. Use runtime checks from the checklist until the implementation introduces focused tests.

1. **Enter.** Siang Woo selects the prepared fictional session without supplying an identity. Jiro verifies that its mode label persists into the world and that no live search request is made.
2. **Encounter.** Siang Woo walks the two-landmark route, lets one NPC approach, checks the line against the showcase source, dismisses it, and resumes walking.
3. **Finish early.** End the session after that encounter. Ethan checks that the debrief contains both available findings exactly once, the source for each, and an applicable action. Jiro opens the illustrative source and checks that it supports the line.
4. **Repeat.** Start a fresh session, deliver the findings in reverse order, and finish again. The evidence and any fixture assessments are identical. Record the mode, pass/fail, and first failing step. The team can call the prepared loop demonstrated when all four steps pass.

**First live end-to-end pass.** Repeat privately with an opted-in teammate once the live provider, session, and UI bindings are available. Ask what they expect a stranger to learn. Start with their name and LinkedIn URL. Have the host confirm and bind the volunteer’s profile privately. Check that substituting a different URL despite opt-in makes zero discovery requests, then start with the bound pair and verify one request. Walk while the search is pending. The pass requires one newly discovered page the volunteer did not supply, an NPC line grounded in it, and the same evidence in the debrief. Ask the volunteer to open the source and explain what it revealed. Record the mode, timing, and outcome, including whether anything surprised them. If the search finishes empty or fails, record that actual result and test the separately labelled fallback. Leave live discovery unverified until a genuine run passes.

## Decisions and time budget

- **Scoring rubric.** Ethan leads the rubric review. Ethan and Jiro independently assess the same fictional cases. The team reviews disagreements before adopting bands, tie rules, or an overall score. Fixture priorities support testing reveal order in the meantime.
- **Public display policy.** Rehearse with fictional material on the projector and keep volunteer trials private while this is open. The team must decide what may appear or be spoken before inviting a judge to share a live run publicly.
- **Timing threshold.** Measure time to first verified finding and to three assessed findings separately. Compare earliest useful dialogue with uninterrupted roaming. Ten seconds remains a hypothesis.
- **Scope under pressure.** Aim for the prepared loop and a private live attempt on 8 December, followed by integration and rehearsal on 9 December. Leave time before the 10 December, 11:00 am Singapore submission deadline. Protect source verification, mode labels, and the playable loop first. Campus Court, further Blender detail, additional dialogue, and voice polish can follow. [HackRift Devpost](https://hackrift-2026-online.devpost.com/)
