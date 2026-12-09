# SIT Punggol campus - coarse layout from floor plans

`campus-layout.json` is the machine-readable layout, in metres. Every entity carries a `src` of `from_plan`, `from_satellite` or `estimated`.

## 1. The two plots

SIT Punggol is two plots (Campus Heart about 4.9 ha / 4 buildings, Campus Court about 4.2 ha / 6 buildings).

| Source | What |
|---|---|
| Campus Heart combined floor plans | **Campus Heart (plot 1): blocks W1, W3, W5, W6 + links W2, W4**, Campus Green, Heritage Trail, far-left W7 grid (grid only, nothing drawn). 14 pages, A0 landscape, drawn **1:400**. No title block; each page is one storey over the whole plot. |
| Combined as-built overall plans | **Campus Court (plot 2): blocks E1-E6** - proposed SIT campus at Punggol North (plot 2): 10-storey admin block, 1/4/6/9-storey academic blocks, basement carpark. 14 pages, A1 landscape, **1:500**, with sections at 1:100. |

### Page index - Campus Heart (W blocks)

p1 1st Mezzanine | p2 1st Storey (L1: carpark deck, plant, labs, service; Forum/SSC in W1) | p3 2nd Mezzanine | **p4 2nd Storey (L2: main public level; Campus Green, Node, food court, lectorials)** | p5 3rd | p6 4th | **p7 5th (L5: W2 and W4 bridges, library, labs)** | p8 6th | p9 7th | p10 8th | p11 9th | p12 10th | p13 Lower roof | p14 Upper roof.

Titles are drawn as outlined text, read from the page images.

### Page index - As-built (E blocks)

p1 Basement (carpark) | **p2 1st Storey (L1: ground, main entrance, + sections)** | p3 1st Storey Mezzanine | p4 2nd Storey | p5 2nd Storey Mezzanine | p6 3rd | p7 4th | **p8 5th (link bridges E1-E6, E6-E5)** | p9 6th (roof over link bridges) | p10 7th | p11 8th | p12 9th | p13 10th (PV panels) | p14 Roof plan (roof garden, PV).

FFL (RL) read from the plans: Basement 103.4, Promenade 105.0, 1st 108.1, 1st mezz 111.6, 2nd 116.1, 2nd mezz 120.6, 3rd 125.1, 4th 129.6, 5th 134.1, 6th 138.6, 7th 143.1, 8th 147.6, 9th 152.1, 10th 156.6, roof 164.5 (so +4.5 m per storey above L2; L1 is a double-height 8 m).

## 2. Scale, georeferencing, and frame

- **As-built:** printed 1:500. 10800 mm grid bays measure 61 pt = 0.177 m/pt (A1, 1 pt = 0.1764 m at 1:500).
- **Campus Heart:** not printed on the sheet. Bays of 12000 / 4500 / 10500 mm measure 85 / 31 / 75 pt, i.e. 0.141 m/pt = **1:400** on A0. With that scale the plan outlines of W1/W3/W5/W6 match the OpenStreetMap building outlines.
- **Georeference:** Campus Heart plan is rotated -4.5 deg vs north and fits W1/W3/W5/W6 within about 3 m. Campus Court rotation 0, translation fitted on the E2/E3 north block, about +-8 m.
- **Frame in `campus-layout.json`:** origin lat 1.4130 N, lon 103.9100 E; +x east, +z south (north = -z), +y up; y = 0 at L2 / Campus Green level (about SHD +15.0 m per a plan note).
- The Campus Heart W4/W2 bridges, the landbridge and Campus Boulevard use OpenStreetMap geometry for the route and plan labels for the level.
- Satellite geometry is OpenStreetMap building and footway outlines, plus SIT public pages and the BCA UDEA 2025 media-tour description. Satellite imagery itself was not viewed.

## 3. Campus structure

1. Two plots separated along Campus Boulevard: **Campus Heart (west, W blocks)** and **Campus Court (east, E blocks)**, about 200 m apart centre to centre. Campus Boulevard runs east-west along z ~ -165 (north edge). The L2 landbridge joins Heart to Court.
2. **W1** (north): library wing (east bar, 10 storeys) plus roofed **The Node** plaza at L2. Forum at L1.
3. **W3**: L-shaped, wraps the south and east edges of **Campus Green** (lawn on the L2 podium, carpark below). L2 = food court (east bar) plus student activities centre (south bar); labs above.
4. **W5** (west): L-shape of lectorials (L2) and labs. **W6 / Hatchery** north of it.
5. **W2 bridge** (L5, about 90 m north-south) links W1 library to W3 east bar. **W4 canopy walk** (L5, about 85 m east-west) links W3 south bar to W5. Small W5-W6 link.
6. Heritage Trail / Community Park fills the strip between W5/W6 and the Green.
7. Campus Court: long **north block E2+E3** (east-west, 9 and 4 storeys, auditorium LT250 in E3), **E1** tower (10 storeys), central **E6** around a triangular water feature, **E5** diagonal lab block, **E4** Foodgle food court (single storey).
8. Court link bridges at L5: E1 to E6, E6 to E5. E1 to E2 link is at L2.
9. Levels L1..L10, plus mezzanines. W floor-to-floor is estimated 4.5 m. E floor-to-floor is 4.5 m measured (L1 is 8 m).
10. Lifts and stairs: passenger (PL) and fire/service (FL) lifts plus stair cores, read from plan labels, clustered per block.

## 4. Where plans, satellite and public sources disagree

- **Bridge levels:** UDEA says W2 at Level 5. A Campus Heart note says "Link W2 above (Level 6)". The L5 sheet labels W2 and W4 "Canopy Walk". OpenStreetMap tags W2 and W4 as level 5. The layout uses **L5**. UDEA also lists a Level-2 crossing from W3 to W5; there is no separate L2 bridge on the L2 sheet, so that link is treated as on-grade via the trail.
- **Level counts:** OpenStreetMap gives W3 12 levels, Library 11, W5 10, Hatchery 10. The plans show 10 storeys plus two roofs. The layout uses 10.
- **E1/E6 outlines are coarse.** The plan E1 podium extends east and south of the tower outline (the layout uses the plan extent). The E6 outline is low-confidence.
- **Naming:** "The Hatchery" is taken as W6. Blocks W2 and W4 are the bridges.
- SIT places the W3 food court "Wholesome by Food Canopy" at **L2**, which matches the plan. E4 "Foodgle Hub" is the Court food court.

## 5. Missing or unclear

- **Per-level building outlines were not traced.** Each building reuses its base outline for every level. Real upper levels step in and have voids (for example the W3 east-bar void at L5, and the W1 plaza, which is low-rise only).
- **Room rectangles:** positions come from plan text labels (accurate to a few metres). Sizes are estimated. Interior partitions are not extracted. The named spaces cover the main public rooms only.
- **Corridors:** spine lines from the block geometry (estimated), 4-6 m wide. Not traced from the plan.
- **Lifts and stairs:** positions are the label points, next to the core rather than its outline. `levels_seen` records which sheets carried the label. E3 has none.
- **W-block elevations** are estimated (no finished-floor levels on the Campus Heart sheets). L1 at -5.7 m is inferred from the Forum at SHD +9.3 against Campus Boulevard at +15.0. **L5 bridge heights differ by 4.5 m between the plots** (W L5 = +13.5, E L5 = +18.0). They never meet at L5. They meet at L2.
- The through-block link at W3 L2 and some entrances are estimated. Basement and carpark (L1 under the Green, B1 under Court) are not part of the walk model.
- W7 is only a grid (future plot) and is not included. The datum offset between the two plots' level datums is unknown.

## 6. Recommended compact route

Campus Heart loop (W1, W2, W3, Campus Green):

1. Start on Campus Boulevard (north, z ~ -165) and enter **W1 Forum (L1)**, then **The Node** plaza (L2).
2. Go up to **W1 L5** (library, event hall) and cross the **W2 Collaboration Loop** (L5, about 90 m).
3. Land in the **W3 east bar at L5**, then down to the **W3 L2 food court** and out onto **Campus Green**.
4. Optional: **W4 canopy walk (L5)** to the W5 amphitheatre.

Campus Court (E1 lobby, E6, the L5 link bridges, E4 food court) is the other walkable zone. Court geometry is less certain than Heart. The two plots meet on the L2 landbridge, not at L5.
