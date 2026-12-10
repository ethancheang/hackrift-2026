# Breadcrumbs

Walk around SIT Punggol while strangers share what public sources reveal. End the walk at any time for an itemised receipt with the evidence.

## Run

1. Use Node.js 24.18.0.
2. From this directory, copy `.env.example` to `.env`. Set `EXA_API_KEY` and `ADAPTION_API_KEY` for live discovery. Set `ELEVENLABS_API_KEY` if you want hosted dialogue. The file is ignored by Git. To share it across local checkouts, set `BREADCRUMBS_ENV_FILE` to its absolute path before starting the game or notebook.
3. Run `npm start` and open [the game](http://localhost:8765). Campus Heart is the default. Open [the full floor plan](http://localhost:8765/?map=floorplan) to use the full SIT Punggol map.

Enter your first name, optional middle name, and last name, then consent to a live self-search. Walk while the search runs. A stranger may ask up to two yes/no questions to distinguish namesakes before sharing sourced findings in Singlish. The game looks for three distinct reveals. If the evidence is sparse, it makes one bounded follow-up search. Any remaining gap is marked as incomplete coverage, and search notes explain the available results. Select **Keep walking** after each encounter and **End run** to open the receipt. Ending before the search reaches a result returns an interrupted receipt.

If ElevenLabs is unavailable, the game keeps the captions and uses a local browser voice where available.

Walk with WASD or the arrow keys, hold Shift to sprint, and drag to look around. Press E near a lift to choose a floor. On touch devices, use the joystick, drag to look, and tap the lift prompt.

## Playtest

Enter your own name, consent, and walk until the NPCs approach. Answer **Yes** or **No** if a question appears. Select **Keep walking** between reveals. Choose **End run** and expand **View source** to check the original evidence. The receipt marks facts you heard, clues used to distinguish profiles, and possible matches. Question count and source coverage depend on the results available for that name.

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
