# Models (OpenSCAD)

Parametric models right inside PrintDock: code, Customizer and 3D preview in the browser, rendered with OpenSCAD 2025 (as WebAssembly, Manifold engine). Nothing to install – on any computer.

Switch on under *Settings → General → Features → Models (OpenSCAD)* (on by default).

## Create a model

- **New model** starts with an example (key tag with a name), or **Upload .scad** – existing files work unchanged.
- The **editor** has two tabs: *Customize* (form) and *Code*. On the right the 3D preview: drag to rotate, scroll wheel or two fingers to zoom, double-click resets. Below: size, volume (with weight at 100 % PLA) and OpenSCAD's messages; clicking an error jumps to the line.
- `Ctrl+Enter` renders changed code, `Ctrl+S` saves.

## Customizer as a form

PrintDock reads parameters exactly like OpenSCAD's Customizer:

```openscad
/* [Tag] */                 // section in the form
// Text on the tag          // comment above = label
name = "Stefan";
// Font size (mm)
font_size = 10; // [5:1:20]                 → slider from 5 to 20
shape = "round"; // [round:Rounded, square:Square] → drop-down
hole = true;                                 → checkbox
/* [Hidden] */              // nothing below shows up in the form
```

**Presets** save a set of values under a name (e.g. "Fan grill 120 mm").

## Print file

- **STL** downloads the result.
- **Create print file** renders with the current values, adds the STL to *Files* and assigns it to a part (new or existing). With *Reslicing* switched on you can tick printers right away: the helper on your PC slices the STL with OrcaSlicer.

## Libraries and fonts

*Models → Libraries & fonts* applies to all models:

- single `.scad` files → `use <file.scad>`
- a ZIP, e.g. BOSL2 straight from GitHub: the folder `BOSL2-master` becomes `BOSL2` → `include <BOSL2/std.scad>`
- fonts (`.ttf`/`.otf`) → `text("Hello", font="Roboto")`. DejaVu Sans is always included.

## Personalised parts in Sales

For an item variant (*Business → Items → What gets printed*) you can pick a **model** instead of a part. Then choose the preset and where each parameter gets its value from: buyer's personalisation, variation (also matches drop-downs, e.g. "Colour: Blue" → `blue`), first name, name or order number.

For each order PrintDock renders the model with these values, creates a part of its own (e.g. "Tag: Emil") and then the job. Identical values reuse the same part. With *Reslicing* on, the new part is sliced automatically for every printer with a learned profile.

## Where rendering happens

Rendering runs **in the browser of the device you're using** – on your Mac on the Mac, on a laptop on the laptop. PrintDock loads OpenSCAD once when you first open the editor (about 11 MB, cached afterwards) and renders in the background, the page stays usable. The preview is drawn by the graphics card (WebGL), so large models rotate smoothly. Below the preview you see where and how long it took.

If a browser can't do it, the PrintDock server renders. Personalised parts for orders are always rendered by the server.

**Preview: fast** renders with `$preview = true` and caps `$fn`/`$fa`/`$fs`. STL and print file are always full quality. It helps most when the model ties its resolution to `$preview`, e.g.:

```openscad
$fn    = $preview ? 48 : 160;
slices = $preview ? 40 : 200;
linear_extrude(h, twist = 120, slices = slices) …
```

## Settings

- **Engine:** Manifold (fast, default) or CGAL (like older OpenSCAD versions). If Manifold fails, PrintDock retries with CGAL.
- **Time limit** per render (default 120 s).

## Good to know

- OpenSCAD's 3MF export isn't available in this build; PrintDock produces STL.
- Very large models take noticeably longer on a Raspberry Pi than on a PC.
- OpenSCAD is licensed under the GPL (version 2 or later) and is installed as a separate program (npm package `openscad-wasm-prebuilt`); licence text in the package (`COPYING`).
