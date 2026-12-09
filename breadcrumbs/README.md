# Breadcrumbs

Walk around SIT Punggol while strangers share what public sources reveal. End the walk at any time for an itemised receipt with the evidence.

## Run

1. Use Node.js 24.18.0.
2. From this directory, copy `.env.example` to `.env`. Set `EXA_API_KEY`, `ADAPTION_API_KEY`, and `ELEVENLABS_API_KEY` there. The file is ignored by Git. To share it across local checkouts, set `BREADCRUMBS_ENV_FILE` to its absolute path before starting the game or notebook.
3. Run `npm start` and open [the game](http://localhost:8765). The full SIT Punggol map is the default. Open [Campus Heart](http://localhost:8765/?map=heart) to use the original map.

Enter your first name, optional middle name, and last name, then consent to a live self-search. Walk while the search runs. A stranger may ask up to two yes/no questions to distinguish namesakes before sharing sourced findings in Singlish. Stay on campus for three encounters. Sourced reveals come first. If the search finds fewer than three, search notes explain the gaps. Select **Keep walking** after each encounter. Select **End run** whenever you want to see the receipt. It shows the evidence available at that point and labels empty or incomplete searches.

If ElevenLabs is unavailable, the game keeps the captions and uses a local browser voice where available.

Walk with WASD or the arrow keys, hold Shift to sprint, and drag to look around. Press E near a lift to choose a floor. On touch devices, use the joystick, drag to look, and tap the lift prompt.

## Playtest

Enter your own name, consent, and walk until the NPCs approach. Answer **Yes** or **No** if a question appears. After each reveal, select **Keep walking**. Choose **End run** and expand **View source** to check the original evidence. The receipt marks facts you heard and clues used to distinguish profiles. Question count and source coverage depend on the results available for that name.

## Project layout

| Directory | Responsibility |
| --- | --- |
| client/ | Game entry, 3D campus, API client, dialogue, and receipt UI |
| server/ | Local HTTP server, campus sessions, and speech proxy |
| server/discovery/ | Live search, profile matching, dialogue prompts, and notebook bridge |
| logic/ | Exposure scoring and the discovery-to-scoring adapter |
| shared/ | Shared finding types |
| assets/ and data/ | Campus models, textures, and map data |

## Test

Run `npm test` from this directory. Node's built-in runner covers discovery, the game session API, and scoring. For manual inspection of the search, use the [discovery notebook](../live_search.ipynb) and its [documentation](server/discovery/README.md).
