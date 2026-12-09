# Live search

Start with the [live search notebook](../../live_search.ipynb). It is a client of the same Node.js module the game can use. The workflow runs in process, with no application server or front-end dependencies.

## Run a local review

1. Use Node.js 24.18.0 and a Python 3 Jupyter kernel with IPython. For a new Python environment, run `python -m pip install jupyterlab ipykernel`. Open the notebook from the checkout in VS Code or run `python -m jupyterlab live_search.ipynb` from the repository root.
2. For live use, set `EXA_API_KEY` and `ADAPTION_API_KEY` in the environment or copy the adjacent `.env.example` to `.env.local` and enter your keys there. Exa receives the quoted name and public search terms. An Exa key uses your account’s allowance. Keyless requests share the free service limit. Adaption’s `gemma-4-26b-a4b-it` receives the eligible public options for a question and the evidence needed for selection and grounding. Access and free allowances depend on the providers. Use an account with charging disabled for free-only runs.
3. Choose `MODE = "live"`. Enter your given names in `GIVEN_NAME` and your family name in `FAMILY_NAME`, keeping multi-word names together in their field. Blank fields prompt at runtime. If you use a single name, enter it as your given name and press Enter at the family-name prompt. Set `NAME_ORDER = "family-first"` if your family name comes first in your public byline. The default is `"given-first"`. Select **Run All** and check the full name shown when giving consent.
   If the originals point to one profile, review its findings straight away. Where the evidence leaves competing profiles, an NPC can ask up to two questions about a public event, project, or group. Each Singlish question addresses the player by their full name and asks about a specific public credit. Reply **yes** or **no**. Other replies keep the current question open. For each finding, enter **mine**, **wrong**, or **unsure**.
4. To rehearse offline, use `MODE = "fictional"`. The example contains two namesakes. Try **yes**, then run the example again with **no** to compare which credits remain.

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
async function reviewPlayer({ givenName, familyName, nameOrder }, consent, askPlayer, reviewFindings) {
  const search = createSearchSession({ givenName, familyName, nameOrder, consent, mode: 'live' });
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

Collect both name fields as strings and pass them unchanged to the server. For a single name, send it in `givenName` and set `familyName` to the empty string. The optional `nameOrder` accepts `given-first` (the default) or `family-first`. For example, `givenName: "Jo Li"`, `familyName: "Tan"`, and `nameOrder: "family-first"` search for `"Tan Jo Li"`. That phrase determines which original credits qualify and how the NPC addresses the player. Existing callers can continue supplying a complete `name` in its original order.

| Value | Consumer behaviour |
| --- | --- |
| `status` | `idle` or `searching` allows play to continue. At `question`, present the current prompt. `complete` and `incomplete` both allow review of the available findings. A completed search can return zero. `ended` closes the session. |
| `prompt` | `{id, number, question, origin}`. Render the supplied wording only when the state is `question`. Origin is `model`, `fallback`, or `fictional`. Submit **yes** or **no**. A second question can distinguish profiles still competing after the first reply. A blank or unrecognised reply returns `false` and leaves the same prompt open. |
| `findings[]` | Up to three distinct findings for the leading candidate. Each has `id`, `category`, `claim`, `line`, `attribution`, and `sources[]`. Every source carries a publisher label, a URL or fictional reference, and the supporting passage. Render the line as plain text and retain the source beside it. |
| `attribution` | `direct` means the original supports the claim, the full name appears, and the player recognised its distinguishing credit. `provisional` means the NPC attributes the claim to the source and the person could be a namesake. |
| `verdicts` | Map finding IDs to `mine`, `wrong-person`, or `unsure`. Missing verdicts remain `unreviewed`. Call `prepareHandoff` again after a correction. |

The notebook calls `node footprint/discovery/stdio.mjs` and exchanges one JSON command and response per line. A `start` command takes the same `givenName`, `familyName`, `nameOrder`, `mode`, and `consent` fields as `createSearchSession`. Subsequent actions are `answer`, `audit`, `review`, and `end`. After matching, `audit` returns the questions and answers, sourced findings, and filtered-out findings. A failed request returns `{ok:false,error}`. The JS interface above also supports taking a snapshot or cancelling an active search without waiting for a network response.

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

Discovery checks the original pages for credits containing the complete input name before deciding whether to ask a question. A yes retains candidates with evidence for the stated credit. A no removes those candidates. After up to two questions, the workflow presents up to three distinct findings from the leading compatible profile for individual review. Unresolved matches are provisional. If no original contains an eligible credit, the run returns zero findings. A labelled fallback question is available when model wording is unavailable or unsuitable. Provider failures can leave the run incomplete with usable evidence.

When multiple compatible candidates remain, the ranking considers corroborating originals, member links labelled with the full name, and grounded credits. An exact tie keeps the original search order. A provisional finding can still be reviewed and confirmed individually.

The offline fixture tests the conversation and evidence flow. Accuracy for real names depends on source coverage and namesake ambiguity. When evaluating a live session, count the player’s verdicts and record incomplete coverage separately.

## Local roster review

Use an ignored folder such as `build/roster-review/` for the roster, source checkpoints, and Markdown report. Save `roster.json` there as an array of objects. An entry can use `givenName` and `familyName` with optional `nameOrder`, or supply its existing complete `name`. Other optional fields are `group`, an organisation or public work `hint`, and a public `profileUrl`. Use `searchName` only for a supplied alternate full spelling. The report labels that spelling and keeps the display name in NPC dialogue.

If the reviewer can confirm the intended employer, add `confirmedOrganisation` to the entry. For a known creative or academic project, use `confirmedProject` instead. These constraints work on existing checkpoints and require a named original crediting the person with the employer or project. Eligible credits from other candidates appear under filtered-out findings. A reviewed source supplement may include `excludedFindings` from an earlier search for the original full spelling when the reviewer approves an alternate spelling. Use the same claim, category, original passage, and source URL as for other reviewed findings. To preserve reviewer notes such as a spelling correction, save them alongside the checkpoints in `review-notes.md`.

```sh
node footprint/discovery/roster-review.mjs collect build/roster-review/roster.json
node footprint/discovery/roster-review.mjs review build/roster-review/roster.json
node footprint/discovery/roster-review.mjs issue build/roster-review/roster.json 1 1
node footprint/discovery/roster-review.mjs answer build/roster-review/roster.json 1 1 yes
```

The driver saves each original search once and writes the current questions to `findings-review.md`. Rerun `review` to resume. Use `issue` to preserve the exact prompt when you ask it. The final command records the reviewer’s actual reply to question 1 for person 1. The Markdown lists every eligible retained and filtered-out credit in the fetched evidence, including its source. Public roster answers are the reviewer’s assessment, separate from a player’s own consent or scoring verdicts.
