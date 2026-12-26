---
name: surfacing
description: Create curved surface models in Studio SolidCraft, including lofts, sweeps, trims, stitched skins and thickness.
---

# Surfacing in Studio

Use open sketch curves for a skin. Loft and sweep commands take their source sketch names and curve IDs. Trim preserves the region at the keep point. Stitch only sheets that actually share an edge. Thicken after the skin is complete.

- Read [the working native command sequence](example.json). Adapt its geometry to the engineer’s dimensions and intended interfaces.
- Call `solidcraft.create_workspace_part` with workspace `surfacing`, the command array and the absolute path of a new project Python file. Use the file that the tool writes as source.
- Build the part with the CAD skill and show its built document ID in Studio. Its own SolidCraft workspace has the editable history. Keep the native history literal in the Python file when changing the source.
- Report any rejected commands or geometry errors. Keep the requested design and do not silently replace its specialty features with a static STEP import.
