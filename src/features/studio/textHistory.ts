import type { GlassTextItem } from './textTypes';

export type StudioUndoSource = 'mask' | 'text';

export interface TextHistoryDelta {
  beforeItems: GlassTextItem[];
  afterItems: GlassTextItem[];
  beforeSelectedId: string | null;
  afterSelectedId: string | null;
}

export interface UnifiedHistorySnapshot {
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
}

function cloneItems(items: GlassTextItem[]): GlassTextItem[] {
  return items.map((item) => ({ ...item }));
}

/**
 * Coordinates interleaved mask and glass-text Undo/Redo actions so:
 * - Resizing, moving, editing, adding, or deleting text is cleanly undoable/redoable.
 * - Mask strokes remain isolated from text edits and text survives mask Undo/Redo.
 */
export class UnifiedStudioHistory {
  private undoTimeline: StudioUndoSource[] = [];
  private redoTimeline: StudioUndoSource[] = [];
  private textUndoStack: TextHistoryDelta[] = [];
  private textRedoStack: TextHistoryDelta[] = [];
  private prevMaskUndoCount = 0;
  private suppressNextMaskIncrement = false;

  public syncMaskHistory(maskUndoCount: number): void {
    if (this.suppressNextMaskIncrement) {
      this.suppressNextMaskIncrement = false;
      this.prevMaskUndoCount = maskUndoCount;
      return;
    }

    const delta = maskUndoCount - this.prevMaskUndoCount;
    if (delta > 0) {
      for (let i = 0; i < delta; i += 1) {
        this.undoTimeline.push('mask');
      }
      // Fresh mask stroke clears forward redo timeline & text redo branch
      this.redoTimeline = [];
      this.textRedoStack = [];
    } else if (delta < 0) {
      // Mask history trimmed externally (e.g., byte eviction cap): reconcile oldest mask entries
      let toDrop = -delta;
      this.undoTimeline = this.undoTimeline.filter((entry) => {
        if (entry === 'mask' && toDrop > 0) {
          toDrop -= 1;
          return false;
        }
        return true;
      });
    }
    this.prevMaskUndoCount = maskUndoCount;
  }

  public recordTextChange(
    beforeItems: GlassTextItem[],
    afterItems: GlassTextItem[],
    beforeSelectedId: string | null,
    afterSelectedId: string | null,
  ): void {
    this.textUndoStack.push({
      beforeItems: cloneItems(beforeItems),
      afterItems: cloneItems(afterItems),
      beforeSelectedId,
      afterSelectedId,
    });
    if (this.textUndoStack.length > 32) {
      this.textUndoStack.shift();
      const firstTextIdx = this.undoTimeline.indexOf('text');
      if (firstTextIdx >= 0) {
        this.undoTimeline.splice(firstTextIdx, 1);
      }
    }
    this.textRedoStack = [];
    this.undoTimeline.push('text');
    this.redoTimeline = [];
  }

  public popUndo(maskCanUndo: boolean):
    | { kind: 'text'; restoreItems: GlassTextItem[]; restoreSelectedId: string | null }
    | { kind: 'mask' }
    | null {
    const source = this.undoTimeline[this.undoTimeline.length - 1];
    if (source === 'text' && this.textUndoStack.length > 0) {
      this.undoTimeline.pop();
      const delta = this.textUndoStack.pop()!;
      this.textRedoStack.push(delta);
      this.redoTimeline.push('text');
      return {
        kind: 'text',
        restoreItems: cloneItems(delta.beforeItems),
        restoreSelectedId: delta.beforeSelectedId,
      };
    }

    if (source === 'mask' && maskCanUndo) {
      this.undoTimeline.pop();
      this.redoTimeline.push('mask');
      this.suppressNextMaskIncrement = true;
      return { kind: 'mask' };
    }

    if (maskCanUndo) {
      this.suppressNextMaskIncrement = true;
      return { kind: 'mask' };
    }
    return null;
  }

  public popRedo(maskCanRedo: boolean):
    | { kind: 'text'; restoreItems: GlassTextItem[]; restoreSelectedId: string | null }
    | { kind: 'mask' }
    | null {
    const source = this.redoTimeline[this.redoTimeline.length - 1];
    if (source === 'text' && this.textRedoStack.length > 0) {
      this.redoTimeline.pop();
      const delta = this.textRedoStack.pop()!;
      this.textUndoStack.push(delta);
      this.undoTimeline.push('text');
      return {
        kind: 'text',
        restoreItems: cloneItems(delta.afterItems),
        restoreSelectedId: delta.afterSelectedId,
      };
    }

    if (source === 'mask' && maskCanRedo) {
      this.redoTimeline.pop();
      this.undoTimeline.push('mask');
      this.suppressNextMaskIncrement = true;
      return { kind: 'mask' };
    }

    if (maskCanRedo) {
      this.suppressNextMaskIncrement = true;
      return { kind: 'mask' };
    }
    return null;
  }

  public getSummary(maskUndoCount: number, maskRedoCount: number): UnifiedHistorySnapshot {
    const undoCount = maskUndoCount + this.textUndoStack.length;
    const redoCount = maskRedoCount + this.textRedoStack.length;
    return {
      canUndo: undoCount > 0,
      canRedo: redoCount > 0,
      undoCount,
      redoCount,
    };
  }
}
