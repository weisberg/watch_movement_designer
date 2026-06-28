# Watch Movement Gearbox Designer

A self-contained browser app for sketching and validating simplified watch-movement gear trains.

## Run

Open `index.html` in a modern browser. No install step, build tool, or server is required.

## What it does

- Click to add wheels, pinions, and compound wheel/pinion arbors.
- Drag arbors around the movement plate.
- Mesh two gear components and optionally snap them to the correct pitch-center distance.
- Edit teeth, module, layer, component type, color, and arbor position.
- Simulate rotation from a selected drive arbor.
- Inspect RPM propagation, ratio, center-distance error, module mismatches, layer mismatches, and unmanaged overlaps.
- Save/load designs in browser localStorage.
- Export PNG snapshots.
- Copy/import JSON for sharing designs.

## Important modeling assumptions

This is a layout and concept tool, not a production watchmaking CAD/CAM system.

- Pitch diameter is calculated as `teeth × module`.
- Pitch radius is `teeth × module / 2`.
- Gear meshes are idealized as tangent pitch circles.
- Coaxial wheel/pinion components on the same arbor are assumed to rotate at the same RPM.
- Layer checks are warnings only; the app allows mismatched layers so you can explore ideas quickly.
- Collision checks are simplified and meant to flag obvious layout issues.

## Suggested workflow

1. Start with the default train or reset to it.
2. Place a drive wheel, then add compound arbors.
3. Switch to **Mesh pair** and click the driving component, then the mating component.
4. Use **Snap selected to its meshes** or enable live snapping while dragging.
5. Set the drive RPM, start simulation, and inspect the gear-train analysis panel.
6. Save locally or copy JSON when you want to preserve a design.
# watch_movement_designer
