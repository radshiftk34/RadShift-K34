import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { UserProfile, UserRole, isSupabaseConfigured } from '../services/supabaseClient';
import {
  AuthSessionState,
  PRIMARY_ADMIN_META,
  fetchAllProfilesForAdmin,
  createUserByAdmin,
  updateUserProfileAccess,
  deleteUserProfileByAdmin,
  sendPasswordResetEmail,
  formatDisplayEmail,
} from '../services/authService';
import migrationSqlRaw from '../../supabase/migrations/20261210000000_relief_and_dc_strategy.sql?raw';
import {
  UserCog,
  UserPlus,
  ShieldCheck,
  Lock,
  CheckCircle2,
  XCircle,
  Edit2,
  Trash2,
  RefreshCw,
  Search,
  Mail,
  AlertTriangle,
  Clock,
  LogIn,
  X,
  Copy,
  Check,
  Users,
} from 'lucide-react';

interface UserManagementAdminProps {
  currentRole: UserRole;
  authSession: AuthSessionState;
  anonymize: boolean;
  onOpenAuthModal: () => void;
}

const ROLE_LABELS: Record<UserRole, { label: string; badgeClass: string }> = {
  L3_ADMIN: {
    label: 'L3 관리자',
    badgeClass: 'bg-purple-100 text-purple-800 border-purple-200',
  },
  L2_HP: {
    label: 'L2 HP 근무자',
    badgeClass: 'bg-brand-100 text-brand-800 border-brand-200',
  },
  L2_BANGAN: {
    label: 'L2 방안부',
    badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  },
  L1_VIEWER: {
    label: 'L1 일반 조회',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

const STATUS_LABELS: Record<'pending' | 'approved' | 'rejected', { label: string; badgeClass: string }> = {
  approved: {
    label: '승인 완료',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
  pending: {
    label: '승인 대기',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
  },
  rejected: {
    label: '접근 차단',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
  },
};

export const UserManagementAdmin: React.FC<UserManagementAdminProps> = ({
  currentRole,
  authSession,
  anonymize,
  onOpenAuthModal,
}) => {
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'pending' | 'approved' | 'rejected'>('ALL');
  const [roleFilter, setRoleFilter] = useState<'ALL' | UserRole>('ALL');

  // Create Modal State
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newEmpId, setNewEmpId] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('L2_HP');
  const [newStatus, setNewStatus] = useState<'approved' | 'pending'>('approved');
  const [newSlotNo, setNewSlotNo] = useState<string>('');
  const [newPhone, setNewPhone] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Edit Modal State
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [editEmpId, setEditEmpId] = useState('');
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('L1_VIEWER');
  const [editStatus, setEditStatus] = useState<'pending' | 'approved' | 'rejected'>('approved');
  const [editSlotNo, setEditSlotNo] = useState<string>('');

  const [sqlCopied, setSqlCopied] = useState(false);

  const isRealAdminSession = Boolean(
    authSession.isAuthenticated &&
      authSession.isApproved &&
      authSession.profile?.role === 'L3_ADMIN'
  );

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4500);
  }, []);

  const loadProfiles = useCallback(async () => {
    if (!isSupabaseConfigured || !isRealAdminSession) {
      setProfiles([]);
      return;
    }
    setIsLoading(true);
    setLoadError(null);
    const res = await fetchAllProfilesForAdmin();
    setIsLoading(false);
    if (res.error) {
      setLoadError(res.error);
    } else {
      setProfiles(res.profiles);
    }
  }, [isRealAdminSession]);

  useEffect(() => {
    loadProfiles();
  }, [loadProfiles]);

  const stats = useMemo(() => {
    return {
      total: profiles.length,
      pending: profiles.filter((p) => p.status === 'pending').length,
      approved: profiles.filter((p) => p.status === 'approved').length,
      admins: profiles.filter((p) => p.role === 'L3_ADMIN' && p.status === 'approved').length,
    };
  }, [profiles]);

  const filteredProfiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return profiles.filter((p) => {
      if (statusFilter !== 'ALL' && p.status !== statusFilter) return false;
      if (roleFilter !== 'ALL' && p.role !== roleFilter) return false;
      if (q) {
        const hay = `${p.employeeId || ''} ${p.displayName} ${p.email} ${p.aliasCode} ${p.phone || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [profiles, searchQuery, statusFilter, roleFilter]);

  const pendingProfiles = useMemo(
    () => profiles.filter((p) => p.status === 'pending'),
    [profiles]
  );

  // Access Control Guard
  if (currentRole !== 'L3_ADMIN') {
    return (
      <div className="bg-white rounded-3xl p-8 sm:p-12 text-center border border-slate-200 shadow-sm max-w-2xl mx-auto my-8 space-y-4">
        <div className="w-16 h-16 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto border border-rose-200">
          <Lock className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-extrabold text-slate-900">사용자 관리 (L3 관리자 전용)</h2>
        <p className="text-sm text-slate-500 leading-relaxed">
          신규 사용자 등록, 가입 승인·거절 및 권한(RBAC) 관리는 최고 관리자(L3_ADMIN)만 접근할 수 있습니다.
        </p>
        <button
          type="button"
          onClick={onOpenAuthModal}
          className="inline-flex items-center space-x-2 px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-extrabold shadow-sm"
        >
          <LogIn className="w-4 h-4" />
          <span>관리자 계정으로 로그인</span>
        </button>
      </div>
    );
  }

  const handleQuickStatus = async (user: UserProfile, status: 'approved' | 'rejected') => {
    const res = await updateUserProfileAccess(user.id, { status });
    if (!res.success) {
      showToast('error', `상태 변경 실패: ${res.error}`);
      return;
    }
    showToast(
      'success',
      `${user.displayName} (${user.employeeId || user.email}) 계정이 '${
        status === 'approved' ? '승인 완료' : '접근 차단'
      }' 처리되었습니다.`
    );
    loadProfiles();
  };

  const openEditModal = (user: UserProfile) => {
    setEditingUser(user);
    setEditEmpId(user.employeeId || '');
    setEditDisplayName(user.displayName);
    setEditPhone(user.phone || '');
    setEditRole(user.role);
    setEditStatus(user.status);
    setEditSlotNo(user.slotNo ? String(user.slotNo) : '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setIsSubmitting(true);
    const res = await updateUserProfileAccess(editingUser.id, {
      employeeId: editEmpId,
      displayName: editDisplayName,
      phone: editPhone,
      role: editRole,
      status: editStatus,
      slotNo: editSlotNo ? Number(editSlotNo) : null,
    });
    setIsSubmitting(false);

    if (!res.success) {
      showToast('error', `사용자 수정 실패: ${res.error}`);
      return;
    }
    setEditingUser(null);
    showToast('success', `${editDisplayName} 사용자 정보가 저장되었습니다.`);
    loadProfiles();
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmpId.trim() || !newPassword || newPassword.length < 6) {
      showToast('error', '사번(ID)과 6자 이상의 초기 비밀번호를 입력해 주세요.');
      return;
    }
    if (newEmail.trim() && !newEmail.includes('@')) {
      showToast('error', '이메일을 입력할 경우 올바른 형식으로 입력해 주세요. (공란 가능)');
      return;
    }
    setIsSubmitting(true);
    const res = await createUserByAdmin({
      employeeId: newEmpId,
      email: newEmail,
      password: newPassword,
      displayName: newDisplayName,
      role: newRole,
      status: newStatus,
      slotNo: newSlotNo ? Number(newSlotNo) : null,
      phone: newPhone,
    });
    setIsSubmitting(false);

    if (!res.success) {
      showToast('error', res.error || '사용자 생성 실패');
      return;
    }
    setIsCreateOpen(false);
    setNewEmpId('');
    setNewEmail('');
    setNewPassword('');
    setNewDisplayName('');
    setNewPhone('');
    setNewSlotNo('');
    showToast('success', res.message);
    loadProfiles();
  };

  const handleDeleteUser = async (user: UserProfile) => {
    if (user.id === authSession.userId) {
      showToast('error', '현재 로그인된 본인의 관리자 계정은 삭제할 수 없습니다.');
      return;
    }
    if (
      !window.confirm(
        `[${user.employeeId || '-'}] ${user.displayName} (${user.email}) 계정의 프로필 및 모든 RLS 접근 권한을 즉시 회수하시겠습니까?`
      )
    ) {
      return;
    }
    const res = await deleteUserProfileByAdmin(user.id, `${user.displayName} (${user.email})`);
    if (!res.success) {
      showToast('error', `삭제 실패: ${res.error}`);
      return;
    }
    showToast('success', `${user.displayName} 계정의 접근 권한이 회수되었습니다.`);
    loadProfiles();
  };

  const handleSendReset = async (user: UserProfile) => {
    const res = await sendPasswordResetEmail(user.email);
    if (!res.success) {
      showToast('error', res.error || '메일 발송 실패');
      return;
    }
    showToast('success', res.message);
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(migrationSqlRaw);
      setSqlCopied(true);
      setTimeout(() => setSqlCopied(false), 2500);
    } catch {
      showToast('error', '클립보드 복사에 실패했습니다.');
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-purple-950 text-white rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-md">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center space-x-3">
            <div className="w-11 h-11 rounded-2xl bg-purple-500/20 border border-purple-400/30 flex items-center justify-center shrink-0">
              <UserCog className="w-6 h-6 text-purple-200" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg sm:text-xl font-extrabold tracking-tight">
                  사용자 관리 · RBAC 승인 센터
                </h1>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-400/20 text-emerald-200 border border-emerald-400/30">
                  Zero-Trust RLS 연동
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                사번(ID)·이메일 기반 사용자 등록, 가입 승인/거절, 슬롯 매핑 및 권한(L1/L2/L3) 통합 관리
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadProfiles}
              disabled={isLoading || !isRealAdminSession}
              className="min-h-[40px] sm:min-h-0 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold border border-white/15 flex items-center space-x-1.5 disabled:opacity-40"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>새로고침</span>
            </button>
            <button
              type="button"
              onClick={() => setIsCreateOpen(true)}
              disabled={!isRealAdminSession}
              className="min-h-[40px] sm:min-h-0 px-3.5 py-2 rounded-xl bg-purple-500 hover:bg-purple-400 text-white text-xs font-extrabold shadow-sm flex items-center space-x-1.5 disabled:opacity-40"
            >
              <UserPlus className="w-4 h-4" />
              <span>신규 사용자 등록</span>
            </button>
          </div>
        </div>

        {/* Designated Primary Admin Reference Strip (No Password Shown) */}
        <div className="mt-4 pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-purple-200">지정 최고관리자 (L3):</span>
            <span className="px-2 py-0.5 rounded bg-white/10 font-mono font-bold text-white">
              ID: {PRIMARY_ADMIN_META.employeeId}
            </span>
            <span className="px-2 py-0.5 rounded bg-white/10 font-mono text-white">
              {PRIMARY_ADMIN_META.email}
            </span>
            <span className="text-slate-400">
              (Slot {PRIMARY_ADMIN_META.slotNo} · {anonymize ? 'HP-05' : PRIMARY_ADMIN_META.displayName})
            </span>
          </div>
          <button
            type="button"
            onClick={handleCopySql}
            className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white font-bold inline-flex items-center space-x-1"
            title="profiles 사번 컬럼·로그인 RPC·Zero-Trust RLS 마이그레이션 SQL 복사"
          >
            {sqlCopied ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{sqlCopied ? '마이그레이션 SQL 복사됨' : '사용자관리·RLS SQL 복사'}</span>
          </button>
        </div>
      </div>

      {/* Toast Message */}
      {toast && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center space-x-2 shadow-sm ${
            toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Real Admin Login Gate */}
      {!isRealAdminSession && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-950">
          <div className="flex items-start space-x-3">
            <Lock className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="font-extrabold text-sm">
                실제 Supabase L3 관리자 계정 로그인이 필요합니다
              </h3>
              <p className="leading-relaxed text-amber-900">
                보안상 사용자 목록(<code className="font-mono font-bold">public.profiles</code>) 조회·승인·권한 변경은 DB RLS에 의해 승인된 <strong>L3 관리자 로그인 세션</strong>에서만 허용됩니다.
                사번 <code className="font-mono font-bold">{PRIMARY_ADMIN_META.employeeId}</code> 또는{' '}
                <code className="font-mono font-bold">{PRIMARY_ADMIN_META.email}</code>로 로그인해 주세요.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenAuthModal}
            className="min-h-[42px] sm:min-h-0 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold flex items-center justify-center space-x-1.5 shrink-0 shadow-sm"
          >
            <LogIn className="w-4 h-4" />
            <span>관리자 로그인</span>
          </button>
        </div>
      )}

      {loadError && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-bold flex items-start space-x-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <span>사용자 목록 조회 오류: {loadError} (최신 마이그레이션 SQL 실행 여부를 확인하세요)</span>
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-slate-500 font-bold">
            <span>전체 등록 계정</span>
            <Users className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1">{stats.total}명</div>
        </div>
        <div
          className={`rounded-2xl border p-4 shadow-xs ${
            stats.pending > 0 ? 'bg-amber-50 border-amber-300' : 'bg-white border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-amber-700 font-bold">
            <span>가입 승인 대기</span>
            <Clock className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-2xl font-black text-amber-900 mt-1">{stats.pending}명</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-emerald-700 font-bold">
            <span>승인 완료 (활성)</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-black text-emerald-900 mt-1">{stats.approved}명</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs text-purple-700 font-bold">
            <span>L3 최고 관리자</span>
            <ShieldCheck className="w-4 h-4 text-purple-500" />
          </div>
          <div className="text-2xl font-black text-purple-900 mt-1">{stats.admins}명</div>
        </div>
      </div>

      {/* Pending Approval Highlight Queue */}
      {pendingProfiles.length > 0 && (
        <div className="bg-amber-50/80 border border-amber-300 rounded-2xl p-4 space-y-3">
          <div className="flex items-center space-x-2 text-xs font-extrabold text-amber-900">
            <Clock className="w-4 h-4 text-amber-600" />
            <span>승인 대기 중인 신규 등록 신청 ({pendingProfiles.length}건)</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {pendingProfiles.map((u) => (
              <div
                key={u.id}
                className="bg-white rounded-xl border border-amber-200 p-3 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-extrabold text-slate-900 truncate">
                    {u.employeeId ? `[${u.employeeId}] ` : ''}
                    {u.displayName}
                    {u.slotNo ? ` · Slot ${u.slotNo}` : ''}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">{formatDisplayEmail(u.email)}</div>
                </div>
                <div className="flex items-center space-x-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleQuickStatus(u, 'approved')}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center space-x-1"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>승인</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickStatus(u, 'rejected')}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold flex items-center space-x-1"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>거절</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Search & Filter Bar + User Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="사번(ID), 이름, 이메일 검색..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-xl bg-slate-50 focus:bg-white focus:ring-2 focus:ring-brand-500"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-bold"
            >
              <option value="ALL">전체 상태</option>
              <option value="pending">승인 대기</option>
              <option value="approved">승인 완료</option>
              <option value="rejected">접근 차단</option>
            </select>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as any)}
              className="px-2.5 py-2 rounded-xl border border-slate-300 bg-white font-bold"
            >
              <option value="ALL">전체 권한</option>
              <option value="L3_ADMIN">L3 관리자</option>
              <option value="L2_HP">L2 HP</option>
              <option value="L2_BANGAN">L2 방안부</option>
              <option value="L1_VIEWER">L1 뷰어</option>
            </select>
          </div>
        </div>

        {filteredProfiles.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-400 space-y-2">
            <Users className="w-8 h-8 mx-auto text-slate-300" />
            <p className="font-bold text-slate-600">
              {isRealAdminSession
                ? '조건에 맞는 등록 사용자가 없습니다.'
                : 'L3 관리자 로그인 후 전체 사용자 목록을 조회하고 관리할 수 있습니다.'}
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-slate-200">
              {filteredProfiles.map((u) => {
                const roleInfo = ROLE_LABELS[u.role];
                const statusInfo = STATUS_LABELS[u.status];
                return (
                  <div key={u.id} className="p-4 space-y-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center space-x-1.5">
                          <span className="font-mono font-black text-indigo-700">
                            {u.employeeId || '사번미등록'}
                          </span>
                          <span className="font-extrabold text-slate-900">
                            {anonymize ? u.aliasCode : u.displayName}
                          </span>
                          {u.slotNo && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-bold">
                              S{u.slotNo}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{formatDisplayEmail(u.email)}</div>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${roleInfo.badgeClass}`}>
                          {roleInfo.label}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${statusInfo.badgeClass}`}>
                          {statusInfo.label}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-1.5 pt-1">
                      {u.status !== 'approved' && (
                        <button
                          type="button"
                          onClick={() => handleQuickStatus(u, 'approved')}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white font-bold text-[11px]"
                        >
                          승인
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditModal(u)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 font-bold text-[11px]"
                      >
                        편집
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSendReset(u)}
                        className="px-2.5 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-[11px]"
                      >
                        PW재설정
                      </button>
                      {u.id !== authSession.userId && (
                        <button
                          type="button"
                          onClick={() => handleDeleteUser(u)}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-700 font-bold text-[11px]"
                        >
                          회수
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-50 text-slate-600 font-bold">
                  <tr>
                    <th className="px-4 py-3 text-left">사번 (ID)</th>
                    <th className="px-4 py-3 text-left">이름 / 익명코드</th>
                    <th className="px-4 py-3 text-left">이메일 / 연락처</th>
                    <th className="px-3 py-3 text-center">소속 슬롯</th>
                    <th className="px-3 py-3 text-center">권한 (RBAC)</th>
                    <th className="px-3 py-3 text-center">승인 상태</th>
                    <th className="px-4 py-3 text-right">관리</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {filteredProfiles.map((u) => {
                    const roleInfo = ROLE_LABELS[u.role];
                    const statusInfo = STATUS_LABELS[u.status];
                    const isSelf = u.id === authSession.userId;
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3 font-mono font-extrabold text-indigo-700 whitespace-nowrap">
                          {u.employeeId || <span className="text-slate-400 font-normal">미등록</span>}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-extrabold text-slate-900">
                            {anonymize ? u.aliasCode : u.displayName}
                            {isSelf && (
                              <span className="ml-1.5 px-1.5 py-0.5 rounded bg-brand-100 text-brand-700 text-[10px]">
                                본인
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono">{u.aliasCode}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-800">{formatDisplayEmail(u.email)}</div>
                          {u.phone && <div className="text-[11px] text-slate-400">{u.phone}</div>}
                        </td>
                        <td className="px-3 py-3 text-center font-bold text-slate-700 whitespace-nowrap">
                          {u.slotNo ? `Slot ${u.slotNo}` : '-'}
                        </td>
                        <td className="px-3 py-3 text-center whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${roleInfo.badgeClass}`}>
                            {roleInfo.label}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-center whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${statusInfo.badgeClass}`}>
                            {statusInfo.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center space-x-1.5">
                            {u.status !== 'approved' && (
                              <button
                                type="button"
                                onClick={() => handleQuickStatus(u, 'approved')}
                                className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px]"
                                title="즉시 승인"
                              >
                                승인
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditModal(u)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-brand-700 hover:bg-brand-50"
                              title="사용자 정보 및 권한 수정"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSendReset(u)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-700 hover:bg-indigo-50"
                              title="비밀번호 재설정 메일 발송"
                            >
                              <Mail className="w-3.5 h-3.5" />
                            </button>
                            {!isSelf && (
                              <button
                                type="button"
                                onClick={() => handleDeleteUser(u)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                                title="프로필 삭제 및 RLS 접근 회수"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* CREATE NEW USER MODAL */}
      {isCreateOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 backdrop-blur-sm p-0 sm:p-4"
          onClick={() => setIsCreateOpen(false)}
        >
          <div
            className="max-w-md w-full bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 p-5 sm:p-6 space-y-4 max-h-[92dvh] overflow-y-auto safe-bottom"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center space-x-2">
                <UserPlus className="w-5 h-5 text-purple-600" />
                <h3 className="text-base font-extrabold text-slate-900">신규 사용자 직접 등록</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateUser} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">사번 (ID) *</label>
                  <input
                    type="text"
                    required
                    value={newEmpId}
                    onChange={(e) => setNewEmpId(e.target.value)}
                    placeholder="예: 14190001"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">이름 / 별칭 *</label>
                  <input
                    type="text"
                    required
                    value={newDisplayName}
                    onChange={(e) => setNewDisplayName(e.target.value)}
                    placeholder="예: 홍길동"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">이메일 (선택 · 공란 가능)</label>
                <input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="선택 입력 (미입력 시 사번으로 로그인)"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>

              <div>
                <label className="font-bold text-slate-700 block mb-1">초기 비밀번호 (6자 이상) *</label>
                <input
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="최초 로그인 후 변경 권장"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">권한 (RBAC)</label>
                  <select
                    value={newRole}
                    onChange={(e) => {
                      const nextRole = e.target.value as UserRole;
                      setNewRole(nextRole);
                      if (nextRole === 'L2_BANGAN') {
                        setNewSlotNo('');
                      }
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white"
                  >
                    <option value="L1_VIEWER">L1 일반 조회</option>
                    <option value="L2_HP">L2 HP 근무자</option>
                    <option value="L2_BANGAN">L2 방안부</option>
                    <option value="L3_ADMIN">L3 최고 관리자</option>
                  </select>
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">초기 승인 상태</label>
                  <select
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value as any)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white"
                  >
                    <option value="approved">즉시 승인 (approved)</option>
                    <option value="pending">승인 대기 (pending)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">소속 교대 슬롯</label>
                  <select
                    value={newSlotNo}
                    onChange={(e) => setNewSlotNo(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white"
                  >
                    <option value="">미지정</option>
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((s) => (
                      <option key={s} value={String(s)}>
                        Slot {s} (HP-0{s})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">연락처 (선택)</label>
                  <input
                    type="tel"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="010-0000-0000"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                  />
                </div>
              </div>

              <div className="pt-2 flex justify-end space-x-2">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-extrabold disabled:opacity-50"
                >
                  {isSubmitting ? '등록 중...' : '사용자 계정 생성'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT USER MODAL */}
      {editingUser && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 backdrop-blur-sm p-0 sm:p-4"
          onClick={() => setEditingUser(null)}
        >
          <div
            className="max-w-md w-full bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 p-5 sm:p-6 space-y-4 max-h-[92dvh] overflow-y-auto safe-bottom"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">사용자 정보 · 권한 수정</h3>
                <p className="text-[11px] text-slate-500 font-mono">{formatDisplayEmail(editingUser.email)}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">사번 (ID)</label>
                  <input
                    type="text"
                    value={editEmpId}
                    onChange={(e) => setEditEmpId(e.target.value)}
                    placeholder="예: 14196374"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">이름 / 별칭</label>
                  <input
                    type="text"
                    required
                    value={editDisplayName}
                    onChange={(e) => setEditDisplayName(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">권한 (RBAC)</label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as UserRole)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white"
                  >
                    <option value="L1_VIEWER">L1 일반 조회</option>
                    <option value="L2_HP">L2 HP 근무자</option>
                    <option value="L2_BANGAN">L2 방안부</option>
                    <option value="L3_ADMIN">L3 최고 관리자</option>
                  </select>
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">승인 상태</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as any)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white"
                  >
                    <option value="approved">승인 완료 (approved)</option>
                    <option value="pending">승인 대기 (pending)</option>
                    <option value="rejected">접근 차단 (rejected)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">소속 교대 슬롯</label>
                  <select
                    value={editSlotNo}
                    onChange={(e) => setEditSlotNo(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-bold bg-white"
                  >
                    <option value="">미지정</option>
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((s) => (
                      <option key={s} value={String(s)}>
                        Slot {s} (HP-0{s})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">연락처</label>
                  <input
                    type="tel"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    placeholder="010-0000-0000"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                  />
                </div>
              </div>

              <div className="pt-2 flex justify-end space-x-2">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-extrabold disabled:opacity-50"
                >
                  {isSubmitting ? '저장 중...' : '변경 사항 저장'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
