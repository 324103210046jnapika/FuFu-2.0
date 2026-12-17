import { describe, expect, it } from 'vitest';
import {
  buildTiledSnapshot,
  classifyUniformSnapshot,
  createUniformTiledSnapshot,
  decodeSnapshotToRgba,
  MAX_HISTORY_BYTES,
  MAX_HISTORY_STATES,
  TiledMaskHistory,
  type RgbaRegionReader,
} from '@/features/glass/tiledMaskHistory';

function makeBufferReader(
  width: number,
  height: number,
  rgba: Uint8ClampedArray,
): { reader: RgbaRegionReader; pixelsRead: () => number } {
  let totalRead = 0;
  const reader: RgbaRegionReader = (rx, ry, rw, rh) => {
    totalRead += rw * rh;
    const out = new Uint8ClampedArray(rw * rh * 4);
    for (let y = 0; y < rh; y += 1) {
      for (let x = 0; x < rw; x += 1) {
        const srcX = Math.min(width - 1, Math.max(0, rx + x));
        const srcY = Math.min(height - 1, Math.max(0, ry + y));
        const srcIdx = (srcY * width + srcX) * 4;
        const dstIdx = (y * rw + x) * 4;
        out[dstIdx] = rgba[srcIdx];
        out[dstIdx + 1] = rgba[srcIdx + 1];
        out[dstIdx + 2] = rgba[srcIdx + 2];
        out[dstIdx + 3] = rgba[srcIdx + 3];
      }
    }
    return out;
  };
  return { reader, pixelsRead: () => totalRead };
}

function paintCircleAlpha(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  cx: number,
  cy: number,
  r: number,
  targetAlpha: number,
): void {
  const minX = Math.max(0, Math.floor(cx - r));
  const maxX = Math.min(width - 1, Math.ceil(cx + r));
  const minY = Math.max(0, Math.floor(cy - r));
  const maxY = Math.min(height - 1, Math.ceil(cy + r));
  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const d = Math.hypot(x - cx, y - cy);
      if (d <= r) {
        const idx = (y * width + x) * 4;
        rgba[idx] = 255;
        rgba[idx + 1] = 255;
        rgba[idx + 2] = 255;
        rgba[idx + 3] = targetAlpha;
      }
    }
  }
}

describe('TiledMaskHistory (Undo/Redo memory optimization)', () => {
  it('collapses completely fogged and completely cleared canvases to zero tile buffer bytes', () => {
    const history = new TiledMaskHistory();
    const full = createUniformTiledSnapshot(1322, 743, 'full');
    const empty = createUniformTiledSnapshot(1322, 743, 'empty');

    expect(classifyUniformSnapshot(full)).toBe('full');
    expect(classifyUniformSnapshot(empty)).toBe('empty');

    history.reset(full);
    history.pushPrebuilt(empty);

    const stats = history.getMemoryStats(1322, 743);
    expect(stats.snapshotCount).toBe(2);
    expect(stats.uniqueTileBuffers).toBe(0);
    expect(stats.tileBufferBytes).toBe(0);
    expect(stats.legacyRgbaBytes).toBe(2 * 1322 * 743 * 4);
  });

  it('restores exact pixel alpha across 24 desktop strokes while saving >90% RAM vs full RGBA snapshots', () => {
    const width = 1322;
    const height = 743;
    const live = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < live.length; i += 4) {
      live[i] = 255;
      live[i + 1] = 255;
      live[i + 2] = 255;
      live[i + 3] = 255;
    }

    const { reader, pixelsRead } = makeBufferReader(width, height, live);
    const history = new TiledMaskHistory();
    history.reset(createUniformTiledSnapshot(width, height, 'full'));

    const expectedAlphaHistory: Uint8ClampedArray[] = [];
    const snapshotAllAlphas = () => {
      const a = new Uint8ClampedArray(width * height);
      for (let i = 0; i < a.length; i += 1) a[i] = live[i * 4 + 3];
      return a;
    };
    expectedAlphaHistory.push(snapshotAllAlphas());

    // Simulate 23 realistic fingertip strokes across distinct regions (total = 24 states)
    for (let s = 1; s <= 23; s += 1) {
      const cx = 80 + ((s * 147) % (width - 160));
      const cy = 80 + ((s * 97) % (height - 160));
      const r = 18;
      paintCircleAlpha(live, width, height, cx, cy, r, (s * 7) % 180);
      history.push(width, height, reader, {
        minX: cx - r - 2,
        minY: cy - r - 2,
        maxX: cx + r + 2,
        maxY: cy + r + 2,
      });
      expectedAlphaHistory.push(snapshotAllAlphas());
    }

    const mem = history.getMemoryStats(width, height);
    expect(mem.snapshotCount).toBe(24);
    // Legacy 24 x 1322 x 743 x 4 = ~94.29 MB
    expect(mem.legacyRgbaBytes).toBe(24 * width * height * 4);
    // Tiled dirty-region alpha storage must be under 4% of legacy (~96%+ reduction)
    expect(mem.estimatedTotalBytes).toBeLessThan(mem.legacyRgbaBytes * 0.04);
    // Dirty region reader must avoid full-frame reads on every stroke
    expect(pixelsRead()).toBeLessThan(23 * width * height * 0.08);

    // Verify exact bit-for-bit restoration stepping backwards through all 23 Undo steps
    for (let idx = expectedAlphaHistory.length - 2; idx >= 0; idx -= 1) {
      const restoredSnap = history.undo();
      expect(restoredSnap).not.toBeNull();
      const restoredRgba = decodeSnapshotToRgba(restoredSnap!);
      const expected = expectedAlphaHistory[idx];
      let mismatchCount = 0;
      for (let p = 0; p < expected.length; p += 1) {
        if (restoredRgba[p * 4 + 3] !== expected[p]) mismatchCount += 1;
      }
      expect(mismatchCount).toBe(0);
    }

    // Step forward through Redo and verify bit-exact parity at tip state
    let tipSnap = history.getCurrent();
    while (history.canRedo()) {
      tipSnap = history.redo();
    }
    const tipRgba = decodeSnapshotToRgba(tipSnap!);
    const expectedTip = expectedAlphaHistory[expectedAlphaHistory.length - 1];
    let tipMismatchCount = 0;
    for (let p = 0; p < expectedTip.length; p += 1) {
      if (tipRgba[p * 4 + 3] !== expectedTip[p]) tipMismatchCount += 1;
    }
    expect(tipMismatchCount).toBe(0);
  });

  it('bounds snapshot count to MAX_HISTORY_STATES and total memory under MAX_HISTORY_BYTES', () => {
    const width = 1024;
    const height = 768;
    const history = new TiledMaskHistory();
    history.reset(createUniformTiledSnapshot(width, height, 'full'));

    const noisy = new Uint8ClampedArray(width * height * 4);
    const { reader } = makeBufferReader(width, height, noisy);

    for (let s = 1; s <= 35; s += 1) {
      for (let p = 0; p < width * height; p += 1) {
        noisy[p * 4 + 3] = (p + s * 13) % 253; // non-uniform everywhere (~768 KB per full push)
      }
      history.push(width, height, reader, null);
    }

    const mem = history.getMemoryStats(width, height);
    expect(mem.snapshotCount).toBeLessThanOrEqual(MAX_HISTORY_STATES);
    expect(mem.estimatedTotalBytes).toBeLessThanOrEqual(MAX_HISTORY_BYTES);
    expect(history.canUndo()).toBe(true);
  });

  it('captures full fallback when dimensions change between commits', () => {
    const history = new TiledMaskHistory();
    history.reset(createUniformTiledSnapshot(400, 300, 'full'));

    const nextW = 640;
    const nextH = 480;
    const resizedBuf = new Uint8ClampedArray(nextW * nextH * 4);
    paintCircleAlpha(resizedBuf, nextW, nextH, 300, 200, 30, 0);
    const { reader } = makeBufferReader(nextW, nextH, resizedBuf);

    const nextSnap = buildTiledSnapshot(nextW, nextH, reader, history.getCurrent(), {
      minX: 260,
      minY: 160,
      maxX: 340,
      maxY: 240,
    });
    expect(nextSnap.width).toBe(nextW);
    expect(nextSnap.height).toBe(nextH);
    const decoded = decodeSnapshotToRgba(nextSnap);
    expect(decoded[(200 * nextW + 300) * 4 + 3]).toBe(0);
  });
});
