# HackRift Breadcrumbs V1 capability map

**Status:** Capability map approved by the team on 8 December 2026. The team also approved the six linked V1 specifications.

## Current implementation

Live campus play uses name-only consent, at most two evidence-backed yes/no questions, and a source-backed receipt. The game looks for three distinct reveals and can report incomplete coverage. The approved V1 plan below records the earlier prototype scope, including host binding and prepared modes. [Campus implementation](../breadcrumbs/README.md) · [Coverage decision](../docs/decisions/001-campus-reveal-coverage.md)

## Product intent

A player who has been active online walks through a crowded SIT Campus Heart. A stranger mentions a detail the player never supplied. The player can trace it to its public source, see why it might matter, and decide whether to change anything. People worldwide with a public trail are the primary audience. University students are a secondary audience. A player who understands the finding and chooses to keep it public has achieved the intended outcome.

## Capabilities

| Module | Responsibility | Depends on |
|---|---|---|
| [`session`](SPEC-session.md) | Bind the volunteer’s host-confirmed name and LinkedIn URL to a live session and require their consent before discovery, or start a labelled prepared session. | None |
| [`playable-space`](SPEC-playable-space.md) | Provide the campus geometry, movement, third-person camera, crowd, and reachable places for encounters. | None |
| [`findings`](SPEC-findings.md) | Discover and connect evidence, resolve attribution where possible, and supply source-backed findings or clearly identified prepared data. | `session` |
| [`exposure-assessment`](SPEC-exposure-assessment.md) | Assess the potential consequences of attributed findings and explain the judgement and limits of the search. | `findings` |
| [`npc-encounters`](SPEC-npc-encounters.md) | Present clarification questions and grounded dialogue in the world, with a softer opening where feasible. | `playable-space`, `findings`, `exposure-assessment` |
| [`debrief`](SPEC-debrief.md) | Present the session evidence, assessment, exact sources, and practical choices, including findings the player never encountered. | `session`, `findings`, `exposure-assessment` |

**Build order.** Session and playable space can begin independently. Findings precede assessment. Encounters and debrief can proceed in parallel against the same prepared examples. Findings owns the attribution decision even when an NPC asks the question.

## Demo evidence

| Mode | What the team can demonstrate | Evidence to retain for review |
|---|---|---|
| Live self-search | From just a consenting volunteer's name and LinkedIn URL, the app discovers an additional public page that supports a detail about that person. | The volunteer can check the exact page against what the NPC said. Test with a teammate before the demo. A willing judge is the preferred on-stage volunteer. |
| Prepared replay | The game reproduces an earlier discovery and its downstream experience. | Identify the run as previously recorded and preserve its sources. The stage run demonstrates replay. |
| Prepared fictional example | The campus, encounter pacing, and debrief work with known inputs. | Label the example as fictional wherever a player could mistake it for a personal result. Its illustrative sources and outcomes belong to the example. |

For an impact test, invite a volunteer to predict what a stranger could learn, then ask them to identify a surprising finding and show which source supports it. Record feedback as a playtest outcome. An uneventful search is also a valid outcome.

## Shared engineering conventions for all six specifications

**Baseline.** The reference is [the prototype at `2f4a1a2`](https://github.com/ethancheang/hackrift-2026/tree/2f4a1a244d0059f58e03c112e0da94350f13b436). In the current checkout, the browser UI is in `breadcrumbs/client/index.html`, its scene and interactions are in `breadcrumbs/client/campus/game.js`, its receipt is in `breadcrumbs/client/ui/campus-receipt.js`, and its Node.js server is in `breadcrumbs/server/server.js`. The current version uses Node.js 24 and Three.js 0.160.0. Each spec describes a responsibility and leaves the eventual application file layout to implementation.

**Commands.** From the repository root, run `npm --prefix breadcrumbs start` and open `http://localhost:8765`. From the repository root, inspect the pinned baseline with `git show --stat 2f4a1a2`. For a proposed commit, the repository whitespace check is `git diff --staged --check`. Run `npm --prefix breadcrumbs test` to check the current implementation.

**Style.** Follow [the repository conventions](../CONTRIBUTING.md) and [EditorConfig](../.editorconfig). Use British English in team-facing material. The prototype uses JavaScript modules. For example, the existing scene setup makes its dependencies explicit:

```js
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
```

**Verification.** Each specification gives checks a reviewer can perform with fictional examples, controlled delayed or failed searches, or an opted-in live run. A prepared example can establish downstream behaviour. The discovery acceptance check needs independent live evidence. Proposed checks below are review criteria, not completed tests.

## Decisions reserved for team review

- **Scoring rubric.** How should the team classify potential consequences, handle ties or linked findings, and summarise the session? The prototype's weights and numerical scale are illustrative.
- **Public display policy.** Which details, source previews, clarification prompts, and NPC lines may appear on a projector or be spoken aloud? A category-only line followed by private inspection is one option.
- **Timing threshold.** Measure time to the first verified finding and to three assessed findings independently. Roughly ten seconds is a hypothesis. The final threshold and scheduling rule remain open.
- **Campus coverage.** The team has a Campus Heart plan from SIT Estates and awaits Campus Court. The minimum playtest route is specified. The final extent of the environment and the debrief layout remain design choices.
