---
name: plastic
description: Create editable SolidCraft plastic parts with bosses, snap fits, lips, ribs and draft.
---

# Plastic in Studio

Model the shell or lid first. Name the target body and pick the actual seating face. A snap fit needs a hook direction and clearance. Feature sizes and material rules are design inputs, not molding validation.

- Read [the working native command sequence](example.json). Adapt its geometry to the engineer’s dimensions and intended interfaces.
- Call `solidcraft.create_workspace_part` with workspace `plastic`, the command array and the absolute path of a new project Python file. Use the file that the tool writes as source.
- Build the part with the CAD skill and show its built document ID in Studio. Its own SolidCraft workspace has the editable history. Keep the native history literal in the Python file when changing the source.
- Report any rejected commands or geometry errors. Keep the requested design and do not silently replace its specialty features with a static STEP import.
