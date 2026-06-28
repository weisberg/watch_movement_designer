(() => {
  const canvas = document.getElementById('gearCanvas');
  const ctx = canvas.getContext('2d');

  const ids = {
    arbor: 1,
    component: 1,
    mesh: 1,
  };

  const colors = ['#f8c471', '#7dd3fc', '#c4b5fd', '#86efac', '#fca5a5', '#fde68a', '#93c5fd', '#f0abfc'];

  const state = {
    tool: 'select',
    plate: { width: 38, height: 38, grid: 1 },
    arbors: [],
    meshes: [],
    selectedArborId: null,
    selectedComponentId: null,
    meshFirst: null,
    measureFirst: null,
    drag: null,
    sideHover: null,
    sideLayerRects: [],
    sideActiveLayer: 1,
    sideHoverHits: [],
    sideClickCycle: null,
    shiftSnapTarget: null,
    showGrid: true,
    showPitch: true,
    showClearance: true,
    snapOnMesh: true,
    liveSnap: true,
    meshTolerance: 0.06,
    driveArborId: null,
    driveRpm: 1,
    simulate: false,
    time: 0,
    lastFrame: performance.now(),
    viewMode: 'top',
    sideDragMode: 'layer',
    notes: '',
    transform: { scale: 1, originX: 0, originY: 0, cssW: 1, cssH: 1 },
  };

  const dom = {
    tools: [...document.querySelectorAll('.tool')],
    status: document.getElementById('statusLine'),
    cursor: document.getElementById('cursorReadout'),
    plateWidth: document.getElementById('plateWidth'),
    plateHeight: document.getElementById('plateHeight'),
    gridSpacing: document.getElementById('gridSpacing'),
    plateWidthVal: document.getElementById('plateWidthVal'),
    plateHeightVal: document.getElementById('plateHeightVal'),
    gridVal: document.getElementById('gridVal'),
    showGrid: document.getElementById('showGrid'),
    showPitch: document.getElementById('showPitch'),
    showClearance: document.getElementById('showClearance'),
    snapOnMesh: document.getElementById('snapOnMesh'),
    liveSnap: document.getElementById('liveSnap'),
    meshTolerance: document.getElementById('meshTolerance'),
    tolVal: document.getElementById('tolVal'),
    selectionEmpty: document.getElementById('selectionEmpty'),
    selectionEditor: document.getElementById('selectionEditor'),
    arborName: document.getElementById('arborName'),
    componentSelect: document.getElementById('componentSelect'),
    arborX: document.getElementById('arborX'),
    arborY: document.getElementById('arborY'),
    componentTeeth: document.getElementById('componentTeeth'),
    componentModule: document.getElementById('componentModule'),
    componentLayer: document.getElementById('componentLayer'),
    componentType: document.getElementById('componentType'),
    componentColor: document.getElementById('componentColor'),
    arborLocked: document.getElementById('arborLocked'),
    componentMetrics: document.getElementById('componentMetrics'),
    compatibilityPanel: document.getElementById('compatibilityPanel'),
    btnTeethDown: document.getElementById('btnTeethDown'),
    btnTeethUp: document.getElementById('btnTeethUp'),
    btnFitTeeth: document.getElementById('btnFitTeeth'),
    btnFlipLayers: document.getElementById('btnFlipLayers'),
    sideHudOverlay: document.getElementById('sideHudOverlay'),
    sideHudX: document.getElementById('sideHudX'),
    sideHudY: document.getElementById('sideHudY'),
    sideHudLayer: document.getElementById('sideHudLayer'),
    sideHudTeeth: document.getElementById('sideHudTeeth'),
    viewButtons: [...document.querySelectorAll('.view-button')],
    sideDragButtons: [...document.querySelectorAll('.side-drag-button')],
    analysisPanel: document.getElementById('analysisPanel'),
    driveRpm: document.getElementById('driveRpm'),
    notes: document.getElementById('notes'),
    designName: document.getElementById('designName'),
    savedDesigns: document.getElementById('savedDesigns'),
    jsonDialog: document.getElementById('jsonDialog'),
    jsonInput: document.getElementById('jsonInput'),
  };

  let resizeFrame = null;
  let canvasResizeObserver = null;

  function makeId(prefix) {
    const id = `${prefix}${ids[prefix]}`;
    ids[prefix] += 1;
    return id;
  }

  function pitchRadius(comp) {
    return Number(comp.teeth) * Number(comp.module) / 2;
  }

  function outerRadius(comp) {
    return pitchRadius(comp) + Number(comp.module);
  }

  function rootRadius(comp) {
    return Math.max(0.03, pitchRadius(comp) - Number(comp.module) * 0.75);
  }

  function pitchDiameter(comp) {
    return Number(comp.teeth) * Number(comp.module);
  }

  function addArbor(x, y, name, components) {
    const arbor = {
      id: makeId('arbor'),
      name: name || `Arbor ${ids.arbor - 1}`,
      x,
      y,
      locked: false,
      components: components.map((component, index) => ({
        id: makeId('component'),
        name: component.name || `${component.type || 'wheel'} ${index + 1}`,
        type: component.type || 'wheel',
        teeth: component.teeth || 48,
        module: component.module || 0.1,
        layer: component.layer ?? 0,
        color: component.color || colors[(ids.component + index) % colors.length],
        phase: component.phase || 0,
      })),
    };
    state.arbors.push(arbor);
    selectComponent(arbor.id, arbor.components[0]?.id || null);
    return arbor;
  }

  function createWheelAt(x, y) {
    return addArbor(x, y, `Wheel ${ids.arbor}`, [
      { name: 'Wheel', type: 'wheel', teeth: 60, module: 0.1, layer: 0, color: colors[ids.arbor % colors.length] },
    ]);
  }

  function createPinionAt(x, y) {
    return addArbor(x, y, `Pinion ${ids.arbor}`, [
      { name: 'Pinion', type: 'pinion', teeth: 10, module: 0.1, layer: 0, color: '#cbd5e1' },
    ]);
  }

  function createCompoundAt(x, y) {
    return addArbor(x, y, `Compound ${ids.arbor}`, [
      { name: 'Wheel', type: 'wheel', teeth: 64, module: 0.1, layer: 0, color: colors[ids.arbor % colors.length] },
      { name: 'Pinion', type: 'pinion', teeth: 10, module: 0.1, layer: 1, color: '#e2e8f0' },
    ]);
  }

  function findArbor(id) {
    return state.arbors.find((a) => a.id === id) || null;
  }

  function findComponent(id) {
    for (const arbor of state.arbors) {
      const comp = arbor.components.find((c) => c.id === id);
      if (comp) return { arbor, comp };
    }
    return null;
  }

  function getSelected() {
    const arbor = findArbor(state.selectedArborId);
    if (!arbor) return { arbor: null, comp: null };
    let comp = arbor.components.find((c) => c.id === state.selectedComponentId) || arbor.components[0] || null;
    if (comp && comp.id !== state.selectedComponentId) state.selectedComponentId = comp.id;
    return { arbor, comp };
  }

  function selectComponent(arborId, componentId) {
    const arbor = findArbor(arborId);
    state.selectedArborId = arbor ? arborId : null;
    state.selectedComponentId = arbor ? (componentId || arbor.components[0]?.id || null) : null;
    const selectedComp = arbor?.components.find((component) => component.id === state.selectedComponentId);
    if (selectedComp) state.sideActiveLayer = componentLayer(selectedComp);
    updateEditor();
    updateAnalysis();
  }

  function setStatus(message) {
    dom.status.textContent = message;
  }

  function cleanNumber(value, decimals = 2) {
    if (!Number.isFinite(value)) return '—';
    return Number(value).toFixed(decimals).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
  }

  function signedNumber(value, decimals = 2) {
    if (!Number.isFinite(value)) return '—';
    const formatted = cleanNumber(value, decimals);
    return value > 0 ? `+${formatted}` : formatted;
  }

  function resizeCanvas() {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(1, rect.width);
    const cssH = Math.max(1, rect.height);
    const pixelW = Math.max(1, Math.floor(cssW * dpr));
    const pixelH = Math.max(1, Math.floor(cssH * dpr));
    if (canvas.width !== pixelW) canvas.width = pixelW;
    if (canvas.height !== pixelH) canvas.height = pixelH;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    state.transform.cssW = cssW;
    state.transform.cssH = cssH;
    updateTransform();
    draw();
  }

  function queueResizeCanvas() {
    if (resizeFrame !== null) cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = null;
      resizeCanvas();
    });
  }

  function updateTransform() {
    const { cssW, cssH } = state.transform;
    const shortestSide = Math.min(cssW, cssH);
    const margin = clamp(shortestSide * 0.08, 14, 38);
    const usableW = Math.max(1, cssW - margin * 2);
    const usableH = Math.max(1, cssH - margin * 2);
    const scale = Math.min(usableW / state.plate.width, usableH / state.plate.height);
    state.transform.scale = Math.max(0.2, scale);
    state.transform.originX = cssW / 2;
    state.transform.originY = cssH / 2;
  }

  function mmToCanvas(point) {
    const t = state.transform;
    return {
      x: t.originX + (point.x - state.plate.width / 2) * t.scale,
      y: t.originY + (point.y - state.plate.height / 2) * t.scale,
    };
  }

  function canvasToMm(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const t = state.transform;
    return {
      x: (x - t.originX) / t.scale + state.plate.width / 2,
      y: (y - t.originY) / t.scale + state.plate.height / 2,
    };
  }

  function roundedRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function draw() {
    updateTransform();
    const { cssW: w, cssH: h, scale } = state.transform;
    ctx.clearRect(0, 0, w, h);
    const analysis = computeAnalysis();

    if (state.viewMode === 'side3d') {
      drawSide3DView(analysis);
      return;
    }

    const plateTopLeft = mmToCanvas({ x: 0, y: 0 });
    const plateBottomRight = mmToCanvas({ x: state.plate.width, y: state.plate.height });
    const plateX = plateTopLeft.x;
    const plateY = plateTopLeft.y;
    const plateW = plateBottomRight.x - plateTopLeft.x;
    const plateH = plateBottomRight.y - plateTopLeft.y;

    const bg = ctx.createLinearGradient(plateX, plateY, plateX + plateW, plateY + plateH);
    bg.addColorStop(0, '#101826');
    bg.addColorStop(1, '#090d15');
    roundedRect(ctx, plateX, plateY, plateW, plateH, 22);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();

    if (state.showGrid && state.plate.grid > 0) drawGrid(plateX, plateY, plateW, plateH);
    drawPlateHoles();

    drawMeshes(analysis);
    drawShiftSnapGuide();
    drawMeasureDraft();

    drawLayeredComponents(analysis, scale);
    drawCoaxialPinionVisibility(analysis, scale);
    drawArborOverlays(analysis, scale);

    drawWarnings(analysis);
  }

  function layerBounds() {
    const layers = state.arbors.flatMap((arbor) => arbor.components.map(componentLayer));
    return {
      min: 0,
      max: Math.max(5, ...layers, 0),
    };
  }

  function sideViewMetrics() {
    const { cssW: w, cssH: h } = state.transform;
    const bounds = layerBounds();
    const layerCount = Math.max(1, bounds.max - bounds.min + 1);
    const marginX = clamp(w * 0.08, 28, 72);
    const topPad = clamp(h * 0.12, 38, 80);
    const bottomPad = clamp(h * 0.13, 46, 82);
    const usableH = Math.max(80, h - topPad - bottomPad);
    const layerGap = layerCount > 1 ? Math.min(74, usableH / (layerCount - 1)) : 44;
    const stackH = (layerCount - 1) * layerGap;
    const baseY = (h + stackH) / 2 - bottomPad * 0.16;
    const depthX = clamp(w * 0.11, 34, 88);
    const depthY = clamp(h * 0.06, 14, 34);
    const xScale = Math.max(1, (w - marginX * 2 - depthX) / state.plate.width);
    const largest = Math.max(...state.arbors.flatMap((arbor) => arbor.components.map(outerRadius)), 1);
    const gearScale = Math.min(xScale * 0.72, Math.max(4, layerGap * 0.46 / largest));

    return { w, h, bounds, marginX, baseY, depthX, depthY, xScale, gearScale, layerGap };
  }

  function sideProject(point, layer, metrics = sideViewMetrics()) {
    const depth = state.plate.height ? point.y / state.plate.height : 0;
    return {
      x: metrics.marginX + point.x * metrics.xScale + depth * metrics.depthX,
      y: metrics.baseY - (componentLayer({ layer }) - metrics.bounds.min) * metrics.layerGap - depth * metrics.depthY,
    };
  }

  function sidePointerInfo(clientX, clientY, depthY = state.plate.height / 2) {
    const rect = canvas.getBoundingClientRect();
    const metrics = sideViewMetrics();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const depth = state.plate.height ? clamp(depthY, 0, state.plate.height) / state.plate.height : 0;
    const rawLayer = metrics.bounds.min + (metrics.baseY - depth * metrics.depthY - localY) / metrics.layerGap;
    const layer = clamp(Math.round(rawLayer), metrics.bounds.min, metrics.bounds.max);
    const x = clamp((localX - metrics.marginX - depth * metrics.depthX) / metrics.xScale, 0, state.plate.width);
    return { x, y: clamp(depthY, 0, state.plate.height), layer, localX, localY, metrics };
  }

  function sidePointerInfoForLayer(clientX, clientY, layer) {
    const rect = canvas.getBoundingClientRect();
    const metrics = sideViewMetrics();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const fixedLayer = clamp(Number(layer) || 0, metrics.bounds.min, metrics.bounds.max);
    const rawDepth = metrics.depthY === 0
      ? 0.5
      : (metrics.baseY - (fixedLayer - metrics.bounds.min) * metrics.layerGap - localY) / metrics.depthY;
    const depth = clamp(rawDepth, 0, 1);
    const y = clamp(depth * state.plate.height, 0, state.plate.height);
    const x = clamp((localX - metrics.marginX - depth * metrics.depthX) / metrics.xScale, 0, state.plate.width);
    return { x, y, layer: fixedLayer, localX, localY, metrics };
  }

  function sideDefaultY() {
    const selected = getSelected();
    return selected.arbor ? selected.arbor.y : state.plate.height / 2;
  }

  function drawSide3DView(analysis) {
    const metrics = sideViewMetrics();
    drawSideBackground(metrics);
    drawSideLayerPlanes(metrics);
    drawSideMeshes(analysis, metrics);
    drawSideMeshPreview(metrics);
    drawSideMeasureDraft(metrics);
    drawSideShiftSnapGuide(metrics);
    drawSideArborPosts(metrics);
    drawSideGearStack(analysis, metrics);
    drawSideCreatePreview(metrics);
    drawSidePointerGuide(metrics);
    drawSideLegend(metrics);
    drawSideLayerStrip(metrics);
    drawSideCandidateStack(metrics);
  }

  function drawSideBackground(metrics) {
    const bg = ctx.createLinearGradient(0, 0, metrics.w, metrics.h);
    bg.addColorStop(0, '#09111d');
    bg.addColorStop(0.55, '#0d1623');
    bg.addColorStop(1, '#070a0f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, metrics.w, metrics.h);
  }

  function drawSideLayerPlanes(metrics) {
    ctx.save();
    ctx.font = '12px Inter, system-ui';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const hoverLayer = state.sideHover ? state.sideHover.layer : null;
    const selected = getSelected();
    const fixedDepthLayer = state.sideDragMode === 'depth' && selected.comp ? componentLayer(selected.comp) : null;

    for (let layer = metrics.bounds.min; layer <= metrics.bounds.max; layer++) {
      const frontLeft = sideProject({ x: 0, y: state.plate.height }, layer, metrics);
      const frontRight = sideProject({ x: state.plate.width, y: state.plate.height }, layer, metrics);
      const backRight = sideProject({ x: state.plate.width, y: 0 }, layer, metrics);
      const backLeft = sideProject({ x: 0, y: 0 }, layer, metrics);

      ctx.beginPath();
      ctx.moveTo(backLeft.x, backLeft.y);
      ctx.lineTo(backRight.x, backRight.y);
      ctx.lineTo(frontRight.x, frontRight.y);
      ctx.lineTo(frontLeft.x, frontLeft.y);
      ctx.closePath();
      const isActiveLayer = layer === state.sideActiveLayer;
      ctx.fillStyle = layer === hoverLayer
        ? 'rgba(125, 211, 252, 0.20)'
        : isActiveLayer ? 'rgba(14, 165, 233, 0.16)'
        : layer === fixedDepthLayer ? 'rgba(186, 230, 253, 0.13)'
        : layer % 2 === 0 ? 'rgba(30, 41, 59, 0.22)' : 'rgba(14, 165, 233, 0.10)';
      ctx.fill();
      ctx.strokeStyle = layer === hoverLayer
        ? 'rgba(125,211,252,.78)'
        : isActiveLayer ? 'rgba(125,211,252,.56)'
        : layer === fixedDepthLayer ? 'rgba(186,230,253,.46)' : 'rgba(148,163,184,.24)';
      ctx.lineWidth = layer === hoverLayer || layer === fixedDepthLayer || isActiveLayer ? 1.6 : 1;
      ctx.stroke();

      ctx.fillStyle = layer === 0 ? '#bae6fd' : '#94a3b8';
      ctx.fillText(`Layer ${layer}${layer === 0 ? ' lower' : ''}${layer === 5 ? ' upper' : ''}`, backLeft.x + 8, backLeft.y - 12);
    }
    ctx.restore();
  }

  function drawSidePointerGuide(metrics) {
    if (!state.sideHover) return;
    const hover = state.sideHover;
    const projected = sideProject({ x: hover.x, y: hover.y }, hover.layer, metrics);

    ctx.save();
    ctx.strokeStyle = 'rgba(186,230,253,.66)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(projected.x, 52);
    ctx.lineTo(projected.x, metrics.h - 32);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = 'rgba(5,8,13,.82)';
    roundedRect(ctx, projected.x - 50, projected.y - 30, 100, 22, 10);
    ctx.fill();
    ctx.fillStyle = '#bae6fd';
    ctx.font = '11px Inter, system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label = state.sideDragMode === 'depth'
      ? `x ${cleanNumber(hover.x, 2)} / y ${cleanNumber(hover.y, 2)}`
      : `x ${cleanNumber(hover.x, 2)} / L${hover.layer}`;
    ctx.fillText(label, projected.x, projected.y - 19);
    ctx.restore();
  }

  function drawSideMeshes(analysis, metrics) {
    ctx.save();
    for (const mesh of state.meshes) {
      const a = findComponent(mesh.a);
      const b = findComponent(mesh.b);
      if (!a || !b) continue;
      const pa = sideProject(a.arbor, componentLayer(a.comp), metrics);
      const pb = sideProject(b.arbor, componentLayer(b.comp), metrics);
      const health = analysis.meshHealth.find((item) => item.id === mesh.id);
      const status = sideMeshHealthStatus(health);
      const good = status.tone === 'good';
      ctx.strokeStyle = status.stroke;
      ctx.lineWidth = good ? 2 : 1.6;
      ctx.setLineDash(good ? [] : [5, 5]);
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
      drawSideMeshBadge(pa, pb, status, metrics);
    }
    ctx.restore();
  }

  function sideMeshHealthStatus(health) {
    if (!health) return { tone: 'warn', label: 'unlinked', detail: '', stroke: 'rgba(251,191,36,.65)', fill: 'rgba(120,53,15,.90)', text: '#fef3c7' };
    if (health.moduleMismatch) {
      return { tone: 'bad', label: 'module', detail: `${cleanNumber(health.a.comp.module, 3)} vs ${cleanNumber(health.b.comp.module, 3)}`, stroke: 'rgba(251,113,133,.92)', fill: 'rgba(127,29,29,.92)', text: '#ffe4e6' };
    }
    if (health.layerMismatch) {
      return { tone: 'warn', label: 'layer', detail: `L${componentLayer(health.a.comp)} vs L${componentLayer(health.b.comp)}`, stroke: 'rgba(251,191,36,.85)', fill: 'rgba(120,53,15,.90)', text: '#fef3c7' };
    }
    if (Math.abs(health.error) <= state.meshTolerance) {
      return { tone: 'good', label: 'OK', detail: `${cleanNumber(health.error, 3)} mm`, stroke: 'rgba(74,222,128,.72)', fill: 'rgba(22,101,52,.92)', text: '#dcfce7' };
    }
    const tooClose = health.error < 0;
    return {
      tone: tooClose ? 'bad' : 'warn',
      label: tooClose ? 'too close' : 'gap',
      detail: `${signedNumber(health.error, 3)} mm`,
      stroke: tooClose ? 'rgba(251,113,133,.92)' : 'rgba(251,191,36,.85)',
      fill: tooClose ? 'rgba(127,29,29,.92)' : 'rgba(120,53,15,.90)',
      text: tooClose ? '#ffe4e6' : '#fef3c7',
    };
  }

  function drawSideMeshBadge(pa, pb, status, metrics) {
    const midX = (pa.x + pb.x) / 2;
    const midY = (pa.y + pb.y) / 2;
    const text = `${status.label}${status.detail ? ` ${status.detail}` : ''}`;
    ctx.save();
    ctx.font = '10.5px Inter, system-ui';
    const width = Math.min(metrics.w - 28, Math.max(46, ctx.measureText(text).width + 14));
    const x = clamp(midX - width / 2, 14, metrics.w - width - 14);
    const y = clamp(midY - 12, 54, metrics.h - 34);
    roundedRect(ctx, x, y, width, 21, 10);
    ctx.fillStyle = status.fill;
    ctx.fill();
    ctx.strokeStyle = status.stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = status.text;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + width / 2, y + 10.5);
    ctx.restore();
  }

  function drawSideMeshPreview(metrics) {
    if (state.tool !== 'mesh' || !state.meshFirst) return;
    const first = findComponent(state.meshFirst);
    if (!first) return;

    const candidate = state.sideHoverHits.find((hit) => hit.comp.id !== first.comp.id) || null;
    const firstPoint = sideProject(first.arbor, componentLayer(first.comp), metrics);
    const targetPoint = candidate
      ? sideProject(candidate.arbor, componentLayer(candidate.comp), metrics)
      : state.sideHover
        ? sideProject({ x: state.sideHover.x, y: state.sideHover.y }, state.sideHover.layer, metrics)
        : null;
    if (!targetPoint) return;

    const status = candidate ? meshCandidateStatus(first, candidate) : {
      tone: 'neutral',
      title: 'Pick mating gear',
      detail: `${first.arbor.name}/${first.comp.name} is the mesh start.`,
      subdetail: 'Hover a gear on another arbor to preview fit.',
    };
    const palette = {
      good: { stroke: 'rgba(74,222,128,.92)', fill: 'rgba(22,101,52,.90)', text: '#dcfce7' },
      warn: { stroke: 'rgba(251,191,36,.95)', fill: 'rgba(120,53,15,.92)', text: '#fef3c7' },
      bad: { stroke: 'rgba(251,113,133,.95)', fill: 'rgba(127,29,29,.92)', text: '#ffe4e6' },
      neutral: { stroke: 'rgba(186,230,253,.80)', fill: 'rgba(5,8,13,.90)', text: '#bae6fd' },
    }[status.tone];

    ctx.save();
    ctx.strokeStyle = palette.stroke;
    ctx.fillStyle = palette.stroke;
    ctx.lineWidth = 2;
    ctx.setLineDash(status.tone === 'good' ? [] : [7, 5]);
    ctx.beginPath();
    ctx.moveTo(firstPoint.x, firstPoint.y);
    ctx.lineTo(targetPoint.x, targetPoint.y);
    ctx.stroke();
    ctx.setLineDash([]);

    [firstPoint, targetPoint].forEach((point) => {
      ctx.beginPath();
      ctx.ellipse(point.x, point.y, 20, 10, 0, 0, Math.PI * 2);
      ctx.fillStyle = status.tone === 'good' ? 'rgba(74,222,128,.16)' : 'rgba(251,191,36,.13)';
      ctx.fill();
      ctx.strokeStyle = palette.stroke;
      ctx.stroke();
    });

    const width = Math.min(340, metrics.w - 28);
    const midX = (firstPoint.x + targetPoint.x) / 2;
    const midY = (firstPoint.y + targetPoint.y) / 2;
    const x = clamp(midX - width / 2, 14, metrics.w - width - 14);
    const y = clamp(midY - 78, 58, metrics.h - 128);
    roundedRect(ctx, x, y, width, 74, 12);
    ctx.fillStyle = palette.fill;
    ctx.fill();
    ctx.strokeStyle = palette.stroke;
    ctx.stroke();
    ctx.fillStyle = palette.text;
    ctx.font = '12px Inter, system-ui';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(status.title, x + 12, y + 18);
    ctx.fillStyle = '#e5e7eb';
    ctx.font = '11px Inter, system-ui';
    ctx.fillText(status.detail, x + 12, y + 40);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(status.subdetail, x + 12, y + 58);
    ctx.restore();
  }

  function meshCandidateStatus(first, second) {
    if (!first || !second) return { tone: 'neutral', title: 'Pick mating gear', detail: '', subdetail: '' };
    if (first.arbor.id === second.arbor.id) {
      return {
        tone: 'bad',
        title: 'Same arbor',
        detail: 'Coaxial parts already share speed.',
        subdetail: 'Pick a component on a different arbor.',
      };
    }

    const duplicate = state.meshes.some((mesh) => (
      (mesh.a === first.comp.id && mesh.b === second.comp.id)
      || (mesh.a === second.comp.id && mesh.b === first.comp.id)
    ));
    const target = pitchRadius(first.comp) + pitchRadius(second.comp);
    const actual = distance(first.arbor, second.arbor);
    const error = actual - target;
    const moduleMismatch = Math.abs(Number(first.comp.module) - Number(second.comp.module)) > 0.0001;
    const layerMismatch = String(first.comp.layer) !== String(second.comp.layer);
    const ratio = Number(second.comp.teeth) ? -(Number(first.comp.teeth) / Number(second.comp.teeth)) : null;
    const fitText = `center ${cleanNumber(actual, 3)} mm / target ${cleanNumber(target, 3)} mm / error ${cleanNumber(error, 3)} mm`;
    const ratioText = Number.isFinite(ratio)
      ? `${first.comp.teeth}T to ${second.comp.teeth}T gives ${cleanNumber(ratio, 3)}x RPM`
      : `${first.comp.teeth}T to ${second.comp.teeth}T`;

    if (duplicate) {
      return { tone: 'warn', title: 'Mesh already exists', detail: fitText, subdetail: ratioText };
    }
    if (moduleMismatch) {
      return {
        tone: 'bad',
        title: 'Module mismatch',
        detail: `${cleanNumber(first.comp.module, 3)} module vs ${cleanNumber(second.comp.module, 3)} module`,
        subdetail: fitText,
      };
    }
    if (layerMismatch) {
      return {
        tone: 'warn',
        title: 'Layer mismatch',
        detail: `L${componentLayer(first.comp)} vs L${componentLayer(second.comp)}. Move or flip before meshing.`,
        subdetail: fitText,
      };
    }
    if (Math.abs(error) > state.meshTolerance) {
      return {
        tone: 'warn',
        title: `Distance off by ${cleanNumber(error, 3)} mm`,
        detail: fitText,
        subdetail: ratioText,
      };
    }
    return {
      tone: 'good',
      title: 'Good mesh candidate',
      detail: fitText,
      subdetail: ratioText,
    };
  }

  function drawSideMeasureDraft(metrics) {
    if (state.tool !== 'measure' || !state.measureFirst) return;
    const first = findArbor(state.measureFirst);
    if (!first) return;

    const candidate = state.sideHoverHits.find((hit) => hit.arbor.id !== first.id) || null;
    const firstComp = largestComponent(first);
    const firstLayer = firstComp ? componentLayer(firstComp) : state.sideActiveLayer;
    const targetLayer = candidate ? componentLayer(candidate.comp) : state.sideHover?.layer ?? firstLayer;
    const firstPoint = sideProject(first, firstLayer, metrics);
    const targetPoint = candidate
      ? sideProject(candidate.arbor, targetLayer, metrics)
      : state.sideHover
        ? sideProject({ x: state.sideHover.x, y: state.sideHover.y }, targetLayer, metrics)
        : null;
    if (!targetPoint) return;

    const target = candidate ? candidate.arbor : state.sideHover;
    const dx = target ? target.x - first.x : 0;
    const dy = target ? target.y - first.y : 0;
    const centerDistance = target ? Math.hypot(dx, dy) : 0;
    const layerDelta = targetLayer - firstLayer;
    const title = candidate
      ? `${first.name} to ${candidate.arbor.name}`
      : `${first.name} to pointer`;
    const detail = `center ${cleanNumber(centerDistance, 3)} mm | x ${signedNumber(dx, 2)} | depth ${signedNumber(dy, 2)}`;
    const subdetail = `layer delta ${signedNumber(layerDelta, 0)}${candidate ? ` | ${candidate.comp.name} L${targetLayer}` : ` | pointer L${targetLayer}`}`;

    ctx.save();
    ctx.strokeStyle = candidate ? 'rgba(186,230,253,.92)' : 'rgba(148,163,184,.70)';
    ctx.fillStyle = 'rgba(186,230,253,.15)';
    ctx.lineWidth = 2;
    ctx.setLineDash(candidate ? [] : [6, 5]);
    ctx.beginPath();
    ctx.moveTo(firstPoint.x, firstPoint.y);
    ctx.lineTo(targetPoint.x, targetPoint.y);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const point of [firstPoint, targetPoint]) {
      ctx.beginPath();
      ctx.ellipse(point.x, point.y, 18, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    const width = Math.min(360, metrics.w - 28);
    const midX = (firstPoint.x + targetPoint.x) / 2;
    const midY = (firstPoint.y + targetPoint.y) / 2;
    const x = clamp(midX - width / 2, 14, metrics.w - width - 14);
    const y = clamp(midY - 78, 58, metrics.h - 128);
    roundedRect(ctx, x, y, width, 74, 12);
    ctx.fillStyle = 'rgba(5,8,13,.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(186,230,253,.55)';
    ctx.stroke();
    ctx.fillStyle = '#bae6fd';
    ctx.font = '12px Inter, system-ui';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, x + 12, y + 18);
    ctx.fillStyle = '#e5e7eb';
    ctx.font = '11px Inter, system-ui';
    ctx.fillText(detail, x + 12, y + 40);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(subdetail, x + 12, y + 58);
    ctx.restore();
  }

  function drawSideShiftSnapGuide(metrics) {
    if (!state.shiftSnapTarget) return;
    const moving = findComponent(state.shiftSnapTarget.movingComponentId);
    const target = findComponent(state.shiftSnapTarget.targetComponentId);
    if (!moving || !target) return;

    const movingPoint = sideProject(moving.arbor, componentLayer(moving.comp), metrics);
    const targetPoint = sideProject(target.arbor, componentLayer(target.comp), metrics);

    ctx.save();
    ctx.strokeStyle = 'rgba(250, 204, 21, .92)';
    ctx.fillStyle = 'rgba(250, 204, 21, .18)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(movingPoint.x, movingPoint.y);
    ctx.lineTo(targetPoint.x, targetPoint.y);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const point of [movingPoint, targetPoint]) {
      ctx.beginPath();
      ctx.ellipse(point.x, point.y, 18, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawSideArborPosts(metrics) {
    ctx.save();
    for (const arbor of state.arbors) {
      const layers = arbor.components.map(componentLayer);
      const low = Math.min(...layers);
      const high = Math.max(...layers);
      const bottom = sideProject(arbor, low, metrics);
      const top = sideProject(arbor, high, metrics);
      ctx.strokeStyle = arbor.id === state.selectedArborId ? 'rgba(125,211,252,.86)' : 'rgba(203,213,225,.35)';
      ctx.lineWidth = arbor.id === state.selectedArborId ? 2.4 : 1.3;
      ctx.beginPath();
      ctx.moveTo(bottom.x, bottom.y);
      ctx.lineTo(top.x, top.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawSideGearStack(analysis, metrics) {
    const items = [];
    for (const arbor of state.arbors) {
      const rpm = analysis.rpmByArbor[arbor.id];
      const angle = Number.isFinite(rpm) && state.simulate ? (state.time * rpm * Math.PI * 2 / 60) : 0;
      for (const comp of arbor.components) items.push({ arbor, comp, angle, rpm });
    }

    items.sort((a, b) => {
      const depthDiff = a.arbor.y - b.arbor.y;
      if (Math.abs(depthDiff) > 0.001) return depthDiff;
      const layerDiff = componentLayer(a.comp) - componentLayer(b.comp);
      if (layerDiff !== 0) return layerDiff;
      return outerRadius(b.comp) - outerRadius(a.comp);
    });

    for (const item of items) {
      const p = sideProject(item.arbor, componentLayer(item.comp), metrics);
      drawSideGearComponent(
        p.x,
        p.y,
        item.comp,
        item.angle + item.comp.phase,
        item.comp.id === state.selectedComponentId,
        metrics.gearScale,
        item.rpm
      );
    }
  }

  function drawSideGearComponent(cx, cy, comp, angle, selected, scale, rpm = null) {
    const rx = Math.max(8, outerRadius(comp) * scale);
    const ry = Math.max(4, rx * (comp.type === 'pinion' ? 0.22 : 0.28));
    const thickness = Math.max(4, Math.min(12, rx * 0.24));
    const layer = componentLayer(comp);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.sin(angle) * 0.035);

    const side = ctx.createLinearGradient(-rx, -ry - thickness, rx, ry + thickness);
    side.addColorStop(0, darken(comp.color, 0.38));
    side.addColorStop(0.55, darken(comp.color, 0.1));
    side.addColorStop(1, darken(comp.color, 0.45));
    ctx.beginPath();
    ctx.ellipse(0, thickness, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = side;
    ctx.fill();

    const face = ctx.createLinearGradient(-rx * 0.7, -ry, rx * 0.8, ry);
    face.addColorStop(0, lighten(comp.color, 0.28));
    face.addColorStop(1, darken(comp.color, 0.16));
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = face;
    ctx.fill();
    ctx.strokeStyle = selected ? '#ffffff' : 'rgba(15,23,42,.9)';
    ctx.lineWidth = selected ? 2.4 : 1.2;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,255,255,.38)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.max(3, pitchRadius(comp) * scale), Math.max(2, pitchRadius(comp) * scale * 0.25), 0, 0, Math.PI * 2);
    ctx.stroke();

    const toothCount = Math.min(28, Math.max(8, Math.round(Number(comp.teeth) / 3)));
    ctx.strokeStyle = 'rgba(226,232,240,.28)';
    for (let i = 0; i < toothCount; i++) {
      const t = i * Math.PI * 2 / toothCount;
      const x = Math.cos(t) * rx;
      const y = Math.sin(t) * ry;
      ctx.beginPath();
      ctx.moveTo(x * 0.94, y * 0.94);
      ctx.lineTo(x * 1.03, y * 1.03);
      ctx.stroke();
    }

    ctx.fillStyle = '#05070b';
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.max(3, rx * 0.12), Math.max(2, ry * 0.5), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.45)';
    ctx.stroke();

    ctx.font = '10px Inter, system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const rpmText = Number.isFinite(rpm) ? `${cleanNumber(rpm, 3)} rpm` : '— rpm';
    const labelText = `L${layer} · ${rpmText}`;
    const labelW = Math.max(54, ctx.measureText(labelText).width + 12);
    const labelX = comp.type === 'pinion' ? rx + labelW / 2 + 6 : 0;
    const labelY = comp.type === 'pinion' ? -8 : ry + thickness + 4;
    roundedRect(ctx, labelX - labelW / 2, labelY - 2, labelW, 16, 7);
    ctx.fillStyle = selected ? 'rgba(14, 116, 144, .90)' : 'rgba(5, 8, 13, .78)';
    ctx.fill();
    ctx.strokeStyle = selected ? 'rgba(186,230,253,.72)' : 'rgba(148,163,184,.22)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = Number.isFinite(rpm) ? (rpm >= 0 ? '#bbf7d0' : '#fecdd3') : '#94a3b8';
    ctx.fillText(labelText, labelX, labelY + 1);
    ctx.restore();
  }

  function drawSideCreatePreview(metrics) {
    if (!['wheel', 'pinion', 'compound'].includes(state.tool) || !state.sideHover) return;
    const hover = state.sideHover;
    const previews = [];
    if (state.tool === 'wheel') {
      previews.push({ name: 'Wheel preview', type: 'wheel', teeth: 60, module: 0.1, layer: hover.layer, color: '#7dd3fc' });
    } else if (state.tool === 'pinion') {
      previews.push({ name: 'Pinion preview', type: 'pinion', teeth: 10, module: 0.1, layer: hover.layer, color: '#e2e8f0' });
    } else if (state.tool === 'compound') {
      previews.push(
        { name: 'Wheel preview', type: 'wheel', teeth: 64, module: 0.1, layer: hover.layer, color: '#86efac' },
        { name: 'Pinion preview', type: 'pinion', teeth: 10, module: 0.1, layer: clamp(hover.layer + 1, 0, 5), color: '#e2e8f0' }
      );
    }

    ctx.save();
    ctx.globalAlpha = 0.54;
    previews.forEach((comp) => {
      const p = sideProject({ x: hover.x, y: hover.y }, componentLayer(comp), metrics);
      drawSidePreviewComponent(p.x, p.y, comp, metrics.gearScale);
    });
    ctx.restore();

    const labelPoint = sideProject({ x: hover.x, y: hover.y }, hover.layer, metrics);
    ctx.save();
    const text = state.tool === 'compound' ? `Preview compound L${hover.layer}-${clamp(hover.layer + 1, 0, 5)}` : `Preview ${state.tool} L${hover.layer}`;
    ctx.font = '11px Inter, system-ui';
    const width = ctx.measureText(text).width + 18;
    roundedRect(ctx, labelPoint.x - width / 2, labelPoint.y - 48, width, 22, 10);
    ctx.fillStyle = 'rgba(5,8,13,.82)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(186,230,253,.42)';
    ctx.stroke();
    ctx.fillStyle = '#bae6fd';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, labelPoint.x, labelPoint.y - 37);
    ctx.restore();
  }

  function drawSidePreviewComponent(cx, cy, comp, scale) {
    const rx = Math.max(8, outerRadius(comp) * scale);
    const ry = Math.max(4, rx * (comp.type === 'pinion' ? 0.22 : 0.28));
    const thickness = Math.max(4, Math.min(12, rx * 0.24));

    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    ctx.ellipse(0, thickness, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(15,23,42,.78)';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = lighten(comp.color, 0.18);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.ellipse(0, 0, Math.max(3, pitchRadius(comp) * scale), Math.max(2, pitchRadius(comp) * scale * 0.25), 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,.66)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  }

  function drawSideLegend(metrics) {
    const { arbor, comp } = getSelected();
    const modeText = state.sideDragMode === 'depth' ? 'Depth drag: X + Y' : 'Layer drag: X + layer';
    const text = comp
      ? `${arbor.name} / ${comp.name}: layer ${componentLayer(comp)} | ${modeText}`
      : `3D side view: add gears on layers. ${modeText}.`;
    ctx.save();
    ctx.fillStyle = 'rgba(5,8,13,.78)';
    roundedRect(ctx, 14, 14, Math.min(metrics.w - 28, 470), 34, 12);
    ctx.fill();
    ctx.fillStyle = '#bae6fd';
    ctx.font = '13px Inter, system-ui';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 28, 31);
    ctx.restore();
  }

  function drawSideLayerStrip(metrics) {
    state.sideLayerRects = [];
    const bounds = metrics.bounds;
    const buttonW = 34;
    const buttonH = 26;
    const gap = 5;
    const count = bounds.max - bounds.min + 1;
    const stripW = count * buttonW + (count - 1) * gap + 18;
    const stripH = 56;
    const x = Math.max(14, metrics.w - stripW - 14);
    const y = 58;

    ctx.save();
    ctx.fillStyle = 'rgba(5,8,13,.76)';
    roundedRect(ctx, x, y, stripW, stripH, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(125,211,252,.22)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '11px Inter, system-ui';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('Active layer', x + 9, y + 13);

    for (let layer = bounds.min; layer <= bounds.max; layer++) {
      const index = layer - bounds.min;
      const bx = x + 9 + index * (buttonW + gap);
      const by = y + 24;
      const active = layer === state.sideActiveLayer;
      state.sideLayerRects.push({ layer, x: bx, y: by, w: buttonW, h: buttonH });
      roundedRect(ctx, bx, by, buttonW, buttonH, 8);
      ctx.fillStyle = active ? 'rgba(14,165,233,.42)' : 'rgba(31,41,55,.88)';
      ctx.fill();
      ctx.strokeStyle = active ? 'rgba(186,230,253,.78)' : 'rgba(148,163,184,.26)';
      ctx.stroke();
      ctx.fillStyle = active ? '#ffffff' : '#cbd5e1';
      ctx.font = '12px Inter, system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(String(layer), bx + buttonW / 2, by + buttonH / 2 + 0.5);
    }
    ctx.restore();
  }

  function drawSideCandidateStack(metrics) {
    if (!state.sideHoverHits.length) return;
    const hits = state.sideHoverHits.slice(0, 4);
    const anchor = state.sideHover
      ? sideProject({ x: state.sideHover.x, y: state.sideHover.y }, state.sideHover.layer, metrics)
      : { x: 18, y: 58 };
    const width = Math.min(260, metrics.w - 28);
    const height = 22 + hits.length * 18;
    const x = clamp(anchor.x + 16, 14, metrics.w - width - 14);
    const y = clamp(anchor.y - height - 16, 58, metrics.h - height - 152);

    ctx.save();
    roundedRect(ctx, x, y, width, height, 10);
    ctx.fillStyle = 'rgba(5,8,13,.88)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(125,211,252,.30)';
    ctx.stroke();

    ctx.font = '11px Inter, system-ui';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#bae6fd';
    ctx.fillText(hits.length > 1 ? 'Click to cycle' : 'Under pointer', x + 10, y + 13);

    hits.forEach((hit, index) => {
      const rowY = y + 32 + index * 18;
      const selected = hit.comp.id === state.selectedComponentId;
      ctx.fillStyle = selected ? 'rgba(125,211,252,.16)' : 'transparent';
      if (selected) {
        roundedRect(ctx, x + 6, rowY - 8, width - 12, 16, 7);
        ctx.fill();
      }
      ctx.fillStyle = selected ? '#ffffff' : '#cbd5e1';
      ctx.fillText(`${hit.comp.name} L${componentLayer(hit.comp)} ${hit.comp.teeth}T`, x + 12, rowY);
      ctx.fillStyle = '#64748b';
      ctx.textAlign = 'right';
      ctx.fillText(hit.arbor.name, x + width - 10, rowY);
      ctx.textAlign = 'left';
    });
    ctx.restore();
  }

  function clearSideCycle() {
    state.sideClickCycle = null;
  }

  function setSideActiveLayer(layer, announce = true) {
    const bounds = layerBounds();
    state.sideActiveLayer = clamp(Math.round(Number(layer) || 0), bounds.min, bounds.max);
    state.sideHover = { x: getSelected().arbor?.x || state.plate.width / 2, y: sideDefaultY(), layer: state.sideActiveLayer };
    state.sideHoverHits = [];
    clearSideCycle();
    if (announce) setStatus(`Active 3D layer set to ${state.sideActiveLayer}. New side-view gears use this layer in Depth mode.`);
    draw();
  }

  function pickSideHitForClick(hits, clientX, clientY) {
    if (!hits.length) {
      clearSideCycle();
      return null;
    }

    const signature = hits.map((hit) => hit.comp.id).join('|');
    const nearLastClick = state.sideClickCycle
      && state.sideClickCycle.signature === signature
      && Math.hypot(clientX - state.sideClickCycle.x, clientY - state.sideClickCycle.y) < 14;
    const index = nearLastClick ? (state.sideClickCycle.index + 1) % hits.length : 0;
    state.sideClickCycle = { signature, index, x: clientX, y: clientY };
    return hits[index] || hits[0];
  }

  function drawGrid(plateX, plateY, plateW, plateH) {
    const { scale } = state.transform;
    const step = state.plate.grid * scale;
    ctx.save();
    ctx.beginPath();
    roundedRect(ctx, plateX, plateY, plateW, plateH, 22);
    ctx.clip();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    for (let x = 0; x <= state.plate.width + 0.001; x += state.plate.grid) {
      const p = mmToCanvas({ x, y: 0 });
      ctx.beginPath();
      ctx.moveTo(p.x, plateY);
      ctx.lineTo(p.x, plateY + plateH);
      ctx.stroke();
    }
    for (let y = 0; y <= state.plate.height + 0.001; y += state.plate.grid) {
      const p = mmToCanvas({ x: 0, y });
      ctx.beginPath();
      ctx.moveTo(plateX, p.y);
      ctx.lineTo(plateX + plateW, p.y);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.25)';
    ctx.beginPath();
    ctx.moveTo(plateX + plateW / 2, plateY);
    ctx.lineTo(plateX + plateW / 2, plateY + plateH);
    ctx.moveTo(plateX, plateY + plateH / 2);
    ctx.lineTo(plateX + plateW, plateY + plateH / 2);
    ctx.stroke();
    ctx.restore();
  }

  function drawPlateHoles() {
    const holes = [
      { x: 4, y: 4 }, { x: state.plate.width - 4, y: 4 },
      { x: 4, y: state.plate.height - 4 }, { x: state.plate.width - 4, y: state.plate.height - 4 },
    ];
    ctx.save();
    for (const hole of holes) {
      const p = mmToCanvas(hole);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.1 * state.transform.scale, 0, Math.PI * 2);
      ctx.fillStyle = '#05070b';
      ctx.fill();
      ctx.strokeStyle = 'rgba(148,163,184,.35)';
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawMeshes(analysis) {
    ctx.save();
    for (const mesh of state.meshes) {
      const aRef = findComponent(mesh.a);
      const bRef = findComponent(mesh.b);
      if (!aRef || !bRef) continue;
      const pa = mmToCanvas(aRef.arbor);
      const pb = mmToCanvas(bRef.arbor);
      const health = analysis.meshHealth.find((m) => m.id === mesh.id);
      const good = health && Math.abs(health.error) <= state.meshTolerance;
      const tooClose = health && health.error < -state.meshTolerance;
      ctx.lineWidth = good ? 2.4 : 2;
      ctx.setLineDash(good ? [] : [6, 6]);
      ctx.strokeStyle = good ? 'rgba(74,222,128,.75)' : tooClose ? 'rgba(251,113,133,.85)' : 'rgba(251,191,36,.75)';
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();

      const midX = (pa.x + pb.x) / 2;
      const midY = (pa.y + pb.y) / 2;
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(5, 8, 13, .82)';
      roundedRect(ctx, midX - 32, midY - 11, 64, 22, 11);
      ctx.fill();
      ctx.fillStyle = good ? '#bbf7d0' : tooClose ? '#fecdd3' : '#fde68a';
      ctx.font = '11px Inter, system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${cleanNumber(health?.error || 0, 3)} mm`, midX, midY);
    }

    if (state.meshFirst) {
      const ref = findComponent(state.meshFirst);
      if (ref) {
        const p = mmToCanvas(ref.arbor);
        ctx.strokeStyle = 'rgba(125,211,252,.85)';
        ctx.setLineDash([3, 5]);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, (outerRadius(ref.comp) + 0.2) * state.transform.scale, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawShiftSnapGuide() {
    if (!state.shiftSnapTarget) return;
    const moving = findComponent(state.shiftSnapTarget.movingComponentId);
    const target = findComponent(state.shiftSnapTarget.targetComponentId);
    if (!moving || !target) return;

    const pa = mmToCanvas(moving.arbor);
    const pb = mmToCanvas(target.arbor);
    const midX = (pa.x + pb.x) / 2;
    const midY = (pa.y + pb.y) / 2;

    ctx.save();
    ctx.lineWidth = 2.5;
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(186,230,253,.9)';
    ctx.beginPath();
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(5,8,13,.86)';
    roundedRect(ctx, midX - 34, midY - 11, 68, 22, 11);
    ctx.fill();
    ctx.fillStyle = '#bae6fd';
    ctx.font = '11px Inter, system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Shift snap', midX, midY);
    ctx.restore();
  }

  function drawMeasureDraft() {
    if (!state.measureFirst) return;
    const arbor = findArbor(state.measureFirst);
    if (!arbor) return;
    const p = mmToCanvas(arbor);
    ctx.save();
    ctx.strokeStyle = 'rgba(125,211,252,.65)';
    ctx.setLineDash([2, 5]);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 10, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function maxOuter(arbor) {
    return Math.max(...arbor.components.map(outerRadius), 0.1);
  }

  function componentLayer(comp) {
    return Number(comp.layer) || 0;
  }

  function isSmallCoaxialPinion(arbor, comp) {
    if (comp.type !== 'pinion' || arbor.components.length < 2) return false;
    const largestOther = Math.max(
      ...arbor.components
        .filter((other) => other.id !== comp.id)
        .map(outerRadius),
      0
    );
    return outerRadius(comp) < largestOther;
  }

  function drawLayeredComponents(analysis, scale) {
    const layeredComponents = [];
    for (const arbor of state.arbors) {
      const rpm = analysis.rpmByArbor[arbor.id];
      const angle = Number.isFinite(rpm) && state.simulate ? (state.time * rpm * Math.PI * 2 / 60) : 0;
      for (const comp of arbor.components) {
        layeredComponents.push({ arbor, comp, angle });
      }
    }

    layeredComponents.sort((a, b) => {
      const layerDiff = componentLayer(a.comp) - componentLayer(b.comp);
      if (layerDiff !== 0) return layerDiff;
      return outerRadius(b.comp) - outerRadius(a.comp);
    });

    for (const item of layeredComponents) {
      const p = mmToCanvas(item.arbor);
      drawGearComponent(
        p.x,
        p.y,
        item.comp,
        item.angle + item.comp.phase,
        item.comp.id === state.selectedComponentId,
        scale
      );
    }
  }

  function drawCoaxialPinionVisibility(analysis, scale) {
    for (const arbor of state.arbors) {
      const rpm = analysis.rpmByArbor[arbor.id];
      const angle = Number.isFinite(rpm) && state.simulate ? (state.time * rpm * Math.PI * 2 / 60) : 0;
      const highestOtherLayer = (comp) => Math.max(
        ...arbor.components
          .filter((other) => other.id !== comp.id)
          .map(componentLayer),
        componentLayer(comp)
      );

      for (const comp of arbor.components) {
        if (!isSmallCoaxialPinion(arbor, comp)) continue;
        const p = mmToCanvas(arbor);
        const isBehind = componentLayer(comp) < highestOtherLayer(comp);
        drawGearComponent(
          p.x,
          p.y,
          comp,
          angle + comp.phase,
          comp.id === state.selectedComponentId,
          scale,
          { coaxialPinionOverlay: isBehind ? 'behind' : 'front' }
        );
      }
    }
  }

  function drawArborOverlays(analysis, scale) {
    const arborsSorted = [...state.arbors].sort((a, b) => maxOuter(a) - maxOuter(b));
    for (const arbor of arborsSorted) drawArborOverlay(arbor, analysis, scale);
  }

  function drawArborOverlay(arbor, analysis, scale) {
    const p = mmToCanvas(arbor);
    const selected = arbor.id === state.selectedArborId;
    const rpm = analysis.rpmByArbor[arbor.id];

    ctx.save();
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(3.5, 0.14 * scale), 0, Math.PI * 2);
    ctx.fillStyle = arbor.locked ? '#fbbf24' : '#e5e7eb';
    ctx.fill();
    ctx.strokeStyle = '#020617';
    ctx.lineWidth = 2;
    ctx.stroke();

    if (selected) {
      ctx.strokeStyle = 'rgba(125,211,252,.92)';
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, (maxOuter(arbor) + 0.45) * scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.font = '12px Inter, system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(arbor.name, p.x, p.y + (maxOuter(arbor) + 0.55) * scale);
    if (Number.isFinite(rpm)) {
      ctx.fillStyle = rpm >= 0 ? '#bbf7d0' : '#fecdd3';
      ctx.fillText(`${cleanNumber(rpm, 3)} rpm`, p.x, p.y + (maxOuter(arbor) + 1.15) * scale);
    }
    ctx.restore();
  }

  function drawGearComponent(cx, cy, comp, angle, selected, scale, options = {}) {
    const pr = pitchRadius(comp) * scale;
    const or = Math.max(3, outerRadius(comp) * scale);
    const rr = Math.max(2, rootRadius(comp) * scale);
    const teeth = Math.max(6, Math.min(160, Number(comp.teeth)));
    const pinionOverlay = options.coaxialPinionOverlay || null;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);

    ctx.beginPath();
    if (teeth <= 96) {
      const points = teeth * 2;
      for (let i = 0; i < points; i++) {
        const radius = i % 2 === 0 ? or : rr;
        const theta = i * Math.PI * 2 / points;
        const x = Math.cos(theta) * radius;
        const y = Math.sin(theta) * radius;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
    } else {
      ctx.arc(0, 0, or, 0, Math.PI * 2);
    }

    if (pinionOverlay === 'behind') {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    } else if (pinionOverlay === 'front') {
      ctx.fillStyle = 'rgba(241, 245, 249, 0.72)';
    } else {
      const gradient = ctx.createRadialGradient(-or * .35, -or * .35, or * .1, 0, 0, or);
      gradient.addColorStop(0, lighten(comp.color, 0.22));
      gradient.addColorStop(1, darken(comp.color, 0.18));
      ctx.fillStyle = gradient;
    }
    ctx.fill();
    ctx.strokeStyle = selected
      ? '#ffffff'
      : pinionOverlay === 'behind'
        ? 'rgba(226,232,240,.68)'
        : pinionOverlay === 'front'
          ? 'rgba(15,23,42,.78)'
          : 'rgba(15,23,42,.9)';
    ctx.lineWidth = selected ? 2.5 : pinionOverlay ? 1.8 : 1.4;
    ctx.stroke();

    if (state.showPitch) {
      ctx.beginPath();
      ctx.arc(0, 0, pr, 0, Math.PI * 2);
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(255,255,255,.58)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    drawSpokes(or, rr, comp.type);

    ctx.beginPath();
    ctx.arc(0, 0, Math.max(2.5, 0.22 * scale), 0, Math.PI * 2);
    ctx.fillStyle = '#05070b';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.45)';
    ctx.stroke();

    ctx.restore();
  }

  function drawSpokes(or, rr, type) {
    const spokes = type === 'pinion' ? 0 : 5;
    if (!spokes) return;
    ctx.save();
    ctx.strokeStyle = 'rgba(15,23,42,.55)';
    ctx.lineWidth = Math.max(1, or * 0.035);
    for (let i = 0; i < spokes; i++) {
      const theta = i * Math.PI * 2 / spokes;
      ctx.beginPath();
      ctx.moveTo(Math.cos(theta) * Math.max(4, or * 0.15), Math.sin(theta) * Math.max(4, or * 0.15));
      ctx.lineTo(Math.cos(theta) * Math.max(rr * 0.72, or * 0.58), Math.sin(theta) * Math.max(rr * 0.72, or * 0.58));
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawWarnings(analysis) {
    if (!state.showClearance) return;
    ctx.save();
    ctx.font = '12px Inter, system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const warning of analysis.collisions) {
      const p1 = mmToCanvas(warning.a.arbor);
      const p2 = mmToCanvas(warning.b.arbor);
      const x = (p1.x + p2.x) / 2;
      const y = (p1.y + p2.y) / 2;
      ctx.fillStyle = 'rgba(251,113,133,.95)';
      ctx.beginPath();
      ctx.arc(x, y, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff1f2';
      ctx.fillText('!', x, y + 0.5);
    }
    ctx.restore();
  }

  function lighten(hex, amount) {
    return shade(hex, amount);
  }

  function darken(hex, amount) {
    return shade(hex, -amount);
  }

  function shade(hex, amount) {
    const color = parseInt(hex.replace('#', ''), 16);
    let r = (color >> 16) & 255;
    let g = (color >> 8) & 255;
    let b = color & 255;
    r = Math.max(0, Math.min(255, Math.round(r + (amount > 0 ? 255 - r : r) * amount)));
    g = Math.max(0, Math.min(255, Math.round(g + (amount > 0 ? 255 - g : g) * amount)));
    b = Math.max(0, Math.min(255, Math.round(b + (amount > 0 ? 255 - b : b) * amount)));
    return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  }

  function hitTest(point) {
    const hits = [];
    for (const arbor of state.arbors) {
      const dx = point.x - arbor.x;
      const dy = point.y - arbor.y;
      const distance = Math.hypot(dx, dy);
      for (const comp of arbor.components) {
        if (distance <= outerRadius(comp) + 0.2) {
          hits.push({ arbor, comp, distance, outer: outerRadius(comp) });
        }
      }
    }
    hits.sort((a, b) => {
      const aInside = a.distance <= outerRadius(a.comp);
      const bInside = b.distance <= outerRadius(b.comp);
      if (aInside !== bInside) return aInside ? -1 : 1;
      return a.outer - b.outer;
    });
    return hits[0] || null;
  }

  function hitTestSideViewAll(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const metrics = sideViewMetrics();
    const hits = [];

    for (const arbor of state.arbors) {
      for (const comp of arbor.components) {
        const normalized = sideComponentHitScore(x, y, arbor, comp, metrics);
        if (normalized <= 1) {
          hits.push({ arbor, comp, score: normalized, outer: outerRadius(comp), layer: componentLayer(comp) });
        }
      }
    }

    if (!hits.length && state.viewMode === 'side3d' && ['mesh', 'measure'].includes(state.tool)) {
      const fallback = nearestSideComponentHit(x, y, metrics);
      if (fallback) hits.push(fallback);
    }

    for (const hit of [...hits]) {
      for (const comp of hit.arbor.components) {
        if (componentLayer(comp) !== hit.layer) continue;
        if (hits.some((item) => item.arbor.id === hit.arbor.id && item.comp.id === comp.id)) continue;
        hits.push({
          arbor: hit.arbor,
          comp,
          score: hit.score + 0.0005,
          outer: outerRadius(comp),
          layer: hit.layer,
        });
      }
    }

    hits.sort((a, b) => {
      const layerDiff = b.layer - a.layer;
      if (layerDiff !== 0) return layerDiff;
      const scoreDiff = a.score - b.score;
      if (Math.abs(scoreDiff) > 0.001) return scoreDiff;
      return a.outer - b.outer;
    });
    return hits;
  }

  function sideComponentHitScore(x, y, arbor, comp, metrics) {
    const p = sideProject(arbor, componentLayer(comp), metrics);
    const rx = Math.max(comp.type === 'pinion' ? 18 : 16, outerRadius(comp) * metrics.gearScale + 16);
    const ry = Math.max(comp.type === 'pinion' ? 13 : 12, outerRadius(comp) * metrics.gearScale * 0.42 + 11);
    const bodyOffset = Math.max(2, Math.min(8, outerRadius(comp) * metrics.gearScale * 0.18));
    const faceOffset = Math.max(comp.type === 'pinion' ? 8 : 6, Math.min(15, outerRadius(comp) * metrics.gearScale * 0.34));
    const topHit = ((x - p.x) ** 2) / (rx ** 2) + ((y - p.y) ** 2) / (ry ** 2);
    const bodyHit = ((x - p.x) ** 2) / (rx ** 2) + ((y - (p.y + bodyOffset)) ** 2) / (ry ** 2);
    const faceHit = ((x - (p.x + faceOffset)) ** 2) / (rx ** 2) + ((y - (p.y + bodyOffset)) ** 2) / (ry ** 2);
    return Math.min(topHit, bodyHit, faceHit);
  }

  function nearestSideComponentHit(x, y, metrics) {
    const candidates = [];
    for (const arbor of state.arbors) {
      for (const comp of arbor.components) {
        const p = sideProject(arbor, componentLayer(comp), metrics);
        const bodyOffset = Math.max(2, Math.min(8, outerRadius(comp) * metrics.gearScale * 0.18));
        const faceOffset = Math.max(comp.type === 'pinion' ? 8 : 6, Math.min(15, outerRadius(comp) * metrics.gearScale * 0.34));
        const distanceToFace = Math.min(
          Math.hypot(x - p.x, y - p.y),
          Math.hypot(x - p.x, y - (p.y + bodyOffset)),
          Math.hypot(x - (p.x + faceOffset), y - (p.y + bodyOffset))
        );
        const reach = Math.max(comp.type === 'pinion' ? 24 : 26, outerRadius(comp) * metrics.gearScale + 20);
        if (distanceToFace <= reach) {
          candidates.push({
            arbor,
            comp,
            score: 1 + distanceToFace / 100,
            outer: outerRadius(comp),
            layer: componentLayer(comp),
          });
        }
      }
    }
    candidates.sort((a, b) => a.score - b.score);
    return candidates[0] || null;
  }

  function hitTestSideView(clientX, clientY) {
    return hitTestSideViewAll(clientX, clientY)[0] || null;
  }

  function hitTestSideLayerStrip(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    return state.sideLayerRects.find((item) => (
      x >= item.x && x <= item.x + item.w && y >= item.y && y <= item.y + item.h
    )) || null;
  }

  function applySideHudAction(action) {
    const { arbor, comp } = getSelected();
    if (!arbor || !comp) return false;
    const moveActions = new Set(['xDown', 'xUp', 'yDown', 'yUp']);
    if (arbor.locked && moveActions.has(action)) {
      setStatus(`${arbor.name} is locked.`);
      return true;
    }

    if (action === 'teethDown') {
      adjustSelectedTeeth(-1);
      state.sideHover = { x: arbor.x, y: arbor.y, layer: componentLayer(comp) };
      draw();
      return true;
    }
    if (action === 'teethUp') {
      adjustSelectedTeeth(1);
      state.sideHover = { x: arbor.x, y: arbor.y, layer: componentLayer(comp) };
      draw();
      return true;
    }
    if (action === 'fitTeeth') {
      fitSelectedTeethToNearest();
      state.sideHover = { x: arbor.x, y: arbor.y, layer: componentLayer(comp) };
      draw();
      return true;
    }

    const moveStep = state.plate.grid > 0 ? Math.min(1, Math.max(0.25, Number(state.plate.grid))) : 0.5;
    if (action === 'xDown') arbor.x = clamp(arbor.x - moveStep, 0, state.plate.width);
    if (action === 'xUp') arbor.x = clamp(arbor.x + moveStep, 0, state.plate.width);
    if (action === 'yDown') arbor.y = clamp(arbor.y - moveStep, 0, state.plate.height);
    if (action === 'yUp') arbor.y = clamp(arbor.y + moveStep, 0, state.plate.height);
    if (action === 'layerDown') comp.layer = clamp(componentLayer(comp) - 1, 0, 5);
    if (action === 'layerUp') comp.layer = clamp(componentLayer(comp) + 1, 0, 5);
    commitSelectedSideEdit(arbor, comp);
    return true;
  }

  function createSideViewArbor(tool, pointer) {
    let arbor = null;
    if (tool === 'wheel') {
      arbor = createWheelAt(pointer.x, pointer.y);
      arbor.components[0].layer = pointer.layer;
    } else if (tool === 'pinion') {
      arbor = createPinionAt(pointer.x, pointer.y);
      arbor.components[0].layer = pointer.layer;
    } else if (tool === 'compound') {
      arbor = createCompoundAt(pointer.x, pointer.y);
      arbor.components[0].layer = pointer.layer;
      arbor.components[1].layer = clamp(pointer.layer + 1, 0, 5);
    }

    if (!arbor) return false;
    state.sideActiveLayer = pointer.layer;
    setTool('select');
    const positionText = `x ${cleanNumber(pointer.x, 2)} mm, depth ${cleanNumber(pointer.y, 2)} mm`;
    setStatus(tool === 'compound'
      ? `Added ${arbor.name} at ${positionText}, from layer ${pointer.layer} to ${arbor.components[1].layer}.`
      : `Added ${arbor.name} at ${positionText} on layer ${pointer.layer}.`);
    updateEditor();
    updateAnalysis();
    draw();
    return true;
  }

  function onMouseDown(event) {
    if (state.viewMode === 'side3d') {
      const layerHit = hitTestSideLayerStrip(event.clientX, event.clientY);
      if (layerHit) {
        setSideActiveLayer(layerHit.layer);
        return;
      }

      const selected = getSelected();
      const creatingInSideView = ['wheel', 'pinion', 'compound'].includes(state.tool);
      const fixedLayer = creatingInSideView ? state.sideActiveLayer : selected.comp ? componentLayer(selected.comp) : state.sideActiveLayer;
      const pointer = state.sideDragMode === 'depth'
        ? sidePointerInfoForLayer(event.clientX, event.clientY, fixedLayer)
        : sidePointerInfo(event.clientX, event.clientY, sideDefaultY());
      state.sideActiveLayer = pointer.layer;
      state.sideHover = pointer;
      if (['wheel', 'pinion', 'compound'].includes(state.tool)) {
        createSideViewArbor(state.tool, pointer);
        return;
      }

      const hits = hitTestSideViewAll(event.clientX, event.clientY);
      const hit = pickSideHitForClick(hits, event.clientX, event.clientY);
      if (state.tool === 'mesh') {
        handleMeshClick(hit);
        draw();
        return;
      }
      if (state.tool === 'measure') {
        handleMeasureClick(hit);
        draw();
        return;
      }

      if (hit) {
        selectComponent(hit.arbor.id, hit.comp.id);
        if (!hit.arbor.locked && state.tool === 'select') {
          state.drag = {
            mode: 'side3d',
            arborId: hit.arbor.id,
            componentId: hit.comp.id,
            sideDragMode: state.sideDragMode,
            startX: hit.arbor.x,
            startY: hit.arbor.y,
            startLayer: componentLayer(hit.comp),
            pointerX: event.clientX,
            pointerY: event.clientY,
            snapLabel: null,
          };
          canvas.setPointerCapture?.(event.pointerId || 1);
          setStatus(state.sideDragMode === 'depth'
            ? `Moving ${hit.arbor.name}/${hit.comp.name}: drag sideways for X, up/down for depth/Y; hold Shift to snap tangent.`
            : `Moving ${hit.arbor.name}/${hit.comp.name}: drag sideways for X, up/down for layer.`);
        } else if (hit.arbor.locked) {
          setStatus(`${hit.arbor.name} is locked.`);
        } else {
          setStatus(`Selected ${hit.arbor.name}/${hit.comp.name} on layer ${componentLayer(hit.comp)}.`);
        }
      } else {
        selectComponent(null, null);
        clearSideCycle();
        setStatus('Nothing selected in 3D side view. Choose Add wheel, Add pinion, or Add compound, then click a layer to create.');
      }
      draw();
      return;
    }

    const point = canvasToMm(event.clientX, event.clientY);
    const hit = hitTest(point);

    if (state.tool === 'wheel') {
      const arbor = createWheelAt(clamp(point.x, 0, state.plate.width), clamp(point.y, 0, state.plate.height));
      setStatus(`Added ${arbor.name}. Drag it or edit the tooth count on the right.`);
      setTool('select');
      draw();
      return;
    }
    if (state.tool === 'pinion') {
      const arbor = createPinionAt(clamp(point.x, 0, state.plate.width), clamp(point.y, 0, state.plate.height));
      setStatus(`Added ${arbor.name}.`);
      setTool('select');
      draw();
      return;
    }
    if (state.tool === 'compound') {
      const arbor = createCompoundAt(clamp(point.x, 0, state.plate.width), clamp(point.y, 0, state.plate.height));
      setStatus(`Added ${arbor.name} with a coaxial wheel and pinion.`);
      setTool('select');
      draw();
      return;
    }
    if (state.tool === 'mesh') {
      handleMeshClick(hit);
      draw();
      return;
    }
    if (state.tool === 'measure') {
      handleMeasureClick(hit);
      draw();
      return;
    }

    if (hit) {
      selectComponent(hit.arbor.id, hit.comp.id);
      if (!hit.arbor.locked) {
        state.drag = {
          arborId: hit.arbor.id,
          componentId: hit.comp.id,
          startX: hit.arbor.x,
          startY: hit.arbor.y,
          pointerX: point.x,
          pointerY: point.y,
          snapLabel: null,
        };
        canvas.setPointerCapture?.(event.pointerId || 1);
      } else {
        setStatus(`${hit.arbor.name} is locked.`);
      }
    } else {
      selectComponent(null, null);
      setStatus('Nothing selected. Use Add wheel, Add pinion, or Add compound to place gears.');
    }
    draw();
  }

  function onMouseMove(event) {
    if (state.viewMode === 'side3d') {
      const layerHit = hitTestSideLayerStrip(event.clientX, event.clientY);
      if (layerHit) {
        dom.cursor.textContent = `Set active 3D layer ${layerHit.layer}`;
        state.sideHover = { x: getSelected().arbor?.x || state.plate.width / 2, y: sideDefaultY(), layer: layerHit.layer };
        state.sideHoverHits = [];
        draw();
        return;
      }

      const dragging = state.drag && state.drag.mode === 'side3d';
      const dragMode = dragging ? state.drag.sideDragMode : state.sideDragMode;
      const selected = getSelected();
      const creatingInSideView = ['wheel', 'pinion', 'compound'].includes(state.tool);
      const fixedLayer = dragging
        ? state.drag.startLayer
        : creatingInSideView ? state.sideActiveLayer
        : selected.comp ? componentLayer(selected.comp) : state.sideActiveLayer;
      const depthY = dragging ? state.drag.startY : sideDefaultY();
      const pointer = dragMode === 'depth'
        ? sidePointerInfoForLayer(event.clientX, event.clientY, fixedLayer)
        : sidePointerInfo(event.clientX, event.clientY, depthY);
      const hits = dragging ? [] : hitTestSideViewAll(event.clientX, event.clientY);
      const hit = hits[0] || null;
      state.sideHoverHits = hits;
      state.sideHover = hit
        ? { x: hit.arbor.x, y: hit.arbor.y, layer: componentLayer(hit.comp) }
        : pointer;
      dom.cursor.textContent = hit
        ? `${hit.arbor.name}: ${hit.comp.name}, layer ${componentLayer(hit.comp)}${hits.length > 1 ? ` (${hits.length} candidates)` : ''}`
        : dragMode === 'depth'
          ? `x: ${cleanNumber(pointer.x, 2)} mm, y: ${cleanNumber(pointer.y, 2)} mm`
          : `x: ${cleanNumber(pointer.x, 2)} mm, layer ${pointer.layer}`;

      if (dragging) {
        const arbor = findArbor(state.drag.arborId);
        const comp = arbor?.components.find((item) => item.id === state.drag.componentId);
        if (!arbor || arbor.locked || !comp) return;
        arbor.x = pointer.x;
        if (dragMode === 'depth') {
          arbor.y = pointer.y;
        } else {
          comp.layer = pointer.layer;
          state.sideActiveLayer = pointer.layer;
        }

        if (event.shiftKey && dragMode === 'depth') {
          const snap = snapArborToAdjacentGear(arbor.id, comp.id);
          if (snap) {
            state.shiftSnapTarget = {
              movingComponentId: snap.movingComponentId,
              targetComponentId: snap.targetComponentId,
            };
            state.sideHover = { x: arbor.x, y: arbor.y, layer: componentLayer(comp) };
            if (state.drag.snapLabel !== snap.label) {
              state.drag.snapLabel = snap.label;
              setStatus(`3D Shift snap: ${snap.label}.`);
            }
          } else {
            state.shiftSnapTarget = null;
            state.drag.snapLabel = null;
          }
        } else {
          state.shiftSnapTarget = null;
          state.drag.snapLabel = null;
        }
        updateEditor(false);
        updateAnalysis();
        clearSideCycle();
      }
      draw();
      return;
    }

    const point = canvasToMm(event.clientX, event.clientY);
    dom.cursor.textContent = `x: ${cleanNumber(point.x, 2)} mm, y: ${cleanNumber(point.y, 2)} mm`;

    if (!state.drag) return;
    const arbor = findArbor(state.drag.arborId);
    if (!arbor || arbor.locked) return;

    arbor.x = clamp(state.drag.startX + point.x - state.drag.pointerX, 0, state.plate.width);
    arbor.y = clamp(state.drag.startY + point.y - state.drag.pointerY, 0, state.plate.height);

    if (event.shiftKey) {
      const snap = snapArborToAdjacentGear(arbor.id, state.drag.componentId);
      if (snap) {
        state.shiftSnapTarget = {
          movingComponentId: snap.movingComponentId,
          targetComponentId: snap.targetComponentId,
        };
        if (state.drag.snapLabel !== snap.label) {
          state.drag.snapLabel = snap.label;
          setStatus(`Shift snap: ${snap.label}.`);
        }
      } else {
        state.shiftSnapTarget = null;
        state.drag.snapLabel = null;
      }
    } else {
      state.shiftSnapTarget = null;
      state.drag.snapLabel = null;
      if (state.liveSnap) snapArborToBestMesh(arbor.id);
    }
    updateEditor(false);
    updateAnalysis();
    draw();
  }

  function onMouseUp(event) {
    if (state.drag && state.drag.mode === 'side3d') {
      const arbor = findArbor(state.drag.arborId);
      const comp = arbor?.components.find((item) => item.id === state.drag.componentId);
      if (arbor && comp) {
        setStatus(state.drag.snapLabel
          ? `3D snapped ${state.drag.snapLabel} at x ${cleanNumber(arbor.x, 2)} mm, depth ${cleanNumber(arbor.y, 2)} mm.`
          : state.drag.sideDragMode === 'depth'
            ? `${arbor.name}/${comp.name} set to x ${cleanNumber(arbor.x, 2)} mm, depth ${cleanNumber(arbor.y, 2)} mm on layer ${componentLayer(comp)}.`
          : `${arbor.name}/${comp.name} set to x ${cleanNumber(arbor.x, 2)} mm on layer ${componentLayer(comp)}.`);
      }
      state.drag = null;
      state.shiftSnapTarget = null;
      try { canvas.releasePointerCapture?.(event.pointerId || 1); } catch (_) {}
      updateEditor(false);
      updateAnalysis();
      draw();
      return;
    }

    if (state.drag) {
      const arbor = findArbor(state.drag.arborId);
      if (arbor && state.drag.snapLabel) {
        setStatus(`Snapped ${state.drag.snapLabel} at ${cleanNumber(arbor.x, 2)}, ${cleanNumber(arbor.y, 2)} mm.`);
      } else if (arbor) {
        setStatus(`${arbor.name} moved to ${cleanNumber(arbor.x, 2)}, ${cleanNumber(arbor.y, 2)} mm.`);
      }
    }
    state.drag = null;
    state.shiftSnapTarget = null;
    try { canvas.releasePointerCapture?.(event.pointerId || 1); } catch (_) {}
    draw();
  }

  function handleMeshClick(hit) {
    if (!hit) {
      state.meshFirst = null;
      setStatus('Mesh cancelled. Click a gear component first, then the component it should mesh with.');
      return;
    }
    selectComponent(hit.arbor.id, hit.comp.id);
    if (!state.meshFirst) {
      state.meshFirst = hit.comp.id;
      setStatus(`Mesh start: ${hit.arbor.name} / ${hit.comp.name}. Click the mating gear or pinion.`);
      return;
    }

    const first = findComponent(state.meshFirst);
    const second = { arbor: hit.arbor, comp: hit.comp };
    if (!first) {
      state.meshFirst = hit.comp.id;
      setStatus('Previous mesh start no longer exists. Click the mating component now.');
      return;
    }
    if (first.arbor.id === second.arbor.id) {
      state.meshFirst = hit.comp.id;
      setStatus('Those components are on the same arbor; coaxial parts already share speed. Pick a different arbor.');
      return;
    }
    const duplicate = state.meshes.some((m) => (m.a === first.comp.id && m.b === second.comp.id) || (m.a === second.comp.id && m.b === first.comp.id));
    if (!duplicate) {
      const mesh = { id: makeId('mesh'), a: first.comp.id, b: second.comp.id };
      state.meshes.push(mesh);
      if (state.snapOnMesh) snapMesh(mesh.id, second.arbor.id);
      const moduleWarning = Math.abs(Number(first.comp.module) - Number(second.comp.module)) > 0.0001
        ? ' Warning: module mismatch; real gears should use the same module.'
        : '';
      setStatus(`Meshed ${first.arbor.name}/${first.comp.name} with ${second.arbor.name}/${second.comp.name}.${moduleWarning}`);
    } else {
      setStatus('That mesh already exists.');
    }
    state.meshFirst = null;
    updateAnalysis();
  }

  function handleMeasureClick(hit) {
    if (!hit) {
      state.measureFirst = null;
      setStatus('Measure cancelled. Click two arbors to measure their center distance.');
      return;
    }
    if (!state.measureFirst) {
      state.measureFirst = hit.arbor.id;
      selectComponent(hit.arbor.id, hit.comp.id);
      setStatus(`Measure start: ${hit.arbor.name}. Click another arbor.`);
      return;
    }
    const first = findArbor(state.measureFirst);
    if (!first || first.id === hit.arbor.id) {
      state.measureFirst = hit.arbor.id;
      setStatus('Pick a different second arbor.');
      return;
    }
    const d = distance(first, hit.arbor);
    state.measureFirst = null;
    setTool('select');
    setStatus(`Center distance ${first.name} → ${hit.arbor.name}: ${cleanNumber(d, 3)} mm.`);
  }

  function distance(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function snapMesh(meshId, preferredMoveArborId = null) {
    const mesh = state.meshes.find((m) => m.id === meshId);
    if (!mesh) return false;
    const aRef = findComponent(mesh.a);
    const bRef = findComponent(mesh.b);
    if (!aRef || !bRef) return false;

    const target = pitchRadius(aRef.comp) + pitchRadius(bRef.comp);
    let fixed = aRef.arbor;
    let moving = bRef.arbor;
    if (preferredMoveArborId === aRef.arbor.id) {
      fixed = bRef.arbor;
      moving = aRef.arbor;
    } else if (preferredMoveArborId === bRef.arbor.id) {
      fixed = aRef.arbor;
      moving = bRef.arbor;
    } else if (moving.locked && !fixed.locked) {
      fixed = bRef.arbor;
      moving = aRef.arbor;
    }
    if (moving.locked) return false;

    const angle = Math.atan2(moving.y - fixed.y, moving.x - fixed.x) || 0;
    moving.x = clamp(fixed.x + Math.cos(angle) * target, 0, state.plate.width);
    moving.y = clamp(fixed.y + Math.sin(angle) * target, 0, state.plate.height);
    return true;
  }

  function snapArborToBestMesh(arborId) {
    const arbor = findArbor(arborId);
    if (!arbor) return false;
    const componentIds = new Set(arbor.components.map((c) => c.id));
    const candidates = state.meshes
      .filter((mesh) => componentIds.has(mesh.a) || componentIds.has(mesh.b))
      .map((mesh) => {
        const a = findComponent(mesh.a);
        const b = findComponent(mesh.b);
        if (!a || !b) return null;
        const otherArbor = componentIds.has(mesh.a) ? b.arbor : a.arbor;
        const target = pitchRadius(a.comp) + pitchRadius(b.comp);
        return { mesh, actual: Math.abs(distance(arbor, otherArbor) - target) };
      })
      .filter(Boolean)
      .sort((a, b) => a.actual - b.actual);
    if (!candidates.length) return false;
    return snapMesh(candidates[0].mesh.id, arborId);
  }

  function snapArborToAdjacentGear(arborId, componentId) {
    const arbor = findArbor(arborId);
    if (!arbor || arbor.locked) return null;
    const moving = findComponent(componentId) || { arbor, comp: largestComponent(arbor) };
    if (!moving || moving.arbor.id !== arborId || !moving.comp) return null;

    const candidate = findAdjacentGearCandidate(moving);
    if (!candidate) return null;

    const dx = arbor.x - candidate.target.arbor.x;
    const dy = arbor.y - candidate.target.arbor.y;
    const angle = Math.atan2(dy, dx) || 0;
    arbor.x = clamp(candidate.target.arbor.x + Math.cos(angle) * candidate.targetDistance, 0, state.plate.width);
    arbor.y = clamp(candidate.target.arbor.y + Math.sin(angle) * candidate.targetDistance, 0, state.plate.height);

    return {
      movingComponentId: moving.comp.id,
      targetComponentId: candidate.target.comp.id,
      label: `${moving.comp.name} to ${candidate.target.arbor.name}/${candidate.target.comp.name}`,
    };
  }

  function findAdjacentGearCandidate(moving) {
    const candidates = [];
    for (const targetArbor of state.arbors) {
      if (targetArbor.id === moving.arbor.id) continue;
      for (const targetComp of targetArbor.components) {
        const targetDistance = pitchRadius(moving.comp) + pitchRadius(targetComp);
        if (!Number.isFinite(targetDistance) || targetDistance <= 0) continue;
        const centerDistance = distance(moving.arbor, targetArbor);
        const searchReach = Math.max(targetDistance * 2.2, targetDistance + 8, 10);
        if (centerDistance > searchReach) continue;
        const moduleMismatch = Math.abs(Number(moving.comp.module) - Number(targetComp.module)) > 0.0001;
        const layerMismatch = String(moving.comp.layer) !== String(targetComp.layer);
        const score = Math.abs(centerDistance - targetDistance)
          + (moduleMismatch ? 1.5 : 0)
          + (layerMismatch ? 2.5 : 0)
          + centerDistance * 0.015;
        candidates.push({
          target: { arbor: targetArbor, comp: targetComp },
          targetDistance,
          score,
        });
      }
    }
    candidates.sort((a, b) => a.score - b.score);
    return candidates[0] || null;
  }

  function largestComponent(arbor) {
    return [...arbor.components].sort((a, b) => outerRadius(b) - outerRadius(a))[0] || null;
  }

  function setTool(tool) {
    state.tool = tool;
    state.meshFirst = null;
    state.measureFirst = null;
    state.shiftSnapTarget = null;
    state.sideHover = null;
    state.sideHoverHits = [];
    clearSideCycle();
    dom.tools.forEach((button) => button.classList.toggle('active', button.dataset.tool === tool));
    const messages = {
      select: state.viewMode === 'side3d'
        ? `Select mode: click a gear cylinder, then drag in ${state.sideDragMode === 'depth' ? 'Depth mode; hold Shift to snap tangent' : 'Layer mode'}.`
        : 'Select mode: click a gear component, then drag its arbor. Hold Shift to snap to a nearby gear.',
      wheel: state.viewMode === 'side3d'
        ? state.sideDragMode === 'depth'
          ? 'Add wheel mode: click a depth position on the selected layer to place a wheel.'
          : 'Add wheel mode: click a 3D layer plane to place a wheel on that layer.'
        : 'Add wheel mode: click the plate to place a single wheel.',
      pinion: state.viewMode === 'side3d'
        ? state.sideDragMode === 'depth'
          ? 'Add pinion mode: click a depth position on the selected layer to place a pinion.'
          : 'Add pinion mode: click a 3D layer plane to place a pinion on that layer.'
        : 'Add pinion mode: click the plate to place a single pinion.',
      compound: state.viewMode === 'side3d'
        ? state.sideDragMode === 'depth'
          ? 'Add compound mode: click a depth position; the compound starts on the selected layer.'
          : 'Add compound mode: click a 3D layer plane to place a coaxial wheel and pinion across adjacent layers.'
        : 'Add compound mode: click the plate to place a coaxial wheel and pinion.',
      mesh: 'Mesh mode: click two gear components that should mate.',
      measure: 'Measure mode: click two arbors to measure center distance.',
    };
    setStatus(messages[tool] || 'Ready.');
    updateSideHudOverlay();
    draw();
  }

  function setViewMode(viewMode) {
    state.viewMode = viewMode === 'side3d' ? 'side3d' : 'top';
    state.drag = null;
    state.shiftSnapTarget = null;
    state.sideHover = null;
    state.sideHoverHits = [];
    clearSideCycle();
    dom.viewButtons.forEach((button) => button.classList.toggle('active', button.dataset.view === state.viewMode));
    dom.sideDragButtons.forEach((button) => button.classList.toggle('active', button.dataset.sideDrag === state.sideDragMode));
    setStatus(state.viewMode === 'side3d'
      ? `3D side view: ${state.sideDragMode === 'depth' ? 'Depth mode edits X and Y/depth while preserving layer.' : 'Layer mode edits X and the selected gear layer.'}`
      : 'Top down view: place, drag, mesh, and measure gears on the plate.');
    updateSideHudOverlay();
    draw();
  }

  function setSideDragMode(mode) {
    state.sideDragMode = mode === 'depth' ? 'depth' : 'layer';
    state.sideHover = null;
    state.sideHoverHits = [];
    state.drag = null;
    clearSideCycle();
    dom.sideDragButtons.forEach((button) => button.classList.toggle('active', button.dataset.sideDrag === state.sideDragMode));
    setStatus(state.sideDragMode === 'depth'
      ? '3D Depth mode: drag sideways for X and up/down for movement depth/Y; hold Shift to snap tangent.'
      : '3D Layer mode: drag sideways for X and up/down between layers; depth/Y stays fixed.');
    updateSideHudOverlay();
    draw();
  }

  function computeAnalysis() {
    const rpmByArbor = {};
    const conflicts = [];
    const drive = findArbor(state.driveArborId) || state.arbors[0] || null;
    if (drive) {
      rpmByArbor[drive.id] = Number(state.driveRpm) || 0;
      const queue = [drive.id];
      while (queue.length) {
        const currentArborId = queue.shift();
        const currentRpm = rpmByArbor[currentArborId];
        for (const mesh of state.meshes) {
          const a = findComponent(mesh.a);
          const b = findComponent(mesh.b);
          if (!a || !b) continue;
          let nextId = null;
          let nextRpm = null;
          if (a.arbor.id === currentArborId && b.arbor.id !== currentArborId) {
            nextId = b.arbor.id;
            nextRpm = -currentRpm * Number(a.comp.teeth) / Number(b.comp.teeth);
          } else if (b.arbor.id === currentArborId && a.arbor.id !== currentArborId) {
            nextId = a.arbor.id;
            nextRpm = -currentRpm * Number(b.comp.teeth) / Number(a.comp.teeth);
          }
          if (nextId) {
            if (rpmByArbor[nextId] === undefined) {
              rpmByArbor[nextId] = nextRpm;
              queue.push(nextId);
            } else if (Math.abs(rpmByArbor[nextId] - nextRpm) > 0.001) {
              conflicts.push({ arborId: nextId, expected: nextRpm, actual: rpmByArbor[nextId] });
            }
          }
        }
      }
    }

    const meshHealth = [];
    for (const mesh of state.meshes) {
      const a = findComponent(mesh.a);
      const b = findComponent(mesh.b);
      if (!a || !b) continue;
      const target = pitchRadius(a.comp) + pitchRadius(b.comp);
      const actual = distance(a.arbor, b.arbor);
      const error = actual - target;
      const moduleMismatch = Math.abs(Number(a.comp.module) - Number(b.comp.module)) > 0.0001;
      const layerMismatch = String(a.comp.layer) !== String(b.comp.layer);
      meshHealth.push({ id: mesh.id, a, b, target, actual, error, moduleMismatch, layerMismatch });
    }

    const collisions = [];
    const components = [];
    for (const arbor of state.arbors) {
      for (const comp of arbor.components) components.push({ arbor, comp });
    }
    for (let i = 0; i < components.length; i++) {
      for (let j = i + 1; j < components.length; j++) {
        const a = components[i];
        const b = components[j];
        if (a.arbor.id === b.arbor.id) continue;
        if (String(a.comp.layer) !== String(b.comp.layer)) continue;
        const isMeshed = state.meshes.some((m) => (m.a === a.comp.id && m.b === b.comp.id) || (m.a === b.comp.id && m.b === a.comp.id));
        const actual = distance(a.arbor, b.arbor);
        const pitchOverlap = pitchRadius(a.comp) + pitchRadius(b.comp) - actual;
        if (!isMeshed && pitchOverlap > state.meshTolerance) {
          collisions.push({ a, b, overlap: pitchOverlap });
        }
      }
    }
    return { rpmByArbor, conflicts, meshHealth, collisions, drive };
  }

  function updateAnalysis() {
    const analysis = computeAnalysis();
    const selected = getSelected();
    const driveName = analysis.drive ? analysis.drive.name : 'No drive';
    const selectedRpm = selected.arbor ? analysis.rpmByArbor[selected.arbor.id] : null;
    const ratio = Number.isFinite(selectedRpm) && Number(state.driveRpm) !== 0 ? selectedRpm / Number(state.driveRpm) : null;

    const meshRows = analysis.meshHealth.map((m) => {
      const ok = Math.abs(m.error) <= state.meshTolerance && !m.moduleMismatch;
      const cls = ok ? 'good' : m.error < -state.meshTolerance ? 'bad' : 'warn';
      const label = ok ? 'OK' : m.error < -state.meshTolerance ? 'Too close' : 'Gap';
      const extras = [m.moduleMismatch ? 'module mismatch' : '', m.layerMismatch ? 'layer mismatch' : ''].filter(Boolean).join(', ');
      return `<tr>
        <td>${m.a.arbor.name}<br><span class="badge">${m.a.comp.name} ${m.a.comp.teeth}T</span></td>
        <td>${m.b.arbor.name}<br><span class="badge">${m.b.comp.name} ${m.b.comp.teeth}T</span></td>
        <td>${cleanNumber(m.actual, 3)} / ${cleanNumber(m.target, 3)} mm<br><span class="badge ${cls}">${label}</span> ${extras ? `<span class="badge warn">${extras}</span>` : ''}</td>
      </tr>`;
    }).join('');

    const arborRows = state.arbors.map((arbor) => {
      const rpm = analysis.rpmByArbor[arbor.id];
      const selectedClass = arbor.id === state.selectedArborId ? 'good' : '';
      return `<tr>
        <td>${arbor.name}</td>
        <td>${arbor.components.map((c) => `${c.name} ${c.teeth}T`).join('<br>')}</td>
        <td><span class="badge ${selectedClass}">${Number.isFinite(rpm) ? cleanNumber(rpm, 4) : 'unlinked'}</span></td>
      </tr>`;
    }).join('');

    const warningBits = [];
    if (analysis.conflicts.length) warningBits.push(`<span class="badge bad">${analysis.conflicts.length} ratio conflict${analysis.conflicts.length === 1 ? '' : 's'}</span>`);
    if (analysis.collisions.length) warningBits.push(`<span class="badge bad">${analysis.collisions.length} unmanaged overlap${analysis.collisions.length === 1 ? '' : 's'}</span>`);
    const moduleMismatchCount = analysis.meshHealth.filter((m) => m.moduleMismatch).length;
    if (moduleMismatchCount) warningBits.push(`<span class="badge warn">${moduleMismatchCount} module mismatch${moduleMismatchCount === 1 ? '' : 'es'}</span>`);

    dom.analysisPanel.innerHTML = `
      <div class="metric"><span>Drive arbor</span><b>${driveName}</b></div>
      <div class="metric"><span>Selected output ratio</span><b>${ratio === null ? '—' : cleanNumber(ratio, 5) + ':1'}</b></div>
      <p>${warningBits.length ? warningBits.join(' ') : '<span class="badge good">No obvious train errors</span>'}</p>
      <table>
        <thead><tr><th>Arbor</th><th>Components</th><th>RPM</th></tr></thead>
        <tbody>${arborRows || '<tr><td colspan="3">No arbors yet.</td></tr>'}</tbody>
      </table>
      <table>
        <thead><tr><th>From</th><th>To</th><th>Center distance</th></tr></thead>
        <tbody>${meshRows || '<tr><td colspan="3">No meshes yet.</td></tr>'}</tbody>
      </table>
    `;
  }

  function updateEditor(writeValues = true) {
    const { arbor, comp } = getSelected();
    dom.selectionEmpty.classList.toggle('hidden', Boolean(arbor && comp));
    dom.selectionEditor.classList.toggle('hidden', !Boolean(arbor && comp));
    if (!arbor || !comp) {
      dom.compatibilityPanel.innerHTML = '';
      updateSideHudOverlay(null, null);
      return;
    }

    if (writeValues) {
      dom.componentSelect.innerHTML = arbor.components.map((component) => `<option value="${component.id}">${component.name} (${component.teeth}T ${component.type})</option>`).join('');
      dom.componentSelect.value = comp.id;
    }
    dom.arborName.value = arbor.name;
    dom.arborX.value = cleanNumber(arbor.x, 3);
    dom.arborY.value = cleanNumber(arbor.y, 3);
    dom.componentTeeth.value = comp.teeth;
    dom.componentModule.value = comp.module;
    dom.componentLayer.value = String(comp.layer);
    dom.componentType.value = comp.type;
    dom.componentColor.value = comp.color;
    dom.arborLocked.checked = Boolean(arbor.locked);

    dom.componentMetrics.innerHTML = `
      <div class="metric"><span>Pitch diameter</span><b>${cleanNumber(pitchDiameter(comp), 3)} mm</b></div>
      <div class="metric"><span>Pitch radius</span><b>${cleanNumber(pitchRadius(comp), 3)} mm</b></div>
      <div class="metric"><span>Outer radius</span><b>${cleanNumber(outerRadius(comp), 3)} mm</b></div>
      <div class="metric"><span>Layer</span><b>${comp.layer}</b></div>
    `;
    renderCompatibilityPanel(arbor, comp);
    updateSideHudOverlay(arbor, comp);
  }

  function updateSideHudOverlay(arbor = getSelected().arbor, comp = getSelected().comp) {
    const visible = state.viewMode === 'side3d' && state.tool === 'select' && arbor && comp;
    dom.sideHudOverlay.classList.toggle('hidden', !visible);
    if (!visible) return;
    dom.sideHudX.textContent = `${cleanNumber(arbor.x, 2)} mm`;
    dom.sideHudY.textContent = `${cleanNumber(arbor.y, 2)} mm`;
    dom.sideHudLayer.textContent = String(componentLayer(comp));
    dom.sideHudTeeth.textContent = `${comp.teeth} teeth`;
  }

  function commitSelectedSideEdit(arbor, comp, message) {
    state.sideActiveLayer = componentLayer(comp);
    updateEditor(false);
    updateAnalysis();
    state.sideHover = { x: arbor.x, y: arbor.y, layer: componentLayer(comp) };
    state.sideHoverHits = [];
    clearSideCycle();
    draw();
    setStatus(message || `${arbor.name}/${comp.name}: x ${cleanNumber(arbor.x, 2)} mm, depth ${cleanNumber(arbor.y, 2)} mm, layer ${componentLayer(comp)}.`);
  }

  function isTextInputTarget(target) {
    if (!target) return false;
    const tag = String(target.tagName || '').toLowerCase();
    return target.isContentEditable || ['input', 'textarea', 'select'].includes(tag);
  }

  function handleSideKeyboardNudge(event) {
    if (state.viewMode !== 'side3d' || state.tool !== 'select' || state.drag) return false;
    if (isTextInputTarget(event.target)) return false;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return false;

    const { arbor, comp } = getSelected();
    if (!arbor || !comp) return false;
    if (arbor.locked) {
      setStatus(`${arbor.name} is locked.`);
      event.preventDefault();
      return true;
    }

    const baseStep = state.plate.grid > 0 ? Math.min(1, Math.max(0.25, Number(state.plate.grid))) : 0.5;
    const step = event.shiftKey ? baseStep * 5 : baseStep;
    if (event.key === 'ArrowLeft') arbor.x = clamp(arbor.x - step, 0, state.plate.width);
    if (event.key === 'ArrowRight') arbor.x = clamp(arbor.x + step, 0, state.plate.width);
    if (event.key === 'ArrowUp') {
      if (state.sideDragMode === 'depth') arbor.y = clamp(arbor.y - step, 0, state.plate.height);
      else comp.layer = clamp(componentLayer(comp) + 1, 0, 5);
    }
    if (event.key === 'ArrowDown') {
      if (state.sideDragMode === 'depth') arbor.y = clamp(arbor.y + step, 0, state.plate.height);
      else comp.layer = clamp(componentLayer(comp) - 1, 0, 5);
    }

    event.preventDefault();
    const modeText = state.sideDragMode === 'depth'
      ? `x ${cleanNumber(arbor.x, 2)} mm, depth ${cleanNumber(arbor.y, 2)} mm`
      : `x ${cleanNumber(arbor.x, 2)} mm, layer ${componentLayer(comp)}`;
    commitSelectedSideEdit(arbor, comp, `Keyboard nudge: ${arbor.name}/${comp.name} ${modeText}.`);
    return true;
  }

  function buildCompatibilitySuggestions(arbor, comp) {
    const selected = { arbor, comp };
    const meshCandidates = state.meshes
      .map((mesh) => {
        if (mesh.a !== comp.id && mesh.b !== comp.id) return null;
        const other = findComponent(mesh.a === comp.id ? mesh.b : mesh.a);
        return other ? { kind: 'Mesh', other } : null;
      })
      .filter(Boolean);

    const fallbackCandidates = [];
    if (!meshCandidates.length) {
      for (const otherArbor of state.arbors) {
        if (otherArbor.id === arbor.id) continue;
        for (const otherComp of otherArbor.components) {
          const other = { arbor: otherArbor, comp: otherComp };
          const layerMismatch = String(comp.layer) !== String(otherComp.layer);
          const moduleMismatch = Math.abs(Number(comp.module) - Number(otherComp.module)) > 0.0001;
          fallbackCandidates.push({
            kind: 'Nearby',
            other,
            score: distance(arbor, otherArbor) + (layerMismatch ? 8 : 0) + (moduleMismatch ? 2 : 0),
          });
        }
      }
      fallbackCandidates.sort((a, b) => a.score - b.score);
    }

    return [...meshCandidates, ...fallbackCandidates.slice(0, 3)]
      .map((candidate) => buildToothSuggestion(selected, candidate.kind, candidate.other))
      .filter(Boolean)
      .sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'Mesh' ? -1 : 1;
        return Math.abs(a.currentError) - Math.abs(b.currentError);
      });
  }

  function buildToothSuggestion(selected, kind, other) {
    const actual = distance(selected.arbor, other.arbor);
    const recommendedModule = Number(other.comp.module) || Number(selected.comp.module);
    const exactTeeth = (actual * 2 / recommendedModule) - Number(other.comp.teeth);
    if (!Number.isFinite(exactTeeth)) return null;

    const suggestedTeeth = clamp(Math.round(exactTeeth), 6, 180);
    const currentError = actual - (pitchRadius(selected.comp) + pitchRadius(other.comp));
    const suggestedTarget = suggestedTeeth * recommendedModule / 2 + pitchRadius(other.comp);
    const suggestedError = actual - suggestedTarget;
    const moduleMismatch = Math.abs(Number(selected.comp.module) - recommendedModule) > 0.0001;
    const layerMismatch = String(selected.comp.layer) !== String(other.comp.layer);

    return {
      kind,
      other,
      actual,
      exactTeeth,
      suggestedTeeth,
      recommendedModule,
      currentError,
      suggestedError,
      moduleMismatch,
      layerMismatch,
      canApply: exactTeeth >= 6 && exactTeeth <= 180,
    };
  }

  function renderCompatibilityPanel(arbor, comp) {
    const suggestions = buildCompatibilitySuggestions(arbor, comp);
    if (!suggestions.length) {
      dom.compatibilityPanel.innerHTML = '<div class="compatibility-empty">Add or move another gear nearby to see tooth-fit suggestions.</div>';
      return;
    }

    dom.compatibilityPanel.innerHTML = suggestions.map((suggestion) => {
      const label = `${suggestion.kind}: ${suggestion.other.arbor.name}/${suggestion.other.comp.name}`;
      const quality = Math.abs(suggestion.currentError) <= state.meshTolerance && !suggestion.moduleMismatch ? 'fit' : `${cleanNumber(suggestion.currentError, 3)} mm error`;
      const layerText = suggestion.layerMismatch ? `layer ${suggestion.other.comp.layer}` : 'same layer';
      const moduleText = suggestion.moduleMismatch ? `set module ${cleanNumber(suggestion.recommendedModule, 3)}` : 'same module';
      const detail = `${quality}; ${moduleText}; ${layerText}`;
      const buttonLabel = suggestion.moduleMismatch
        ? `${suggestion.suggestedTeeth}T M${cleanNumber(suggestion.recommendedModule, 3)}`
        : `${suggestion.suggestedTeeth}T`;
      const disabled = suggestion.canApply ? '' : 'disabled';
      return `
        <div class="compatibility-row">
          <div>
            <b>${escapeHtml(label)}</b>
            <span>${escapeHtml(detail)}</span>
          </div>
          <button type="button" class="secondary" data-teeth="${suggestion.suggestedTeeth}" data-module="${suggestion.recommendedModule}" ${disabled}>${escapeHtml(buttonLabel)}</button>
        </div>
      `;
    }).join('');
  }

  function setSelectedGearSize(teeth, moduleValue = null, source = 'Updated gear') {
    const { comp } = getSelected();
    if (!comp) return false;
    if (moduleValue !== null && Number.isFinite(moduleValue)) {
      comp.module = clamp(Number(moduleValue), 0.04, 0.5);
    }
    comp.teeth = clamp(Math.round(Number(teeth) || comp.teeth), 6, 180);
    updateEditor(false);
    updateAnalysis();
    draw();
    setStatus(`${source}: ${comp.teeth} teeth, module ${cleanNumber(Number(comp.module), 3)}.`);
    return true;
  }

  function adjustSelectedTeeth(delta) {
    const { comp } = getSelected();
    if (!comp) return setStatus('Select a gear component first.');
    setSelectedGearSize(Number(comp.teeth) + delta, null, 'Adjusted tooth count');
  }

  function fitSelectedTeethToNearest() {
    const { arbor, comp } = getSelected();
    if (!arbor || !comp) return setStatus('Select a gear component first.');
    const suggestion = buildCompatibilitySuggestions(arbor, comp).find((item) => item.canApply);
    if (!suggestion) return setStatus('No usable tooth-fit suggestion for the selected gear.');
    setSelectedGearSize(suggestion.suggestedTeeth, suggestion.recommendedModule, `Fit to ${suggestion.other.arbor.name}/${suggestion.other.comp.name}`);
  }

  function updateControls() {
    dom.plateWidth.value = state.plate.width;
    dom.plateHeight.value = state.plate.height;
    dom.gridSpacing.value = state.plate.grid;
    dom.meshTolerance.value = state.meshTolerance;
    dom.showGrid.checked = state.showGrid;
    dom.showPitch.checked = state.showPitch;
    dom.showClearance.checked = state.showClearance;
    dom.snapOnMesh.checked = state.snapOnMesh;
    dom.liveSnap.checked = state.liveSnap;
    dom.driveRpm.value = state.driveRpm;
    dom.notes.value = state.notes;
    dom.plateWidthVal.textContent = `${state.plate.width} mm`;
    dom.plateHeightVal.textContent = `${state.plate.height} mm`;
    dom.gridVal.textContent = `${state.plate.grid} mm`;
    dom.tolVal.textContent = `${state.meshTolerance} mm`;
  }

  function bindEvents() {
    window.addEventListener('resize', queueResizeCanvas);
    window.addEventListener('keydown', handleSideKeyboardNudge);
    if ('ResizeObserver' in window) {
      canvasResizeObserver = new ResizeObserver(queueResizeCanvas);
      canvasResizeObserver.observe(canvas);
      canvasResizeObserver.observe(canvas.parentElement);
    }
    canvas.addEventListener('pointerdown', onMouseDown);
    canvas.addEventListener('pointermove', onMouseMove);
    canvas.addEventListener('pointerup', onMouseUp);
    canvas.addEventListener('pointerleave', onMouseUp);

    dom.tools.forEach((button) => button.addEventListener('click', () => setTool(button.dataset.tool)));
    dom.viewButtons.forEach((button) => button.addEventListener('click', () => setViewMode(button.dataset.view)));
    dom.sideDragButtons.forEach((button) => button.addEventListener('click', () => setSideDragMode(button.dataset.sideDrag)));

    dom.plateWidth.addEventListener('input', () => { state.plate.width = Number(dom.plateWidth.value); updateControls(); draw(); });
    dom.plateHeight.addEventListener('input', () => { state.plate.height = Number(dom.plateHeight.value); updateControls(); draw(); });
    dom.gridSpacing.addEventListener('input', () => { state.plate.grid = Number(dom.gridSpacing.value); updateControls(); draw(); });
    dom.meshTolerance.addEventListener('input', () => { state.meshTolerance = Number(dom.meshTolerance.value); updateControls(); updateAnalysis(); draw(); });
    dom.showGrid.addEventListener('change', () => { state.showGrid = dom.showGrid.checked; draw(); });
    dom.showPitch.addEventListener('change', () => { state.showPitch = dom.showPitch.checked; draw(); });
    dom.showClearance.addEventListener('change', () => { state.showClearance = dom.showClearance.checked; draw(); });
    dom.snapOnMesh.addEventListener('change', () => { state.snapOnMesh = dom.snapOnMesh.checked; });
    dom.liveSnap.addEventListener('change', () => { state.liveSnap = dom.liveSnap.checked; });
    dom.driveRpm.addEventListener('input', () => { state.driveRpm = Number(dom.driveRpm.value) || 0; updateAnalysis(); draw(); });
    dom.notes.addEventListener('input', () => { state.notes = dom.notes.value; });

    dom.componentSelect.addEventListener('change', () => {
      state.selectedComponentId = dom.componentSelect.value;
      const s = getSelected();
      if (s.comp) state.sideActiveLayer = componentLayer(s.comp);
      updateEditor(false);
      updateAnalysis();
      draw();
    });
    dom.arborName.addEventListener('input', () => { const s = getSelected(); if (s.arbor) { s.arbor.name = dom.arborName.value || s.arbor.name; updateAnalysis(); draw(); } });
    dom.arborX.addEventListener('input', () => { const s = getSelected(); if (s.arbor) { s.arbor.x = clamp(Number(dom.arborX.value) || 0, 0, state.plate.width); updateEditor(false); updateAnalysis(); draw(); } });
    dom.arborY.addEventListener('input', () => { const s = getSelected(); if (s.arbor) { s.arbor.y = clamp(Number(dom.arborY.value) || 0, 0, state.plate.height); updateEditor(false); updateAnalysis(); draw(); } });
    dom.componentTeeth.addEventListener('input', () => { const s = getSelected(); if (s.comp) { s.comp.teeth = clamp(Math.round(Number(dom.componentTeeth.value) || 6), 6, 180); updateEditor(false); updateAnalysis(); draw(); } });
    dom.componentModule.addEventListener('input', () => { const s = getSelected(); if (s.comp) { s.comp.module = clamp(Number(dom.componentModule.value) || 0.04, 0.04, 0.5); updateEditor(false); updateAnalysis(); draw(); } });
    dom.btnTeethDown.addEventListener('click', () => adjustSelectedTeeth(-1));
    dom.btnTeethUp.addEventListener('click', () => adjustSelectedTeeth(1));
    dom.btnFitTeeth.addEventListener('click', fitSelectedTeethToNearest);
    dom.btnFlipLayers.addEventListener('click', flipSelectedArborLayers);
    dom.sideHudOverlay.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-side-hud-action]');
      if (!button) return;
      applySideHudAction(button.dataset.sideHudAction);
    });
    dom.compatibilityPanel.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-teeth]');
      if (!button || button.disabled) return;
      setSelectedGearSize(Number(button.dataset.teeth), Number(button.dataset.module), 'Applied compatibility suggestion');
    });
    dom.componentLayer.addEventListener('change', () => { const s = getSelected(); if (s.comp) { s.comp.layer = Number(dom.componentLayer.value); state.sideActiveLayer = componentLayer(s.comp); updateEditor(false); updateAnalysis(); draw(); } });
    dom.componentType.addEventListener('change', () => { const s = getSelected(); if (s.comp) { s.comp.type = dom.componentType.value; s.comp.name = dom.componentType.value === 'pinion' ? 'Pinion' : 'Wheel'; updateEditor(); updateAnalysis(); draw(); } });
    dom.componentColor.addEventListener('input', () => { const s = getSelected(); if (s.comp) { s.comp.color = dom.componentColor.value; draw(); } });
    dom.arborLocked.addEventListener('change', () => { const s = getSelected(); if (s.arbor) { s.arbor.locked = dom.arborLocked.checked; draw(); } });

    document.getElementById('btnAddCoaxial').addEventListener('click', addCoaxialToSelected);
    document.getElementById('btnDuplicate').addEventListener('click', duplicateSelectedArbor);
    document.getElementById('btnDeleteComponent').addEventListener('click', deleteSelectedComponent);
    document.getElementById('btnDeleteArbor').addEventListener('click', deleteSelectedArbor);
    document.getElementById('btnAutoSnap').addEventListener('click', () => {
      const { arbor } = getSelected();
      if (!arbor) return setStatus('Select an arbor first.');
      const snapped = snapArborToBestMesh(arbor.id);
      setStatus(snapped ? `Snapped ${arbor.name} to its closest mesh.` : `${arbor.name} has no meshes to snap to.`);
      updateEditor(); updateAnalysis(); draw();
    });
    document.getElementById('btnClearMeshes').addEventListener('click', () => {
      state.meshes = [];
      state.meshFirst = null;
      setStatus('Cleared all meshes.');
      updateAnalysis(); draw();
    });
    document.getElementById('btnSetDrive').addEventListener('click', () => {
      const { arbor } = getSelected();
      if (!arbor) return setStatus('Select an arbor to set it as the drive.');
      state.driveArborId = arbor.id;
      state.driveRpm = Number(dom.driveRpm.value) || 0;
      setStatus(`${arbor.name} is now the drive arbor at ${cleanNumber(state.driveRpm, 3)} rpm.`);
      updateAnalysis(); draw();
    });
    document.getElementById('btnSimulate').addEventListener('click', () => {
      state.simulate = !state.simulate;
      document.getElementById('btnSimulate').textContent = state.simulate ? 'Stop simulation' : 'Start simulation';
      setStatus(state.simulate ? 'Simulation running from the selected drive RPM.' : 'Simulation stopped.');
    });
    document.getElementById('btnReset').addEventListener('click', () => {
      if (confirm('Reset to the default watch train design? Unsaved changes will be lost.')) loadDefaultDesign();
    });
    document.getElementById('btnExportPng').addEventListener('click', exportPng);
    document.getElementById('btnCopyJson').addEventListener('click', copyJson);
    document.getElementById('btnImportJson').addEventListener('click', () => {
      dom.jsonInput.value = JSON.stringify(serialize(), null, 2);
      dom.jsonDialog.showModal();
    });
    document.getElementById('btnConfirmImport').addEventListener('click', (event) => {
      event.preventDefault();
      importJson(dom.jsonInput.value);
    });
    document.getElementById('btnSave').addEventListener('click', saveDesign);
    document.getElementById('btnLoad').addEventListener('click', loadSavedDesign);
    document.getElementById('btnDeleteSave').addEventListener('click', deleteSavedDesign);
    dom.savedDesigns.addEventListener('dblclick', loadSavedDesign);
  }

  function addCoaxialToSelected() {
    const { arbor } = getSelected();
    if (!arbor) return setStatus('Select an arbor first.');
    const newType = arbor.components.some((c) => c.type === 'pinion') ? 'wheel' : 'pinion';
    const comp = {
      id: makeId('component'),
      name: newType === 'pinion' ? 'Pinion' : 'Wheel',
      type: newType,
      teeth: newType === 'pinion' ? 10 : 60,
      module: arbor.components[0]?.module || 0.1,
      layer: Math.max(0, ...arbor.components.map((c) => Number(c.layer))) + 1,
      color: newType === 'pinion' ? '#e2e8f0' : colors[ids.component % colors.length],
      phase: 0,
    };
    arbor.components.push(comp);
    selectComponent(arbor.id, comp.id);
    setStatus(`Added coaxial ${newType} to ${arbor.name}.`);
    draw();
  }

  function flipSelectedArborLayers() {
    const { arbor } = getSelected();
    if (!arbor) return setStatus('Select an arbor with coaxial gears first.');
    if (arbor.components.length < 2) return setStatus(`${arbor.name} has no coaxial gear to flip.`);
    if (!arbor.components.some((comp) => comp.type === 'pinion')) {
      return setStatus(`${arbor.name} has no coaxial pinion to flip.`);
    }

    const layers = arbor.components.map(componentLayer);
    const minLayer = Math.min(...layers);
    const maxLayer = Math.max(...layers);

    if (minLayer === maxLayer) {
      const nextPinionLayer = minLayer < 5 ? minLayer + 1 : minLayer - 1;
      for (const comp of arbor.components) {
        if (comp.type === 'pinion') comp.layer = nextPinionLayer;
      }
    } else {
      for (const comp of arbor.components) {
        comp.layer = clamp(minLayer + maxLayer - componentLayer(comp), 0, 5);
      }
    }

    updateEditor();
    updateAnalysis();
    draw();
    setStatus(`Flipped coaxial gear layers on ${arbor.name}.`);
  }

  function duplicateSelectedArbor() {
    const { arbor } = getSelected();
    if (!arbor) return setStatus('Select an arbor first.');
    const clone = addArbor(
      clamp(arbor.x + 2, 0, state.plate.width),
      clamp(arbor.y + 2, 0, state.plate.height),
      `${arbor.name} copy`,
      arbor.components.map((c) => ({ ...c, id: undefined, name: c.name }))
    );
    setStatus(`Duplicated ${arbor.name} as ${clone.name}.`);
    draw();
  }

  function deleteSelectedComponent() {
    const { arbor, comp } = getSelected();
    if (!arbor || !comp) return;
    if (arbor.components.length === 1) return deleteSelectedArbor();
    arbor.components = arbor.components.filter((c) => c.id !== comp.id);
    state.meshes = state.meshes.filter((m) => m.a !== comp.id && m.b !== comp.id);
    selectComponent(arbor.id, arbor.components[0]?.id || null);
    setStatus(`Deleted ${comp.name} from ${arbor.name}.`);
    draw();
  }

  function deleteSelectedArbor() {
    const { arbor } = getSelected();
    if (!arbor) return;
    const componentIds = new Set(arbor.components.map((c) => c.id));
    state.arbors = state.arbors.filter((a) => a.id !== arbor.id);
    state.meshes = state.meshes.filter((m) => !componentIds.has(m.a) && !componentIds.has(m.b));
    if (state.driveArborId === arbor.id) state.driveArborId = state.arbors[0]?.id || null;
    selectComponent(state.arbors[0]?.id || null, state.arbors[0]?.components[0]?.id || null);
    setStatus(`Deleted ${arbor.name}.`);
    draw();
  }

  function serialize() {
    return {
      app: 'watch-movement-gearbox-designer',
      version: 1,
      plate: state.plate,
      arbors: state.arbors,
      meshes: state.meshes,
      driveArborId: state.driveArborId,
      driveRpm: state.driveRpm,
      notes: state.notes,
    };
  }

  function hydrate(data) {
    if (!data || !Array.isArray(data.arbors)) throw new Error('Invalid design file. Expected an arbors array.');
    state.plate = data.plate || { width: 38, height: 38, grid: 1 };
    state.arbors = data.arbors.map((arbor) => ({
      ...arbor,
      components: (arbor.components || []).map((comp) => ({ ...comp })),
    }));
    state.meshes = data.meshes || [];
    state.driveArborId = data.driveArborId || state.arbors[0]?.id || null;
    state.driveRpm = Number(data.driveRpm ?? 1);
    state.notes = data.notes || '';
    state.selectedArborId = state.arbors[0]?.id || null;
    state.selectedComponentId = state.arbors[0]?.components[0]?.id || null;
    updateCountersFromState();
    updateControls();
    updateEditor();
    updateAnalysis();
    draw();
  }

  function updateCountersFromState() {
    const highest = { arbor: 0, component: 0, mesh: 0 };
    for (const arbor of state.arbors) {
      highest.arbor = Math.max(highest.arbor, numericSuffix(arbor.id));
      for (const comp of arbor.components) highest.component = Math.max(highest.component, numericSuffix(comp.id));
    }
    for (const mesh of state.meshes) highest.mesh = Math.max(highest.mesh, numericSuffix(mesh.id));
    ids.arbor = highest.arbor + 1;
    ids.component = highest.component + 1;
    ids.mesh = highest.mesh + 1;
  }

  function numericSuffix(id) {
    const match = String(id).match(/(\d+)$/);
    return match ? Number(match[1]) : 0;
  }

  async function copyJson() {
    const text = JSON.stringify(serialize(), null, 2);
    try {
      await navigator.clipboard.writeText(text);
      setStatus('Copied design JSON to clipboard.');
    } catch (_) {
      dom.jsonInput.value = text;
      dom.jsonDialog.showModal();
      setStatus('Clipboard unavailable. JSON is shown in the import/export dialog.');
    }
  }

  function importJson(text) {
    try {
      hydrate(JSON.parse(text));
      dom.jsonDialog.close();
      setStatus('Imported design JSON.');
    } catch (error) {
      alert(error.message);
    }
  }

  function exportPng() {
    draw();
    const link = document.createElement('a');
    link.download = `watch-gearbox-${new Date().toISOString().slice(0, 10)}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    setStatus('Exported PNG snapshot.');
  }

  function storageKey(name) {
    return `watchMovementGearbox:${name}`;
  }

  function savedNames() {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith('watchMovementGearbox:'))
      .map((key) => key.replace('watchMovementGearbox:', ''))
      .sort();
  }

  function refreshSavedList() {
    const names = savedNames();
    dom.savedDesigns.innerHTML = names.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('');
  }

  function saveDesign() {
    const name = dom.designName.value.trim() || `Design ${new Date().toLocaleString()}`;
    localStorage.setItem(storageKey(name), JSON.stringify(serialize()));
    dom.designName.value = name;
    refreshSavedList();
    dom.savedDesigns.value = name;
    setStatus(`Saved design: ${name}.`);
  }

  function loadSavedDesign() {
    const name = dom.savedDesigns.value;
    if (!name) return setStatus('Choose a saved design first.');
    const raw = localStorage.getItem(storageKey(name));
    if (!raw) return setStatus('Saved design could not be found.');
    importJson(raw);
    dom.designName.value = name;
    setStatus(`Loaded design: ${name}.`);
  }

  function deleteSavedDesign() {
    const name = dom.savedDesigns.value;
    if (!name) return setStatus('Choose a saved design first.');
    localStorage.removeItem(storageKey(name));
    refreshSavedList();
    setStatus(`Deleted saved design: ${name}.`);
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char]));
  }

  function loadDefaultDesign() {
    state.arbors = [];
    state.meshes = [];
    ids.arbor = 1; ids.component = 1; ids.mesh = 1;
    state.plate = { width: 38, height: 38, grid: 1 };
    state.driveRpm = 1;
    state.notes = 'Default sample: simplified watch movement train. Barrel drives a center arbor pinion; the center wheel drives third pinion; third wheel drives fourth pinion; fourth wheel drives an escape arbor pinion. Use this as a starting point, not a manufacturable design.';

    const barrel = addArbor(9.5, 20, 'Barrel arbor', [
      { name: 'Barrel wheel', type: 'wheel', teeth: 80, module: 0.12, layer: 0, color: '#f8c471' },
    ]);
    const center = addArbor(14.9, 20, 'Center arbor', [
      { name: 'Center wheel', type: 'wheel', teeth: 72, module: 0.10, layer: 1, color: '#7dd3fc' },
      { name: 'Center pinion', type: 'pinion', teeth: 10, module: 0.12, layer: 0, color: '#e2e8f0' },
    ]);
    const third = addArbor(18.95, 17.95, 'Third arbor', [
      { name: 'Third wheel', type: 'wheel', teeth: 64, module: 0.09, layer: 2, color: '#c4b5fd' },
      { name: 'Third pinion', type: 'pinion', teeth: 10, module: 0.10, layer: 1, color: '#e2e8f0' },
    ]);
    const fourth = addArbor(21.89, 19.32, 'Fourth arbor', [
      { name: 'Fourth wheel', type: 'wheel', teeth: 60, module: 0.08, layer: 3, color: '#86efac' },
      { name: 'Fourth pinion', type: 'pinion', teeth: 8, module: 0.09, layer: 2, color: '#e2e8f0' },
    ]);
    const escape = addArbor(24.08, 17.78, 'Escape arbor', [
      { name: 'Escape wheel', type: 'wheel', teeth: 15, module: 0.08, layer: 4, color: '#fca5a5' },
      { name: 'Escape pinion', type: 'pinion', teeth: 7, module: 0.08, layer: 3, color: '#e2e8f0' },
    ]);

    state.meshes.push({ id: makeId('mesh'), a: barrel.components[0].id, b: center.components[1].id });
    state.meshes.push({ id: makeId('mesh'), a: center.components[0].id, b: third.components[1].id });
    state.meshes.push({ id: makeId('mesh'), a: third.components[0].id, b: fourth.components[1].id });
    state.meshes.push({ id: makeId('mesh'), a: fourth.components[0].id, b: escape.components[1].id });
    state.driveArborId = barrel.id;
    selectComponent(barrel.id, barrel.components[0].id);
    updateControls();
    updateAnalysis();
    setTool('select');
    setStatus('Loaded a default simplified watch train. Drag arbors, add components, or mesh your own train.');
    refreshSavedList();
    draw();
  }

  function tick(now) {
    const dt = Math.min(0.05, (now - state.lastFrame) / 1000);
    state.lastFrame = now;
    if (state.simulate) {
      state.time += dt;
      draw();
    }
    requestAnimationFrame(tick);
  }

  function init() {
    bindEvents();
    loadDefaultDesign();
    resizeCanvas();
    requestAnimationFrame(tick);
  }

  init();
})();
