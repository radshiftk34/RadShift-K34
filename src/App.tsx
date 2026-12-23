import { useState, useMemo, useEffect, useCallback } from 'react';
import { ShiftEngine } from './engine/shiftEngine';
import { ShiftCode } from './engine/types';
import { CoreShift, WorkRecord } from './engine/reliefEngine';
import { UserRole, supabase, isSupabaseConfigured } from './services/supabaseClient';
import {
  AuthSessionState,
  INITIAL_AUTH_STATE,
  fetchCurrentAuthSession,
  signOutAndWipe,
} from './services/authService';
import { Header } from './components/Header';
import { TodayDashboard } from './components/TodayDashboard';
import { MonthlyMatrix } from './components/MonthlyMatrix';
import { AnnualScheduleView } from './components/AnnualScheduleView';
import { LeaveReliefModal } from './components/LeaveReliefModal';
import { DcStrategyOptimizer } from './components/DcStrategyOptimizer';
import { ScenarioSimulator } from './components/ScenarioSimulator';
import { TelegramBotSimulator } from './components/TelegramBotSimulator';
import { SlotMemberAdmin } from './components/SlotMemberAdmin';
import { UserManagementAdmin } from './components/UserManagementAdmin';
import { BanganSupportAdmin } from './components/BanganSupportAdmin';
import { OneStepTestModule } from './components/OneStepTestModule';
import { AuthModal } from './components/AuthModal';
import { LoginGate } from './components/LoginGate';
import { VersionModal } from './components/VersionModal';
import versionData from '../version.json';
import { DbConnectionModal } from './components/DbConnectionModal';
import { exportScheduleToExcel } from './utils/excelExport';
import {
  checkDbConnection,
  fetchRemoteOverrideRows,
  saveRemoteOverride,
  deleteRemoteOverrides,
  deleteAllRemoteOverrides,
  fetchRemoteSlots,
} from './services/dbSyncService';
import {
  loadLocalWorkRecords,
  saveLocalWorkRecords,
  fetchRemoteWorkRecords,
  mergeWorkRecords,
  resolvePairedOverrideRestore,
  deleteRemoteWorkRecords,
  upsertWorkRecordsRemote,
  synthesizeWorkRecordsFromRemoteOverrides,
} from './services/workRecordsService';
import {
  SlotMemberData,
  DEFAULT_SLOT_MEMBERS,
} from './data/slotMembersData';
import {
  loadPersistedViewState,
  savePersistedViewState,
  resolveInitialTab,
  readTabFromHash,
  syncTabToHash,
} from './utils/viewStatePersistence';
import { isTabAllowedForRole } from './utils/rbac';

export default function App() {
  const engine = useMemo(() => new ShiftEngine(), []);

  // Single Source of Truth for HP Slot Members (synced with DB)
  const [slotMembers, setSlotMembers] = useState<SlotMemberData[]>(DEFAULT_SLOT_MEMBERS);

  // Pre-generate full schedules based on current slotMembers SSOT
  const schedule2026 = useMemo(
    () => engine.generateSchedule('2026-01-01', '2026-12-31', 'NORMAL_9', slotMembers),
    [engine, slotMembers]
  );
  const schedule2027 = useMemo(
    () => engine.generateSchedule('2027-01-01', '2027-12-31', 'NORMAL_9', slotMembers),
    [engine, slotMembers]
  );
  const schedule2028 = useMemo(
    () => engine.generateSchedule('2028-01-01', '2028-12-31', 'NORMAL_9', slotMembers),
    [engine, slotMembers]
  );
  const fullSchedule = useMemo(
    () => [...schedule2026, ...schedule2027, ...schedule2028],
    [schedule2026, schedule2027, schedule2028]
  );

  // UI State: Restore last viewed year, tab, and anonymize mode across browser refreshes
  const defaultYear = useMemo(() => {
    const curYear = new Date().getFullYear();
    return curYear === 2027 ? 2027 : 2026;
  }, []);
  const initialViewState = useMemo(() => loadPersistedViewState(), []);
  const [year, setYear] = useState<number>(() =>
    initialViewState.year === 2026 || initialViewState.year === 2027
      ? initialViewState.year
      : defaultYear
  );
  const [activeTab, setActiveTab] = useState<string>(() => resolveInitialTab('matrix'));
  const [currentRole, setCurrentRole] = useState<UserRole>('L3_ADMIN');
  const [authSession, setAuthSession] = useState<AuthSessionState>(INITIAL_AUTH_STATE);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);
  const [anonymize, setAnonymize] = useState<boolean>(() => Boolean(initialViewState.anonymize));
  const [overrides, setOverrides] = useState<Record<string, ShiftCode>>({});
  const [workRecords, setWorkRecords] = useState<WorkRecord[]>(() => loadLocalWorkRecords());
  const [isVersionModalOpen, setIsVersionModalOpen] = useState<boolean>(false);
  const [isDbConnected, setIsDbConnected] = useState<boolean>(false);
  const [isDbModalOpen, setIsDbModalOpen] = useState<boolean>(false);

  // Persist activeTab, year, and anonymize state + keep URL hash synced for refresh & back/forward
  useEffect(() => {
    syncTabToHash(activeTab);
    savePersistedViewState({
      activeTab: activeTab as any,
      year,
      anonymize,
    });
  }, [activeTab, year, anonymize]);

  useEffect(() => {
    const handleHashChange = () => {
      const hashTab = readTabFromHash();
      if (hashTab) {
        setActiveTab(hashTab);
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const handleWorkRecordsChange = useCallback((nextRecords: WorkRecord[]) => {
    setWorkRecords(nextRecords);
    saveLocalWorkRecords(nextRecords);
  }, []);

  const syncApprovedWorkRecords = useCallback((approved: boolean) => {
    if (!approved) return;
    fetchRemoteWorkRecords().then((remoteRecords) => {
      if (remoteRecords && remoteRecords.length > 0) {
        setWorkRecords((prev) => {
          const merged = mergeWorkRecords(prev, remoteRecords);
          saveLocalWorkRecords(merged);
          return merged;
        });
      }
    });
  }, []);

  const handleAuthUpdated = useCallback(
    (nextSession: AuthSessionState) => {
      setAuthSession(nextSession);
      if (nextSession.isAuthenticated && nextSession.isApproved && nextSession.profile) {
        setCurrentRole(nextSession.profile.role);
        syncApprovedWorkRecords(true);
      }
    },
    [syncApprovedWorkRecords]
  );

  const handleLogoutAndWipe = useCallback(async () => {
    await signOutAndWipe();
    setAuthSession({
      isAuthenticated: false,
      isApproved: false,
      userId: null,
      email: null,
      profile: null,
      isLoading: false,
    });
    setWorkRecords([]);
    setAnonymize(true);
  }, []);

  // Subscribe to real Supabase Auth state (Zero-Trust RLS integration)
  useEffect(() => {
    let active = true;
    fetchCurrentAuthSession().then((session) => {
      if (active) handleAuthUpdated(session);
    });

    if (!isSupabaseConfigured) return () => { active = false; };

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, _session) => {
      fetchCurrentAuthSession().then((next) => {
        if (active) handleAuthUpdated(next);
      });
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [handleAuthUpdated]);

  // Initial DB connection & sync
  const refreshRemoteData = useCallback(() => {
    checkDbConnection().then((res) => {
      setIsDbConnected(res.isConnected);
      if (res.isConnected) {
        // 1. Overrides (+ hydrate structured leave/relief WorkRecords from shift_overrides notes)
        fetchRemoteOverrideRows().then((remoteRows) => {
          if (remoteRows.length > 0) {
            const overrideMap: Record<string, ShiftCode> = {};
            for (const row of remoteRows) {
              overrideMap[row.cell_key] = row.new_code;
            }
            setOverrides((prev) => ({ ...prev, ...overrideMap }));

            setWorkRecords((prev) => {
              const hydrated = synthesizeWorkRecordsFromRemoteOverrides(remoteRows, prev);
              if (hydrated.length === 0) return prev;
              const merged = mergeWorkRecords(prev, hydrated);
              saveLocalWorkRecords(merged);
              return merged;
            });
          }
        });
        // 2. Slot Members SSOT
        fetchRemoteSlots().then((remoteSlots) => {
          if (remoteSlots && remoteSlots.length > 0) {
            setSlotMembers(remoteSlots);
          }
        });
        // 3. Work Records History Ledger (ONLY when authenticated & approved — Zero-Trust RLS)
        if (authSession.isApproved) {
          syncApprovedWorkRecords(true);
        }
      }
    });
  }, [authSession.isApproved, syncApprovedWorkRecords]);

  useEffect(() => {
    refreshRemoteData();
  }, [refreshRemoteData]);

  const activeSchedule = year === 2026 ? schedule2026 : schedule2027;

  // Handlers
  const handleApplyOverride = (key: string, newCode: ShiftCode, note?: string) => {
    const [dateStr, slotNoStr] = key.split('_');
    const slotNo = slotNoStr ? parseInt(slotNoStr, 10) : NaN;
    const day = dateStr ? fullSchedule.find((d) => d.dateStr === dateStr) : undefined;
    const origShift = !Number.isNaN(slotNo) ? day?.shifts.find((s) => s.slotNo === slotNo) : undefined;

    // Restoring back to original scheduled shift: remove override instead of storing a no-op override
    if (origShift && newCode === origShift.shiftCode) {
      setOverrides((prev) => {
        if (!(key in prev)) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
      deleteRemoteOverrides([key]);
      return;
    }

    setOverrides((prev) => ({ ...prev, [key]: newCode }));
    // Asynchronously persist to remote Supabase if connected
    if (dateStr && !Number.isNaN(slotNo)) {
      saveRemoteOverride(
        dateStr,
        slotNo,
        origShift?.memberName || '',
        origShift?.shiftCode || '',
        newCode,
        note
      );
    }
  };

  const handleResetOverrides = () => {
    setOverrides({});
    deleteAllRemoteOverrides();
  };

  const handleApplyRelief = (
    targetDate: string,
    requesterSlot: number,
    reliefSlot: number,
    _reason: string,
    meta?: {
      leaveType: string;
      targetShift: CoreShift;
      compType: 'OT_PAY' | 'SWAP_CREDIT';
    }
  ) => {
    const requesterKey = `${targetDate}_${requesterSlot}`;
    const reliefKey = `${targetDate}_${reliefSlot}`;
    const day = fullSchedule.find((d) => d.dateStr === targetDate);
    const reqShift = day?.shifts.find((s) => s.slotNo === requesterSlot);
    const relShift = day?.shifts.find((s) => s.slotNo === reliefSlot);
    const origCode = (meta?.targetShift || reqShift?.shiftCode || 'D') as ShiftCode;
    const targetShiftCore: CoreShift = meta?.targetShift || (origCode === 'A' ? 'A' : origCode === 'N' ? 'N' : 'D');
    const reqUnitNo: 3 | 4 = reqShift?.unit === '3U' ? 3 : reqShift?.unit === '4U' ? 4 : requesterSlot <= 4 ? 3 : 4;
    const relUnitNo: 3 | 4 = relShift?.unit === '3U' ? 3 : relShift?.unit === '4U' ? 4 : reliefSlot <= 4 ? 3 : 4;
    const dowStr = day ? ['일', '월', '화', '수', '목', '금', '토'][day.dayOfWeek] : '';
    const timeRange =
      targetShiftCore === 'N'
        ? '00:00~08:00'
        : targetShiftCore === 'A'
        ? '16:00~24:00'
        : '08:00~16:00';

    setOverrides((prev) => ({
      ...prev,
      [requesterKey]: '연차' as ShiftCode,
      [reliefKey]: origCode,
    }));

    // Persist both overrides to remote Supabase shift_overrides so they survive refresh
    saveRemoteOverride(
      targetDate,
      requesterSlot,
      reqShift?.memberName || '',
      reqShift?.shiftCode || targetShiftCore,
      '연차' as ShiftCode,
      `${meta?.leaveType || '연차휴가'} (대근: S${reliefSlot})`
    );
    saveRemoteOverride(
      targetDate,
      reliefSlot,
      relShift?.memberName || '',
      relShift?.shiftCode || 'X',
      origCode,
      `대근 투입 [${targetShiftCore}] (결원: S${requesterSlot})`
    );

    // Record both LEAVE & RELIEF entries in unified workRecords ledger with shared pair_id
    const pairTimestamp = Date.now();
    const pairId = `pair-${targetDate}-S${requesterSlot}-S${reliefSlot}-${pairTimestamp}`;
    const newRecords: WorkRecord[] = [
      {
        id: `leave-${targetDate}-S${requesterSlot}-${pairTimestamp}`,
        date: targetDate,
        weekday: dowStr,
        worker_name: reqShift?.memberName || `Slot ${requesterSlot}`,
        slot_no: requesterSlot,
        record_type: 'LEAVE',
        sub_type: meta?.leaveType || '연차휴가',
        time_range: null,
        relief_shift: null,
        own_scheduled_shift: reqShift?.shiftCode || targetShiftCore,
        unit_no: reqUnitNo,
        cycle_phase: reqShift?.phase ?? null,
        matched_counterpart: relShift?.memberName || `Slot ${reliefSlot}`,
        same_unit_match: reqUnitNo === relUnitNo,
        comp_type: meta?.compType || 'OT_PAY',
        status: 'APPROVED',
        pair_id: pairId,
      },
      {
        id: `relief-${targetDate}-S${reliefSlot}-${targetShiftCore}-${pairTimestamp}`,
        date: targetDate,
        weekday: dowStr,
        worker_name: relShift?.memberName || `Slot ${reliefSlot}`,
        slot_no: reliefSlot,
        record_type: 'RELIEF',
        sub_type: '대근/특근',
        time_range: timeRange,
        relief_shift: targetShiftCore,
        own_scheduled_shift: relShift?.shiftCode || 'X',
        unit_no: reqUnitNo,
        cycle_phase: relShift?.phase ?? null,
        matched_counterpart: reqShift?.memberName || `Slot ${requesterSlot}`,
        same_unit_match: reqUnitNo === relUnitNo,
        comp_type: meta?.compType || 'OT_PAY',
        status: 'APPROVED',
        pair_id: pairId,
      },
    ];

    setWorkRecords((prev) => {
      const merged = mergeWorkRecords(prev, newRecords);
      saveLocalWorkRecords(merged);
      return merged;
    });
    upsertWorkRecordsRemote(newRecords);
  };

  /**
   * Register LEAVE / business trip / education ALONE (without assigning a relief worker yet).
   * Enables multiple users to post their leaves first and assign relief later.
   */
  const handleApplyLeaveOnly = (
    targetDate: string,
    requesterSlot: number,
    _reason: string,
    meta?: {
      leaveType: string;
      targetShift: CoreShift;
      compType: 'OT_PAY' | 'SWAP_CREDIT';
    }
  ) => {
    const requesterKey = `${targetDate}_${requesterSlot}`;
    const day = fullSchedule.find((d) => d.dateStr === targetDate);
    const reqShift = day?.shifts.find((s) => s.slotNo === requesterSlot);
    const origCode = (meta?.targetShift || reqShift?.shiftCode || 'D') as ShiftCode;
    const targetShiftCore: CoreShift =
      meta?.targetShift || (origCode === 'A' ? 'A' : origCode === 'N' ? 'N' : 'D');
    const reqUnitNo: 3 | 4 =
      reqShift?.unit === '3U' ? 3 : reqShift?.unit === '4U' ? 4 : requesterSlot <= 4 ? 3 : 4;
    const dowStr = day ? ['일', '월', '화', '수', '목', '금', '토'][day.dayOfWeek] : '';

    setOverrides((prev) => ({
      ...prev,
      [requesterKey]: '연차' as ShiftCode,
    }));

    saveRemoteOverride(
      targetDate,
      requesterSlot,
      reqShift?.memberName || '',
      reqShift?.shiftCode || targetShiftCore,
      '연차' as ShiftCode,
      `${meta?.leaveType || '연차휴가'} (대근 미배정)`
    );

    const leaveRecord: WorkRecord = {
      id: `leave-${targetDate}-S${requesterSlot}-${Date.now()}`,
      date: targetDate,
      weekday: dowStr,
      worker_name: reqShift?.memberName || `Slot ${requesterSlot}`,
      slot_no: requesterSlot,
      record_type: 'LEAVE',
      sub_type: meta?.leaveType || '연차휴가',
      time_range: null,
      relief_shift: null,
      own_scheduled_shift: reqShift?.shiftCode || targetShiftCore,
      unit_no: reqUnitNo,
      cycle_phase: reqShift?.phase ?? null,
      matched_counterpart: null,
      same_unit_match: null,
      comp_type: meta?.compType || 'OT_PAY',
      status: 'APPROVED',
      pair_id: null,
    };

    setWorkRecords((prev) => {
      const merged = mergeWorkRecords(prev, [leaveRecord]);
      saveLocalWorkRecords(merged);
      return merged;
    });
    upsertWorkRecordsRemote([leaveRecord]);
  };

  /**
   * Assign RELIEF separately — if the requester already has an unmatched LEAVE on targetDate,
   * automatically links them with a shared pair_id; otherwise registers standalone RELIEF only.
   */
  const handleApplyReliefOnly = (
    targetDate: string,
    requesterSlot: number | null,
    reliefSlot: number,
    _reason: string,
    meta?: {
      targetShift: CoreShift;
      compType: 'OT_PAY' | 'SWAP_CREDIT';
      linkLeaveRecordId?: string;
    }
  ) => {
    const reliefKey = `${targetDate}_${reliefSlot}`;
    const day = fullSchedule.find((d) => d.dateStr === targetDate);
    const reqShift =
      requesterSlot != null ? day?.shifts.find((s) => s.slotNo === requesterSlot) : undefined;
    const relShift = day?.shifts.find((s) => s.slotNo === reliefSlot);
    const targetShiftCore: CoreShift = meta?.targetShift || 'D';
    const origCode = targetShiftCore as ShiftCode;
    const relUnitNo: 3 | 4 =
      relShift?.unit === '3U' ? 3 : relShift?.unit === '4U' ? 4 : reliefSlot <= 4 ? 3 : 4;
    const reqUnitNo: 3 | 4 =
      reqShift?.unit === '3U'
        ? 3
        : reqShift?.unit === '4U'
        ? 4
        : requesterSlot != null
        ? requesterSlot <= 4
          ? 3
          : 4
        : relUnitNo;
    const dowStr = day ? ['일', '월', '화', '수', '목', '금', '토'][day.dayOfWeek] : '';
    const timeRange =
      targetShiftCore === 'N'
        ? '00:00~08:00'
        : targetShiftCore === 'A'
        ? '16:00~24:00'
        : '08:00~16:00';

    setOverrides((prev) => ({
      ...prev,
      [reliefKey]: origCode,
    }));

    saveRemoteOverride(
      targetDate,
      reliefSlot,
      relShift?.memberName || '',
      relShift?.shiftCode || 'X',
      origCode,
      requesterSlot != null
        ? `대근 투입 [${targetShiftCore}] (결원: S${requesterSlot})`
        : `대근 단독 투입 [${targetShiftCore}]`
    );

    const ts = Date.now();
    setWorkRecords((prev) => {
      // Find existing unmatched LEAVE record to link if requested
      const existingLeave = prev.find(
        (r) =>
          r.status !== 'CANCELLED' &&
          r.record_type === 'LEAVE' &&
          r.date === targetDate &&
          (meta?.linkLeaveRecordId
            ? r.id === meta.linkLeaveRecordId
            : requesterSlot != null && r.slot_no === requesterSlot)
      );

      const pairId = existingLeave
        ? existingLeave.pair_id || `pair-${targetDate}-S${existingLeave.slot_no}-S${reliefSlot}-${ts}`
        : null;
      const sameUnit = existingLeave ? existingLeave.unit_no === relUnitNo : reqUnitNo === relUnitNo;

      const updatedBase = existingLeave
        ? prev.map((r) =>
            r.id === existingLeave.id
              ? {
                  ...r,
                  matched_counterpart: relShift?.memberName || `Slot ${reliefSlot}`,
                  same_unit_match: sameUnit,
                  pair_id: pairId,
                }
              : r
          )
        : prev;

      const reliefRecord: WorkRecord = {
        id: `relief-${targetDate}-S${reliefSlot}-${targetShiftCore}-${ts}`,
        date: targetDate,
        weekday: dowStr,
        worker_name: relShift?.memberName || `Slot ${reliefSlot}`,
        slot_no: reliefSlot,
        record_type: 'RELIEF',
        sub_type: '대근/특근',
        time_range: timeRange,
        relief_shift: targetShiftCore,
        own_scheduled_shift: relShift?.shiftCode || 'X',
        unit_no: existingLeave ? existingLeave.unit_no : reqUnitNo,
        cycle_phase: relShift?.phase ?? null,
        matched_counterpart: existingLeave
          ? existingLeave.worker_name
          : requesterSlot != null
          ? reqShift?.memberName || `Slot ${requesterSlot}`
          : null,
        same_unit_match: sameUnit,
        comp_type: meta?.compType || 'OT_PAY',
        status: 'APPROVED',
        pair_id: pairId,
      };

      const merged = mergeWorkRecords(updatedBase, [reliefRecord]);
      saveLocalWorkRecords(merged);
      const recordsToSync: WorkRecord[] = existingLeave
        ? [
            {
              ...existingLeave,
              matched_counterpart: relShift?.memberName || `Slot ${reliefSlot}`,
              same_unit_match: sameUnit,
              pair_id: pairId,
            },
            reliefRecord,
          ]
        : [reliefRecord];
      upsertWorkRecordsRemote(recordsToSync);
      return merged;
    });
  };

  const handleCancelOverride = useCallback(
    (overrideKey: string, preferredRecordId?: string) => {
      const [dateStr] = overrideKey.split('_');
      const day = fullSchedule.find((d) => d.dateStr === dateStr);
      const slotNameByDate: Record<number, string> = {};
      if (day) {
        for (const s of day.shifts) {
          slotNameByDate[s.slotNo] = s.memberName;
        }
      }
      const result = resolvePairedOverrideRestore(
        overrideKey,
        overrides,
        workRecords,
        slotNameByDate,
        preferredRecordId
      );
      setOverrides(result.nextOverrides);
      if (result.targetOverrideKeys.length > 0) {
        deleteRemoteOverrides(result.targetOverrideKeys);
      }
      if (result.removedRecordIds.length > 0) {
        setWorkRecords(result.nextWorkRecords);
        saveLocalWorkRecords(result.nextWorkRecords);
        deleteRemoteWorkRecords(result.removedRecords);
      }
    },
    [fullSchedule, overrides, workRecords]
  );

  const handleClearMonthRecords = useCallback(
    (yearMonth: string) => {
      const prefix = `${yearMonth}-`;
      const keysToRemove = Object.keys(overrides).filter((k) => k.startsWith(prefix));
      if (keysToRemove.length > 0) {
        setOverrides((prev) => {
          const next = { ...prev };
          for (const k of keysToRemove) delete next[k];
          return next;
        });
        deleteRemoteOverrides(keysToRemove);
      }

      const removedRecords = workRecords.filter((r) => r.date.startsWith(prefix));
      if (removedRecords.length > 0) {
        const nextRecords = workRecords.filter((r) => !r.date.startsWith(prefix));
        setWorkRecords(nextRecords);
        saveLocalWorkRecords(nextRecords);
        deleteRemoteWorkRecords(removedRecords);
      }
    },
    [overrides, workRecords]
  );

  const handleExportExcel = () => {
    exportScheduleToExcel(schedule2026, schedule2027, year, slotMembers, overrides, {
      workRecords,
      anonymize,
      currentRole,
      currentUserSlotNo: authSession.profile?.slotNo,
    });
  };

  // Auto-redirect whenever activeTab is not permitted for the current user's role
  useEffect(() => {
    if (!isTabAllowedForRole(activeTab, currentRole)) {
      setActiveTab('matrix');
    }
  }, [activeTab, currentRole]);

  const canSwitchRole =
    !isSupabaseConfigured ||
    Boolean(
      authSession.isAuthenticated &&
        authSession.isApproved &&
        authSession.profile?.role === 'L3_ADMIN'
    );

  // Mandatory Login & Approval Gate when Supabase Auth is configured
  if (
    isSupabaseConfigured &&
    (authSession.isLoading || !authSession.isAuthenticated || !authSession.isApproved)
  ) {
    return (
      <LoginGate
        authSession={authSession}
        onAuthUpdated={handleAuthUpdated}
        onLogoutAndWipe={handleLogoutAndWipe}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col text-slate-900">
      {/* Top Header */}
      <Header
        currentRole={currentRole}
        onRoleChange={(role) => setCurrentRole(role)}
        year={year}
        anonymize={anonymize}
        onToggleAnonymize={() => setAnonymize((v) => !v)}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onExportExcel={handleExportExcel}
        onOpenVersionModal={() => setIsVersionModalOpen(true)}
        isDbConnected={isDbConnected}
        onOpenDbModal={() => setIsDbModalOpen(true)}
        isAuthenticated={authSession.isAuthenticated}
        isApproved={authSession.isApproved}
        canSwitchRole={canSwitchRole}
        userDisplayName={authSession.profile?.displayName}
        userEmployeeId={authSession.profile?.employeeId}
        userSlotNo={authSession.profile?.slotNo}
        onOpenAuthModal={() => setIsAuthModalOpen(true)}
        onLogout={handleLogoutAndWipe}
      />

      {/* Main Body */}
      <main className="flex-1 max-w-[1780px] w-full mx-auto px-3 sm:px-6 lg:px-8 py-3 sm:py-6">
        {activeTab === 'matrix' && (
          <MonthlyMatrix
            schedule={activeSchedule}
            year={year}
            currentRole={currentRole}
            currentUserSlotNo={authSession.profile?.slotNo}
            currentUserName={authSession.profile?.displayName}
            anonymize={anonymize}
            overrides={overrides}
            onApplyOverride={handleApplyOverride}
            onResetOverrides={handleResetOverrides}
            onYearChange={setYear}
            onOpenAnnualView={() => setActiveTab('annual')}
            slotMembers={slotMembers}
            workRecords={workRecords}
          />
        )}

        {activeTab === 'annual' && (
          <AnnualScheduleView
            anonymize={anonymize}
            onExportExcel={handleExportExcel}
            initialYear={year}
            onYearChange={setYear}
            slotMembers={slotMembers}
            schedule={fullSchedule}
            overrides={overrides}
            workRecords={workRecords}
            currentRole={currentRole}
            currentUserSlotNo={authSession.profile?.slotNo}
          />
        )}

        {activeTab === 'dashboard' && isTabAllowedForRole('dashboard', currentRole) && (
          <TodayDashboard
            schedule={fullSchedule}
            anonymize={anonymize}
            year={year}
            onYearChange={setYear}
            onOpenBanganTab={() => {
              if (isTabAllowedForRole('bangan', currentRole)) {
                setActiveTab('bangan');
              }
            }}
            overrides={overrides}
            slotMembers={slotMembers}
            workRecords={workRecords}
            currentRole={currentRole}
            currentUserSlotNo={authSession.profile?.slotNo}
            currentUserName={authSession.profile?.displayName}
          />
        )}

        {activeTab === 'leave' && isTabAllowedForRole('leave', currentRole) && (
          <LeaveReliefModal
            schedule={fullSchedule}
            anonymize={anonymize}
            currentRole={currentRole}
            authSession={authSession}
            onOpenAuthModal={() => setIsAuthModalOpen(true)}
            onApplyRelief={handleApplyRelief}
            onApplyLeaveOnly={handleApplyLeaveOnly}
            onApplyReliefOnly={handleApplyReliefOnly}
            overrides={overrides}
            onCancelOverride={handleCancelOverride}
            onClearMonthRecords={handleClearMonthRecords}
            workRecords={workRecords}
            onWorkRecordsChange={handleWorkRecordsChange}
          />
        )}

        {activeTab === 'dc-strategy' && isTabAllowedForRole('dc-strategy', currentRole) && (
          <DcStrategyOptimizer
            schedule2027={schedule2027}
            workRecords={workRecords}
            anonymize={anonymize}
            authSession={authSession}
            onOpenAuthModal={() => setIsAuthModalOpen(true)}
          />
        )}

        {activeTab === 'scenario' && isTabAllowedForRole('scenario', currentRole) && (
          <ScenarioSimulator
            schedule2026={schedule2026}
            schedule2027={schedule2027}
            anonymize={anonymize}
            onApplyScenarioToLive={(newOverrides) => setOverrides((prev) => ({ ...prev, ...newOverrides }))}
          />
        )}

        {activeTab === 'telegram' && isTabAllowedForRole('telegram', currentRole) && (
          <TelegramBotSimulator
            schedule={activeSchedule}
            anonymize={anonymize}
          />
        )}

        {activeTab === 'bangan' && isTabAllowedForRole('bangan', currentRole) && (
          <BanganSupportAdmin
            schedule2027={schedule2027}
            currentRole={currentRole}
          />
        )}

        {activeTab === 'members' && isTabAllowedForRole('members', currentRole) && (
          <SlotMemberAdmin
            currentRole={currentRole}
            anonymize={anonymize}
            onToggleAnonymize={() => setAnonymize((v) => !v)}
            year={year}
            onCommitSchedule={(newOverrides) =>
              setOverrides((prev) => ({ ...prev, ...newOverrides }))
            }
            onRoleChange={setCurrentRole}
            slotMembers={slotMembers}
            onUpdateSlotMembers={setSlotMembers}
            workRecords={workRecords}
            onWorkRecordsChange={handleWorkRecordsChange}
            authSession={authSession}
            onOpenAuthModal={() => setIsAuthModalOpen(true)}
          />
        )}

        {activeTab === 'users' && currentRole === 'L3_ADMIN' && (
          <UserManagementAdmin
            currentRole={currentRole}
            authSession={authSession}
            anonymize={anonymize}
            onOpenAuthModal={() => setIsAuthModalOpen(true)}
          />
        )}

        {activeTab === 'onestep-test' && currentRole === 'L3_ADMIN' && (
          <OneStepTestModule engine={engine} />
        )}
      </main>

      {/* Footer */}
      <footer className="bg-white border-t border-slate-200 pt-4 pb-24 md:py-4 mt-auto">
        <div className="max-w-[1780px] mx-auto px-3 sm:px-6 lg:px-8 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between text-xs text-slate-500 gap-2.5">
          <div className="leading-relaxed">
            <span className="font-semibold text-slate-700">RadShift_K34</span> | 한국수력원자력 고리 3,4호기 HP 교대근무 관리 시스템
            {currentRole === 'L3_ADMIN' && (
              <button
                onClick={() => setIsVersionModalOpen(true)}
                className="ml-2 text-brand-600 hover:text-brand-800 underline font-semibold inline-block"
                title="시스템 버전 정보 및 업데이트 내역 (L3 관리자 전용)"
              >
                v{versionData.version} (업데이트 내역)
              </button>
            )}
          </div>
          <div className="flex items-center space-x-4">
            <AuthModal
              currentRole={currentRole}
              authSession={authSession}
              isOpen={isAuthModalOpen}
              onOpen={() => setIsAuthModalOpen(true)}
              onClose={() => setIsAuthModalOpen(false)}
              onAuthUpdated={handleAuthUpdated}
              onLogoutAndWipe={handleLogoutAndWipe}
              onSelectPreviewRole={(role) => setCurrentRole(role)}
              onOpenUserManagement={() => setActiveTab('users')}
            />
          </div>
        </div>
      </footer>

      {/* Version Modal (L3 관리자 전용) */}
      {currentRole === 'L3_ADMIN' && (
        <VersionModal
          isOpen={isVersionModalOpen}
          onClose={() => setIsVersionModalOpen(false)}
        />
      )}

      {/* DB Connection Modal */}
      <DbConnectionModal
        isOpen={isDbModalOpen}
        onClose={() => setIsDbModalOpen(false)}
        onRefreshData={refreshRemoteData}
      />
    </div>
  );
}
