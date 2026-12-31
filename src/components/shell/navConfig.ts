import {
  BookOpen,
  Compass,
  Dumbbell,
  Home,
  Layers,
  ListChecks,
  PenTool,
  RotateCcw,
} from 'lucide-react';
import type { AppTab } from '../../lib/router.ts';
import type { SyncStatus } from '../../lib/syncCoordinator.ts';

export interface NavItemConfig {
  id: AppTab;
  label: string;
  zh: string;
  icon: typeof Home;
  group: 'primary' | 'tools';
}

export const STUDIO_NAV_ITEMS: readonly NavItemConfig[] = [
  { id: 'dashboard', label: 'Today', zh: '今日', icon: Home, group: 'primary' },
  { id: 'reader', label: 'Reader', zh: '课文', icon: BookOpen, group: 'primary' },
  { id: 'practice', label: 'Practice', zh: '练习', icon: Dumbbell, group: 'primary' },
  { id: 'hanzi', label: 'Hanzi Lab', zh: '生字', icon: Layers, group: 'primary' },
  { id: 'quiz', label: 'Assessments', zh: '测验', icon: ListChecks, group: 'primary' },
  { id: 'review', label: 'Review', zh: '复习', icon: RotateCcw, group: 'primary' },
  { id: 'workshop', label: 'Workshop', zh: '造句', icon: PenTool, group: 'tools' },
  { id: 'diagnostic', label: 'Foundations', zh: '基础', icon: Compass, group: 'tools' },
];

export const PRIMARY_MOBILE_TABS: ReadonlyArray<{
  tab: AppTab;
  label: string;
  zh: string;
  icon: typeof Home;
}> = [
  { tab: 'dashboard', label: 'Today', zh: '今日', icon: Home },
  { tab: 'review', label: 'Review', zh: '复习', icon: RotateCcw },
  { tab: 'reader', label: 'Read', zh: '课文', icon: BookOpen },
  { tab: 'hanzi', label: 'Write', zh: '生字', icon: Layers },
];

export const MORE_MOBILE_TABS: readonly AppTab[] = ['practice', 'quiz', 'workshop', 'diagnostic'];

export function getDestinationTitle(tab: AppTab): string {
  if (tab === 'books') return 'Choose Textbook';
  const item = STUDIO_NAV_ITEMS.find((n) => n.id === tab);
  return item?.label ?? 'Today';
}

export interface SyncPresentation {
  status: SyncStatus;
  label: string;
  dotClass: string;
  textClass: string;
}

export function getSyncPresentation(
  syncStatus: SyncStatus | undefined,
  cloudSyncing: boolean,
  cloudEmail: string | null,
  cloudLastSynced: string | null,
  cloudError: string | null,
  storagePersisted: boolean
): SyncPresentation {
  const effective: SyncStatus =
    syncStatus ??
    (cloudSyncing
      ? 'syncing'
      : cloudError
        ? 'error'
        : cloudEmail
          ? 'synced'
          : 'local');

  switch (effective) {
    case 'syncing':
      return {
        status: 'syncing',
        label: 'Syncing…',
        dotClass: 'bg-[var(--accent-fill)]',
        textClass: 'text-[var(--accent-text)]',
      };
    case 'pending':
      return {
        status: 'pending',
        label: 'Changes waiting to sync',
        dotClass: 'bg-[var(--amber-fill)]',
        textClass: 'text-[var(--amber-text)]',
      };
    case 'offline':
      return {
        status: 'offline',
        label: 'Offline · Changes queued',
        dotClass: 'bg-[var(--amber-fill)]',
        textClass: 'text-[var(--amber-text)]',
      };
    case 'error':
      return {
        status: 'error',
        label: 'Sync needs attention',
        dotClass: 'bg-[var(--danger-fill)]',
        textClass: 'text-[var(--danger-text)]',
      };
    case 'synced': {
      const timeLabel = cloudLastSynced
        ? ` · ${new Date(cloudLastSynced).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
        : '';
      return {
        status: 'synced',
        label: `Synced${timeLabel}`,
        dotClass: 'bg-[var(--jade-fill)]',
        textClass: 'text-[var(--jade-text)]',
      };
    }
    case 'local':
    default:
      return {
        status: 'local',
        label: 'Saved on this device',
        dotClass: storagePersisted ? 'bg-[var(--jade-fill)]' : 'bg-[var(--ink-muted)]',
        textClass: 'text-[var(--ink-muted)]',
      };
  }
}
