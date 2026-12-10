# NPC encounters | V1 specification

**Status:** Approved for V1 on 8 December 2026. **Depends on:** [Playable space](SPEC-playable-space.md), [findings](SPEC-findings.md), and [exposure assessment](SPEC-exposure-assessment.md). See the [approved map and shared commands, structure, and conventions](capability-map.md).

## Current implementation

Players can roam while the search runs. NPCs may ask up to two yes/no identity questions, then share distinct grounded details in Singlish. The game keeps the captions visible and can use a local browser voice when hosted speech is unavailable. The earlier prepared ordering, skip control, and timing experiment below describe the approved prototype. [Campus playtest](../breadcrumbs/README.md#playtest)

## Objective and interface

Give the player a reason to ask how a stranger knew something about them. The NPC can approach, ask a neutral attribution question, or deliver an AI-generated conversational line grounded in an attributed finding. Each reveal refers back to that finding. Text supports the whole exchange. The prototype already includes an ElevenLabs integration and browser speech fallback.

Prefer a softer opening. When three assessed findings are ready for the opening sequence, present third, second, then first in priority. The debrief includes the rest. When verified findings arrive slowly, allow exploration and progressive encounters. Arrival time and reveal order do not change the underlying assessment.

## Acceptance and verification

1. Provide three assessed fictional findings before play. Observe the preferred opening order. Check every detail in each line against its supporting evidence: a source confirming attendance at a match cannot support a claim that the player scored a goal.
2. Delay discovery, then release one or two verified findings. Movement remains available while waiting. The game can use the available findings without inventing additional reveals. With zero findings, exploration and ending the session still work.
3. Set `pendingClarification` in a session snapshot. The NPC displays its `question` and submits an answer or skip with its `promptId`. When the next snapshot clears the prompt, the NPC dismisses it and the player resumes roaming. No candidate-specific reveal occurs while attribution remains unresolved.
4. Make the voice service unavailable. The player can read the dialogue and continue. Test public presentation policy for both visual and spoken output once the team chooses it.

## Boundaries and open questions

- **Always** support text and link each personal reveal to the finding that justifies it.
- **Ask the team** to choose a timing threshold after measuring time to first verified finding and time to three assessed findings. Roughly ten seconds is an experiment. Public display and voice disclosure policy also remain open.
- **Never** require a globally fixed reveal order under slow discovery or make paid voice availability a condition of finishing. Additional scripted encounters for every remaining finding are optional.
