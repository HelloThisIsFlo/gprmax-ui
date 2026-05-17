# gprMax Visual Scenario Builder — Build Spec

## Overview

Build a single-user demo web app: a **visual GPR (Ground Penetrating Radar) scenario builder** where users drag-and-drop objects onto a 2D cross-section canvas, configure materials/antennas/waveforms, and see a valid gprMax `.in` input file generated live. Includes a real-time waveform preview panel (time domain + FFT power spectrum).

**This is a prototype/demo.** No security, no multi-user, no scaling concerns. Prioritize looking good and working end-to-end.

---

## Tech Stack

- **Python 3.11+**, managed with **UV** (`uv init`, `uv add`)
- **FastAPI** for the backend (serves the HTML page + a few API endpoints)
- **Single self-contained HTML page** with vanilla JS + Canvas2D for the frontend
- **No frontend build step** — all JS/CSS inline or in a single static file
- **Mac M1** target (no GPU/Metal needed — this is a UI tool)
- The builder does **not** run gprMax simulations. It generates `.in` files only.

---

## Project Structure

```
gprmax-ui/
  pyproject.toml          # UV project, dependencies: fastapi, uvicorn, jinja2
  main.py                 # FastAPI app, all backend logic
  static/
    app.js                # All frontend JS (~canvas, UI logic, waveform math)
    style.css             # All styles (dark theme)
  templates/
    index.html            # Single page, Jinja2 template
```

---

## Architecture

### Backend (main.py)

FastAPI app with these responsibilities:

1. **Serve the HTML page** at `GET /`
2. **`POST /api/generate`** — accepts the scenario state as JSON, returns the generated `.in` file as text. This is the core logic: takes objects, materials, source, receiver, domain config and produces the exact gprMax command syntax.
3. **`GET /api/presets`** — returns available material presets and waveform types as JSON (so the frontend doesn't hardcode domain knowledge)

The `.in` file generation is pure string templating on the backend. The frontend sends the canvas state, the backend returns the file text.

### Frontend (app.js + index.html)

Single-page app with three panels:

```
+--------------------------------------------------+
|  TOOLBAR (material picker, object tools, presets) |
+-------------------+----------------+-------------+
|                   |                |             |
|   CANVAS PANEL    | WAVEFORM PANEL |  .in FILE   |
|   (2D cross-      | (time domain   |  PANEL      |
|    section)       |  + FFT plot)   | (live text) |
|                   |                |             |
+-------------------+----------------+-------------+
```

The waveform math runs entirely in JavaScript — no server round-trip needed for the preview. The `.in` file generation triggers on every change via a debounced `POST /api/generate` call.

---

## Visual Design

**Dark scientific theme.** Think oscilloscope / simulation tool aesthetic.

- Background: `#1a1a2e` (dark navy)
- Panel backgrounds: `#16213e` (slightly lighter)
- Canvas background: `#0f0f23` (near black) with subtle grid lines
- Accent colors: `#00d4ff` (cyan) for sources, `#ff6b35` (orange) for receivers, `#e94560` (red/pink) for PEC objects, `#53d769` (green) for dielectric objects
- Text: `#e0e0e0` (light gray), monospace for the `.in` file panel
- Borders/dividers: `#2a2a4a`
- Font: system monospace for code, system sans-serif for UI labels
- Canvas grid lines: `#2a2a4a` (very subtle)
- Ground surface: dashed line, distinct color (`#8b6914` brownish)

---

## Canvas Panel — 2D Scenario Builder

### Coordinate System

- The canvas represents a 2D cross-section (X horizontal, Y vertical)
- Y=0 is at the **bottom** (ground level is somewhere in the middle)
- Display coordinates in meters with a scale bar
- Default domain: 0.240m x 0.210m (matches the cylinder_Ascan_2D example)
- Grid overlay at the current `dx_dy_dz` resolution (toggle-able — can be too dense)

### Objects the User Can Place

All objects are 2D representations. Under the hood, gprMax always runs 3D but 2D models use `z = 0` to `z = dz` (one cell thick).

**1. Ground Surface (horizontal line)**
- Draggable horizontal line dividing air (above) from soil (below)
- Default position: Y = 0.170m (from the example files)
- The region below is filled with the selected soil material

**2. Cylinder (circle in 2D)**
- Click to place center, drag to set radius
- Or: click to place with default radius (0.010m), then resize handles
- Material selectable (PEC, or any defined material)
- Displays as a filled circle on the canvas

**3. Box (rectangle in 2D)**
- Click-drag to define two corners
- Material selectable
- Displays as a filled rectangle

**4. Source (transmitter)**
- Hertzian dipole icon (small triangle/antenna symbol)
- Draggable, snaps to grid
- Linked to waveform selection
- Shows polarisation label (x, y, z)
- Color: cyan (`#00d4ff`)

**5. Receiver**
- Small circle/crosshair icon
- Draggable, snaps to grid
- Color: orange (`#ff6b35`)

### Canvas Interactions

- **Select tool**: click objects to select, drag to move
- **Cylinder tool**: click to place a cylinder
- **Box tool**: click-drag to place a box
- **Source tool**: click to place/move source
- **Receiver tool**: click to place/move receiver
- **Delete**: select an object, press Delete/Backspace
- **Resize**: selected objects show handles on edges/corners
- Objects display their material name as a label
- Hovering an object shows a tooltip with its properties (position, size, material)

### Domain Controls (above or beside canvas)

- Domain width (X) — number input, meters
- Domain height (Y) — number input, meters
- Cell size (dx=dy=dz) — number input, meters (default 0.002)
- Time window — number input, seconds (default 3e-9)
- Ground surface height — number input or drag on canvas

---

## Waveform Preview Panel

Two stacked plots rendered on `<canvas>` elements using vanilla JS (no charting library needed — just draw axes + lines):

### Time Domain Plot (top)
- X axis: time (ns)
- Y axis: amplitude (normalized)
- Shows the selected waveform rendered over the time window
- Updates live when waveform type or frequency changes

### FFT Power Spectrum (bottom)
- X axis: frequency (GHz)
- Y axis: power (dB, normalized so peak = 0 dB)
- Shows only positive frequencies up to a reasonable max (e.g., 5 GHz or 3x the center frequency)

### Waveform Controls
- Waveform type dropdown (see full list below)
- Center frequency slider + number input (range: 10 MHz to 5 GHz, default 1.5 GHz)
- Amplitude (default 1.0)

---

## .in File Panel

- Monospace text display, syntax-highlighted (commands in one color, values in another)
- Updates live as the user modifies the scenario
- **Copy to clipboard** button at the top
- **Download as .in file** button
- The generated file must be a valid gprMax input file

### Generated File Format

Given a scenario, the backend produces a file like this:

```
#title: Custom scenario
#domain: 0.240 0.210 0.002
#dx_dy_dz: 0.002 0.002 0.002
#time_window: 3e-9

#material: 6 0 1 0 half_space

#waveform: ricker 1 1.5e9 my_ricker
#hertzian_dipole: z 0.100 0.170 0 my_ricker
#rx: 0.140 0.170 0

#box: 0 0 0 0.240 0.170 0.002 half_space
#cylinder: 0.120 0.080 0 0.120 0.080 0.002 0.010 pec
```

**Rules for generating the file:**

1. `#domain: X Y Z` — Z is always equal to `dz` (one cell thick for 2D)
2. `#dx_dy_dz: dx dy dz` — dx = dy = dz (isotropic grid)
3. `#time_window: T` — in seconds
4. For each custom material: `#material: er sigma mr sm name`
5. `#waveform: type amplitude frequency identifier`
6. `#hertzian_dipole: polarisation x y 0 waveform_id` — z coordinate is always 0 in 2D
7. `#rx: x y 0` — z is always 0 in 2D
8. Ground surface as a `#box`: `#box: 0 0 0 domain_x ground_y dz material_name`
9. Cylinders: `#cylinder: cx cy 0 cx cy dz radius material`
10. Boxes: `#box: x1 y1 0 x2 y2 dz material`

---

## Toolbar

Horizontal bar at the top of the page:

- **App title**: "gprMax Scenario Builder" (styled, with a small subtitle "Visual input file generator")
- **Object tools** (icon buttons, one active at a time):
  - Select/Move (pointer icon)
  - Add Cylinder (circle icon)
  - Add Box (square icon)
  - Place Source (antenna/transmitter icon)
  - Place Receiver (crosshair icon)
- **Ground material dropdown**: select what the ground is made of (from presets)
- **Scenario presets dropdown**: load a pre-built scenario (see below)
- **Clear All** button

---

## Presets

### Material Presets

The app ships with these built-in materials. The user can also define custom materials.

| ID | Name | Relative Permittivity (er) | Conductivity (sigma, S/m) | Rel. Permeability (mr) | Mag. Conductivity (sm) |
|---|---|---|---|---|---|
| `free_space` | Free Space / Air | 1.0 | 0 | 1.0 | 0 |
| `pec` | Perfect Electric Conductor | — | — | — | — |
| `half_space` | Generic Soil | 6.0 | 0 | 1.0 | 0 |
| `dry_sand` | Dry Sand | 3.0 | 0.01 | 1.0 | 0 |
| `wet_sand` | Wet Sand | 25.0 | 0.02 | 1.0 | 0 |
| `clay` | Clay | 25.0 | 0.1 | 1.0 | 0 |
| `wet_clay` | Wet Clay | 40.0 | 0.5 | 1.0 | 0 |
| `concrete` | Concrete | 6.0 | 0.01 | 1.0 | 0 |
| `asphalt` | Asphalt | 4.0 | 0.01 | 1.0 | 0 |
| `limestone` | Limestone | 8.0 | 0.02 | 1.0 | 0 |
| `granite` | Granite | 5.0 | 0.001 | 1.0 | 0 |
| `water` | Fresh Water | 80.1 | 0.001 | 1.0 | 0 |
| `ice` | Ice | 3.2 | 0.00001 | 1.0 | 0 |
| `custom` | Custom (user-defined) | editable | editable | editable | editable |

`pec` is a special keyword in gprMax — it is not defined with a `#material` command; it is built-in.

### Scenario Presets

Pre-built scenarios the user can load (these populate the canvas + settings):

**1. "Buried Pipe" (default)**
Based on `cylinder_Ascan_2D.in`:
- Domain: 0.240 x 0.210m, cell size 0.002m, time window 3ns
- Ground: `half_space` (er=6) at y=0.170m
- One PEC cylinder at (0.120, 0.080), radius 0.010m
- Ricker waveform, 1.5 GHz
- Source at (0.100, 0.170), Receiver at (0.140, 0.170)

**2. "Two Objects"**
- Domain: 0.300 x 0.250m, cell size 0.002m, time window 5ns
- Ground: `dry_sand` (er=3) at y=0.200m
- PEC cylinder at (0.100, 0.100), radius 0.015m
- Dielectric box (concrete, er=6) from (0.180, 0.080) to (0.220, 0.130)
- Ricker waveform, 900 MHz
- Source at (0.120, 0.200), Receiver at (0.180, 0.200)

**3. "Rebar in Concrete"**
- Domain: 0.300 x 0.200m, cell size 0.001m, time window 4ns
- Ground: `concrete` (er=6, sigma=0.01) at y=0.170m
- Three PEC cylinders (rebar) at x=0.075, 0.150, 0.225 at y=0.120, radius 0.006m
- Ricker waveform, 1.5 GHz
- Source at (0.130, 0.170), Receiver at (0.170, 0.170)

**4. "Empty Canvas"**
- Domain: 0.300 x 0.300m, cell size 0.002m, time window 5ns
- Ground: `half_space` at y=0.200m
- No objects, no source, no receiver (user builds from scratch)

---

## Waveform Math (JavaScript Implementation)

The waveform preview runs entirely in the browser. Here are the exact formulas to implement, matching gprMax's `waveforms.py`:

### Coefficient Calculation

Two groups of coefficients based on waveform type:

**Group A** (gaussian, gaussiandot, gaussiandotnorm, gaussianprime, gaussiandoubleprime):
```
chi = 1 / freq
zeta = 2 * PI^2 * freq^2
```

**Group B** (gaussiandotdot, gaussiandotdotnorm, ricker):
```
chi = sqrt(2) / freq
zeta = PI^2 * freq^2
```

### Waveform Formulas

All formulas compute amplitude for a given `time` value. Multiply by `amp` (user-set amplitude) at the end.

```javascript
// delay is always: time - chi

gaussian:
  amp = exp(-zeta * delay^2)

gaussiandot:  // also called "gaussianprime" but gaussianprime uses Group A coefficients
  amp = -2 * zeta * delay * exp(-zeta * delay^2)

gaussiandotnorm:
  normalise = sqrt(Math.E / (2 * zeta))
  amp = -2 * zeta * delay * exp(-zeta * delay^2) * normalise

gaussiandotdot:  // also called "gaussiandoubleprime" but that uses Group A coefficients  
  amp = 2 * zeta * (2 * zeta * delay^2 - 1) * exp(-zeta * delay^2)

gaussiandotdotnorm:
  normalise = 1 / (2 * zeta)
  amp = 2 * zeta * (2 * zeta * delay^2 - 1) * exp(-zeta * delay^2) * normalise

ricker:  // negative of gaussiandotdotnorm
  normalise = 1 / (2 * zeta)
  amp = -(2 * zeta * (2 * zeta * delay^2 - 1) * exp(-zeta * delay^2)) * normalise

sine:  // single cycle
  if (time * freq > 1) amp = 0
  else amp = sin(2 * PI * freq * time)

contsine:  // continuous sine with ramp
  ramp = min(0.25 * time * freq, 1.0)
  amp = ramp * sin(2 * PI * freq * time)

impulse:
  if (time == 0) amp = 1
  else amp = 0
```

### Aliases (important!)
- `gaussianprime` uses the **same formula** as `gaussiandot` but with **Group A coefficients**
- `gaussiandoubleprime` uses the **same formula** as `gaussiandotdot` but with **Group A coefficients**

### Available waveform types (for the dropdown)
```
gaussian, gaussiandot, gaussiandotnorm, gaussiandotdot, gaussiandotdotnorm,
gaussianprime, gaussiandoubleprime, ricker, sine, contsine, impulse
```
(Exclude `user` — that's for custom functions, not relevant here)

### FFT Power Spectrum Calculation

Port of gprMax's `fft_power` function. Use a JS FFT library (e.g., `fft.js` from CDN, or implement a simple radix-2 FFT).

```
1. Compute FFT of the waveform samples
2. power = 10 * log10(|FFT[i]|^2)  for each bin
3. Replace any -Infinity or NaN with 0
4. freqs[i] = i / (N * dt)  for i = 0..N/2  (positive frequencies only)
5. Normalize: power -= max(power)  so peak is at 0 dB
6. Display only positive frequencies (first half of the array)
```

For the FFT, you can use a simple implementation or pull in a small library. The waveform array will be small (a few hundred to a few thousand samples), so performance isn't a concern.

---

## API Endpoints

### `GET /`
Serves the main HTML page.

### `GET /api/presets`
Returns JSON:
```json
{
  "materials": [
    {"id": "free_space", "name": "Free Space / Air", "er": 1.0, "sigma": 0, "mr": 1.0, "sm": 0},
    {"id": "pec", "name": "Perfect Electric Conductor", "builtin": true},
    ...
  ],
  "waveforms": ["gaussian", "gaussiandot", "gaussiandotnorm", "gaussiandotdot", "gaussiandotdotnorm", "gaussianprime", "gaussiandoubleprime", "ricker", "sine", "contsine", "impulse"],
  "scenarios": [
    {"id": "buried_pipe", "name": "Buried Pipe", ...},
    ...
  ]
}
```

### `POST /api/generate`
Accepts JSON body describing the full scenario state:
```json
{
  "title": "Custom scenario",
  "domain": {"x": 0.240, "y": 0.210},
  "cell_size": 0.002,
  "time_window": 3e-9,
  "ground": {
    "y": 0.170,
    "material": "half_space"
  },
  "materials": [
    {"id": "half_space", "er": 6, "sigma": 0, "mr": 1, "sm": 0}
  ],
  "waveform": {
    "type": "ricker",
    "amplitude": 1,
    "frequency": 1.5e9,
    "id": "my_ricker"
  },
  "source": {
    "type": "hertzian_dipole",
    "polarisation": "z",
    "x": 0.100,
    "y": 0.170
  },
  "receiver": {
    "x": 0.140,
    "y": 0.170
  },
  "objects": [
    {"type": "cylinder", "cx": 0.120, "cy": 0.080, "radius": 0.010, "material": "pec"},
    {"type": "box", "x1": 0.050, "y1": 0.060, "x2": 0.090, "y2": 0.100, "material": "concrete"}
  ]
}
```

Returns plain text — the generated `.in` file content.

**Generation rules:**
- Z dimension is always `cell_size` (2D model = one cell thick in Z)
- All Z coordinates: z_start = 0, z_end = cell_size
- `pec` is never emitted as a `#material` command (it's built into gprMax)
- Each custom material gets a `#material` line
- Ground is emitted as a `#box` from (0, 0, 0) to (domain_x, ground_y, cell_size)
- Objects are emitted in order: boxes first, then cylinders (so cylinders carve into boxes, matching typical gprMax usage)
- Source and receiver Z coordinates are always 0

---

## Behavior & Polish

### Live Updates
- Canvas changes trigger a debounced (200ms) POST to `/api/generate`
- The `.in` file panel updates smoothly (no flicker)
- Waveform preview updates immediately on parameter change (no server call — pure JS)

### Canvas Responsiveness
- Canvas should fill its panel and resize with the window
- Objects scale proportionally
- Coordinate labels update on resize

### Keyboard Shortcuts
- `Delete` / `Backspace`: remove selected object
- `Escape`: deselect / switch to select tool
- `Ctrl/Cmd + C`: copy `.in` file to clipboard (when file panel is focused)

### Error States
- If no source is placed, the `.in` file panel shows a note: "Add a source to generate a complete input file"
- If no receiver is placed, same note for receiver
- Objects placed outside the domain boundary get a red highlight

### On First Load
- Load the "Buried Pipe" preset by default so the app isn't empty
- The `.in` file should be immediately visible and valid

---

## What NOT to Build

- No simulation execution (no calling gprMax's api())
- No HDF5 output viewing
- No 3D view
- No B-scan mode / src_steps / rx_steps
- No material dispersion (Debye/Lorentz/Drude poles)
- No PML configuration
- No authentication or multi-user support
- No database
- No fractal surfaces or heterogeneous soil
- No antenna preset models (GSSI/MALA) — these are complex multi-object assemblies, out of scope
- No undo/redo (nice-to-have but not required)

---

## Running the App

```bash
# From the gprmax-ui/ directory:
uv run main.py
# Opens at http://localhost:8001
```

The `main.py` should start uvicorn programmatically:
```python
if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8001)
```

---

## Summary of Deliverables

1. A UV-managed Python project in `gprmax-ui/`
2. FastAPI backend that serves one HTML page and two API endpoints
3. Dark-themed, scientific-looking single-page UI with:
   - 2D canvas scenario builder (cylinders, boxes, source, receiver, ground surface)
   - Real-time waveform preview (time domain + FFT spectrum)
   - Live-updating `.in` file text panel with copy/download
4. Four scenario presets loadable from a dropdown
5. Material presets with the ability to define custom materials
6. The whole thing starts with `uv run main.py`
