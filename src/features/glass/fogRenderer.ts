import type { BackgroundState } from '@/features/backgrounds/types';
import type { GlassModeProfile } from './types';

function hash2D(ix: number, iy: number, seed: number): number {
  const n = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smoothstep(x - ix);
  const fy = smoothstep(y - iy);

  const a = hash2D(ix, iy, seed);
  const b = hash2D(ix + 1, iy, seed);
  const c = hash2D(ix, iy + 1, seed);
  const d = hash2D(ix + 1, iy + 1, seed);

  const top = a + (b - a) * fx;
  const bottom = c + (d - c) * fx;
  return top + (bottom - top) * fy;
}

function fbm2D(x: number, y: number, seed: number, octaves = 4): number {
  let value = 0;
  let amplitude = 0.52;
  let frequency = 1;
  let normalizer = 0;

  for (let i = 0; i < octaves; i += 1) {
    value += amplitude * valueNoise2D(x * frequency, y * frequency, seed + i * 19.3);
    normalizer += amplitude;
    amplitude *= 0.5;
    frequency *= 2.02;
  }

  return value / normalizer;
}

/**
 * Generates a 100% OPAQUE (alpha = 255) organic condensation texture offscreen.
 * Visual richness comes from domain-warped vapor highlights, shadow variation, and frost edge gradients,
 * ensuring ZERO photograph leakage through untouched glass.
 */
export function buildFogTexture(
  width: number,
  height: number,
  profile: GlassModeProfile,
  surfaceGrain: number,
  fogDensity: number,
  condensationIntensity = 0.75,
): HTMLCanvasElement {
  const texWidth = Math.max(200, Math.min(540, Math.round(width * 0.42)));
  const texHeight = Math.max(200, Math.min(540, Math.round(height * 0.42)));

  const canvas = document.createElement('canvas');
  canvas.width = texWidth;
  canvas.height = texHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  if (profile.id === 'clear') {
    return canvas;
  }

  const image = ctx.createImageData(texWidth, texHeight);
  const data = image.data;

  const [fr, fg, fb] = profile.fogTintRgb;
  const [sr, sg, sb] = profile.fogShadowRgb;
  const [er, eg, eb] = profile.frostEdgeRgb;

  const aspect = texWidth / texHeight;
  const seed = profile.id.charCodeAt(0) * 1.7 + profile.id.charCodeAt(1) * 0.9;
  const densityBoost = Math.min(1, Math.max(0.15, fogDensity));
  const intensityScale = Math.min(1.2, Math.max(0.25, condensationIntensity));

  for (let y = 0; y < texHeight; y += 1) {
    const ny = y / texHeight;
    const dy = (ny - 0.5) * 2;

    for (let x = 0; x < texWidth; x += 1) {
      const nx = x / texWidth;
      const dx = (nx - 0.5) * 2;

      const warpX = fbm2D(nx * 2.1 * aspect, ny * 2.1, seed + 3.1, 3) - 0.5;
      const warpY = fbm2D(nx * 2.1 * aspect + 5.4, ny * 2.1 - 3.7, seed + 8.7, 3) - 0.5;

      const macroCloud = fbm2D(
        (nx + warpX * 0.28) * 2.5 * aspect,
        (ny + warpY * 0.28) * 2.5,
        seed,
        4,
      );
      const midDetail = fbm2D(
        (nx + warpX * 0.16) * 6.4 * aspect + 4.2,
        (ny + warpY * 0.16) * 6.4 - 2.1,
        seed + 13,
        3,
      );
      const microVapor = valueNoise2D(
        (nx + warpX * 0.08) * 18.5 * aspect,
        (ny + warpY * 0.08) * 18.5,
        seed + 29,
      );
      const fineNoise = hash2D(x, y, seed + 41);

      const radialDist = Math.min(1, Math.hypot(dx * 0.88, dy * 0.92));
      const edgeNoise = (midDetail - 0.5) * 0.22;
      const edgeFrost =
        Math.pow(Math.max(0, radialDist + edgeNoise), 1.65) *
        profile.edgeFrostStrength *
        (0.65 + intensityScale * 0.45);

      // Multi-scale vapor blotches + fine crystalline frost highlights in frosty edges
      const crystalRidge =
        profile.id === 'frost'
          ? Math.max(0, 1 - Math.abs(microVapor - 0.5) * 4.5) * (0.28 + edgeFrost * 0.9)
          : 0;

      const cloudMix = macroCloud * 0.56 + midDetail * 0.3 + microVapor * 0.14;
      const grainFactor = (fineNoise - 0.5) * (0.03 + surfaceGrain * 0.095);
      const lightBias = Math.max(0, 1 - Math.hypot(nx - 0.34, ny - 0.26) * 1.05);

      const toneT = Math.min(
        1,
        Math.max(
          0,
          cloudMix * (0.48 + densityBoost * 0.22 + intensityScale * 0.16) +
            lightBias * 0.24 +
            grainFactor +
            crystalRidge * 0.24,
        ),
      );
      const edgeT = Math.min(1, edgeFrost * 0.92 + crystalRidge * 0.2);

      const r = sr + (fr - sr) * toneT + (er - fr) * edgeT * 0.55;
      const g = sg + (fg - sg) * toneT + (eg - fg) * edgeT * 0.55;
      const b = sb + (fb - sb) * toneT + (eb - fb) * edgeT * 0.55;

      const idx = (y * texWidth + x) * 4;
      data[idx] = Math.min(255, Math.max(0, Math.round(r)));
      data[idx + 1] = Math.min(255, Math.max(0, Math.round(g)));
      data[idx + 2] = Math.min(255, Math.max(0, Math.round(b)));
      // Critical: 100% opaque fog pixel so zero background leaks before wiping
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(image, 0, 0);
  return canvas;
}

/**
 * Generates a delicate fine-moisture micro-texture tile.
 */
export function buildMoistureGrainPattern(surfaceGrain: number): HTMLCanvasElement {
  const size = 192;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const count = Math.round(220 + surfaceGrain * 340);
  for (let i = 0; i < count; i += 1) {
    const x = hash2D(i, 3.1, 7) * size;
    const y = hash2D(i, 8.7, 19) * size;
    const r = 0.28 + hash2D(i, 1.4, 29) * (0.48 + surfaceGrain * 0.42);
    const alpha = 0.03 + hash2D(i, 5.2, 43) * 0.08;

    ctx.fillStyle =
      i % 3 === 0 ? `rgba(255,253,249,${alpha})` : `rgba(142,132,118,${alpha * 0.58})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  return canvas;
}

/**
 * Layer 1: Renders the non-destructive background media (photo, local video frame,
 * live webcam feed, or tonal architectural glass substrate).
 */
export function renderBackgroundSubstrate(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  profile: GlassModeProfile,
  specularIntensity: number,
  lightXNorm: number,
  lightYNorm: number,
  background: BackgroundState,
  backgroundImage: HTMLImageElement | null,
  backgroundVideo: HTMLVideoElement | null = null,
): void {
  const baseGrad = ctx.createLinearGradient(0, 0, width * 0.4, height);
  baseGrad.addColorStop(0, profile.substrateTop);
  baseGrad.addColorStop(1, profile.substrateBottom);
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, width, height);

  const isVideoFeed =
    (background.source === 'video' || background.source === 'camera') &&
    backgroundVideo !== null &&
    backgroundVideo.readyState >= 2 &&
    backgroundVideo.videoWidth > 0 &&
    backgroundVideo.videoHeight > 0;

  const isImageFeed =
    (background.source === 'preset' || background.source === 'upload') &&
    backgroundImage !== null &&
    backgroundImage.naturalWidth > 0;

  if (isVideoFeed || isImageFeed) {
    const mediaEl: CanvasImageSource = isVideoFeed ? backgroundVideo! : backgroundImage!;
    const mediaW = isVideoFeed ? backgroundVideo!.videoWidth : backgroundImage!.naturalWidth;
    const mediaH = isVideoFeed ? backgroundVideo!.videoHeight : backgroundImage!.naturalHeight;
    const mediaAspect = mediaW / mediaH;
    const canvasAspect = width / height;

    let drawW: number;
    let drawH: number;

    if (background.fit === 'contain') {
      if (mediaAspect > canvasAspect) {
        drawW = width * background.scale;
        drawH = drawW / mediaAspect;
      } else {
        drawH = height * background.scale;
        drawW = drawH * mediaAspect;
      }
    } else {
      if (mediaAspect > canvasAspect) {
        drawH = height * background.scale;
        drawW = drawH * mediaAspect;
      } else {
        drawW = width * background.scale;
        drawH = drawW / mediaAspect;
      }
    }

    const slackX = Math.max(0, (drawW - width) * 0.5);
    const slackY = Math.max(0, (drawH - height) * 0.5);
    const panX =
      background.fit === 'contain' ? background.offsetX * width * 0.15 : background.offsetX * slackX;
    const panY =
      background.fit === 'contain' ? background.offsetY * height * 0.15 : background.offsetY * slackY;

    const dx = (width - drawW) * 0.5 + panX;
    const dy = (height - drawH) * 0.5 + panY;

    const shouldMirror =
      background.source === 'camera' && background.mirrorCamera !== false;
    if (shouldMirror) {
      ctx.save();
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(mediaEl, width - dx - drawW, dy, drawW, drawH);
      ctx.restore();
    } else {
      ctx.drawImage(mediaEl, dx, dy, drawW, drawH);
    }
  } else {
    const cx = width * lightXNorm;
    const cy = height * lightYNorm;
    const glowRadius = Math.max(width, height) * 0.68;
    const primaryGlow = ctx.createRadialGradient(cx, cy, 0, cx, cy, glowRadius);
    primaryGlow.addColorStop(0, profile.ambientGlowColor);
    primaryGlow.addColorStop(0.45, profile.ambientSecondaryColor);
    primaryGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = primaryGlow;
    ctx.fillRect(0, 0, width, height);
  }

  if (Math.abs(lightXNorm - 0.38) > 0.02 || Math.abs(lightYNorm - 0.32) > 0.02) {
    const cx = width * lightXNorm;
    const cy = height * lightYNorm;
    const glowRadius = Math.max(width, height) * 0.5;
    const inspectGlow = ctx.createRadialGradient(cx, cy, 0, cx, cy, glowRadius);
    inspectGlow.addColorStop(0, `rgba(255, 251, 242, ${(0.22 * specularIntensity).toFixed(3)})`);
    inspectGlow.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = inspectGlow;
    ctx.fillRect(0, 0, width, height);
  }
}

/**
 * Restrained diagonal architectural glass reflection above the pane.
 */
export function renderGlassSpecularSheen(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  profile: GlassModeProfile,
  specularIntensity: number,
): void {
  const strength = Math.min(1, Math.max(0, specularIntensity)) * (0.52 + profile.specularAlpha);
  if (strength <= 0.01) return;

  const sheen = ctx.createLinearGradient(0, 0, width * 0.88, height * 0.9);
  sheen.addColorStop(0, `rgba(255, 254, 250, ${(0.16 * strength).toFixed(3)})`);
  sheen.addColorStop(0.24, `rgba(255, 252, 245, ${(0.05 * strength).toFixed(3)})`);
  sheen.addColorStop(0.52, 'rgba(255, 255, 255, 0)');
  sheen.addColorStop(1, `rgba(255, 250, 242, ${(0.04 * strength).toFixed(3)})`);

  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, width, height);
}
