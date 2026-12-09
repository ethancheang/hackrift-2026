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

A tagged photo, a running route, a workplace on a profile. In the AI era, a stranger can join scattered public details in seconds and use them for scams, impersonation or stalking. This is not hypothetical: Singapore lost about **S$913 million to scams in 2025** across 37,308 cases, and government impersonation scams more than doubled ([SPF Annual Scam and Cybercrime Brief 2025](https://www.police.gov.sg/-/media/SPF/Advisories/Scams/Annual-Scam-and-Cybercrime-Brief-2025.pdf)). This game is for every Singaporean: see what your own trail reveals, learn how to remove it, and choose what stays public. The aim is a safer online Singapore.

**Demo status:** the game uses a fictional sample profile. The Exa and Gemma self-search pipeline is built on its own branch, but is not yet wired into the game. No live search runs in this demo.

## How a run works

```mermaid
flowchart LR
    subgraph S1["Before you play"]
        A["Your name<br/>and LinkedIn"] --> B{"Search<br/>yourself only?"}
    end
    subgraph S2["On campus"]
        C["Search and rank<br/>public findings"] --> D["Three strangers<br/>say them, worst last"]
        D --> E{"Is this you?"}
    end
    subgraph S3["Debrief"]
        F["Score, source,<br/>why and fix"] --> G{"Keep or<br/>change?"}
    end
    B -- "yes" --> C
    E -- "yes · meter rises" --> F
    E -. "not me · dropped" .-> F
    G -- "change · replay" --> D
    classDef risk fill:#b3261e,stroke:#7a1f17,color:#fff
    classDef score fill:#f2a93b,stroke:#9a5b10,color:#17202a
    classDef safe fill:#2e7d5b,stroke:#1d5a40,color:#fff
    classDef wip fill:#5b6470,stroke:#c9ced6,stroke-dasharray:5 4,color:#fff
    class B,E safe
    class D risk
    class F,G score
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

<table>
  <tr>
    <td width="50%"><img src="docs/images/encounter.png" alt="A stranger outside SIT W3 says the player's birthday out loud"><br><sub>A stranger outside SIT W3 knows your birthday.</sub></td>
    <td width="50%"><img src="docs/images/debrief.png" alt="Debrief with an exposure score of 58 and findings ranked by harm"><br><sub>The debrief: score, source, why and fix. Choose what to change.</sub></td>
  </tr>
</table>

Replay simulates removing the findings you chose to change. It does not change your accounts or delete public posts for you.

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
    subgraph WEB["Public web · public pages only"]
        S1["Exa search<br/>finds public pages"] --> S2["Gemma checks<br/>you or a namesake?"]
    end
    subgraph SRV["Our server · no data stored"]
        RK["Rank<br/>logic/rank.js"] --> SP["ElevenLabs voices<br/>key stays here"]
    end
    subgraph DEV["Your browser"]
        P["Consent<br/>search yourself only"]
        G["Strangers on campus<br/>debrief and replay"]
    end
    P -- "your name only" --> S1
    S2 -- "findings with sources" --> RK
    SP -- "audio and ranked findings" --> G
    classDef risk fill:#b3261e,stroke:#7a1f17,color:#fff
    classDef score fill:#f2a93b,stroke:#9a5b10,color:#17202a
    classDef safe fill:#2e7d5b,stroke:#1d5a40,color:#fff
    classDef wip fill:#5b6470,stroke:#c9ced6,stroke-dasharray:5 4,color:#fff
    class S1,S2 wip
    class P safe
    class G risk
    class RK score
```

Only the consenting player is searched, and only public pages. Every finding keeps its source, and nothing is stored on a server. The public-web steps are built on their own branch and not yet wired into the game, so the demo starts at Rank with a fictional sample profile.

<sub>Colours: red marks risk, gold marks scoring, green marks a privacy safeguard, and dashed grey marks steps not yet wired into the game.</sub>

## The campus

A playable model of SIT Punggol Campus Heart and its neighbourhood.

<table>
  <tr>
    <td width="50%"><img src="docs/images/plaza.png" alt="Campus plaza with the SIT sign, students and a tower entrance"><br><sub>Campus plaza and the two entrances of each tower.</sub></td>
    <td width="50%"><img src="docs/images/lounge.png" alt="Student lounge with yellow curved sofas and orange pod chairs under a lit ceiling"><br><sub>Student lounge on L5.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/images/tutorial-room.png" alt="Tutorial room with tables, computers and a projector screen"><br><sub>Tutorial room with screens and a projector.</sub></td>
    <td><img src="docs/images/luckin.png" alt="Coffee shop frontage in Punggol Coast Mall with staff behind the counter"><br><sub>Punggol Coast Mall, next to the MRT.</sub></td>
  </tr>
</table>

| Area | What is there |
|---|---|
| Upper floors | Seminar rooms, lecture theatres, tutorial rooms, a chemistry lab and student lounges, each with a ceiling and lights |
| Lifts | Lift cores set into the walls, with floor displays; press E to ride |
| Punggol Coast | The NE18 MRT entrance, Punggol Coast Mall, Playmade and Luckin Coffee with staff, linked by a covered walkway |

## Run locally

Requires **Node 18+**. No dependency install or build step. The browser loads three.js from a CDN, so an internet connection is needed.

From the repository root:

```sh
cd footprint
cp .env.example .env
# Optional: add ELEVENLABS_API_KEY to .env for ElevenLabs voices.
node server.js
```

In PowerShell, use `Copy-Item .env.example .env` for the copy step. Open **http://localhost:8765**. Without a key, the game falls back to browser speech where supported.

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


Demo video music: "Happy Beats / Business Moves Vol. 1" by Sascha Ende, [ende.app](https://ende.app/en) ([CC BY 4.0](https://ende.app/en/standard-license)).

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
