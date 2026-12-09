# Live search

Start with the [live search notebook](../../live_search.ipynb). The notebook starts a local Node.js subprocess and exchanges data over standard input and output. The game can import the same workflow module on its server.

## Level 1 data flow diagram

Footprint has two runnable paths on this branch. The notebook performs live discovery. The campus prototype plays prepared encounters. The two views below share one process numbering scheme. Rectangles represent external participants or services, rounded boxes represent processes, and cylinders represent data stores. Solid arrows carry data in the current implementation. The dashed arrow marks the integration hand-off.

### Live search and review

```mermaid
flowchart TD
    player["Player via notebook"]
    exa["Exa"]
    gemma["Adaption Gemma"]
    ranker["Vulnerability scoring integration"]
    session[("D1 · In-memory session evidence and decisions")]
    p1("1.0 · Start consented name search")
    p2("2.0 · Retrieve and check public originals")
    p3("3.0 · Match namesakes and check country evidence")
    p4("4.0 · Rank exposure and prepare NPC reveals")
    p5("5.0 · Record verdicts and prepare hand-off")

    player -->|"First, optional middle, and last name plus consent"| p1
    p1 -->|"Session and complete name variants"| p2
    p2 -->|"Broad name queries and original URLs"| exa
    exa -->|"Search hits, page text, or access failure"| p2
    p2 -->|"Eligible named excerpts"| gemma
    gemma -->|"Claim selections and evidence checks"| p2
    p2 -->|"Named credits, country evidence, citations, and coverage"| session
    session -->|"Named credits, candidate sources, and country evidence"| p3
    p3 -->|"Candidate profiles and supported affiliations"| gemma
    gemma -->|"Selected affiliation and Singlish wording"| p3
    p3 -->|"Up to two yes/no identity questions"| player
    player -->|"Yes/no answers"| p3
    p3 -->|"Grounded activity or linked social original"| p2
    p3 -->|"Match decision, answered clues, and exclusions"| session
    session -->|"Matched facts, identity clues, and redacted exposure types"| p4
    p4 -->|"Selected claims and supporting passages"| gemma
    gemma -->|"Proposed NPC wording and grounding checks"| p4
    p4 -->|"Cited reveals, ranked review, or coverage explanation"| player
    p4 -->|"Selected finding IDs, claims, citations, and session mode"| p5
    player -->|"Mine, wrong person, or unsure per finding"| p5
    p5 -->|"Reviewed findings and scoreInputs"| player
    p5 -.->|"Player-confirmed live scoreInputs"| ranker
```

The player supplies only their name as a search identifier. Stage 3 checks each candidate's stated base, country of origin, or competition region. It excludes claims linked to a candidate whose original places them overseas. An unknown country leaves the candidate eligible. Stage 4 selects up to three independent personal findings. With none available, it selects up to two facts the person stated on LinkedIn. The notebook can return fewer findings or an empty result. The kernel receives the scoring hand-off, and Jupyter can save the visible cell outputs locally.

### Prepared campus game

```mermaid
flowchart TD
    player["Campus player"]
    voice["ElevenLabs"]
    sample[("D2 · Bundled fictional findings and source examples")]
    replay[("D3 · Browser session storage")]
    p6("6.0 · Run campus encounters and voice NPC lines")
    p7("7.0 · Calculate the demo score and present the debrief")

    player -->|"Prototype form, consent, movement, and encounter replies"| p6
    sample -->|"Prepared facts, weights, and dialogue"| p6
    replay -->|"Saved form values and replay choices"| p6
    p6 -->|"Form values"| replay
    p6 -->|"NPC text and selected voice via the server"| voice
    voice -->|"Synthesised audio when available"| p6
    p6 -->|"Encounter dialogue, captions, and exposure meter"| player
    p6 -->|"Encounter outcomes and replay choices"| p7
    sample -->|"Weights, example sources, and privacy actions"| p7
    p7 -->|"Demo score, source explanations, and replay options"| player
    player -->|"Items marked as changed for replay"| p7
    p7 -->|"Changed item IDs"| replay
```

The browser uses its speech synthesiser when remote audio is unavailable. Its demo score comes from the prepared findings. Connecting the live hand-off to campus encounters and the team's scoring module is a separate integration. [Notebook and live workflow](./workflow.mjs) · [Campus encounters](../game.js) · [Demo scoring and debrief](../flow.js)

## Run a local review

1. Use Node.js 24.18.0 and a Python 3 Jupyter kernel with IPython. For a new Python environment, run `python -m pip install jupyterlab ipykernel`. Open the notebook from the checkout in VS Code or run `python -m jupyterlab live_search.ipynb` from the repository root.
2. For live use, set `EXA_API_KEY` and `ADAPTION_API_KEY` in the environment or copy the adjacent `.env.example` to `.env.local` and enter your keys there. Platform searches require the Exa key and use your account’s allowance. Exa receives the quoted name and public search terms. Adaption’s `gemma-4-26b-a4b-it` receives the eligible public options for a question and the evidence needed for selection and grounding. Access and free allowances depend on the providers. Use an account with charging disabled for free-only runs.
3. Choose `MODE = "live"`. Enter `FIRST_NAME`, optional `MIDDLE_NAME`, and `LAST_NAME`. Keep compound names together in their field. When you enter a first name at runtime, press Enter to skip the middle name. A single-name user can also leave the last name blank. Select **Run All** and check the full search name before giving consent. The NPC addresses you by your first name, including every part of a compound first name.
   If the originals point to one profile, review its findings straight away. When multiple profiles remain plausible, the NPC can ask up to two Singlish questions about a documented school, employer, club, or team. Each question asks about one affiliation. Reply **yes** or **no**. Other replies keep the current question open. For each finding, enter **mine**, **wrong**, or **unsure**.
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
| `findings[]` | Up to three distinct personal findings for the leading eligible candidate, or up to two self-stated LinkedIn fallback facts. Each has `id`, `category`, `claim`, `line`, `attribution`, and `sources[]`. Render the supplied `line` as NPC dialogue. Show the source byline, original passage, and citation in the evidence view. |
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

Live sessions default to `reviewFocus: 'personal'`. The shortlist favours sourced personal experiences, sports, and hobbies. Where the personal shortlist is empty, a named member's first-person LinkedIn profile or signed post can supply up to two distinct facts. A title, an endorsement, or a repeated identity answer cannot fill a slot. The audit records the choice in `revealPathway`. A selected fallback row carries `revealBasis: 'linkedin-fallback'`. An explicit `reviewFocus: 'all'` selects the broader review.

The country check runs on the originals after retrieval. A named profile location, an explicit statement of where the person lives or comes from, or the country on that person's World Cube Association competitor record can establish a country link. A competitor's region describes who they represent. A trip, an event venue, an employer's headquarters, or a country mentioned elsewhere on the page has no bearing on this decision.

`audit.region.status` is `supported` when the selected candidate has a Singapore link, `unverified` when their country is unknown or no candidate could be selected, and `excluded` when every otherwise eligible candidate has attributable foreign country evidence. Unknown countries remain eligible for questions and reveals. A foreign country on one namesake's record only affects credits linked to that candidate. Each geographic exclusion in `audit.filteredOut` includes its reason and `regionEvidence` with the original URL, country, and cited passage.

`audit.exposureReview` orders evidence by potential privacy exposure. **High** covers a linked, signed email or birthday disclosure and shows only its kind and source. **Moderate** covers a signed family experience or personal-photo disclosure. **Low** covers public pursuits and profile facts. An excluded identity retains its exclusion reason and has no exposure rating for the player. The levels guide the player's review. The vulnerability scorer receives its existing, separately confirmed inputs.

The personal search uses each principal quoted name order by itself and with one channel at a time. LinkedIn, Instagram, Facebook, YouTube, and TikTok searches use Exa’s `includeDomains` filter through its Search API. These requests require an Exa key. The general web and blog lanes keep searching across domains and can return up to ten results per query. With a middle name, the extra complete orders are searched without a channel, and the shortened forms can surface leads. [Exa search reference](https://exa.ai/docs/reference/search)

The opening pass reads up to 20 distinct originals. LinkedIn locale variants of a member profile and alternate URLs for the same post share a reading slot. A follow-up query can pair a complete byline with a documented public activity or affiliation and read up to four more originals. A separate link must connect the additional original to the candidate. The complete name is required on any original used as evidence. Private posts and login-only pages can leave gaps.

When a named original identifies the person's own public social account or post, discovery can read up to two such links directly. Unknown country is eligible. An attributable overseas country excludes the linked candidate. The target must still identify the author and support the finding. `audit.socialLinks` records the referring original, linked URL, ownership wording, and outcome. The player supplies no handle, profile URL, or account export.

An answered question consumes the credit used to identify the player. For example, after a player confirms attending an event, a paraphrase of that attendance stays in the audit with `identityQuestionNumber` and an empty NPC line. A different claim from the same page can still qualify, such as a documented sporting result. `audit.findings` and `audit.filteredOut` expose the full review inventory independently of the three-finding limit in the playable snapshot.

The live workflow can search one step beyond a retrieved original. For example, a named athletics record supplies a discipline for an exact-name search. The audit's `followUpEvidence` entries record the clue, supporting passage, source URL, and basis. A candidate who shares a sport remains a separate candidate until the sources link the records. A host can pass `confirmedSourceUrls` when the player has already identified particular originals as theirs. The ordinary notebook flow starts with just the name fields.

Existing live self-search consent covers eligible first-person material that the player published. The caption adapter recognises signed posts about old photos, family photos, and some shared hobbies. It reads the author's words and keeps the relevant excerpt alongside its link. A source's optional `exposure` explains what someone could learn from that disclosure. Bulk roster runs review public credits.

The notebook's self-search also checks for signed birthday or email disclosures. A recognised disclosure produces an `audit.selfExposures` entry containing its kind, byline, original URL, and whether the player confirmed that source. Unconfirmed bylines remain leads. The page body is discarded before model assessment, NPC dialogue, and scoring. The audit stores no birthday or email value. Public roster searches use hobby and activity queries.

Look at each reveal's `dialogueStatus`. A `generated` line was written by Gemma and passed the grounding checks. A `source-fallback` line uses the available evidence when generation or verification fails. For `withheld`, display the evidence for review and skip speech. The player's full byline belongs in the evidence panel. Speak only the supplied `line`. See the [findings design and acceptance criteria](../../spec/SPEC-findings.md).

## Evidence and coverage

Discovery checks the original pages before deciding whether to ask a question. It assembles the supported affiliations for the competing profiles and sends Gemma a compact comparison of those profiles, the earlier answers, and up to six question options. Code shortlists affiliations that distinguish the profiles and supplies two natural Singlish wordings for each. Gemma returns the option and wording indices. A local choice covers invalid output or unavailable inference. This applies the research distinction between detecting ambiguity and selecting a question that resolves it, with a constrained response and one worked example in the prompt. [Clarification research](https://aclanthology.org/2023.findings-emnlp.772/) · [Prompt design guidance](https://ai.google.dev/gemini-api/docs/prompting-strategies)

A yes favours the profiles with supporting evidence. Missing evidence remains unknown. A no removes candidates whose originals directly support the denied affiliation. The NPC stops asking once one profile has the strongest affirmative support or there is no useful question. The workflow can still present provisional findings when identity is unresolved. If no original contains an eligible credit, the run returns zero findings. Provider failures can leave the run incomplete with usable evidence.

When multiple compatible candidates remain, the ranking considers corroborating originals, member links labelled with the full name, and grounded credits. An exact tie keeps the original search order. A provisional finding can still be reviewed and confirmed individually.

The offline fixture tests the conversation and evidence flow. Accuracy for real names depends on source coverage and namesake ambiguity. When evaluating a live session, count the player’s verdicts and record incomplete coverage separately.

## Local roster review

For a manual comparison, each roster entry can optionally supply `referenceSourceUrls` for known public pages. The report records whether each original was readable. A reference URL carries no confirmation weight. The player's name-only workflow discovers its own sources.

Use an ignored folder such as `build/roster-review/` for the roster, source checkpoints, and Markdown report. Save `roster.json` there as an array of objects. An entry accepts `firstName`, optional `middleName`, and `lastName`. Existing single-name-string and given/family records remain readable. Other optional fields are `group`, an organisation or public work `hint`, and a public `profileUrl`. Use `searchName` only for a supplied alternate full spelling. In a new structured entry, that byline is searched in addition to the complete name orders if it is distinct. Legacy entries keep their original byline override. To collect the new searches for previously reviewed people, use a fresh local folder. The original folder retains its actual queries, decisions, and citations.

If the reviewer can confirm the intended employer, add `confirmedOrganisation` to the entry. For a known creative or academic project, use `confirmedProject` instead. These constraints work on existing checkpoints and require a named original crediting the person with the employer or project. Eligible credits from other candidates appear under filtered-out findings. A reviewed source supplement may include `excludedFindings` from an earlier search for the original full spelling when the reviewer approves an alternate spelling. Use the same claim, category, original passage, and source URL as for other reviewed findings. To preserve reviewer notes such as a spelling correction, save them alongside the checkpoints in `review-notes.md`.

```sh
node footprint/discovery/roster-review.mjs collect build/roster-review/roster.json
node footprint/discovery/roster-review.mjs review build/roster-review/roster.json
node footprint/discovery/roster-review.mjs issue build/roster-review/roster.json 1 1
node footprint/discovery/roster-review.mjs answer build/roster-review/roster.json 1 1 yes
```

For a new roster, `collect` runs broad public searches in both name orders. It can read a supplied profile as an identity reference. Older checkpoints retain their original searches and review scope. The driver saves each search once and writes the current questions to `findings-review.md`. Rerun `review` to resume. Use `issue` to preserve the exact prompt when you ask it. The final command records the reviewer’s actual reply to question 1 for person 1. The Markdown lists each retained or filtered credit with its source. Career-only credits stay available for inspection. Public roster answers are the reviewer’s assessment, separate from a player’s own consent or scoring verdicts.
