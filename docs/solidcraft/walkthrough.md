# SolidCraft in Studio walkthrough

The recording is in `studio-feedback-shots/solidcraft-workflow/walkthrough.mp4`. It follows the live Studio agent from a new request through a constraint-driven plate, then through native editing, Python, project versions, exports, the CAD mesh viewer, Toolbox, the parts library, an assembly and a saved drawing.

The source is Studio Electron's window content captured over local Chrome DevTools Protocol. The agent ran twice in the actual Studio chat. The creation used fully constrained sketches and a loop with `WIDTH/2 ± 15`. The second turn added a 0.5 mm chamfer and constrained the new pad at its existing size and position. It preserved the 6 mm thickness, 24 mm hole centerline, 1 mm fillet and 3 mm face-attached pad.

Tab navigation, dimensions, planar mate editing and the export menu were driven with UI input. The fillet, sketch and extrusion used SolidCraft's live command API. The edit cut agent wait time and unsuccessful takes, and reordered some scenes. The first screen is the open Studio project. macOS menus are outside the CDP image, so the export scene shows the actual Studio receipts. No hand-edit summary was placed in the composer.

The adjacent `walkthrough-edit.json` gives source time ranges. To reproduce the recording process, run the capture script against the local Electron debugging port, record the workflow and stop capture by creating the `stop` file in its output folder. The encoder accepts that folder, the JSON edit list and an MP4 destination.
