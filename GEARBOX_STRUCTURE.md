# GEARBOX_STRUCTURE.md

Developer guide to the **Watch Movement Gearbox Designer** web app.

This document explains how the app is built, how its pieces fit together, the data model, the coordinate/rendering pipeline, the gear math, and how to extend or debug it. It is written for a developer who has never seen the code and needs to make changes confidently.

---

## 1. What the app is

A self-contained, single-page browser app for laying out and validating simplified watch-movement gear trains. You place **arbors** (rotating shafts) carrying **gear components** (wheels and pinions) on a rectangular **movement plate**, **mesh** components together, then simulate rotation and inspect RPM propagation, gear ratios, center-distance errors, and layout warnings.

It is a **concept/layout tool**, not watchmaking CAD. The gear geometry is idealized (tangent pitch circles), and several checks are warnings-only by design.

### Hard constraints to preserve when editing

- **No build step, no dependencies, no server.** The app must keep running by opening `index.html` directly (`file://`) in a modern browser. Do not introduce npm packages, bundlers, ES module `import`, or anything requiring a dev server.
- **Vanilla JS only**, wrapped in a single IIFE. No framework.
- **All rendering is Canvas 2D.** The DOM is used only for the surrounding control panels.

---

## 2. File layout

The entire app is three files at the repo root:

| File | Lines (approx) | Responsibility |
|------|------|----------------|
| [index.html](index.html) | ~163 | Static DOM shell: top bar, left tool panel, center canvas, right inspector panel, and the JSON import/export `<dialog>`. Defines every element ID the JS reads. Loads `styles.css` and `app.js`. |
| [styles.css](styles.css) | ~203 | Dark theme via CSS custom properties (`:root`), three-column CSS grid layout (`.workspace`), component styling, and two responsive breakpoints (1180px, 860px). |
| [app.js](app.js) | ~1272 | All application logic. One IIFE. Contains state, gear math, the render loop, event handlers, analysis, and persistence. |

`README.md` is the user-facing description and modeling-assumptions note.

There are no tests, no linter config, and no CI. Verification is manual: open `index.html` and exercise the UI.

---

## 3. High-level architecture

```
                    ┌──────────────────────────────────────────────┐
                    │                  app.js (IIFE)               │
                    │                                              │
  DOM events  ───▶  │  Event handlers  ──┐                         │
  (pointer,         │  (onMouseDown,     │                         │
   inputs,          │   onMouseMove,     ▼                         │
   buttons)         │   bindEvents)   mutate  ──▶  state (single   │
                    │                              source of truth)│
                    │                                 │            │
                    │   computeAnalysis() ◀───────────┤            │
                    │   (pure, derives RPM,           │            │
                    │    mesh health, collisions)     ▼            │
                    │                            draw()  ──▶ Canvas │
                    │                            updateEditor() ──▶ │
                    │                            updateAnalysis()──▶│  right-panel DOM
                    └──────────────────────────────────────────────┘
```

The mental model is a small **unidirectional flow**:

1. A user action (pointer event, form input, button click) runs a handler.
2. The handler **mutates `state`** directly (plain object, no immutability).
3. The handler then calls the relevant refresh functions: `draw()` (canvas), `updateEditor()` (selection inspector), and/or `updateAnalysis()` (gear-train panel).

There is **no reactive binding and no diffing.** Every visual update is an explicit function call after a mutation. This is the single most important convention to internalize: **if you change `state`, you must call the appropriate refreshers yourself**, or the screen will go stale.

`computeAnalysis()` is effectively a **pure derivation** over `state` — it reads `state` and returns a fresh analysis object without mutating anything. It is called from both `draw()` and `updateAnalysis()` (i.e. computed more than once per interaction; this is fine at this scale, but see §11).

---

## 4. The data model (`state`)

Defined at [app.js:13](app.js). One global object, the single source of truth.

```js
state = {
  tool,                // active tool: 'select' | 'wheel' | 'pinion' | 'compound' | 'mesh' | 'measure'
  plate: { width, height, grid },   // millimeters
  arbors: [ Arbor, ... ],
  meshes: [ Mesh, ... ],
  selectedArborId, selectedComponentId,
  meshFirst,           // component id of first click during a mesh operation (or null)
  measureFirst,        // arbor id of first click during a measure operation (or null)
  drag,                // active drag descriptor (or null)
  showGrid, showPitch, showClearance,        // canvas display toggles
  snapOnMesh, liveSnap, meshTolerance,       // meshing behavior
  driveArborId, driveRpm, simulate, time,    // simulation
  lastFrame,           // perf.now() timestamp for the animation loop
  notes,               // freeform design notes string
  transform: { scale, originX, originY, cssW, cssH },  // mm↔canvas mapping, derived
}
```

### Entities

**Arbor** — a rotating shaft at a position on the plate. Carries one or more coaxial components that all spin together.

```js
Arbor = {
  id,          // 'arbor1', 'arbor2', ...  (string, prefix + counter)
  name,        // display label, e.g. 'Center arbor'
  x, y,        // position in mm (plate coordinates)
  locked,      // boolean; locked arbors cannot be dragged or snap-moved
  components: [ Component, ... ],
}
```

**Component** — a single gear (wheel or pinion) on an arbor.

```js
Component = {
  id,        // 'component1', ...
  name,      // 'Barrel wheel', 'Center pinion', ...
  type,      // 'wheel' | 'pinion'  (affects spokes only; geometry is identical)
  teeth,     // integer, clamped 6..180
  module,    // mm, clamped 0.04..0.5  (gear module = pitch diameter / teeth)
  layer,     // integer 0..5; the vertical plane the gear sits in
  color,     // hex string
  phase,     // starting rotation offset in radians (used for staggered render)
}
```

**Mesh** — an undirected meshing relationship between two components on *different* arbors.

```js
Mesh = {
  id,   // 'mesh1', ...
  a,    // component id
  b,    // component id
}
```

Meshes reference components by **id**, not by object reference, so they survive serialization. `findComponent(id)` ([app.js:145](app.js)) resolves an id back to `{ arbor, comp }`.

### ID generation

`ids = { arbor, component, mesh }` counters at [app.js:5](app.js). `makeId(prefix)` ([app.js:77](app.js)) returns `` `${prefix}${ids[prefix]++}` ``. On load/import, `updateCountersFromState()` ([app.js:1117](app.js)) scans existing ids, extracts the numeric suffix with `numericSuffix()`, and bumps each counter past the max so new ids never collide.

### DOM cache

`dom = { ... }` at [app.js:38](app.js) caches `getElementById` lookups for every interactive element. When you add a new control, add it to the HTML, add its id here, and wire it in `bindEvents()`.

---

## 5. Coordinate systems and the transform

There are **two coordinate spaces** and you must always know which one you are in:

- **Plate space (mm):** the logical model. Arbor `x`/`y`, plate `width`/`height`, all radii, and center distances are millimeters. Origin `(0,0)` is the top-left corner of the plate.
- **Canvas/CSS space (px):** what gets drawn. The drawing context is pre-scaled for device pixel ratio (`dpr`) so all draw calls use CSS pixels.

### The transform (`state.transform`)

Computed by `updateTransform()` ([app.js:190](app.js)):

- `scale` = px-per-mm. Fits the plate inside the canvas with a 38px margin, taking the smaller of the width/height fit ratios, floored at `1`.
- `originX`, `originY` = canvas center in CSS px. The plate is drawn **centered**.
- `cssW`, `cssH` = canvas CSS size, set in `resizeCanvas()`.

### Conversions

- `mmToCanvas({x, y})` ([app.js:199](app.js)) — plate mm → canvas px. Used everywhere in `draw*` functions.
- `canvasToMm(clientX, clientY)` ([app.js:207](app.js)) — raw pointer event coordinates → plate mm. Subtracts `canvas.getBoundingClientRect()` first, so it accounts for the canvas's page position. Used at the start of every pointer handler.

### Device pixel ratio

`resizeCanvas()` ([app.js:178](app.js)) sets the canvas backing-store size to `cssSize * dpr` and calls `ctx.setTransform(dpr, 0, 0, dpr, 0, 0)` so the rest of the code can draw in CSS pixels and still get crisp output on retina displays. It is bound to `window.resize` and called once at init.

> **Gotcha:** `resizeCanvas()` reassigns `canvas.width`/`canvas.height`. The literal `width="1200" height="820"` attributes in the HTML are just an initial placeholder; the real size is driven by CSS layout + dpr at runtime.

---

## 6. Gear math

Centralized in four small helpers ([app.js:83–97](app.js)). All distances in mm.

| Function | Formula | Meaning |
|----------|---------|---------|
| `pitchRadius(comp)` | `teeth * module / 2` | Pitch circle radius — the "effective" rolling radius for meshing. |
| `pitchDiameter(comp)` | `teeth * module` | Pitch diameter. |
| `outerRadius(comp)` | `pitchRadius + module` | Addendum/tip radius (used for hit-testing and draw extents). |
| `rootRadius(comp)` | `max(0.03, pitchRadius - module*0.75)` | Dedendum/root radius (tooth valley); floored so tiny pinions still render. |

**Key modeling identity:** two meshing gears are correctly spaced when the **center distance equals the sum of their pitch radii**. This single rule drives meshing, snapping, mesh-health error, and the RPM ratio. See:

- Snap target: `target = pitchRadius(a) + pitchRadius(b)` ([app.js:718](app.js), [app.js:750](app.js)).
- Mesh-health error: `error = actualCenterDistance - target` ([app.js:818](app.js)).
- RPM ratio: driven gear speed = `-driver_rpm * driver_teeth / driven_teeth` (negative = direction reversal). See §8.

Two components on the **same arbor** are coaxial and assumed to share RPM exactly; meshing within one arbor is rejected ([app.js:658](app.js)).

---

## 7. Rendering pipeline

Everything visual is drawn imperatively in `draw()` ([app.js:229](app.js)), called after any state change and on every simulation frame. The draw order (back to front):

1. `updateTransform()` then `clearRect`.
2. Plate background (rounded-rect gradient) + border.
3. `drawGrid()` (if `showGrid`) — minor grid lines plus brighter center crosshair, clipped to the plate.
4. `drawPlateHoles()` — four decorative corner screw holes.
5. `computeAnalysis()` once, then `drawMeshes(analysis)` — mesh connector lines color-coded by health, with a center-distance-error label at the midpoint; also draws the highlight ring around `meshFirst` during a mesh op.
6. `drawMeasureDraft()` — dashed ring around the first-picked arbor during a measure op.
7. **Arbors**, sorted by `maxOuter` ascending so larger gears render behind smaller ones ([app.js:258](app.js)). Each `drawArbor()`:
   - draws its components largest-first (`drawGearComponent()`),
   - draws the arbor pivot dot (yellow if locked),
   - draws the selection ring if selected,
   - draws the name label and live RPM label.
8. `drawWarnings(analysis)` — red "!" badges at the midpoint of each unmanaged collision (if `showClearance`).

### Drawing a gear (`drawGearComponent`, [app.js:422](app.js))

- Translates to the arbor center and rotates by `angle` (sim rotation + `comp.phase`).
- Builds a star polygon alternating `outerRadius`/`rootRadius` over `teeth*2` points to suggest teeth — but **only up to 96 teeth**; above that it draws a plain circle for performance/legibility.
- Fills with a radial gradient (`lighten`/`darken` of `comp.color`), strokes white if it's the selected component.
- Optionally draws the dashed pitch circle (`showPitch`).
- `drawSpokes()` draws 5 spokes for wheels, none for pinions — this is the **only visual difference between `wheel` and `pinion`**; their geometry is otherwise identical.

`shade()`/`lighten()`/`darken()` ([app.js:515–532](app.js)) do simple hex RGB interpolation toward white/black.

### The animation loop (`tick`, [app.js:1254](app.js))

A single `requestAnimationFrame` loop runs for the app's lifetime. It computes `dt` (capped at 0.05s to avoid jumps after tab-switch), and **only when `state.simulate` is true** advances `state.time` and calls `draw()`. When not simulating, `tick` does nothing but reschedule, so static editing redraws happen via direct `draw()` calls from handlers, not the loop.

Rotation angle per arbor: `angle = time * rpm * 2π / 60` ([app.js:384](app.js)) — i.e. `rpm` revolutions per minute converted to radians, scaled by elapsed seconds.

---

## 8. Gear-train analysis (`computeAnalysis`, [app.js:776](app.js))

A pure function returning `{ rpmByArbor, conflicts, meshHealth, collisions, drive }`.

### RPM propagation (BFS)

1. The **drive arbor** is `state.driveArborId` (fallback: first arbor). It gets `rpm = state.driveRpm`.
2. Breadth-first traversal over the mesh graph: for each arbor popped from the queue, every mesh touching it propagates speed to the *other* arbor via `nextRpm = -currentRpm * driverTeeth / drivenTeeth`. The **sign flips** each mesh (meshed gears counter-rotate).
3. First assignment wins and enqueues the arbor; a later **conflicting** assignment (differs by > 0.001) is recorded in `conflicts` rather than overwriting — this is how the app detects an over-constrained / contradictory loop in the train.
4. Arbors never reached by the BFS have **no RPM** ("unlinked" in the table).

> Note: propagation crosses **meshes only**. Coaxial components on one arbor inherit the arbor's single RPM automatically because RPM is tracked per *arbor*, not per component (`rpmByArbor`).

### Mesh health (`meshHealth`)

Per mesh: `target` (sum of pitch radii), `actual` (center distance), `error = actual - target`, plus `moduleMismatch` and `layerMismatch` flags. The UI classifies:

- `|error| <= meshTolerance` and matching module → **OK** (green).
- `error < -meshTolerance` → **Too close** (red, gears overlapping).
- otherwise → **Gap** (amber).

### Collisions (`collisions`)

Brute-force O(n²) over all components on different arbors. Two components collide when they are on the **same layer**, **not meshed**, and their pitch circles overlap by more than `meshTolerance` ([app.js:824–842](app.js)). This is the "unmanaged overlap" warning — gears in the same plane fouling each other.

### Where analysis is consumed

- `draw()` uses `meshHealth` (line colors/labels) and `collisions` (warning badges) and `rpmByArbor` (rotation + labels).
- `updateAnalysis()` ([app.js:846](app.js)) re-runs it and renders the right-panel HTML: drive name, selected-output **ratio** (`selectedRpm / driveRpm`), warning badges, an arbor/RPM table, and a mesh/center-distance table.

---

## 9. Interaction model

### Tools (`state.tool`)

Set via `setTool()` ([app.js:759](app.js)), which clears in-progress mesh/measure picks, toggles the active button class, and sets a status hint. Tools:

| Tool | Behavior on canvas click (`onMouseDown`, [app.js:555](app.js)) |
|------|----------------------------------------------------------------|
| `select` | Hit-test; select the component; begin dragging its arbor (unless locked). |
| `wheel` / `pinion` / `compound` | Create the entity at the clamped click point, then auto-switch back to `select`. |
| `mesh` | `handleMeshClick()` — first click sets `meshFirst`, second click creates the mesh. |
| `measure` | `handleMeasureClick()` — first click sets `measureFirst`, second prints center distance. |

### Pointer handling

Uses **Pointer Events** (`pointerdown/move/up/leave`), bound in `bindEvents()` ([app.js:944](app.js)).

- `onMouseDown` ([app.js:555](app.js)) — dispatches by tool; for `select`, sets up `state.drag` with the arbor's start position and the pointer's start mm, and calls `setPointerCapture`.
- `onMouseMove` ([app.js:612](app.js)) — always updates the cursor mm readout. If dragging, repositions the arbor by the pointer delta (clamped to the plate), optionally `snapArborToBestMesh` if `liveSnap`, then refreshes editor/analysis/draw. Note it calls `updateEditor(false)` so the component `<select>` isn't rebuilt mid-drag.
- `onMouseUp` ([app.js:629](app.js)) — clears `state.drag`, releases pointer capture, sets a status message. Also bound to `pointerleave` so dragging off-canvas ends cleanly.

### Hit-testing (`hitTest`, [app.js:534](app.js))

Returns the topmost `{ arbor, comp, distance, outer }` under a plate point. A component is hit if the point is within `outerRadius + 0.2` mm of its arbor center. Ties are broken to prefer components the point is strictly *inside*, then by smaller outer radius (so small pinions on a compound arbor are selectable over the big coaxial wheel).

### Meshing flow (`handleMeshClick`, [app.js:638](app.js))

Two-click: store `meshFirst` component id, then on the second valid component create `{id, a, b}`. Guards: clicking empty space cancels; same-arbor pairs are rejected; duplicate meshes are rejected. If `snapOnMesh`, the new mesh is immediately snapped. A module-mismatch warning is appended to the status line (real gears need equal module).

### Snapping

- `snapMesh(meshId, preferredMoveArborId)` ([app.js:711](app.js)) — moves one arbor along the line between the two so the center distance equals the pitch-radius sum. Chooses which arbor moves: the preferred one, else the non-locked one; refuses if the mover is locked.
- `snapArborToBestMesh(arborId)` ([app.js:739](app.js)) — finds the arbor's mesh whose current center distance is closest to its target and snaps that one. Used by live-drag snapping and the "Snap selected to its meshes" button.

---

## 10. Right-panel inspector and controls

### Selection editor (`updateEditor`, [app.js:896](app.js))

Reflects the currently selected arbor+component into the form fields. Toggles between the empty-state hint and the editor. The `writeValues` flag (default `true`) controls whether the component `<select>` is rebuilt — pass `false` during continuous edits (drag, typing in number fields) to avoid clobbering focus/selection. Also renders the per-component metrics tiles (pitch diameter/radius, outer radius, layer).

Every field is wired in `bindEvents()` to mutate `state` and re-refresh. Important coupling: changing **type** also resets the component `name` to "Wheel"/"Pinion" ([app.js:975](app.js)); editing **teeth/module** re-runs `updateEditor(false)` so metrics stay current.

### Buttons (wired in `bindEvents`)

- **Add coaxial pinion** (`addCoaxialToSelected`) — adds a wheel or pinion to the selected arbor on a new top layer; alternates type so you don't get two pinions by default.
- **Duplicate** (`duplicateSelectedArbor`) — clones the arbor +2mm offset, stripping component ids so fresh ones are generated.
- **Delete component / Delete arbor** — remove the entity and **cascade-delete any meshes** referencing it. Deleting the last component of an arbor deletes the arbor. Deleting the drive arbor reassigns drive to the first remaining arbor.
- **Set selected as drive** / **Start/Stop simulation** — set `driveArborId`/`driveRpm`, toggle `state.simulate`.
- **Snap selected to its meshes** / **Clear all meshes**.
- Left-panel sliders/checkboxes write plate dims, grid, tolerance, and display/meshing toggles.

`updateControls()` ([app.js:924](app.js)) pushes `state` values *into* the left-panel inputs and value labels — call it after any programmatic state load so the controls reflect reality.

---

## 11. Persistence and import/export

### Serialization

- `serialize()` ([app.js:1084](app.js)) — returns a plain object `{ app, version: 1, plate, arbors, meshes, driveArborId, driveRpm, notes }`. This is the canonical wire/storage format. Note it does **not** include transient UI state (tool, selection, simulation, display toggles).
- `hydrate(data)` ([app.js:1097](app.js)) — validates `data.arbors` is an array, deep-ish copies arbors/components, restores plate/meshes/drive/notes, resets selection to the first arbor, then `updateCountersFromState()` + refresh everything. Throws on invalid input.

### localStorage

- Keys are namespaced `watchMovementGearbox:<name>` (`storageKey()`, [app.js:1165](app.js)).
- `saveDesign()` / `loadSavedDesign()` / `deleteSavedDesign()` operate on the name typed in the field or selected in the list. `savedNames()` enumerates by key prefix; `refreshSavedList()` repopulates the `<select>`. Double-click a list entry to load.

### JSON dialog

- **Copy JSON** (`copyJson`) tries `navigator.clipboard.writeText`; if blocked (common on `file://`), it falls back to showing the JSON in the `<dialog>`.
- **Import JSON** opens the `<dialog>` pre-filled with the current design; **Import** parses and `hydrate`s it, alerting on parse/validation errors.

### PNG export

`exportPng()` ([app.js:1156](app.js)) forces a `draw()`, then `canvas.toDataURL('image/png')` into a synthetic download link. Filename is date-stamped.

### Default design

`loadDefaultDesign()` ([app.js:1212](app.js)) is both the initial content and the **Reset** target. It builds a five-arbor simplified train (barrel → center → third → fourth → escape), wires four meshes, sets the barrel as drive, and resets counters. Use it as the reference example of how to construct a design programmatically.

---

## 12. Startup sequence

`init()` ([app.js:1264](app.js)), the last thing the IIFE does:

1. `bindEvents()` — attach all listeners.
2. `loadDefaultDesign()` — populate initial state and render the panels.
3. `resizeCanvas()` — size the canvas for the viewport/dpr and do the first draw.
4. `requestAnimationFrame(tick)` — start the (idle-until-simulating) render loop.

---

## 13. How to make common changes

**Add a new gear property (e.g., a "hub diameter").**
1. Add it to the component objects created in `addArbor`/`createWheelAt`/etc. (with a default).
2. Add a form control in `index.html`, cache its id in `dom`, and wire it in `bindEvents()` to mutate `state` + call `updateEditor(false); updateAnalysis(); draw()`.
3. If it affects geometry, use it in the relevant math helper and in `drawGearComponent`.
4. `serialize`/`hydrate` need no change as long as the property lives on the component object (they copy whole components) — but bump `version` if you change the format meaningfully and want to branch on it in `hydrate`.

**Add a new tool.**
1. Add a `<button class="tool" data-tool="yourtool">` in `index.html`.
2. Add a branch in `onMouseDown` and a status message in `setTool`.
3. If it's a two-click interaction, follow the `meshFirst`/`measureFirst` pattern (store an id on `state`, reset it in `setTool`, and draw any in-progress affordance in `draw`).

**Change gear geometry/meshing rules.** Edit the helpers in §6. Because meshing, snapping, health, and ratio all derive from `pitchRadius`, changing that one function changes the whole model coherently.

**Add a new warning.** Compute it in `computeAnalysis` (return it on the analysis object), surface a badge in `updateAnalysis`, and optionally draw an overlay in `draw` (gate it behind a `state.show*` toggle like the others).

---

## 14. Conventions, gotchas, and known sharp edges

- **You must refresh manually.** There's no reactivity. After mutating `state`, call `draw()` and, when the inspector or analysis is affected, `updateEditor()`/`updateAnalysis()`. Forgetting this is the #1 source of "nothing happened" bugs.
- **`updateEditor(false)` vs `updateEditor()`.** Pass `false` during continuous interactions to avoid rebuilding the component `<select>` (which would reset its value and steal focus).
- **`computeAnalysis()` runs multiple times per frame** (once in `draw`, again in `updateAnalysis`). It's pure and cheap at this scale; if you add expensive analysis or large trains, consider computing once and threading the result through, or memoizing on a `state` dirty flag.
- **Collision and mesh checks are O(n²)** over components/meshes. Fine for watch-train sizes; not built for hundreds of gears.
- **`type` ('wheel'/'pinion') is cosmetic only** (spokes). It does not change math. Don't assume pinion-specific geometry exists.
- **Clamps are everywhere.** Positions clamp to the plate; teeth to 6..180; module to 0.04..0.5; scale floored at 1. Respect these ranges when generating designs programmatically or you'll get silently clamped values.
- **RPM is per-arbor, not per-component.** Coaxial parts share speed by construction; the ratio math lives on the mesh edges only.
- **Conflicts are detected, not resolved.** An over-constrained train keeps the first-assigned RPM and flags the contradiction; it does not average or error out.
- **`file://` clipboard restrictions.** `copyJson` may fall back to the dialog when run from the filesystem — this is expected, not a bug.
- **No undo/redo.** Reset and Delete are destructive; Reset is confirm-guarded, deletes are not.

---

## 15. Quick reference — key functions

| Concern | Function(s) | Location |
|---------|-------------|----------|
| State definition | `state` | [app.js:13](app.js) |
| Gear math | `pitchRadius`, `outerRadius`, `rootRadius`, `pitchDiameter` | [app.js:83](app.js) |
| Create entities | `addArbor`, `createWheelAt`, `createPinionAt`, `createCompoundAt` | [app.js:99](app.js) |
| Lookups | `findArbor`, `findComponent`, `getSelected`, `hitTest` | [app.js:141](app.js), [app.js:534](app.js) |
| Coordinate transform | `updateTransform`, `mmToCanvas`, `canvasToMm`, `resizeCanvas` | [app.js:178](app.js) |
| Render | `draw`, `drawArbor`, `drawGearComponent`, `drawMeshes` | [app.js:229](app.js) |
| Simulation loop | `tick` | [app.js:1254](app.js) |
| Analysis | `computeAnalysis`, `updateAnalysis` | [app.js:776](app.js) |
| Input handlers | `onMouseDown/Move/Up`, `handleMeshClick`, `handleMeasureClick` | [app.js:555](app.js) |
| Snapping | `snapMesh`, `snapArborToBestMesh` | [app.js:711](app.js) |
| Inspector | `updateEditor`, `updateControls` | [app.js:896](app.js) |
| Persistence | `serialize`, `hydrate`, `saveDesign`, `copyJson`, `importJson`, `exportPng` | [app.js:1084](app.js) |
| Defaults / boot | `loadDefaultDesign`, `init` | [app.js:1212](app.js), [app.js:1264](app.js) |

---

## TLDR

| Aspect | Summary |
|--------|---------|
| **Stack** | Single-page vanilla JS in one IIFE + Canvas 2D + CSS grid. No build, no deps, no server — open `index.html`. |
| **Files** | `index.html` (DOM shell + element ids), `styles.css` (dark theme, 3-col grid), `app.js` (all logic, ~1272 lines). |
| **State** | One global `state` object is the single source of truth: `arbors` (shafts) carry `components` (wheels/pinions); `meshes` link components by id. |
| **Flow** | Unidirectional but manual: handler mutates `state` → explicitly calls `draw()` / `updateEditor()` / `updateAnalysis()`. No reactivity. |
| **Coordinates** | Plate space (mm) ↔ canvas space (px) via `state.transform`; convert with `mmToCanvas` / `canvasToMm`; dpr-aware. |
| **Gear math** | Everything derives from `pitchRadius = teeth*module/2`; correct mesh spacing = sum of pitch radii. |
| **Analysis** | `computeAnalysis()` is a pure derivation: BFS RPM propagation (sign-flipping ratios), mesh health, O(n²) collisions, conflict detection. |
| **Persistence** | `serialize`/`hydrate` ↔ JSON; localStorage (`watchMovementGearbox:` prefix), JSON copy/import dialog, PNG export. |
| **Extending** | Add property → defaults + form control + `bindEvents` wiring + math/draw. Add tool → button + `onMouseDown` branch + `setTool` message. |
| **Top gotcha** | Mutating `state` without calling the refreshers leaves the UI stale. |
