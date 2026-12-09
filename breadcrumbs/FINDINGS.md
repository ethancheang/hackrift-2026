# Findings handoff

The backend should return FINDINGS in the shape defined in `data/persona.js`. These six findings are fictional; links and evidence are samples.

```js
{
  id: 'run-routine',
  fact: 'Runs 5 km from home most mornings around 6:30',
  source: 'Strava public activities',
  url: 'https://www.strava.com/athletes/sample-profile',
  evidence: 'Morning Run · 5.02 km · 6:31 AM · Sengkang',
  harm: 8,
  why: 'Repeated routes and times can reveal where you will be.',
  fix: 'Hide route start and end points and limit activity visibility.',
  confidence: 0.6,
  clarify: name => `Eh ${name}, you run here in the morning or not?`,
  line: name => `Morning ${name}! Six thirty run again ah?`
}
```

- `id`: unique stable string, used for answers and choices.
- `fact`: description; `source`: source name; `url`: exact public HTTP(S) source link.
- `evidence`: exact source text, without surrounding quote marks. UI adds quotation marks and renders text safely.
- `harm`: integer 1–10, potential harm if a stranger knows this. `why` explains the rank; `fix` gives a practical optional action.
- `confidence`: number 0–1 indicating whether the source belongs to this player. It does not multiply harm or score.
- `line`: function accepting the player's name; samples use the first name. Optional `clarify` is a question function with the same argument.

HTTP JSON cannot carry functions. Return text templates and adapt them to these functions on the client. Never evaluate server-supplied JavaScript.

## Flow integration

Reveal the top three by harm, in third/second/first order. With fewer than three, reveal all lowest first. Input order breaks ties; arrays are not mutated. Remaining findings appear only in the debrief.

Below confidence 0.7, a finding with a question requires clarification. Buttons and keys 1/2/3 resolve `yes`, `no`, or `unsure`. `hideClarify` clears controls/listeners and settles any pending request as `unsure`. After awaiting, the game must check the encounter is still active before speaking, including after end/restart.

A `no` skips speech and drops that finding from the score. The debrief score comes from `logic/rank.js`: category severity weighted by confidence, plus a bonus when a risky set of categories is present together. Prepared fixture score: 66. Saying "no" to the morning run scores 54, because the futsal routine still completes the home-area combination. Empty findings: 0. The exposure meter counts only findings a stranger has already delivered, so it starts at 0.

`showDebrief({ findings, answers, prepared })` displays all findings ranked. Keep/change choices start unset, do not alter the score or account settings, and exclude rejected rows. The existing `#again` node is preserved; game.js owns replay.

The shared API has no separate spoken IDs. For accurate spoken labels, the caller must record `yes` for unambiguous findings once delivered, and expose clarified `yes`/`unsure` only once delivered. Missing answers display “Not recorded as spoken”; `no` displays “Not you”. Do not pass a pre-speech answer as delivery evidence on early exit. Only top-three findings can be marked spoken. If answers must be stored immediately, the shared contract needs a separate spoken-ID field in a later integration change.

Use PREPARED_LABEL in HUD and debrief for prepared runs. HUD includes the initial sample label; hide it for future live runs. The prepared encounter and refill helpers are in `client/ui/flow.js`. The integrated campus run and replay are in `client/campus/game.js`.
