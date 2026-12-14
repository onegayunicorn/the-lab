#!/usr/bin/env node
/**
 * VECTOR-TRACKER SOVEREIGN SERVER v2.0
 * Quantum-Verified Telemetry Backend
 * Commander Tyrone J Power Ω
 *
 * Runs on: Desktop, Termux, VPS
 * Memory: Optimized for Moto G35 (1.9GB RAM)
 *
 * Ported from the original Python implementation to JavaScript / Node.js
 */

const http = require('http');
const url = require('url');
const fs = require('fs');
const path = require('path');
const { performance } = require('perf_hooks');
const ALLOWED_ORIGINS = new Set((process.env.VECTOR_TRACKER_ALLOWED_ORIGINS || 'http://127.0.0.1:8080,http://localhost:8080').split(',').map(value => value.trim()).filter(Boolean));
const PUBLIC_FILES = new Set([
  'index.html', 'styles.css', 'state-transition.css', 'oscillator.css', 'sim-brain.css',
  'sim-workbench.css', 'nova-spire.css', 'settings.css', 'main.js', 'state-transition.js',
  'oscillator.js', 'sim-brain.js', 'sim-workbench.js', 'nova-spire.js', 'settings.js',
  'github-publisher.js', 'github-publisher.css', 'sw.js', 'manifest.webmanifest',
  'icon.svg', 'miniapp.i18n.json', 'locales/en.json', 'ledger.html', 'ledger.js', 'ledger-ui.js'
]);

// ==========================================
// CANONICAL CONSTANTS
// ==========================================
const CONSTANTS = {
  alpha: 0.034,           // Tyrone Coupling Constant
  coherence: 0.99997,     // System Coherence
  f_carrier: 1.249,       // Carrier Frequency (kHz)
  f_purr: 0.832,          // Purr Frequency (kHz)
  scm_lock: 0.8382,       // SCM Lock Value
  twins: 42               // Infinite Possibilities
};

const DATA_SOURCES = [
  { id: 'simulation', type: 'simulation', label: 'Live simulator baseline' },
  { id: 'sample-flight', type: 'sample', label: 'Sample: nominal flight' },
  { id: 'sample-maxq', type: 'sample', label: 'Sample: Max-Q stress' },
  { id: 'node-server', type: 'api', endpoint: '/api/telemetry/current', label: 'Node server / current' },
  { id: 'python-server', type: 'api', endpoint: '/api/telemetry/current', label: 'Python server / current' }
];

/**
 * TelemetryPoint
 * Single telemetry data point
 */
class TelemetryPoint {
  constructor({
    timestamp,
    x,
    y,
    z,
    vx = 0.0,
    vy = 0.0,
    vz = 0.0,
    lv_stab = 0.0,
    v_vel = 0.0,
    q_ent = 0.0
  }) {
    this.timestamp = timestamp;
    this.x = x;
    this.y = y;
    this.z = z;
    this.vx = vx;
    this.vy = vy;
    this.vz = vz;
    this.lv_stab = lv_stab;
    this.v_vel = v_vel;
    this.q_ent = q_ent;
  }

  toDict() {
    return {
      timestamp: this.timestamp,
      x: this.x,
      y: this.y,
      z: this.z,
      vx: this.vx,
      vy: this.vy,
      vz: this.vz,
      lv_stab: this.lv_stab,
      v_vel: this.v_vel,
      q_ent: this.q_ent
    };
  }
}

/**
 * QuantumVerificationEngine
 * Quantum-inspired verification system for telemetry data.
 * Implements Mirrored Bell State correlation algorithm.
 */
class QuantumVerificationEngine {
  constructor(coherenceThreshold = 0.95) {
    this.coherenceThreshold = coherenceThreshold;
    this.primaryBuffer = [];
    this.mirroredBuffer = [];
    this.maxBufferSize = 100;
  }

  generateMirroredState(primaryValue, noise) {
    return primaryValue - (noise * CONSTANTS.alpha);
  }

  calculateCoherence() {
    if (this.primaryBuffer.length < 2) {
      return CONSTANTS.coherence;
    }

    try {
      const n = this.primaryBuffer.length;
      const meanP = this.primaryBuffer.reduce((a, b) => a + b, 0) / n;
      const meanM = this.mirroredBuffer.reduce((a, b) => a + b, 0) / n;

      let numerator = 0;
      let denomP = 0;
      let denomM = 0;

      for (let i = 0; i < n; i++) {
        const dp = this.primaryBuffer[i] - meanP;
        const dm = this.mirroredBuffer[i] - meanM;
        numerator += dp * dm;
        denomP += dp * dp;
        denomM += dm * dm;
      }

      if (denomP === 0 || denomM === 0) return CONSTANTS.coherence;
      return numerator / Math.sqrt(denomP * denomM);
    } catch (err) {
      return CONSTANTS.coherence;
    }
  }

  updateBuffers(primary, mirrored) {
    this.primaryBuffer.push(primary);
    this.mirroredBuffer.push(mirrored);

    if (this.primaryBuffer.length > this.maxBufferSize) {
      this.primaryBuffer.shift();
      this.mirroredBuffer.shift();
    }
  }

  verifyState() {
    const coherence = this.calculateCoherence();
    return {
      coherence,
      quantum_fidelity: CONSTANTS.coherence * 100,
      anomaly_detected: coherence < this.coherenceThreshold,
      verification_status: coherence >= this.coherenceThreshold ? 'VERIFIED' : 'ANOMALY',
      buffer_size: this.primaryBuffer.length
    };
  }
}

/**
 * VectorTrackerSimulator
 * Vector trajectory simulator with quantum verification.
 * Simulates NASA Artemis launch profile.
 */
class VectorTrackerSimulator {
  constructor() {
    this.currentTime = 0.0;
    this.dt = 0.1;
    this.maxTime = 120.0;
    this.verifier = new QuantumVerificationEngine();
    this.trajectoryHistory = [];
  }

  generateNoise(t) {
    const intensity = Math.exp(-((t - 70) ** 2) / (2 * 15 * 15)) * 5.0;
    return (Math.random() - 0.5) * intensity;
  }

  calculateIdealTrajectory(t) {
    const z = 0.5 * 9.8 * (t ** 2) / 100;
    const x = 20 * Math.sin(t / 20);
    const y = 20 * Math.cos(t / 20);
    return [x, y, z];
  }

  vectorNorm(v) {
    return Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
  }

  calculateLoadStability(primary, mirrored) {
    const dx = primary[0] - mirrored[0];
    const dy = primary[1] - mirrored[1];
    const dz = primary[2] - mirrored[2];
    const deviation = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const magnitude = this.vectorNorm(mirrored);

    if (magnitude === 0) return 1.0;
    let stability = 1.0 - (deviation / magnitude);
    return Math.max(Math.min(stability, 1.0), 0.0);
  }

  step() {
    const t = this.currentTime;
    const [xIdeal, yIdeal, zIdeal] = this.calculateIdealTrajectory(t);
    const noise = this.generateNoise(t);

    const xPrimary = xIdeal + noise;
    const yPrimary = yIdeal + noise * 0.8;
    const zPrimary = zIdeal + noise * 0.5;

    const xMirrored = this.verifier.generateMirroredState(xIdeal, noise);
    const yMirrored = this.verifier.generateMirroredState(yIdeal, noise * 0.8);
    const zMirrored = this.verifier.generateMirroredState(zIdeal, noise * 0.5);

    const primaryVector = [xPrimary, yPrimary, zPrimary];
    const mirroredVector = [xMirrored, yMirrored, zMirrored];

    const lvStab = this.calculateLoadStability(primaryVector, mirroredVector);
    const vVel = Math.random() * 2.0 + 1.0;

    this.verifier.updateBuffers(
      this.vectorNorm(primaryVector),
      this.vectorNorm(mirroredVector)
    );

    const verification = this.verifier.verifyState();
    const qEnt = verification.coherence * 100;

    const telemetry = new TelemetryPoint({
      timestamp: t,
      x: xPrimary,
      y: yPrimary,
      z: zPrimary,
      vx: vVel,
      vy: 0.0,
      vz: (9.8 * t) / 100,
      lv_stab: lvStab,
      v_vel: vVel,
      q_ent: qEnt
    });

    this.trajectoryHistory.push(telemetry);

    if (this.trajectoryHistory.length > 500) {
      this.trajectoryHistory.shift();
    }

    this.currentTime += this.dt;
    if (this.currentTime > this.maxTime) {
      this.currentTime = 0.0;
      this.trajectoryHistory = [];
    }

    return telemetry;
  }

  getCurrentState() {
    if (this.trajectoryHistory.length === 0) return {};
    const latest = this.trajectoryHistory[this.trajectoryHistory.length - 1];
    const verification = this.verifier.verifyState();

    return {
      telemetry: latest.toDict(),
      verification,
      constants: CONSTANTS,
      history_size: this.trajectoryHistory.length,
      simulation_time: this.currentTime
    };
  }
}

/**
 * VectorTrackerServer
 * HTTP server for Vector-Tracker system.
 * Provides REST API endpoints.
 */
class VectorTrackerServer {
  constructor(host = '127.0.0.1', port = 8080) {
    this.host = host;
    this.port = port;
    this.simulator = new VectorTrackerSimulator();
    this.circuit = { initialized: false, primary: [1, 0], mirrored: [1, 0], gates: [], operations: 0 };
    this.server = null;
  }

  circuitState() {
    return { ...this.circuit, coupling: CONSTANTS.alpha, primary: [...this.circuit.primary], mirrored: [...this.circuit.mirrored], gates: [...this.circuit.gates] };
  }

  sendJson(res, obj, statusCode = 200) {
    const origin = res.req?.headers?.origin;
    const headers = {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    };
    if (ALLOWED_ORIGINS.has(origin)) {
      headers['Access-Control-Allow-Origin'] = origin;
      headers['Access-Control-Allow-Methods'] = 'GET, OPTIONS';
      headers['Access-Control-Allow-Headers'] = 'Accept, Content-Type';
      headers.Vary = 'Origin';
    }
    res.writeHead(statusCode, headers);
    res.end(JSON.stringify(obj));
  }

  sendHtml(res, filePath) {
    fs.readFile(filePath, 'utf8', (err, data) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Dashboard file not found: index.html');
      } else {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(data);
      }
    });
  }

  sendPrometheus(res) {
    const state = this.simulator.getCurrentState();
    const telemetry = state.telemetry || {};
    const verification = state.verification || {};
    const body = [
      '# HELP vector_tracker_lv_stab Load stability',
      '# TYPE vector_tracker_lv_stab gauge',
      `vector_tracker_lv_stab ${telemetry.lv_stab || 0}`,
      '# HELP vector_tracker_v_vel Vector velocity',
      '# TYPE vector_tracker_v_vel gauge',
      `vector_tracker_v_vel ${telemetry.v_vel || 0}`,
      '# HELP vector_tracker_q_ent Quantum synchronization confidence',
      '# TYPE vector_tracker_q_ent gauge',
      `vector_tracker_q_ent ${telemetry.q_ent || 0}`,
      '# HELP vector_tracker_coherence Mirrored-state coherence',
      '# TYPE vector_tracker_coherence gauge',
      `vector_tracker_coherence ${verification.coherence || 0}`
    ].join('\n') + '\n';
    const headers = { 'Content-Type': 'text/plain; version=0.0.4', 'Cache-Control': 'no-store' };
    const origin = res.req?.headers?.origin;
    if (ALLOWED_ORIGINS.has(origin)) { headers['Access-Control-Allow-Origin'] = origin; headers.Vary = 'Origin'; }
    res.writeHead(200, headers);
    res.end(body);
  }

  oscillatorModes(base) {
    return [[1, 1], [1, 2], [2, 2], [1, 3], [2, 3], [3, 3]].map(([n, m]) => ({ n, m, frequency_hz: Number((base * (n * n + m * m) / 5).toFixed(3)) }));
  }

  sendWav(res, frequency, duration, volume) {
    const sampleRate = 44100;
    const sampleCount = Math.floor(sampleRate * duration);
    const data = Buffer.alloc(sampleCount * 2);
    for (let index = 0; index < sampleCount; index += 1) {
      const fade = Math.min(1, index / (sampleRate * .02), (sampleCount - index) / (sampleRate * .02));
      data.writeInt16LE(Math.round(Math.sin(2 * Math.PI * frequency * index / sampleRate) * volume * fade * 32767), index * 2);
    }
    const header = Buffer.alloc(44);
    header.write('RIFF', 0); header.writeUInt32LE(36 + data.length, 4); header.write('WAVEfmt ', 8); header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22); header.writeUInt32LE(sampleRate, 24); header.writeUInt32LE(sampleRate * 2, 28);
    header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write('data', 36); header.writeUInt32LE(data.length, 40);
    const origin = res.req?.headers?.origin;
    const headers = { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' };
    if (ALLOWED_ORIGINS.has(origin)) { headers['Access-Control-Allow-Origin'] = origin; headers.Vary = 'Origin'; }
    res.writeHead(200, headers); res.end(Buffer.concat([header, data]));
  }

  handleRequest(req, res) {
    const parsedUrl = url.parse(req.url, true);
    const pathname = parsedUrl.pathname;
    const query = parsedUrl.query;

    if (req.method === 'OPTIONS') {
      this.sendJson(res, { ok: true });
      return;
    }
    if (req.method !== 'GET') {
      this.sendJson(res, { error: 'method_not_allowed' }, 405);
      return;
    }

    if (pathname === '/') {
      const dashboard = path.join(process.cwd(), 'index.html');
      if (!fs.existsSync(dashboard)) { this.sendJson(res, { error: 'dashboard_not_found' }, 404); return; }
      this.sendHtml(res, dashboard);
    } else if (pathname === '/api/telemetry/current') {
      const telemetry = this.simulator.step();
      this.sendJson(res, telemetry.toDict());
    } else if (pathname === '/api/telemetry/history') {
      const limit = parseInt(query.limit, 10) || 100;
      const history = this.simulator.trajectoryHistory
        .slice(-limit)
        .map(t => t.toDict());
      this.sendJson(res, { history, count: history.length });
    } else if (pathname === '/api/quantum/verify') {
      const verification = this.simulator.verifier.verifyState();
      this.sendJson(res, verification);
    } else if (pathname === '/api/state') {
      this.sendJson(res, this.simulator.getCurrentState());
    } else if (pathname === '/api/constants') {
      this.sendJson(res, CONSTANTS);
    } else if (pathname === '/api/sources') {
      this.sendJson(res, { sources: DATA_SOURCES, count: DATA_SOURCES.length });
    } else if (pathname === '/api/quantum/circuit') {
      this.sendJson(res, this.circuitState());
    } else if (pathname === '/api/diagnostics') {
      this.sendJson(res, { status: 'ready', tests: ['constants', 'telemetry-alignment', 'mirror-coupling', 'cnot-truth-table'], circuit: this.circuitState() });
    } else if (pathname === '/api/oscillator/health') {
      this.sendJson(res, { status: 'healthy', service: 'oscillator', port: this.port, model: 'n2-plus-m2-toy-demo' });
    } else if (pathname === '/api/oscillator/modes') {
      const base = Math.min(2000, Math.max(1, Number(query.base || 110)));
      if (!Number.isFinite(base)) { this.sendJson(res, { error: 'base must be numeric' }, 400); return; }
      this.sendJson(res, this.oscillatorModes(base));
    } else if (pathname === '/api/oscillator/wav') {
      const frequency = Math.min(2000, Math.max(40, Number(query.hz || 220)));
      const duration = Math.min(10, Math.max(.05, Number(query.duration || 3)));
      const volume = Math.min(.45, Math.max(0, Number(query.volume || .3)));
      if (![frequency, duration, volume].every(Number.isFinite)) { this.sendJson(res, { error: 'hz, duration, and volume must be numeric' }, 400); return; }
      this.sendWav(res, frequency, duration, volume);
    } else if (pathname === '/metrics') {
      this.sendPrometheus(res);
    } else if (pathname === '/health') {
      this.sendJson(res, {
        status: 'healthy',
        coherence: CONSTANTS.coherence,
        twins: CONSTANTS.twins,
        timestamp: new Date().toISOString()
      });
    } else {
      let relative;
      try { relative = decodeURIComponent(pathname.replace(/^\/+/, '')); } catch (error) { relative = ''; }
      const root = path.resolve(process.cwd());
      const requested = path.resolve(root, relative);
      const insideRoot = requested.startsWith(`${root}${path.sep}`);
      if (PUBLIC_FILES.has(relative) && insideRoot && fs.existsSync(requested) && fs.statSync(requested).isFile()) {
        const types = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
        res.writeHead(200, { 'Content-Type': types[path.extname(requested)] || 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        fs.createReadStream(requested).pipe(res);
      } else {
        this.sendJson(res, { error: 'not_found' }, 404);
      }
    }
  }

  startSimulationLoop() {
    setInterval(() => {
      this.simulator.step();
    }, 100);
  }

  run() {
    console.log('='.repeat(80));
    console.log('🚀 VECTOR-TRACKER SOVEREIGN SERVER v2.0');
    console.log('='.repeat(80));
    console.log('Commander: Tyrone J Power Ω');
    console.log(`Coherence: ${CONSTANTS.coherence}`);
    console.log(`Twins: ${CONSTANTS.twins}`);
    console.log(`Server: http://${this.host}:${this.port}`);
    console.log('='.repeat(80));

    this.startSimulationLoop();
    this.server = http.createServer((req, res) => this.handleRequest(req, res));
    this.server.listen(this.port, this.host);
  }
}

// ==========================================
// Main Entry Point
// ==========================================
function main() {
  const args = process.argv.slice(2);
  let host = '127.0.0.1';
  let port = 8080;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--host' && args[i + 1]) {
      host = args[i + 1];
      i++;
    } else if (args[i] === '--port' && args[i + 1]) {
      port = parseInt(args[i + 1], 10);
      i++;
    }
  }

  const server = new VectorTrackerServer(host, port);
  server.run();
}

if (require.main === module) {
  main();
}

module.exports = {
  TelemetryPoint,
  QuantumVerificationEngine,
  VectorTrackerSimulator,
  VectorTrackerServer,
  CONSTANTS,
  DATA_SOURCES
};
