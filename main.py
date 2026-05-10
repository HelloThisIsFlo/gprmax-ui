import subprocess
import sys
import tempfile
import os
import shutil

from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, PlainTextResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates

app = FastAPI()
app.mount("/static", StaticFiles(directory="static"), name="static")
templates = Jinja2Templates(directory="templates")


MATERIALS = [
    {"id": "free_space", "name": "Free Space / Air", "er": 1.0, "sigma": 0, "mr": 1.0, "sm": 0},
    {"id": "pec", "name": "Perfect Electric Conductor", "builtin": True},
    {"id": "half_space", "name": "Generic Soil", "er": 6.0, "sigma": 0, "mr": 1.0, "sm": 0},
    {"id": "dry_sand", "name": "Dry Sand", "er": 3.0, "sigma": 0.01, "mr": 1.0, "sm": 0},
    {"id": "wet_sand", "name": "Wet Sand", "er": 25.0, "sigma": 0.02, "mr": 1.0, "sm": 0},
    {"id": "clay", "name": "Clay", "er": 25.0, "sigma": 0.1, "mr": 1.0, "sm": 0},
    {"id": "wet_clay", "name": "Wet Clay", "er": 40.0, "sigma": 0.5, "mr": 1.0, "sm": 0},
    {"id": "concrete", "name": "Concrete", "er": 6.0, "sigma": 0.01, "mr": 1.0, "sm": 0},
    {"id": "asphalt", "name": "Asphalt", "er": 4.0, "sigma": 0.01, "mr": 1.0, "sm": 0},
    {"id": "limestone", "name": "Limestone", "er": 8.0, "sigma": 0.02, "mr": 1.0, "sm": 0},
    {"id": "granite", "name": "Granite", "er": 5.0, "sigma": 0.001, "mr": 1.0, "sm": 0},
    {"id": "water", "name": "Fresh Water", "er": 80.1, "sigma": 0.001, "mr": 1.0, "sm": 0},
    {"id": "ice", "name": "Ice", "er": 3.2, "sigma": 0.00001, "mr": 1.0, "sm": 0},
]

WAVEFORMS = [
    "gaussian", "gaussiandot", "gaussiandotnorm",
    "gaussiandotdot", "gaussiandotdotnorm",
    "gaussianprime", "gaussiandoubleprime",
    "ricker", "sine", "contsine", "impulse",
]

SCENARIOS = [
    {
        "id": "buried_pipe",
        "name": "Buried Pipe",
        "domain": {"x": 0.240, "y": 0.210},
        "cell_size": 0.002,
        "time_window": 3e-9,
        "ground": {"y": 0.170, "material": "half_space"},
        "waveform": {"type": "ricker", "amplitude": 1, "frequency": 1.5e9, "id": "my_ricker"},
        "source": {"type": "hertzian_dipole", "polarisation": "z", "x": 0.100, "y": 0.170},
        "receiver": {"x": 0.140, "y": 0.170},
        "objects": [
            {"type": "cylinder", "cx": 0.120, "cy": 0.080, "radius": 0.010, "material": "pec"},
        ],
    },
    {
        "id": "two_objects",
        "name": "Two Objects",
        "domain": {"x": 0.300, "y": 0.250},
        "cell_size": 0.002,
        "time_window": 5e-9,
        "ground": {"y": 0.200, "material": "dry_sand"},
        "waveform": {"type": "ricker", "amplitude": 1, "frequency": 900e6, "id": "my_ricker"},
        "source": {"type": "hertzian_dipole", "polarisation": "z", "x": 0.120, "y": 0.200},
        "receiver": {"x": 0.180, "y": 0.200},
        "objects": [
            {"type": "cylinder", "cx": 0.100, "cy": 0.100, "radius": 0.015, "material": "pec"},
            {"type": "box", "x1": 0.180, "y1": 0.080, "x2": 0.220, "y2": 0.130, "material": "concrete"},
        ],
    },
    {
        "id": "rebar_concrete",
        "name": "Rebar in Concrete",
        "domain": {"x": 0.300, "y": 0.200},
        "cell_size": 0.001,
        "time_window": 4e-9,
        "ground": {"y": 0.170, "material": "concrete"},
        "waveform": {"type": "ricker", "amplitude": 1, "frequency": 1.5e9, "id": "my_ricker"},
        "source": {"type": "hertzian_dipole", "polarisation": "z", "x": 0.130, "y": 0.170},
        "receiver": {"x": 0.170, "y": 0.170},
        "objects": [
            {"type": "cylinder", "cx": 0.075, "cy": 0.120, "radius": 0.006, "material": "pec"},
            {"type": "cylinder", "cx": 0.150, "cy": 0.120, "radius": 0.006, "material": "pec"},
            {"type": "cylinder", "cx": 0.225, "cy": 0.120, "radius": 0.006, "material": "pec"},
        ],
    },
    {
        "id": "empty_canvas",
        "name": "Empty Canvas",
        "domain": {"x": 0.300, "y": 0.300},
        "cell_size": 0.002,
        "time_window": 5e-9,
        "ground": {"y": 0.200, "material": "half_space"},
        "waveform": {"type": "ricker", "amplitude": 1, "frequency": 1.5e9, "id": "my_ricker"},
        "source": None,
        "receiver": None,
        "objects": [],
    },
]


def fmt_val(v):
    if isinstance(v, float) and v == int(v):
        return str(int(v))
    return str(v)


def fmt_num(v):
    if v == 0:
        return "0"
    av = abs(v)
    if 0.001 <= av < 1000:
        return f"{v:g}"
    s = f"{v:.4g}"
    return s.replace("e+0", "e").replace("e-0", "e-").replace("e+", "e")


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.get("/", response_class=HTMLResponse)
async def index(request: Request):
    return templates.TemplateResponse(request=request, name="index.html")


@app.get("/api/presets")
async def get_presets():
    return JSONResponse({
        "materials": MATERIALS,
        "waveforms": WAVEFORMS,
        "scenarios": SCENARIOS,
    })


def build_in_file(data):
    domain = data["domain"]
    cell_size = data["cell_size"]
    time_window = data["time_window"]
    ground = data.get("ground")
    waveform = data.get("waveform")
    source = data.get("source")
    receiver = data.get("receiver")
    objects = data.get("objects", [])
    materials_used = data.get("materials", [])
    title = data.get("title", "Custom scenario")

    dz = cell_size
    lines = []

    lines.append(f"#title: {title}")
    lines.append(f"#domain: {domain['x']:.3f} {domain['y']:.3f} {dz:.3f}")
    lines.append(f"#dx_dy_dz: {cell_size:.3f} {cell_size:.3f} {dz:.3f}")
    lines.append(f"#time_window: {fmt_num(time_window)}")
    lines.append("")

    emitted_materials = set()
    for mat in materials_used:
        mid = mat["id"]
        if mid == "pec" or mid == "free_space":
            continue
        if mid not in emitted_materials:
            lines.append(f"#material: {fmt_val(mat['er'])} {fmt_val(mat['sigma'])} {fmt_val(mat['mr'])} {fmt_val(mat['sm'])} {mid}")
            emitted_materials.add(mid)

    if ground and ground.get("material"):
        gmat_id = ground["material"]
        if gmat_id != "pec" and gmat_id != "free_space" and gmat_id not in emitted_materials:
            gmat = next((m for m in MATERIALS if m["id"] == gmat_id), None)
            if gmat and not gmat.get("builtin"):
                lines.append(f"#material: {fmt_val(gmat['er'])} {fmt_val(gmat['sigma'])} {fmt_val(gmat['mr'])} {fmt_val(gmat['sm'])} {gmat_id}")
                emitted_materials.add(gmat_id)

    if emitted_materials:
        lines.append("")

    if waveform:
        lines.append(f"#waveform: {waveform['type']} {waveform['amplitude']} {fmt_num(waveform['frequency'])} {waveform['id']}")

    if source:
        lines.append(f"#hertzian_dipole: {source['polarisation']} {source['x']:.3f} {source['y']:.3f} 0 {waveform['id'] if waveform else 'my_ricker'}")

    if receiver:
        lines.append(f"#rx: {receiver['x']:.3f} {receiver['y']:.3f} 0")

    if source or receiver:
        lines.append("")

    if ground:
        lines.append(f"#box: 0 0 0 {domain['x']:.3f} {ground['y']:.3f} {dz:.3f} {ground['material']}")

    boxes = [o for o in objects if o["type"] == "box"]
    cylinders = [o for o in objects if o["type"] == "cylinder"]

    for box in boxes:
        lines.append(f"#box: {box['x1']:.3f} {box['y1']:.3f} 0 {box['x2']:.3f} {box['y2']:.3f} {dz:.3f} {box['material']}")

    for cyl in cylinders:
        lines.append(f"#cylinder: {cyl['cx']:.3f} {cyl['cy']:.3f} 0 {cyl['cx']:.3f} {cyl['cy']:.3f} {dz:.3f} {cyl['radius']:.3f} {cyl['material']}")

    return "\n".join(lines) + "\n"


@app.post("/api/generate")
async def generate(request: Request):
    data = await request.json()
    return PlainTextResponse(build_in_file(data))


@app.post("/api/simulate")
async def simulate(request: Request):
    data = await request.json()

    if not data.get("source") or not data.get("receiver"):
        return JSONResponse(
            {"error": "Source and receiver are required to run a simulation"},
            status_code=400,
        )

    in_text = build_in_file(data)

    tmpdir = tempfile.mkdtemp(prefix="gprmax_")
    try:
        in_path = os.path.join(tmpdir, "scenario.in")
        with open(in_path, "w") as f:
            f.write(in_text)

        result = subprocess.run(
            [sys.executable, "-c",
             f"from gprMax.gprMax import api; api('{in_path}', n=1, geometry_only=False)"],
            capture_output=True, text=True, timeout=120,
        )
        if result.returncode != 0:
            return JSONResponse({"error": result.stderr[-500:]}, status_code=500)

        out_path = os.path.join(tmpdir, "scenario.out")
        import h5py
        with h5py.File(out_path, "r") as f:
            Ez = f["rxs"]["rx1"]["Ez"][:].tolist()
            dt = float(f.attrs["dt"])
            iterations = int(f.attrs["Iterations"])

        time_axis = [i * dt for i in range(iterations)]

        return JSONResponse({"time": time_axis, "Ez": Ez, "dt": dt})
    except Exception as e:
        return JSONResponse({"error": str(e)}, status_code=500)
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
