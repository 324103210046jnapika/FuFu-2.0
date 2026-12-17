const ACCEPTED_VIDEO_TYPES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

const ACCEPTED_VIDEO_EXTENSIONS = /\.(mp4|webm|mov|m4v)$/i;

const MAX_VIDEO_BYTES = 150 * 1024 * 1024; // 150 MB local browser safety bound

export interface LoadedUserVideo {
  objectUrl: string;
  name: string;
  width: number;
  height: number;
  durationSec: number;
}

export function isSupportedVideoFile(file: File): boolean {
  if (ACCEPTED_VIDEO_TYPES.has(file.type)) return true;
  if (!file.type && ACCEPTED_VIDEO_EXTENSIONS.test(file.name)) return true;
  return false;
}

/**
 * Validates and prepares a local browser object URL for video backgrounds.
 * Videos stay strictly in-browser; callers are responsible for revoking the URL when replaced or unmounted.
 */
export async function processUploadedVideo(file: File): Promise<LoadedUserVideo> {
  if (!isSupportedVideoFile(file)) {
    throw new Error('Please choose an MP4, WebM, or MOV video file.');
  }

  if (file.size > MAX_VIDEO_BYTES) {
    throw new Error('Video exceeds 150 MB. Please choose a shorter or smaller clip.');
  }

  const objectUrl = URL.createObjectURL(file);

  try {
    const metadata = await probeVideoElementMetadata(objectUrl);
    return {
      objectUrl,
      name: file.name.replace(/\.[^/.]+$/, '') || 'Uploaded Video',
      width: metadata.width,
      height: metadata.height,
      durationSec: metadata.durationSec,
    };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

function probeVideoElementMetadata(src: string): Promise<{
  width: number;
  height: number;
  durationSec: number;
}> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    let settled = false;
    const timeoutId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Timed out reading local video metadata.'));
    }, 6000);

    const cleanup = () => {
      window.clearTimeout(timeoutId);
      video.removeEventListener('loadedmetadata', onLoaded);
      video.removeEventListener('error', onError);
      video.src = '';
      video.load();
    };

    const onLoaded = () => {
      if (settled) return;
      settled = true;
      const width = video.videoWidth || 1280;
      const height = video.videoHeight || 720;
      const durationSec = Number.isFinite(video.duration) ? video.duration : 0;
      cleanup();
      if (width < 1 || height < 1) {
        reject(new Error('The selected video has invalid dimensions.'));
        return;
      }
      resolve({ width, height, durationSec });
    };

    const onError = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('This video format could not be decoded by the browser.'));
    };

    video.addEventListener('loadedmetadata', onLoaded);
    video.addEventListener('error', onError);
    video.src = src;
  });
}
