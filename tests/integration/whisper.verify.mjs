import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const CDP_PORT = 9249;
const PROFILE_DIR = path.resolve('node_modules/.cache/fufu-whisper-profile');
const DEV_URL = process.env.FUFU_DEV_URL || 'http://localhost:5173';

try {
  fs.rmSync(PROFILE_DIR, { recursive: true, force: true });
} catch {}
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
  breathCondensation: null,
  unifiedVideoGlass: null,
  studioUiControls: null,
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
      report.consoleErrors.push(
        msg.params.args.map((a) => a.value ?? a.description).join(' '),
      );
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
  await sleep(1100);

  // 1. Verify localized diffused breath condensation + wiping through breath + Undo/Redo + Live Video substrate
  const graphicsAudit = await evalJs(
    cdp,
    `
    const { GlassEngine } = await import('/src/features/glass/GlassEngine.ts');
    const W = 800;
    const H = 500;
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-3000px;top:0;width:800px;height:500px;';
    document.body.appendChild(host);

    // Create a genuine live HTMLVideoElement driven by a local canvas captureStream
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = 640;
    srcCanvas.height = 360;
    const sCtx = srcCanvas.getContext('2d');
    sCtx.fillStyle = '#144272';
    sCtx.fillRect(0, 0, 640, 360);
    sCtx.fillStyle = '#d4af37';
    sCtx.fillRect(220, 100, 200, 160);
    const stream = srcCanvas.captureStream(15);
    const videoEl = document.createElement('video');
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoEl.srcObject = stream;
    await videoEl.play().catch(() => undefined);
    await new Promise((r) => setTimeout(r, 250));

    const cfg = {
      mode: 'mist',
      activeTool: 'wipe',
      fogOpacity: 0.72,
      condensationIntensity: 0.75,
      dropletAmountScale: 0.8,
      dropletMotionScale: 0,
      condensationRecoveryRate: 0,
      surfaceGrain: 0.38,
      specularIntensity: 0.6,
      reducedMotion: true,
      wipeRadiusScale: 1,
      background: {
        source: 'video',
        presetId: null,
        name: 'Stream Clip',
        imageUrl: null,
        videoUrl: 'blob:stream',
        isVideoPlaying: true,
        fit: 'cover',
        offsetX: 0,
        offsetY: 0,
        scale: 1,
      },
    };

    const engine = new GlassEngine(cfg);
    engine.mount(host, cfg);
    engine.setMediaVideoElement(videoEl);
    engine.renderFrame(performance.now(), 0.016);

    const readMaskAlpha = (x, y) =>
      engine.wipeMask.canvas.getContext('2d').getImageData(x, y, 1, 1).data[3];
    const readCanvasRgb = (x, y) => {
      const d = engine.canvas.getContext('2d').getImageData(x, y, 1, 1).data;
      return [d[0], d[1], d[2]];
    };

    // Initial fog is opaque over gold video rectangle at center (400, 250)
    const opaqueCenterRgb = readCanvasRgb(400, 250);
    const initialCenterMask = readMaskAlpha(400, 250);

    // Clear entire surface, compare weak vs strong breath condensation response
    engine.clearSurface();
    const afterClearAlpha = readMaskAlpha(400, 250);
    engine.setBreathRefogIntensity(0.32);
    for (let f = 0; f < 10; f += 1) {
      engine.renderFrame(600 + f * 50, 0.05);
    }
    const weakBreathAlpha = readMaskAlpha(400, 250);

    engine.clearSurface();
    engine.setBreathRefogIntensity(0.88);
    for (let f = 0; f < 14; f += 1) {
      engine.renderFrame(1000 + f * 50, 0.05);
    }
    const coreAfterBreath1 = readMaskAlpha(400, 250);
    const skirtAfterBreath = readMaskAlpha(400 + 135, 250);
    const farCornerAfterBreath = readMaskAlpha(25, 25);

    // Second breath builds higher intensity
    for (let f = 0; f < 16; f += 1) {
      engine.renderFrame(2000 + f * 50, 0.05);
    }
    const coreAfterBreath2 = readMaskAlpha(400, 250);
    engine.setBreathRefogIntensity(0);
    engine.renderFrame(3000, 0.05); // commit breath history

    // Wipe cleanly across the newly breathed fog right through (400, 250) -> reveals underlying gold video
    engine.pushGestureSample(0.45, 0.5, 'wipe', 1, 3100);
    engine.pushGestureSample(0.55, 0.5, 'wipe', 1, 3133);
    engine.endGestureStroke();
    engine.renderFrame(3200, 0.016);

    const revealedGoldRgb = readCanvasRgb(400, 250);
    const wipedCenterAlpha = readMaskAlpha(400, 250);

    // Undo wipe restores breathed mist cleanly; redo clears again
    const didUndo = engine.undo();
    const alphaAfterUndo = readMaskAlpha(400, 250);
    const didRedo = engine.redo();
    const alphaAfterRedo = readMaskAlpha(400, 250);

    // PNG Export still-frame capture over live video background
    const exp = engine.exportCompositionPng();

    engine.unmount();
    stream.getTracks().forEach((t) => t.stop());
    videoEl.srcObject = null;
    host.remove();

    return {
      breathCondensation: {
        afterClearAlpha,
        weakBreathAlpha,
        coreAfterBreath1,
        coreAfterBreath2,
        skirtAfterBreath,
        farCornerAfterBreath,
        strengthResponsive: coreAfterBreath1 > weakBreathAlpha && weakBreathAlpha > 0,
        monotoneAccumulation: coreAfterBreath2 > coreAfterBreath1 && coreAfterBreath1 > 0,
        diffusedRadialProfile: coreAfterBreath2 > skirtAfterBreath && skirtAfterBreath > farCornerAfterBreath && farCornerAfterBreath < 10,
      },
      unifiedVideoGlass: {
        initialCenterMask,
        opaqueCenterRgb,
        wipedCenterAlpha,
        revealedGoldRgb,
        videoRevealedUnderWipe: revealedGoldRgb[0] > 180 && revealedGoldRgb[2] < 95 && opaqueCenterRgb[0] > revealedGoldRgb[2],
        didUndo,
        alphaAfterUndo,
        didRedo,
        alphaAfterRedo,
        exportOk: exp.ok && exp.dataUrl.startsWith('data:image/png'),
        exportSize: exp.ok ? { w: exp.width, h: exp.height } : null,
      },
    };
  `,
  );

  report.breathCondensation = graphicsAudit.breathCondensation;
  report.unifiedVideoGlass = graphicsAudit.unifiedVideoGlass;

  // 2. UI check: Open Media Inspector (Photo/Video/Camera), verify Breath header control & audio diagnostics global
  const uiCheck = await evalJs(
    cdp,
    `
    const gotIt = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Got It');
    if (gotIt) gotIt.click();

    const breathBtn = document.querySelector('button[aria-label*="microphone breath" i]');
    const mediaBtn = document.querySelector('button[aria-label*="background photo, video, or live camera" i]');
    if (mediaBtn) mediaBtn.click();
    await new Promise((r) => setTimeout(r, 250));

    const breathDiag = typeof window.__FUFU_BREATH_DIAGNOSTICS__ === 'function'
      ? window.__FUFU_BREATH_DIAGNOSTICS__()
      : null;

    const text = document.body.innerText;
    return {
      hasTopBarBreathBtn: Boolean(breathBtn),
      hasTopBarMediaBtn: Boolean(mediaBtn),
      hasUploadPhotoBtn: /Upload Photo/i.test(text),
      hasUploadVideoBtn: /Upload Video/i.test(text),
      hasLiveCameraBtn: /Live Camera/i.test(text),
      hasBreathSection: /Breath on Glass/i.test(text),
      hasBreathDiagnosticGlobal: Boolean(breathDiag && 'noiseFloorRms' in breathDiag && 'condensationActive' in breathDiag),
    };
  `,
  );

  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 360,
    height: 800,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await sleep(250);
  const mobileOverflow360 = await evalJs(
    cdp,
    `return { scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth, ok: document.documentElement.scrollWidth <= document.documentElement.clientWidth };`,
  );

  report.studioUiControls = { ...uiCheck, mobile360: mobileOverflow360 };

  cdp.close();
} finally {
  edge.kill('SIGKILL');
  await sleep(400);
  try {
    fs.rmSync(PROFILE_DIR, { recursive: true, force: true });
  } catch {}
}

console.log(JSON.stringify(report, null, 2));

if (
  report.consoleErrors.length > 0 ||
  report.exceptions.length > 0 ||
  !report.breathCondensation?.strengthResponsive ||
  !report.breathCondensation?.monotoneAccumulation ||
  !report.breathCondensation?.diffusedRadialProfile ||
  !report.unifiedVideoGlass?.videoRevealedUnderWipe ||
  !report.unifiedVideoGlass?.didUndo ||
  !report.unifiedVideoGlass?.didRedo ||
  !report.unifiedVideoGlass?.exportOk ||
  !report.studioUiControls?.hasTopBarBreathBtn ||
  !report.studioUiControls?.hasUploadVideoBtn ||
  !report.studioUiControls?.hasLiveCameraBtn ||
  !report.studioUiControls?.hasBreathDiagnosticGlobal ||
  !report.studioUiControls?.mobile360?.ok
) {
  process.exitCode = 1;
}
