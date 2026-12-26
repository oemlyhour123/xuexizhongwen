export interface ProgressLineProps {
  value: number;
  max: number;
  /** Required accessible label describing what is progressing. */
  label: string;
  /** Optional CSS variable name for bar fill (defaults to '--accent-fill'). */
  colorVar?: string;
  /** Visual thickness. */
  size?: 'thin' | 'normal';
  className?: string;
}

export function ProgressLine({
  value,
  max,
  label,
  colorVar = '--accent-fill',
  size = 'thin',
  className = '',
}: ProgressLineProps) {
  const safeMax = max > 0 ? max : 1;
  const clampedValue = Math.max(0, Math.min(safeMax, value));
  const ratio = clampedValue / safeMax;

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.round(clampedValue)}
      className={`w-full overflow-hidden rounded-full bg-[var(--surface-muted)] ${
        size === 'thin' ? 'h-[3px]' : 'h-1.5'
      } ${className}`}
    >
      <div
        className="h-full w-full origin-left rounded-full transition-transform duration-[var(--dur-progress)] ease-[var(--ease-out)] motion-reduce:transition-none"
        style={{
          transform: `scaleX(${ratio})`,
          backgroundColor: `var(${colorVar})`,
        }}
      />
    </div>
  );
}
