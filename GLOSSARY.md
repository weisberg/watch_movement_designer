# GLOSSARY.md

Definitions of every term used in the **Watch Movement Gearbox Designer** — in the UI, the code, and the documentation. Terms are grouped by category. Where a term maps to a data field, formula, or function, the code reference is given.

Cross-references to other glossary entries are written in **bold**.

---

## 1. Mechanical / watchmaking terms

These come from real horology but are **simplified** in this app (see [README.md](README.md) modeling assumptions). The app is a layout/concept tool, not watchmaking CAD.

### Arbor
A rotating shaft. The fundamental movable object in the app: it has a position (`x`, `y` in mm) on the **plate** and carries one or more **components** (gears) that all spin together as a unit. In a real movement an arbor is the metal axle that wheels and pinions are mounted on. Data: `Arbor` object with `id`, `name`, `x`, `y`, `locked`, `components[]`.

### Component
A single gear mounted on an **arbor** — either a **wheel** or a **pinion**. This is the app's generic term for "one gear." Multiple components on the same arbor are **coaxial** and share the same speed. Data: `Component` object with `id`, `name`, `type`, `teeth`, `module`, `layer`, `color`, `phase`.

### Wheel
A **component** of `type: 'wheel'` — typically the larger, driving gear with many **teeth**. In this app the only visual distinction from a pinion is that wheels are drawn with 5 **spokes**. Geometrically and mathematically, wheels and pinions are identical.

### Pinion
A **component** of `type: 'pinion'` — typically the small gear (few teeth) that a **wheel** drives. Drawn solid (no spokes). In real watches the pinion is the small toothed part on an arbor that meshes with the previous wheel.

### Compound (compound arbor)
An **arbor** carrying **two** coaxial components — usually a large **wheel** plus a small **pinion** on different **layers**. This is the building block of a **gear train**: the wheel is driven by the previous stage, and the coaxial pinion drives the next stage. Created by the **Add compound** tool (`createCompoundAt`).

### Coaxial
Sharing the same axis. Two or more **components** on the **same arbor** are coaxial: they rotate together at identical **RPM** by construction. The app forbids **meshing** two coaxial components (they already share speed).

### Mesh
A meshing (engagement) relationship between two **components** on **different** arbors — i.e. their teeth engage so one drives the other. Modeled as an undirected link `{ id, a, b }` referencing two component ids. Meshes carry rotation and torque through the **gear train**. Created with the **Mesh pair** tool.

### Gear train (wheel train)
The chain of meshed wheels and pinions that transmits motion from the **drive** to the **escapement**. In this app it is the connected graph of **arbors** joined by **meshes**. The default design is a five-stage train: barrel → center → third → fourth → escape.

### Plate (movement plate)
The rectangular baseboard (in mm) on which all arbors are placed — the drawing surface. Has `width`, `height` (24–55 mm) and a **grid**. Decorative corner screw **holes** are drawn at the four corners. In a real movement, the plate is the metal base that holds the pivots.

### Pivot
The drawn dot at the center of an **arbor** (the bearing point of the shaft). Rendered yellow when the arbor is **locked**, otherwise light gray. (Visual only — there is no separate pivot data.)

### Barrel
The driving stage in the default design (`Barrel arbor` / `Barrel wheel`). In a real watch the mainspring barrel stores energy and drives the train. Here it's just the default **drive arbor**.

### Center / Third / Fourth wheel (and arbor)
Named stages of the default **gear train**, following standard watch nomenclature. The center wheel typically carries the minute hand; the fourth often the seconds. In this app they are ordinary **compound** arbors with example tooth counts — the names are descriptive, not functional.

### Escape wheel / Escapement
The last stage in the default train (`Escape arbor` / `Escape wheel`), the gear that in a real watch interacts with the escapement to regulate timekeeping. Here it is simply the final small wheel; the app does **not** model the escapement, balance, or beat.

### Spokes
The 5 radial lines drawn inside a **wheel** to suggest a spoked gear. Pinions have none. Purely cosmetic (`drawSpokes`).

---

## 2. Geometry & gear-math terms

All distances are in **millimeters (mm)**. The math lives in four helpers at the top of `app.js`.

### Teeth
The tooth count of a **component** (`teeth`, integer, clamped **6–180**). Drives both the **gear ratio** and the **pitch diameter**. Above 96 teeth the gear is drawn as a plain circle instead of a toothed star (performance/legibility).

### Module
The gear **module** (`module`, mm, clamped **0.04–0.5**) — the standardized tooth-size parameter defined as pitch diameter ÷ teeth. Two gears must share the same module to mesh properly in real life; a difference triggers a **module mismatch** warning. Larger module = bigger teeth.

### Pitch diameter
`teeth × module` (mm). The diameter of the **pitch circle**. Function: `pitchDiameter(comp)`.

### Pitch radius
`teeth × module ÷ 2` (mm) — half the pitch diameter. The single most important derived value: correct **mesh** spacing equals the **sum of the two components' pitch radii**. Function: `pitchRadius(comp)`.

### Pitch circle
The dashed circle drawn at the **pitch radius** (toggled by **Show pitch circles**). The idealized rolling circle where two meshing gears are tangent. The app treats meshes as tangent pitch circles.

### Outer radius (addendum / tip radius)
`pitchRadius + module` (mm) — the radius to the tip of the teeth. Used for **hit-testing** clicks and for the drawn extent of the gear. Function: `outerRadius(comp)`.

### Root radius (dedendum)
`max(0.03, pitchRadius − module × 0.75)` (mm) — the radius to the valley between teeth, used as the inner point of the toothed outline. Floored at 0.03 mm so tiny pinions still render. Function: `rootRadius(comp)`.

### Center distance
The straight-line distance between two **arbors'** centers (`Math.hypot(dx, dy)`, mm). A **mesh** is correctly spaced when its center distance equals the sum of the two pitch radii (the **target**). The **Measure** tool reports center distance between any two arbors.

### Target (mesh target distance)
The ideal **center distance** for a mesh = `pitchRadius(a) + pitchRadius(b)`. Used by **snapping** and by **mesh health** error calculation.

### Layer
An integer (**0–5**) giving the vertical plane a component sits in (0 = lower, 5 = upper). Used two ways: (1) **collision** checks only apply to components on the *same* layer; (2) a **mesh** between components on different layers raises a **layer mismatch** warning. Layers let a train stack gears without fouling each other.

### Phase
A per-component starting rotation offset in radians (`phase`). Added to the simulated rotation angle so coaxial gears can be drawn staggered. Defaults to 0.

### Module mismatch
A flag/warning raised when two meshed components have different **module** values (difference > 0.0001). Real meshing gears must share a module. Warning-only — the app still lets you mesh them.

### Layer mismatch
A flag/warning raised when two meshed components sit on different **layers**. Warning-only.

---

## 3. Tools (left panel)

The active tool is `state.tool`; set via `setTool()`. Each governs what a canvas click does.

### Select / move
Default tool. Click a **component** to **select** it; drag to move its **arbor** (unless **locked**).

### Add wheel
Click the plate to place a new single-**wheel** arbor, then auto-returns to **Select**.

### Add pinion
Click the plate to place a new single-**pinion** arbor.

### Add compound
Click the plate to place a new **compound** arbor (coaxial wheel + pinion).

### Mesh pair
Two-click tool: click the first **component**, then the mating component on another **arbor**, to create a **mesh**.

### Measure
Two-click tool: click two **arbors** to report their **center distance** in the status line.

---

## 4. Meshing & snapping terms

### Snap / snapping
Automatically repositioning an **arbor** so a **mesh** lands at its **target** center distance (pitch circles tangent). Functions: `snapMesh`, `snapArborToBestMesh`.

### Snap newly meshed gears (`snapOnMesh`)
Toggle: when on, creating a **mesh** immediately snaps the two gears to correct spacing.

### Snap while dragging (`liveSnap`)
Toggle: when on, dragging an arbor continuously snaps it to its closest mesh's target distance.

### Snap selected to its meshes
Button (`btnAutoSnap`): snaps the selected arbor to whichever of its meshes is currently closest to correct (`snapArborToBestMesh`).

### Mesh tolerance (`meshTolerance`)
The allowed **center-distance error**, in mm (slider 0.01–0.25, default 0.06). Within tolerance a mesh reads **OK**; it also sets the threshold for **collision** detection. Larger = more forgiving.

### Lock / locked arbor
A boolean (`locked`) on an arbor. Locked arbors can't be dragged or moved by **snapping**; their **pivot** is drawn yellow. Use to pin a stage while arranging others around it.

---

## 5. Simulation terms

### Drive / drive arbor (`driveArborId`)
The arbor that injects motion into the **gear train**. It is assigned the **drive RPM**, and all other speeds propagate out from it through meshes. Set via **Set selected as drive**; defaults to the first arbor (the barrel in the default design).

### Drive RPM (`driveRpm`)
The input rotational speed of the **drive arbor**, in revolutions per minute. The seed value for **RPM propagation**.

### RPM
Revolutions per minute — the computed speed of each **arbor**, stored in `rpmByArbor`. Propagated from the drive across meshes; the rendered rotation angle is `time × rpm × 2π / 60`. A negative RPM means the arbor turns the opposite direction (meshed gears counter-rotate).

### Simulation (`simulate`)
The animated state toggled by **Start/Stop simulation**. While running, the **animation loop** advances `time` and spins each arbor at its RPM. When off, the canvas only redraws on edits.

### Ratio
The selected arbor's output **RPM** divided by the **drive RPM** (`selectedRpm / driveRpm`), shown as `N:1`. Expresses how much the train speeds up or slows down at the selected stage. Computed each mesh as `−driverTeeth / drivenTeeth`.

### Unlinked
The label shown for an **arbor** that the **RPM propagation** never reached (it has no mesh path back to the **drive**). Such arbors have no defined speed.

---

## 6. Analysis & warning terms (right panel)

Produced by `computeAnalysis()` and rendered in the **Gear train analysis** panel.

### Gear train analysis
The right-panel report: drive name, selected-output **ratio**, warning **badges**, an arbor/RPM table, and a mesh/center-distance table.

### Mesh health
Per-mesh status from comparing actual vs **target** center distance. Three states:
- **OK** — `|error| ≤ mesh tolerance` and modules match (green).
- **Too close** — `error < −tolerance`; gears overlap / are jammed (red).
- **Gap** — otherwise; gears too far apart to engage (amber).

### Error (center-distance error)
`actualCenterDistance − target` for a mesh (mm). Shown on the mesh connector line and used to classify **mesh health**. Negative = too close, positive = gap.

### Collision / unmanaged overlap
Two **components** on the **same layer** that are **not meshed** but whose **pitch circles** overlap by more than the **mesh tolerance**. Flagged with a red "!" badge on the canvas (when **Show clearance warnings** is on) and counted in the analysis panel. Indicates gears fouling each other.

### Ratio conflict
Detected when **RPM propagation** reaches an arbor by two paths that disagree (by > 0.001 RPM) — an over-constrained or contradictory **gear train**. The app keeps the first value and flags the conflict rather than resolving it.

### Badge
A small colored pill in the analysis panel / canvas labels. Color coding: `good` (green), `warn` (amber), `bad` (red).

### Clearance warnings (`showClearance`)
Display toggle for the red "!" **collision** markers on the canvas.

---

## 7. Plate & display terms (left panel)

### Grid / grid spacing
Background reference lines on the **plate** at a spacing in mm (slider 0.25–2). A brighter crosshair marks the plate center. Toggled by **Show grid**. Purely visual alignment aid (no snapping to grid).

### Holes
The four decorative corner screw holes drawn on the plate (`drawPlateHoles`). Cosmetic only.

### Show pitch circles (`showPitch`)
Toggle for the dashed **pitch circle** on each gear.

### Cursor readout
The footer display of the pointer's current **plate** coordinates in mm (`x: …, y: …`).

### Status line
The text at the top of the canvas area giving feedback on the last action or the current tool's instructions (`setStatus`).

---

## 8. Selection & editing terms (right panel)

### Selection
The currently active **arbor** + **component**, tracked by `selectedArborId` / `selectedComponentId`. Highlighted with a dashed ring on the canvas; its properties fill the **Selected component** editor.

### Add coaxial pinion
Button that adds another **component** to the selected arbor on a new top **layer**, making (or extending) a **compound** arbor. Alternates wheel/pinion so you don't get two pinions by default.

### Duplicate
Button that clones the selected **arbor** (and its components) offset by +2 mm, with fresh ids.

### Delete component / Delete arbor
Remove a single **component** or the whole **arbor**. Both cascade-delete any **meshes** referencing the removed parts. Deleting an arbor's last component deletes the arbor.

---

## 9. Persistence & I/O terms

### Design
A complete saved layout: **plate**, **arbors**, **meshes**, **drive** arbor, drive RPM, and **notes**. Serialized as JSON (`serialize` / `hydrate`). Transient UI state (tool, selection, simulation) is **not** part of a design.

### Saved designs
Named designs persisted in browser **localStorage** under the key prefix `watchMovementGearbox:`. Managed by **Save** / **Load** / **Delete** and the list box.

### Notes (`notes`)
A freeform text field stored with the **design** for recording intent, constraints, train purpose, etc.

### Copy JSON / Import JSON
Buttons to export the current **design** as JSON to the clipboard (or a dialog) and to paste/replace a design from JSON. The JSON dialog is the fallback when clipboard access is blocked (common on `file://`).

### Export PNG
Saves the current canvas as a date-stamped PNG image (`canvas.toDataURL`).

### Reset
Restores the **default design** (the five-stage sample train), discarding unsaved changes (confirm-guarded).

### Default design
The built-in starting layout loaded at startup and by **Reset** (`loadDefaultDesign`): barrel → center → third → fourth → escape, with four meshes and the barrel as drive.

---

## 10. Internal / developer terms

These appear in the code and [GEARBOX_STRUCTURE.md](GEARBOX_STRUCTURE.md) rather than the UI.

### State (`state`)
The single global object holding all application data — the source of truth. Mutated directly by handlers; the UI is refreshed by explicit calls afterward.

### Transform (`state.transform`)
The mapping between **plate space** (mm) and **canvas space** (px): `scale` (px per mm), `originX`/`originY` (plate center on canvas), and canvas CSS size. Computed by `updateTransform`.

### Plate space vs canvas space
The two coordinate systems. Plate space is logical millimeters (model). Canvas space is drawn pixels. Convert with `mmToCanvas` and `canvasToMm`.

### Hit-test (`hitTest`)
Finding the topmost **component** under a clicked **plate** point (within `outerRadius + 0.2` mm), with tie-breaking that favors smaller gears so pinions on a compound arbor stay selectable.

### Animation loop (`tick`)
The continuous `requestAnimationFrame` loop. Idle unless **simulation** is on, in which case it advances `time` and redraws each frame.

### Drag (`state.drag`)
The transient descriptor of an in-progress arbor drag (which arbor, its start position, and the pointer's start point).

### meshFirst / measureFirst
Transient holders for the first click of a two-click **Mesh** or **Measure** operation (a component id and an arbor id respectively). Cleared when the tool changes.

---

## Quick lookup table

| Term | Category | One-line meaning |
|------|----------|------------------|
| Arbor | Mechanical | Rotating shaft carrying one or more gears |
| Component | Mechanical | A single gear (wheel or pinion) on an arbor |
| Wheel | Mechanical | Larger gear; drawn with spokes |
| Pinion | Mechanical | Small gear; drawn solid |
| Compound | Mechanical | Arbor with coaxial wheel + pinion |
| Coaxial | Mechanical | Same axis → same RPM |
| Mesh | Mechanical | Engagement link between two gears on different arbors |
| Gear train | Mechanical | Connected chain of meshed arbors |
| Plate | Mechanical | The mm baseboard gears sit on |
| Layer | Geometry | Vertical plane (0–5) for stacking/collision |
| Teeth | Geometry | Tooth count (6–180); sets ratio & size |
| Module | Geometry | Tooth-size param (0.04–0.5 mm) |
| Pitch radius | Geometry | `teeth×module/2`; mesh spacing = sum of these |
| Pitch circle | Geometry | Dashed tangent circle at pitch radius |
| Outer / root radius | Geometry | Tooth tip / valley radii |
| Center distance | Geometry | Distance between two arbor centers |
| Target | Geometry | Ideal mesh center distance (Σ pitch radii) |
| Phase | Geometry | Render rotation offset (radians) |
| Snap | Meshing | Reposition arbor to correct mesh spacing |
| Mesh tolerance | Meshing | Allowed center-distance error (mm) |
| Lock | Meshing | Pin an arbor against drag/snap |
| Drive arbor | Simulation | Source of motion for the train |
| Drive RPM | Simulation | Input speed of the drive arbor |
| RPM | Simulation | Computed speed per arbor (± = direction) |
| Ratio | Simulation | selectedRPM ÷ driveRPM (`N:1`) |
| Simulation | Simulation | Animated rotation mode |
| Unlinked | Simulation | Arbor with no path to the drive |
| Mesh health | Analysis | OK / Too close / Gap status of a mesh |
| Error | Analysis | actual − target center distance |
| Collision / overlap | Analysis | Same-layer unmeshed gears fouling |
| Ratio conflict | Analysis | Contradictory RPM from two paths |
| Module/layer mismatch | Analysis | Meshed gears differ in module/layer |
| Grid | Display | mm reference lines on the plate |
| Design | Persistence | A saved layout (plate+arbors+meshes+drive+notes) |
| State | Developer | The single global source-of-truth object |
| Transform | Developer | mm ↔ pixel coordinate mapping |
| Hit-test | Developer | Find the gear under a click |
