# Findings hand-off

The campus API returns JSON findings for the NPC queue and the end-of-run receipt. Both keep the supported claim and the original evidence. [Campus API](server/discovery/README.md#game-session-api)

| Field | Meaning |
| --- | --- |
| `id` | Stable identifier for the finding within the session. |
| `category` and `claim` | The discovery category and the detail supported by the cited source. |
| `sources[]` | Public originals with `url`, `source`, and the supporting `passage`. |
| `line` and `dialogueStatus` | The grounded dialogue and its status. `generated` labels a checked Gemma line, `source-fallback` labels locally sourced wording, and `withheld` preserves the evidence for review. |
| `attribution` | `direct` has supporting claim and identity evidence. `provisional` keeps the statement tied to its original because the person could be a namesake. |
| `identityQuestionNumber` | When present, marks evidence used to distinguish candidates through a question. |

## Flow integration

Render `prompt.question` while the session is in the `question` state. Send the current `promptId` with the player's yes/no answer. The campus queue aims for three distinct sourced reveals. Search notes explain sparse coverage separately. Speak the supplied line and keep its citations attached. [Campus coverage decision](../docs/decisions/001-campus-reveal-coverage.md)

On ending a finished or incomplete run, the receipt returns the matched evidence, including items that never reached an NPC. The browser records which finding IDs reached an encounter. Ending during the search or a pending question returns an interrupted receipt. `client/ui/campus-receipt.js` renders it. The header names the walk ("Live self-search" or "Fictional walk") and the coverage: "Search complete", "Search incomplete", or "Walk ended early". When the reason is `exa-access-denied` or `adaption-not-configured`, that label is "Live search isn’t configured". Each row shows the category, the claim, whether it was heard, used to distinguish profiles, or only found during the search, and the sources. A heard row also shows the line the stranger said.

On a live walk, a direct finding is labelled "Linked to the selected profile". Any other row is "Not scored, unconfirmed match" and is not scored. Provisional rows stay on the receipt. When every sourced finding is unconfirmed, the footer says "No confirmed findings to score" and the score stays null. When `rank()` accepts at least one direct finding, the footer shows "Estimated exposure" as that score out of 100, and the band: high, medium, or low. Each scored row shows its tier ("High tier", "Medium tier", or "Low tier") and a "What you can do" list of tips. The player can mark a scored finding "I'll lock this down" and choose "See new score". That reruns `rank()` on the findings still open and shows the previous score and the new one. It does not start another search. While the player is still walking, the HUD exposure meter counts only direct findings a stranger has already said. It starts at 0 and stays at 0 for a fictional walk.

The optional notebook records separate player reviews and produces a scoring hand-off from live sourced findings marked **mine**. [Notebook scoring hand-off](server/discovery/README.md#notebook-scoring-hand-off)
