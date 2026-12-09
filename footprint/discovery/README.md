# Live search

Start with the [live search notebook](../../live_search.ipynb). It is a client of the same Node.js module the game can use. The workflow runs in process, with no application server or front-end dependencies.

## Run a local review

1. Use Node.js 24.18.0 and a Python 3 Jupyter kernel with IPython. For a new Python environment, run `python -m pip install jupyterlab ipykernel`. Open the notebook from the checkout in VS Code or run `python -m jupyterlab live_search.ipynb` from the repository root.
2. For live use, set `ADAPTION_API_KEY` in the environment or copy the adjacent `.env.example` to `.env.local` and enter your free-tier key there. Exa receives the quoted name and public search terms through its keyless hosted MCP endpoint. Adaption’s `gemma-4-26b-a4b-it` receives question-topic counts and the evidence needed for selection and grounding. Access and free allowances depend on the providers. Use an account with charging disabled for free-only runs.
3. Choose `MODE = "live"`, select **Run All**, and enter your own name and consent when prompted. If the originals point to one profile, review its findings straight away. Where the evidence leaves competing profiles, an NPC can ask up to two questions about a public event, project, or group. Reply **Not sure** or press Enter to finish the questions and review the leading profile’s provisional findings. For each finding, enter **mine**, **wrong**, or **unsure**.
4. To rehearse offline, use `MODE = "fictional"`. Enter *Harbour Showcase* and then *Lantern Loop* to see two questions and three independently reviewable passages from the fictional programme. *Paper Atlas* as the first answer selects the other namesake in a single question.

The workflow keeps the run in memory. Jupyter can save cell outputs. Use a working copy under the ignored `build/` directory to keep private results, or clear outputs and any personal input before saving the shared notebook. The automated tests run without credentials or network access.

```sh
node --test footprint/discovery/*.test.mjs
```

## Siang Woo’s integration

Import the workflow in the game’s **server**. Keep one handle per consenting player. The browser can submit the active prompt ID, the answer, and later a verdict. Read claims and evidence from the server-owned session.

```js
import { loadDiscoverySettings } from './footprint/discovery/settings.mjs';
import { createSearchSession } from './footprint/discovery/workflow.mjs';
import { prepareHandoff } from './footprint/discovery/handoff.mjs';

await loadDiscoverySettings();

// The game's session controller supplies these two callbacks.
async function reviewPlayer(name, consent, askPlayer, reviewFindings) {
  const search = createSearchSession({ name, consent, mode: 'live' });
  try {
    search.start();
    let state = await search.waitForInput();
    while (state.status === 'question') {
      const { promptId, text } = await askPlayer(state.sessionId, state.prompt);
      if (!search.answer(promptId, text)) throw new Error('Stale or invalid reply.');
      state = await search.waitForInput();
    }
    const verdicts = await reviewFindings(state.sessionId, state.findings);
    return prepareHandoff(state, verdicts);
  } finally {
    search.end();
  }
}
```

Start the workflow in the background at game entry so the player can roam. Keep the handle in the session controller and call `end()` on exit or cancellation, even before a question arrives. A new player or restart gets a fresh handle. Match prompt IDs to their originating session. A stale or repeated answer returns `false`.

| Value | Consumer behaviour |
| --- | --- |
| `status` | `idle` or `searching` allows play to continue. At `question`, present the current prompt. `complete` and `incomplete` both allow review of the available findings. A completed search can return zero. `ended` closes the session. |
| `prompt` | `{id, number, question, origin}`. Render the supplied wording only when the state is `question`. Origin is `model`, `fallback`, or `fictional`. If the first clue still fits competing profiles, a second question can ask what distinguishes them. A reply of **Not sure** or a blank answer ends the interview. |
| `findings[]` | Up to three distinct findings for the leading candidate. Each has `id`, `category`, `claim`, `line`, `attribution`, and `sources[]`. Every source carries a publisher label, a URL or fictional reference, and the supporting passage. Render the line as plain text and retain the source beside it. |
| `attribution` | `direct` means the original supports the claim, the full name and clue align, and the leading candidate has stronger evidence. `provisional` means the NPC attributes the claim to the source and the person could be a namesake. |
| `verdicts` | Map finding IDs to `mine`, `wrong-person`, or `unsure`. Missing verdicts remain `unreviewed`. Call `prepareHandoff` again after a correction. |

The notebook calls `node footprint/discovery/stdio.mjs` and exchanges one JSON command and response per line. Actions are `start`, `answer`, `review`, and `end`. A failed request returns `{ok:false,error}`. The JS interface above also supports taking a snapshot or cancelling an active search without waiting for a network response.

## Ethan’s integration

Pass `handoff.scoreInputs` directly to `rank(findings)` in the vulnerability-ranking branch. Keep `handoff.findings` alongside the score for the UI and debrief. The hand-off includes the session ID, mode, completion status, and reason. Recompute from the current verdicts whenever the player corrects a match.

| Ranker field | Source |
| --- | --- |
| `id`, `claim` | The original finding’s stable ID and supported claim |
| `category` | Explicitly credited employment and education use `employer` and `school`. Projects, talks, creative credits, and other public activities map to the ranker’s `other` category. `discoveryCategory` preserves the original classification. |
| `sourceUrl`, `sourceType` | The first cited original and its publisher. `sources` retains every supporting passage. |
| `confidence` | `1` only when the player explicitly confirms ownership of this live finding. `confidenceBasis` records `player-confirmed`. The discovery engine expresses its own judgement in the categorical `attribution` field. |

Only confirmed **live** findings enter `scoreInputs`. Fictional, unreviewed, rejected, and uncertain findings remain available for review. The ranker owns the vulnerability weights, combinations, and score. An empty scoring input means there was no eligible evidence in this session.

## Evidence and coverage

Discovery checks the original pages for credits containing the complete input name before deciding whether to ask a question. It uses volunteered clues to refine the search and rank competing profiles. If the player is unsure, it presents up to three distinct passages from the leading profile for individual review. Unresolved matches are provisional. If no original contains an eligible credit, the run returns zero findings. A labelled fallback question is available when model wording is unavailable or unsuitable. Provider failures can leave the run incomplete with usable evidence.

When an answer cannot distinguish two candidates, the ranking considers corroborating originals, member links labelled with the full name, and grounded credits. An exact tie keeps the original search order. A provisional finding can still be reviewed and confirmed individually.

The offline fixture tests the conversation and evidence flow. Accuracy for real names depends on source coverage and namesake ambiguity. When evaluating a live session, count the player’s verdicts and record incomplete coverage separately.
