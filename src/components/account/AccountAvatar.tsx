import { useState } from 'react';

export type AccountAvatarSize = 'sm' | 'md' | 'lg';

export interface AccountAvatarProps {
  avatarUrl: string | null;
  initials: string;
  label?: string;
  size?: AccountAvatarSize;
  className?: string;
}

const SIZE_CLASS: Record<AccountAvatarSize, string> = {
  // Keep text-xs (12px) as the minimum initials size across every avatar size.
  sm: 'w-7 h-7 text-xs',
  md: 'w-9 h-9 text-xs',
  lg: 'w-12 h-12 text-base',
};

interface AvatarInnerProps {
  avatarUrl: string | null;
  initials: string;
  label?: string;
  size: AccountAvatarSize;
  className: string;
}

/**
 * Keyed by `avatarUrl` from the parent so a failed image load falls back to
 * the initials badge permanently for that URL — no retry loops. Changing to
 * a different URL remounts this component and allows one fresh attempt.
 */
function AccountAvatarInner({
  avatarUrl,
  initials,
  label,
  size,
  className,
}: AvatarInnerProps) {
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(avatarUrl) && !failed;
  const a11yProps = label
    ? ({ role: 'img', 'aria-label': label } as const)
    : ({ 'aria-hidden': true } as const);

  if (showImage && avatarUrl) {
    return (
      <span
        {...a11yProps}
        className={`${SIZE_CLASS[size]} inline-flex items-center justify-center shrink-0 rounded-full overflow-hidden border border-[var(--border)] bg-[var(--surface-muted)] ${className}`}
      >
        <img
          src={avatarUrl}
          alt=""
          referrerPolicy="no-referrer"
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover"
        />
      </span>
    );
  }

  return (
    <span
      {...a11yProps}
      className={`${SIZE_CLASS[size]} inline-flex items-center justify-center shrink-0 rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--border)] font-semibold select-none leading-none ${className}`}
    >
      {initials}
    </span>
  );
}

export function AccountAvatar({
  avatarUrl,
  initials,
  label,
  size = 'md',
  className = '',
}: AccountAvatarProps) {
  return (
    <AccountAvatarInner
      key={avatarUrl ?? 'none'}
      avatarUrl={avatarUrl}
      initials={initials}
      label={label}
      size={size}
      className={className}
    />
  );
}
