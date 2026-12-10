# Playable space | V1 specification

**Status:** Approved for V1 on 8 December 2026. **Depends on:** None. See the [approved map and shared commands, structure, and conventions](capability-map.md).

## Current implementation

The default Three.js map includes both Campus Heart and Campus Court at SIT Punggol. The original Campus Heart map is available locally with `?map=heart`. The floor plan notes record which dimensions and routes are approximate. [Maps](../README.md#two-maps) · [Campus layout](../breadcrumbs/data/CAMPUS-LAYOUT.md)

## Objective and interface

Give the player a recognisable part of SIT Campus Heart to explore while the public search runs. The approved reference is the Campus Heart floor plan provided by SIT Estates. The prototype already models a simplified Level 2 in Three.js. Blender is a candidate for asset authoring. Campus Court can extend the environment when its plan becomes available.

The space owns the avatar, camera, navigable area, crowd placement, and positions where an NPC can reach the player. Encounters owns what an NPC says and when. The space must be usable with no findings available.

## Acceptance and verification

1. Start a session with discovery held pending. Use third-person movement and camera controls to walk between two recognisable Campus Heart landmarks, such as the Food Court and Campus Green.
2. With a prepared encounter available, walk the route and observe an NPC reach conversational distance in an accessible area. Finish the conversation and continue walking.
3. Repeat without a Campus Court asset or ElevenLabs connection. The route, camera, and crowd remain usable.

## Boundaries and open questions

- **Always** use a reachable route and check that the player can resume exploration after an encounter.
- **Ask the team** which part of the Estates plan must be recognisable on demo day and whether Blender assets add enough value on that route.
- **Never** require a Campus Court plan or a full campus reconstruction to demonstrate the Campus Heart route. Architectural fidelity beyond the agreed demo area is deferred.
