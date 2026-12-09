# Campus receipt

A walk ends in a receipt. The player consents, the search runs while they move around campus, and strangers may ask up to two yes/no questions before speaking sourced lines. Ending the walk asks the server for the receipt. `client/ui/campus-receipt.js` renders it. `client/campus/game.js` owns the walk and calls that receipt. There is no separate debrief screen.

## What the receipt shows

- Header: Breadcrumbs · SIT Punggol, the title, and the mode. Live play is "Live self-search". The fictional example is "Fictional walk".
- Coverage: "Search complete", "Search incomplete", or "Walk ended early".
- A count of findings and how many of them were heard on campus.
- When the search is incomplete but some evidence is present, a short note about that coverage.
- One row per finding: category, the claim, whether it was heard, used to tell profiles apart, or only found during the search, and the sources. A heard row also shows the line the stranger said.
- On a live walk, a direct finding is "Linked to the selected profile". Anything else is "Possible match".
- When `rank()` accepts at least one direct finding, the footer shows "Estimated exposure" as that score out of 100. The score is null when nothing direct was accepted, including a fictional walk and a receipt that only has possible matches. Provisional rows stay on the receipt and are not scored.
- Play again reloads the page and returns to the consent form.

The score comes from `logic/rank.js`. Category severity is weighted by confidence, and a bonus applies when a risky set of categories is present together. Only findings with `attribution` `direct` are passed in. The receipt shows the integer. It does not yet list a tier, tips, or a band.

## Planned separately

These are not part of the receipt described above:

- Show each scored finding's tier and "What you can do" tips, plus the overall band.
- Say when live search is not configured, instead of a generic incomplete search.
- Label an unconfirmed match as not scored, and say when there is no confirmed finding to score.
- Show a live exposure meter during the walk for direct findings already heard.
- Let the player mark scored findings to lock down and see the score before and after, without a new search.
