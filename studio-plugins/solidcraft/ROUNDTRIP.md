# Script-backed SolidCraft editing

The embedded UI is SolidCraft's native editor. Native edits regenerate immediately; Studio translates supported changes into hash-checked source edits in the background. A successful native sync does not import a new document or run a full export build. External script changes trigger source rebuilding and native history projection. Human-edit summaries are attached as hidden context to the next agent turn.

## Supported scope

- Existing mapped numeric dimensions and blind extrusion distances.
- New simple cylindrical holes.
- New constant-radius, exact-fit fillets and equal-distance chamfers on unambiguous individual edges; supported radius/distance edits.
- New origin-plane XY/XZ/YZ sketches containing finite line/circle/arc geometry and supported constraints. New standalone sketches can be consumed after a source rebuild.
- All-profile, one-sided blind sketch extrusions: join or cut.
- Full 360-degree sketch revolutions with a supported axis and join/cut operation.
- Single-feature patterns of supported hole/extrusion/revolution tools: one world-axis linear direction, or positive circular spans up to 360 degrees around world Z at the origin. Count includes the seed.
- Delete or reorder mapped Hole/Fillet features where source dependency checks permit it. Native acceptance alone does not prove that source reordering is safe.

New sketch/consumer source insertions are validated in memory before atomic replacement. Source hashes are checked before validation and again before replacement. Existing assertion failures and concurrent source changes refuse the write.

## Explicit limits

No general native-history serializer is claimed. Unsupported cases include face-attached/3D/spline sketches, arbitrary sketch geometry edits, selected profile subsets, tapered/two-sided/up-to-object extrusion, partial revolutions, variable/G2/face/tangent-chain fillets, unequal/angle chamfers, multi-feature/body/component/path patterns, skipped pattern instances, existing pattern count/spacing editing, and dependency-heavy history deletion/reorder. Feature display names may be regenerated from source rather than preserving a native-only rename.

Assemblies/mates, motion, surface/sheet-metal/weldment/plastic/Form features and native drawing sheets are not serialized into the part's build123d script. Drawing sheets are retained across same-part rebuilds within the live editor session. Drawing annotation references after topology changes and drawing persistence across app restart are not guaranteed. Retaining a hidden editor preserves its current native workspace when switching Studio tabs.

Unsupported native edits retain their preview and produce diagnostic logs. They do not silently become source truth. The next agent send waits for supported source synchronization; unresolved native drift must be resolved before sending. External source updates remain authoritative.

The installed CLI projection/export route is explicitly OCCT and verified at startup. The shipped browser runtime uses SolidCraft's SolidCore/SMLib engine for interactive edits. Tests compare supported source and OCCT results using symmetric Boolean differences; live Electron checks compare native/rebuilt volume, bounds and history. These are different validation layers, not a claim that the browser runtime itself uses OCCT.

## Studio workspace skills

The Surfacing, Weldments, Plastic, Forms, and Sheet Metal Part skills use `create_workspace_part` to create a Python model with an embedded native feature document. The Python model projects the history to STEP using the installed OCCT CLI whenever Studio builds it. Reopening the part imports the editable history from the script. Native edits use the normal hash-checked source splice and build validation. A Forms cage becomes source history after Finish Form.

This path applies to parts created by these skills with the native-history source format. Translating arbitrary Python surface, frame, plastic, or subdivision code into editable native features remains a separate task.

## Loading

Eligible part targets resolve directly to SolidCraft, with a neutral loading surface rather than a flash of Studio's separate viewer. Script tracing starts alongside the WASM runtime, resource chunks stream with bounded readahead, and a bounded content-keyed native-design cache avoids duplicate CLI projection work. Existing tab editors stay mounted while hidden. First-load WASM initialization is still substantial; tab return is much faster than a full renderer reload.
