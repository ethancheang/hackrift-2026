<h1 align="center">Breadcrumbs</h1>

<p align="center"><img src="docs/images/banner.png" alt="Breadcrumbs at the SIT campus" width="100%"></p>

<p align="center">
  <img alt="HackRift 2026" src="https://img.shields.io/badge/HackRift-2026-b3261e?style=for-the-badge">
  <img alt="three.js r160" src="https://img.shields.io/badge/three.js-r160-17202a?style=for-the-badge&amp;logo=threedotjs&amp;logoColor=white">
  <img alt="Node.js 24.18.0" src="https://img.shields.io/badge/Node-24.18.0-17202a?style=for-the-badge&amp;logo=nodedotjs&amp;logoColor=white">
  <img alt="Voices by ElevenLabs" src="https://img.shields.io/badge/Voices-ElevenLabs-b3261e?style=for-the-badge">
</p>

<p align="center">
  <b>See what a stranger can learn about you from public sources.</b><br>
  <a href="https://breadcrumbs-joc1.onrender.com/"><b>Play it live</b></a> &middot;
  <a href="#run-locally">Run locally</a> &middot;
  <a href="breadcrumbs/FINDINGS.md">Findings format</a>
</p>

---

A tagged photo, a shared hobby, or a workplace on a profile can connect details that appear on separate public pages. Breadcrumbs lets you explore what a stranger could learn about you and inspect the evidence yourself.

The Singapore Police Force recorded 37,308 scam cases and around S$913.1 million in losses in 2025. Reports of government official impersonation scams more than doubled from 2024. [Annual Scam and Cybercrime Brief](https://www.police.gov.sg/docs/spf/SPF/Advisories/Scams/Annual-Scam-and-Cybercrime-Brief-2025.pdf)

## How a run works

![Campus player flow from name and consent through optional identity questions, sourced reveals, and the receipt](docs/diagrams/player-flow.svg)

<table>
  <tr>
    <td width="50%" valign="top"><b>1 &middot; Consent and search</b><br>Enter your first name, optional middle name, and last name. Consent to start a search for your own public information.</td>
    <td width="50%" valign="top"><b>2 &middot; Walk around SIT</b><br>The search runs as you explore. A stranger may ask up to two yes/no questions if a public affiliation can distinguish namesakes.</td>
  </tr>
  <tr>
    <td valign="top"><b>3 &middot; Hear sourced reveals</b><br>The game looks for three distinct details grounded in public originals. Strangers share them in Singlish. Select Keep walking after each encounter.</td>
    <td valign="top"><b>4 &middot; Open your receipt</b><br>End the walk whenever you like. The receipt shows which findings you heard and links to the evidence. If the bounded follow-up search leaves fewer than three playable reveals, the game reports incomplete coverage.</td>
  </tr>
</table>

<p align="center"><img src="docs/images/plaza.png" alt="Students and the SIT sign in the campus plaza" width="100%"><br><sub>The SIT campus plaza.</sub></p>

For a live playtest, use the [campus checklist](breadcrumbs/README.md#playtest).

## How scoring works

![Exposure scoring flow showing eligible findings, confidence-weighted severity, combination bonuses, and score bands](docs/diagrams/exposure-score.svg)

[`logic/rank.js`](breadcrumbs/logic/rank.js) calculates each finding's vulnerability as **category severity × confidence × 10, plus combination bonuses**, rounded and capped at 100. Invalid findings and those below the default confidence floor of 0.5 do not count.

| Public details combined | Risk | Bonus per involved finding |
|---|---|---|
| Home area + routine | Stalking | +20 |
| Full name + date of birth | Identity theft | +20 |
| Employer + full name | Targeted phishing | +15 |

The overall exposure score scales the sum of accepted vulnerability points against 600 points, rounds the result, and caps it at 100. The live campus receipt estimates exposure from directly attributed findings. It labels provisional findings as possible matches and omits the score when it has no eligible evidence. The notebook [hands off live findings marked **mine**](breadcrumbs/server/discovery/README.md#notebook-scoring-hand-off). The score is a learning rubric. Actual harm depends on context.

### Where the AI fits

![Breadcrumbs stack showing the browser, the in-memory Node.js session, and the Exa, Adaption, and ElevenLabs services](docs/diagrams/technology-stack.svg)

The search is for the consenting player and reads public pages. Each finding keeps its source. Server sessions live in memory and are discarded when the walk ends or the session expires.

[Editable diagrams in Google Drive](https://drive.google.com/file/d/1eZmohKjn46CsWZDvnvsBOTaujdnadXL-/view?usp=drivesdk) · [Repository copy](docs/diagrams/breadcrumbs.drawio) · [Logo sources](docs/diagrams/logo-sources.md)

## Two maps

| Map | Open locally | Preview |
| Campus Heart with Punggol Coast (default) | [localhost:8765](http://localhost:8765) | [Campus spawn with the SIT sign](docs/images/plaza.png) |
| Full SIT Punggol floor plan, including Campus Court | [localhost:8765/?map=floorplan](http://localhost:8765/?map=floorplan) | [Student lounge](docs/images/lounge.png) |
| Original Campus Heart | [localhost:8765/?map=heart](http://localhost:8765/?map=heart) | [Campus spawn with the SIT sign](docs/images/plaza.png) |

<table>
  <tr>
    <td width="50%"><img src="docs/images/tutorial-room.png" alt="Tutorial room with tables and a projector"><br><sub>Tutorial room.</sub></td>
    <td width="50%"><img src="docs/images/luckin.png" alt="The coffee shop at Punggol Coast Mall"><br><sub>Punggol Coast Mall near the MRT.</sub></td>
  </tr>
</table>

## Run locally

Requires **Node.js 24.18.0**. No dependency install or build step. The browser loads three.js from a CDN, so an internet connection is needed.

From the repository root:

```sh
cd breadcrumbs
cp .env.example .env
# Set EXA_API_KEY and ADAPTION_API_KEY in .env. ELEVENLABS_API_KEY is optional.
npm start
```

In PowerShell, use `Copy-Item .env.example .env` for the copy step. Open [the game](http://localhost:8765). Without an ElevenLabs key, dialogue remains visible and uses local browser speech where available.

Keep the keys in the ignored `breadcrumbs/.env` file. Set `BREADCRUMBS_ENV_FILE` to use a different private environment file. Existing environment variables take precedence over file values.

Run the tests from `breadcrumbs/`:

```sh
npm test
```

## Built with

| Part | Implementation |
|---|---|
| 3D world | three.js r160 through an import map; no build step |
| Server | Node.js serves the game, runs discovery and matching, and holds each session in memory |
| Public search | Exa searches for and retrieves public originals |
| Evidence and dialogue | Adaption serves Gemma for evidence checks, identity questions, and drafting and verifying NPC dialogue |
| Voices | ElevenLabs synthesises dialogue through the server, with captions and local speech where available |
| Assets | Kenney CC0 characters and props; see [asset credits](breadcrumbs/assets/CREDITS.md) |
| Tests | Node's built-in runner, `node --test`, through `npm test` |

The demo uses “Happy Beats / Business Moves Vol. 1” by Sascha Ende under CC BY 4.0. [Artist](https://ende.app/en) · [Licence](https://ende.app/en/standard-license)

## Privacy

The live session sends name-based queries to Exa and selected public evidence to Adaption. When hosted speech is enabled, NPC lines go to ElevenLabs through the server proxy. Breadcrumbs keeps the game session in server memory until the walk ends or the session expires. Jupyter can save displayed results locally when you use the separate notebook.

<a id="getting-started"></a>

## Contributing

```sh
git clone https://github.com/ethancheang/hackrift-2026.git
cd hackrift-2026
git config --local core.hooksPath .githooks
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the branch workflow, coding conventions and review checks.

## Team

Ethan Cheang, Jiro Prudencio, and Siang Woo. Built for HackRift 2026 at SIT Punggol.
