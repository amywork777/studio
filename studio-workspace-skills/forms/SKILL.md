---
name: forms
description: Make editable SolidCraft subdivision forms for ergonomic grips, fairings and sculpted shapes.
---

# Forms in Studio

Start with a sparse control cage. Use form.prototype.set_vertices to shape it, then form.prototype.commit to retain an editable Form feature and make exportable CAD. In the editor, open Edit Form on that feature and Finish Form after cage edits.

- Read [the working native command sequence](example.json). Adapt its geometry to the engineer’s dimensions and intended interfaces.
- Call `solidcraft.create_workspace_part` with workspace `forms`, the command array and the absolute path of a new project Python file. Use the file that the tool writes as source.
- Build the part with the CAD skill and show its built document ID in Studio. Its own SolidCraft workspace has the editable history. Keep the native history literal in the Python file when changing the source.
- Report any rejected commands or geometry errors. Keep the requested design and do not silently replace its specialty features with a static STEP import.
