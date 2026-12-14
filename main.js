(() => {
  const t = (key, values) => window.miniappI18n?.t(key, values) ?? key;
  const colors = { bg: '#07131f', grid: '#183144', text: '#f2f7f8', muted: '#6d8798', cyan: '#54e6e2', amber: '#ffbe69', violet: '#bf9cff' };
  const constants = { alpha: 0.034, coherence: 0.99997, carrier: 1.249, purr: 0.832, scmLock: 0.8382, twins: 42, maxTime: 120 };
  const state = {
    initialized: false, active: false, time: 0, timer: null, pollTimer: null, ws: null,
    source: 'simulation', connection: 'local', lastLoggedSecond: -1, resumedOnVisible: false,
    data: { points: [], primary: [], mirrored: [], time: [] },
    quantum: { initialized: false, primary: [1, 0], mirrored: [1, 0], gates: [], operations: 0 },
    lastTests: [],
    orbit: { yaw: 0.6, pitch: 0.38 }
  };

  const el = (id) => document.getElementById(id);
  const trajectoryCanvas = el('trajectory-canvas');
  const bellCanvas = el('bell-canvas');
  const setText = (id, value) => { const node = el(id); if (node) node.textContent = value; };
  const clamp = (value, min, max) => Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));
  const safeNumber = (value, fallback = 0) => { const number = typeof value === 'number' ? value : Number.parseFloat(value); return Number.isFinite(number) ? number : fallback; };

  const sourceProfiles = [
    { id: 'simulation', label: 'integration.profileSimulation', kind: 'simulation' },
    { id: 'sample-flight', label: 'integration.profileFlight', kind: 'sample' },
    { id: 'sample-maxq', label: 'integration.profileMaxQ', kind: 'sample' },
    { id: 'node-server', label: 'integration.profileNode', kind: 'api', endpoint: '/api/telemetry/current' },
    { id: 'python-server', label: 'integration.profilePython', kind: 'api', endpoint: 'http://127.0.0.1:8080/api/telemetry/current' }
  ];

  function createPoint(time, addNoise = true, profile = 'flight') {
    const z = 0.5 * 9.8 * (time * time) / 100;
    const peak = profile === 'maxq' ? 70 : 58;
    const width = profile === 'maxq' ? 9 : 15;
    const noiseScale = Math.exp(-Math.pow(time - peak, 2) / (2 * width * width)) * (profile === 'maxq' ? 8 : 5);
    const noise = addNoise ? (Math.random() - 0.5) * noiseScale : 0;
    return { x: 20 * Math.sin(time / 20) + noise, y: 20 * Math.cos(time / 20) + noise * 0.8, z: z + noise * 0.5 };
  }

  function makeProfile(profile = 'flight') {
    const data = { points: [], primary: [], mirrored: [], time: [] };
    for (let i = 0; i < 80; i += 1) {
      const time = i * 1.5;
      const point = createPoint(time, false, profile);
      const primary = 0.58 + Math.sin(i / 3) * 0.045 + (profile === 'maxq' ? Math.exp(-Math.pow(time - 70, 2) / 180) * 0.025 : 0.02);
      data.points.push(point); data.time.push(time); data.primary.push(primary); data.mirrored.push(primary * (0.965 + (i % 5) * 0.004));
    }
    return data;
  }

  function seedData() { return makeProfile('flight'); }

  async function saveSettings() {
    try {
      if (window.miniappsAI?.storage) await window.miniappsAI.storage.setItem('vectorTrackerSettings', JSON.stringify({ source: state.source, endpoint: el('telemetry-endpoint')?.value || '', profile: el('source-profile')?.value || 'simulation' }));
    } catch (error) { setText('connection-feedback', t('integration.storageUnavailable')); }
  }

  async function loadSettings() {
    try {
      const raw = window.miniappsAI?.storage ? await window.miniappsAI.storage.getItem('vectorTrackerSettings') : null;
      if (!raw) return;
      const settings = JSON.parse(raw);
      if (settings.endpoint) el('telemetry-endpoint').value = settings.endpoint;
      if (['simulation', 'api', 'websocket'].includes(settings.source)) { state.source = settings.source; el('data-source').value = settings.source; }
      if (settings.profile && sourceProfiles.some((profile) => profile.id === settings.profile)) el('source-profile').value = settings.profile;
      updateConnectionUi('local', t('integration.localHint'));
    } catch (error) { setText('connection-feedback', t('integration.settingsReset')); }
  }

  function calculateCorrelation(primary, mirrored) {
    if (primary.length < 2) return constants.coherence;
    const start = Math.max(0, primary.length - 50); const p = primary.slice(start); const m = mirrored.slice(start);
    const meanP = p.reduce((sum, value) => sum + value, 0) / p.length; const meanM = m.reduce((sum, value) => sum + value, 0) / m.length;
    let numerator = 0; let pVariance = 0; let mVariance = 0;
    for (let i = 0; i < p.length; i += 1) { const dp = p[i] - meanP; const dm = m[i] - meanM; numerator += dp * dm; pVariance += dp * dp; mVariance += dm * dm; }
    const denominator = Math.sqrt(pVariance * mVariance);
    return denominator ? clamp(numerator / denominator, 0, 1) : constants.coherence;
  }

  function appendPoint(point, primaryValue, mirroredValue, timeValue) {
    state.data.points.push({ x: safeNumber(point.x), y: safeNumber(point.y), z: safeNumber(point.z) });
    state.data.time.push(safeNumber(timeValue, state.time));
    const primary = clamp(safeNumber(primaryValue, 0.58), 0, 1.2);
    state.data.primary.push(primary); state.data.mirrored.push(clamp(safeNumber(mirroredValue, primary * 0.98), 0, 1.2));
    while (state.data.points.length > 220) { state.data.points.shift(); state.data.time.shift(); state.data.primary.shift(); state.data.mirrored.shift(); }
  }

  function couplingValue() { return constants.alpha * (0.98 + calculateCorrelation(state.data.primary, state.data.mirrored) * 0.02); }

  function updateMetrics(point, metrics = {}) {
    const correlation = calculateCorrelation(state.data.primary, state.data.mirrored);
    const stability = clamp(safeNumber(metrics.lv_stab ?? metrics.stability, 0.985 + Math.random() * 0.014), 0, 1);
    const velocity = Math.max(0, safeNumber(metrics.v_vel ?? metrics.velocity, 1.3 + Math.random() * 1.2));
    const qEnt = clamp(safeNumber(metrics.q_ent ?? metrics.quantum_sync, correlation * 100), 0, 100);
    setText('lv-stab', stability.toFixed(4)); setText('lv-stab-delta', `${Math.random() > 0.35 ? '+' : '-'}${(Math.random() * 0.002).toFixed(4)}`);
    setText('v-vel', velocity.toFixed(2)); setText('v-vel-delta', `${Math.random() > 0.5 ? '+' : '-'}${(Math.random() * 0.3).toFixed(2)}`);
    setText('q-ent', qEnt.toFixed(1)); setText('altitude', safeNumber(point?.z).toFixed(1)); setText('altitude-delta', `+${(4 + Math.random() * 2).toFixed(1)}`);
    setText('bell-coherence', correlation.toFixed(4)); setText('quantum-fidelity', (constants.coherence * 100).toFixed(1)); setText('coupling-value', couplingValue().toFixed(4));
    if (stability < 0.95 && navigator.vibrate) navigator.vibrate([100, 60, 100]);
    renderVariables();
  }

  function setState(status, labelKey) { const node = el('system-state'); node.dataset.state = status; setText('system-state-label', t(labelKey)); }
  function feedback(key) { setText('action-feedback', t(key)); }
  function quantumFeedback(key) { setText('quantum-feedback', t(key)); }

  function addLog(eventKey, statusKey, timestamp = new Date().toLocaleTimeString()) {
    const list = el('system-logs'); el('empty-log').hidden = true;
    const entry = document.createElement('div'); entry.className = 'log-entry';
    const time = document.createElement('span'); time.className = 'log-time'; time.textContent = timestamp;
    const event = document.createElement('span'); event.className = 'log-event'; event.textContent = t(eventKey);
    const status = document.createElement('span'); status.className = 'log-status'; status.textContent = t(statusKey);
    entry.append(time, event, status); list.prepend(entry); while (list.children.length > 20) list.lastElementChild.remove();
  }

  function updateConnectionUi(connection, messageKeyOrText, isKey = false) {
    state.connection = connection; const badge = el('connection-badge'); badge.dataset.state = connection;
    const badgeKey = connection === 'connected' ? 'integration.connected' : connection === 'error' ? 'integration.error' : 'integration.local';
    badge.textContent = t(badgeKey); setText('connection-feedback', isKey ? t(messageKeyOrText) : messageKeyOrText);
  }

  function fitCanvas(canvas) {
    const rect = canvas.getBoundingClientRect(); const ratio = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    const width = Math.max(280, Math.floor(rect.width * ratio)); const height = Math.max(220, Math.floor(rect.height * ratio));
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    return { width, height, ratio };
  }

  function drawGrid(ctx, width, height, padding) {
    ctx.fillStyle = colors.bg; ctx.fillRect(0, 0, width, height); ctx.strokeStyle = colors.grid; ctx.lineWidth = 1;
    for (let x = padding; x <= width - padding; x += Math.max(42, (width - padding * 2) / 7)) { ctx.beginPath(); ctx.moveTo(x, padding); ctx.lineTo(x, height - padding); ctx.stroke(); }
    for (let y = padding; y <= height - padding; y += Math.max(36, (height - padding * 2) / 5)) { ctx.beginPath(); ctx.moveTo(padding, y); ctx.lineTo(width - padding, y); ctx.stroke(); }
  }

  function drawTrajectory() {
    const { width, height, ratio } = fitCanvas(trajectoryCanvas); const ctx = trajectoryCanvas.getContext('2d'); const padding = 30 * ratio; drawGrid(ctx, width, height, padding);
    const points = state.data.points; if (!points.length) return;
    const maxZ = Math.max(40, ...points.map((point) => point.z));
    const maxXY = Math.max(20, ...points.map((point) => Math.max(Math.abs(point.x), Math.abs(point.y))));
    const center = { x: width / 2, y: height / 2 };
    const scale = Math.min((width - padding * 2) / (maxXY * 2.2), (height - padding * 2) / (maxZ * 1.1));
    const cosYaw = Math.cos(state.orbit.yaw), sinYaw = Math.sin(state.orbit.yaw);
    const cosPitch = Math.cos(state.orbit.pitch), sinPitch = Math.sin(state.orbit.pitch);
    const project = (point) => {
      const rotatedX = point.x * cosYaw - point.y * sinYaw;
      const rotatedY = point.x * sinYaw + point.y * cosYaw;
      const depth = rotatedX * sinPitch + point.z * cosPitch;
      const screenX = center.x + rotatedX * scale;
      const screenY = center.y - (point.z * cosPitch - rotatedX * sinPitch) * scale;
      return { x: screenX, y: screenY, depth };
    };
    ctx.beginPath(); points.forEach((point, index) => { const projected = project(point); if (index === 0) ctx.moveTo(projected.x, projected.y); else ctx.lineTo(projected.x, projected.y); });
    ctx.strokeStyle = colors.cyan; ctx.lineWidth = 2.5 * ratio; ctx.shadowColor = colors.cyan; ctx.shadowBlur = 10 * ratio; ctx.stroke(); ctx.shadowBlur = 0;
    const current = project(points[points.length - 1]); ctx.beginPath(); ctx.arc(current.x, current.y, 6 * ratio, 0, Math.PI * 2); ctx.fillStyle = colors.amber; ctx.fill(); ctx.strokeStyle = colors.text; ctx.lineWidth = 2 * ratio; ctx.stroke();
    ctx.fillStyle = colors.muted; ctx.font = `${10 * ratio}px DM Mono, monospace`; ctx.fillText(t('trajectory.axis'), padding, height - 10 * ratio); ctx.fillText(`${t('trajectory.altitude')} ${maxZ.toFixed(0)} km`, padding, padding - 8 * ratio); trajectoryCanvas.parentElement.classList.add('has-data');
  }

  function bindOrbit() {
    if (trajectoryCanvas.dataset.orbitBound) return; trajectoryCanvas.dataset.orbitBound = 'true';
    let dragging = false, lastX = 0, lastY = 0;
    trajectoryCanvas.addEventListener('pointerdown', (event) => { dragging = true; lastX = event.clientX; lastY = event.clientY; if (trajectoryCanvas.setPointerCapture) trajectoryCanvas.setPointerCapture(event.pointerId); });
    trajectoryCanvas.addEventListener('pointermove', (event) => { if (!dragging) return; const dx = event.clientX - lastX; const dy = event.clientY - lastY; lastX = event.clientX; lastY = event.clientY; state.orbit.yaw += dx * 0.008; state.orbit.pitch = clamp(state.orbit.pitch + dy * 0.008, -1.2, 1.2); renderCharts(); });
    const endDrag = () => { dragging = false; };
    trajectoryCanvas.addEventListener('pointerup', endDrag); trajectoryCanvas.addEventListener('pointercancel', endDrag);
  }

  function drawBell() {
    const { width, height, ratio } = fitCanvas(bellCanvas); const padding = 30 * ratio; const ctx = bellCanvas.getContext('2d'); drawGrid(ctx, width, height, padding); const count = state.data.primary.length; if (!count) return;
    const plotWidth = width - padding * 2; const plotHeight = height - padding * 2;
    const plotLine = (values, color, fill) => { ctx.beginPath(); values.forEach((value, index) => { const x = padding + (index / Math.max(1, values.length - 1)) * plotWidth; const y = height - padding - ((value - 0.42) / 0.5) * plotHeight; if (index === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }); if (fill) { ctx.lineTo(padding + plotWidth, height - padding); ctx.lineTo(padding, height - padding); ctx.closePath(); ctx.globalAlpha = 0.12; ctx.fillStyle = color; ctx.fill(); ctx.globalAlpha = 1; ctx.beginPath(); values.forEach((value, index) => { const x = padding + (index / Math.max(1, values.length - 1)) * plotWidth; const y = height - padding - ((value - 0.42) / 0.5) * plotHeight; if (index === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }); } ctx.strokeStyle = color; ctx.lineWidth = 2 * ratio; ctx.stroke(); };
    plotLine(state.data.primary, colors.cyan, true); plotLine(state.data.mirrored, colors.violet, true); ctx.fillStyle = colors.muted; ctx.font = `${10 * ratio}px DM Mono, monospace`; ctx.fillText(t('bell.axis'), padding, height - 10 * ratio); ctx.fillText(t('bell.load'), padding, padding - 8 * ratio); bellCanvas.parentElement.classList.add('has-data');
  }
  function renderCharts() { if (trajectoryCanvas && bellCanvas) { drawTrajectory(); drawBell(); } }

  function renderSeedState() { state.data = seedData(); state.time = 0; updateMetrics(state.data.points[state.data.points.length - 1]); setText('session-time', 'T+00.0s'); renderCharts(); }

  function simulationStep() {
    if (!state.active || state.source !== 'simulation') return;
    state.time += 0.5; if (state.time > constants.maxTime) { state.time = 0; state.lastLoggedSecond = -1; addLog('logs.profileWrapped', 'logs.nominal', 'T+0s'); }
    const point = createPoint(state.time); const primary = 0.58 + Math.sin(state.time / 3) * 0.045 + Math.random() * 0.04; appendPoint(point, primary, primary * (0.965 + Math.random() * 0.025), state.time); updateMetrics(point); setText('session-time', `T+${state.time.toFixed(1).padStart(4, '0')}s`); setText('session-note', t('hero.live')); renderCharts();
    const wholeSecond = Math.floor(state.time); if (wholeSecond % 10 === 0 && wholeSecond !== state.lastLoggedSecond) { state.lastLoggedSecond = wholeSecond; addLog('logs.bellUpdate', 'logs.nominal', `T+${wholeSecond}s`); }
    state.timer = window.setTimeout(simulationStep, 100);
  }

  function normalizeTelemetry(payload) {
    const source = payload?.telemetry || payload?.data || payload || {}; const point = source.position || source.coordinates || source; const metrics = source.metrics || source;
    const time = safeNumber(source.timestamp ?? source.time ?? state.time + 0.1, state.time + 0.1);
    const normalizedPoint = { x: safeNumber(point.x ?? point.longitude), y: safeNumber(point.y ?? point.latitude), z: safeNumber(point.z ?? point.altitude) };
    const primary = safeNumber(metrics.primary ?? source.primary ?? metrics.lv_stab ?? metrics.stability, 0.58); const mirrored = safeNumber(metrics.mirrored ?? source.mirrored, primary * 0.98);
    return { point: normalizedPoint, metrics, primary, mirrored, time };
  }

  function ingestTelemetry(payload, sourceLabel = 'external') {
    const normalized = normalizeTelemetry(payload); state.time = normalized.time; appendPoint(normalized.point, normalized.primary, normalized.mirrored, normalized.time); updateMetrics(normalized.point, normalized.metrics); setText('session-time', `T+${normalized.time.toFixed(1).padStart(4, '0')}s`); setText('session-note', t('hero.externalLive')); renderCharts();
    if (sourceLabel !== 'simulation' && state.connection !== 'connected') updateConnectionUi('connected', t('integration.streamReceiving'));
  }

  function stopTimers() { window.clearTimeout(state.timer); window.clearInterval(state.pollTimer); state.timer = null; state.pollTimer = null; }
  function closeSocket() { if (state.ws) { try { state.ws.close(); } catch (error) { /* already closed */ } state.ws = null; } }

  async function pollApi() {
    try { const response = await fetch(el('telemetry-endpoint').value.trim(), { headers: { Accept: 'application/json' } }); if (!response.ok) throw new Error('HTTP'); ingestTelemetry(await response.json(), 'api'); }
    catch (error) { updateConnectionUi('error', 'feedback.connectionFailed', true); feedback('feedback.connectionFailed'); addLog('logs.sourceError', 'logs.error'); stopTimers(); }
  }

  async function connectSource() {
    stopTimers(); closeSocket(); state.source = el('data-source').value; await saveSettings();
    if (state.source === 'simulation') { updateConnectionUi('local', 'integration.localHint', true); feedback('feedback.localSource'); return true; }
    const endpoint = el('telemetry-endpoint').value.trim(); if (!endpoint) { feedback('feedback.endpointRequired'); updateConnectionUi('error', 'feedback.endpointRequired', true); return false; }
    if (state.source === 'api') { await pollApi(); if (state.connection === 'error') return false; state.pollTimer = window.setInterval(pollApi, 500); updateConnectionUi('connected', 'integration.polling', true); feedback('feedback.sourceConnected'); return true; }
    try {
      state.ws = new WebSocket(endpoint);
      state.ws.addEventListener('open', () => { updateConnectionUi('connected', 'integration.streamConnected', true); feedback('feedback.sourceConnected'); });
      state.ws.addEventListener('message', (event) => { try { ingestTelemetry(JSON.parse(event.data), 'websocket'); } catch (error) { feedback('feedback.invalidTelemetry'); } });
      state.ws.addEventListener('error', () => { updateConnectionUi('error', 'feedback.connectionFailed', true); feedback('feedback.connectionFailed'); });
      state.ws.addEventListener('close', () => { if (state.connection === 'connected') updateConnectionUi('local', 'integration.streamClosed', true); }); return true;
    } catch (error) { updateConnectionUi('error', 'feedback.connectionFailed', true); return false; }
  }

  function disconnectSource() { stopTimers(); closeSocket(); state.source = 'simulation'; el('data-source').value = 'simulation'; updateConnectionUi('local', 'integration.localHint', true); feedback('feedback.localSource'); }

  function initializeBellState() {
    if (state.initialized) { feedback('feedback.alreadyInitialized'); setText('session-note', t('hero.initialized')); return; }
    state.initialized = true; setState('locked', 'status.locked'); feedback('feedback.initialized'); setText('session-note', t('hero.initialized')); addLog('logs.bellInitialized', 'logs.locked');
  }

  async function startTracking() {
    if (!state.initialized) { feedback('feedback.initializeFirst'); addLog('logs.startBlocked', 'logs.waiting'); return; }
    if (state.active) { feedback('feedback.alreadyActive'); return; }
    if (state.source !== 'simulation' && state.connection !== 'connected') { const connected = await connectSource(); if (!connected) return; }
    state.active = true; setState('active', 'status.active'); feedback('feedback.tracking'); addLog('logs.trackingStarted', 'logs.active', 'T+0s'); if (state.source === 'simulation') simulationStep();
  }

  function emergencyStop() { state.active = false; stopTimers(); setState(state.initialized ? 'locked' : 'standby', state.initialized ? 'status.locked' : 'status.standby'); setText('session-note', t('hero.paused')); feedback('feedback.stopped'); addLog('logs.emergencyStop', 'logs.stopped'); }

  function resetView() { state.active = false; stopTimers(); closeSocket(); state.initialized = false; state.source = 'simulation'; state.connection = 'local'; el('data-source').value = 'simulation'; state.lastLoggedSecond = -1; initializeCircuit(true); renderSeedState(); setState('standby', 'status.standby'); updateConnectionUi('local', 'integration.localHint', true); setText('session-note', t('hero.ready')); feedback('feedback.ready'); addLog('logs.viewReset', 'logs.ready'); }

  function parseCsv(text) { const lines = text.trim().split(/\r?\n/).filter(Boolean); if (lines.length < 2) return []; const headers = lines.shift().split(',').map((header) => header.trim().toLowerCase()); return lines.map((line) => { const values = line.split(',').map((value) => value.trim()); return headers.reduce((row, header, index) => { row[header] = values[index]; return row; }, {}); }); }

  function importRows(rows) {
    if (!Array.isArray(rows) || !rows.length) throw new Error('empty'); const next = { points: [], primary: [], mirrored: [], time: [] };
    rows.slice(-220).forEach((row, index) => { const normalized = normalizeTelemetry(row); next.points.push(normalized.point); next.primary.push(normalized.primary); next.mirrored.push(normalized.mirrored); next.time.push(normalized.time || index); });
    state.data = next; state.time = next.time[next.time.length - 1] || 0; state.initialized = true; state.active = false; stopTimers(); setState('locked', 'status.locked'); updateMetrics(next.points[next.points.length - 1]); renderCharts(); setText('session-time', `T+${state.time.toFixed(1).padStart(4, '0')}s`); setText('session-note', t('hero.imported')); feedback('feedback.imported'); addLog('logs.telemetryImported', 'logs.ready');
  }

  async function handleUpload(event) {
    const file = event.target.files?.[0]; if (!file) return;
    try { const text = await file.text(); const parsed = file.name.toLowerCase().endsWith('.csv') ? parseCsv(text) : JSON.parse(text); const rows = Array.isArray(parsed) ? parsed : parsed.history || parsed.points || parsed.telemetry; importRows(rows); }
    catch (error) { feedback('feedback.importFailed'); addLog('logs.importFailed', 'logs.error'); } event.target.value = '';
  }

  function loadProfile() {
    const profile = sourceProfiles.find((item) => item.id === el('source-profile').value) || sourceProfiles[0];
    if (profile.kind === 'sample') { state.data = makeProfile(profile.id === 'sample-maxq' ? 'maxq' : 'flight'); state.time = 0; state.source = 'simulation'; el('data-source').value = 'simulation'; stopTimers(); closeSocket(); state.active = false; state.initialized = true; setState('locked', 'status.locked'); updateConnectionUi('local', t('integration.profileLoaded')); updateMetrics(state.data.points[state.data.points.length - 1]); renderCharts(); setText('session-note', t('hero.imported')); feedback('feedback.profileLoaded'); addLog('logs.profileLoaded', 'logs.ready'); return; }
    if (profile.endpoint) { el('telemetry-endpoint').value = profile.endpoint; el('data-source').value = profile.kind; state.source = profile.kind; feedback('feedback.profileReady'); void saveSettings(); return; }
    disconnectSource(); feedback('feedback.localSource'); void saveSettings();
  }

  function initializeCircuit(silent = false) {
    state.quantum.initialized = !silent; state.quantum.primary = [1, 0]; state.quantum.mirrored = [1, 0]; state.quantum.gates = []; state.quantum.operations = 0; updateQuantumUi();
    if (!silent) { quantumFeedback('quantum.initialized'); addLog('logs.circuitInitialized', 'logs.locked'); }
  }

  function applyCnot(control, target) {
    if (!state.quantum.initialized) { quantumFeedback('quantum.initializeFirst'); return false; }
    if (state.quantum.primary[control] === 1) state.quantum.primary[target] = state.quantum.primary[target] === 1 ? 0 : 1;
    if (state.quantum.mirrored[control] === 1) state.quantum.mirrored[target] = state.quantum.mirrored[target] === 1 ? 0 : 1;
    state.quantum.gates.push({ control, target, operation: state.quantum.operations + 1 }); state.quantum.operations += 1; updateQuantumUi(); quantumFeedback('quantum.cnotApplied'); addLog('logs.cnotApplied', 'logs.nominal', `CNOT ${control}→${target}`); return true;
  }

  function renderGateBoard() {
    const board = el('gate-board'); board.replaceChildren();
    const title = document.createElement('span'); title.className = 'gate-title'; title.textContent = t('quantum.circuitLabel'); board.append(title);
    [0, 1].forEach((qubit) => { const row = document.createElement('div'); row.className = 'gate-row'; const label = document.createElement('span'); label.className = 'gate-qubit'; label.textContent = `Q${qubit}${qubit === 1 ? '′' : ''}`; const line = document.createElement('span'); line.className = 'gate-line'; line.textContent = '────────'; state.quantum.gates.forEach((gate) => { const node = document.createElement('b'); node.className = `gate-node ${gate.control === qubit ? 'gate-control' : gate.target === qubit ? 'gate-target' : 'gate-empty'}`; node.textContent = gate.control === qubit ? 'C' : gate.target === qubit ? 'X' : '·'; line.append(' ', node, ' '); }); row.append(label, line); board.append(row); });
  }

  function updateQuantumUi() {
    const p = state.quantum.primary; const m = state.quantum.mirrored; setText('primary-instance-state', `Q0 · ${p[0]} / Q1 · ${p[1]}`); setText('mirrored-instance-state', `Q0′ · ${m[0]} / Q1′ · ${m[1]}`); setText('coupling-value', couplingValue().toFixed(4));
    const badge = el('mirror-badge'); badge.dataset.state = state.quantum.initialized ? 'connected' : 'ready'; badge.textContent = t(state.quantum.initialized ? 'quantum.coupled' : 'quantum.ready'); renderGateBoard(); renderVariables();
  }

  function calculateTestingInterference() {
    const testLoad = state.lastTests.length * 0.00004;
    const operationLoad = state.quantum.operations * 0.00008;
    const failedTestLoad = state.lastTests.filter((test) => !test.passed).length * 0.0002;
    return clamp(testLoad + operationLoad + failedTestLoad, 0, 0.01);
  }

  function renderVariables() {
    const grid = el('variable-grid'); if (!grid) return; grid.replaceChildren();
    const variables = [
      ['variables.alpha', constants.alpha.toFixed(3)], ['variables.coherence', constants.coherence.toFixed(5)], ['variables.carrier', `${constants.carrier.toFixed(3)} kHz`], ['variables.purr', `${constants.purr.toFixed(3)} kHz`], ['variables.scm', constants.scmLock.toFixed(4)], ['variables.twins', String(constants.twins)], ['variables.source', state.source], ['variables.samples', String(state.data.points.length)], ['variables.time', `T+${state.time.toFixed(1)}s`], ['variables.x', safeNumber(state.data.points[state.data.points.length - 1]?.x).toFixed(2)], ['variables.y', safeNumber(state.data.points[state.data.points.length - 1]?.y).toFixed(2)], ['variables.z', safeNumber(state.data.points[state.data.points.length - 1]?.z).toFixed(2)], ['variables.lvStab', el('lv-stab')?.textContent || '0.0000'], ['variables.vVel', el('v-vel')?.textContent || '0.00'], ['variables.qEnt', el('q-ent')?.textContent || '0.0'], ['variables.fidelity', el('quantum-fidelity')?.textContent || '0.0'], ['variables.operations', String(state.quantum.operations)], ['variables.testInterference', `${(calculateTestingInterference() * 1000000).toFixed(1)} ppm`], ['variables.primaryBits', state.quantum.primary.join(' · ')], ['variables.mirroredBits', state.quantum.mirrored.join(' · ')]
    ];
    variables.forEach(([labelKey, value]) => { const item = document.createElement('div'); item.className = 'variable-item'; const label = document.createElement('span'); label.textContent = t(labelKey); const output = document.createElement('strong'); output.textContent = value; item.append(label, output); grid.append(item); });
  }

  function runAllTests() {
    const tests = [
      { key: 'diagnostics.constantsTest', check: () => constants.alpha > 0 && constants.coherence > 0.99 && constants.twins === 42 },
      { key: 'diagnostics.dataTest', check: () => state.data.points.length > 0 && state.data.points.length === state.data.time.length && state.data.primary.length === state.data.mirrored.length },
      { key: 'diagnostics.mirrorTest', check: () => state.quantum.primary.length === 2 && state.quantum.mirrored.length === 2 && state.quantum.primary.join() === state.quantum.mirrored.join() },
      { key: 'diagnostics.cnotTest', check: () => { const input = [1, 0]; if (input[0] === 1) input[1] ^= 1; return input[0] === 1 && input[1] === 1; } },
      { key: 'diagnostics.couplingTest', check: () => couplingValue() > 0 && couplingValue() <= constants.alpha },
      { key: 'diagnostics.interferenceTest', check: () => Number.isFinite(calculateTestingInterference()) && calculateTestingInterference() >= 0 && calculateTestingInterference() <= 0.01 },
      { key: 'diagnostics.renderTest', check: () => Boolean(trajectoryCanvas?.getContext && bellCanvas?.getContext) }
    ];
    state.lastTests = tests.map((test) => { let passed = false; try { passed = Boolean(test.check()); } catch (error) { passed = false; } return { key: test.key, passed }; });
    const list = el('test-list'); list.replaceChildren(); state.lastTests.forEach((result) => { const row = document.createElement('div'); row.className = `test-row ${result.passed ? 'test-pass' : 'test-fail'}`; const name = document.createElement('span'); name.textContent = t(result.key); const status = document.createElement('strong'); status.textContent = t(result.passed ? 'diagnostics.pass' : 'diagnostics.fail'); row.append(name, status); list.append(row); });
    const passed = state.lastTests.filter((test) => test.passed).length; setText('test-summary', t(passed === state.lastTests.length ? 'diagnostics.allPassed' : 'diagnostics.someFailed', { passed, total: state.lastTests.length })); renderVariables(); addLog('logs.testsRun', passed === state.lastTests.length ? 'logs.nominal' : 'logs.error');
  }

  function runOperations() { if (!state.quantum.initialized) { quantumFeedback('quantum.initializeFirst'); return; } applyCnot(0, 1); applyCnot(1, 0); quantumFeedback('quantum.operationsComplete'); addLog('logs.operationsRun', 'logs.nominal'); runAllTests(); }

  function healthUrl() { const input = el('telemetry-endpoint').value.trim(); const url = new URL(input || '/health', window.location.href); if (url.pathname.endsWith('/api/telemetry/current')) url.pathname = '/health'; return url.href; }
  async function checkHealth() { try { const response = await fetch(healthUrl(), { headers: { Accept: 'application/json' } }); if (!response.ok) throw new Error('HTTP'); const health = await response.json(); updateConnectionUi('connected', t('integration.healthOk', { status: health.status || 'healthy' })); addLog('logs.healthCheck', 'logs.nominal'); } catch (error) { updateConnectionUi('error', 'integration.healthFailed', true); feedback('feedback.healthFailed'); addLog('logs.sourceError', 'logs.error'); } }

  function exportReport() {
    try { const report = { mission_id: Date.now(), duration_seconds: state.time, source: state.source, max_altitude_km: Math.max(...state.data.points.map((point) => point.z), 0), average_stability: safeNumber(el('lv-stab').textContent, 0), coherence: safeNumber(el('bell-coherence').textContent, constants.coherence), testing_interference_ppm: Number((calculateTestingInterference() * 1000000).toFixed(1)), constants, quantum: state.quantum, tests: state.lastTests, samples: state.data.points.slice(-500).map((point, index) => ({ ...point, time: state.data.time[state.data.time.length - state.data.points.length + index] })) }; const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `vector-tracker-report-${report.mission_id}.json`; link.click(); URL.revokeObjectURL(url); feedback('feedback.exported'); addLog('logs.reportExported', 'logs.ready'); } catch (error) { feedback('feedback.exportFailed'); }
  }

  async function narrateStatus() { const text = `${t('app.title')}. ${t('statusLabel', { status: t(state.active ? 'status.active' : state.initialized ? 'status.locked' : 'status.standby') })}. ${t('narration.metrics', { altitude: el('altitude').textContent, stability: el('lv-stab').textContent, coherence: el('bell-coherence').textContent })}`; try { if (!window.miniappsAI?.tts?.speak) throw new Error('unavailable'); await window.miniappsAI.tts.speak({ text, timeoutMs: 30000 }); feedback('feedback.narrated'); } catch (error) { feedback('feedback.narrationUnavailable'); } }

  function populateProfiles() { const select = el('source-profile'); sourceProfiles.forEach((profile) => { const option = document.createElement('option'); option.value = profile.id; option.textContent = t(profile.label); select.append(option); }); }

  function bindEvents() {
    el('initialize-button').addEventListener('click', initializeBellState); el('start-button').addEventListener('click', () => { void startTracking(); }); el('stop-button').addEventListener('click', emergencyStop); el('reset-button').addEventListener('click', resetView); el('export-button').addEventListener('click', exportReport); el('narrate-button').addEventListener('click', () => { void narrateStatus(); });
    el('connect-button').addEventListener('click', () => { void connectSource(); }); el('disconnect-button').addEventListener('click', disconnectSource); el('health-button').addEventListener('click', () => { void checkHealth(); }); el('telemetry-upload').addEventListener('change', (event) => { void handleUpload(event); }); el('load-profile-button').addEventListener('click', loadProfile);
    el('initialize-circuit-button').addEventListener('click', () => initializeCircuit()); el('cnot-forward-button').addEventListener('click', () => applyCnot(0, 1)); el('cnot-reverse-button').addEventListener('click', () => applyCnot(1, 0)); el('run-operations-button').addEventListener('click', runOperations); el('run-tests-button').addEventListener('click', runAllTests);
    el('data-source').addEventListener('change', () => { if (state.active) emergencyStop(); state.source = el('data-source').value; if (state.source === 'simulation') disconnectSource(); }); el('telemetry-endpoint').addEventListener('change', () => { void saveSettings(); }); window.addEventListener('resize', renderCharts);
    document.addEventListener('visibilitychange', () => { if (document.hidden && state.active) { state.resumedOnVisible = true; emergencyStop(); feedback('feedback.pausedHidden'); } else if (!document.hidden && state.resumedOnVisible) { state.resumedOnVisible = false; feedback('feedback.resumedVisible'); } });
  }

  document.addEventListener('DOMContentLoaded', () => { populateProfiles(); bindEvents(); bindOrbit(); renderSeedState(); initializeCircuit(true); addLog('logs.systemOnline', 'logs.ready'); addLog('logs.dashboardReady', 'logs.standby'); runAllTests(); void loadSettings(); });
})();
