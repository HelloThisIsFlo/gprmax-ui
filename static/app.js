(function() {
'use strict';

const IS_TOUCH = 'ontouchstart' in window;
const HIT_PAD = IS_TOUCH ? 12 : 5;
const HIT_RAD = IS_TOUCH ? 25 : 15;

// --- State ---
let state = {
    domain: { x: 0.240, y: 0.210 },
    cell_size: 0.002,
    time_window: 3e-9,
    ground: { y: 0.170, material: 'half_space' },
    waveform: { type: 'ricker', amplitude: 1, frequency: 1.5e9, id: 'my_ricker' },
    source: { type: 'hertzian_dipole', polarisation: 'z', x: 0.100, y: 0.170 },
    receiver: { x: 0.140, y: 0.170 },
    objects: [],
    title: 'Custom scenario'
};

let presets = { materials: [], waveforms: [], scenarios: [] };
let activeTool = 'select';
let selectedObject = null;
let dragging = false;
let dragStart = { x: 0, y: 0 };
let dragObjStart = { x: 0, y: 0 };
let boxDrawStart = null;
let generateTimeout = null;

// --- DOM refs ---
const sceneCanvas = document.getElementById('scene-canvas');
const sceneCtx = sceneCanvas.getContext('2d');
const timeCanvas = document.getElementById('time-canvas');
const timeCtx = timeCanvas.getContext('2d');
const fftCanvas = document.getElementById('fft-canvas');
const fftCtx = fftCanvas.getContext('2d');
const fileOutput = document.getElementById('file-output');
const fileNotes = document.getElementById('file-notes');

// --- Init ---
async function init() {
    const resp = await fetch('/api/presets');
    presets = await resp.json();

    populateDropdowns();
    loadScenario('buried_pipe');
    setupEventListeners();
    resizeCanvases();
    window.addEventListener('resize', resizeCanvases);
    window.addEventListener('orientationchange', () => setTimeout(resizeCanvases, 100));
}

function populateDropdowns() {
    const groundSelect = document.getElementById('ground-material');
    const objSelect = document.getElementById('object-material');
    const presetSelect = document.getElementById('scenario-preset');
    const waveformSelect = document.getElementById('waveform-type');

    presets.materials.forEach(m => {
        if (m.id === 'free_space') return;
        groundSelect.add(new Option(m.name, m.id));
    });

    presets.materials.forEach(m => {
        objSelect.add(new Option(m.name, m.id));
    });
    objSelect.value = 'pec';

    presets.scenarios.forEach(s => {
        presetSelect.add(new Option(s.name, s.id));
    });

    presets.waveforms.forEach(w => {
        waveformSelect.add(new Option(w, w));
    });
}

function loadScenario(id) {
    const scenario = presets.scenarios.find(s => s.id === id);
    if (!scenario) return;

    state = {
        domain: { ...scenario.domain },
        cell_size: scenario.cell_size,
        time_window: scenario.time_window,
        ground: scenario.ground ? { ...scenario.ground } : { y: 0.2, material: 'half_space' },
        waveform: scenario.waveform ? { ...scenario.waveform } : { type: 'ricker', amplitude: 1, frequency: 1.5e9, id: 'my_ricker' },
        source: scenario.source ? { ...scenario.source } : null,
        receiver: scenario.receiver ? { ...scenario.receiver } : null,
        objects: scenario.objects.map(o => ({ ...o })),
        title: scenario.name
    };

    selectedObject = null;
    syncUIFromState();
    render();
    renderWaveform();
    generateFile();
}

function syncUIFromState() {
    document.getElementById('domain-x').value = state.domain.x;
    document.getElementById('domain-y').value = state.domain.y;
    document.getElementById('cell-size').value = state.cell_size;
    document.getElementById('time-window').value = state.time_window;
    document.getElementById('ground-material').value = state.ground.material;
    document.getElementById('waveform-type').value = state.waveform.type;
    document.getElementById('freq-value').value = state.waveform.frequency / 1e9;
    document.getElementById('freq-slider').value = state.waveform.frequency / 1e9;
    document.getElementById('waveform-amp').value = state.waveform.amplitude;
}

// --- Canvas coordinate transforms ---
function getCanvasMetrics() {
    const rect = sceneCanvas.getBoundingClientRect();
    const padding = 40;
    const w = sceneCanvas.width - padding * 2;
    const h = sceneCanvas.height - padding * 2;
    const scaleX = w / state.domain.x;
    const scaleY = h / state.domain.y;
    const scale = Math.min(scaleX, scaleY);
    const offsetX = padding + (w - state.domain.x * scale) / 2;
    const offsetY = padding + (h - state.domain.y * scale) / 2;
    return { scale, offsetX, offsetY, padding };
}

function worldToCanvas(wx, wy) {
    const m = getCanvasMetrics();
    return {
        x: m.offsetX + wx * m.scale,
        y: m.offsetY + (state.domain.y - wy) * m.scale
    };
}

function canvasToWorld(cx, cy) {
    const m = getCanvasMetrics();
    return {
        x: (cx - m.offsetX) / m.scale,
        y: state.domain.y - (cy - m.offsetY) / m.scale
    };
}

// --- Scene rendering ---
function render() {
    const dpr = window.devicePixelRatio || 1;
    const w = sceneCanvas.width;
    const h = sceneCanvas.height;
    const ctx = sceneCtx;

    ctx.clearRect(0, 0, w, h);

    const m = getCanvasMetrics();

    // Domain background
    const tl = worldToCanvas(0, state.domain.y);
    const br = worldToCanvas(state.domain.x, 0);
    ctx.fillStyle = '#0f0f23';
    ctx.fillRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);

    // Grid
    ctx.strokeStyle = '#2a2a4a';
    ctx.lineWidth = 0.5;
    const gridStep = Math.max(0.01, Math.ceil(state.domain.x / 20) * 0.01);
    for (let x = 0; x <= state.domain.x; x += gridStep) {
        const p = worldToCanvas(x, 0);
        const p2 = worldToCanvas(x, state.domain.y);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
    }
    for (let y = 0; y <= state.domain.y; y += gridStep) {
        const p = worldToCanvas(0, y);
        const p2 = worldToCanvas(state.domain.x, y);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
    }

    // Ground fill (below ground line)
    if (state.ground) {
        const gLeft = worldToCanvas(0, state.ground.y);
        const gRight = worldToCanvas(state.domain.x, 0);
        ctx.fillStyle = 'rgba(139, 105, 20, 0.15)';
        ctx.fillRect(gLeft.x, gLeft.y, gRight.x - gLeft.x, gRight.y - gLeft.y);

        // Ground line
        ctx.strokeStyle = '#8b6914';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(gLeft.x, gLeft.y);
        ctx.lineTo(worldToCanvas(state.domain.x, state.ground.y).x, gLeft.y);
        ctx.stroke();
        ctx.setLineDash([]);
    }

    // Objects
    state.objects.forEach((obj, i) => {
        const isSelected = selectedObject === i;
        if (obj.type === 'cylinder') {
            drawCylinder(ctx, obj, isSelected, m);
        } else if (obj.type === 'box') {
            drawBox(ctx, obj, isSelected, m);
        }
    });

    // Source
    if (state.source) {
        drawSource(ctx, state.source, m);
    }

    // Receiver
    if (state.receiver) {
        drawReceiver(ctx, state.receiver, m);
    }

    // Domain border
    ctx.strokeStyle = '#3a3a5a';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);

    // Scale bar
    drawScaleBar(ctx, m);

    // Axis labels
    ctx.fillStyle = '#666';
    ctx.font = '10px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('X (m)', (tl.x + br.x) / 2, br.y + 30);
    ctx.save();
    ctx.translate(tl.x - 30, (tl.y + br.y) / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('Y (m)', 0, 0);
    ctx.restore();
}

function drawCylinder(ctx, obj, isSelected, m) {
    const center = worldToCanvas(obj.cx, obj.cy);
    const radiusPx = obj.radius * m.scale;
    const color = obj.material === 'pec' ? '#e94560' : '#53d769';

    ctx.beginPath();
    ctx.arc(center.x, center.y, radiusPx, 0, Math.PI * 2);
    ctx.fillStyle = color + '40';
    ctx.fill();
    ctx.strokeStyle = isSelected ? '#ffffff' : color;
    ctx.lineWidth = isSelected ? 2 : 1.5;
    ctx.stroke();

    ctx.fillStyle = '#fff';
    ctx.font = '10px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(obj.material, center.x, center.y + 3);

    if (isSelected) {
        drawResizeHandle(ctx, center.x + radiusPx, center.y);
        drawResizeHandle(ctx, center.x - radiusPx, center.y);
        drawResizeHandle(ctx, center.x, center.y + radiusPx);
        drawResizeHandle(ctx, center.x, center.y - radiusPx);
    }
}

function drawBox(ctx, obj, isSelected, m) {
    const tl = worldToCanvas(obj.x1, obj.y2);
    const br = worldToCanvas(obj.x2, obj.y1);
    const color = obj.material === 'pec' ? '#e94560' : '#53d769';

    ctx.fillStyle = color + '40';
    ctx.fillRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
    ctx.strokeStyle = isSelected ? '#ffffff' : color;
    ctx.lineWidth = isSelected ? 2 : 1.5;
    ctx.strokeRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);

    ctx.fillStyle = '#fff';
    ctx.font = '10px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(obj.material, (tl.x + br.x) / 2, (tl.y + br.y) / 2 + 3);

    if (isSelected) {
        drawResizeHandle(ctx, tl.x, tl.y);
        drawResizeHandle(ctx, br.x, tl.y);
        drawResizeHandle(ctx, tl.x, br.y);
        drawResizeHandle(ctx, br.x, br.y);
    }
}

function drawSource(ctx, src, m) {
    const p = worldToCanvas(src.x, src.y);
    ctx.fillStyle = '#00d4ff';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - 10);
    ctx.lineTo(p.x + 7, p.y + 4);
    ctx.lineTo(p.x - 7, p.y + 4);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(p.x, p.y + 4);
    ctx.lineTo(p.x, p.y + 12);
    ctx.strokeStyle = '#00d4ff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#00d4ff';
    ctx.font = '9px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Tx', p.x, p.y - 14);
}

function drawReceiver(ctx, rx, m) {
    const p = worldToCanvas(rx.x, rx.y);
    ctx.strokeStyle = '#ff6b35';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - 10);
    ctx.lineTo(p.x, p.y + 10);
    ctx.moveTo(p.x - 10, p.y);
    ctx.lineTo(p.x + 10, p.y);
    ctx.stroke();
    ctx.fillStyle = '#ff6b35';
    ctx.font = '9px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Rx', p.x, p.y - 14);
}

function drawResizeHandle(ctx, x, y) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x - 3, y - 3, 6, 6);
    ctx.strokeStyle = '#00d4ff';
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 3, y - 3, 6, 6);
}

function drawScaleBar(ctx, m) {
    let barWorld = 0.05;
    if (state.domain.x < 0.1) barWorld = 0.01;
    else if (state.domain.x > 0.5) barWorld = 0.1;

    const barPx = barWorld * m.scale;
    const x = m.offsetX + 10;
    const y = sceneCanvas.height - m.padding + 20;

    ctx.strokeStyle = '#888';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + barPx, y);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, y - 4);
    ctx.lineTo(x, y + 4);
    ctx.moveTo(x + barPx, y - 4);
    ctx.lineTo(x + barPx, y + 4);
    ctx.stroke();

    ctx.fillStyle = '#888';
    ctx.font = '10px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText((barWorld * 1000).toFixed(0) + ' mm', x + barPx / 2, y + 15);
}

// --- Interactions ---
function setupEventListeners() {
    // Tool buttons
    document.querySelectorAll('.tool-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            activeTool = btn.dataset.tool;
            document.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            selectedObject = null;
            sceneCanvas.style.cursor = activeTool === 'select' ? 'default' : 'crosshair';
            render();
        });
    });

    // Canvas events
    sceneCanvas.addEventListener('mousedown', onCanvasMouseDown);
    sceneCanvas.addEventListener('mousemove', onCanvasMouseMove);
    sceneCanvas.addEventListener('mouseup', onCanvasMouseUp);

    // Touch events
    sceneCanvas.addEventListener('touchstart', e => {
        e.preventDefault();
        const t = e.touches[0];
        onCanvasMouseDown({ clientX: t.clientX, clientY: t.clientY });
    }, { passive: false });
    sceneCanvas.addEventListener('touchmove', e => {
        e.preventDefault();
        const t = e.touches[0];
        onCanvasMouseMove({ clientX: t.clientX, clientY: t.clientY });
    }, { passive: false });
    sceneCanvas.addEventListener('touchend', e => {
        e.preventDefault();
        const t = e.changedTouches[0];
        onCanvasMouseUp({ clientX: t.clientX, clientY: t.clientY });
    }, { passive: false });

    // Keyboard
    document.addEventListener('keydown', onKeyDown);

    // Domain controls
    document.getElementById('domain-x').addEventListener('change', e => {
        state.domain.x = parseFloat(e.target.value) || state.domain.x;
        onStateChange();
    });
    document.getElementById('domain-y').addEventListener('change', e => {
        state.domain.y = parseFloat(e.target.value) || state.domain.y;
        onStateChange();
    });
    document.getElementById('cell-size').addEventListener('change', e => {
        state.cell_size = parseFloat(e.target.value) || state.cell_size;
        onStateChange();
    });
    document.getElementById('time-window').addEventListener('change', e => {
        state.time_window = parseFloat(e.target.value) || state.time_window;
        onStateChange();
    });

    // Ground material
    document.getElementById('ground-material').addEventListener('change', e => {
        state.ground.material = e.target.value;
        onStateChange();
    });

    // Scenario preset
    document.getElementById('scenario-preset').addEventListener('change', e => {
        loadScenario(e.target.value);
    });

    // Waveform controls
    document.getElementById('waveform-type').addEventListener('change', e => {
        state.waveform.type = e.target.value;
        renderWaveform();
        debouncedGenerate();
    });
    document.getElementById('freq-slider').addEventListener('input', e => {
        state.waveform.frequency = parseFloat(e.target.value) * 1e9;
        document.getElementById('freq-value').value = parseFloat(e.target.value);
        renderWaveform();
        debouncedGenerate();
    });
    document.getElementById('freq-value').addEventListener('change', e => {
        const ghz = parseFloat(e.target.value) || state.waveform.frequency / 1e9;
        state.waveform.frequency = ghz * 1e9;
        document.getElementById('freq-slider').value = ghz;
        renderWaveform();
        debouncedGenerate();
    });
    document.getElementById('waveform-amp').addEventListener('change', e => {
        state.waveform.amplitude = parseFloat(e.target.value) || 1;
        renderWaveform();
        debouncedGenerate();
    });

    // Copy / Download / Simulate
    document.getElementById('copy-btn').addEventListener('click', () => {
        navigator.clipboard.writeText(fileOutput.textContent);
        const btn = document.getElementById('copy-btn');
        btn.textContent = 'Copied!';
        setTimeout(() => btn.textContent = 'Copy', 1500);
    });
    document.getElementById('download-btn').addEventListener('click', () => {
        const blob = new Blob([fileOutput.textContent], { type: 'text/plain' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'scenario.in';
        a.click();
    });
    document.getElementById('simulate-btn').addEventListener('click', runSimulation);
    document.getElementById('ascan-close').addEventListener('click', () => {
        document.getElementById('ascan-panel').style.display = 'none';
    });

    // Waveform panel collapse toggle (mobile)
    document.getElementById('waveform-toggle').addEventListener('click', () => {
        const panel = document.querySelector('.waveform-panel');
        panel.classList.toggle('expanded');
        document.getElementById('waveform-toggle').textContent = panel.classList.contains('expanded') ? '-' : '+';
        if (panel.classList.contains('expanded')) setTimeout(resizeCanvases, 50);
    });

    // Clear all
    document.getElementById('clear-all').addEventListener('click', () => {
        state.objects = [];
        state.source = null;
        state.receiver = null;
        selectedObject = null;
        onStateChange();
    });
}

function getMousePos(e) {
    const rect = sceneCanvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    return {
        x: (e.clientX - rect.left) * dpr,
        y: (e.clientY - rect.top) * dpr
    };
}

function onCanvasMouseDown(e) {
    const pos = getMousePos(e);
    const world = canvasToWorld(pos.x, pos.y);

    if (activeTool === 'select') {
        const hit = hitTest(pos.x, pos.y);
        if (hit !== null) {
            selectedObject = hit;
            dragging = true;
            dragStart = { x: pos.x, y: pos.y };
            const obj = state.objects[hit];
            if (obj.type === 'cylinder') {
                dragObjStart = { x: obj.cx, y: obj.cy };
            } else {
                dragObjStart = { x: obj.x1, y: obj.y1, x2: obj.x2, y2: obj.y2 };
            }
        } else if (hitSource(pos.x, pos.y)) {
            selectedObject = 'source';
            dragging = true;
            dragStart = { x: pos.x, y: pos.y };
            dragObjStart = { x: state.source.x, y: state.source.y };
        } else if (hitReceiver(pos.x, pos.y)) {
            selectedObject = 'receiver';
            dragging = true;
            dragStart = { x: pos.x, y: pos.y };
            dragObjStart = { x: state.receiver.x, y: state.receiver.y };
        } else {
            selectedObject = null;
        }
        render();
    } else if (activeTool === 'cylinder') {
        const material = document.getElementById('object-material').value;
        state.objects.push({
            type: 'cylinder',
            cx: world.x,
            cy: world.y,
            radius: 0.010,
            material: material
        });
        selectedObject = state.objects.length - 1;
        onStateChange();
    } else if (activeTool === 'box') {
        boxDrawStart = world;
    } else if (activeTool === 'source') {
        state.source = {
            type: 'hertzian_dipole',
            polarisation: 'z',
            x: world.x,
            y: world.y
        };
        onStateChange();
    } else if (activeTool === 'receiver') {
        state.receiver = { x: world.x, y: world.y };
        onStateChange();
    }
}

function onCanvasMouseMove(e) {
    const pos = getMousePos(e);

    if (activeTool === 'box' && boxDrawStart) {
        render();
        const world = canvasToWorld(pos.x, pos.y);
        const tl = worldToCanvas(
            Math.min(boxDrawStart.x, world.x),
            Math.max(boxDrawStart.y, world.y)
        );
        const br = worldToCanvas(
            Math.max(boxDrawStart.x, world.x),
            Math.min(boxDrawStart.y, world.y)
        );
        sceneCtx.strokeStyle = '#53d769';
        sceneCtx.lineWidth = 1;
        sceneCtx.setLineDash([4, 4]);
        sceneCtx.strokeRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
        sceneCtx.setLineDash([]);
        return;
    }

    if (!dragging) return;

    const m = getCanvasMetrics();
    const dx = (pos.x - dragStart.x) / m.scale;
    const dy = -(pos.y - dragStart.y) / m.scale;

    if (selectedObject === 'source' && state.source) {
        state.source.x = dragObjStart.x + dx;
        state.source.y = dragObjStart.y + dy;
    } else if (selectedObject === 'receiver' && state.receiver) {
        state.receiver.x = dragObjStart.x + dx;
        state.receiver.y = dragObjStart.y + dy;
    } else if (typeof selectedObject === 'number') {
        const obj = state.objects[selectedObject];
        if (obj.type === 'cylinder') {
            obj.cx = dragObjStart.x + dx;
            obj.cy = dragObjStart.y + dy;
        } else if (obj.type === 'box') {
            const w = dragObjStart.x2 - dragObjStart.x;
            const h = dragObjStart.y2 - dragObjStart.y;
            obj.x1 = dragObjStart.x + dx;
            obj.y1 = dragObjStart.y + dy;
            obj.x2 = obj.x1 + w;
            obj.y2 = obj.y1 + h;
        }
    }
    render();
}

function onCanvasMouseUp(e) {
    if (activeTool === 'box' && boxDrawStart) {
        const pos = getMousePos(e);
        const world = canvasToWorld(pos.x, pos.y);
        const x1 = Math.min(boxDrawStart.x, world.x);
        const y1 = Math.min(boxDrawStart.y, world.y);
        const x2 = Math.max(boxDrawStart.x, world.x);
        const y2 = Math.max(boxDrawStart.y, world.y);

        if (Math.abs(x2 - x1) > 0.002 && Math.abs(y2 - y1) > 0.002) {
            const material = document.getElementById('object-material').value;
            state.objects.push({ type: 'box', x1, y1, x2, y2, material });
            selectedObject = state.objects.length - 1;
            onStateChange();
        }
        boxDrawStart = null;
        return;
    }

    if (dragging) {
        dragging = false;
        debouncedGenerate();
    }
}

function hitTest(cx, cy) {
    const m = getCanvasMetrics();
    for (let i = state.objects.length - 1; i >= 0; i--) {
        const obj = state.objects[i];
        if (obj.type === 'cylinder') {
            const center = worldToCanvas(obj.cx, obj.cy);
            const dist = Math.hypot(cx - center.x, cy - center.y);
            if (dist <= obj.radius * m.scale + HIT_PAD) return i;
        } else if (obj.type === 'box') {
            const tl = worldToCanvas(obj.x1, obj.y2);
            const br = worldToCanvas(obj.x2, obj.y1);
            if (cx >= tl.x - HIT_PAD && cx <= br.x + HIT_PAD && cy >= tl.y - HIT_PAD && cy <= br.y + HIT_PAD) return i;
        }
    }
    return null;
}

function hitSource(cx, cy) {
    if (!state.source) return false;
    const p = worldToCanvas(state.source.x, state.source.y);
    return Math.hypot(cx - p.x, cy - p.y) < HIT_RAD;
}

function hitReceiver(cx, cy) {
    if (!state.receiver) return false;
    const p = worldToCanvas(state.receiver.x, state.receiver.y);
    return Math.hypot(cx - p.x, cy - p.y) < HIT_RAD;
}

function onKeyDown(e) {
    if (e.key === 'Escape') {
        activeTool = 'select';
        selectedObject = null;
        document.querySelectorAll('.tool-btn').forEach(b => b.classList.remove('active'));
        document.querySelector('[data-tool="select"]').classList.add('active');
        sceneCanvas.style.cursor = 'default';
        render();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && typeof selectedObject === 'number') {
        state.objects.splice(selectedObject, 1);
        selectedObject = null;
        onStateChange();
    }
}

function onStateChange() {
    render();
    renderWaveform();
    debouncedGenerate();
}

// --- .in file generation ---
function debouncedGenerate() {
    if (generateTimeout) clearTimeout(generateTimeout);
    generateTimeout = setTimeout(generateFile, 200);
}

async function generateFile() {
    const materialsUsed = [];
    const allMats = new Set();
    if (state.ground) allMats.add(state.ground.material);
    state.objects.forEach(o => allMats.add(o.material));

    allMats.forEach(mid => {
        const mat = presets.materials.find(m => m.id === mid);
        if (mat && !mat.builtin) {
            materialsUsed.push(mat);
        }
    });

    const body = {
        title: state.title,
        domain: state.domain,
        cell_size: state.cell_size,
        time_window: state.time_window,
        ground: state.ground,
        waveform: state.waveform,
        source: state.source,
        receiver: state.receiver,
        objects: state.objects,
        materials: materialsUsed
    };

    try {
        const resp = await fetch('/api/generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        const text = await resp.text();
        displayFile(text);
    } catch (err) {
        fileOutput.textContent = '# Error generating file';
    }
}

function displayFile(text) {
    fileOutput.innerHTML = '';
    const lines = text.split('\n');
    lines.forEach(line => {
        const span = document.createElement('span');
        if (line.startsWith('#')) {
            const colonIdx = line.indexOf(':');
            if (colonIdx > 0) {
                const cmd = document.createElement('span');
                cmd.className = 'cmd-keyword';
                cmd.textContent = line.substring(0, colonIdx + 1);
                const val = document.createElement('span');
                val.className = 'cmd-value';
                val.textContent = line.substring(colonIdx + 1);
                span.appendChild(cmd);
                span.appendChild(val);
            } else {
                span.className = 'cmd-keyword';
                span.textContent = line;
            }
        } else {
            span.textContent = line;
        }
        fileOutput.appendChild(span);
        fileOutput.appendChild(document.createTextNode('\n'));
    });

    // Notes
    const notes = [];
    if (!state.source) notes.push('Add a source to generate a complete input file');
    if (!state.receiver) notes.push('Add a receiver to generate a complete input file');
    fileNotes.textContent = notes.join('\n');
}

// --- Waveform rendering ---
function computeWaveform(type, freq, amp, timeWindow, numSamples) {
    const dt = timeWindow / numSamples;
    const samples = new Float64Array(numSamples);

    const groupA = ['gaussian', 'gaussiandot', 'gaussiandotnorm', 'gaussianprime', 'gaussiandoubleprime'];
    const groupB = ['gaussiandotdot', 'gaussiandotdotnorm', 'ricker'];

    let chi, zeta;
    if (groupA.includes(type)) {
        chi = 1 / freq;
        zeta = 2 * Math.PI * Math.PI * freq * freq;
    } else if (groupB.includes(type)) {
        chi = Math.sqrt(2) / freq;
        zeta = Math.PI * Math.PI * freq * freq;
    } else {
        chi = 1 / freq;
        zeta = 2 * Math.PI * Math.PI * freq * freq;
    }

    for (let i = 0; i < numSamples; i++) {
        const t = i * dt;
        const delay = t - chi;
        let val = 0;

        switch (type) {
            case 'gaussian':
                val = Math.exp(-zeta * delay * delay);
                break;
            case 'gaussiandot':
            case 'gaussianprime':
                val = -2 * zeta * delay * Math.exp(-zeta * delay * delay);
                break;
            case 'gaussiandotnorm':
                val = -2 * zeta * delay * Math.exp(-zeta * delay * delay) * Math.sqrt(Math.E / (2 * zeta));
                break;
            case 'gaussiandotdot':
            case 'gaussiandoubleprime':
                val = 2 * zeta * (2 * zeta * delay * delay - 1) * Math.exp(-zeta * delay * delay);
                break;
            case 'gaussiandotdotnorm':
                val = 2 * zeta * (2 * zeta * delay * delay - 1) * Math.exp(-zeta * delay * delay) * (1 / (2 * zeta));
                break;
            case 'ricker':
                val = -(2 * zeta * (2 * zeta * delay * delay - 1) * Math.exp(-zeta * delay * delay)) * (1 / (2 * zeta));
                break;
            case 'sine':
                val = (t * freq > 1) ? 0 : Math.sin(2 * Math.PI * freq * t);
                break;
            case 'contsine': {
                const ramp = Math.min(0.25 * t * freq, 1.0);
                val = ramp * Math.sin(2 * Math.PI * freq * t);
                break;
            }
            case 'impulse':
                val = (i === 0) ? 1 : 0;
                break;
            default:
                val = 0;
        }
        samples[i] = val * amp;
    }
    return { samples, dt };
}

function fft(real, imag) {
    const n = real.length;
    if (n <= 1) return;

    // Bit-reversal permutation
    let j = 0;
    for (let i = 0; i < n; i++) {
        if (i < j) {
            [real[i], real[j]] = [real[j], real[i]];
            [imag[i], imag[j]] = [imag[j], imag[i]];
        }
        let m = n >> 1;
        while (m >= 1 && j >= m) {
            j -= m;
            m >>= 1;
        }
        j += m;
    }

    // Cooley-Tukey
    for (let size = 2; size <= n; size *= 2) {
        const halfSize = size / 2;
        const angle = -2 * Math.PI / size;
        const wR = Math.cos(angle);
        const wI = Math.sin(angle);

        for (let i = 0; i < n; i += size) {
            let curR = 1, curI = 0;
            for (let k = 0; k < halfSize; k++) {
                const tR = curR * real[i + k + halfSize] - curI * imag[i + k + halfSize];
                const tI = curR * imag[i + k + halfSize] + curI * real[i + k + halfSize];
                real[i + k + halfSize] = real[i + k] - tR;
                imag[i + k + halfSize] = imag[i + k] - tI;
                real[i + k] += tR;
                imag[i + k] += tI;
                const newCurR = curR * wR - curI * wI;
                curI = curR * wI + curI * wR;
                curR = newCurR;
            }
        }
    }
}

function computePowerSpectrum(samples, dt) {
    // Pad to next power of 2
    let n = 1;
    while (n < samples.length) n *= 2;
    const real = new Float64Array(n);
    const imag = new Float64Array(n);
    for (let i = 0; i < samples.length; i++) real[i] = samples[i];

    fft(real, imag);

    const halfN = n / 2;
    const power = new Float64Array(halfN);
    const freqs = new Float64Array(halfN);

    let maxPower = -Infinity;
    for (let i = 0; i < halfN; i++) {
        const mag2 = real[i] * real[i] + imag[i] * imag[i];
        power[i] = mag2 > 0 ? 10 * Math.log10(mag2) : -200;
        freqs[i] = i / (n * dt);
        if (power[i] > maxPower) maxPower = power[i];
    }

    // Normalize
    for (let i = 0; i < halfN; i++) {
        power[i] -= maxPower;
    }

    return { power, freqs };
}

function renderWaveform() {
    const numSamples = 512;
    const { samples, dt } = computeWaveform(
        state.waveform.type,
        state.waveform.frequency,
        state.waveform.amplitude,
        state.time_window,
        numSamples
    );

    renderTimeDomain(samples, dt, numSamples);

    const { power, freqs } = computePowerSpectrum(samples, dt);
    renderFFT(power, freqs);
}

function renderTimeDomain(samples, dt, n) {
    const canvas = timeCanvas;
    const ctx = timeCtx;
    const w = canvas.width;
    const h = canvas.height;
    const pad = { left: 45, right: 15, top: 15, bottom: 30 };

    ctx.clearRect(0, 0, w, h);

    // Background
    ctx.fillStyle = '#0f0f23';
    ctx.fillRect(0, 0, w, h);

    const plotW = w - pad.left - pad.right;
    const plotH = h - pad.top - pad.bottom;

    // Find amplitude range
    let maxAmp = 0;
    for (let i = 0; i < n; i++) {
        if (Math.abs(samples[i]) > maxAmp) maxAmp = Math.abs(samples[i]);
    }
    if (maxAmp === 0) maxAmp = 1;

    // Grid
    ctx.strokeStyle = '#2a2a4a';
    ctx.lineWidth = 0.5;
    for (let i = 0; i <= 4; i++) {
        const y = pad.top + (plotH * i) / 4;
        ctx.beginPath();
        ctx.moveTo(pad.left, y);
        ctx.lineTo(pad.left + plotW, y);
        ctx.stroke();
    }

    // Zero line
    const zeroY = pad.top + plotH / 2;
    ctx.strokeStyle = '#3a3a5a';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad.left, zeroY);
    ctx.lineTo(pad.left + plotW, zeroY);
    ctx.stroke();

    // Waveform
    ctx.strokeStyle = '#00d4ff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
        const x = pad.left + (i / (n - 1)) * plotW;
        const y = pad.top + plotH / 2 - (samples[i] / maxAmp) * (plotH / 2);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Axes labels
    ctx.fillStyle = '#666';
    ctx.font = '10px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    const tMax = state.time_window * 1e9;
    ctx.fillText('0', pad.left, h - 8);
    ctx.fillText(tMax.toFixed(1) + ' ns', pad.left + plotW, h - 8);
    ctx.fillText('Time (ns)', pad.left + plotW / 2, h - 4);

    ctx.textAlign = 'right';
    ctx.fillText(maxAmp.toFixed(2), pad.left - 4, pad.top + 4);
    ctx.fillText('0', pad.left - 4, zeroY + 3);
    ctx.fillText((-maxAmp).toFixed(2), pad.left - 4, pad.top + plotH + 4);
}

function renderFFT(power, freqs) {
    const canvas = fftCanvas;
    const ctx = fftCtx;
    const w = canvas.width;
    const h = canvas.height;
    const pad = { left: 45, right: 15, top: 15, bottom: 30 };

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0f0f23';
    ctx.fillRect(0, 0, w, h);

    const plotW = w - pad.left - pad.right;
    const plotH = h - pad.top - pad.bottom;

    // Determine freq range
    const maxFreqDisplay = Math.min(Math.max(state.waveform.frequency * 3, 2e9), 10e9);
    const maxIdx = Math.min(
        freqs.length - 1,
        freqs.findIndex(f => f > maxFreqDisplay) || freqs.length - 1
    );

    // Grid
    ctx.strokeStyle = '#2a2a4a';
    ctx.lineWidth = 0.5;
    for (let i = 0; i <= 4; i++) {
        const y = pad.top + (plotH * i) / 4;
        ctx.beginPath();
        ctx.moveTo(pad.left, y);
        ctx.lineTo(pad.left + plotW, y);
        ctx.stroke();
    }

    // Plot
    const dbMin = -60;
    ctx.strokeStyle = '#53d769';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    let started = false;
    for (let i = 1; i <= maxIdx; i++) {
        const x = pad.left + (freqs[i] / maxFreqDisplay) * plotW;
        const dbClamped = Math.max(power[i], dbMin);
        const y = pad.top + (1 - (dbClamped - dbMin) / (0 - dbMin)) * plotH;
        if (!started) { ctx.moveTo(x, y); started = true; }
        else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Axes
    ctx.fillStyle = '#666';
    ctx.font = '10px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('0', pad.left, h - 8);
    ctx.fillText((maxFreqDisplay / 1e9).toFixed(1) + ' GHz', pad.left + plotW, h - 8);
    ctx.fillText('Frequency (GHz)', pad.left + plotW / 2, h - 4);

    ctx.textAlign = 'right';
    ctx.fillText('0 dB', pad.left - 4, pad.top + 4);
    ctx.fillText(dbMin + ' dB', pad.left - 4, pad.top + plotH + 4);
}

// --- Simulation ---
async function runSimulation() {
    const btn = document.getElementById('simulate-btn');
    if (!state.source || !state.receiver) {
        btn.textContent = 'Need Tx & Rx';
        btn.classList.add('btn-error');
        setTimeout(() => {
            btn.textContent = 'Run Simulation';
            btn.classList.remove('btn-error');
        }, 2000);
        return;
    }

    btn.disabled = true;
    btn.textContent = 'Simulating...';
    btn.classList.add('btn-running');

    const materialsUsed = [];
    const allMats = new Set();
    if (state.ground) allMats.add(state.ground.material);
    state.objects.forEach(o => allMats.add(o.material));
    allMats.forEach(mid => {
        const mat = presets.materials.find(m => m.id === mid);
        if (mat && !mat.builtin) materialsUsed.push(mat);
    });

    const body = {
        title: state.title,
        domain: state.domain,
        cell_size: state.cell_size,
        time_window: state.time_window,
        ground: state.ground,
        waveform: state.waveform,
        source: state.source,
        receiver: state.receiver,
        objects: state.objects,
        materials: materialsUsed
    };

    try {
        const resp = await fetch('/api/simulate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        const result = await resp.json();

        if (result.error) {
            btn.textContent = 'Error!';
            btn.classList.remove('btn-running');
            btn.classList.add('btn-error');
            setTimeout(() => {
                btn.textContent = 'Run Simulation';
                btn.classList.remove('btn-error');
                btn.disabled = false;
            }, 3000);
            return;
        }

        showAscan(result);
        btn.textContent = 'Run Simulation';
        btn.classList.remove('btn-running');
    } catch (err) {
        btn.textContent = 'Error!';
        btn.classList.remove('btn-running');
        btn.classList.add('btn-error');
        setTimeout(() => {
            btn.textContent = 'Run Simulation';
            btn.classList.remove('btn-error');
        }, 3000);
    } finally {
        btn.disabled = false;
    }
}

function showAscan(result) {
    const panel = document.getElementById('ascan-panel');
    panel.style.display = 'flex';

    const canvas = document.getElementById('ascan-canvas');
    const container = canvas.parentElement;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = container.clientWidth * dpr;
    canvas.height = container.clientHeight * dpr;

    renderAscan(canvas, result.time, result.Ez, result.dt);
}

function renderAscan(canvas, time, Ez, dt) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const pad = { left: 55, right: 15, top: 20, bottom: 35 };

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0f0f23';
    ctx.fillRect(0, 0, w, h);

    const plotW = w - pad.left - pad.right;
    const plotH = h - pad.top - pad.bottom;
    const n = Ez.length;

    let maxAmp = 0;
    for (let i = 0; i < n; i++) {
        if (Math.abs(Ez[i]) > maxAmp) maxAmp = Math.abs(Ez[i]);
    }
    if (maxAmp === 0) maxAmp = 1;

    const tMax = time[n - 1] * 1e9;

    // Grid lines
    ctx.strokeStyle = '#2a2a4a';
    ctx.lineWidth = 0.5;
    for (let i = 0; i <= 4; i++) {
        const y = pad.top + (plotH * i) / 4;
        ctx.beginPath();
        ctx.moveTo(pad.left, y);
        ctx.lineTo(pad.left + plotW, y);
        ctx.stroke();
    }
    for (let i = 0; i <= 5; i++) {
        const x = pad.left + (plotW * i) / 5;
        ctx.beginPath();
        ctx.moveTo(x, pad.top);
        ctx.lineTo(x, pad.top + plotH);
        ctx.stroke();
    }

    // Zero line
    const zeroY = pad.top + plotH / 2;
    ctx.strokeStyle = '#3a3a5a';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad.left, zeroY);
    ctx.lineTo(pad.left + plotW, zeroY);
    ctx.stroke();

    // A-scan trace
    ctx.strokeStyle = '#00d4ff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
        const x = pad.left + (i / (n - 1)) * plotW;
        const y = pad.top + plotH / 2 - (Ez[i] / maxAmp) * (plotH / 2);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Glow effect
    ctx.strokeStyle = 'rgba(0, 212, 255, 0.15)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
        const x = pad.left + (i / (n - 1)) * plotW;
        const y = pad.top + plotH / 2 - (Ez[i] / maxAmp) * (plotH / 2);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Axis labels
    ctx.fillStyle = '#666';
    ctx.font = '10px -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('0', pad.left, h - 8);
    ctx.fillText(tMax.toFixed(1) + ' ns', pad.left + plotW, h - 8);
    ctx.fillText('Time (ns)', pad.left + plotW / 2, h - 4);

    // Y-axis tick labels
    ctx.textAlign = 'right';
    const fmt = maxAmp > 100 ? v => v.toExponential(1) : v => v.toFixed(2);
    ctx.fillText(fmt(maxAmp), pad.left - 4, pad.top + 4);
    ctx.fillText('0', pad.left - 4, zeroY + 3);
    ctx.fillText(fmt(-maxAmp), pad.left - 4, pad.top + plotH + 4);

    // Title
    ctx.fillStyle = '#00d4ff';
    ctx.font = '11px -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('FDTD A-scan — Ez field at receiver', pad.left, pad.top - 6);
}

// --- Canvas resize ---
function resizeCanvases() {
    const dpr = window.devicePixelRatio || 1;

    const container = sceneCanvas.parentElement;
    sceneCanvas.width = container.clientWidth * dpr;
    sceneCanvas.height = container.clientHeight * dpr;
    sceneCtx.scale(dpr, dpr);
    sceneCanvas.width = container.clientWidth * dpr;
    sceneCanvas.height = container.clientHeight * dpr;

    const timeContainer = timeCanvas.parentElement;
    timeCanvas.width = timeContainer.clientWidth * dpr;
    timeCanvas.height = (timeContainer.clientHeight / 2) * dpr;
    fftCanvas.width = timeContainer.clientWidth * dpr;
    fftCanvas.height = (timeContainer.clientHeight / 2) * dpr;

    render();
    renderWaveform();
}

// --- Start ---
init();

})();
