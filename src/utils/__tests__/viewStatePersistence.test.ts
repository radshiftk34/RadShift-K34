import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  isValidTab,
  isValidDateStr,
  readTabFromHash,
  loadPersistedViewState,
  savePersistedViewState,
  resolveInitialTab,
} from '../viewStatePersistence';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => store.set(k, String(v)),
    removeItem: (k: string) => store.delete(k),
    clear: () => store.clear(),
  };
}

describe('viewStatePersistence', () => {
  let storage: ReturnType<typeof createMemoryStorage>;

  beforeEach(() => {
    storage = createMemoryStorage();
    vi.stubGlobal('window', {
      localStorage: storage,
      location: { hash: '', pathname: '/RadShift-K34/', search: '' },
      history: { replaceState: vi.fn() },
    });
  });

  it('validates known tab IDs and ISO date strings', () => {
    expect(isValidTab('matrix')).toBe(true);
    expect(isValidTab('leave')).toBe(true);
    expect(isValidTab('dc-strategy')).toBe(true);
    expect(isValidTab('unknown-tab')).toBe(false);
    expect(isValidDateStr('2026-12-13')).toBe(true);
    expect(isValidDateStr('2026/12/13')).toBe(false);
  });

  it('merges partial patches in localStorage without clobbering sibling keys', () => {
    savePersistedViewState({ activeTab: 'leave', leaveSubTab: 'history' });
    savePersistedViewState({ matrixMonth: 8, matrixViewMode: 'calendar' });

    const loaded = loadPersistedViewState();
    expect(loaded.activeTab).toBe('leave');
    expect(loaded.leaveSubTab).toBe('history');
    expect(loaded.matrixMonth).toBe(8);
    expect(loaded.matrixViewMode).toBe('calendar');
  });

  it('resolves initial tab with URL hash priority over localStorage and fallback', () => {
    expect(resolveInitialTab('matrix')).toBe('matrix');

    savePersistedViewState({ activeTab: 'dashboard' });
    expect(resolveInitialTab('matrix')).toBe('dashboard');

    (window.location as any).hash = '#leave';
    expect(readTabFromHash()).toBe('leave');
    expect(resolveInitialTab('matrix')).toBe('leave');

    // Invalid hash falls back to localStorage
    (window.location as any).hash = '#invalid-route';
    expect(readTabFromHash()).toBe(null);
    expect(resolveInitialTab('matrix')).toBe('dashboard');
  });

  it('handles corrupted localStorage JSON gracefully', () => {
    storage.setItem('radshift_ui_view_state_v1', '{broken-json');
    expect(loadPersistedViewState()).toEqual({});
    expect(resolveInitialTab('matrix')).toBe('matrix');
  });
});
