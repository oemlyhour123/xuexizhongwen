import { buildStrokeGuideOverlay } from '../lib/hanziGuidedPractice.ts';

export interface StrokeGuideOverlayProps {
  medians: ReadonlyArray<ReadonlyArray<ReadonlyArray<number>>> | null | undefined;
  strokeIndex: number;
  size: number;
  padding?: number;
  visible: boolean;
  accentColor?: string;
}

/**
 * Directional stroke guide overlay rendered directly over a HanziWriter canvas
 * (pointer-events-none so it never blocks drawing).
 */
export function StrokeGuideOverlay({
  medians,
  strokeIndex,
  size,
  padding = 16,
  visible,
  accentColor,
}: StrokeGuideOverlayProps) {
  const guide = buildStrokeGuideOverlay(medians, strokeIndex, size, padding);
  if (!visible || !guide) return null;

  const strokeAccent = accentColor ?? 'var(--canvas-drawing)';
  const markerFill = accentColor ?? 'var(--accent-fill)';

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden="true"
      className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible"
    >
      {/* Paper backing stroke for legibility over dark or outlined forms */}
      <path
        d={guide.pathD}
        fill="none"
        stroke="var(--canvas-paper)"
        strokeWidth={6.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={0.82}
      />

      {/* Dashed trajectory path flowing in the writing direction */}
      <path
        d={guide.pathD}
        fill="none"
        stroke={strokeAccent}
        strokeWidth={3}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray="8 6"
        className="stroke-guide-dash"
      />

      {/* Directional arrowhead at the stroke endpoint */}
      <g transform={`translate(${guide.endX}, ${guide.endY}) rotate(${guide.endAngleDeg})`}>
        <polygon points="6,0 -5,-4.5 -5,4.5" fill={strokeAccent} />
      </g>

      {/* Start marker with directional arrow */}
      <g transform={`translate(${guide.startX}, ${guide.startY})`}>
        <circle
          r={12}
          fill={markerFill}
          stroke="var(--canvas-paper)"
          strokeWidth={2.5}
        />
        <g transform={`rotate(${guide.startAngleDeg})`}>
          <path
            d="M -4.5 0 L 4.5 0 M 1 -3.5 L 4.5 0 L 1 3.5"
            fill="none"
            stroke="var(--ink-on-fill)"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      </g>
    </svg>
  );
}
