---
name: sheet-metal-part
description: Create an editable SolidCraft sheet metal part from a sheet rule, with flanges, hems, folds and a flat pattern that follow the bends.
---

# Sheet metal parts in Studio

Set the sheet rule first: thickness, inside bend radius and K-factor. Flanges take these from the rule. Use the shop’s K-factor when the engineer has one. Otherwise say which value you assumed and ask for theirs, since it sets the flat size.

- Read [the working native command sequence](example.json). Adapt its geometry to the engineer’s dimensions and intended interfaces.
- Call `solidcraft.create_workspace_part` with workspace `sheetMetal`, the command array and the absolute path of a new project Python file. Use the file that the tool writes as source.
- Build the part with the CAD skill and show its built document ID in Studio. Its own SolidCraft workspace has the editable history. Keep the native history literal in the Python file when changing the source.
- Draw the base as a closed sketch, then add each flange to an edge of the sheet by a point on that edge. Heights go to the outer face.
- Report any rejected commands or geometry errors. Keep the requested design and do not silently replace its specialty features with a static STEP import.
- A part that bends here is not a check that a shop can make it. Use the `sheet-metal` skill for that.
