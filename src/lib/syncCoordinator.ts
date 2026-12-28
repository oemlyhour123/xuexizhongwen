/**
 * Single-flight cloud sync coordinator with:
 * - Session-generation guard (stale syncs after sign-out or account switch cannot write)
 * - Dirty-mutation tracking (local edits during an in-flight sync re-schedule another sync)
 * - Unified SyncStatus state machine shared across App, Layout, and Dashboard
 */

export type SyncStatus = 'local' | 'pending' | 'syncing' | 'synced' | 'offline' | 'error';

export interface SyncCoordinatorState {
  status: SyncStatus;
  userId: string | null;
  lastSyncedAt: string | null;
  lastError: string | null;
  dirtyCount: number;
}

export interface SyncRunOutcome {
  syncedAt: string;
}

export interface SyncCoordinatorDeps {
  performSync: (userId: string, isCurrentSession: () => boolean) => Promise<SyncRunOutcome>;
  isOnline?: () => boolean;
  debounceMs?: number;
  onSynced?: (outcome: SyncRunOutcome) => Promise<void> | void;
}

export interface SyncCoordinator {
  getState: () => SyncCoordinatorState;
  subscribe: (listener: (state: SyncCoordinatorState) => void) => () => void;
  setSession: (userId: string | null) => number;
  getGeneration: () => number;
  markDirty: (schedule?: boolean) => void;
  scheduleSync: (delayMs?: number) => void;
  syncNow: () => Promise<SyncRunOutcome | null>;
  handleOnlineChange: (online: boolean) => void;
  dispose: () => void;
}

export function createSyncCoordinator(deps: SyncCoordinatorDeps): SyncCoordinator {
  const isOnline =
    deps.isOnline ??
    (() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  const debounceMs = deps.debounceMs ?? 6000;

  let generation = 0;
  let dirtyVersion = 0;
  let syncedVersion = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: Promise<SyncRunOutcome | null> | null = null;
  let inFlightGen: number | null = null;
  const listeners = new Set<(state: SyncCoordinatorState) => void>();

  let state: SyncCoordinatorState = {
    status: 'local',
    userId: null,
    lastSyncedAt: null,
    lastError: null,
    dirtyCount: 0,
  };

  const hasCurrentInFlight = () => inFlight !== null && inFlightGen === generation;

  const emit = () => {
    const snapshot: SyncCoordinatorState = { ...state };
    for (const listener of listeners) {
      listener(snapshot);
    }
  };

  const setState = (patch: Partial<SyncCoordinatorState>) => {
    state = { ...state, ...patch };
    emit();
  };

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const scheduleSync = (delayMs = debounceMs) => {
    if (!state.userId) return;
    if (!isOnline()) {
      setState({ status: 'offline' });
      return;
    }
    clearTimer();
    if (!hasCurrentInFlight()) {
      setState({ status: 'pending' });
    }
    timer = setTimeout(() => {
      timer = null;
      void syncNow();
    }, Math.max(0, delayMs));
  };

  const setSession = (userId: string | null): number => {
    const normalized = userId && userId.trim() ? userId.trim() : null;
    if (normalized === state.userId && generation > 0) {
      return generation;
    }
    generation += 1;
    dirtyVersion = 0;
    syncedVersion = 0;
    inFlight = null;
    inFlightGen = null;
    clearTimer();
    if (!normalized) {
      setState({
        userId: null,
        status: 'local',
        lastSyncedAt: null,
        lastError: null,
        dirtyCount: 0,
      });
      return generation;
    }
    setState({
      userId: normalized,
      status: isOnline() ? 'pending' : 'offline',
      lastSyncedAt: null,
      lastError: null,
      dirtyCount: 0,
    });
    return generation;
  };

  const markDirty = (schedule = true) => {
    dirtyVersion += 1;
    const dirtyCount = Math.max(0, dirtyVersion - syncedVersion);
    if (!state.userId) {
      setState({ status: 'local', dirtyCount });
      return;
    }
    if (!isOnline()) {
      setState({ status: 'offline', dirtyCount });
      return;
    }
    setState({
      status: hasCurrentInFlight() ? 'syncing' : 'pending',
      dirtyCount,
    });
    if (schedule) {
      scheduleSync();
    }
  };

  const syncNow = async (): Promise<SyncRunOutcome | null> => {
    if (!state.userId) return null;
    if (!isOnline()) {
      setState({ status: 'offline' });
      return null;
    }
    if (inFlight && inFlightGen === generation) {
      return inFlight;
    }

    clearTimer();
    const runGen = generation;
    const runUserId = state.userId;
    const startDirtyVersion = dirtyVersion;
    const isCurrentSession = () => generation === runGen && state.userId === runUserId;

    setState({ status: 'syncing', lastError: null });

    let promise: Promise<SyncRunOutcome | null> | null = null;
    promise = (async (): Promise<SyncRunOutcome | null> => {
      try {
        const outcome = await deps.performSync(runUserId, isCurrentSession);
        if (!isCurrentSession()) {
          return null;
        }
        await deps.onSynced?.(outcome);
        if (!isCurrentSession()) {
          return null;
        }
        syncedVersion = Math.max(syncedVersion, startDirtyVersion);
        const remainingDirty = Math.max(0, dirtyVersion - syncedVersion);
        if (remainingDirty > 0) {
          setState({
            status: isOnline() ? 'pending' : 'offline',
            lastSyncedAt: outcome.syncedAt,
            lastError: null,
            dirtyCount: remainingDirty,
          });
          if (isOnline()) {
            scheduleSync(Math.min(debounceMs, 1500));
          }
        } else {
          setState({
            status: 'synced',
            lastSyncedAt: outcome.syncedAt,
            lastError: null,
            dirtyCount: 0,
          });
        }
        return outcome;
      } catch (err) {
        if (!isCurrentSession()) {
          return null;
        }
        const message = err instanceof Error ? err.message : 'Cloud sync failed.';
        setState({
          status: isOnline() ? 'error' : 'offline',
          lastError: message,
        });
        return null;
      } finally {
        if (inFlight === promise && inFlightGen === runGen) {
          inFlight = null;
          inFlightGen = null;
        }
      }
    })();

    inFlight = promise;
    inFlightGen = runGen;
    return promise;
  };

  const handleOnlineChange = (online: boolean) => {
    if (!state.userId) return;
    if (!online) {
      clearTimer();
      setState({ status: 'offline' });
    } else {
      setState({ status: 'pending', lastError: null });
      void syncNow();
    }
  };

  const dispose = () => {
    generation += 1;
    inFlight = null;
    inFlightGen = null;
    clearTimer();
    listeners.clear();
  };

  return {
    getState: () => ({ ...state }),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setSession,
    getGeneration: () => generation,
    markDirty,
    scheduleSync,
    syncNow,
    handleOnlineChange,
    dispose,
  };
}
