import type { Point2D, TrackingDiagnosticsSnapshot, TrackingPipelineState } from './types';

export interface FrameTelemetryInput {
  nowMs: number;
  inferenceMs: number;
  pipelineLatencyMs: number;
  confidence: number;
  droppedCameraFrames: number | null;
  rawTip: Point2D | null;
  filteredTip: Point2D | null;
  rawPalm: Point2D | null;
  filteredPalm: Point2D | null;
  canvasCoords: Point2D | null;
  gestureState: TrackingPipelineState;
  transitionReason: string;
  strokeActive: boolean;
  strokeBreakReason: string;
}

function roundPt(pt: Point2D | null): Point2D | null {
  if (!pt) return null;
  return {
    x: Math.round(pt.x * 1000) / 1000,
    y: Math.round(pt.y * 1000) / 1000,
  };
}

export class TrackingDiagnostics {
  private processedFrames = 0;
  private skippedFrames = 0;

  private lastCameraArrivalMs = 0;
  private lastUpdateMs = 0;
  private cameraDtAvg = 33.3;
  private updateDtAvg = 33.3;
  private inferenceMsLast = 0;
  private inferenceMsAvg = 0;
  private pipelineLatencyMs = 0;
  private confidence = 0;
  private droppedCameraFrames: number | null = null;

  private rawTip: Point2D | null = null;
  private filteredTip: Point2D | null = null;
  private rawPalm: Point2D | null = null;
  private filteredPalm: Point2D | null = null;
  private canvasCoords: Point2D | null = null;
  private gestureState: TrackingPipelineState = 'idle';
  private transitionReason = 'idle';
  private strokeActive = false;
  private strokeBreakReason = 'none';

  public reset(): void {
    this.processedFrames = 0;
    this.skippedFrames = 0;
    this.lastCameraArrivalMs = 0;
    this.lastUpdateMs = 0;
    this.cameraDtAvg = 33.3;
    this.updateDtAvg = 33.3;
    this.inferenceMsLast = 0;
    this.inferenceMsAvg = 0;
    this.pipelineLatencyMs = 0;
    this.confidence = 0;
    this.droppedCameraFrames = null;
    this.rawTip = null;
    this.filteredTip = null;
    this.rawPalm = null;
    this.filteredPalm = null;
    this.canvasCoords = null;
    this.gestureState = 'idle';
    this.transitionReason = 'idle';
    this.strokeActive = false;
    this.strokeBreakReason = 'none';
  }

  public recordCameraFrame(nowMs: number): void {
    if (this.lastCameraArrivalMs > 0) {
      const dt = nowMs - this.lastCameraArrivalMs;
      if (dt > 1 && dt < 500) {
        this.cameraDtAvg = this.cameraDtAvg * 0.85 + dt * 0.15;
      }
    }
    this.lastCameraArrivalMs = nowMs;
  }

  public recordSkippedFrame(): void {
    this.skippedFrames += 1;
  }

  public recordProcessedFrame(input: FrameTelemetryInput): void {
    this.processedFrames += 1;
    if (this.lastUpdateMs > 0) {
      const dt = input.nowMs - this.lastUpdateMs;
      if (dt > 1 && dt < 500) {
        this.updateDtAvg = this.updateDtAvg * 0.8 + dt * 0.2;
      }
    }
    this.lastUpdateMs = input.nowMs;
    this.inferenceMsLast = input.inferenceMs;
    this.inferenceMsAvg =
      this.processedFrames === 1
        ? input.inferenceMs
        : this.inferenceMsAvg * 0.85 + input.inferenceMs * 0.15;
    this.pipelineLatencyMs = input.pipelineLatencyMs;
    this.confidence = input.confidence;
    this.droppedCameraFrames = input.droppedCameraFrames;
    this.rawTip = roundPt(input.rawTip);
    this.filteredTip = roundPt(input.filteredTip);
    this.rawPalm = roundPt(input.rawPalm);
    this.filteredPalm = roundPt(input.filteredPalm);
    this.canvasCoords = input.canvasCoords
      ? { x: Math.round(input.canvasCoords.x), y: Math.round(input.canvasCoords.y) }
      : null;
    this.gestureState = input.gestureState;
    this.transitionReason = input.transitionReason;
    this.strokeActive = input.strokeActive;
    this.strokeBreakReason = input.strokeBreakReason;
  }

  public getSnapshot(): TrackingDiagnosticsSnapshot {
    return {
      cameraFps: this.cameraDtAvg > 0 ? Math.round(1000 / this.cameraDtAvg) : 0,
      detectionFps: this.updateDtAvg > 0 ? Math.round(1000 / this.updateDtAvg) : 0,
      inferenceMs: Math.round(this.inferenceMsLast * 10) / 10,
      avgInferenceMs: Math.round(this.inferenceMsAvg * 10) / 10,
      updateIntervalMs: Math.round(this.updateDtAvg * 10) / 10,
      pipelineLatencyMs: Math.round(this.pipelineLatencyMs * 10) / 10,
      confidence: Math.round(this.confidence * 100) / 100,
      droppedCameraFrames: this.droppedCameraFrames,
      skippedFrames: this.skippedFrames,
      processedFrames: this.processedFrames,
      rawTip: this.rawTip,
      filteredTip: this.filteredTip,
      rawPalm: this.rawPalm,
      filteredPalm: this.filteredPalm,
      canvasCoords: this.canvasCoords,
      gestureState: this.gestureState,
      transitionReason: this.transitionReason,
      strokeActive: this.strokeActive,
      strokeBreakReason: this.strokeBreakReason,
    };
  }
}
