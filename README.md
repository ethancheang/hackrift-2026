<h1 align="center">Breadcrumbs</h1>

<p align="center"><img src="docs/images/banner.png" alt="Breadcrumbs at the SIT campus" width="100%"></p>

<p align="center">
  <img alt="HackRift 2026" src="https://img.shields.io/badge/HackRift-2026-b3261e?style=for-the-badge">
  <img alt="three.js r160" src="https://img.shields.io/badge/three.js-r160-17202a?style=for-the-badge&amp;logo=threedotjs&amp;logoColor=white">
  <img alt="Node.js 24.18.0" src="https://img.shields.io/badge/Node-24.18.0-17202a?style=for-the-badge&amp;logo=nodedotjs&amp;logoColor=white">
  <img alt="Voices by ElevenLabs" src="https://img.shields.io/badge/Voices-ElevenLabs-b3261e?style=for-the-badge">
</p>

<p align="center">
  <b>See what a stranger can learn about you online, and how to clean it up.</b><br>
  <a href="LIVE_URL">Play it</a> &middot;
  <a href="VIDEO_URL">Demo video</a> &middot;
  <a href="DECK_URL">Pitch deck</a> &middot;
  <a href="breadcrumbs/FINDINGS.md">Findings format</a>
</p>

---

A tagged photo, a shared hobby, or a workplace on a profile can connect details that appear on separate public pages. Breadcrumbs lets you explore what a stranger could learn about you and inspect the evidence yourself.

Singapore recorded 37,308 scam cases and about S$913.1 million in losses in 2025. Reports of government official impersonation scams more than doubled from 2024. [Singapore Police Force annual brief](https://www.police.gov.sg/docs/spf/SPF/Advisories/Scams/Annual-Scam-and-Cybercrime-Brief-2025.pdf)

## How a run works

```mermaid
flowchart LR
    subgraph S1["Before you play"]
        A["First, optional middle,<br/>and last name"] --> B["Consent to<br/>a live self-search"]
    end
    subgraph S2["On campus"]
        C["Walk around SIT while<br/>the search runs"] --> D{"Can a question<br/>distinguish namesakes?"}
        D -- "yes" --> E["Up to two<br/>yes/no questions"]
        D -- "no" --> F["Strangers share<br/>sourced findings"]
        E --> F
    end
    subgraph S3["Debrief"]
        G["Itemised receipt<br/>with exact sources"]
    end
    B --> C
    F --> G
    C -. "end the walk at any point" .-> G
    classDef risk fill:#b3261e,stroke:#7a1f17,color:#fff
    classDef score fill:#f2a93b,stroke:#9a5b10,color:#17202a
    classDef safe fill:#2e7d5b,stroke:#1d5a40,color:#fff
    class B safe
    class F risk
    class G score
```

<table>
  <tr>
    <td width="50%" valign="top"><b>1 &middot; Consent and search</b><br>Enter your first name, optional middle name, and last name. Consent to start a search for your own public information.</td>
    <td width="50%" valign="top"><b>2 &middot; Walk around SIT</b><br>The search runs as you explore. A stranger may ask up to two yes/no questions if a public affiliation can distinguish namesakes.</td>
  </tr>
  <tr>
    <td valign="top"><b>3 &middot; Hear sourced reveals</b><br>Strangers approach and say what the sources show in Singlish. Use Keep walking to continue.</td>
    <td valign="top"><b>4 &middot; Open your receipt</b><br>End the walk whenever you like. The receipt itemises the findings available at the end, shows which you heard, and links to the evidence. An empty or incomplete search has its own status.</td>
  </tr>
</table>

<p align="center"><img src="docs/images/plaza.png" alt="Students and the SIT sign in the campus plaza" width="100%"><br><sub>The SIT campus plaza.</sub></p>

For a live playtest, use the [campus checklist](breadcrumbs/README.md#playtest).

## How scoring works

```mermaid
flowchart LR
    subgraph CHECK["1 · Check"]
        F["Finding<br/>category · source · confidence"]
    end
    subgraph EACH["2 · Score each finding"]
        B["Severity 1–10<br/>× confidence × 10"] --> P["+ combo bonus<br/>capped at 100"]
    end
    subgraph ALL["3 · Exposure score"]
        S["Sum ÷ 600 × 100<br/>capped at 100"] --> BAND["Band<br/>high 60+ · medium 30+ · low"]
    end
    F -- "valid and confidence ≥ 0.5" --> B
    F -. "otherwise rejected" .-> X(["Not counted"])
    P --> S
    classDef risk fill:#b3261e,stroke:#7a1f17,color:#fff
    classDef score fill:#f2a93b,stroke:#9a5b10,color:#17202a
    classDef safe fill:#2e7d5b,stroke:#1d5a40,color:#fff
    classDef wip fill:#5b6470,stroke:#c9ced6,stroke-dasharray:5 4,color:#fff
    class P risk
    class S,BAND score
```

[`logic/rank.js`](breadcrumbs/logic/rank.js) calculates each finding's vulnerability as **category severity × confidence × 10, plus combination bonuses**, rounded and capped at 100. Invalid findings and those below the default confidence floor of 0.5 do not count.

| Public details combined | Risk | Bonus per involved finding |
|---|---|---|
| Home area + routine | Stalking | +20 |
| Full name + date of birth | Identity theft | +20 |
| Employer + full name | Targeted phishing | +15 |

The overall exposure score scales the sum of accepted vulnerability points against 600 points, capped at 100. The live receipt shows an estimated score when eligible, profile-linked findings are available. It labels provisional findings as possible matches. The score is a learning rubric. Actual harm depends on context.

### Where the AI fits

```mermaid
flowchart LR
    subgraph WEB["External providers"]
        S1["Exa retrieves<br/>public originals"]
        S2["Adaption Gemma checks evidence<br/>and drafts NPC dialogue"]
        SP["ElevenLabs<br/>voices NPC lines"]
    end
    subgraph SRV["Server · in-memory session"]
        C["Discovery and<br/>identity matching"] --> RK["Assess verified findings"]
    end
    subgraph DEV["Your browser"]
        P["Name and consent"]
        G["Campus dialogue<br/>and receipt"]
    end
    P --> C
    C <-->|"quoted queries and originals"| S1
    C <-->|"evidence and wording"| S2
    C <-->|"NPC text and audio"| SP
    C <-->|"questions, answers, and reveals"| G
    RK -- "eligible findings and estimate" --> G
    classDef risk fill:#b3261e,stroke:#7a1f17,color:#fff
    classDef score fill:#f2a93b,stroke:#9a5b10,color:#17202a
    classDef safe fill:#2e7d5b,stroke:#1d5a40,color:#fff
    class P safe
    class G risk
    class RK score
```

The search is for the consenting player and reads public pages. Each finding keeps its source. Server sessions live in memory and are discarded when the walk ends or the session expires.

## Two maps

| Map | Open locally | Preview |
|---|---|---|
| Default SIT Punggol map, including Campus Court and Campus Heart | [localhost:8765](http://localhost:8765) | [Student lounge](docs/images/lounge.png) |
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
# Set EXA_API_KEY, ADAPTION_API_KEY, and ELEVENLABS_API_KEY in .env.
npm start
```

In PowerShell, use `Copy-Item .env.example .env` for the copy step. Open [the game](http://localhost:8765). Without an ElevenLabs key, dialogue remains visible and uses local browser speech where available.

Keep the keys in the ignored `breadcrumbs/.env` file. Set `BREADCRUMBS_ENV_FILE` to the absolute path of that file when you want to share the same provider settings with another local checkout.

Run the tests from `breadcrumbs/`:

```sh
npm test
```

## Built with

| Part | Implementation |
|---|---|
| 3D world | three.js r160 through an import map; no build step |
| Server and voices | Node `breadcrumbs/server/server.js` serves the game and proxies ElevenLabs text-to-speech with a server-side key |
| Voice fallback | Browser speech synthesis |
| Public self-search | Exa reads public originals, and Adaption Gemma checks evidence and drafts dialogue |
| Assets | Kenney CC0 characters and props; see [asset credits](breadcrumbs/assets/CREDITS.md) |
| Tests | Node's built-in runner, `node --test`, through `npm test` |

Demo video music is “Happy Beats / Business Moves Vol. 1” by Sascha Ende. [Ende.app](https://ende.app/en) · [CC BY 4.0](https://ende.app/en/standard-license)

## Privacy

The live session sends name-based queries to Exa and selected public evidence to Adaption. When ElevenLabs voices are enabled, NPC lines go to ElevenLabs through the server proxy. The game keeps player information in memory for the walk and does not persist findings.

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
