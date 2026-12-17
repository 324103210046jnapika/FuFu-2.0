import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const CDP_PORT = 9247;
const PROFILE_DIR = path.resolve('node_modules/.cache/fufu-handwriting-profile');
const DEV_URL = process.env.FUFU_DEV_URL || 'http://localhost:5173';

fs.rmSync(PROFILE_DIR, { recursive: true, force: true });
fs.mkdirSync(PROFILE_DIR, { recursive: true });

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
  throw new Error(`Timed out waiting for ${url} (ensure Vite dev server is running for source module import)`);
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

const edge = spawn(
  EDGE_PATH,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${PROFILE_DIR}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
);

const report = {
  scopeNote: 'Synthetic 21-landmark handwriting & kinematics verification (not physical webcam hardware).',
  canvasDimensions: '1280x720',
  paths: {},
  occlusionRecovery: null,
  consoleErrors: [],
  exceptions: [],
};

try {
  await waitForHttp(DEV_URL);
  const wsUrl = await waitForDevTools(CDP_PORT);
  const cdp = new CdpClient(wsUrl);
  await cdp.ready;

  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  cdp.ws.addEventListener('message', (evt) => {
    const msg = JSON.parse(evt.data);
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      report.consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description).join(' '));
    } else if (msg.method === 'Runtime.exceptionThrown') {
      report.exceptions.push(msg.params.exceptionDetails.text);
    }
  });

  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await cdp.send('Page.navigate', { url: `${DEV_URL}/studio` });
  await sleep(1200);

  const testOutput = await evalJs(cdp, `
    const { OneEuroPointFilter } = await import('/src/features/gestures/oneEuroFilter.ts');
    const { GestureRecognizer } = await import('/src/features/gestures/gestureRecognizer.ts');
    const { HandTracker } = await import('/src/features/gestures/handTracker.ts');
    const { GlassEngine } = await import('/src/features/glass/GlassEngine.ts');

    const W = 1280;
    const H = 720;
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-3000px;top:0;width:1280px;height:720px;';
    document.body.appendChild(host);

    const cfg = {
      mode: 'mist',
      activeTool: 'wipe',
      fogOpacity: 0.72,
      condensationIntensity: 0.75,
      dropletAmountScale: 0,
      dropletMotionScale: 0,
      condensationRecoveryRate: 0,
      surfaceGrain: 0.38,
      specularIntensity: 0.7,
      reducedMotion: true,
      wipeRadiusScale: 1,
      background: {
        source: 'none',
        presetId: null,
        imageUrl: null,
        imageName: 'none',
        fit: 'cover',
        offsetX: 0,
        offsetY: 0,
        scale: 1,
      },
    };
    const engine = new GlassEngine(cfg);
    engine.mount(host, cfg);
    await new Promise((r) => setTimeout(r, 150));

    const makeHand = (x, y, relaxMiddle = false) => {
      const pt = (px, py, pz = 0) => ({ x: px, y: py, z: pz });
      return [
        pt(x + 0.04, y + 0.24, 0.02),
        pt(x - 0.02, y + 0.20), pt(x - 0.03, y + 0.16), pt(x - 0.02, y + 0.13), pt(x + 0.01, y + 0.15),
        pt(x + 0.01, y + 0.13), pt(x + 0.004, y + 0.06, -0.02), pt(x + 0.002, y + 0.03, -0.03), pt(x, y, -0.04),
        pt(x + 0.04, y + 0.13), pt(x + 0.04, y + 0.17), pt(x + 0.04, y + 0.18), pt(x + 0.04, relaxMiddle ? y + 0.06 : y + 0.19),
        pt(x + 0.07, y + 0.14), pt(x + 0.07, y + 0.18), pt(x + 0.07, y + 0.19), pt(x + 0.07, y + 0.20),
        pt(x + 0.10, y + 0.15), pt(x + 0.10, y + 0.19), pt(x + 0.10, y + 0.20), pt(x + 0.10, y + 0.21),
      ];
    };

    const runPath = (name, samples) => {
      engine.resetCondensation();
      const filter = new OneEuroPointFilter();
      const rec = new GestureRecognizer();

      let renderedSamples = 0;
      let missingSegments = 0;
      const posErrorsPx = [];
      const trackingLatenciesMs = [];
      let prevRenderedPt = null;
      const samplePtsPx = [];

      const responsiveness = (0.72 - 0.15) / 0.75;
      const minCutoffHz = 2.0 + responsiveness * 3.0;
      const beta = 22.0 + responsiveness * 52.0;

      for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        if (s.breakGap) {
          engine.endGestureStroke();
          filter.reset();
          prevRenderedPt = null;
          continue;
        }

        const tStart = performance.now();
        const lm = makeHand(s.x, s.y, i % 4 === 0);
        const cls = rec.classify(lm, 'slot-0', 0.32, s.t, 4 / 3);
        const tip = filter.filter(lm[8], s.t, minCutoffHz, beta);

        if (cls.gesture === 'wipe') {
          const out = engine.pushGestureSample(tip.x, tip.y, 'wipe', 1, s.t);
          if (out.applied || i === 0) renderedSamples++;
          const curPt = { x: out.x, y: out.y };
          samplePtsPx.push({ rawX: s.x * W, rawY: s.y * H, outX: out.x, outY: out.y, isBreakStart: prevRenderedPt === null });
          const errPx = Math.hypot(curPt.x - s.x * W, curPt.y - s.y * H);
          posErrorsPx.push(errPx);
          prevRenderedPt = curPt;
        } else {
          missingSegments++;
        }
        trackingLatenciesMs.push(performance.now() - tStart);
      }
      engine.endGestureStroke();

      // Check WipeMask pixel continuity along every continuous segment
      const maskData = engine.wipeMask.canvas.getContext('2d').getImageData(0, 0, W, H).data;
      let probeTotal = 0;
      let probeCleared = 0;
      let probeMissed = 0;
      for (let k = 1; k < samplePtsPx.length; k++) {
        const p1 = samplePtsPx[k - 1];
        const p2 = samplePtsPx[k];
        if (p2.isBreakStart) continue;
        const dist = Math.hypot(p2.outX - p1.outX, p2.outY - p1.outY);
        const steps = Math.max(2, Math.ceil(dist / 3));
        for (let st = 0; st <= steps; st++) {
          const u = st / steps;
          const px = Math.min(W - 1, Math.max(0, Math.round(p1.outX + (p2.outX - p1.outX) * u)));
          const py = Math.min(H - 1, Math.max(0, Math.round(p1.outY + (p2.outY - p1.outY) * u)));
          const a = maskData[(py * W + px) * 4 + 3];
          probeTotal++;
          if (a < 110) probeCleared++;
          else probeMissed++;
        }
      }

      const avgErr = posErrorsPx.reduce((a, b) => a + b, 0) / Math.max(1, posErrorsPx.length);
      const maxErr = Math.max(...posErrorsPx, 0);
      const avgLatency = trackingLatenciesMs.reduce((a, b) => a + b, 0) / Math.max(1, trackingLatenciesMs.length);

      return {
        inputSamples: samples.filter((s) => !s.breakGap).length,
        renderedSamples,
        missingSegments,
        probePointsChecked: probeTotal,
        probeContinuityPct: Math.round((probeCleared / Math.max(1, probeTotal)) * 1000) / 10,
        probeMissed,
        avgPosErrorPx: Math.round(avgErr * 100) / 100,
        maxPosErrorPx: Math.round(maxErr * 100) / 100,
        avgTrackingStepMs: Math.round(avgLatency * 1000) / 1000,
      };
    };

    const dt = 33.3; // 30 FPS webcam cadence
    const mkLine = (x0, y0, x1, y1, n = 28) =>
      Array.from({ length: n }, (_, i) => ({ x: x0 + (x1 - x0) * (i / (n - 1)), y: y0 + (y1 - y0) * (i / (n - 1)), t: i * dt }));

    // 1. Horizontal, 2. Vertical, 3. Diagonal (corners)
    const horizontal = runPath('horizontal', mkLine(0.12, 0.5, 0.88, 0.5, 28));
    const vertical = runPath('vertical', mkLine(0.5, 0.12, 0.5, 0.88, 24));
    const diagonal = runPath('diagonal', mkLine(0.08, 0.10, 0.92, 0.90, 32));

    // 4. Circle
    const circle = runPath('circle', Array.from({ length: 42 }, (_, i) => {
      const th = (i / 41) * Math.PI * 2;
      return { x: 0.5 + Math.cos(th) * 0.24, y: 0.5 + Math.sin(th) * 0.28, t: i * dt };
    }));

    // 5. Sharp Zigzag
    const zigzagPts = [
      [0.15, 0.65], [0.28, 0.25], [0.42, 0.68], [0.56, 0.24], [0.70, 0.68], [0.85, 0.26]
    ];
    const zigzagSamples = [];
    let zt = 0;
    for (let s = 1; s < zigzagPts.length; s++) {
      const [x0, y0] = zigzagPts[s - 1];
      const [x1, y1] = zigzagPts[s];
      for (let k = (s === 1 ? 0 : 1); k <= 8; k++) {
        const u = k / 8;
        zigzagSamples.push({ x: x0 + (x1 - x0) * u, y: y0 + (y1 - y0) * u, t: zt });
        zt += dt;
      }
    }
    const zigzag = runPath('zigzag', zigzagSamples);

    // 6. Smooth S-curve
    const sCurve = runPath('curvedPath', Array.from({ length: 36 }, (_, i) => {
      const u = i / 35;
      return { x: 0.14 + u * 0.72, y: 0.5 + Math.sin(u * Math.PI * 2.5) * 0.22, t: i * dt };
    }));

    // 7. Fast 180-degree direction reversal
    const reversalSamples = [];
    for (let i = 0; i < 24; i++) {
      const u = i < 12 ? i / 11 : (23 - i) / 11;
      reversalSamples.push({ x: 0.22 + u * 0.56, y: 0.48 + (i >= 12 ? 0.04 : 0), t: i * dt });
    }
    const fastReversal = runPath('fastReversal', reversalSamples);

    // 8. Handwriting "FUFU" cursive strokes + pen-up gaps
    const polyStroke = (pts, startT, stepsPerSeg = 6) => {
      const out = [];
      let t = startT;
      for (let i = 1; i < pts.length; i++) {
        const [x0, y0] = pts[i - 1];
        const [x1, y1] = pts[i];
        for (let k = (i === 1 ? 0 : 1); k <= stepsPerSeg; k++) {
          const u = k / stepsPerSeg;
          out.push({ x: x0 + (x1 - x0) * u, y: y0 + (y1 - y0) * u, t });
          t += dt;
        }
      }
      return { out, nextT: t + 120 };
    };
    const f1 = polyStroke([[0.22, 0.68], [0.22, 0.30], [0.33, 0.30]], 0, 6);
    const f2 = polyStroke([[0.22, 0.48], [0.31, 0.48]], f1.nextT, 5);
    const u1 = polyStroke([[0.38, 0.30], [0.38, 0.65], [0.43, 0.68], [0.49, 0.65], [0.49, 0.30]], f2.nextT, 5);
    const f3 = polyStroke([[0.56, 0.68], [0.56, 0.30], [0.67, 0.30]], u1.nextT, 6);
    const f4 = polyStroke([[0.56, 0.48], [0.65, 0.48]], f3.nextT, 5);
    const u2 = polyStroke([[0.72, 0.30], [0.72, 0.65], [0.77, 0.68], [0.83, 0.65], [0.83, 0.30]], f4.nextT, 5);

    const nameSamples = [
      ...f1.out, { breakGap: true },
      ...f2.out, { breakGap: true },
      ...u1.out, { breakGap: true },
      ...f3.out, { breakGap: true },
      ...f4.out, { breakGap: true },
      ...u2.out,
    ];
    const nameFufu = runPath('nameHandwritingFUFU', nameSamples);

    // 9. Occlusion / hand-loss recovery: ensure ZERO bridge line across gap!
    engine.resetCondensation();
    engine.pushGestureSample(0.20, 0.35, 'wipe', 1, 0);
    engine.pushGestureSample(0.28, 0.35, 'wipe', 1, 33.3);
    engine.endGestureStroke(); // Hand lost / stroke terminated cleanly
    engine.pushGestureSample(0.75, 0.72, 'wipe', 1, 320);
    engine.pushGestureSample(0.82, 0.72, 'wipe', 1, 353.3);
    engine.endGestureStroke();
    const gapMask = engine.wipeMask.canvas.getContext('2d').getImageData(0, 0, W, H).data;
    const midX = Math.round(0.515 * W);
    const midY = Math.round(0.535 * H);
    const gapMidpointAlpha = gapMask[(midY * W + midX) * 4 + 3];
    const startClearedAlpha = gapMask[(Math.round(0.35 * H) * W + Math.round(0.24 * W)) * 4 + 3];
    const resumeClearedAlpha = gapMask[(Math.round(0.72 * H) * W + Math.round(0.785 * W)) * 4 + 3];

    // 10. Single-Hand Pinch-to-Lift (Pen Up / Reposition / Resume) end-to-end pixel test
    engine.resetCondensation();
    const pinchTracker = new HandTracker();
    let mockLandmarks = [];
    pinchTracker.landmarker = {
      detectForVideo: () => ({
        landmarks: mockLandmarks,
        handednesses: mockLandmarks.map(() => [{ score: 0.94, categoryName: 'Right' }]),
      }),
      close: () => undefined,
    };
    const fakeVideo = {
      readyState: 4,
      paused: false,
      ended: false,
      videoWidth: 640,
      videoHeight: 480,
      currentTime: 0.1,
    };
    const pinchCalib = {
      mirrorPreview: false,
      showSkeleton: false,
      showFingertipGuide: true,
      smoothing: 0.72,
      wipeRadiusScale: 1,
      pinchThreshold: 0.32,
      sensitivityPadding: 0.08,
      centerOffset: { x: 0, y: 0 },
    };

    const mkPointHand = (tx, ty) => [
      { x: tx + 0.04, y: ty + 0.24, z: 0.02 },
      { x: tx - 0.02, y: ty + 0.20, z: 0 },
      { x: tx - 0.03, y: ty + 0.16, z: 0 },
      { x: tx - 0.02, y: ty + 0.13, z: 0 },
      { x: tx - 0.05, y: ty + 0.11, z: 0 },
      { x: tx + 0.01, y: ty + 0.13, z: 0 },
      { x: tx + 0.004, y: ty + 0.06, z: -0.02 },
      { x: tx + 0.002, y: ty + 0.03, z: -0.03 },
      { x: tx, y: ty, z: -0.04 },
      { x: tx + 0.04, y: ty + 0.13, z: 0 },
      { x: tx + 0.04, y: ty + 0.17, z: 0 },
      { x: tx + 0.04, y: ty + 0.18, z: 0 },
      { x: tx + 0.04, y: ty + 0.19, z: 0.01 },
      { x: tx + 0.07, y: ty + 0.14, z: 0 },
      { x: tx + 0.07, y: ty + 0.18, z: 0 },
      { x: tx + 0.07, y: ty + 0.19, z: 0 },
      { x: tx + 0.07, y: ty + 0.20, z: 0 },
      { x: tx + 0.10, y: ty + 0.15, z: 0 },
      { x: tx + 0.10, y: ty + 0.19, z: 0 },
      { x: tx + 0.10, y: ty + 0.20, z: 0 },
      { x: tx + 0.10, y: ty + 0.21, z: 0 },
    ];
    const mkPinchHand = (tx, ty) => {
      const h = mkPointHand(tx, ty);
      h[8] = { x: tx, y: ty + 0.02, z: -0.03 };
      h[4] = { x: tx - 0.01, y: ty + 0.02, z: -0.03 };
      return h;
    };

    let fIdx = 1;
    let pTime = 100;
    const stepTracker = (handPts) => {
      mockLandmarks = [handPts];
      const out = pinchTracker.processVideoFrame(fakeVideo, pTime, pinchCalib, fIdx++);
      pTime += 33.3;
      if (!out || out.strokeBreak || out.hands.length !== 1) {
        engine.endGestureStroke();
      }
      if (out && out.hands.length === 1 && out.hands[0].gesture === 'wipe') {
        engine.pushGestureSample(out.hands[0].indexTip.x, out.hands[0].indexTip.y, 'wipe', 1, out.timestamp);
      } else {
        engine.endGestureStroke();
      }
      return out;
    };

    // Map target normalized canvas coords [0.16..0.28], [0.72..0.84] inversely through 0.08 padding
    const toRawX = (normX) => 0.08 + normX * 0.84;
    const toRawY = (normY) => 0.08 + normY * 0.84;

    // A) Draw Stroke 1 (x = 0.16 -> 0.28, y = 0.50)
    for (let i = 0; i < 6; i += 1) {
      stepTracker(mkPointHand(toRawX(0.16 + i * 0.024), toRawY(0.50)));
    }
    // B) Pinch & sweep across center (x = 0.31 -> 0.68, y = 0.50)
    const pinchMoveOutputs = [];
    for (let i = 0; i < 12; i += 1) {
      pinchMoveOutputs.push(stepTracker(mkPinchHand(toRawX(0.31 + i * 0.033), toRawY(0.50))));
    }
    // C) Release pinch & draw Stroke 2 (x = 0.72 -> 0.84, y = 0.50)
    for (let i = 0; i < 7; i += 1) {
      stepTracker(mkPointHand(toRawX(0.72 + i * 0.02), toRawY(0.50)));
    }
    engine.endGestureStroke();

    const pMask = engine.wipeMask.canvas.getContext('2d').getImageData(0, 0, W, H).data;
    const py = Math.round(0.50 * H);
    const stroke1Alpha = pMask[(py * W + Math.round(0.22 * W)) * 4 + 3];
    const stroke2Alpha = pMask[(py * W + Math.round(0.78 * W)) * 4 + 3];
    let minGapAlpha = 255;
    for (let gx = Math.round(0.35 * W); gx <= Math.round(0.65 * W); gx += 4) {
      const a = pMask[(py * W + gx) * 4 + 3];
      if (a < minGapAlpha) minGapAlpha = a;
    }

    // D) Verify Undo reverts Stroke 2 cleanly while preserving Stroke 1
    engine.undo();
    const uMask = engine.wipeMask.canvas.getContext('2d').getImageData(0, 0, W, H).data;
    const stroke1AfterUndo = uMask[(py * W + Math.round(0.22 * W)) * 4 + 3];
    const stroke2AfterUndo = uMask[(py * W + Math.round(0.78 * W)) * 4 + 3];

    engine.unmount();
    host.remove();

    return {
      paths: { horizontal, vertical, diagonal, circle, zigzag, sCurve, fastReversal, nameFufu },
      occlusionRecovery: {
        gapMidpointAlpha,
        bridgeFree: gapMidpointAlpha === 255,
        preLossClearedAlpha: startClearedAlpha,
        postRecoveryClearedAlpha: resumeClearedAlpha,
      },
      pinchToLiftRecovery: {
        sawPenLiftedDuringMove: pinchMoveOutputs.some((o) => o?.penState === 'PEN_LIFTED'),
        stroke1Alpha,
        stroke2Alpha,
        minGapAlpha,
        gapBridgeFree: minGapAlpha === 255,
        stroke1AfterUndo,
        stroke2AfterUndo,
        undoPreservedStroke1: stroke1AfterUndo < 40 && stroke2AfterUndo === 255,
      },
    };
  `);

  report.paths = testOutput.paths;
  report.occlusionRecovery = testOutput.occlusionRecovery;
  report.pinchToLiftRecovery = testOutput.pinchToLiftRecovery;

  cdp.close();
} finally {
  edge.kill('SIGKILL');
  await sleep(400);
  try {
    fs.rmSync(PROFILE_DIR, { recursive: true, force: true });
  } catch {
    // Ignore Windows profile lock delay
  }
}

console.log(JSON.stringify(report, null, 2));

const failedPath = Object.entries(report.paths).find(
  ([, res]) => res.missingSegments > 0 || res.probeContinuityPct < 99.5,
);
if (
  report.consoleErrors.length > 0 ||
  report.exceptions.length > 0 ||
  failedPath ||
  !report.occlusionRecovery?.bridgeFree ||
  !report.pinchToLiftRecovery?.gapBridgeFree ||
  !report.pinchToLiftRecovery?.undoPreservedStroke1 ||
  report.pinchToLiftRecovery?.stroke1Alpha >= 40 ||
  report.pinchToLiftRecovery?.stroke2Alpha >= 40
) {
  process.exitCode = 1;
}
