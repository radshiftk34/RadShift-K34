/**
 * Persists non-sensitive UI navigation & view state across browser refreshes (F5 / mobile pull-to-refresh)
 * using both URL hash (#tab) and localStorage.
 *
 * Zero-PII: stores only tab identifiers, year/month/date strings, and layout preferences.
 */

const VIEW_STATE_KEY = 'radshift_ui_view_state_v1';

export const VALID_TABS = [
  'matrix',
  'annual',
  'dashboard',
  'leave',
  'dc-strategy',
  'scenario',
  'telegram',
  'bangan',
  'members',
  'users',
  'onestep-test',
] as const;

export type AppTabId = (typeof VALID_TABS)[number];

export interface PersistedViewState {
  activeTab?: AppTabId;
  year?: number;
  anonymize?: boolean;
  matrixMonth?: number;
  matrixViewMode?: 'table' | 'calendar';
  matrixDensity?: 'comfortable' | 'compact';
  matrixUnitFilter?: 'ALL' | '3U' | '4U' | 'SUPPORT';
  matrixSelectedMemberId?: string;
  matrixSelectedDate?: string;
  annualMonthTab?: number | 'ALL';
  dashboardDate?: string;
  dashboardSlot?: number;
  dashboardMobileDayTab?: 'today' | 'tomorrow';
  leaveSubTab?: 'recommend' | 'history' | 'safety';
  leaveTargetDate?: string;
  membersSubTab?: 'slots' | 'eight_plus' | 'holidays' | 'simulate' | 'seed_2026';
}

export function isValidTab(tab?: string | null): tab is AppTabId {
  return Boolean(tab && (VALID_TABS as readonly string[]).includes(tab));
}

export function isValidDateStr(value?: string | null): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));
}

export function readTabFromHash(): AppTabId | null {
  if (typeof window === 'undefined') return null;
  const raw = window.location.hash.replace(/^#\/?/, '').trim();
  if (!raw) return null;
  const tabCandidate = raw.split(/[?&/]/)[0];
  return isValidTab(tabCandidate) ? tabCandidate : null;
}

export function syncTabToHash(tab: string): void {
  if (typeof window === 'undefined' || !isValidTab(tab)) return;
  const nextHash = `#${tab}`;
  if (window.location.hash !== nextHash) {
    try {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${nextHash}`);
    } catch {
      window.location.hash = nextHash;
    }
  }
}

export function loadPersistedViewState(): PersistedViewState {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(VIEW_STATE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as PersistedViewState) : {};
  } catch {
    return {};
  }
}

export function savePersistedViewState(patch: Partial<PersistedViewState>): void {
  if (typeof window === 'undefined') return;
  try {
    const prev = loadPersistedViewState();
    const next: PersistedViewState = { ...prev, ...patch };
    window.localStorage.setItem(VIEW_STATE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or private-mode errors gracefully
  }
}

export function resolveInitialTab(fallback: AppTabId = 'matrix'): AppTabId {
  const fromHash = readTabFromHash();
  if (fromHash) return fromHash;
  const saved = loadPersistedViewState();
  if (isValidTab(saved.activeTab)) return saved.activeTab;
  return fallback;
}
