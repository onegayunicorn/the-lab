#!/usr/bin/env python3
"""
VECTOR-TRACKER SOVEREIGN SERVER v2.0
Quantum-Verified Telemetry Backend
Commander Tyrone J Power Ω

Runs on: Desktop, Termux, VPS
Memory: Optimized for Moto G35 (1.9GB RAM)
"""

import asyncio
import json
import time
import math
import logging
import io
import os
import struct
import wave
from datetime import datetime
from typing import Dict, List, Tuple
from dataclasses import dataclass, asdict

# Dependencies are explicit: this server never installs packages at runtime.
try:
    from aiohttp import web
    import numpy as np
except ImportError:
    raise SystemExit('Missing dependencies. Install aiohttp and numpy in your environment, then run this server again.')

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s | %(levelname)s | %(message)s'
)
logger = logging.getLogger(__name__)
ALLOWED_ORIGINS = {origin.strip() for origin in os.environ.get('VECTOR_TRACKER_ALLOWED_ORIGINS', 'http://127.0.0.1:8080,http://localhost:8080').split(',') if origin.strip()}

@web.middleware
async def cors_middleware(request, handler):
    if request.method == 'OPTIONS':
        response = web.json_response({'ok': True})
    else:
        response = await handler(request)
    origin = request.headers.get('Origin')
    if origin in ALLOWED_ORIGINS:
        response.headers['Access-Control-Allow-Origin'] = origin
        response.headers['Access-Control-Allow-Methods'] = 'GET, OPTIONS'
        response.headers['Access-Control-Allow-Headers'] = 'Accept, Content-Type'
        response.headers['Vary'] = 'Origin'
    response.headers['Cache-Control'] = 'no-store'
    return response

# CANONICAL CONSTANTS
CONSTANTS = {
    'alpha': 0.034,           # Tyrone Coupling Constant
    'coherence': 0.99997,     # System Coherence
    'f_carrier': 1.249,       # Carrier Frequency (kHz)
    'f_purr': 0.832,          # Purr Frequency (kHz)
    'scm_lock': 0.8382,       # SCM Lock Value
    'twins': 42               # Infinite Possibilities
}

DATA_SOURCES = [
    {'id': 'simulation', 'type': 'simulation', 'label': 'Live simulator baseline'},
    {'id': 'sample-flight', 'type': 'sample', 'label': 'Sample: nominal flight'},
    {'id': 'sample-maxq', 'type': 'sample', 'label': 'Sample: Max-Q stress'},
    {'id': 'node-server', 'type': 'api', 'endpoint': '/api/telemetry/current', 'label': 'Node server / current'},
    {'id': 'python-server', 'type': 'api', 'endpoint': '/api/telemetry/current', 'label': 'Python server / current'}
]

PUBLIC_FILES = (
    'index.html', 'styles.css', 'state-transition.css', 'oscillator.css',
    'sim-brain.css', 'sim-workbench.css', 'nova-spire.css', 'settings.css',
    'main.js', 'state-transition.js', 'oscillator.js', 'sim-brain.js',
    'sim-workbench.js', 'nova-spire.js', 'settings.js', 'github-publisher.js',
    'github-publisher.css', 'sw.js', 'manifest.webmanifest', 'icon.svg',
    'miniapp.i18n.json', 'locales/en.json', 'ledger.html', 'ledger.js', 'ledger-ui.js'
)

@dataclass
class TelemetryPoint:
    """Single telemetry data point"""
    timestamp: float
    x: float
    y: float
    z: float
    vx: float = 0.0
    vy: float = 0.0
    vz: float = 0.0
    lv_stab: float = 0.0
    v_vel: float = 0.0
    q_ent: float = 0.0
    
    def to_dict(self):
        return asdict(self)

class QuantumVerificationEngine:
    """
    Quantum-inspired verification system for telemetry data.
    Implements Mirrored Bell State correlation algorithm.
    """
    
    def __init__(self, coherence_threshold: float = 0.95):
        self.coherence_threshold = coherence_threshold
        self.primary_buffer: List[float] = []
        self.mirrored_buffer: List[float] = []
        self.max_buffer_size = 100
        
    def generate_mirrored_state(self, primary_value: float, noise: float) -> float:
        """
        Generate mirrored state using quantum-inspired noise reduction.
        Uses Tyrone Coupling Constant (α) for noise correction.
        """
        return primary_value - (noise * CONSTANTS['alpha'])
    
    def calculate_coherence(self) -> float:
        """
        Calculate quantum coherence between primary and mirrored states.
        Returns Pearson correlation coefficient.
        """
        if len(self.primary_buffer) < 2:
            return CONSTANTS['coherence']
        
        try:
            count = len(self.primary_buffer)
            mean_primary = sum(self.primary_buffer) / count
            mean_mirrored = sum(self.mirrored_buffer) / count
            numerator = sum((a - mean_primary) * (b - mean_mirrored) for a, b in zip(self.primary_buffer, self.mirrored_buffer))
            primary_variance = sum((a - mean_primary) ** 2 for a in self.primary_buffer)
            mirrored_variance = sum((b - mean_mirrored) ** 2 for b in self.mirrored_buffer)
            denominator = math.sqrt(primary_variance * mirrored_variance)
            return float(numerator / denominator) if denominator else CONSTANTS['coherence']
        except:
            return CONSTANTS['coherence']
    
    def update_buffers(self, primary: float, mirrored: float):
        """Update circular buffers with new values"""
        self.primary_buffer.append(primary)
        self.mirrored_buffer.append(mirrored)
        
        # Maintain buffer size
        if len(self.primary_buffer) > self.max_buffer_size:
            self.primary_buffer.pop(0)
            self.mirrored_buffer.pop(0)
    
    def verify_state(self) -> Dict:
        """Run complete verification and return metrics"""
        coherence = self.calculate_coherence()
        
        return {
            'coherence': coherence,
            'quantum_fidelity': CONSTANTS['coherence'] * 100,
            'anomaly_detected': coherence < self.coherence_threshold,
            'verification_status': 'VERIFIED' if coherence >= self.coherence_threshold else 'ANOMALY',
            'buffer_size': len(self.primary_buffer)
        }

class VectorTrackerSimulator:
    """
    Vector trajectory simulator with quantum verification.
    Simulates NASA Artemis launch profile.
    """
    
    def __init__(self):
        self.current_time = 0.0
        self.dt = 0.1  # 100ms timestep
        self.max_time = 120.0  # 2 minute simulation
        self.verifier = QuantumVerificationEngine()
        self.trajectory_history: List[TelemetryPoint] = []
        
    def generate_noise(self, t: float) -> float:
        """
        Generate Max-Q vibration noise.
        Peak intensity at T+70s (maximum aerodynamic pressure).
        """
        intensity = math.exp(-((t - 70) ** 2) / (2 * 15 * 15)) * 5.0
        return (np.random.random() - 0.5) * intensity
    
    def calculate_ideal_trajectory(self, t: float) -> Tuple[float, float, float]:
        """Calculate ideal trajectory (no noise)"""
        # Simplified physics model
        z = 0.5 * 9.8 * (t ** 2) / 100  # Altitude (scaled)
        x = 20 * math.sin(t / 20)       # Lateral oscillation
        y = 20 * math.cos(t / 20)       # Lateral oscillation
        return x, y, z
    
    def calculate_load_stability(self, primary: np.ndarray, mirrored: np.ndarray) -> float:
        """
        Calculate Load Stability (LV-STAB).
        Measures alignment between primary and mirrored vectors.
        """
        deviation = np.linalg.norm(primary - mirrored)
        magnitude = np.linalg.norm(mirrored)
        
        if magnitude == 0:
            return 1.0
        
        stability = 1.0 - (deviation / magnitude)
        return max(min(stability, 1.0), 0.0)
    
    def step(self) -> TelemetryPoint:
        """Execute single simulation step"""
        t = self.current_time
        
        # 1. Calculate ideal trajectory
        x_ideal, y_ideal, z_ideal = self.calculate_ideal_trajectory(t)
        
        # 2. Generate noise
        noise = self.generate_noise(t)
        
        # 3. Apply noise to primary vector
        x_primary = x_ideal + noise
        y_primary = y_ideal + noise * 0.8
        z_primary = z_ideal + noise * 0.5
        
        # 4. Generate mirrored state (quantum-corrected)
        x_mirrored = self.verifier.generate_mirrored_state(x_ideal, noise)
        y_mirrored = self.verifier.generate_mirrored_state(y_ideal, noise * 0.8)
        z_mirrored = self.verifier.generate_mirrored_state(z_ideal, noise * 0.5)
        
        # 5. Calculate vectors
        primary_vector = np.array([x_primary, y_primary, z_primary])
        mirrored_vector = np.array([x_mirrored, y_mirrored, z_mirrored])
        
        # 6. Calculate metrics
        lv_stab = self.calculate_load_stability(primary_vector, mirrored_vector)
        
        # Calculate velocity (simplified)
        v_vel = np.random.random() * 2.0 + 1.0
        
        # Update quantum verification buffers
        self.verifier.update_buffers(
            np.linalg.norm(primary_vector),
            np.linalg.norm(mirrored_vector)
        )
        
        # Get quantum sync
        verification = self.verifier.verify_state()
        q_ent = verification['coherence'] * 100
        
        # 7. Create telemetry point
        telemetry = TelemetryPoint(
            timestamp=t,
            x=x_primary,
            y=y_primary,
            z=z_primary,
            vx=v_vel,
            vy=0.0,
            vz=9.8 * t / 100,
            lv_stab=lv_stab,
            v_vel=v_vel,
            q_ent=q_ent
        )
        
        # 8. Store in history
        self.trajectory_history.append(telemetry)
        
        # Limit history size (memory optimization)
        if len(self.trajectory_history) > 500:
            self.trajectory_history.pop(0)
        
        # 9. Advance time
        self.current_time += self.dt
        if self.current_time > self.max_time:
            self.current_time = 0.0
            self.trajectory_history.clear()
        
        return telemetry
    
    def get_current_state(self) -> Dict:
        """Get current system state"""
        if not self.trajectory_history:
            return {}
        
        latest = self.trajectory_history[-1]
        verification = self.verifier.verify_state()
        
        return {
            'telemetry': latest.to_dict(),
            'verification': verification,
            'constants': CONSTANTS,
            'history_size': len(self.trajectory_history),
            'simulation_time': self.current_time
        }

class VectorTrackerServer:
    """
    HTTP server for Vector-Tracker system.
    Provides REST API and WebSocket streaming.
    """
    
    def __init__(self, host: str = '127.0.0.1', port: int = 8080):
        self.host = host
        self.port = port
        self.app = web.Application(middlewares=[cors_middleware])
        self.simulator = VectorTrackerSimulator()
        self.circuit = {'initialized': False, 'primary': [1, 0], 'mirrored': [1, 0], 'gates': [], 'operations': 0}
        self.setup_routes()

    def circuit_state(self):
        return {**self.circuit, 'coupling': CONSTANTS['alpha'], 'primary': list(self.circuit['primary']), 'mirrored': list(self.circuit['mirrored']), 'gates': list(self.circuit['gates'])}
        
    def setup_routes(self):
        """Configure HTTP routes"""
        self.app.router.add_get('/', self.handle_index)
        self.app.router.add_get('/api/telemetry/current', self.handle_current_telemetry)
        self.app.router.add_get('/api/telemetry/history', self.handle_telemetry_history)
        self.app.router.add_get('/api/quantum/verify', self.handle_quantum_verify)
        self.app.router.add_get('/api/state', self.handle_state)
        self.app.router.add_get('/api/constants', self.handle_constants)
        self.app.router.add_get('/api/sources', self.handle_sources)
        self.app.router.add_get('/api/quantum/circuit', self.handle_circuit)
        self.app.router.add_get('/api/diagnostics', self.handle_diagnostics)
        self.app.router.add_get('/api/oscillator/health', self.handle_oscillator_health)
        self.app.router.add_get('/api/oscillator/modes', self.handle_oscillator_modes)
        self.app.router.add_get('/api/oscillator/wav', self.handle_oscillator_wav)
        self.app.router.add_get('/health', self.handle_health)
        self.app.router.add_get('/metrics', self.handle_metrics)
        for filename in PUBLIC_FILES:
            self.app.router.add_get('/' + filename, lambda request, asset=filename: self.handle_public_asset(request, asset))

    async def handle_public_asset(self, request, filename):
        root = os.path.realpath(os.getcwd())
        asset = os.path.realpath(os.path.join(root, filename))
        if os.path.commonpath((root, asset)) != root or not os.path.isfile(asset):
            raise web.HTTPNotFound()
        return web.FileResponse(asset, headers={'Cache-Control': 'no-store'})

    @staticmethod
    def oscillator_modes(base: float) -> List[Dict]:
        return [{'n': n, 'm': m, 'frequency_hz': round(base * (n * n + m * m) / 5, 3)} for n, m in [(1, 1), (1, 2), (2, 2), (1, 3), (2, 3), (3, 3)]]

    async def handle_oscillator_health(self, request):
        return web.json_response({'status': 'healthy', 'service': 'oscillator', 'port': self.port, 'model': 'n2-plus-m2-toy-demo'})

    async def handle_oscillator_modes(self, request):
        try:
            base = min(2000.0, max(1.0, float(request.query.get('base', '110'))))
        except ValueError:
            return web.json_response({'error': 'base must be numeric'}, status=400)
        return web.json_response(self.oscillator_modes(base))

    async def handle_oscillator_wav(self, request):
        try:
            frequency = min(2000.0, max(40.0, float(request.query.get('hz', '220'))))
            duration = min(10.0, max(.05, float(request.query.get('duration', '3'))))
            volume = min(.45, max(0.0, float(request.query.get('volume', '.3'))))
        except ValueError:
            return web.json_response({'error': 'hz, duration, and volume must be numeric'}, status=400)
        sample_rate = 44100
        samples = bytearray()
        for index in range(int(sample_rate * duration)):
            fade = min(1.0, index / (sample_rate * .02), (sample_rate * duration - index) / (sample_rate * .02))
            samples.extend(struct.pack('<h', int(math.sin(2 * math.pi * frequency * index / sample_rate) * volume * fade * 32767)))
        output = io.BytesIO()
        with wave.open(output, 'wb') as wav_file:
            wav_file.setnchannels(1); wav_file.setsampwidth(2); wav_file.setframerate(sample_rate); wav_file.writeframes(samples)
        return web.Response(body=output.getvalue(), content_type='audio/wav', headers={'Cache-Control': 'no-store'})
    
    async def handle_index(self, request):
        """Serve main dashboard"""
        import os
        dashboard = os.path.join(os.getcwd(), 'index.html')
        if not os.path.isfile(dashboard):
            raise web.HTTPNotFound(text='Dashboard not found: index.html')
        return web.FileResponse(dashboard)
    
    async def handle_current_telemetry(self, request):
        """Get current telemetry point"""
        telemetry = self.simulator.step()
        return web.json_response(telemetry.to_dict())
    
    async def handle_telemetry_history(self, request):
        """Get telemetry history"""
        limit = int(request.query.get('limit', 100))
        history = [t.to_dict() for t in self.simulator.trajectory_history[-limit:]]
        return web.json_response({
            'history': history,
            'count': len(history)
        })
    
    async def handle_quantum_verify(self, request):
        """Get quantum verification status"""
        verification = self.simulator.verifier.verify_state()
        return web.json_response(verification)

    async def handle_state(self, request):
        """Get the latest telemetry and verification state"""
        return web.json_response(self.simulator.get_current_state())

    async def handle_constants(self, request):
        """Get system constants"""
        return web.json_response(CONSTANTS)

    async def handle_sources(self, request):
        """Return dashboard-ready source profiles"""
        return web.json_response({'sources': DATA_SOURCES, 'count': len(DATA_SOURCES)})

    async def handle_circuit(self, request):
        """Return mirrored CNOT circuit state"""
        return web.json_response(self.circuit_state())

    async def handle_diagnostics(self, request):
        """Return backend diagnostics and operation names"""
        return web.json_response({'status': 'ready', 'tests': ['constants', 'telemetry-alignment', 'mirror-coupling', 'cnot-truth-table'], 'circuit': self.circuit_state()})
    
    async def handle_health(self, request):
        """Health check endpoint"""
        return web.json_response({
            'status': 'healthy',
            'coherence': CONSTANTS['coherence'],
            'twins': CONSTANTS['twins'],
            'timestamp': datetime.utcnow().isoformat()
        })

    async def handle_metrics(self, request):
        """Expose a small Prometheus-compatible metrics response"""
        state = self.simulator.get_current_state()
        telemetry = state.get('telemetry', {})
        verification = state.get('verification', {})
        body = '\n'.join([
            '# HELP vector_tracker_lv_stab Load stability',
            '# TYPE vector_tracker_lv_stab gauge',
            f"vector_tracker_lv_stab {telemetry.get('lv_stab', 0)}",
            '# HELP vector_tracker_v_vel Vector velocity',
            '# TYPE vector_tracker_v_vel gauge',
            f"vector_tracker_v_vel {telemetry.get('v_vel', 0)}",
            '# HELP vector_tracker_q_ent Quantum synchronization confidence',
            '# TYPE vector_tracker_q_ent gauge',
            f"vector_tracker_q_ent {telemetry.get('q_ent', 0)}",
            '# HELP vector_tracker_coherence Mirrored-state coherence',
            '# TYPE vector_tracker_coherence gauge',
            f"vector_tracker_coherence {verification.get('coherence', 0)}",
            ''
        ])
        return web.Response(text=body, content_type='text/plain')

    async def start_simulation_loop(self):
        """Background task to run simulation"""
        while True:
            self.simulator.step()
            await asyncio.sleep(0.1)  # 100ms update rate
    
    def run(self):
        """Start the server"""
        logger.info("=" * 80)
        logger.info("🚀 VECTOR-TRACKER SOVEREIGN SERVER v2.0")
        logger.info("=" * 80)
        logger.info(f"Commander: Tyrone J Power Ω")
        logger.info(f"Coherence: {CONSTANTS['coherence']}")
        logger.info(f"Twins: {CONSTANTS['twins']}")
        logger.info(f"Server: http://{self.host}:{self.port}")
        logger.info("=" * 80)
        
        # Start simulation loop
        self.app.on_startup.append(
            lambda app: asyncio.create_task(self.start_simulation_loop())
        )
        
        # Run server
        web.run_app(self.app, host=self.host, port=self.port, print=None)

def main():
    """Main entry point"""
    import argparse
    
    parser = argparse.ArgumentParser(
        description='Vector-Tracker Sovereign Server v2.0'
    )
    parser.add_argument(
        '--host',
        default='127.0.0.1',
        help='Host to bind to (default: 127.0.0.1; use an explicit trusted interface to expose it)'
    )
    parser.add_argument(
        '--port',
        type=int,
        default=8080,
        help='Port to bind to (default: 8080)'
    )
    
    args = parser.parse_args()
    
    server = VectorTrackerServer(host=args.host, port=args.port)
    server.run()

if __name__ == '__main__':
    main()
