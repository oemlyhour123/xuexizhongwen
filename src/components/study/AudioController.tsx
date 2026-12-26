import { Mic, Play, Repeat, Square } from 'lucide-react';
import { useEffect, useRef } from 'react';

export const READER_SPEED_OPTIONS = [0.75, 1.0, 1.15] as const;

export function formatReaderSpeedLabel(val: number): string {
  return `${val === 1 ? '1.0' : val}×`;
}

export interface AudioControllerProps {
  isAudioActive: boolean;
  isTargetLooping: boolean;
  isTargetRecording: boolean;
  rate: number;
  currentIndex: number;
  totalCount: number;
  onTogglePlayAll: () => void;
  onToggleLoop: () => void;
  onSelectRate: (rate: number) => void;
  onCycleSpeed: () => void;
  onToggleRecord: () => void;
}

/**
 * The single persistent floating study dock for Reader.
 * Measures its live rendered height via ResizeObserver and publishes `--floating-accessory-h`
 * so global notices/PWA banners stack cleanly above it.
 */
export function AudioController({
  isAudioActive,
  isTargetLooping,
  isTargetRecording,
  rate,
  currentIndex,
  totalCount,
  onTogglePlayAll,
  onToggleLoop,
  onSelectRate,
  onCycleSpeed,
  onToggleRecord,
}: AudioControllerProps) {
  const dockRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const el = dockRef.current;
    const root = document.documentElement;
    if (!el) return;

    const syncHeight = () => {
      const rect = el.getBoundingClientRect();
      const totalClearance = rect.height > 0 ? Math.ceil(rect.height + 16) : 0;
      root.style.setProperty('--floating-accessory-h', `${totalClearance}px`);
    };

    syncHeight();

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(syncHeight);
      observer.observe(el);
    }
    window.addEventListener('resize', syncHeight);
    window.addEventListener('orientationchange', syncHeight);

    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', syncHeight);
      window.removeEventListener('orientationchange', syncHeight);
      root.style.setProperty('--floating-accessory-h', '0px');
    };
  }, []);

  return (
    <div
      data-reader-controller="true"
      className="fixed kb-open:hidden bottom-[calc(var(--bottom-clearance)+var(--dock-gap))] left-[var(--main-left-offset)] right-[var(--safe-right)] z-[var(--z-dock)] px-4 pointer-events-none flex justify-center"
    >
      <div className="pointer-events-auto w-full max-w-[600px] @container">
        <div
          ref={dockRef}
          role="region"
          aria-label="Audio playback controls"
          className="w-full min-h-[60px] rounded-full studio-glass-pill border border-[var(--border)] px-2 @[340px]:px-2.5 py-1.5 flex items-center justify-between gap-1 @[340px]:gap-2"
        >
          {/* Primary indigo Play / Stop */}
          <button
            type="button"
            onClick={onTogglePlayAll}
            aria-label={isAudioActive ? 'Stop playback' : 'Play all sentences'}
            className={`min-w-[46px] min-h-[46px] w-[46px] h-[46px] rounded-full bg-[var(--accent-fill)] text-[var(--ink-on-fill)] flex items-center justify-center shrink-0 cursor-pointer hover:bg-[var(--accent-hover)] active:bg-[var(--accent-pressed)] transition-[background-color,box-shadow,transform] duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-offset-[3px] focus-visible:outline-[var(--focus-ring)] ${
              isAudioActive ? 'ring-4 ring-[var(--accent-soft)]' : ''
            }`}
          >
            {isAudioActive ? (
              <Square className="w-4 h-4 fill-current" aria-hidden="true" />
            ) : (
              <Play className="w-4 h-4 fill-current translate-x-[1px]" aria-hidden="true" />
            )}
          </button>

          {/* A-B Loop toggle */}
          <button
            type="button"
            aria-pressed={isTargetLooping}
            aria-label={isTargetLooping ? 'Stop A-B loop' : 'Loop current sentence'}
            onClick={onToggleLoop}
            className={`min-w-[44px] min-h-[44px] px-2.5 @[340px]:px-3 rounded-full text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-[background-color,color] duration-[var(--dur-fast)] ${
              isTargetLooping
                ? 'bg-[var(--surface-selected)] text-[var(--accent-text)] font-semibold'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)]'
            }`}
          >
            <Repeat className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden @[340px]:inline">
              {isTargetLooping ? 'Looping' : 'Loop'}
            </span>
          </button>

          {/* Playback speed: segmented on >=540px, tap-to-cycle below */}
          <div
            role="group"
            aria-label="Playback speed"
            className="hidden @[540px]:inline-flex items-center rounded-full bg-[var(--surface-muted)] p-0.5"
          >
            {READER_SPEED_OPTIONS.map((opt) => {
              const active = rate === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelectRate(opt)}
                  className={`min-h-[44px] px-2.5 rounded-full text-xs font-mono tabular-nums cursor-pointer transition-[background-color,color] duration-[var(--dur-fast)] ${
                    active
                      ? 'bg-[var(--surface)] text-[var(--ink)] font-semibold shadow-[var(--shadow-subtle)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {formatReaderSpeedLabel(opt)}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={onCycleSpeed}
            aria-label={`Playback speed ${formatReaderSpeedLabel(rate)}. Tap to change`}
            className="@[540px]:hidden min-h-[44px] min-w-[50px] px-2.5 rounded-full bg-[var(--surface-muted)] text-xs font-mono font-semibold tabular-nums text-[var(--ink)] inline-flex items-center justify-center cursor-pointer"
          >
            {formatReaderSpeedLabel(rate)}
          </button>

          {/* Shadowing record button */}
          <button
            type="button"
            aria-pressed={isTargetRecording}
            aria-label={isTargetRecording ? 'Stop shadowing recording' : 'Record shadowing audio'}
            onClick={onToggleRecord}
            className={`min-h-[44px] min-w-[44px] px-2.5 @[340px]:px-3.5 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-[background-color,color] duration-[var(--dur-fast)] ${
              isTargetRecording
                ? 'bg-[var(--seal-fill)] text-[var(--ink-on-fill)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)]'
            }`}
          >
            {isTargetRecording ? (
              <Square className="w-3.5 h-3.5 fill-current shrink-0" aria-hidden="true" />
            ) : (
              <Mic className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            )}
            <span className="hidden @[340px]:inline">
              {isTargetRecording ? 'Stop' : 'Mic'}
            </span>
          </button>

          {/* Sentence progress counter */}
          <span className="hidden @[540px]:inline font-mono text-xs tabular-nums text-[var(--ink-muted)] pr-2 pl-1 whitespace-nowrap">
            {currentIndex + 1}/{totalCount}
          </span>
        </div>
      </div>
    </div>
  );
}
