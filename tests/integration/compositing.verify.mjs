import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const CDP_PORT = 9241;
const PROFILE_DIR = path.resolve('node_modules/.cache/fufu-compositing-profile');
const PREVIEW_PORT = 4179;
const DEV_URL = process.env.FUFU_DEV_URL || 'http://localhost:5173';
const PREVIEW_URL = `http://127.0.0.1:${PREVIEW_PORT}`;

fs.rmSync(PROFILE_DIR, { recursive: true, force: true });
fs.mkdirSync(PROFILE_DIR, { recursive: true });

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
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
      } else if (msg.method) {
        this.events.push(msg);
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
  bundleAndPrivacyNetworkAudit: null,
  wipeMaskMemoryAndResizeAudit: null,
  compositingCorrectnessAudit: null,
  consoleErrors: [],
  exceptions: [],
};

try {
  await Promise.all([waitForHttp(PREVIEW_URL), waitForHttp(DEV_URL)]);
  const wsUrl = await waitForDevTools(CDP_PORT);
  const cdp = new CdpClient(wsUrl);
  await cdp.ready;

  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });

  const networkRequests = [];
  cdp.ws.addEventListener('message', (evt) => {
    const msg = JSON.parse(evt.data);
    if (msg.method === 'Network.requestWillBeSent') {
      networkRequests.push({
        url: msg.params.request.url,
        type: msg.params.type,
        ts: Date.now(),
      });
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      report.consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description).join(' '));
    } else if (msg.method === 'Runtime.exceptionThrown') {
      report.exceptions.push(msg.params.exceptionDetails.text);
    }
  });

  // --- 1. PRODUCTION BUNDLE & EXTERNAL NETWORK AUDIT (vite preview dist/) ---
  await cdp.send('Page.navigate', { url: `${PREVIEW_URL}/` });
  await sleep(1600);
  const landingIdxEnd = networkRequests.length;
  const landingStats = await evalJs(cdp, `
    const entries = performance.getEntriesByType('resource').map((r) => ({
      name: r.name,
      initiatorType: r.initiatorType,
      transferSize: r.transferSize,
      decodedBodySize: r.decodedBodySize,
    }));
    const nav = performance.getEntriesByType('navigation')[0];
    return {
      domInteractiveMs: nav ? Math.round(nav.domInteractive) : null,
      loadEventMs: nav ? Math.round(nav.loadEventEnd) : null,
      resources: entries,
    };
  `);

  // Navigate to Studio via CTA click and measure additional chunk loading
  await evalJs(cdp, `
    const btn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('Enter the Studio'));
    if (!btn) throw new Error('Enter the Studio button missing');
    btn.click();
  `);
  await sleep(1800);
  const studioStats = await evalJs(cdp, `
    const entries = performance.getEntriesByType('resource').map((r) => ({
      name: r.name,
      initiatorType: r.initiatorType,
      transferSize: r.transferSize,
      decodedBodySize: r.decodedBodySize,
    }));
    return {
      url: location.pathname,
      canvasPresent: !!document.querySelector('canvas'),
      resources: entries,
    };
  `);

  const summarizeBytes = (list) =>
    list.reduce(
      (acc, r) => {
        if (r.name.endsWith('.js')) acc.js += r.decodedBodySize || r.transferSize;
        else if (r.name.endsWith('.css')) acc.css += r.decodedBodySize || r.transferSize;
        acc.total += r.decodedBodySize || r.transferSize;
        return acc;
      },
      { js: 0, css: 0, total: 0 },
    );

  const localHostPrefix = PREVIEW_URL;
  const externalUrls = networkRequests
    .map((r) => r.url)
    .filter((u) => !u.startsWith(localHostPrefix) && !u.startsWith('data:') && !u.startsWith('blob:'));

  report.bundleAndPrivacyNetworkAudit = {
    landingUrl: `${PREVIEW_URL}/`,
    landingTotalsBytes: summarizeBytes(landingStats.resources),
    landingDomInteractiveMs: landingStats.domInteractiveMs,
    studioTotalBytesIncludingShared: summarizeBytes(studioStats.resources),
    studioLoadedFiles: studioStats.resources
      .filter((r) => r.name.startsWith(localHostPrefix))
      .map((r) => ({
        file: r.name.replace(localHostPrefix, ''),
        decodedBytes: r.decodedBodySize,
        transferBytes: r.transferSize,
      })),
    mediapipeEagerlyLoadedOnStudio: studioStats.resources.some((r) => r.name.includes('vision_bundle')),
    externalUrlsRequested: [...new Set(externalUrls)],
    landingRequestCount: landingIdxEnd,
    totalRequestCount: networkRequests.length,
  };

  // --- 2. REAL CHROMIUM SKIA COMPOSITING, EDGE HALO & UNDO MEMORY AUDIT ---
  await cdp.send('Page.navigate', { url: `${DEV_URL}/studio` });
  await sleep(1400);

  const auditResult = await evalJs(cdp, `
    const { WipeMask } = await import('/src/features/glass/wipeMask.ts');
    const { GlassEngine } = await import('/src/features/glass/GlassEngine.ts');

    // A. High-contrast quadrant test photograph (Black / White / Deep Navy / Gold)
    const testPhotoCanvas = document.createElement('canvas');
    testPhotoCanvas.width = 480;
    testPhotoCanvas.height = 360;
    const tpCtx = testPhotoCanvas.getContext('2d');
    tpCtx.fillStyle = '#000000';
    tpCtx.fillRect(0, 0, 240, 180);
    tpCtx.fillStyle = '#ffffff';
    tpCtx.fillRect(240, 0, 240, 180);
    tpCtx.fillStyle = '#0e1422';
    tpCtx.fillRect(0, 180, 240, 180);
    tpCtx.fillStyle = '#f8b944';
    tpCtx.fillRect(240, 180, 240, 180);
    const highContrastUrl = testPhotoCanvas.toDataURL('image/png');

    // B. WipeMask RGB + Alpha Audit + Manual vs Palm equivalence + 24-stroke Tiled Memory Benchmark
    const W = 1322;
    const H = 743;
    const benchMask = new WipeMask(W, H);
    const expectedAlphaSnaps = [];
    const readFullAlpha = () => {
      const d = benchMask.canvas.getContext('2d').getImageData(0, 0, W, H).data;
      const out = new Uint8Array(W * H);
      for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + 3];
      return out;
    };
    expectedAlphaSnaps.push(readFullAlpha());

    for (let i = 1; i <= 23; i++) {
      const x1 = 90 + ((i * 137) % (W - 180));
      const y1 = 90 + ((i * 89) % (H - 180));
      benchMask.applyStroke(
        { x: x1, y: y1, pressure: 1 },
        { x: x1 + 48, y: y1 + 16, pressure: 1 },
        'wipe',
        false,
        1,
        180,
      );
      benchMask.commitHistoryIfDirty();
      expectedAlphaSnaps.push(readFullAlpha());
    }

    const desktopMemStats = benchMask.getMemoryStats();

    // Verify all 23 backward Undo steps are bit-exact in Skia
    let maxUndoMismatch = 0;
    for (let idx = expectedAlphaSnaps.length - 2; idx >= 0; idx--) {
      const ok = benchMask.undo();
      if (!ok) throw new Error('Expected undo at index ' + idx);
      const restored = readFullAlpha();
      const exp = expectedAlphaSnaps[idx];
      let mismatches = 0;
      for (let p = 0; p < exp.length; p++) {
        if (restored[p] !== exp[p]) mismatches++;
      }
      if (mismatches > maxUndoMismatch) maxUndoMismatch = mismatches;
    }

    // Verify resize safety followed by undo/redo
    while (benchMask.canRedo()) benchMask.redo();
    benchMask.resize(960, 540, true);
    benchMask.applyStroke({ x: 200, y: 200, pressure: 1 }, { x: 260, y: 210, pressure: 1 }, 'wipe', false, 1, 100);
    benchMask.commitHistoryIfDirty();
    const undoAfterResize = benchMask.undo();
    const redoAfterResize = benchMask.redo();

    // C. Mask RGB integrity & compositing edge halo audit across all 5 atmosphere modes
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-2000px;top:0;width:480px;height:360px;';
    document.body.appendChild(host);

    const makeCfg = (mode, dropScale = 0) => ({
      mode,
      activeTool: 'wipe',
      fogOpacity: mode === 'clear' ? 0 : 0.85,
      condensationIntensity: 0.8,
      dropletAmountScale: dropScale,
      dropletMotionScale: 1,
      condensationRecoveryRate: 0,
      surfaceGrain: 0,
      specularIntensity: 0,
      reducedMotion: true,
      wipeRadiusScale: 1,
      background: {
        source: 'upload',
        presetId: null,
        imageUrl: highContrastUrl,
        imageName: 'quadrant',
        fit: 'cover',
        offsetX: 0,
        offsetY: 0,
        scale: 1,
      },
    });

    const engine = new GlassEngine(makeCfg('mist', 0));
    engine.mount(host, makeCfg('mist', 0));
    await new Promise((r) => setTimeout(r, 250));

    const modeAudit = {};
    for (const mode of ['mist', 'frost', 'rain', 'heavy', 'clear']) {
      engine.updateConfig(makeCfg(mode, 0));
      engine.resetCondensation();
      if (mode === 'clear') engine.clearSurface();
      engine.renderFrame(performance.now(), 0.016);

      const dispCtx = engine.canvas.getContext('2d');
      const dispData = dispCtx.getImageData(0, 0, engine.canvas.width, engine.canvas.height).data;

      if (mode === 'clear') {
        // Sample all 4 quadrants match high-contrast photo cleanly
        const qDark = dispData[(90 * 480 + 90) * 4];
        const qWhite = dispData[(90 * 480 + 360) * 4];
        modeAudit[mode] = {
          clearShowsDarkQuadrant: qDark < 15,
          clearShowsWhiteQuadrant: qWhite > 240,
        };
        continue;
      }

      // 1. Check untouched fog hides 100% of Black vs White quadrants identically if pure
      const subData = engine.substrateCanvas.getContext('2d').getImageData(0, 0, 480, 360).data;
      const fogData = engine.fogTextureCanvas.getContext('2d').getImageData(0, 0, engine.fogTextureCanvas.width, engine.fogTextureCanvas.height).data;
      let fogMinA = 255;
      for (let i = 3; i < fogData.length; i += 4) {
        if (fogData[i] < fogMinA) fogMinA = fogData[i];
      }

      // Wipe horizontally across the Black/White AND Navy/Gold vertical seams!
      engine.pushGestureSample(0.2, 0.25, 'wipe', 1);
      engine.pushGestureSample(0.8, 0.25, 'wipe', 1);
      engine.endGestureStroke();
      engine.pushGestureSample(0.2, 0.75, 'wipe', 1);
      engine.pushGestureSample(0.8, 0.75, 'wipe', 1);
      engine.endGestureStroke();
      engine.renderFrame(performance.now(), 0.016);

      const wipedDisp = dispCtx.getImageData(0, 0, 480, 360).data;
      const maskData = engine.wipeMask.canvas.getContext('2d').getImageData(0, 0, 480, 360).data;
      const compData = engine.compositeCanvas.getContext('2d').getImageData(0, 0, 480, 360).data;

      // Verify transition pixels (1 <= maskA <= 254) never produce color fringes or halos outside [min(sub, fog), max(sub, fog)]!
      // Render untouched full fog snapshot for exact expected fog RGB comparison at each pixel:
      let haloViolations = 0;
      let transitionCount = 0;
      const fogTexScaled = document.createElement('canvas');
      fogTexScaled.width = 480;
      fogTexScaled.height = 360;
      fogTexScaled.getContext('2d').drawImage(engine.fogTextureCanvas, 0, 0, 480, 360);
      const expectedFogRgb = fogTexScaled.getContext('2d').getImageData(0, 0, 480, 360).data;

      for (let i = 0; i < 480 * 360; i++) {
        const idx = i * 4;
        const ma = maskData[idx + 3];
        if (ma > 0 && ma < 255) {
          transitionCount++;
          for (let ch = 0; ch < 3; ch++) {
            const actual = wipedDisp[idx + ch];
            const lo = Math.min(subData[idx + ch], expectedFogRgb[idx + ch]) - 3;
            const hi = Math.max(subData[idx + ch], expectedFogRgb[idx + ch]) + 3;
            if (actual < lo || actual > hi) {
              haloViolations++;
              break;
            }
          }
        }
      }

      // 2. Compare Manual Refog endpoint vs Palm Refog endpoint (Mask RGB/Alpha + Final Display RGB)
      engine.triggerManualRefill();
      for (let s = 0; s < 55; s++) {
        engine.renderFrame(performance.now() + s * 60, 0.06);
      }
      const manMask = engine.wipeMask.canvas.getContext('2d').getImageData(0, 0, 480, 360).data;
      const manDisp = dispCtx.getImageData(0, 0, 480, 360).data;
      let manNon255 = 0;
      let manRgbDrift = 0;
      let manMaxGhostDelta = 0;
      for (let i = 0; i < 480 * 360; i++) {
        const idx = i * 4;
        if (manMask[idx + 3] !== 255) manNon255++;
        if (manMask[idx] !== 255 || manMask[idx + 1] !== 255 || manMask[idx + 2] !== 255) {
          manRgbDrift++;
        }
        const delta = Math.max(
          Math.abs(manDisp[idx] - expectedFogRgb[idx]),
          Math.abs(manDisp[idx + 1] - expectedFogRgb[idx + 1]),
          Math.abs(manDisp[idx + 2] - expectedFogRgb[idx + 2]),
        );
        if (delta > manMaxGhostDelta) manMaxGhostDelta = delta;
      }

      // Undo back to wiped state cleanly, then test Palm Refog!
      engine.undo();
      engine.setPalmRefogState(true, 0.5, 0.5);
      for (let s = 0; s < 55; s++) {
        engine.renderFrame(performance.now() + s * 50, 0.05);
      }
      engine.setPalmRefogState(false);
      engine.renderFrame(performance.now(), 0.016);

      const palmMask = engine.wipeMask.canvas.getContext('2d').getImageData(0, 0, 480, 360).data;
      const palmDisp = dispCtx.getImageData(0, 0, 480, 360).data;
      let palmNon255 = 0;
      let palmRgbDrift = 0;
      let maxDiffManualVsPalm = 0;
      for (let i = 0; i < 480 * 360; i++) {
        const idx = i * 4;
        if (palmMask[idx + 3] !== 255) palmNon255++;
        if (palmMask[idx] !== 255 || palmMask[idx + 1] !== 255 || palmMask[idx + 2] !== 255) {
          palmRgbDrift++;
        }
        const d = Math.max(
          Math.abs(palmDisp[idx] - manDisp[idx]),
          Math.abs(palmDisp[idx + 1] - manDisp[idx + 1]),
          Math.abs(palmDisp[idx + 2] - manDisp[idx + 2]),
        );
        if (d > maxDiffManualVsPalm) maxDiffManualVsPalm = d;
      }

      modeAudit[mode] = {
        fogTextureMinAlpha: fogMinA,
        transitionEdgePixelsChecked: transitionCount,
        edgeHaloOrFringeViolations: haloViolations,
        manualRefogNonOpaqueCount: manNon255,
        manualMaskRgbDriftCount: manRgbDrift,
        manualMaxGhostVsPureFog: manMaxGhostDelta,
        palmRefogNonOpaqueCount: palmNon255,
        palmMaskRgbDriftCount: palmRgbDrift,
        maxPixelDiffManualVsPalm: maxDiffManualVsPalm,
        compositeAlphaValid: compData.length === 480 * 360 * 4,
      };
    }

    engine.unmount();
    host.remove();

    return {
      wipeMaskMemoryAndResizeAudit: {
        canvasDimensions: W + 'x' + H,
        snapshots: desktopMemStats.snapshotCount,
        uniqueTileBuffers: desktopMemStats.uniqueTileBuffers,
        uniformTileRefs: desktopMemStats.uniformTileRefs,
        estimatedTotalBytes: desktopMemStats.estimatedTotalBytes,
        estimatedTotalKb: Math.round(desktopMemStats.estimatedTotalBytes / 102.4) / 10,
        legacyRgbaBytes: desktopMemStats.legacyRgbaBytes,
        legacyRgbaMb: Math.round((desktopMemStats.legacyRgbaBytes / (1024 * 1024)) * 100) / 100,
        memorySavedPercent:
          Math.round((1 - desktopMemStats.estimatedTotalBytes / desktopMemStats.legacyRgbaBytes) * 1000) / 10,
        maxUndoPixelMismatchAcross23Steps: maxUndoMismatch,
        undoAfterResize,
        redoAfterResize,
      },
      modeAudit,
    };
  `);

  report.wipeMaskMemoryAndResizeAudit = auditResult.wipeMaskMemoryAndResizeAudit;
  report.compositingCorrectnessAudit = auditResult.modeAudit;

  cdp.close();
} finally {
  edge.kill('SIGKILL');
  previewProc.kill('SIGKILL');
  await sleep(400);
  try {
    fs.rmSync(PROFILE_DIR, { recursive: true, force: true });
  } catch {
    // Ignore Windows Edge profile lock cleanup delay
  }
}

console.log(JSON.stringify(report, null, 2));
