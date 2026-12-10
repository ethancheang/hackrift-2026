# Live search

The [campus game](../../README.md) starts a live search while the player walks. The [notebook](../../../live_search.ipynb) uses the same discovery workflow through a local Node.js subprocess for manual evidence review.

## Level 1 data flow diagram

The two paths share discovery and identity matching. The numbered boxes show processes, and the data stores show what the app keeps during a session.

### Live search and review

![Level 1 notebook data flow showing public search, source checks, identity decisions, and the reviewed scoring hand-off](../../../docs/diagrams/discovery-level-1.svg)

The player supplies their name as the search identifier. Identity matching checks attributable evidence of a candidate's base, country of origin, or competition region. Candidates with unknown countries remain eligible. The notebook reviews up to three distinct findings. Personal details come first, followed by self-stated LinkedIn facts and other supported public credits. The kernel receives the scoring hand-off, and Jupyter can save the visible cell outputs locally.

### Campus game

![Level 1 campus data flow showing consent, evidence and coverage, optional speech, and the itemised receipt](../../../docs/diagrams/campus-level-1.svg)

The game asks about identity only when public evidence can distinguish namesakes. It looks for three distinct sourced reveals. One extra search can recover additional public credits when the initial evidence is sparse. If the result still falls short, the game reports incomplete coverage and can share separate search notes. Select **Keep walking** after each reveal. Captions stay visible and the browser can use local speech when hosted audio is unavailable. The receipt shows the evidence, possible matches, and search coverage. [Live workflow](./workflow.mjs) · [Campus encounters](../../client/campus/game.js) · [Game session API](../campus-api.js)

## Run a local review

1. Use Node.js 24.18.0 and a Python 3 Jupyter kernel with IPython. For a new Python environment, run `python -m pip install jupyterlab ipykernel`. Open the notebook from the checkout in VS Code or run `python -m jupyterlab live_search.ipynb` from the repository root.
2. Copy `breadcrumbs/.env.example` to the ignored `breadcrumbs/.env`. Set `EXA_API_KEY` and `ADAPTION_API_KEY` for live discovery. The campus game also reads the optional `ELEVENLABS_API_KEY` for hosted speech. Set `BREADCRUMBS_ENV_FILE` to use a different private file. Existing environment variables take precedence. Exa receives quoted name queries and public search terms. Adaption’s `gemma-4-26b-a4b-it` receives eligible options and the evidence needed for selection and grounding. Live requests use your provider account allowances.
3. Enter `FIRST_NAME`, optional `MIDDLE_NAME`, and `LAST_NAME`. Keep compound names together in their field. When you enter a first name at runtime, press Enter to skip the middle name. A single-name user can also leave the last name blank. Select **Run All** and check the full search name before giving consent. The NPC addresses you by your first name, including every part of a compound first name.
   If the originals point to one profile, review its findings straight away. When multiple profiles remain plausible, the NPC can ask up to two Singlish questions about a documented school, employer, club, or team. Each question asks about one affiliation. Reply **yes** or **no**. Other replies keep the current question open. For each finding, enter **mine**, **wrong**, or **unsure**.

The workflow keeps the run in memory. Jupyter can save cell outputs. Use a working copy under the ignored `build/` directory to keep private results, or clear outputs and any personal input before saving the shared notebook. The automated tests run without credentials or network access.

```sh
node --test breadcrumbs/server/discovery/*.test.mjs
```

## Game session API

The same-origin campus API starts discovery in the background, so movement can start before the search finishes. It keeps one in-memory workflow handle per run. Ending the run returns the receipt and releases the handle.

| Request | Use |
| --- | --- |
| `POST /api/campus/start` | Start a live run with the name fields and `consent: true`. Returns HTTP 201 with the session ID and initial state. |
| `GET /api/campus/state` | Poll for search status, the next identity question, or sourced reveals. |
| `POST /api/campus/answer` | Submit the current `promptId` and `answer` as `yes` or `no`. Invalid, stale, and repeated replies return HTTP 409. |
| `POST /api/campus/end` | Return the receipt and release the run. Ending while the search or a question is pending returns an interrupted receipt with no findings and a null score. |
| `GET /api/voices` | List the approved hosted speech voices. An empty list indicates that hosted speech is unavailable. |
| `POST /api/tts` | Request `audio/mpeg` for an eligible encounter `text` and an approved `voice`. This endpoint uses the same session header and enforces a per-run request limit. |

Send the `sessionId` returned by `start` as the `x-campus-session` request header for state, answers, receipts, and speech. A restart creates a fresh run. Campus sessions expire after 15 minutes by default.

Pass the name parts as strings. The campus form requires `firstName` and `lastName`. Omit `middleName` or supply an empty string to skip it. For example, first name **Mira**, middle name **Jade**, and last name **Vale** give the search the full name **Mira Jade Vale**. The NPC addresses the player as **Mira** in questions and reveals. Exa automatically searches each of the six complete permutations as a quoted phrase. Two shorter first-and-last orders can lead to originals. Each eligible original must credit a complete supplied order. With no middle name, two distinct parts produce two orders. Repeated parts produce fewer distinct queries.

| Value | Consumer behaviour |
| --- | --- |
| `status` and `reason` | `searching` allows play to continue. At `question`, present the current prompt. In a complete campus search, three distinct sourced reveals are ready. `incomplete` preserves available findings and gives a reason, such as `insufficient-sourced-reveals` or a provider failure. |
| `prompt` | `{id, number, question, origin}`. Render the supplied wording when the state is `question`. The origin is `model` or `fallback`. The search can ask up to two questions. |
| `findings[]` | The NPC queue contains up to three distinct sourced details about the leading eligible candidate. Each entry carries `id`, `category`, `claim`, `line`, `attribution`, `dialogueStatus`, and `sources[]`. Use the supplied line for speech and the supporting excerpt and URL for source inspection. |
| `attribution` | `direct` means verified claim and identity evidence support attributing the finding to the player. `provisional` means the original supports the claim and the person could be a namesake, so the wording stays with the source. |
| `notes[]` | Coverage explanations that an NPC can speak. They add no sourced reveals or scoring inputs. |
| Receipt | Includes session ID, mode, coverage status and reason, the matched audit findings with citations, and a nullable exposure score. Finished receipts can include unheard evidence. The client tracks which findings reached an encounter. Direct live findings are eligible for the campus score. |

The notebook calls `node breadcrumbs/server/discovery/stdio.mjs` and exchanges one JSON command and response per line. A `start` command takes the name fields, `mode`, and `consent`. Subsequent actions are `answer`, `audit`, `review`, and `end`. The notebook passes the reply in `text` with `promptId`. After matching, `audit` returns questions, answers, sourced findings, and filtered-out findings. For structured searches, `audit.bylineSearches` records the queried spelling, whether it was a shortened lead, the request status, the raw hit count, and the cited URLs. An original’s `matchedName` preserves its printed byline. A failed command returns `{ok:false,error}`.

## Notebook scoring hand-off

The manual notebook workflow can pass `handoff.scoreInputs` to `rank(findings)`. The hand-off includes the session ID, mode, completion status, and reason. Recompute from the current verdicts whenever the reviewer corrects a match. The campus independently computes its receipt estimate from directly attributed live evidence.

| Ranker field | Source |
| --- | --- |
| `id`, `claim` | The original finding’s stable ID and supported claim |
| `category` | Explicitly credited employment and education use `employer` and `school`. Projects, talks, creative credits, and other public activities map to the ranker’s `other` category. `discoveryCategory` preserves the original classification. |
| `sourceUrl`, `sourceType` | The first cited original and its publisher. `sources` retains every supporting passage. |
| `confidence` | `1` only when the player explicitly confirms ownership of this live finding. `confidenceBasis` records `player-confirmed`. The discovery engine expresses its own judgement in the categorical `attribution` field. |

Only confirmed **live** findings enter `scoreInputs`. Fictional, unreviewed, rejected, and uncertain findings remain available for review. The ranker owns the vulnerability weights, combinations, and score. An empty scoring input means there was no eligible evidence in this session.

## Following a clue and voicing a finding

Live sessions default to `reviewFocus: 'personal'`. The shortlist favours sourced personal experiences, sports, and hobbies. Signed LinkedIn statements and other supported public credits, such as employment or education, fill open slots. Endorsements and repeated identity answers are excluded. The audit records the choice in `revealPathway`. A selected fallback row carries a `revealBasis` of `linkedin-fallback` or `public-fallback`. An explicit `reviewFocus: 'all'` selects the broader review.

A named World Athletics profile can supply its listed events and separate, published individual season bests. A unique pair of cross-platform profiles can also be linked provisionally when independent originals agree on the full byline, a distinctive current role, and the employer. The receipt keeps that attribution provisional.

The country check runs on the originals after retrieval. A named profile location, an explicit statement of where the person lives or comes from, or the country on that person's World Cube Association competitor record can establish a country link. A competitor's region describes who they represent. A trip, an event venue, an employer's headquarters, or a country mentioned elsewhere on the page has no bearing on this decision.

`audit.region.status` is `supported` when the selected candidate has a Singapore link, `unverified` when their country is unknown or no candidate could be selected, and `excluded` when every otherwise eligible candidate has attributable foreign country evidence. Unknown countries remain eligible for questions and reveals. A foreign country on one namesake's record only affects credits linked to that candidate. Each geographic exclusion in `audit.filteredOut` includes its reason and `regionEvidence` with the original URL, country, and cited passage.

`audit.exposureReview` orders evidence by potential privacy exposure. **High** covers a linked, signed email or birthday disclosure and shows only its kind and source. **Moderate** covers a signed family experience or personal-photo disclosure. **Low** covers public pursuits and profile facts. An excluded identity retains its exclusion reason and has no exposure rating for the player. The levels guide the player's review. The vulnerability scorer receives its existing, separately confirmed inputs.

The personal search uses each principal quoted name order by itself and with one channel at a time. LinkedIn, Instagram, Facebook, YouTube, and TikTok searches use Exa’s `includeDomains` filter through its Search API. These requests require an Exa key. The general web and blog lanes keep searching across domains and can return up to ten results per query. With a middle name, the extra complete orders are searched without a channel, and the shortened forms can surface leads. [Exa search reference](https://exa.ai/docs/reference/search)

The opening pass reads up to 20 distinct originals. LinkedIn locale variants of a member profile and alternate URLs for the same post share a reading slot. A grounded follow-up can pair a complete byline with a documented public activity or affiliation and read up to four more originals. Evidence added to an anchored candidate requires a separate identity link. Originals used as evidence must identify the player by a full supplied byline. Private posts and login-only pages can leave gaps.

When the campus workflow still falls below the three-reveal target, it can make one additional work, education, and public-credit pass. That pass uses up to four queries and eight distinct originals within a 20-second deadline. The notebook keeps the usual discovery budget. [Coverage decision](../../../docs/decisions/001-campus-reveal-coverage.md)

When a named original identifies the person's own public social account or post, discovery can read up to two such links directly. Unknown country is eligible. An attributable overseas country excludes the linked candidate. The target must still identify the author and support the finding. `audit.socialLinks` records the referring original, linked URL, ownership wording, and outcome. The player supplies no handle, profile URL, or account export.

An answered question consumes the credit used to identify the player. For example, after a player confirms studying at a university, a paraphrase of the affiliation stays in the audit with `identityQuestionNumber` and an empty NPC line. A different claim from the same page can still qualify, such as a documented sporting result. `audit.findings` and `audit.filteredOut` expose the full manual review inventory independently of the three-finding limit in the playable snapshot.

The live workflow can search one step beyond a retrieved original. For example, a named athletics record supplies a discipline for an exact-name search. The audit's `followUpEvidence` entries record the clue, supporting passage, source URL, and basis. A candidate who shares a sport remains a separate candidate until the sources link the records. A host can pass `confirmedSourceUrls` when the player has already identified particular originals as theirs. The ordinary notebook flow starts with just the name fields.

Existing live self-search consent covers eligible first-person material that the player published. The caption adapter recognises signed posts about old photos, family photos, and some shared hobbies. It reads the author's words and keeps the relevant excerpt alongside its link. A source's optional `exposure` explains what someone could learn from that disclosure. Bulk roster runs review public credits.

The notebook's self-search also checks for signed birthday or email disclosures. A recognised disclosure produces an `audit.selfExposures` entry containing its kind, byline, original URL, and whether the player confirmed that source. Unconfirmed bylines remain leads. The page body is discarded before model assessment, NPC dialogue, and scoring. The audit stores no birthday or email value. Public roster searches use hobby and activity queries.

Look at each reveal's `dialogueStatus`. A `generated` line was written by Gemma and passed the grounding checks. A `source-fallback` line uses the available evidence when generation or verification fails. For `withheld`, display the evidence for review and skip speech. The player's full byline belongs in the evidence panel. Speak only the supplied `line`. See the [findings design and acceptance criteria](../../../spec/SPEC-findings.md).

## Evidence and coverage

Discovery checks the original pages before deciding whether to ask a question. It assembles the supported affiliations for the competing profiles and sends Gemma a compact comparison of those profiles, the earlier answers, and up to six question options. Code shortlists affiliations that distinguish the profiles and supplies three Singlish wordings for each. Gemma sees the current turn and any previous question and answer, and returns the option and wording indices. A local choice covers invalid output or unavailable inference. The reveal prompt uses examples for work, projects, events, and athletics. A separate source check verifies wording before the NPC speaks. [Clarification research](https://aclanthology.org/2023.findings-emnlp.772/) · [Prompt design guidance](https://ai.google.dev/gemini-api/docs/prompting-strategies)

A yes favours the profiles with supporting evidence. Missing evidence remains unknown. A no removes candidates whose originals directly support the denied affiliation. The NPC stops asking once one profile has the strongest affirmative support or there is no useful question. The workflow can still present provisional findings when identity is unresolved. If no original contains an eligible credit, the run returns zero findings. Provider failures can leave the run incomplete with usable evidence.

When multiple compatible candidates remain, the ranking considers corroborating originals, member links labelled with the full name, and grounded credits. An exact tie keeps the original search order. A provisional finding can still be reviewed and confirmed individually.

The automated fixture tests exercise the conversation and evidence flow. Accuracy for real names depends on source coverage and namesake ambiguity. For a consented playtest, count each distinct sourced campus reveal and record incomplete coverage separately. For a notebook review, keep the player's individual verdicts with the local results.

## Local roster review

For a manual comparison, each roster entry can optionally supply `referenceSourceUrls` for known public pages. The report records whether each original was readable. A reference URL carries no confirmation weight. The player's name-only workflow discovers its own sources.

Use an ignored folder such as `build/roster-review/` for the roster, source checkpoints, and Markdown report. Save `roster.json` there as an array of objects. An entry accepts `firstName`, optional `middleName`, and `lastName`. Existing single-name-string and given/family records remain readable. Other optional fields are `group`, an organisation or public work `hint`, and a public `profileUrl`. Use `searchName` only for a supplied alternate full spelling. In a new structured entry, that byline is searched in addition to the complete name orders if it is distinct. Legacy entries keep their original byline override. To collect the new searches for previously reviewed people, use a fresh local folder. The original folder retains its actual queries, decisions, and citations.

If the reviewer can confirm the intended employer, add `confirmedOrganisation` to the entry. For a known creative or academic project, use `confirmedProject` instead. These constraints work on existing checkpoints and require a named original crediting the person with the employer or project. Eligible credits from other candidates appear under filtered-out findings. A reviewed source supplement may include `excludedFindings` from an earlier search for the original full spelling when the reviewer approves an alternate spelling. Use the same claim, category, original passage, and source URL as for other reviewed findings. To preserve reviewer notes such as a spelling correction, save them alongside the checkpoints in `review-notes.md`.

```sh
node breadcrumbs/server/discovery/roster-review.mjs collect build/roster-review/roster.json
node breadcrumbs/server/discovery/roster-review.mjs review build/roster-review/roster.json
node breadcrumbs/server/discovery/roster-review.mjs issue build/roster-review/roster.json 1 1
node breadcrumbs/server/discovery/roster-review.mjs answer build/roster-review/roster.json 1 1 yes
```

For a new roster, `collect` runs broad public searches in both name orders. It can read a supplied profile as an identity reference. Older checkpoints retain their original searches and review scope. The driver saves each search once and writes the current questions to `findings-review.md`. Rerun `review` to resume. Use `issue` to preserve the exact prompt when you ask it. The final command records the reviewer’s actual reply to question 1 for person 1. The Markdown lists each retained or filtered credit with its source. Career-only credits stay available for inspection. Public roster answers are the reviewer’s assessment, separate from a player’s own consent or scoring verdicts.
