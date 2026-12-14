(() => {
  'use strict';

  const t = (key, values) => window.miniappI18n?.t(key, values) ?? key;
  const $ = (id) => document.getElementById(id);
  const TAU = Math.PI * 2;
  const RATE = 44100;
  const materials = {
    al: { name: 'oscillator.aluminium', E: 69e9, rho: 2700, nu: 0.33 },
    st: { name: 'oscillator.steel', E: 200e9, rho: 7850, nu: 0.30 },
    br: { name: 'oscillator.brass', E: 100e9, rho: 8500, nu: 0.34 },
    gl: { name: 'oscillator.glass', E: 70e9, rho: 2500, nu: 0.22 },
  };
  const defaults = { edge: 'free', material: 'al', side: 20, thickness: 1, mode: 0, particles: 1400, shake: 5, jitter: 3, qn: 2, qm: 3, qn2: 3, qm2: 3, qmix: 50, qwidth: 1, soundSource: 'mode', manualHz: 220, wave: 'sine', duration: 3, volume: 30, serverUrl: 'http://127.0.0.1:8080' };
  const state = { running: true, tab: 'plate', time: 0, lastFrame: 0, modes: [], particles: [], audioContext: null, audioNode: null, quantumPhase: 0, autoPlay: false, patternCycle: false, patternElapsed: 0, patternInterval: 4.5 };
  const colors = { bg: '#040b12', grid: '#183144', ink: '#f2f7f8', muted: '#8aa3b2', cyan: '#54e6e2', amber: '#ffbe69', violet: '#bf9cff' };

  const number = (id, fallback) => { const value = Number.parseFloat($(id)?.value); return Number.isFinite(value) ? value : fallback; };
  const integer = (id, fallback) => Math.round(number(id, fallback));
  const clamp = (value, min, max) => Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));
  const setText = (id, value) => { const node = $(id); if (node) node.textContent = value; };
  const feedback = (key, values) => setText('oscillator-feedback', t(key, values));
  const fitCanvas = (canvas, min = 260) => { const rect = canvas.getBoundingClientRect(); const ratio = Math.max(1, Math.min(2, window.devicePixelRatio || 1)); const width = Math.max(min, Math.floor(rect.width * ratio)); const height = Math.max(min, Math.floor(rect.height * ratio)); if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; } return { width, height, ratio }; };

  const FIELD_GRID = 64;
  const freeModeCache = new Map();
  const supportedModeCache = new Map();

  function gaussLegendre(count) {
    const x = [], w = [];
    for (let i = 0; i < count; i += 1) {
      let z = Math.cos(Math.PI * (i + .75) / (count + .5));
      let derivative = 1;
      for (let iteration = 0; iteration < 100; iteration += 1) {
        let p1 = 1, p2 = 0;
        for (let j = 0; j < count; j += 1) { const p3 = p2; p2 = p1; p1 = ((2 * j + 1) * z * p2 - j * p3) / (j + 1); }
        derivative = count * (z * p1 - p2) / (z * z - 1);
        const previous = z; z -= p1 / derivative;
        if (Math.abs(z - previous) < 1e-15) break;
      }
      x.push((1 - z) / 2); w.push(1 / ((1 - z * z) * derivative * derivative));
    }
    return { x, w };
  }

  function beamRoots(count) {
    const roots = [];
    for (let j = 1; j <= count; j += 1) {
      let root = (j + .5) * Math.PI;
      for (let iteration = 0; iteration < 80; iteration += 1) {
        const f = Math.cos(root) * Math.cosh(root) - 1;
        const d = -Math.sin(root) * Math.cosh(root) + Math.cos(root) * Math.sinh(root);
        const step = f / d; root -= step;
        if (Math.abs(step) < 1e-14) break;
      }
      roots.push(root);
    }
    return roots;
  }

  function cholesky(matrix, size) {
    const lower = matrix.map(() => new Float64Array(size));
    for (let i = 0; i < size; i += 1) for (let j = 0; j <= i; j += 1) {
      let sum = matrix[i][j]; for (let k = 0; k < j; k += 1) sum -= lower[i][k] * lower[j][k];
      lower[i][j] = i === j ? Math.sqrt(Math.max(sum, 1e-18)) : sum / lower[j][j];
    }
    return lower;
  }

  function triangularSolve(lower, matrix, size) {
    const result = matrix.map(() => new Float64Array(size));
    for (let column = 0; column < size; column += 1) for (let row = 0; row < size; row += 1) {
      let sum = matrix[row][column]; for (let k = 0; k < row; k += 1) sum -= lower[row][k] * result[k][column];
      result[row][column] = sum / lower[row][row];
    }
    return result;
  }

  function jacobi(matrix, size) {
    const vectors = matrix.map((_, index) => { const row = new Float64Array(size); row[index] = 1; return row; });
    for (let sweep = 0; sweep < 80; sweep += 1) {
      let off = 0, diagonal = 0;
      for (let i = 0; i < size; i += 1) { diagonal += matrix[i][i] ** 2; for (let j = i + 1; j < size; j += 1) off += matrix[i][j] ** 2; }
      if (off < 1e-26 * (diagonal + off)) break;
      for (let p = 0; p < size - 1; p += 1) for (let q = p + 1; q < size; q += 1) {
        const apq = matrix[p][q]; if (Math.abs(apq) < 1e-300) continue;
        const theta = (matrix[q][q] - matrix[p][p]) / (2 * apq);
        const tangent = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const cosine = 1 / Math.sqrt(tangent * tangent + 1), sine = tangent * cosine;
        for (let k = 0; k < size; k += 1) { const x = matrix[k][p], y = matrix[k][q]; matrix[k][p] = cosine * x - sine * y; matrix[k][q] = sine * x + cosine * y; }
        for (let k = 0; k < size; k += 1) { const x = matrix[p][k], y = matrix[q][k]; matrix[p][k] = cosine * x - sine * y; matrix[q][k] = sine * x + cosine * y; }
        for (let k = 0; k < size; k += 1) { const x = vectors[k][p], y = vectors[k][q]; vectors[k][p] = cosine * x - sine * y; vectors[k][q] = sine * x + cosine * y; }
      }
    }
    return { values: matrix.map((row, index) => row[index]), vectors };
  }

  function freePlateModes(nu) {
    if (freeModeCache.has(nu)) return freeModeCache.get(nu);
    const K = 6, quadrature = gaussLegendre(70), roots = beamRoots(K - 2);
    const sigma = roots.map((root) => (Math.cosh(root) - Math.cos(root)) / (Math.sinh(root) - Math.sin(root)));
    const raw = (index, x) => {
      if (index === 0) return [1, 0, 0]; if (index === 1) return [Math.sqrt(3) * (1 - 2 * x), -2 * Math.sqrt(3), 0];
      const beta = roots[index - 2], s = sigma[index - 2], c = Math.cosh(beta * x), h = Math.sinh(beta * x), co = Math.cos(beta * x), si = Math.sin(beta * x);
      return [c + co - s * (h + si), beta * (h - si - s * (c + co)), beta * beta * (c - co - s * (h - si))];
    };
    const normalized = [];
    for (let k = 0; k < K; k += 1) { let sum = 0; for (let q = 0; q < quadrature.x.length; q += 1) sum += quadrature.w[q] * raw(k, quadrature.x[q])[0] ** 2; normalized[k] = 1 / Math.sqrt(sum); }
    const evaluated = (xs) => { const P = [], D1 = [], D2 = []; for (let k = 0; k < K; k += 1) { P[k] = new Float64Array(xs.length); D1[k] = new Float64Array(xs.length); D2[k] = new Float64Array(xs.length); for (let i = 0; i < xs.length; i += 1) { const values = raw(k, xs[i]); P[k][i] = values[0] * normalized[k]; D1[k][i] = values[1] * normalized[k]; D2[k][i] = values[2] * normalized[k]; } } return { P, D1, D2 }; };
    const q = quadrature.x, E = evaluated(q), integral = (left, right) => { const output = []; for (let i = 0; i < K; i += 1) { output[i] = new Float64Array(K); for (let j = 0; j < K; j += 1) { let sum = 0; for (let k = 0; k < q.length; k += 1) sum += quadrature.w[k] * left[i][k] * right[j][k]; output[i][j] = sum; } } return output; };
    const A = integral(E.P, E.P), B = integral(E.D2, E.D2), C = integral(E.D1, E.D1), mixed = integral(E.D2, E.P), size = K * K, stiffness = [], mass = [];
    for (let p = 0; p < size; p += 1) { stiffness[p] = new Float64Array(size); mass[p] = new Float64Array(size); const i = Math.floor(p / K), j = p % K; for (let r = 0; r < size; r += 1) { const k = Math.floor(r / K), l = r % K; const lap = B[i][k] * A[j][l] + mixed[i][k] * mixed[l][j] + mixed[k][i] * mixed[j][l] + A[i][k] * B[j][l]; const correction = mixed[i][k] * mixed[l][j] + mixed[k][i] * mixed[j][l] - 2 * C[i][k] * C[j][l]; stiffness[p][r] = lap - (1 - nu) * correction; mass[p][r] = A[i][k] * A[j][l]; } }
    const lower = cholesky(mass, size), first = triangularSolve(lower, stiffness, size), transposed = first.map((_, i) => { const row = new Float64Array(size); for (let j = 0; j < size; j += 1) row[j] = first[j][i]; return row; }), standard = triangularSolve(lower, transposed, size);
    for (let i = 0; i < size; i += 1) for (let j = i + 1; j < size; j += 1) { const value = (standard[i][j] + standard[j][i]) / 2; standard[i][j] = value; standard[j][i] = value; }
    const eigen = jacobi(standard, size), order = eigen.values.map((value, index) => index).sort((a, b) => eigen.values[a] - eigen.values[b]).filter((index) => eigen.values[index] > .5).slice(0, 16);
    const points = Array.from({ length: FIELD_GRID }, (_, index) => (index + .5) / FIELD_GRID), basis = evaluated(points), modes = [];
    order.forEach((eigenIndex, modeIndex) => { const vector = new Float64Array(size); for (let row = 0; row < size; row += 1) vector[row] = eigen.vectors[row][eigenIndex]; const coefficients = new Float64Array(size); for (let i = size - 1; i >= 0; i -= 1) { let sum = vector[i]; for (let k = i + 1; k < size; k += 1) sum -= lower[k][i] * coefficients[k]; coefficients[i] = sum / lower[i][i]; } const field = new Float32Array(FIELD_GRID * FIELD_GRID); let peak = 0; for (let i = 0; i < K; i += 1) { const row = new Float64Array(FIELD_GRID); for (let j = 0; j < K; j += 1) { const coefficient = coefficients[i * K + j]; for (let g = 0; g < FIELD_GRID; g += 1) row[g] += coefficient * basis.P[j][g]; } for (let x = 0; x < FIELD_GRID; x += 1) for (let y = 0; y < FIELD_GRID; y += 1) field[y * FIELD_GRID + x] += basis.P[i][x] * row[y]; } for (const value of field) peak = Math.max(peak, Math.abs(value)); for (let i = 0; i < field.length; i += 1) field[i] /= peak || 1; modes.push({ field, s: Math.sqrt(eigen.values[eigenIndex]), label: t('oscillator.freeMode', { number: modeIndex + 1 }) }); });
    freeModeCache.set(nu, modes); return modes;
  }

  function supportedPlateModes() {
    const key = FIELD_GRID; if (supportedModeCache.has(key)) return supportedModeCache.get(key);
    const pairs = []; for (let n = 1; n <= 8; n += 1) for (let m = n; m <= 8; m += 1) pairs.push([n, m]); pairs.sort((a, b) => a[0] ** 2 + a[1] ** 2 - b[0] ** 2 - b[1] ** 2 || a[0] - b[0]);
    const modes = pairs.slice(0, 16).map(([n, m]) => { const field = new Float32Array(FIELD_GRID * FIELD_GRID); let peak = 0; for (let y = 0; y < FIELD_GRID; y += 1) for (let x = 0; x < FIELD_GRID; x += 1) { const value = fieldValue(n, m, (x + .5) / FIELD_GRID, (y + .5) / FIELD_GRID) + (n === m ? 0 : fieldValue(m, n, (x + .5) / FIELD_GRID, (y + .5) / FIELD_GRID)); field[y * FIELD_GRID + x] = value; peak = Math.max(peak, Math.abs(value)); } for (let i = 0; i < field.length; i += 1) field[i] /= peak || 1; return { n, m, field, s: Math.PI ** 2 * (n ** 2 + m ** 2), label: t('oscillator.supportedMode', { n, m }) }; });
    supportedModeCache.set(key, modes); return modes;
  }

  function plateFrequency(s) { const material = materials[$('osc-material')?.value] || materials.al; const side = number('osc-side', defaults.side) / 100; const thickness = number('osc-thickness', defaults.thickness) / 1000; return s / TAU * thickness / side ** 2 * Math.sqrt(material.E / (12 * material.rho * (1 - material.nu ** 2))); }
  function buildModes() { const rawFree = freePlateModes((materials[$('osc-material')?.value] || materials.al).nu); const rawSupported = supportedPlateModes(); const free = rawFree.map((mode, index) => ({ ...mode, index, free: plateFrequency(mode.s), supported: plateFrequency(rawSupported[index]?.s || mode.s) })); const supported = rawSupported.map((mode, index) => ({ ...mode, index, supported: plateFrequency(mode.s), free: plateFrequency(rawFree[index]?.s || mode.s) })); state.modes = $('osc-edge')?.value === 'ss' ? supported : free; const select = $('osc-mode-select'); if (!select) return; const previous = integer('osc-mode-select', 0); select.replaceChildren(); state.modes.forEach((mode, index) => { const option = document.createElement('option'); option.value = String(index); option.textContent = `${mode.label} · ${selectedEdgeFrequency(mode).toFixed(1)} Hz`; select.append(option); }); select.value = String(clamp(previous, 0, state.modes.length - 1)); }
  function selectedEdgeFrequency(mode) { return $('osc-edge')?.value === 'ss' ? mode.supported : mode.free; }
  function selectedMode() { return state.modes[integer('osc-mode-select', 0)] || state.modes[0] || { n: 1, m: 1, free: 0, supported: 0, s: 0, field: new Float32Array(1), label: '(1, 1)' }; }
  function selectedFrequency() { return selectedEdgeFrequency(selectedMode()); }
  function fieldValue(n, m, x, y) { return Math.sin(n * Math.PI * x) * Math.sin(m * Math.PI * y); }
  function modeValue(mode, x, y) { if (mode.field?.length > 1) { const ix = clamp(Math.floor(x * FIELD_GRID), 0, FIELD_GRID - 1); const iy = clamp(Math.floor(y * FIELD_GRID), 0, FIELD_GRID - 1); return mode.field[iy * FIELD_GRID + ix]; } return fieldValue(mode.n || 1, mode.m || 1, x, y); }

  function resetParticles() {
    const count = integer('osc-particles', defaults.particles); state.particles = Array.from({ length: count }, () => ({ x: Math.random(), y: Math.random() }));
  }

  function drawGrid(ctx, width, height, padding) {
    ctx.fillStyle = colors.bg; ctx.fillRect(0, 0, width, height); ctx.strokeStyle = colors.grid; ctx.lineWidth = 1;
    for (let x = padding; x < width - padding; x += Math.max(40, (width - padding * 2) / 8)) { ctx.beginPath(); ctx.moveTo(x, padding); ctx.lineTo(x, height - padding); ctx.stroke(); }
    for (let y = padding; y < height - padding; y += Math.max(40, (height - padding * 2) / 8)) { ctx.beginPath(); ctx.moveTo(padding, y); ctx.lineTo(width - padding, y); ctx.stroke(); }
  }

  function drawPlate() {
    const canvas = $('osc-plate-canvas'); if (!canvas) return; const { width, height, ratio } = fitCanvas(canvas, 300); const ctx = canvas.getContext('2d'); const pad = 16 * ratio; drawGrid(ctx, width, height, pad);
    const mode = selectedMode(); const side = Math.min(width, height) - pad * 2; const ox = (width - side) / 2; const oy = (height - side) / 2; const shake = number('osc-shake', defaults.shake) / 5; const jitter = number('osc-jitter', defaults.jitter) / 10;
    const image = ctx.createImageData(Math.max(1, Math.floor(side)), Math.max(1, Math.floor(side))); const c = [84, 230, 226];
    for (let py = 0; py < image.height; py += 1) for (let px = 0; px < image.width; px += 1) { const x = (px + .5) / image.width; const y = (py + .5) / image.height; const value = modeValue(mode, x, y); const alpha = Math.round(18 + Math.abs(value) * 68); const at = (py * image.width + px) * 4; image.data[at] = c[0]; image.data[at + 1] = c[1]; image.data[at + 2] = c[2]; image.data[at + 3] = alpha; }
    const heat = document.createElement('canvas'); heat.width = image.width; heat.height = image.height; heat.getContext('2d').putImageData(image, 0, 0); ctx.drawImage(heat, ox, oy, side, side);
    if (state.running) state.particles.forEach((particle) => { const value = Math.abs(modeValue(mode, particle.x, particle.y)); const waveDrift = 0.0008 * shake * (0.25 + value); const randomDrift = 0.0012 * jitter; const drift = waveDrift + randomDrift; particle.x += (Math.random() - .5) * drift; particle.y += (Math.random() - .5) * drift; if (particle.x < 0) particle.x += 1; if (particle.x > 1) particle.x -= 1; if (particle.y < 0) particle.y += 1; if (particle.y > 1) particle.y -= 1; ctx.fillStyle = value < .14 ? colors.amber : colors.ink; const size = Math.max(1.2, (1.1 + value * 1.7) * ratio); ctx.fillRect(ox + particle.x * side, oy + particle.y * side, size, size); });
    ctx.strokeStyle = colors.amber; ctx.lineWidth = ratio; ctx.strokeRect(ox, oy, side, side);
  }

  function quantumEnergy(n, m) { const width = number('osc-qwidth', defaults.qwidth); return 0.37603 * (n ** 2 + m ** 2) / width ** 2; }
  function drawQuantum() {
    const canvas = $('osc-quantum-canvas'); if (!canvas) return; const { width, height, ratio } = fitCanvas(canvas, 260); const ctx = canvas.getContext('2d'); const n1 = integer('osc-qn', defaults.qn); const m1 = integer('osc-qm', defaults.qm); const n2 = integer('osc-qn2', defaults.qn2); const m2 = integer('osc-qm2', defaults.qm2); const mix = number('osc-qmix', defaults.qmix) / 100; const e1 = quantumEnergy(n1, m1); const e2 = quantumEnergy(n2, m2); const beat = Math.cos(state.quantumPhase * Math.max(1, Math.abs(e2 - e1)) * 2); const a = Math.sqrt(1 - mix); const b = Math.sqrt(mix); const image = ctx.createImageData(width, height);
    for (let py = 0; py < height; py += 1) for (let px = 0; px < width; px += 1) { const x = (px + .5) / width; const y = (py + .5) / height; const p1 = 2 * fieldValue(n1, m1, x, y); const p2 = 2 * fieldValue(n2, m2, x, y); const density = Math.max(0, a * a * p1 * p1 + b * b * p2 * p2 + 2 * a * b * p1 * p2 * (Math.abs(e2 - e1) > 1e-9 ? beat : 1)); const glow = Math.pow(Math.min(1, density / 4), .58); const at = (py * width + px) * 4; image.data[at] = 30 + 210 * glow; image.data[at + 1] = 40 + 170 * glow; image.data[at + 2] = 90 + 150 * glow; image.data[at + 3] = 255; }
    ctx.putImageData(image, 0, 0); ctx.strokeStyle = colors.cyan; ctx.lineWidth = ratio; ctx.strokeRect(ratio, ratio, width - ratio * 2, height - ratio * 2);
    const beatText = Math.abs(e2 - e1) > 1e-9 ? t('oscillator.beatPeriod', { value: (4.135668 / Math.abs(e2 - e1)).toFixed(2) }) : t('oscillator.singleEnergy'); setText('osc-quantum-note', t('oscillator.quantumSummary', { e1: e1.toFixed(3), e2: e2.toFixed(3), mean: ((1 - mix) * e1 + mix * e2).toFixed(3), beat: beatText }));
  }

  function waveform(name, phase) { if (name === 'triangle') return 4 * Math.abs(phase - .5) - 1; if (name === 'square') return phase < .5 ? .7 : -.7; if (name === 'saw') return 2 * phase - 1; return Math.sin(TAU * phase); }
  function soundFrequency() { return $('osc-sound-source')?.value === 'manual' ? clamp(number('osc-manual-hz', 220), 40, 2000) : selectedFrequency(); }

  function synth(duration, sampleRate) {
    const total = Math.max(1, Math.floor(duration * sampleRate)); const output = new Float32Array(total); const wave = $('osc-wave')?.value || 'sine'; const base = soundFrequency(); const volume = number('osc-volume', defaults.volume) / 100 * .6;
    if (wave === 'strike') { state.modes.slice(0, 8).forEach((mode, index) => { const frequency = mode.free / state.modes[0].free * base; const step = frequency / sampleRate; let phase = 0; let envelope = 1; const decay = Math.exp(-.0015 * TAU * Math.max(40, frequency) / sampleRate); for (let i = 0; i < total; i += 1) { output[i] += (1 / (1 + index * .5)) * envelope * Math.sin(TAU * phase); phase = (phase + step) % 1; envelope *= decay; } }); }
    else { const step = base / sampleRate; let phase = 0; for (let i = 0; i < total; i += 1) { output[i] = waveform(wave, phase); phase = (phase + step) % 1; } }
    let peak = 0; output.forEach((value) => { peak = Math.max(peak, Math.abs(value)); }); const gain = peak ? volume / peak : 0; const fade = Math.max(1, Math.floor(sampleRate * .02)); for (let i = 0; i < total; i += 1) { const envelope = i < fade ? i / fade : i > total - fade ? (total - i) / fade : 1; output[i] *= gain * envelope; } return output;
  }

  function playSound() {
    stopSound(); try { const AudioContext = window.AudioContext || window.webkitAudioContext; if (!AudioContext) throw new Error('audio'); state.audioContext = state.audioContext || new AudioContext(); const data = synth(number('osc-duration', defaults.duration), state.audioContext.sampleRate); const buffer = state.audioContext.createBuffer(1, data.length, state.audioContext.sampleRate); buffer.copyToChannel(data, 0); state.audioNode = state.audioContext.createBufferSource(); state.audioNode.buffer = buffer; state.audioNode.connect(state.audioContext.destination); state.audioNode.addEventListener('ended', () => { setText('osc-status', t('oscillator.ready')); }); state.audioNode.start(); if (state.audioContext.state === 'suspended') void state.audioContext.resume(); setText('osc-status', t('oscillator.playing')); setText('osc-sound-detail', t('oscillator.playingDetail')); feedback('oscillator.soundStarted', { value: soundFrequency().toFixed(1) }); } catch (error) { setText('osc-sound-detail', t('oscillator.audioUnavailable')); feedback('oscillator.audioUnavailable'); }
  }
  function stopSound() { if (state.audioNode) { try { state.audioNode.stop(); } catch (error) { /* already ended */ } state.audioNode = null; } setText('osc-status', t('oscillator.ready')); }
  function updateAutoPlayUi() {
    const button = $('osc-autoplay');
    if (button) { button.setAttribute('aria-pressed', String(state.autoPlay)); button.classList.toggle('is-active', state.autoPlay); }
    if ($('osc-autoplay-start')) $('osc-autoplay-start').hidden = state.autoPlay;
    if ($('osc-autoplay-stop')) $('osc-autoplay-stop').hidden = !state.autoPlay;
    if ($('osc-pattern-status')) $('osc-pattern-status').textContent = t(state.patternCycle ? 'oscillator.patternsOn' : 'oscillator.patternsOff');
  }
  function advancePattern(playTone = false) {
    if (!state.modes.length || !$('osc-mode-select')) return;
    const next = (integer('osc-mode-select', 0) + 1) % state.modes.length;
    $('osc-mode-select').value = String(next);
    resetParticles(); updateReadouts();
    feedback('oscillator.patternAdvanced', { mode: selectedMode().label });
    if (playTone) playSound();
  }
  function togglePatternCycle() {
    if (state.autoPlay) { state.autoPlay = false; state.patternCycle = false; state.patternElapsed = 0; stopSound(); feedback('oscillator.autoplayStopped'); updateAutoPlayUi(); return; }
    state.patternCycle = !state.patternCycle; state.patternElapsed = 0; updateAutoPlayUi();
    if (state.patternCycle) { state.running = true; setText('oscillator-run', t('oscillator.pause')); setText('osc-status', t('oscillator.running')); }
  }
  function toggleAutoPlay() {
    state.autoPlay = !state.autoPlay; state.patternCycle = state.autoPlay; state.patternElapsed = 0; updateAutoPlayUi();
    if (state.autoPlay) {
      state.running = true; setText('oscillator-run', t('oscillator.pause')); setText('osc-status', t('oscillator.playing')); playSound(); feedback('oscillator.autoplayStarted');
    } else { stopSound(); feedback('oscillator.autoplayStopped'); }
  }
  function wavBuffer(samples, sampleRate) { const buffer = new ArrayBuffer(44 + samples.length * 2); const view = new DataView(buffer); const write = (offset, value) => { for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i)); }; write(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); write(8, 'WAVEfmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); write(36, 'data'); view.setUint32(40, samples.length * 2, true); samples.forEach((sample, index) => view.setInt16(44 + index * 2, clamp(sample, -1, 1) * 32767, true)); return buffer; }
  function download(name, data, type) { const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([data], { type })); link.download = name; document.body.append(link); link.click(); window.setTimeout(() => { URL.revokeObjectURL(link.href); link.remove(); }, 1000); }

  function renderAnalysis() { const body = $('osc-analysis-body'); if (!body) return; body.replaceChildren(); state.modes.slice(0, 12).forEach((mode) => { const row = document.createElement('tr'); [mode.label, mode.free.toFixed(1), mode.supported.toFixed(1), (mode.free / mode.supported).toFixed(3)].forEach((value) => { const cell = document.createElement('td'); cell.textContent = value; row.append(cell); }); body.append(row); }); }
  function updateReadouts() { const mode = selectedMode(); setText('osc-mode', mode.label); setText('osc-frequency', `${selectedFrequency().toFixed(1)} Hz`); setText('osc-energy', `${quantumEnergy(integer('osc-qn', defaults.qn), integer('osc-qm', defaults.qm)).toFixed(3)} eV`); setText('osc-sound-readout', `${soundFrequency().toFixed(1)} Hz`); setText('osc-plate-note', t($('osc-edge')?.value === 'ss' ? 'oscillator.supportedNote' : 'oscillator.plateNote')); renderAnalysis(); }
  function rebuild() { buildModes(); resetParticles(); updateReadouts(); drawPlate(); drawQuantum(); }

  function settings() { return { ...defaults, edge: $('osc-edge').value, material: $('osc-material').value, side: number('osc-side', defaults.side), thickness: number('osc-thickness', defaults.thickness), mode: integer('osc-mode-select', defaults.mode), particles: integer('osc-particles', defaults.particles), shake: number('osc-shake', defaults.shake), jitter: number('osc-jitter', defaults.jitter), qn: integer('osc-qn', defaults.qn), qm: integer('osc-qm', defaults.qm), qn2: integer('osc-qn2', defaults.qn2), qm2: integer('osc-qm2', defaults.qm2), qmix: number('osc-qmix', defaults.qmix), qwidth: number('osc-qwidth', defaults.qwidth), soundSource: $('osc-sound-source').value, manualHz: number('osc-manual-hz', defaults.manualHz), wave: $('osc-wave').value, duration: number('osc-duration', defaults.duration), volume: number('osc-volume', defaults.volume), serverUrl: $('osc-server-url').value.trim() }; }
  function applySettings(config) { const source = { ...defaults, ...(config || {}) }; if (String(source.serverUrl).includes(':8765')) source.serverUrl = String(source.serverUrl).replace(':8765', ':8080'); ['edge', 'material', 'side', 'thickness', 'qn', 'qm', 'qn2', 'qm2', 'qwidth', 'soundSource', 'manualHz', 'wave', 'duration', 'serverUrl'].forEach((key) => { const map = { edge: 'osc-edge', material: 'osc-material', side: 'osc-side', thickness: 'osc-thickness', qn: 'osc-qn', qm: 'osc-qm', qn2: 'osc-qn2', qm2: 'osc-qm2', qwidth: 'osc-qwidth', soundSource: 'osc-sound-source', manualHz: 'osc-manual-hz', wave: 'osc-wave', duration: 'osc-duration', serverUrl: 'osc-server-url' }; if ($(map[key])) $(map[key]).value = source[key]; }); [['osc-particles', source.particles, 'osc-particles-output'], ['osc-shake', source.shake, 'osc-shake-output'], ['osc-jitter', source.jitter, 'osc-jitter-output'], ['osc-qmix', source.qmix, 'osc-qmix-output'], ['osc-volume', source.volume, 'osc-volume-output']].forEach(([id, value, output]) => { if ($(id)) { $(id).value = value; setText(output, `${value}${id === 'osc-qmix' || id === 'osc-volume' ? '%' : ''}`); } }); buildModes(); $('osc-mode-select').value = String(clamp(Number(source.mode) || 0, 0, state.modes.length - 1)); resetParticles(); updateReadouts(); drawPlate(); drawQuantum(); feedback('oscillator.settingsApplied'); }
  async function saveSettings() { try { if (!window.miniappsAI?.storage) throw new Error('storage'); await window.miniappsAI.storage.setItem('oscillatorSettings', JSON.stringify(settings())); feedback('oscillator.settingsSaved'); } catch (error) { feedback('oscillator.settingsUnavailable'); } }
  async function restoreSettings() { try { const raw = window.miniappsAI?.storage ? await window.miniappsAI.storage.getItem('oscillatorSettings') : null; if (!raw) { feedback('oscillator.noSettings'); return; } applySettings(JSON.parse(raw)); } catch (error) { feedback('oscillator.settingsUnavailable'); } }

  async function checkServer() { const base = $('osc-server-url').value.trim().replace(/\/$/, ''); if (!base) { feedback('oscillator.serverMissing'); return; } try { const health = await fetch(`${base}/api/oscillator/health`, { headers: { Accept: 'application/json' } }); if (!health.ok) throw new Error('health'); const modes = await fetch(`${base}/api/oscillator/modes?base=110`, { headers: { Accept: 'application/json' } }); if (!modes.ok) throw new Error('modes'); const list = await modes.json(); if (!Array.isArray(list)) throw new Error('invalid modes'); const wav = await fetch(`${base}/api/oscillator/wav?hz=220&duration=0.1&volume=0.1`, { headers: { Accept: 'audio/wav' } }); if (!wav.ok || !wav.headers.get('content-type')?.includes('audio/wav') || (await wav.arrayBuffer()).byteLength < 44) throw new Error('invalid wav'); feedback('oscillator.serverHealthy', { count: list.length }); } catch (error) { feedback('oscillator.serverUnavailable'); } }

  function setTab(tab) { state.tab = tab; ['plate', 'quantum', 'sound', 'analysis'].forEach((name) => { const panel = $(`osc-panel-${name}`); const button = $(`osc-tab-${name}`); if (panel) panel.hidden = name !== tab; if (button) { button.classList.toggle('is-active', name === tab); button.setAttribute('aria-selected', name === tab ? 'true' : 'false'); button.setAttribute('tabindex', name === tab ? '0' : '-1'); button.setAttribute('aria-controls', `osc-panel-${name}`); } }); if (tab === 'plate') drawPlate(); if (tab === 'quantum') drawQuantum(); }
  function showPage(page) { const pages = { tracker: $('tracker-page'), state: $('state-page'), oscillator: $('oscillator-page'), brain: $('brain-page'), 'nova-spire': $('nova-spire-page'), ledger: $('ledger-page'), settings: $('settings-page') }; Object.entries(pages).forEach(([name, pageNode]) => { if (pageNode) pageNode.hidden = name !== page; }); ['show-tracker-page', 'show-state-page', 'show-oscillator-page', 'show-brain-page', 'show-nova-spire-page', 'show-ledger-page', 'show-settings-page'].forEach((id) => { const button = $(id); if (button) button.setAttribute('aria-current', id === `show-${page}-page` ? 'page' : 'false'); }); window.scrollTo({ top: 0, behavior: 'smooth' }); if (page === 'oscillator') { rebuild(); setTab(state.tab); } if (page === 'brain') window.dispatchEvent(new Event('resize')); if (page === 'nova-spire') window.dispatchEvent(new Event('resize')); if (page === 'ledger') window.dispatchEvent(new CustomEvent('workspace:switch', { detail: 'ledger' })); }

  function bind() {
    $('show-oscillator-page')?.addEventListener('click', () => showPage('oscillator')); $('show-tracker-page')?.addEventListener('click', () => showPage('tracker')); $('show-state-page')?.addEventListener('click', () => showPage('state')); $('show-brain-page')?.addEventListener('click', () => showPage('brain')); $('show-nova-spire-page')?.addEventListener('click', () => showPage('nova-spire')); $('show-ledger-page')?.addEventListener('click', () => showPage('ledger')); $('show-settings-page')?.addEventListener('click', () => showPage('settings'));
    const tabs = Array.from(document.querySelectorAll('[data-tab]'));
    tabs.forEach((button, index) => {
      button.addEventListener('click', () => setTab(button.dataset.tab));
      button.addEventListener('keydown', (event) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
        tabs[next].focus();
        setTab(tabs[next].dataset.tab);
      });
    });
    $('oscillator-run')?.addEventListener('click', () => { state.running = !state.running; setText('oscillator-run', t(state.running ? 'oscillator.pause' : 'oscillator.start')); setText('osc-status', t(state.running ? 'oscillator.running' : 'oscillator.paused')); });
    $('osc-autoplay')?.addEventListener('click', toggleAutoPlay); $('osc-pattern-cycle')?.addEventListener('click', togglePatternCycle);
    $('oscillator-reset')?.addEventListener('click', () => { state.time = 0; state.quantumPhase = 0; state.running = true; state.autoPlay = false; state.patternCycle = false; state.patternElapsed = 0; setText('oscillator-run', t('oscillator.pause')); stopSound(); updateAutoPlayUi(); applySettings(defaults); feedback('oscillator.resetDone'); });
    $('oscillator-defaults')?.addEventListener('click', () => applySettings(defaults));
    ['osc-edge', 'osc-material', 'osc-side', 'osc-thickness'].forEach((id) => $(id)?.addEventListener('input', rebuild)); $('osc-mode-select')?.addEventListener('change', () => { updateReadouts(); resetParticles(); });
    ['osc-particles', 'osc-shake', 'osc-jitter'].forEach((id) => $(id)?.addEventListener('input', () => { setText(`${id}-output`, $(id).value); if (id === 'osc-particles') resetParticles(); }));
    ['osc-qn', 'osc-qm', 'osc-qn2', 'osc-qm2', 'osc-qmix', 'osc-qwidth'].forEach((id) => $(id)?.addEventListener('input', () => { if (id === 'osc-qmix') setText('osc-qmix-output', `${$(id).value}%`); updateReadouts(); drawQuantum(); }));
    ['osc-sound-source', 'osc-manual-hz', 'osc-wave'].forEach((id) => $(id)?.addEventListener('input', updateReadouts)); ['osc-volume', 'osc-duration'].forEach((id) => $(id)?.addEventListener('input', () => { if (id === 'osc-volume') setText('osc-volume-output', `${$(id).value}%`); updateReadouts(); }));
    $('osc-play')?.addEventListener('click', playSound); $('osc-stop')?.addEventListener('click', stopSound); $('osc-export-wav')?.addEventListener('click', () => { const samples = synth(number('osc-duration', defaults.duration), RATE); download(`oscillator-${Math.round(soundFrequency())}hz.wav`, wavBuffer(samples, RATE), 'audio/wav'); feedback('oscillator.wavExported'); }); $('osc-server-check')?.addEventListener('click', () => { void checkServer(); });
    $('osc-export-csv')?.addEventListener('click', () => { const rows = ['mode,free_hz,supported_hz,free_to_supported']; state.modes.slice(0, 12).forEach((mode) => rows.push(`${mode.label},${mode.free.toFixed(3)},${mode.supported.toFixed(3)},${(mode.free / mode.supported).toFixed(4)}`)); download('oscillator-modes.csv', rows.join('\n'), 'text/csv'); feedback('oscillator.csvExported'); }); $('osc-export-json')?.addEventListener('click', () => { const modes = state.modes.slice(0, 12).map(({ field, ...mode }) => mode); download('oscillator-results.json', JSON.stringify({ model: 'rayleigh-ritz-free-edge-and-simply-supported-plate', settings: settings(), modes }, null, 2), 'application/json'); feedback('oscillator.jsonExported'); }); $('osc-save-settings')?.addEventListener('click', () => { void saveSettings(); }); $('osc-restore-settings')?.addEventListener('click', () => { void restoreSettings(); });
    window.addEventListener('resize', () => { if (!$('oscillator-page')?.hidden) { drawPlate(); drawQuantum(); } });
    document.addEventListener('workspace:switch', (event) => { const page = event.detail; if (['tracker', 'state', 'oscillator', 'brain', 'nova-spire', 'ledger', 'settings'].includes(page)) showPage(page); });
  }

  function frame(timestamp) { if (state.lastFrame === 0) state.lastFrame = timestamp; const delta = Math.min(.08, (timestamp - state.lastFrame) / 1000); state.lastFrame = timestamp; const visible = !$('oscillator-page')?.hidden; if (visible) { if (state.running) { state.time += delta; state.quantumPhase += delta * .8; if (state.tab === 'plate') drawPlate(); if (state.tab === 'quantum') drawQuantum(); } if (state.patternCycle) { state.patternElapsed += delta; if (state.patternElapsed >= state.patternInterval) { state.patternElapsed = 0; advancePattern(state.autoPlay); } } } window.requestAnimationFrame(frame); }
  document.addEventListener('DOMContentLoaded', () => { bind(); applySettings(defaults); updateAutoPlayUi(); showPage('tracker'); window.requestAnimationFrame(frame); });
})();
