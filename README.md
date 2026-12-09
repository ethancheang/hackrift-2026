<h1 align="center">Breadcrumbs</h1>

<p align="center"><img src="docs/images/banner.png" alt="Breadcrumbs: a stranger on campus tells the player where they live and when they run" width="100%"></p>

<p align="center">
  <img alt="HackRift 2026" src="https://img.shields.io/badge/HackRift-2026-b3261e?style=for-the-badge">
  <img alt="three.js r160" src="https://img.shields.io/badge/three.js-r160-17202a?style=for-the-badge&amp;logo=threedotjs&amp;logoColor=white">
  <img alt="Node 18 or newer" src="https://img.shields.io/badge/Node-18%2B-17202a?style=for-the-badge&amp;logo=nodedotjs&amp;logoColor=white">
  <img alt="Voices by ElevenLabs" src="https://img.shields.io/badge/Voices-ElevenLabs-b3261e?style=for-the-badge">
</p>

<p align="center">
  <b>See what a stranger can learn about you online, and how to clean it up.</b><br>
  <a href="LIVE_URL">Play it</a> &middot;
  <a href="VIDEO_URL">Demo video</a> &middot;
  <a href="DECK_URL">Pitch deck</a> &middot;
  <a href="footprint/FINDINGS.md">Findings format</a>
</p>

---

A tagged photo, a running route, a workplace on a profile. In the AI era, a stranger can join scattered public details in seconds and use them for scams, impersonation or stalking. This game is for every Singaporean: see what your own trail reveals, learn how to remove it, and choose what stays public. The aim is a safer online Singapore.

**Demo status:** the game uses a fictional sample profile. The Exa and Gemma self-search pipeline is built on its own branch, but is not yet wired into the game. No live search runs in this demo.

## How a run works

```mermaid
flowchart TD
  A([Enter name and LinkedIn]) --> B{Consent:<br/>search yourself only?}
  B -- No --> X([Nothing runs])
  B -- Yes --> C[Search public sources]
  C --> D[Rank findings by harm]
  D --> E[Three strangers reveal<br/>findings, worst last]
  E --> F{Is this you?}
  F -- Not me --> G[Dropped, not counted]
  F -- Yes or unsure --> H[Exposure meter rises]
  G --> I[Debrief: score, source,<br/>why and fix]
  H --> I
  I --> J{Keep or change?}
  J -- Change --> K[Replay with changes]
  K --> E
  J -- Keep --> L([Done])
  classDef red fill:#b3261e,stroke:#7a1f17,color:#fff
  classDef gold fill:#f2a93b,stroke:#7a3f12,color:#17202a
  class E,H red
  class I,K gold
```

<table>
  <tr>
    <td width="50%" valign="top"><b>1 &middot; Consent and search</b><br>Enter your name and LinkedIn URL, then agree to search yourself only. The intended search checks public sources; the current demo loads a fictional sample profile.</td>
    <td width="50%" valign="top"><b>2 &middot; Rank the findings</b><br>Category severity, confidence and risky combinations determine the exposure score. Findings below the confidence floor are rejected.</td>
  </tr>
  <tr>
    <td valign="top"><b>3 &middot; Meet three strangers</b><br>Walk around campus as strangers reveal findings in Singlish, with escalating grey, amber and red bubbles and a live exposure meter. An “is this you?” check helps separate namesakes.</td>
    <td valign="top"><b>4 &middot; Choose what stays public</b><br>See your score and each finding's source, why it matters and how to fix it. Choose keep or change, then replay with changes to watch the score drop.</td>
  </tr>
</table>

<p align="center"><img src="docs/images/campus-node.png" alt="The Node plaza in the SIT Punggol floor-plan game map" width="100%"><br><sub>The Node plaza on the measured SIT Punggol map.</sub></p>

Replay simulates removing the findings you chose to change. It does not change your accounts or delete public posts for you.

## How scoring works

```mermaid
flowchart TD
  F[Finding: category, source URL, confidence] --> V{Valid finding and<br/>confidence at least 0.5?}
  V -- No --> R([Rejected, counts for nothing])
  V -- Yes --> B["Base = category severity (1-10)<br/>x confidence x 10"]
  B --> C{Risky combination<br/>present?}
  C -- "Home area + routine" --> P1["+20 · stalking"]
  C -- "Full name + date of birth" --> P2["+20 · identity theft"]
  C -- "Employer + full name" --> P3["+15 · targeted phishing"]
  C -- None --> S
  P1 --> S["Vulnerability = base + bonus<br/>capped at 100"]
  P2 --> S
  P3 --> S
  S --> T["Tier: high 70+ · medium 40+ · low"]
  S --> SUM["Exposure score =<br/>sum of vulnerabilities / 600 x 100, capped at 100"]
  SUM --> BAND["Band: high 60+ · medium 30+ · low"]
  classDef red fill:#b3261e,stroke:#7a1f17,color:#fff
  classDef gold fill:#f2a93b,stroke:#7a3f12,color:#17202a
  class P1,P2,P3 red
  class SUM,BAND gold
```

[`logic/rank.js`](footprint/logic/rank.js) calculates each finding's vulnerability as **category severity × confidence × 10, plus combination bonuses**, rounded and capped at 100. Invalid findings and those below the default confidence floor of 0.5 do not count.

| Public details combined | Risk | Bonus per involved finding |
|---|---|---|
| Home area + routine | Stalking | +20 |
| Full name + date of birth | Identity theft | +20 |
| Employer + full name | Targeted phishing | +15 |

The overall exposure score scales the sum of accepted vulnerability points against 600 points, capped at 100. It is a learning rubric, not a probability of harm. The demo orders encounters by each sample finding's `harm` value, revealing the three highest from lower to higher harm; the exposure meter and final score use the ranking logic above.

### Where the AI fits

```mermaid
flowchart LR
  P([Consenting player]) --> S1["Search<br/>Exa finds public pages"]
  S1 --> S2["Verify<br/>Gemma checks: really you<br/>or a namesake?"]
  S2 --> S3["Write<br/>NPC lines grounded<br/>in each source"]
  S3 --> RK["Rank<br/>logic/rank.js"]
  RK --> SP["Speak<br/>ElevenLabs Singaporean voices<br/>via the server"]
  SP --> G([Strangers on campus])
  classDef wip fill:#f6f4f1,stroke:#5b6470,stroke-dasharray:5 4,color:#17202a
  classDef red fill:#b3261e,stroke:#7a1f17,color:#fff
  class S1,S2,S3 wip
  class RK,SP red
```

<sub>Dashed steps run on their own branch and are not yet wired into the game. The demo starts from a fictional sample profile at Rank.</sub>

## Two maps

| Map | Open locally | Preview |
|---|---|---|
| Default campus | [localhost:8765](http://localhost:8765) | [Campus spawn with the SIT sign](docs/images/spawn.png) |
| Measured SIT Punggol floor-plan map | [localhost:8765/?map=floorplan](http://localhost:8765/?map=floorplan) | [Indoor cutaway after a lift](docs/images/indoor.png) |

## Run locally

Requires **Node 18+**. No dependency install or build step. The browser loads three.js from a CDN, so an internet connection is needed.

From the repository root:

```sh
cd footprint
cp .env.example .env
# Optional: add ELEVENLABS_API_KEY to .env for ElevenLabs voices.
node server.js
```

In PowerShell, use `Copy-Item .env.example .env` for the copy step. Open **http://localhost:8765**, or add **?map=floorplan** for the measured map. Without a key, the game falls back to browser speech where supported.

Run the tests from `footprint/`:

```sh
npm test
```

## Built with

| Part | Implementation |
|---|---|
| 3D world | three.js r160 through an import map; no build step |
| Server and voices | Node `server.js` serves the game and proxies ElevenLabs text-to-speech; the key never reaches the browser |
| Voice fallback | Browser speech synthesis |
| Public self-search | Exa and Gemma pipeline on a separate branch; game integration pending |
| Assets | Kenney CC0 characters and props; see [asset credits](footprint/assets/CREDITS.md) |
| Tests | Node's built-in runner, `node --test`, through `npm test` |

## Privacy

Search is for the consenting player only. The stage demo uses a fictional sample profile, with illustrative sources and evidence. Every finding shows its source in the debrief.

The game stores no player findings on the server. Replay choices stay in the browser's session storage. When ElevenLabs voices are enabled, spoken text is sent to ElevenLabs through the server proxy.

<a id="getting-started"></a>

## Contributing

```sh
git clone https://github.com/ethancheang/hackrift-2026.git
cd hackrift-2026
git config --local core.hooksPath .githooks
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the branch workflow, coding conventions and review checks.

## Team

Ethan Cheang, Jiro Prudencio and Siang Woo. Built for HackRift 2026 at SIT Punggol.
