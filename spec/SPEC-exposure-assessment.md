# Exposure assessment | V1 specification

**Status:** Approved for V1 on 8 December 2026. **Depends on:** [Findings](SPEC-findings.md). See the [approved map and shared commands, structure, and conventions](capability-map.md).

## Current implementation

The current scorer assigns confidence-weighted severity and applicable combination bonuses to eligible findings. The campus receipt uses directly attributed live evidence. The notebook produces separate scoring inputs for live sourced findings marked **mine**. The rubric estimates exposure, and the calibration and display questions below remain open. [Score calculation](../README.md#how-scoring-works)

## Objective and interface

Help a player decide which discovered detail deserves attention and why. Assess attributed findings, including supported combinations, and supply a review priority and a plain-language explanation linked to the evidence. Keep the quantity discovered and the completion status visible separately from any potential consequence. A single finding may merit attention.

**Open research question:** Which rubric, bands, tie rules, and session summary can the team defend? The branch assigns preset points to fictional findings. Those weights do not establish V1 thresholds or a probability of real-world harm. The team may approve qualitative bands or a numerical score after evaluating the evidence.

## Acceptance and verification

1. Have two teammates independently classify a common set of fictional findings. Record the consequence each reviewer identifies, supporting evidence, and disagreements. Revisit ambiguous rules before approving a rubric. Context and potential impact are research starting points. [NIST guidance on identifying information](https://csrc.nist.gov/pubs/sp/800/122/final) and [NIST Privacy Framework, Appendix D](https://www.nist.gov/system/files/documents/2020/01/16/NIST%20Privacy%20Framework_V1.0.pdf#page=39)
2. Once a rubric is approved, assess the same attributed findings twice in different arrival and encounter orders. The priority and rationale agree under the same rubric. Ending after a single NPC encounter still assesses all findings available at the session cut-off.
3. Use a sparse set containing one consequential finding. Its explanation remains prominent. A completed empty search reports no verified findings in the sources checked. A failed or interrupted search reports incomplete coverage.
4. Trace each explanation back to its sources. If evidence supports only a limited conclusion, the rationale preserves that limitation. A player's decision to keep a detail public is a valid outcome.

## Boundaries

- **Always** distinguish attribution, search coverage, and potential consequence.
- **Ask the team** to approve the research-backed rubric and aggregation method before presenting an overall rating as meaningful.
- **Never** translate an empty search, a timeout, or a short play session into a personal safety rating. Prediction of a player's actual likelihood of harm is outside V1.
