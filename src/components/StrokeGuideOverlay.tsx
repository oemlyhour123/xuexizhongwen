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
 * Crisp, Duolingo-inspired directional stroke guide overlay rendered directly
 * over a HanziWriter canvas (pointer-events-none so it never blocks drawing).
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

  const strokeAccent = accentColor ?? 'var(--jade-fill)';

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden="true"
      className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible"
    >
      {/* 1. Soft translucent backing path for contrast over any outline */}
      <path
        d={guide.pathD}
        fill="none"
        stroke="var(--surface)"
        strokeWidth={7}
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={0.75}
      />

      {/* 2. Dashed trajectory path flowing in the writing direction */}
      <path
        d={guide.pathD}
        fill="none"
        stroke={strokeAccent}
        strokeWidth={3.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray="8 6"
        className="stroke-guide-dash"
      />

      {/* 3. Crisp arrowhead at the stroke's end point */}
      <g transform={`translate(${guide.endX}, ${guide.endY}) rotate(${guide.endAngleDeg})`}>
        <polygon points="6,0 -5,-5 -5,5" fill={strokeAccent} />
      </g>

      {/* 4. Tactile start-point badge with white direction arrow */}
      <g transform={`translate(${guide.startX}, ${guide.startY})`}>
        <circle
          r={13}
          fill={accentColor ?? 'var(--seal-fill)'}
          stroke="var(--surface)"
          strokeWidth={2.5}
        />
        <g transform={`rotate(${guide.startAngleDeg})`}>
          <path
            d="M -5 0 L 5 0 M 1 -4 L 5 0 L 1 4"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      </g>
    </svg>
  );
}
