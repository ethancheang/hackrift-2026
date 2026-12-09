# Live search

Start with the [live search notebook](../../live_search.ipynb). It is a client of the same Node.js module the game can use. The workflow runs in process, with no application server or front-end dependencies.

## Run a local review

1. Use Node.js 24.18.0 and a Python 3 Jupyter kernel with IPython. For a new Python environment, run `python -m pip install jupyterlab ipykernel`. Open the notebook from the checkout in VS Code or run `python -m jupyterlab live_search.ipynb` from the repository root.
2. For live use, set `EXA_API_KEY` and `ADAPTION_API_KEY` in the environment or copy the adjacent `.env.example` to `.env.local` and enter your keys there. Exa receives the quoted name and public search terms. An Exa key uses your account’s allowance. Keyless requests share the free service limit. Adaption’s `gemma-4-26b-a4b-it` receives the eligible public options for a question and the evidence needed for selection and grounding. Access and free allowances depend on the providers. Use an account with charging disabled for free-only runs.
3. Choose `MODE = "live"`. Enter `FIRST_NAME`, optional `MIDDLE_NAME`, and `LAST_NAME`. Keep compound names together in their field. When you enter a first name at runtime, press Enter to skip the middle name. A single-name user can also leave the last name blank. Select **Run All** and check the full search name before giving consent. The NPC addresses you by your first name, including every part of a compound first name.
   If the originals point to one profile, review its findings straight away. Where the evidence leaves competing profiles, an NPC can ask up to two questions about a public event, project, or group. Each Singlish question asks about a specific public credit. Reply **yes** or **no**. Other replies keep the current question open. For each finding, enter **mine**, **wrong**, or **unsure**.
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
async function reviewPlayer({ firstName, middleName, lastName }, consent, askPlayer, reviewFindings) {
  const search = createSearchSession({ firstName, middleName, lastName, consent, mode: 'live', reviewFocus: 'personal' });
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

Pass the name parts as strings. `firstName` and `lastName` are required fields. A single-name user can supply `lastName: ""`. Omit `middleName` or supply an empty string to skip it. For example, first name **Mira**, middle name **Jade**, and last name **Vale** give the search the full name **Mira Jade Vale**. The NPC addresses the player as **Mira** in questions and reveals. Exa automatically searches each of the six complete permutations as a quoted phrase. Two shorter first-and-last orders can lead to originals. Each eligible original must credit a complete supplied order. With no middle name, two distinct parts produce two orders. Repeated parts produce fewer distinct queries.

| Value | Consumer behaviour |
| --- | --- |
| `status` | `idle` or `searching` allows play to continue. At `question`, present the current prompt. `complete` and `incomplete` both allow review of the available findings. A completed search can return zero. `ended` closes the session. |
| `prompt` | `{id, number, question, origin}`. Render the supplied wording only when the state is `question`. Origin is `model`, `fallback`, or `fictional`. Submit **yes** or **no**. A second question can distinguish profiles still competing after the first reply. A blank or unrecognised reply returns `false` and leaves the same prompt open. |
| `findings[]` | Up to three distinct findings for the leading candidate. Each has `id`, `category`, `claim`, `line`, `attribution`, and `sources[]`. Every source carries a publisher label, a URL or fictional reference, and the supporting passage. Render `line` as NPC dialogue. Present `claim`, each source’s full `matchedName` when available, the original passage, and the citation in the evidence view. |
| `attribution` | `direct` means the original supports the claim, the full name appears, and the player recognised its distinguishing credit. `provisional` means the NPC attributes the claim to the source and the person could be a namesake. |
| `verdicts` | Map finding IDs to `mine`, `wrong-person`, or `unsure`. Missing verdicts remain `unreviewed`. Call `prepareHandoff` again after a correction. |

The notebook calls `node footprint/discovery/stdio.mjs` and exchanges one JSON command and response per line. A `start` command takes the same `firstName`, `middleName`, `lastName`, `mode`, and `consent` fields as `createSearchSession`. Subsequent actions are `answer`, `audit`, `review`, and `end`. After matching, `audit` returns the questions and answers, sourced findings, and filtered-out findings. For structured searches, `audit.bylineSearches` records the queried spelling, whether it was a shortened lead, the request status, the raw hit count, and the cited URLs. An original’s `matchedName` preserves its printed byline. A failed request returns `{ok:false,error}`. The JS interface above also supports taking a snapshot or cancelling an active search without waiting for a network response.

## Ethan’s integration

Pass `handoff.scoreInputs` directly to `rank(findings)` in the vulnerability-ranking branch. Keep `handoff.findings` alongside the score for the UI and debrief. The hand-off includes the session ID, mode, completion status, and reason. Recompute from the current verdicts whenever the player corrects a match.

| Ranker field | Source |
| --- | --- |
| `id`, `claim` | The original finding’s stable ID and supported claim |
| `category` | Explicitly credited employment and education use `employer` and `school`. Projects, talks, creative credits, and other public activities map to the ranker’s `other` category. `discoveryCategory` preserves the original classification. |
| `sourceUrl`, `sourceType` | The first cited original and its publisher. `sources` retains every supporting passage. |
| `confidence` | `1` only when the player explicitly confirms ownership of this live finding. `confidenceBasis` records `player-confirmed`. The discovery engine expresses its own judgement in the categorical `attribution` field. |

Only confirmed **live** findings enter `scoreInputs`. Fictional, unreviewed, rejected, and uncertain findings remain available for review. The ranker owns the vulnerability weights, combinations, and score. An empty scoring input means there was no eligible evidence in this session.

## Following a clue and voicing a finding

The notebook and the integration example use `reviewFocus: 'personal'`. The shortlist favours sourced personal experiences, sports, and hobbies. A personal finding with a work connection or an explicit request to vote, buy, or register has lower priority. A public URL by itself says little about the author's intention. The audit preserves the broader evidence for inspection. Callers that omit `reviewFocus` receive the broader selection.

Personal searches pair each principal quoted name order with Instagram, Facebook, YouTube or TikTok, personal blogs, and hobby or sports terms. With a middle name, both shorter forms also search those channels as leads, and the other complete permutations search for personal interests. Search previews can identify originals to read. A reveal requires evidence on the original. A documented activity can lead to one further search, and an independent link must establish that a new source refers to the same person. Private posts and login-only pages can leave gaps.

An answered question consumes the credit used to identify the player. For example, after a player confirms attending an event, a paraphrase of that attendance stays in the audit with `identityQuestionNumber` and an empty NPC line. A different claim from the same page can still qualify, such as a documented sporting result. `audit.findings` and `audit.filteredOut` expose the full review inventory independently of the three-finding limit in the playable snapshot.

The live workflow can search one step beyond a retrieved original. For example, a named athletics record supplies a discipline for an exact-name search. The audit's `followUpEvidence` entries record the clue, supporting passage, source URL, and basis. A candidate who shares a sport remains a separate candidate until the sources link the records. A host can pass `confirmedSourceUrls` when the player has already identified particular originals as theirs. The ordinary notebook flow starts with just the name fields.

Existing live self-search consent covers eligible first-person material that the player published. The caption adapter recognises signed posts about old photos, family photos, and some shared hobbies. It reads the author's words and keeps the relevant excerpt alongside its link. A source's optional `exposure` explains what someone could learn from that disclosure. Bulk roster runs review public credits.

The notebook's self-search also checks for signed birthday or email disclosures. A recognised disclosure produces an `audit.selfExposures` entry containing its kind, byline, original URL, and whether the player confirmed that source. Unconfirmed bylines remain leads. The page body is discarded before model assessment, NPC dialogue, and scoring. The audit stores no birthday or email value. Public roster searches use hobby and activity queries.

Look at each reveal's `dialogueStatus`. A `generated` line was written by Gemma and passed the grounding checks. A `source-fallback` line uses the available evidence when generation or verification fails. For `withheld`, display the evidence for review and skip speech. The player's full byline belongs in the evidence panel. Speak only the supplied `line`. See the [findings design and acceptance criteria](../../spec/SPEC-findings.md).

## Evidence and coverage

Discovery checks the original pages for credits containing the complete input name before deciding whether to ask a question. A yes retains candidates with evidence for the stated credit. A no removes those candidates. After up to two questions, the workflow presents up to three distinct findings from the leading compatible profile for individual review. Unresolved matches are provisional. If no original contains an eligible credit, the run returns zero findings. A labelled fallback question is available when model wording is unavailable or unsuitable. Provider failures can leave the run incomplete with usable evidence.

When multiple compatible candidates remain, the ranking considers corroborating originals, member links labelled with the full name, and grounded credits. An exact tie keeps the original search order. A provisional finding can still be reviewed and confirmed individually.

The offline fixture tests the conversation and evidence flow. Accuracy for real names depends on source coverage and namesake ambiguity. When evaluating a live session, count the player’s verdicts and record incomplete coverage separately.

## Local roster review

Use an ignored folder such as `build/roster-review/` for the roster, source checkpoints, and Markdown report. Save `roster.json` there as an array of objects. An entry accepts `firstName`, optional `middleName`, and `lastName`. Existing single-name-string and given/family records remain readable. Other optional fields are `group`, an organisation or public work `hint`, and a public `profileUrl`. Use `searchName` only for a supplied alternate full spelling. In a new structured entry, that byline is searched in addition to the complete name orders if it is distinct. Legacy entries keep their original byline override. To collect the new searches for previously reviewed people, use a fresh local folder. The original folder retains its actual queries, decisions, and citations.

If the reviewer can confirm the intended employer, add `confirmedOrganisation` to the entry. For a known creative or academic project, use `confirmedProject` instead. These constraints work on existing checkpoints and require a named original crediting the person with the employer or project. Eligible credits from other candidates appear under filtered-out findings. A reviewed source supplement may include `excludedFindings` from an earlier search for the original full spelling when the reviewer approves an alternate spelling. Use the same claim, category, original passage, and source URL as for other reviewed findings. To preserve reviewer notes such as a spelling correction, save them alongside the checkpoints in `review-notes.md`.

```sh
node footprint/discovery/roster-review.mjs collect build/roster-review/roster.json
node footprint/discovery/roster-review.mjs review build/roster-review/roster.json
node footprint/discovery/roster-review.mjs issue build/roster-review/roster.json 1 1
node footprint/discovery/roster-review.mjs answer build/roster-review/roster.json 1 1 yes
```

For a new roster, `collect` searches the public social and hobby channels in both name orders. It can read a supplied profile as an identity reference. Older checkpoints retain their original searches and review scope. The driver saves each search once and writes the current questions to `findings-review.md`. Rerun `review` to resume. Use `issue` to preserve the exact prompt when you ask it. The final command records the reviewer’s actual reply to question 1 for person 1. The Markdown lists each retained or filtered credit with its source. Career-only credits stay available for inspection. Public roster answers are the reviewer’s assessment, separate from a player’s own consent or scoring verdicts.
