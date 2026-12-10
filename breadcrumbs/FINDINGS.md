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

On ending a finished or incomplete run, the receipt returns the matched evidence, including items that never reached an NPC. The browser records which finding IDs reached an encounter. Ending during the search or a pending question returns an interrupted receipt.

The campus receipt estimates exposure from directly attributed live findings. The optional notebook records separate player reviews and produces a scoring hand-off from live sourced findings marked **mine**. [Notebook scoring hand-off](server/discovery/README.md#notebook-scoring-hand-off)

[Prepared fixture records](data/persona.js) remain available to the older prototype helpers and automated tests.
