export const MASK_TILE_SIZE = 64;
export const MAX_HISTORY_STATES = 24;
export const MAX_HISTORY_BYTES = 16 * 1024 * 1024;

export type TileAlphaBlock = 'full' | 'empty' | Uint8Array;

export interface MaskDirtyRect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface TiledMaskSnapshot {
  width: number;
  height: number;
  cols: number;
  rows: number;
  tiles: TileAlphaBlock[];
}

export interface MaskMemoryStats {
  snapshotCount: number;
  uniqueTileBuffers: number;
  uniformTileRefs: number;
  tileBufferBytes: number;
  estimatedTotalBytes: number;
  legacyRgbaBytes: number;
}

export type RgbaRegionReader = (
  x: number,
  y: number,
  w: number,
  h: number,
) => Uint8ClampedArray;

function tilesEqual(a: TileAlphaBlock | undefined, b: TileAlphaBlock): boolean {
  if (a === undefined) return false;
  if (a === b) return true;
  if (typeof a === 'string' || typeof b === 'string') return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function extractTileFromRegion(
  regionRgba: Uint8ClampedArray,
  regionW: number,
  localX: number,
  localY: number,
  tileW: number,
  tileH: number,
): TileAlphaBlock {
  const len = tileW * tileH;
  const alphaBuf = new Uint8Array(len);
  let allFull = true;
  let allEmpty = true;
  let outIdx = 0;

  for (let py = 0; py < tileH; py += 1) {
    const rowStart = ((localY + py) * regionW + localX) * 4;
    for (let px = 0; px < tileW; px += 1) {
      const a = regionRgba[rowStart + px * 4 + 3];
      alphaBuf[outIdx] = a;
      outIdx += 1;
      if (a !== 255) allFull = false;
      if (a !== 0) allEmpty = false;
    }
  }

  if (allFull) return 'full';
  if (allEmpty) return 'empty';
  return alphaBuf;
}

export function buildTiledSnapshot(
  width: number,
  height: number,
  readRegion: RgbaRegionReader,
  prevSnapshot: TiledMaskSnapshot | null,
  dirtyRect: MaskDirtyRect | null,
): TiledMaskSnapshot {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const cols = Math.ceil(safeW / MASK_TILE_SIZE);
  const rows = Math.ceil(safeH / MASK_TILE_SIZE);

  const canPatchPrev =
    dirtyRect !== null &&
    prevSnapshot !== null &&
    prevSnapshot.width === safeW &&
    prevSnapshot.height === safeH &&
    prevSnapshot.cols === cols &&
    prevSnapshot.rows === rows;

  const tiles: TileAlphaBlock[] = canPatchPrev
    ? prevSnapshot.tiles.slice()
    : new Array<TileAlphaBlock>(cols * rows);

  let txMin = 0;
  let tyMin = 0;
  let txMax = cols - 1;
  let tyMax = rows - 1;

  if (canPatchPrev && dirtyRect) {
    const clampedMinX = Math.max(0, Math.min(safeW - 1, Math.floor(dirtyRect.minX)));
    const clampedMinY = Math.max(0, Math.min(safeH - 1, Math.floor(dirtyRect.minY)));
    const clampedMaxX = Math.max(clampedMinX, Math.min(safeW - 1, Math.ceil(dirtyRect.maxX)));
    const clampedMaxY = Math.max(clampedMinY, Math.min(safeH - 1, Math.ceil(dirtyRect.maxY)));

    txMin = Math.floor(clampedMinX / MASK_TILE_SIZE);
    tyMin = Math.floor(clampedMinY / MASK_TILE_SIZE);
    txMax = Math.floor(clampedMaxX / MASK_TILE_SIZE);
    tyMax = Math.floor(clampedMaxY / MASK_TILE_SIZE);
  }

  const readX = txMin * MASK_TILE_SIZE;
  const readY = tyMin * MASK_TILE_SIZE;
  const readMaxX = Math.min(safeW, (txMax + 1) * MASK_TILE_SIZE);
  const readMaxY = Math.min(safeH, (tyMax + 1) * MASK_TILE_SIZE);
  const readW = Math.max(1, readMaxX - readX);
  const readH = Math.max(1, readMaxY - readY);

  const regionRgba = readRegion(readX, readY, readW, readH);

  for (let ty = tyMin; ty <= tyMax; ty += 1) {
    const tileOriginY = ty * MASK_TILE_SIZE;
    const tileH = Math.min(MASK_TILE_SIZE, safeH - tileOriginY);
    const localY = tileOriginY - readY;

    for (let tx = txMin; tx <= txMax; tx += 1) {
      const tileOriginX = tx * MASK_TILE_SIZE;
      const tileW = Math.min(MASK_TILE_SIZE, safeW - tileOriginX);
      const localX = tileOriginX - readX;

      const idx = ty * cols + tx;
      const extracted = extractTileFromRegion(
        regionRgba,
        readW,
        localX,
        localY,
        tileW,
        tileH,
      );
      const prevTile = canPatchPrev ? prevSnapshot?.tiles[idx] : undefined;
      tiles[idx] = tilesEqual(prevTile, extracted) && prevTile !== undefined ? prevTile : extracted;
    }
  }

  return {
    width: safeW,
    height: safeH,
    cols,
    rows,
    tiles,
  };
}

export function createUniformTiledSnapshot(
  width: number,
  height: number,
  fill: 'full' | 'empty',
): TiledMaskSnapshot {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const cols = Math.ceil(safeW / MASK_TILE_SIZE);
  const rows = Math.ceil(safeH / MASK_TILE_SIZE);
  return {
    width: safeW,
    height: safeH,
    cols,
    rows,
    tiles: new Array<TileAlphaBlock>(cols * rows).fill(fill),
  };
}

export function classifyUniformSnapshot(
  snapshot: TiledMaskSnapshot,
): 'full' | 'empty' | 'mixed' {
  let hasFull = false;
  let hasEmpty = false;
  for (let i = 0; i < snapshot.tiles.length; i += 1) {
    const t = snapshot.tiles[i];
    if (typeof t !== 'string') return 'mixed';
    if (t === 'full') hasFull = true;
    else hasEmpty = true;
    if (hasFull && hasEmpty) return 'mixed';
  }
  return hasFull ? 'full' : 'empty';
}

export function decodeSnapshotToRgba(
  snapshot: TiledMaskSnapshot,
  targetRgba?: Uint8ClampedArray,
): Uint8ClampedArray {
  const neededLen = snapshot.width * snapshot.height * 4;
  const rgba =
    targetRgba && targetRgba.length === neededLen
      ? targetRgba
      : new Uint8ClampedArray(neededLen);

  rgba.fill(0);
  const fullPixel = 0xffffffff;
  const rgba32 = new Uint32Array(rgba.buffer, rgba.byteOffset, neededLen / 4);

  for (let ty = 0; ty < snapshot.rows; ty += 1) {
    const tileOriginY = ty * MASK_TILE_SIZE;
    const tileH = Math.min(MASK_TILE_SIZE, snapshot.height - tileOriginY);

    for (let tx = 0; tx < snapshot.cols; tx += 1) {
      const tile = snapshot.tiles[ty * snapshot.cols + tx];
      if (tile === 'empty') continue;

      const tileOriginX = tx * MASK_TILE_SIZE;
      const tileW = Math.min(MASK_TILE_SIZE, snapshot.width - tileOriginX);

      if (tile === 'full') {
        for (let py = 0; py < tileH; py += 1) {
          const rowPixelStart = (tileOriginY + py) * snapshot.width + tileOriginX;
          rgba32.fill(fullPixel, rowPixelStart, rowPixelStart + tileW);
        }
        continue;
      }

      let srcIdx = 0;
      for (let py = 0; py < tileH; py += 1) {
        let byteIdx = ((tileOriginY + py) * snapshot.width + tileOriginX) * 4;
        for (let px = 0; px < tileW; px += 1) {
          const a = tile[srcIdx];
          srcIdx += 1;
          if (a !== 0) {
            rgba[byteIdx] = 255;
            rgba[byteIdx + 1] = 255;
            rgba[byteIdx + 2] = 255;
            rgba[byteIdx + 3] = a;
          }
          byteIdx += 4;
        }
      }
    }
  }

  return rgba;
}

/**
 * Copy-on-write 64x64 8-bit alpha tile history with uniform tile collapsing
 * and immutable tile sharing across strokes, bounding Undo/Redo RAM to a fraction
 * of uncompressed RGBA snapshots while guaranteeing bit-exact restoration.
 */
export class TiledMaskHistory {
  private stack: TiledMaskSnapshot[] = [];
  private index = -1;

  public canUndo(): boolean {
    return this.index > 0;
  }

  public canRedo(): boolean {
    return this.index >= 0 && this.index < this.stack.length - 1;
  }

  public getMeta(): {
    canUndo: boolean;
    canRedo: boolean;
    undoCount: number;
    redoCount: number;
  } {
    return {
      canUndo: this.canUndo(),
      canRedo: this.canRedo(),
      undoCount: Math.max(0, this.index),
      redoCount: Math.max(0, this.stack.length - 1 - this.index),
    };
  }

  public getCurrent(): TiledMaskSnapshot | null {
    if (this.index < 0 || this.index >= this.stack.length) return null;
    return this.stack[this.index];
  }

  public reset(initialSnapshot: TiledMaskSnapshot): void {
    this.stack = [initialSnapshot];
    this.index = 0;
  }

  public push(
    width: number,
    height: number,
    readRegion: RgbaRegionReader,
    dirtyRect: MaskDirtyRect | null,
  ): TiledMaskSnapshot {
    if (this.index < this.stack.length - 1) {
      this.stack = this.stack.slice(0, this.index + 1);
    }

    const prev = this.stack[this.stack.length - 1] ?? null;
    const next = buildTiledSnapshot(width, height, readRegion, prev, dirtyRect);
    this.pushPrebuilt(next);
    return next;
  }

  public pushPrebuilt(snapshot: TiledMaskSnapshot): void {
    if (this.index < this.stack.length - 1) {
      this.stack = this.stack.slice(0, this.index + 1);
    }
    this.stack.push(snapshot);
    this.index = this.stack.length - 1;
    this.enforceBounds();
  }

  public undo(): TiledMaskSnapshot | null {
    if (!this.canUndo()) return null;
    this.index -= 1;
    return this.stack[this.index];
  }

  public redo(): TiledMaskSnapshot | null {
    if (!this.canRedo()) return null;
    this.index += 1;
    return this.stack[this.index];
  }

  public getMemoryStats(activeWidth: number, activeHeight: number): MaskMemoryStats {
    const uniqueBuffers = new Set<Uint8Array>();
    let uniformTileRefs = 0;
    let slotCount = 0;

    for (const snap of this.stack) {
      slotCount += snap.tiles.length;
      for (const tile of snap.tiles) {
        if (typeof tile === 'string') {
          uniformTileRefs += 1;
        } else {
          uniqueBuffers.add(tile);
        }
      }
    }

    let tileBufferBytes = 0;
    for (const buf of uniqueBuffers) {
      tileBufferBytes += buf.byteLength;
    }

    const estimatedTotalBytes = tileBufferBytes + slotCount * 8;
    const legacyRgbaBytes =
      this.stack.length * Math.max(1, activeWidth) * Math.max(1, activeHeight) * 4;

    return {
      snapshotCount: this.stack.length,
      uniqueTileBuffers: uniqueBuffers.size,
      uniformTileRefs,
      tileBufferBytes,
      estimatedTotalBytes,
      legacyRgbaBytes,
    };
  }

  private enforceBounds(): void {
    while (this.stack.length > MAX_HISTORY_STATES) {
      this.stack.shift();
      this.index = Math.max(0, this.index - 1);
    }

    while (this.stack.length > 2) {
      const cur = this.getCurrent();
      const w = cur?.width ?? 1;
      const h = cur?.height ?? 1;
      if (this.getMemoryStats(w, h).estimatedTotalBytes <= MAX_HISTORY_BYTES) {
        break;
      }
      this.stack.shift();
      this.index = Math.max(0, this.index - 1);
    }
  }
}
