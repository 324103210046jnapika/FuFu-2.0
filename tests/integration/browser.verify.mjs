import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PREVIEW_PORT = 4183;
const PREVIEW_URL = `http://127.0.0.1:${PREVIEW_PORT}`;
const CDP_PORT = 9245;
const PROFILE_DIR = path.resolve('node_modules/.cache/fufu-browser-verify-profile');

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
  landingCheck: null,
  studioIntegration: {},
  responsive: {},
  consoleErrors: [],
  exceptions: [],
};

try {
  await waitForHttp(PREVIEW_URL);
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

  // 1. Landing Page Check
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await cdp.send('Page.navigate', { url: `${PREVIEW_URL}/` });
  await evalJs(cdp, `
    for (let i = 0; i < 40; i++) {
      const btn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('Enter the Studio'));
      if (btn) break;
      await new Promise((r) => setTimeout(r, 200));
    }
  `);
  await sleep(300);
  report.landingCheck = await evalJs(cdp, `
    const body = document.body.innerText;
    return {
      hasHero: body.includes('Touch the glass'),
      hasOpenPalmCopy: body.includes('Open Palm'),
      noStaleNocturne: !body.includes('Nocturne'),
      noHorizontalOverflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    };
  `);

  // 2. Navigate to Studio via UI CTA, verify lazy loading & studio controls
  await evalJs(cdp, `
    const enter = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('Enter the Studio'));
    if (!enter) throw new Error('Enter the Studio button not found');
    enter.click();
    for (let i = 0; i < 40; i++) {
      if (document.querySelector('canvas[aria-label="Interactive condensed glass surface"]')) break;
      await new Promise((r) => setTimeout(r, 200));
    }
  `);
  await sleep(500);

  // Dismiss quick guide if shown
  await evalJs(cdp, `
    const gotIt = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Got It');
    if (gotIt) gotIt.click();
  `);
  await sleep(250);

  // Wipe across canvas with mouse
  const box = await evalJs(cdp, `
    const r = document.querySelector('canvas[aria-label="Interactive condensed glass surface"]').getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  `);
  const sx = box.x + box.w * 0.28;
  const ex = box.x + box.w * 0.72;
  const sy = box.y + box.h * 0.48;
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: sx, y: sy, button: 'none' });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: sx, y: sy, button: 'left', clickCount: 1 });
  for (let i = 1; i <= 18; i++) {
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: sx + (ex - sx) * (i / 18),
      y: sy + Math.sin(i * 0.4) * 32,
      button: 'left',
      buttons: 1,
    });
    await sleep(12);
  }
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: ex, y: sy, button: 'left', clickCount: 1 });
  await sleep(400);

  const revealAfterWipe = await evalJs(cdp, `return document.body.innerText.match(/Revealed\\s+\\d+%/)?.[0] || '';`);

  // Undo & Redo via keyboard
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'z', modifiers: 2 });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'z', modifiers: 2 });
  await sleep(300);
  const revealAfterUndo = await evalJs(cdp, `return document.body.innerText.match(/Revealed\\s+\\d+%/)?.[0] || '';`);

  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'y', modifiers: 2 });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'y', modifiers: 2 });
  await sleep(300);
  const revealAfterRedo = await evalJs(cdp, `return document.body.innerText.match(/Revealed\\s+\\d+%/)?.[0] || '';`);

  // Manual Refog + verify zero-ghost convergence to 0%
  await evalJs(cdp, `
    const btn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Refog Glass');
    if (!btn) throw new Error('Refog Glass button missing');
    btn.click();
  `);
  await sleep(3300);
  const revealAfterRefog = await evalJs(cdp, `return document.body.innerText.match(/Revealed\\s+\\d+%/)?.[0] || '';`);

  // Open Studio Inspector, expand Atmosphere Lab, Save Custom Preset, & Export PNG
  await evalJs(cdp, `
    const studioBtn = document.querySelector('button[aria-label="Open studio inspector"]');
    if (!studioBtn) throw new Error('Open studio inspector button missing');
    studioBtn.click();
  `);
  await sleep(250);
  await evalJs(cdp, `
    const labBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('Atmosphere Lab'));
    if (!labBtn) throw new Error('Atmosphere Lab toggle missing');
    labBtn.click();
  `);
  await sleep(250);
  await evalJs(cdp, `
    const saveBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Save');
    if (!saveBtn) throw new Error('Custom Preset Save button missing');
    saveBtn.click();
    const expBtn = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes('Save PNG Snapshot'));
    if (!expBtn) throw new Error('Save PNG Snapshot button missing');
    expBtn.click();
  `);
  await sleep(250);
  const labResult = await evalJs(cdp, `
    return {
      savedToast: document.body.innerText.match(/Saved PNG\\s+\\([^)]+\\)/)?.[0] || '',
      hasCustomPreset: !!localStorage.getItem('fufu-custom-atmospheres-v1'),
      noPhotoInStorage: !(localStorage.getItem('fufu-custom-atmospheres-v1') || '').includes('data:image'),
    };
  `);

  // Toggle Dev HUD (Alt+D) and wait for lazy chunk + stats tick
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'd', modifiers: 1 });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'd', modifiers: 1 });
  const devHudVisible = await evalJs(cdp, `
    for (let i = 0; i < 25; i++) {
      const hud = document.querySelector('aside[aria-label="Developer performance and tracking diagnostics"]');
      if (hud && hud.innerText.includes('KB')) return true;
      await new Promise((r) => setTimeout(r, 150));
    }
    return false;
  `);

  report.studioIntegration = {
    revealAfterWipe,
    revealAfterUndo,
    revealAfterRedo,
    revealAfterRefog,
    ...labResult,
    devHudVisible,
  };

  // 3. Responsive checks (1440x900, 1366x768, 390x844, 360x800)
  for (const vp of [
    { name: 'desktop1440', width: 1440, height: 900, mobile: false },
    { name: 'laptop1366', width: 1366, height: 768, mobile: false },
    { name: 'mobile390', width: 390, height: 844, mobile: true },
    { name: 'mobile360', width: 360, height: 800, mobile: true },
  ]) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: vp.width,
      height: vp.height,
      deviceScaleFactor: 1,
      mobile: vp.mobile,
    });
    await sleep(300);
    report.responsive[vp.name] = await evalJs(cdp, `
      return {
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        ok: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      };
    `);
  }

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
if (
  report.consoleErrors.length > 0 ||
  report.exceptions.length > 0 ||
  !report.landingCheck?.hasHero ||
  !report.landingCheck?.noHorizontalOverflow ||
  !report.studioIntegration.revealAfterWipe ||
  report.studioIntegration.revealAfterWipe === 'Revealed 0%' ||
  report.studioIntegration.revealAfterUndo !== 'Revealed 0%' ||
  report.studioIntegration.revealAfterRedo !== report.studioIntegration.revealAfterWipe ||
  report.studioIntegration.revealAfterRefog !== 'Revealed 0%' ||
  !report.studioIntegration.savedToast ||
  !report.studioIntegration.hasCustomPreset ||
  !report.studioIntegration.devHudVisible ||
  Object.values(report.responsive).some((r) => !r.ok)
) {
  process.exitCode = 1;
}
