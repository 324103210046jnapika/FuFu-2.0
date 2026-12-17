import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Columns2,
  Crosshair,
  Download,
  Film,
  Loader2,
  Mic,
  MicOff,
  Pause,
  Pencil,
  Play,
  Redo2,
  RotateCcw,
  Trash2,
  Type,
  Undo2,
  Upload,
  VideoOff,
  Wind,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { SliderControl } from '@/components/ui/SliderControl';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import type {
  BreathDetectionSettings,
  BreathTrackingSnapshot,
} from '@/features/audio/types';
import { BACKGROUND_PRESETS } from '@/features/backgrounds/presets';
import type { BackgroundFitMode, BackgroundState } from '@/features/backgrounds/types';
import type { BackgroundMediaStatus } from '@/hooks/useBackgroundMedia';
import {
  serializePresetJson,
  type CustomAtmospherePreset,
} from '@/features/creative/customPresets';
import { CREATIVE_MODES } from '@/features/creative/modes';
import type {
  GestureCalibrationSettings,
  GestureTrackingSnapshot,
  TrackingPipelineState,
} from '@/features/gestures/types';
import {
  BRUSH_SIZE_MAX_PX,
  BRUSH_SIZE_MIN_PX,
  clampTextSizePx,
  TEXT_SIZE_MAX_PX,
  TEXT_SIZE_MIN_PX,
  type GlassTextItem,
} from './textTypes';
import type { CreativeModeId, StudioSettings } from '@/types/studio';
import { cn } from '@/utils/cn';
import styles from './StudioInspector.module.css';

interface StudioInspectorProps {
  isOpen: boolean;
  activeMode: CreativeModeId;
  settings: StudioSettings;
  background: BackgroundState;
  backgroundMediaStatus?: BackgroundMediaStatus;
  uploadError: string | null;
  isUploadingPhoto: boolean;
  revealPercent: number;
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  brushSizePx: number;
  textItems: GlassTextItem[];
  selectedTextId: string | null;
  isCompareActive: boolean;
  exportStatus: { message: string; isError: boolean } | null;
  customPresets: CustomAtmospherePreset[];
  activeCustomPresetId: string | null;
  handTracking: GestureTrackingSnapshot;
  calibration: GestureCalibrationSettings;
  calibrationNotice: string | null;
  breathTracking: BreathTrackingSnapshot;
  breathSettings: BreathDetectionSettings;
  onClose: () => void;
  onSelectMode: (mode: CreativeModeId) => void;
  onUpdateSetting: <K extends keyof StudioSettings>(
    key: K,
    value: StudioSettings[K],
  ) => void;
  onChangeBrushSizePx: (sizePx: number) => void;
  onAddTextNote: () => void;
  onSelectText: (id: string | null) => void;
  onUpdateTextStyle: (
    id: string,
    patch: Partial<
      Pick<GlassTextItem, 'content' | 'fontFamily' | 'align' | 'tone' | 'fontSizePx'>
    >,
  ) => void;
  onDeleteText: (id: string) => void;
  onSaveCustomPreset: (name: string) => CustomAtmospherePreset;
  onApplyCustomPreset: (id: string) => void;
  onRenameCustomPreset: (id: string, nextName: string) => void;
  onDeleteCustomPreset: (id: string) => void;
  onImportCustomPresetJson: (rawJson: string) => CustomAtmospherePreset;
  onResetSettings: () => void;
  onUploadPhoto: (file: File) => void;
  onUploadVideo: (file: File) => void;
  onToggleVideoPlayback: () => void;
  onSelectLiveCameraBackground: () => void;
  onRetryCameraBackground: () => void;
  onSelectPresetBackground: (presetId: string) => void;
  onRemoveBackground: () => void;
  onSetBackgroundFit: (fit: BackgroundFitMode) => void;
  onUpdateBackgroundLayout: (
    patch: Partial<
      Pick<BackgroundState, 'offsetX' | 'offsetY' | 'scale' | 'mirrorCamera'>
    >,
  ) => void;
  onUndo: () => void;
  onRedo: () => void;
  onToggleCompare: () => void;
  onClearGlass: () => void;
  onResetGlass: () => void;
  onRefillFog: () => void;
  onStartCamera: () => void;
  onStopCamera: () => void;
  onRevokePalmRefogPermission: () => void;
  onUpdateCalibration: <K extends keyof GestureCalibrationSettings>(
    key: K,
    value: GestureCalibrationSettings[K],
  ) => void;
  onCalibrateCenter: () => void;
  onResetCalibration: () => void;
  onStartMicrophone: () => void;
  onStopMicrophone: () => void;
  onCalibrateBreath: () => void;
  onUpdateBreathSetting: <K extends keyof BreathDetectionSettings>(
    key: K,
    value: BreathDetectionSettings[K],
  ) => void;
  onExportSnapshot: () => void;
}

const PIPELINE_STATE_LABELS: Record<TrackingPipelineState, string> = {
  idle: 'Camera Ready',
  searching: 'Searching for Hand',
  'hand-detected': 'Hand Detected',
  wiping: 'Wiping',
  pinch: 'PAUSED · Move to reposition',
  'palm-arming': 'Hold to Refog',
  'palm-refog': 'Refogging',
  'two-hand': 'Paused · 2 Hands',
  'size-control': 'Size Control Active',
  'hand-lost': 'Hand Lost',
};

export function StudioInspector({
  isOpen,
  activeMode,
  settings,
  background,
  backgroundMediaStatus,
  uploadError,
  isUploadingPhoto,
  revealPercent,
  canUndo,
  canRedo,
  undoCount,
  redoCount,
  brushSizePx,
  textItems,
  selectedTextId,
  isCompareActive,
  exportStatus,
  customPresets,
  activeCustomPresetId,
  handTracking,
  calibration,
  calibrationNotice,
  breathTracking,
  breathSettings,
  onClose,
  onSelectMode,
  onUpdateSetting,
  onChangeBrushSizePx,
  onAddTextNote,
  onSelectText,
  onUpdateTextStyle,
  onDeleteText,
  onSaveCustomPreset,
  onApplyCustomPreset,
  onRenameCustomPreset,
  onDeleteCustomPreset,
  onImportCustomPresetJson,
  onResetSettings,
  onUploadPhoto,
  onUploadVideo,
  onToggleVideoPlayback,
  onSelectLiveCameraBackground,
  onRetryCameraBackground,
  onSelectPresetBackground,
  onRemoveBackground,
  onSetBackgroundFit,
  onUpdateBackgroundLayout,
  onUndo,
  onRedo,
  onToggleCompare,
  onClearGlass,
  onResetGlass,
  onRefillFog,
  onStartCamera,
  onStopCamera,
  onRevokePalmRefogPermission,
  onUpdateCalibration,
  onCalibrateCenter,
  onResetCalibration,
  onStartMicrophone,
  onStopMicrophone,
  onCalibrateBreath,
  onUpdateBreathSetting,
  onExportSnapshot,
}: StudioInspectorProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const presetFileInputRef = useRef<HTMLInputElement>(null);
  const [isAtmosphereLabOpen, setIsAtmosphereLabOpen] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [editingPresetName, setEditingPresetName] = useState('');
  const [presetNotice, setPresetNotice] = useState<{
    message: string;
    isError: boolean;
  } | null>(null);

  const isCamIdle = handTracking.status === 'idle';
  const isCamLoading =
    handTracking.status === 'requesting-permission' ||
    handTracking.status === 'loading-model';
  const isCamError =
    handTracking.status === 'permission-denied' ||
    handTracking.status === 'unavailable' ||
    handTracking.status === 'error';
  const isCamActive = handTracking.status === 'active';

  const isMicActive = breathTracking.status === 'active';
  const isMicPending = breathTracking.status === 'requesting-permission';
  const isMicError =
    breathTracking.status === 'permission-denied' ||
    breathTracking.status === 'unavailable' ||
    breathTracking.status === 'error';

  const confidencePct = Math.round(handTracking.primaryConfidence * 100);
  const palm = handTracking.palmRefog;
  const gestureText =
    palm.state === 'palm-detected'
      ? palm.statusLabel
      : palm.state === 'confirming'
        ? `${palm.statusLabel} ${(palm.remainingMs / 1000).toFixed(1)}s`
        : palm.state === 'refogging' || palm.state === 'cancelled'
          ? palm.statusLabel
          : PIPELINE_STATE_LABELS[handTracking.pipelineState];

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      onUploadPhoto(file);
    }
    event.target.value = '';
  };

  const handleVideoFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      onUploadVideo(file);
    }
    event.target.value = '';
  };

  if (!isOpen) {
    return null;
  }

  return (
    <>
      <div className={styles.backdrop} onClick={onClose} aria-hidden="true" />
      <aside className={styles.inspector} aria-label="Studio Inspector">
        <div className={styles.header}>
          <div className={styles.titleGroup}>
            <h2 className={styles.title}>Studio</h2>
            <span className={styles.subtitle}>Inspector</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className={styles.closeBtn}
            aria-label="Close inspector"
            title="Collapse inspector"
          >
            <X size={15} strokeWidth={1.6} aria-hidden="true" />
          </button>
        </div>

        <div className={styles.body}>
          {/* 1. BACKGROUND */}
          <section className={styles.section} aria-label="Background media">
            <div className={styles.sectionHeader}>
              <h3 className={styles.sectionTitle}>Background</h3>
              <span className={styles.sectionMeta}>{background.name}</span>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              className={styles.hiddenInput}
            />
            <input
              ref={videoInputRef}
              type="file"
              accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v"
              onChange={handleVideoFileChange}
              className={styles.hiddenInput}
            />

            <div className={styles.galleryGrid} role="list" aria-label="Built-in gallery">
              {BACKGROUND_PRESETS.map((preset) => {
                const isSelected =
                  background.source === 'preset' && background.presetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onSelectPresetBackground(preset.id)}
                    className={cn(styles.thumbBtn, isSelected && styles.thumbBtnActive)}
                    title={`${preset.name} — ${preset.subtitle}`}
                    aria-label={`Select ${preset.name} background`}
                    aria-pressed={isSelected}
                  >
                    <img
                      src={preset.thumbnailUrl}
                      alt={preset.name}
                      className={styles.thumbImg}
                    />
                  </button>
                );
              })}

              <button
                type="button"
                onClick={onRemoveBackground}
                className={cn(
                  styles.thumbBtn,
                  background.source === 'none' && styles.thumbBtnActive,
                )}
                title="No photograph — glass substrate only"
                aria-label="Remove background media"
                aria-pressed={background.source === 'none'}
              >
                <span className={styles.thumbNoneLabel}>None</span>
              </button>
            </div>

            {background.source === 'upload' && background.imageUrl ? (
              <div className={styles.uploadPreviewRow}>
                <img
                  src={background.imageUrl}
                  alt={background.name}
                  className={styles.uploadThumb}
                />
                <div className={styles.uploadMeta}>
                  <span className={styles.uploadName}>{background.name}</span>
                  <span className={styles.uploadType}>Local Photo · Private</span>
                </div>
                <button
                  type="button"
                  onClick={onRemoveBackground}
                  className={styles.closeBtn}
                  aria-label="Remove uploaded photograph"
                  title="Remove uploaded photograph"
                >
                  <Trash2 size={13} strokeWidth={1.6} aria-hidden="true" />
                </button>
              </div>
            ) : null}

            {background.source === 'video' && background.videoUrl ? (
              <div className={styles.uploadPreviewRow}>
                <Film size={16} strokeWidth={1.6} aria-hidden="true" />
                <div className={styles.uploadMeta}>
                  <span className={styles.uploadName}>{background.name}</span>
                  <span className={styles.uploadType}>
                    {background.isVideoPlaying !== false ? 'Local Video · Playing' : 'Local Video · Paused'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onToggleVideoPlayback}
                  className={styles.closeBtn}
                  aria-label={background.isVideoPlaying !== false ? 'Pause background video' : 'Play background video'}
                  title={background.isVideoPlaying !== false ? 'Pause video' : 'Play video'}
                >
                  {background.isVideoPlaying !== false ? (
                    <Pause size={13} strokeWidth={1.6} aria-hidden="true" />
                  ) : (
                    <Play size={13} strokeWidth={1.6} aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={onRemoveBackground}
                  className={styles.closeBtn}
                  aria-label="Remove background video"
                  title="Remove background video"
                >
                  <Trash2 size={13} strokeWidth={1.6} aria-hidden="true" />
                </button>
              </div>
            ) : null}

            {background.source === 'camera' ? (
              <div className={styles.uploadPreviewRow}>
                <Camera size={16} strokeWidth={1.6} aria-hidden="true" />
                <div className={styles.uploadMeta}>
                  <span className={styles.uploadName}>Live Camera Feed</span>
                  <span className={styles.uploadType}>
                    {backgroundMediaStatus?.cameraStatus === 'active'
                      ? backgroundMediaStatus.sharedWithTracking
                        ? 'Live · Shared with Hand Tracking'
                        : 'Live · Local Browser Stream'
                      : backgroundMediaStatus?.cameraStatus === 'requesting-permission'
                        ? 'Awaiting permission...'
                        : 'Camera unavailable'}
                  </span>
                </div>
                {backgroundMediaStatus?.cameraStatus === 'permission-denied' ||
                backgroundMediaStatus?.cameraStatus === 'unavailable' ||
                backgroundMediaStatus?.cameraStatus === 'error' ? (
                  <button
                    type="button"
                    onClick={onRetryCameraBackground}
                    className={styles.closeBtn}
                    aria-label="Retry live camera background"
                    title="Retry live camera background"
                  >
                    <RotateCcw size={13} strokeWidth={1.6} aria-hidden="true" />
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={onRemoveBackground}
                  className={styles.closeBtn}
                  aria-label="Turn off live camera background"
                  title="Stop live camera background"
                >
                  <Trash2 size={13} strokeWidth={1.6} aria-hidden="true" />
                </button>
              </div>
            ) : null}

            <div className={styles.actionRow}>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploadingPhoto}
              >
                <Upload size={13} strokeWidth={1.6} aria-hidden="true" />
                <span>
                  {isUploadingPhoto
                    ? 'Loading...'
                    : background.source === 'upload'
                      ? 'Replace Photo'
                      : 'Upload Photo'}
                </span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => videoInputRef.current?.click()}
                disabled={isUploadingPhoto}
              >
                <Film size={13} strokeWidth={1.6} aria-hidden="true" />
                <span>{background.source === 'video' ? 'Replace Video' : 'Upload Video'}</span>
              </Button>
              <Button
                variant={background.source === 'camera' ? 'primary' : 'ghost'}
                size="sm"
                onClick={() => {
                  if (background.source === 'camera') {
                    onRemoveBackground();
                  } else {
                    onSelectLiveCameraBackground();
                  }
                }}
              >
                <Camera size={13} strokeWidth={1.6} aria-hidden="true" />
                <span>{background.source === 'camera' ? 'Camera On' : 'Live Camera'}</span>
              </Button>
            </div>

            {background.source === 'camera' && backgroundMediaStatus?.cameraError ? (
              <p className={styles.errorText} role="alert">
                {backgroundMediaStatus.cameraError}
              </p>
            ) : null}

            {background.source === 'camera' ? (
              <ToggleSwitch
                label="Mirror Camera Window"
                description="Match front-facing orientation behind glass"
                checked={background.mirrorCamera !== false}
                onChange={(val) => onUpdateBackgroundLayout({ mirrorCamera: val })}
              />
            ) : null}

            {uploadError ? <p className={styles.errorText}>{uploadError}</p> : null}

            {background.source !== 'none' ? (
              <>
                <div className={styles.segmentedRow} role="group" aria-label="Image fit">
                  <button
                    type="button"
                    onClick={() => onSetBackgroundFit('cover')}
                    className={cn(
                      styles.segBtn,
                      background.fit === 'cover' && styles.segBtnActive,
                    )}
                  >
                    Fill (Cover)
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetBackgroundFit('contain')}
                    className={cn(
                      styles.segBtn,
                      background.fit === 'contain' && styles.segBtnActive,
                    )}
                  >
                    Fit (Contain)
                  </button>
                </div>

                <SliderControl
                  label="Media Scale"
                  value={background.scale}
                  min={1}
                  max={2}
                  step={0.05}
                  displayValue={`${background.scale.toFixed(2)}×`}
                  onChange={(val) => onUpdateBackgroundLayout({ scale: val })}
                />
                <SliderControl
                  label="Horizontal Position"
                  value={background.offsetX}
                  min={-1}
                  max={1}
                  step={0.05}
                  displayValue={`${Math.round(background.offsetX * 100)}%`}
                  onChange={(val) => onUpdateBackgroundLayout({ offsetX: val })}
                />
                <SliderControl
                  label="Vertical Position"
                  value={background.offsetY}
                  min={-1}
                  max={1}
                  step={0.05}
                  displayValue={`${Math.round(background.offsetY * 100)}%`}
                  onChange={(val) => onUpdateBackgroundLayout({ offsetY: val })}
                />
              </>
            ) : null}
          </section>

          <div className={styles.divider} aria-hidden="true" />

          {/* 2. GLASS ATMOSPHERE */}
          <section className={styles.section} aria-label="Glass atmosphere">
            <div className={styles.sectionHeader}>
              <h3 className={styles.sectionTitle}>Glass Atmosphere</h3>
              <span className={styles.sectionMeta}>
                {CREATIVE_MODES.find((m) => m.id === activeMode)?.shortName}
              </span>
            </div>

            <div className={styles.presetGrid} role="radiogroup" aria-label="Atmosphere preset">
              {CREATIVE_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={m.id === activeMode}
                  onClick={() => onSelectMode(m.id)}
                  className={cn(
                    styles.segBtn,
                    m.id === activeMode && styles.segBtnActive,
                  )}
                >
                  {m.name}
                </button>
              ))}
            </div>

            <SliderControl
              label="Fog Density"
              value={settings.fogOpacity}
              min={0}
              max={0.96}
              step={0.02}
              displayValue={`${Math.round(settings.fogOpacity * 100)}%`}
              onChange={(val) => onUpdateSetting('fogOpacity', val)}
            />

            <button
              type="button"
              className={styles.labToggleBtn}
              aria-expanded={isAtmosphereLabOpen}
              onClick={() => setIsAtmosphereLabOpen((prev) => !prev)}
            >
              <span>Atmosphere Lab</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                <span className={styles.labSubBadge}>Fine Tuning</span>
                {isAtmosphereLabOpen ? (
                  <ChevronUp size={13} strokeWidth={1.6} aria-hidden="true" />
                ) : (
                  <ChevronDown size={13} strokeWidth={1.6} aria-hidden="true" />
                )}
              </span>
            </button>

            {isAtmosphereLabOpen ? (
              <div className={styles.labPanel} aria-label="Atmosphere Lab">
                <SliderControl
                  label="Condensation Intensity"
                  value={settings.condensationIntensity}
                  min={0.25}
                  max={1}
                  step={0.05}
                  displayValue={`${Math.round(settings.condensationIntensity * 100)}%`}
                  onChange={(val) => onUpdateSetting('condensationIntensity', val)}
                />
                <SliderControl
                  label="Droplet Amount"
                  value={settings.dropletAmountScale}
                  min={0}
                  max={2}
                  step={0.1}
                  displayValue={`${Math.round(settings.dropletAmountScale * 100)}%`}
                  onChange={(val) => onUpdateSetting('dropletAmountScale', val)}
                />
                <SliderControl
                  label="Droplet Movement"
                  value={settings.dropletMotionScale}
                  min={0}
                  max={2}
                  step={0.1}
                  displayValue={
                    settings.dropletMotionScale <= 0.05
                      ? 'Still'
                      : `${Math.round(settings.dropletMotionScale * 100)}%`
                  }
                  onChange={(val) => onUpdateSetting('dropletMotionScale', val)}
                />
                <SliderControl
                  label="Moisture Behavior (Recovery)"
                  value={settings.regenerationRate}
                  min={0}
                  max={1}
                  step={0.05}
                  displayValue={
                    settings.regenerationRate === 0
                      ? 'Hold'
                      : `${Math.round(settings.regenerationRate * 100)}%`
                  }
                  onChange={(val) => onUpdateSetting('regenerationRate', val)}
                />
                <SliderControl
                  label="Moisture Grain"
                  value={settings.surfaceGrain}
                  min={0}
                  max={1}
                  step={0.05}
                  displayValue={`${Math.round(settings.surfaceGrain * 100)}%`}
                  onChange={(val) => onUpdateSetting('surfaceGrain', val)}
                />
                <SliderControl
                  label="Glass Specular"
                  value={settings.specularIntensity}
                  min={0}
                  max={1}
                  step={0.05}
                  displayValue={`${Math.round(settings.specularIntensity * 100)}%`}
                  onChange={(val) => onUpdateSetting('specularIntensity', val)}
                />

                <div className={styles.presetSaveBlock}>
                  <input
                    ref={presetFileInputRef}
                    type="file"
                    accept="application/json,.json"
                    className={styles.hiddenInput}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      try {
                        const raw = await file.text();
                        const imported = onImportCustomPresetJson(raw);
                        setPresetNotice({
                          message: `Imported "${imported.name}"`,
                          isError: false,
                        });
                      } catch (err) {
                        setPresetNotice({
                          message:
                            err instanceof Error ? err.message : 'Invalid preset file.',
                          isError: true,
                        });
                      }
                    }}
                  />

                  <div className={styles.presetSaveRow}>
                    <input
                      type="text"
                      value={newPresetName}
                      onChange={(e) => setNewPresetName(e.target.value)}
                      placeholder="Custom atmosphere name"
                      maxLength={32}
                      aria-label="New custom atmosphere name"
                      className={styles.presetInput}
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        const created = onSaveCustomPreset(
                          newPresetName || `Study ${customPresets.length + 1}`,
                        );
                        setNewPresetName('');
                        setPresetNotice({
                          message: `Saved "${created.name}"`,
                          isError: false,
                        });
                      }}
                    >
                      Save
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      title="Import validated atmosphere JSON preset"
                      onClick={() => presetFileInputRef.current?.click()}
                    >
                      Import
                    </Button>
                  </div>

                  {presetNotice ? (
                    <p
                      className={
                        presetNotice.isError ? styles.errorText : styles.noticeText
                      }
                    >
                      {presetNotice.message}
                    </p>
                  ) : null}

                  {customPresets.length > 0 ? (
                    <div
                      className={styles.customPresetList}
                      aria-label="Saved custom atmospheres"
                    >
                      {customPresets.map((preset) => (
                        <div
                          key={preset.id}
                          className={cn(
                            styles.customPresetItem,
                            activeCustomPresetId === preset.id &&
                              styles.customPresetActive,
                          )}
                        >
                          {editingPresetId === preset.id ? (
                            <>
                              <input
                                type="text"
                                value={editingPresetName}
                                onChange={(e) => setEditingPresetName(e.target.value)}
                                maxLength={32}
                                aria-label="Rename custom atmosphere"
                                className={styles.presetInput}
                              />
                              <button
                                type="button"
                                className={styles.presetMiniBtn}
                                aria-label="Confirm preset rename"
                                onClick={() => {
                                  onRenameCustomPreset(preset.id, editingPresetName);
                                  setEditingPresetId(null);
                                }}
                              >
                                <Check size={12} strokeWidth={1.7} />
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                className={styles.customPresetSelectBtn}
                                onClick={() => onApplyCustomPreset(preset.id)}
                                title={`Apply ${preset.name}`}
                              >
                                {preset.name}
                              </button>
                              <div className={styles.customPresetActions}>
                                <button
                                  type="button"
                                  className={styles.presetMiniBtn}
                                  aria-label={`Rename ${preset.name}`}
                                  title="Rename preset"
                                  onClick={() => {
                                    setEditingPresetId(preset.id);
                                    setEditingPresetName(preset.name);
                                  }}
                                >
                                  <Pencil size={11} strokeWidth={1.6} />
                                </button>
                                <button
                                  type="button"
                                  className={styles.presetMiniBtn}
                                  aria-label={`Export ${preset.name} JSON`}
                                  title="Export preset JSON (settings only)"
                                  onClick={() => {
                                    const json = serializePresetJson(preset);
                                    const blob = new Blob([json], {
                                      type: 'application/json',
                                    });
                                    const url = URL.createObjectURL(blob);
                                    const a = document.createElement('a');
                                    a.href = url;
                                    a.download = `fufu-preset-${preset.name
                                      .toLowerCase()
                                      .replace(/[^a-z0-9]+/g, '-')}.json`;
                                    a.click();
                                    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                                  }}
                                >
                                  <Download size={11} strokeWidth={1.6} />
                                </button>
                                <button
                                  type="button"
                                  className={styles.presetMiniBtn}
                                  aria-label={`Delete ${preset.name}`}
                                  title="Delete preset"
                                  onClick={() => onDeleteCustomPreset(preset.id)}
                                >
                                  <Trash2 size={11} strokeWidth={1.6} />
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}
          </section>

          <div className={styles.divider} aria-hidden="true" />

          {/* 3. INTERACTION */}
          <section className={styles.section} aria-label="Glass interaction">
            <div className={styles.sectionHeader}>
              <h3 className={styles.sectionTitle}>Interaction</h3>
              <span className={styles.sectionMeta}>{revealPercent}% Revealed</span>
            </div>

            <div className={styles.meterBox}>
              <div className={styles.meterTop}>
                <span className={styles.meterLabel}>Photo Reveal Progress</span>
                <span className={styles.meterVal}>{revealPercent}%</span>
              </div>
              <div className={styles.meterTrack} aria-hidden="true">
                <div
                  className={styles.meterFill}
                  style={{ width: `${revealPercent}%` }}
                />
              </div>
            </div>

            <div className={styles.actionRow}>
              <Button variant="secondary" size="sm" onClick={onUndo} disabled={!canUndo}>
                <Undo2 size={13} strokeWidth={1.6} aria-hidden="true" />
                <span>Undo</span>
              </Button>
              <Button variant="secondary" size="sm" onClick={onRedo} disabled={!canRedo}>
                <Redo2 size={13} strokeWidth={1.6} aria-hidden="true" />
                <span>Redo</span>
              </Button>
              <Button
                variant={isCompareActive ? 'primary' : 'secondary'}
                size="sm"
                onClick={onToggleCompare}
              >
                <Columns2 size={13} strokeWidth={1.6} aria-hidden="true" />
                <span>{isCompareActive ? 'Exit Compare' : 'Before / After'}</span>
              </Button>
            </div>
            <p className={styles.hintCopy}>
              History stack: {undoCount} undo · {redoCount} redo available
            </p>

            <SliderControl
              label="Brush Thickness"
              value={brushSizePx}
              min={BRUSH_SIZE_MIN_PX}
              max={BRUSH_SIZE_MAX_PX}
              step={1}
              displayValue={`${brushSizePx} px`}
              onChange={(val) => onChangeBrushSizePx(Math.round(val))}
            />

            <div className={styles.actionRow}>
              <Button variant="secondary" size="sm" onClick={onAddTextNote}>
                <Type size={13} strokeWidth={1.6} aria-hidden="true" />
                <span>Add Text Note</span>
              </Button>
              {selectedTextId ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onDeleteText(selectedTextId)}
                >
                  <Trash2 size={13} strokeWidth={1.6} aria-hidden="true" />
                  <span>Remove Text</span>
                </Button>
              ) : null}
            </div>

            {textItems.length > 0 ? (
              <div className={styles.customPresetList} aria-label="Glass text items">
                {textItems.map((item) => {
                  const isSel = item.id === selectedTextId;
                  return (
                    <div
                      key={item.id}
                      className={cn(
                        styles.customPresetItem,
                        isSel && styles.customPresetActive,
                      )}
                    >
                      <button
                        type="button"
                        className={styles.customPresetSelectBtn}
                        onClick={() => onSelectText(isSel ? null : item.id)}
                      >
                        {item.content || 'Untitled'} · {clampTextSizePx(item.fontSizePx)} px
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : null}

            {selectedTextId ? (() => {
              const selectedItem = textItems.find((t) => t.id === selectedTextId);
              if (!selectedItem) return null;
              return (
                <SliderControl
                  label="Selected Text Size"
                  value={clampTextSizePx(selectedItem.fontSizePx)}
                  min={TEXT_SIZE_MIN_PX}
                  max={TEXT_SIZE_MAX_PX}
                  step={1}
                  displayValue={`${clampTextSizePx(selectedItem.fontSizePx)} px`}
                  onChange={(val) =>
                    onUpdateTextStyle(selectedItem.id, { fontSizePx: Math.round(val) })
                  }
                />
              );
            })() : null}

            <div className={styles.actionRow}>
              <Button variant="secondary" size="sm" onClick={onClearGlass}>
                Clear Glass
              </Button>
              <Button variant="secondary" size="sm" onClick={onRefillFog}>
                Refog Glass
              </Button>
              <Button variant="ghost" size="sm" onClick={onResetGlass}>
                Reset Glass
              </Button>
            </div>

            <ToggleSwitch
              label="Calm Motion"
              description="Pause droplet gravity & merge movement"
              checked={settings.reducedMotion}
              onChange={(val) => onUpdateSetting('reducedMotion', val)}
            />
            <ToggleSwitch
              label="Contextual Bar"
              description="Show reveal progress & quick controls"
              checked={settings.showGuidance}
              onChange={(val) => onUpdateSetting('showGuidance', val)}
            />
          </section>

          <div className={styles.divider} aria-hidden="true" />

          {/* 4. CAMERA & GESTURES */}
          <section className={styles.section} aria-label="Camera and gesture tracking">
            <div className={styles.sectionHeader}>
              <h3 className={styles.sectionTitle}>Camera &amp; Gestures</h3>
              <span className={styles.sectionMeta}>
                {isCamActive
                  ? handTracking.detectedHandsCount > 0
                    ? `${handTracking.detectedHandsCount} Hand`
                    : 'Live'
                  : isCamLoading
                    ? 'Starting'
                    : isCamError
                      ? 'Issue'
                      : 'Off'}
              </span>
            </div>

            {!isCamActive ? (
              <div className={styles.cameraFrame}>
                {isCamIdle ? (
                  <div className={styles.cameraOverlay}>
                    <Camera size={18} strokeWidth={1.5} aria-hidden="true" />
                    <p className={styles.cameraPrompt}>
                      Live preview &amp; 21-point hand skeleton appear in the Studio Camera panel.
                    </p>
                    <Button variant="secondary" size="sm" onClick={onStartCamera}>
                      Enable Camera
                    </Button>
                  </div>
                ) : null}

                {isCamLoading ? (
                  <div className={styles.cameraOverlay}>
                    <Loader2
                      size={18}
                      strokeWidth={1.6}
                      className={styles.spinner}
                      aria-hidden="true"
                    />
                    <p className={styles.cameraPrompt}>
                      {handTracking.status === 'requesting-permission'
                        ? 'Awaiting camera permission...'
                        : 'Loading local MediaPipe model...'}
                    </p>
                    <Button variant="ghost" size="sm" onClick={onStopCamera}>
                      Cancel
                    </Button>
                  </div>
                ) : null}

                {isCamError ? (
                  <div className={styles.cameraOverlay} role="alert">
                    <p className={styles.cameraPrompt}>{handTracking.errorMessage}</p>
                    <div className={styles.cameraActions}>
                      <Button variant="secondary" size="sm" onClick={onStartCamera}>
                        Retry
                      </Button>
                      <Button variant="ghost" size="sm" onClick={onStopCamera}>
                        Dismiss
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {isCamActive ? (
              <>
                <div className={styles.meterBox}>
                  <div className={styles.meterTop}>
                    <span className={styles.meterLabel}>{gestureText}</span>
                    <span className={styles.meterVal}>
                      {palm.state === 'confirming'
                        ? `${(palm.remainingMs / 1000).toFixed(1)}s`
                        : handTracking.detectedHandsCount > 0
                          ? `${confidencePct}%`
                          : '—'}
                    </span>
                  </div>
                  <div className={styles.meterTrack} aria-hidden="true">
                    <div
                      className={styles.meterFill}
                      style={{
                        width: `${
                          palm.state === 'confirming'
                            ? Math.round(palm.countdownProgress * 100)
                            : palm.state === 'refogging'
                              ? 100
                              : handTracking.detectedHandsCount > 0
                                ? confidencePct
                                : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>

                <div className={styles.actionRow}>
                  <Button variant="secondary" size="sm" onClick={onStopCamera}>
                    <VideoOff size={13} strokeWidth={1.55} aria-hidden="true" />
                    <span>Disable</span>
                  </Button>
                  <Button variant="ghost" size="sm" onClick={onCalibrateCenter}>
                    <Crosshair size={13} strokeWidth={1.55} aria-hidden="true" />
                    <span>Calibrate</span>
                  </Button>
                </div>
              </>
            ) : null}

            {calibrationNotice ? (
              <p className={styles.noticeText}>{calibrationNotice}</p>
            ) : null}

            <p className={styles.hintCopy}>
              Size control: pinch both hands briefly (400 ms) and spread apart or bring together to scale Brush or Text.
            </p>
            <SliderControl
              label="Gesture Response"
              value={calibration.smoothing}
              min={0.2}
              max={0.85}
              step={0.05}
              displayValue={`${Math.round(calibration.smoothing * 100)}%`}
              onChange={(val) => onUpdateCalibration('smoothing', val)}
            />
            <SliderControl
              label="Pinch Threshold"
              value={calibration.pinchThreshold}
              min={0.24}
              max={0.48}
              step={0.02}
              displayValue={calibration.pinchThreshold.toFixed(2)}
              onChange={(val) => onUpdateCalibration('pinchThreshold', val)}
            />
            <SliderControl
              label="Reach Padding"
              value={calibration.sensitivityPadding}
              min={0.04}
              max={0.2}
              step={0.02}
              displayValue={`${Math.round(calibration.sensitivityPadding * 100)}%`}
              onChange={(val) => onUpdateCalibration('sensitivityPadding', val)}
            />
            <ToggleSwitch
              label="Hand-Tracking Guide"
              description="Subtle fingertip cursor ring on condensed glass"
              checked={calibration.showFingertipGuide}
              onChange={(val) => onUpdateCalibration('showFingertipGuide', val)}
            />
            <ToggleSwitch
              label="Camera Skeleton"
              description="Display 21-point landmarks in camera preview"
              checked={calibration.showSkeleton}
              onChange={(val) => onUpdateCalibration('showSkeleton', val)}
            />
            <ToggleSwitch
              label="Mirror Preview"
              description="Natural front-facing orientation"
              checked={calibration.mirrorPreview}
              onChange={(val) => onUpdateCalibration('mirrorPreview', val)}
            />

            <div className={styles.gestureLegend} aria-label="Gesture reference">
              <div className={styles.gestureRow}>
                <span className={styles.gestureName}>Index Extended</span>
                <span className={styles.gestureAction}>Reveal / Wipe</span>
              </div>
              <div className={styles.gestureRow}>
                <span className={styles.gestureName}>Thumb + Index Pinch</span>
                <span className={styles.gestureAction}>Pen Up / Reposition</span>
              </div>
              <div className={styles.gestureRow}>
                <span className={styles.gestureName}>Both Hands Pinch (~400ms)</span>
                <span className={styles.gestureAction}>Resize Brush / Text</span>
              </div>
              <div className={styles.gestureRow}>
                <span className={styles.gestureName}>Open Palm (~1.6s)</span>
                <span className={styles.gestureAction}>
                  {palm.permissionEnabled ? (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                      <span>Session Active</span>
                      <button
                        type="button"
                        onClick={onRevokePalmRefogPermission}
                        className={styles.inlineRevoke}
                      >
                        Revoke
                      </button>
                    </span>
                  ) : palm.permissionState === 'declined' ? (
                    'Session Off'
                  ) : (
                    'Prompt on First Palm'
                  )}
                </span>
              </div>
            </div>
          </section>

          <div className={styles.divider} aria-hidden="true" />

          {/* 5. AUDIO BREATH INTERACTION */}
          <section className={styles.section} aria-label="Microphone breath condensation">
            <div className={styles.sectionHeader}>
              <h3 className={styles.sectionTitle}>Breath on Glass</h3>
              <span className={styles.sectionMeta}>
                {isMicActive
                  ? breathTracking.isBlowing
                    ? 'Blowing'
                    : breathTracking.isCalibrating
                      ? 'Calibrating'
                      : 'Listening'
                  : isMicPending
                    ? 'Allow'
                    : isMicError
                      ? 'Unavailable'
                      : 'Off'}
              </span>
            </div>

            <p className={styles.hintCopy}>
              Exhale steadily toward the microphone to build localized condensation (audio proxy
              only — processed locally without uploads). Open-palm hold and Refog Glass remain active.
            </p>

            <div className={styles.actionRow}>
              {isMicActive || isMicPending ? (
                <Button variant="secondary" size="sm" onClick={onStopMicrophone}>
                  <MicOff size={13} strokeWidth={1.55} aria-hidden="true" />
                  <span>Disable Mic</span>
                </Button>
              ) : (
                <Button variant="secondary" size="sm" onClick={onStartMicrophone}>
                  <Mic size={13} strokeWidth={1.55} aria-hidden="true" />
                  <span>Enable Mic Breath</span>
                </Button>
              )}

              <Button variant="ghost" size="sm" onClick={onRefillFog}>
                <Wind size={13} strokeWidth={1.55} aria-hidden="true" />
                <span>Refog Glass</span>
              </Button>
            </div>

            {isMicError && breathTracking.errorMessage ? (
              <p className={styles.errorText} role="alert">
                {breathTracking.errorMessage}
              </p>
            ) : null}

            {isMicActive ? (
              <>
                <div className={styles.meterBox}>
                  <div className={styles.meterTop}>
                    <span className={styles.meterLabel}>
                      {breathTracking.isCalibrating
                        ? 'Calibrating ambient room floor...'
                        : breathTracking.isBlowing
                          ? 'Confirmed Blowing · Adding Mist'
                          : breathTracking.isBreathCandidate
                            ? 'Airflow Candidate · Hold steady...'
                            : 'Listening for exhalation'}
                    </span>
                    <span className={styles.meterVal}>
                      {Math.round(breathTracking.airflowLevel * 100)}%
                    </span>
                  </div>
                  <div className={styles.meterTrack} aria-hidden="true">
                    <div
                      className={cn(styles.meterFill, styles.meterFillBreath)}
                      style={{
                        width: `${Math.round(
                          Math.max(
                            breathTracking.airflowLevel,
                            breathTracking.breathIntensity,
                          ) * 100,
                        )}%`,
                      }}
                    />
                  </div>
                </div>

                <div className={styles.gestureLegend} aria-label="Microphone diagnostic readout">
                  <div className={styles.gestureRow}>
                    <span className={styles.gestureName}>Permission / Mic</span>
                    <span className={styles.gestureAction}>Granted · Listening</span>
                  </div>
                  <div className={styles.gestureRow}>
                    <span className={styles.gestureName}>Room Floor / Gate</span>
                    <span className={styles.gestureAction}>
                      {breathTracking.noiseFloorRms.toFixed(4)} /{' '}
                      {breathTracking.triggerThreshold.toFixed(4)} RMS
                    </span>
                  </div>
                  <div className={styles.gestureRow}>
                    <span className={styles.gestureName}>Breath Candidate</span>
                    <span className={styles.gestureAction}>
                      {breathTracking.isBreathCandidate ? 'Detected' : 'None'}
                    </span>
                  </div>
                  <div className={styles.gestureRow}>
                    <span className={styles.gestureName}>Confirmed Blowing</span>
                    <span className={styles.gestureAction}>
                      {breathTracking.isBlowing
                        ? `Yes (${Math.round(breathTracking.breathIntensity * 100)}%)`
                        : 'No'}
                    </span>
                  </div>
                  <div className={styles.gestureRow}>
                    <span className={styles.gestureName}>Condensation Response</span>
                    <span className={styles.gestureAction}>
                      {breathTracking.condensationActive ? 'Plume Building' : 'Settled'}
                    </span>
                  </div>
                </div>

                <div className={styles.actionRow}>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={onCalibrateBreath}
                    disabled={breathTracking.isCalibrating}
                  >
                    <Crosshair size={13} strokeWidth={1.55} aria-hidden="true" />
                    <span>Calibrate Room Noise</span>
                  </Button>
                </div>
              </>
            ) : null}

            <SliderControl
              label="Breath Sensitivity"
              value={breathSettings.sensitivity}
              min={0.1}
              max={1}
              step={0.05}
              displayValue={`${Math.round(breathSettings.sensitivity * 100)}%`}
              onChange={(val) => onUpdateBreathSetting('sensitivity', val)}
            />
            <SliderControl
              label="Settle Decay"
              value={breathSettings.decayMs}
              min={150}
              max={1000}
              step={50}
              displayValue={`${breathSettings.decayMs} ms`}
              onChange={(val) => onUpdateBreathSetting('decayMs', val)}
            />
          </section>

          <div className={styles.divider} aria-hidden="true" />

          {/* 6. CAPTURE & EXPORT */}
          <section className={styles.section} aria-label="Capture and export">
            <h3 className={styles.sectionTitle}>Capture &amp; Export</h3>
            <p className={styles.hintCopy}>
              {background.source === 'video' || background.source === 'camera'
                ? 'Captures the current still frame of your background feed and condensed glass as a full-resolution PNG.'
                : 'Exports only the glass composition at full canvas resolution without studio overlays.'}
            </p>
            <div className={styles.actionRow}>
              <Button variant="primary" size="sm" onClick={onExportSnapshot}>
                <Download size={13} strokeWidth={1.6} aria-hidden="true" />
                <span>Save PNG Snapshot</span>
              </Button>
            </div>
            {exportStatus ? (
              <p className={exportStatus.isError ? styles.errorText : styles.noticeText}>
                {exportStatus.message}
              </p>
            ) : null}
          </section>
        </div>

        <div className={styles.footer}>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              onResetSettings();
              onResetCalibration();
            }}
          >
            <RotateCcw size={13} strokeWidth={1.6} aria-hidden="true" />
            <span>Defaults</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={onClose}
            className={styles.mobileDoneBtn}
          >
            Done
          </Button>
        </div>
      </aside>
    </>
  );
}
