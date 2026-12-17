import { useEffect, useState } from 'react';
import type { RefObject } from 'react';
import type { BreathTrackingSnapshot } from '@/features/audio/types';
import type {
  GlassEngine,
  GlassRuntimeDiagnostics,
} from '@/features/glass/GlassEngine';
import type { GestureTrackingSnapshot } from './types';
import styles from './TrackingDiagnosticsOverlay.module.css';

interface TrackingDiagnosticsOverlayProps {
  visible: boolean;
  snapshot: GestureTrackingSnapshot;
  breathSnapshot?: BreathTrackingSnapshot;
  engineRef: RefObject<GlassEngine | null>;
}

export function TrackingDiagnosticsOverlay({
  visible,
  snapshot,
  breathSnapshot,
  engineRef,
}: TrackingDiagnosticsOverlayProps) {
  const [engineStats, setEngineStats] = useState<GlassRuntimeDiagnostics | null>(null);

  useEffect(() => {
    if (!visible) return;
    const sample = () => {
      const diag = engineRef.current?.getRuntimeDiagnostics() ?? null;
      setEngineStats(diag);
    };
    sample();
    const id = window.setInterval(sample, 250);
    return () => window.clearInterval(id);
  }, [engineRef, visible]);

  if (!visible) return null;

  const d = snapshot.diagnostics;
  const isCamActive = snapshot.status === 'active';
  const hasProcessedCam = isCamActive && Boolean(d && d.processedFrames > 0);

  return (
    <aside className={styles.overlay} aria-label="Developer performance and tracking diagnostics">
      <div className={styles.title}>Dev Performance &amp; Tracking (Alt+D)</div>

      <span>FPS / Frame (avg · p95)</span>
      <span className={styles.val}>
        {engineStats && engineStats.fps > 0
          ? `${engineStats.fps} FPS (${engineStats.avgFrameMs} · p95 ${engineStats.p95FrameMs} ms)`
          : 'Unavailable (warming up)'}
      </span>

      <span>Canvas Render (avg / p95)</span>
      <span className={styles.val}>
        {engineStats
          ? `${engineStats.avgRenderMs} / p95 ${engineStats.p95RenderMs} ms`
          : 'Unavailable'}
      </span>

      <span>Canvas / DPR / rAF Drop</span>
      <span className={styles.val}>
        {engineStats
          ? `${engineStats.width}×${engineStats.height} @ ${engineStats.dpr}× · ${engineStats.droppedFrames} drop`
          : 'Unavailable'}
      </span>

      <span>Profile / Reveal</span>
      <span className={styles.val}>
        {engineStats ? `${engineStats.mode} · ${engineStats.revealPercent}%` : 'Unavailable'}
      </span>

      <span>Droplets / Merges</span>
      <span className={styles.val}>
        {engineStats
          ? `${engineStats.dropletsTotal} active / ${engineStats.dropletMerges} merges`
          : 'Unavailable'}
      </span>

      <span>History (Undo / Redo)</span>
      <span className={styles.val}>
        {engineStats
          ? `${engineStats.undoDepth} / ${engineStats.redoDepth} (${engineStats.historyMemoryKb} KB / 16 MB cap)`
          : 'Unavailable'}
      </span>

      <span>Tracking State</span>
      <span className={styles.val}>{snapshot.pipelineState}</span>

      <span>Gesture / Reason</span>
      <span className={styles.val}>
        {hasProcessedCam && d
          ? `${snapshot.primaryGesture} · ${d.transitionReason}`
          : isCamActive
            ? 'Pending frame…'
            : 'N/A (camera off)'}
      </span>

      <span>Hand Confidence</span>
      <span className={styles.val}>
        {!isCamActive
          ? 'N/A (camera off)'
          : snapshot.detectedHandsCount > 0 && d
            ? `${Math.round(d.confidence * 100)}%`
            : 'N/A (no hand)'}
      </span>

      <span>Palm Permission / Flow</span>
      <span className={styles.val}>
        {`${snapshot.palmRefog.permissionState} · ${snapshot.palmRefog.state}`}
      </span>

      <span>Cam / Detect FPS</span>
      <span className={styles.val}>
        {hasProcessedCam && d
          ? `${d.cameraFps} / ${d.detectionFps}`
          : isCamActive
            ? 'Waiting frames…'
            : 'N/A (camera off)'}
      </span>

      <span>MediaPipe Inference</span>
      <span className={styles.val}>
        {hasProcessedCam && d
          ? `${d.inferenceMs} / ${d.avgInferenceMs} ms`
          : isCamActive
            ? 'Pending…'
            : 'N/A (camera off)'}
      </span>

      <span>Pipeline Latency</span>
      <span className={styles.val}>
        {hasProcessedCam && d ? `${d.pipelineLatencyMs} ms` : 'N/A (camera off)'}
      </span>

      <span>Dropped Cam Frames</span>
      <span className={styles.val}>
        {!isCamActive
          ? 'N/A (camera off)'
          : d?.droppedCameraFrames !== null && d?.droppedCameraFrames !== undefined
            ? `${d.droppedCameraFrames}`
            : 'Unavailable'}
      </span>

      <span>Cam Proc / Skipped</span>
      <span className={styles.val}>
        {isCamActive && d ? `${d.processedFrames} / ${d.skippedFrames}` : 'N/A (camera off)'}
      </span>

      <span>Filtered Tip / Canvas</span>
      <span className={styles.val}>
        {isCamActive && d?.filteredTip && d?.canvasCoords
          ? `(${d.filteredTip.x},${d.filteredTip.y}) → ${d.canvasCoords.x},${d.canvasCoords.y}px`
          : 'N/A'}
      </span>

      <span>Mic Breath / Status</span>
      <span className={styles.val}>
        {breathSnapshot
          ? breathSnapshot.status === 'active'
            ? `${breathSnapshot.isBlowing ? 'BLOWING' : breathSnapshot.isBreathCandidate ? 'Candidate' : 'Listening'} · ${breathSnapshot.condensationActive ? 'Condensing' : 'Idle'}`
            : breathSnapshot.status
          : 'N/A'}
      </span>

      <span>Mic RMS / Floor / Gate</span>
      <span className={styles.val}>
        {breathSnapshot && breathSnapshot.status === 'active'
          ? `${breathSnapshot.rmsLevel.toFixed(4)} / ${breathSnapshot.noiseFloorRms.toFixed(4)} / ${breathSnapshot.triggerThreshold.toFixed(4)}`
          : 'N/A (mic off)'}
      </span>
    </aside>
  );
}
