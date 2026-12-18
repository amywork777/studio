---
name: weldments
description: Create editable SolidCraft weldments from sketch centerlines and structural profiles, with end caps, gussets and welds.
---

# Weldments in Studio

Build the frame from dimensioned sketch lines. Pass a real profile and wall thickness to frame.member. Select the actual support faces for end caps and gussets. A weld symbol or bead does not establish structural strength.

- Read [the working native command sequence](example.json). Adapt its geometry to the engineer’s dimensions and intended interfaces.
- Call `solidcraft.create_workspace_part` with workspace `weldments`, the command array and the absolute path of a new project Python file. Use the file that the tool writes as source.
- Build the part with the CAD skill and show its built document ID in Studio. Its own SolidCraft workspace has the editable history. Keep the native history literal in the Python file when changing the source.
- Report any rejected commands or geometry errors. Keep the requested design and do not silently replace its specialty features with a static STEP import.
