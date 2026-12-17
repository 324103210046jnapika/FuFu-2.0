import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PREVIEW_PORT = 4181;
const PREVIEW_URL = `http://127.0.0.1:${PREVIEW_PORT}`;
const CDP_PORT = 9243;
const PROFILE_DIR = path.resolve('node_modules/.cache/fufu-benchmark-profile');

const args = new Set(process.argv.slice(2));
const modeArg = process.argv.find((a) => a.startsWith('--mode='))?.split('=')[1] ?? 'both';
const runCpu = modeArg === 'cpu' || modeArg === 'both';
const runGpu = modeArg === 'gpu' || modeArg === 'both';

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (evt) => {
      const msg = JSON.parse(evt.data);
      if (msg.id) {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) entry.reject(new Error(JSON.stringify(msg.error)));
          else entry.resolve(msg.result);
        }
      }
    });
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() {
    this.ws.close();
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHttp(url) {
  for (let i = 0; i < 40; i += 1) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {}
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function waitForDevTools(port) {
  for (let i = 0; i < 40; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const pages = await res.json();
        const page = pages.find((p) => p.type === 'page') || pages[0];
        if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
      }
    } catch {}
    await sleep(200);
  }
  throw new Error('Timed out waiting for Edge DevTools');
}

async function evalJs(cdp, expression) {
  const res = await cdp.send('Runtime.evaluate', {
    expression: `(async () => { ${expression} })()`,
    awaitPromise: true,
    returnByValue: true,
  });
  if (res.exceptionDetails) {
    throw new Error(`JS Eval failed: ${JSON.stringify(res.exceptionDetails)}`);
  }
  return res.result?.value;
}

async function benchmarkViewport(cdp, viewport) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: viewport.width,
    height: viewport.height,
    deviceScaleFactor: 1,
    mobile: false,
  });

  await cdp.send('Page.navigate', { url: `${PREVIEW_URL}/studio?debug=1` });
  await sleep(1600);

  // Inspect GPU & renderer capabilities exposed by WebGL / browser
  const gpuInfo = await evalJs(cdp, `
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    let renderer = 'unavailable';
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      renderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    }
    return {
      webglRenderer: renderer,
      devicePixelRatio: window.devicePixelRatio,
      hardwareConcurrency: navigator.hardwareConcurrency || null,
      hasPerformanceMemory: !!(performance && performance.memory),
    };
  `);

  const measureRafWindow = async (durationMs) =>
    evalJs(
      cdp,
      `
      const intervals = [];
      let last = performance.now();
      let dropped = 0;
      const start = last;
      await new Promise((resolve) => {
        const step = (now) => {
          const dt = now - last;
          last = now;
          intervals.push(dt);
          if (dt > 34) dropped++;
          if (now - start >= ${durationMs}) resolve();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
      const sorted = [...intervals].sort((a, b) => a - b);
      const avg = intervals.reduce((a, b) => a + b, 0) / Math.max(1, intervals.length);
      const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] || 0;
      const diagText = document.querySelector('aside[aria-label="Developer performance and tracking diagnostics"]')?.textContent || '';
      const renderMatch = diagText.match(/Canvas Render \\(avg \\/ p95\\)\\s*([0-9.]+)\\s*\\/\\s*p95\\s*([0-9.]+)\\s*ms/);
      const memMatch = diagText.match(/\\(([0-9.]+)\\s*KB/);
      const heapMb = performance.memory ? Math.round((performance.memory.usedJSHeapSize / (1024 * 1024)) * 10) / 10 : null;
      return {
        frames: intervals.length,
        avgFps: Math.round((1000 / Math.max(1, avg)) * 10) / 10,
        avgFrameTimeMs: Math.round(avg * 100) / 100,
        p95FrameTimeMs: Math.round(p95 * 100) / 100,
        droppedFrames: dropped,
        engineAvgRenderMs: renderMatch ? Number(renderMatch[1]) : null,
        engineP95RenderMs: renderMatch ? Number(renderMatch[2]) : null,
        historyMemoryKb: memMatch ? Number(memMatch[1]) : null,
        jsHeapUsedMb: heapMb,
      };
    `,
    );

  // Dismiss quick guide before pointer wipes so canvas center stays unobstructed
  await evalJs(cdp, `
    const gotIt = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Got It');
    if (gotIt) gotIt.click();
  `);
  await sleep(150);

  // Measure synthetic CV filter + gesture pipeline latency only when dev server source modules are reachable (vite dev),
  // or fall back cleanly on vite preview.
  const syntheticCvLatency = await evalJs(cdp, `
    try {
      const devCheck = await fetch('http://localhost:5173/src/features/gestures/oneEuroFilter.ts');
      if (!devCheck.ok) return { note: 'Run with Vite dev server for module-level CV microbenchmark' };
      const { OneEuroPointFilter } = await import('http://localhost:5173/src/features/gestures/oneEuroFilter.ts');
      const { GestureRecognizer } = await import('http://localhost:5173/src/features/gestures/gestureRecognizer.ts');
      const { PalmRefogController } = await import('http://localhost:5173/src/features/gestures/palmRefogController.ts');
      const filter = new OneEuroPointFilter();
      const rec = new GestureRecognizer();
      const palm = new PalmRefogController();
      palm.grantPermission(0);
      const lms = Array.from({ length: 21 }, (_, idx) => ({
        x: 0.5 + (idx === 8 ? 0.02 : 0.01 * (idx % 5)),
        y: 0.5 - (idx === 8 ? 0.22 : 0.02 * Math.floor(idx / 5)),
        z: 0,
      }));
      const t0 = performance.now();
      for (let i = 0; i < 120; i++) {
        lms[8].x = 0.25 + (i / 120) * 0.5;
        filter.filter(lms[8].x, lms[8].y, i * 16.6, 2.5, 16);
        const out = rec.evaluate('h0', lms, 0.92, i * 16.6, 0.32, 0.8);
        palm.evaluate({
          nowMs: i * 16.6,
          cameraActive: true,
          handsCount: 1,
          primaryHand: {
            index: 0,
            handedness: 'Right',
            confidence: 0.92,
            landmarks: lms,
            rawLandmarks: lms,
            indexTip: lms[8],
            rawTip: lms[8],
            palmCenter: lms[9],
            rawPalmCenter: lms[9],
            videoAspect: 4 / 3,
            gesture: out.gesture,
            transitionReason: out.reason,
            pinchDistanceNorm: 0.8,
            isPinching: false,
            palmHoldProgress: 0,
            isPalmRefogging: false,
          },
        });
      }
      const elapsed = performance.now() - t0;
      return {
        framesEvaluated: 120,
        avgCvLogicMsPerFrame: Math.round((elapsed / 120) * 1000) / 1000,
      };
    } catch {
      return { note: 'CV microbenchmark skipped (preview origin cross-module)' };
    }
  `);

  // 1. Baseline Idle
  const idle = await measureRafWindow(1100);

  // 2. Continuous Pointer Wiping + Frame Measurement in parallel
  const canvasBox = await evalJs(cdp, `
    const r = document.querySelector('canvas[aria-label="Interactive condensed glass surface"]')?.getBoundingClientRect();
    return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
  `);

  const wipePromise = (async () => {
    const startX = canvasBox.x + canvasBox.w * 0.2;
    const endX = canvasBox.x + canvasBox.w * 0.8;
    const cy = canvasBox.y + canvasBox.h * 0.45;
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: startX, y: cy, button: 'none' });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: startX, y: cy, button: 'left', clickCount: 1 });
    for (let i = 1; i <= 36; i++) {
      const t = i / 36;
      const x = startX + (endX - startX) * t;
      const y = cy + Math.sin(t * Math.PI * 3) * 48;
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x,
        y,
        button: 'left',
        buttons: 1,
      });
      await sleep(28);
    }
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: endX, y: cy, button: 'left', clickCount: 1 });
  })();

  const [continuousWiping] = await Promise.all([measureRafWindow(1100), wipePromise]);

  // 3. Rain High Droplets (2.0x amount/motion) + Atmosphere Lab open
  await evalJs(cdp, `
    const gotIt = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Got It');
    if (gotIt) gotIt.click();
    const rainBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('Rainy Window') || b.textContent?.includes('Rain'));
    if (rainBtn) rainBtn.click();
    const studioBtn = document.querySelector('button[aria-label="Open studio inspector"]');
    if (studioBtn) studioBtn.click();
  `);
  await sleep(250);
  await evalJs(cdp, `
    const labBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('Atmosphere Lab'));
    if (labBtn) labBtn.click();
  `);
  await sleep(250);
  // Set Droplet Amount & Motion sliders inside Inspector to max 2.0
  await evalJs(cdp, `
    const sliders = Array.from(document.querySelectorAll('input[type="range"]'));
    for (const s of sliders) {
      if (s.max === '2') {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(s, '2');
        s.dispatchEvent(new Event('input', { bubbles: true }));
        s.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  `);
  await sleep(250);
  const highDroplets = await measureRafWindow(1100);

  // 4. Palm Refog (via synthetic palm trigger or Refog Glass button while measuring)
  await evalJs(cdp, `
    const refogBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Refog Glass');
    if (refogBtn) refogBtn.click();
  `);
  const refogActive = await measureRafWindow(1400);

  return {
    viewport: `${viewport.width}x${viewport.height}`,
    gpuInfo,
    syntheticCvPipelineLatency: syntheticCvLatency,
    scenarios: {
      idle,
      continuousWiping,
      highDropletsRain2x: highDroplets,
      organicRefog: refogActive,
    },
  };
}

async function runMode(useGpu) {
  const modeProfileDir = `${PROFILE_DIR}-${useGpu ? 'gpu' : 'cpu'}`;
  fs.rmSync(modeProfileDir, { recursive: true, force: true });
  fs.mkdirSync(modeProfileDir, { recursive: true });

  const flags = [
    '--headless=new',
    ...(useGpu
      ? ['--use-angle=d3d11', '--enable-webgl', '--ignore-gpu-blocklist']
      : ['--disable-gpu']),
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${modeProfileDir}`,
    'about:blank',
  ];

  const edge = spawn(EDGE_PATH, flags, { stdio: 'ignore' });
  try {
    const wsUrl = await waitForDevTools(CDP_PORT);
    const cdp = new CdpClient(wsUrl);
    await cdp.ready;
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    const desktop = await benchmarkViewport(cdp, { width: 1440, height: 900 });
    const laptop = await benchmarkViewport(cdp, { width: 1366, height: 768 });

    cdp.close();
    return {
      mode: useGpu ? 'gpu-accelerated-headless' : 'cpu-software-headless',
      desktop,
      laptop,
    };
  } finally {
    edge.kill('SIGKILL');
    await sleep(400);
    try {
      fs.rmSync(modeProfileDir, { recursive: true, force: true });
    } catch {
      // Ignore Windows Edge profile lock cleanup delay
    }
  }
}

const previewProc = spawn(
  process.execPath,
  [
    path.resolve('node_modules/vite/bin/vite.js'),
    'preview',
    '--host',
    '127.0.0.1',
    '--port',
    String(PREVIEW_PORT),
    '--strictPort',
  ],
  { cwd: process.cwd(), stdio: 'ignore' },
);

const output = {
  timestamp: new Date().toISOString(),
  note: 'Measures real rendered StudioPage + Canvas 2D compositor in headless Edge. Live physical webcam MediaPipe inference FPS is not included in automated benchmarks.',
  results: [],
};

try {
  await waitForHttp(PREVIEW_URL);
  if (runCpu) output.results.push(await runMode(false));
  if (runGpu) output.results.push(await runMode(true));
} finally {
  previewProc.kill('SIGKILL');
}

console.log(JSON.stringify(output, null, 2));
if (args.has('--quiet')) {
  process.exit(0);
}
