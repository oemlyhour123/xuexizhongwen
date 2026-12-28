import { useState } from 'react';
import { Skeleton } from './ui/Skeleton.tsx';

export interface BookCoverImageProps {
  src?: string;
  alt: string;
  titleZh: string;
  titleEn: string;
  hskBadge: string;
  accentVar: string;
  softVar: string;
  textVar: string;
  size?: 'card' | 'thumb';
  priority?: boolean;
  /** Surround the cover with the 线装书 thread-bound frame. Defaults to card covers only. */
  stitched?: boolean;
  className?: string;
}

export function BookCoverImage(props: BookCoverImageProps) {
  return <CoverContent key={props.src} {...props} />;
}

function CoverContent({
  src,
  alt,
  titleZh,
  titleEn,
  hskBadge,
  accentVar,
  softVar,
  textVar,
  size = 'card',
  priority = false,
  stitched,
  className = '',
}: BookCoverImageProps) {
  const [failed, setFailed] = useState(!src);
  const [loaded, setLoaded] = useState(false);

  const showFallback = !src || failed;
  const useStitchedFrame = stitched ?? size === 'card';

  const cover = (
    <div
      className={`relative aspect-[5/7] w-full overflow-hidden border border-[var(--border)] bg-[var(--surface-muted)] ${
        useStitchedFrame ? 'rounded-[5px]' : 'rounded-[10px]'
      } ${
        size === 'card' ? 'shadow-[var(--shadow-book-cover)]' : 'shadow-[var(--shadow-subtle)]'
      } ${useStitchedFrame ? '' : className}`}
    >
      {showFallback ? (
        <div
          role="img"
          aria-label={alt}
          className={`relative flex h-full w-full flex-col justify-between overflow-hidden ${
            size === 'thumb' ? 'p-1.5' : 'p-3.5'
          }`}
          style={{
            background: `linear-gradient(150deg, var(${softVar}) 0%, var(--surface) 72%)`,
          }}
        >
          <span
            aria-hidden="true"
            className="absolute inset-y-0 left-0 w-1.5"
            style={{ backgroundColor: `var(${accentVar})` }}
          />
          <div className={size === 'thumb' ? 'pl-1' : 'pl-2.5'}>
            {size === 'card' && (
              <span
                className="inline-flex items-center rounded-[var(--radius-xs)] border px-1.5 py-0.5 text-xs font-semibold leading-none"
                style={{
                  color: `var(${textVar})`,
                  borderColor: `var(${accentVar})`,
                  backgroundColor: `var(${softVar})`,
                }}
              >
                {hskBadge}
              </span>
            )}
            <div
              lang="zh-Hans"
              className={`font-songti font-semibold leading-tight text-[var(--ink)] ${
                size === 'thumb' ? 'mt-1 text-sm' : 'mt-2.5 text-2xl'
              }`}
            >
              {titleZh}
            </div>
            {size === 'card' && (
              <div className="mt-1 text-xs font-medium text-[var(--ink-secondary-text)]">
                {titleEn}
              </div>
            )}
          </div>
          {size === 'card' && (
            <div
              className="pl-2.5 text-xs font-medium"
              style={{ color: `var(${textVar})` }}
            >
              《中文》修订版
            </div>
          )}
        </div>
      ) : (
        <>
          {!loaded && <Skeleton className="absolute inset-0 h-full w-full rounded-none" />}
          <img
            src={src}
            alt={alt}
            width={420}
            height={588}
            loading="lazy"
            decoding="async"
            fetchPriority={priority ? 'high' : 'auto'}
            onLoad={() => setLoaded(true)}
            onError={() => setFailed(true)}
            className={`relative h-full w-full object-cover dark:brightness-95 transition-opacity duration-[var(--dur-ui)] ease-[var(--ease-out)] motion-reduce:transition-none ${
              loaded ? 'opacity-100' : 'opacity-0'
            }`}
          />
        </>
      )}
    </div>
  );

  if (!useStitchedFrame) return cover;

  return (
    <div className={`book-frame-stitched w-full ${className}`}>
      {cover}
    </div>
  );
}
