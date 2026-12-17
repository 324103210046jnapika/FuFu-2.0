import { useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Check,
  Trash2,
} from 'lucide-react';
import type { StudioToolId } from '@/types/studio';
import { cn } from '@/utils/cn';
import {
  clampTextSizePx,
  TEXT_SIZE_MAX_PX,
  TEXT_SIZE_MIN_PX,
  type GlassTextAlign,
  type GlassTextFont,
  type GlassTextItem,
  type GlassTextTone,
} from './textTypes';
import styles from './GlassTextOverlay.module.css';

interface GlassTextOverlayProps {
  activeTool: StudioToolId;
  items: GlassTextItem[];
  selectedTextId: string | null;
  onSelectText: (id: string | null) => void;
  onAddTextAt: (normX: number, normY: number) => void;
  onPreviewTextMove: (id: string, normX: number, normY: number) => void;
  onCommitTextMove: (id: string, beforeX: number, beforeY: number) => void;
  onUpdateTextContent: (id: string, content: string, commit?: boolean) => void;
  onUpdateTextStyle: (
    id: string,
    patch: Partial<
      Pick<GlassTextItem, 'fontFamily' | 'align' | 'tone' | 'fontSizePx'>
    >,
  ) => void;
  onDeleteText: (id: string) => void;
}

interface DragState {
  id: string;
  startClientX: number;
  startClientY: number;
  originX: number;
  originY: number;
  moved: boolean;
}

export function GlassTextOverlay({
  activeTool,
  items,
  selectedTextId,
  onSelectText,
  onAddTextAt,
  onPreviewTextMove,
  onCommitTextMove,
  onUpdateTextContent,
  onUpdateTextStyle,
  onDeleteText,
}: GlassTextOverlayProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);

  const isTextTool = activeTool === 'text';
  const selectedItem = items.find((item) => item.id === selectedTextId) ?? null;

  useEffect(() => {
    if (isTextTool && selectedTextId && inputRef.current) {
      // Focus input only when freshly created or explicitly clicked
      const currentVal = selectedItem?.content ?? '';
      if (currentVal === 'Soft mist') {
        inputRef.current.focus();
        inputRef.current.select();
      }
    }
  }, [isTextTool, selectedItem?.content, selectedTextId]);

  const handleStagePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!isTextTool) return;
    if (event.target !== layerRef.current) return;
    const rect = layerRef.current.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;

    const normX = Math.min(0.9, Math.max(0.1, (event.clientX - rect.left) / rect.width));
    const normY = Math.min(0.88, Math.max(0.12, (event.clientY - rect.top) / rect.height));
    onAddTextAt(normX, normY);
  };

  const handleBoxPointerDown = (
    event: React.PointerEvent<HTMLDivElement>,
    item: GlassTextItem,
  ) => {
    event.stopPropagation();
    onSelectText(item.id);
    if (!isTextTool) return;

    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore synthetic events
    }

    setDragState({
      id: item.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originX: item.xNorm,
      originY: item.yNorm,
      moved: false,
    });
  };

  const handleBoxPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState || !layerRef.current) return;
    const rect = layerRef.current.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;

    const dx = event.clientX - dragState.startClientX;
    const dy = event.clientY - dragState.startClientY;
    if (!dragState.moved && Math.hypot(dx, dy) < 3) return;

    const nextX = Math.min(0.94, Math.max(0.06, dragState.originX + dx / rect.width));
    const nextY = Math.min(0.92, Math.max(0.08, dragState.originY + dy / rect.height));

    if (!dragState.moved) {
      setDragState((prev) => (prev ? { ...prev, moved: true } : null));
    }
    onPreviewTextMove(dragState.id, nextX, nextY);
  };

  const handleBoxPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState) return;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore synthetic capture errors
    }

    if (dragState.moved) {
      onCommitTextMove(dragState.id, dragState.originX, dragState.originY);
    }
    setDragState(null);
  };

  const cycleFontFamily = (current: GlassTextFont): GlassTextFont =>
    current === 'display' ? 'sans' : 'display';

  const cycleTone = (current: GlassTextTone): GlassTextTone =>
    current === 'ivory' ? 'charcoal' : 'ivory';

  const nextAlign = (item: GlassTextItem, align: GlassTextAlign) => {
    onUpdateTextStyle(item.id, { align });
  };

  return (
    <div
      ref={layerRef}
      className={cn(styles.overlay, isTextTool && styles.overlayInteractive)}
      onPointerDown={handleStagePointerDown}
      aria-label={isTextTool ? 'Glass text placement layer' : undefined}
    >
      {items.map((item) => {
        const isSelected = item.id === selectedTextId;
        const sizePx = clampTextSizePx(item.fontSizePx);
        const approxW = Math.max(96, Math.min(460, item.content.length * sizePx * 0.62 + 32));
        const approxH = Math.max(34, sizePx * 1.45 + 14);
        const translateX =
          item.align === 'left'
            ? '-10px'
            : item.align === 'right'
              ? 'calc(-100% + 10px)'
              : '-50%';

        return (
          <div
            key={item.id}
            role="button"
            tabIndex={isTextTool ? 0 : -1}
            aria-label={`Text layer: ${item.content || 'Empty text'}`}
            onPointerDown={(e) => handleBoxPointerDown(e, item)}
            onPointerMove={handleBoxPointerMove}
            onPointerUp={handleBoxPointerUp}
            onPointerCancel={handleBoxPointerUp}
            onKeyDown={(e) => {
              if (!isTextTool) return;
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectText(item.id);
              } else if (e.key === 'Delete' || e.key === 'Backspace') {
                e.preventDefault();
                onDeleteText(item.id);
              }
            }}
            className={cn(
              styles.textHitbox,
              isTextTool && styles.textHitboxVisible,
              isSelected && styles.textHitboxSelected,
            )}
            style={{
              left: `${item.xNorm * 100}%`,
              top: `${item.yNorm * 100}%`,
              width: `${approxW}px`,
              height: `${approxH}px`,
              transform: `translate(${translateX}, -50%)`,
            }}
          >
            {isSelected ? <span className={styles.sizePill}>{sizePx} px</span> : null}
          </div>
        );
      })}

      {isTextTool && selectedItem ? (
        <div
          className={styles.editorDock}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <input
            ref={inputRef}
            type="text"
            value={selectedItem.content}
            maxLength={64}
            onChange={(e) =>
              onUpdateTextContent(selectedItem.id, e.target.value, false)
            }
            onBlur={(e) =>
              onUpdateTextContent(selectedItem.id, e.target.value, true)
            }
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                onUpdateTextContent(
                  selectedItem.id,
                  (e.target as HTMLInputElement).value,
                  true,
                );
                (e.target as HTMLInputElement).blur();
              } else if (e.key === 'Escape') {
                onSelectText(null);
              }
            }}
            className={styles.textInput}
            placeholder="Write on glass…"
            aria-label="Selected glass text content"
          />

          <div className={styles.dockControls}>
            <button
              type="button"
              className={styles.chipBtn}
              onClick={() =>
                onUpdateTextStyle(selectedItem.id, {
                  fontFamily: cycleFontFamily(selectedItem.fontFamily),
                })
              }
              title="Toggle serif / sans typeface"
            >
              {selectedItem.fontFamily === 'display' ? 'Serif' : 'Sans'}
            </button>

            <button
              type="button"
              className={styles.chipBtn}
              onClick={() =>
                onUpdateTextStyle(selectedItem.id, {
                  tone: cycleTone(selectedItem.tone),
                })
              }
              title="Toggle text ink tone"
            >
              {selectedItem.tone === 'ivory' ? 'Ivory' : 'Ink'}
            </button>

            <div className={styles.alignGroup} role="group" aria-label="Text alignment">
              <button
                type="button"
                className={cn(
                  styles.iconBtn,
                  selectedItem.align === 'left' && styles.iconBtnActive,
                )}
                onClick={() => nextAlign(selectedItem, 'left')}
                aria-label="Align left"
              >
                <AlignLeft size={12} strokeWidth={1.7} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={cn(
                  styles.iconBtn,
                  selectedItem.align === 'center' && styles.iconBtnActive,
                )}
                onClick={() => nextAlign(selectedItem, 'center')}
                aria-label="Align center"
              >
                <AlignCenter size={12} strokeWidth={1.7} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={cn(
                  styles.iconBtn,
                  selectedItem.align === 'right' && styles.iconBtnActive,
                )}
                onClick={() => nextAlign(selectedItem, 'right')}
                aria-label="Align right"
              >
                <AlignRight size={12} strokeWidth={1.7} aria-hidden="true" />
              </button>
            </div>

            <label className={styles.sizeLabel}>
              <span>{clampTextSizePx(selectedItem.fontSizePx)} px</span>
              <input
                type="range"
                min={TEXT_SIZE_MIN_PX}
                max={TEXT_SIZE_MAX_PX}
                step={1}
                value={clampTextSizePx(selectedItem.fontSizePx)}
                onChange={(e) =>
                  onUpdateTextStyle(selectedItem.id, {
                    fontSizePx: Number(e.target.value),
                  })
                }
                aria-label="Text font size in pixels"
                className={styles.miniRange}
              />
            </label>

            <button
              type="button"
              className={styles.iconBtnDanger}
              onClick={() => onDeleteText(selectedItem.id)}
              title="Delete selected text"
              aria-label="Delete selected text"
            >
              <Trash2 size={13} strokeWidth={1.7} aria-hidden="true" />
            </button>

            <button
              type="button"
              className={styles.iconBtn}
              onClick={() => onSelectText(null)}
              title="Finish editing text"
              aria-label="Finish editing text"
            >
              <Check size={13} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
