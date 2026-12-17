import {
  CloudFog,
  Columns2,
  Eraser,
  Eye,
  PenLine,
  Redo2,
  RotateCcw,
  Sparkles,
  Type,
  Undo2,
  Wind,
} from 'lucide-react';
import { STUDIO_TOOLS } from '@/features/creative/modes';
import type { StudioToolId } from '@/types/studio';
import { cn } from '@/utils/cn';
import styles from './StudioToolbar.module.css';

interface StudioToolbarProps {
  activeTool: StudioToolId;
  isCleared: boolean;
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  isCompareActive: boolean;
  onSelectTool: (tool: StudioToolId) => void;
  onUndo: () => void;
  onRedo: () => void;
  onToggleCompare: () => void;
  onClearSurface: () => void;
  onRefogSurface: () => void;
  onResetSurface: () => void;
}

const TOOL_ICONS: Record<StudioToolId, typeof Eraser> = {
  wipe: Eraser,
  draw: PenLine,
  breathe: Wind,
  inspect: Eye,
  text: Type,
};

export function StudioToolbar({
  activeTool,
  isCleared,
  canUndo,
  canRedo,
  undoCount,
  redoCount,
  isCompareActive,
  onSelectTool,
  onUndo,
  onRedo,
  onToggleCompare,
  onClearSurface,
  onRefogSurface,
  onResetSurface,
}: StudioToolbarProps) {
  return (
    <aside className={styles.toolbar} aria-label="Creative tools">
      <div
        className={styles.toolGroup}
        role="radiogroup"
        aria-label="Surface interaction tool"
      >
        {STUDIO_TOOLS.map((tool) => {
          const Icon = TOOL_ICONS[tool.id];
          const isActive = tool.id === activeTool;
          return (
            <button
              key={tool.id}
              type="button"
              role="radio"
              aria-checked={isActive}
              aria-label={`${tool.label} (${tool.shortcut})`}
              title={`${tool.label} (${tool.shortcut}) — ${tool.description}`}
              onClick={() => onSelectTool(tool.id)}
              className={cn(styles.toolButton, isActive && styles.toolActive)}
            >
              <Icon size={17} strokeWidth={1.5} aria-hidden="true" />
            </button>
          );
        })}

        <div className={styles.divider} aria-hidden="true" />

        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          className={cn(styles.toolButton, !canUndo && styles.toolDisabled)}
          aria-label={`Undo wipe (${undoCount} available, Ctrl+Z)`}
          title={`Undo (${undoCount} available) · Ctrl+Z`}
        >
          <Undo2 size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          className={cn(styles.toolButton, !canRedo && styles.toolDisabled)}
          aria-label={`Redo wipe (${redoCount} available, Ctrl+Shift+Z)`}
          title={`Redo (${redoCount} available) · Ctrl+Shift+Z`}
        >
          <Redo2 size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onToggleCompare}
          aria-pressed={isCompareActive}
          className={cn(styles.toolButton, isCompareActive && styles.toolActive)}
          aria-label="Compare Before and After (B)"
          title="Compare Before / After (B)"
        >
          <Columns2 size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>

        <div className={styles.divider} aria-hidden="true" />

        <button
          type="button"
          onClick={onClearSurface}
          className={cn(styles.toolButton, isCleared && styles.toolActive)}
          aria-label="Clear glass surface (C)"
          title="Clear Glass (C) — Reveal full photograph"
        >
          <Sparkles size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onRefogSurface}
          className={styles.toolButton}
          aria-label="Refog glass smoothly"
          title="Refog Glass — Gradually replenish condensation"
        >
          <CloudFog size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onResetSurface}
          className={styles.toolButton}
          aria-label="Reset condensation (R)"
          title="Reset Glass (R) — Restore full initial fog"
        >
          <RotateCcw size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>
    </aside>
  );
}
