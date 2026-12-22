import React, { useState, useEffect } from 'react';
import { UserRole, isSupabaseConfigured } from '../services/supabaseClient';
import {
  AuthSessionState,
  signInWithIdentifier,
  signUpWithDetails,
  updateOwnPassword,
  resetPasswordByIdAndName,
  formatDisplayEmail,
} from '../services/authService';
import {
  Lock,
  ShieldCheck,
  LogOut,
  UserPlus,
  LogIn,
  X,
  AlertTriangle,
  CheckCircle2,
  Trash2,
  KeyRound,
  UserCog,
} from 'lucide-react';

interface AuthModalProps {
  currentRole: UserRole;
  authSession: AuthSessionState;
  isOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
  onAuthUpdated: (session: AuthSessionState) => void;
  onLogoutAndWipe: () => Promise<void>;
  onSelectPreviewRole: (role: UserRole) => void;
  onOpenUserManagement?: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  currentRole,
  authSession,
  isOpen,
  onOpen,
  onClose,
  onAuthUpdated,
  onLogoutAndWipe,
  onSelectPreviewRole,
  onOpenUserManagement,
}) => {
  const [mode, setMode] = useState<'login' | 'signup' | 'account' | 'reset'>('login');

  // Login fields
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  // Signup fields
  const [regEmployeeId, setRegEmployeeId] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regDisplayName, setRegDisplayName] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regPasswordConfirm, setRegPasswordConfirm] = useState('');
  const [regRole, setRegRole] = useState<Exclude<UserRole, 'L3_ADMIN'>>('L2_HP');
  const [regSlotNo, setRegSlotNo] = useState<string>('');
  const [regPhone, setRegPhone] = useState('');

  // Account password change fields
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordConfirm, setNewPasswordConfirm] = useState('');

  // Reset password fields (ID + Name -> New Password, no email verification)
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [resetDisplayName, setResetDisplayName] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetNewPasswordConfirm, setResetNewPasswordConfirm] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setErrorMsg(null);
      setInfoMsg(null);
      setMode(authSession.isAuthenticated ? 'account' : 'login');
    }
  }, [isOpen, authSession.isAuthenticated]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!identifier.trim() || !password) {
      setErrorMsg('사번(ID) 또는 이메일과 비밀번호를 입력해 주세요.');
      return;
    }

    setIsSubmitting(true);
    const res = await signInWithIdentifier(identifier, password);
    setIsSubmitting(false);

    if (!res.success) {
      setErrorMsg(res.error || '로그인에 실패했습니다.');
      return;
    }
    if (res.session) {
      onAuthUpdated(res.session);
    }
    setPassword('');
    onClose();
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!regEmployeeId.trim()) {
      setErrorMsg('사번(ID)을 입력해 주세요. (예: 14196374)');
      return;
    }
    if (regEmail.trim() && !regEmail.includes('@')) {
      setErrorMsg('이메일을 입력할 경우 유효한 이메일 형식으로 입력해 주세요. (미입력 가능)');
      return;
    }
    if (!regDisplayName.trim()) {
      setErrorMsg('이름 또는 별칭을 입력해 주세요.');
      return;
    }
    if (regPassword.length < 6) {
      setErrorMsg('비밀번호는 최소 6자 이상 입력해 주세요.');
      return;
    }
    if (regPassword !== regPasswordConfirm) {
      setErrorMsg('비밀번호 확인이 일치하지 않습니다.');
      return;
    }

    setIsSubmitting(true);
    const res = await signUpWithDetails({
      employeeId: regEmployeeId,
      email: regEmail,
      password: regPassword,
      displayName: regDisplayName,
      role: regRole,
      slotNo: regRole === 'L2_BANGAN' ? null : regSlotNo ? Number(regSlotNo) : null,
      phone: regPhone,
    });
    setIsSubmitting(false);

    if (!res.success) {
      setErrorMsg(res.error || '사용자 등록에 실패했습니다.');
      return;
    }

    setInfoMsg(res.message);
    setIdentifier(regEmployeeId.trim());
    setRegPassword('');
    setRegPasswordConfirm('');
    setMode('login');
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (newPassword.length < 6) {
      setErrorMsg('새 비밀번호는 최소 6자 이상이어야 합니다.');
      return;
    }
    if (newPassword !== newPasswordConfirm) {
      setErrorMsg('새 비밀번호 확인이 일치하지 않습니다.');
      return;
    }

    setIsSubmitting(true);
    const res = await updateOwnPassword(newPassword);
    setIsSubmitting(false);
    if (!res.success) {
      setErrorMsg(res.error || '비밀번호 변경에 실패했습니다.');
      return;
    }
    setInfoMsg(res.message);
    setNewPassword('');
    setNewPasswordConfirm('');
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!resetIdentifier.trim() || !resetDisplayName.trim()) {
      setErrorMsg('사번(ID)과 등록된 이름을 모두 입력해 주세요.');
      return;
    }
    if (resetNewPassword.length < 6) {
      setErrorMsg('새 비밀번호는 최소 6자 이상 입력해 주세요.');
      return;
    }
    if (resetNewPassword !== resetNewPasswordConfirm) {
      setErrorMsg('새 비밀번호 확인이 일치하지 않습니다.');
      return;
    }

    setIsSubmitting(true);
    const res = await resetPasswordByIdAndName({
      identifier: resetIdentifier,
      displayName: resetDisplayName,
      newPassword: resetNewPassword,
    });
    setIsSubmitting(false);
    if (!res.success) {
      setErrorMsg(res.error || '비밀번호 재설정에 실패했습니다.');
      return;
    }
    setIdentifier(resetIdentifier.trim());
    setResetNewPassword('');
    setResetNewPasswordConfirm('');
    setInfoMsg(res.message);
    setMode('login');
  };

  // Footer inline status bar
  const renderFooterStatus = () => {
    if (authSession.isAuthenticated && authSession.profile) {
      const p = authSession.profile;
      return (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={onOpen}
            className={`inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full font-bold border transition-colors ${
              authSession.isApproved
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>
              {p.employeeId ? `[${p.employeeId}] ` : ''}
              {p.displayName} ({p.role} · {authSession.isApproved ? '승인됨' : '승인대기'})
            </span>
          </button>
          <button
            type="button"
            onClick={onLogoutAndWipe}
            className="inline-flex items-center space-x-1 text-xs text-rose-600 hover:text-rose-700 font-bold underline"
            title="로그아웃과 동시에 공용 PC 로컬 캐시(근태·DC전략)를 즉시 삭제합니다"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>로그아웃 · 캐시삭제</span>
          </button>
        </div>
      );
    }

    return (
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 font-bold">
          <Lock className="w-3 h-3 text-slate-500" />
          <span>비로그인 (RLS 보호 중 · 화면권한 {currentRole})</span>
        </span>
        <button
          type="button"
          onClick={onOpen}
          className="px-2.5 py-1 rounded-lg bg-brand-600 hover:bg-brand-700 text-white font-bold inline-flex items-center space-x-1 shadow-xs"
        >
          <LogIn className="w-3 h-3" />
          <span>로그인 / 사용자 등록</span>
        </button>
        <button
          type="button"
          onClick={onLogoutAndWipe}
          className="text-[11px] text-slate-500 hover:text-rose-600 inline-flex items-center space-x-1 font-semibold"
          title="공용 PC에서 브라우저에 저장된 임시 근태·DC 데이터를 즉시 삭제합니다"
        >
          <Trash2 className="w-3 h-3" />
          <span>로컬캐시 삭제</span>
        </button>
      </div>
    );
  };

  return (
    <>
      {renderFooterStatus()}

      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 backdrop-blur-sm p-0 sm:p-4"
          onClick={onClose}
        >
          <div
            className="max-w-md w-full bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 p-5 sm:p-7 space-y-4 max-h-[92dvh] overflow-y-auto safe-bottom"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto sm:hidden" />

            <div className="flex items-start justify-between">
              <div className="flex items-center space-x-3">
                <div className="w-11 h-11 rounded-2xl bg-brand-600 flex items-center justify-center text-white shadow-lg shadow-brand-500/25 shrink-0">
                  {authSession.isAuthenticated ? (
                    <ShieldCheck className="w-5 h-5" />
                  ) : (
                    <Lock className="w-5 h-5" />
                  )}
                </div>
                <div>
                  <h2 className="text-lg font-extrabold text-slate-900">
                    {authSession.isAuthenticated ? '내 계정 & 보안 설정' : 'RadShift_K34 사용자 인증'}
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    사번(ID) 또는 이메일 로그인 · 승인제 RBAC & Zero-Trust RLS
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:bg-slate-100"
                aria-label="닫기"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Mode Switch Tabs */}
            {!authSession.isAuthenticated ? (
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className={`py-2 rounded-lg text-xs font-extrabold flex items-center justify-center space-x-1.5 transition-all ${
                    mode === 'login' || mode === 'reset'
                      ? 'bg-white text-brand-700 shadow-xs'
                      : 'text-slate-500'
                  }`}
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>로그인</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
                    setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className={`py-2 rounded-lg text-xs font-extrabold flex items-center justify-center space-x-1.5 transition-all ${
                    mode === 'signup' ? 'bg-white text-brand-700 shadow-xs' : 'text-slate-500'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>사용자 등록</span>
                </button>
              </div>
            ) : null}

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-bold flex items-start space-x-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {infoMsg && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-bold flex items-start space-x-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{infoMsg}</span>
              </div>
            )}

            {/* 1) LOGIN FORM */}
            {!authSession.isAuthenticated && mode === 'login' && (
              <form onSubmit={handleLogin} className="space-y-3">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    사번(ID) 또는 이메일
                  </label>
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="예: 14196374 또는 sanghyunpark@khnp.co.kr"
                    className="w-full text-xs font-medium px-3.5 py-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-brand-500 bg-white"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-slate-700">비밀번호</label>
                    <button
                      type="button"
                      onClick={() => {
                        setResetIdentifier(identifier);
                        setMode('reset');
                        setErrorMsg(null);
                        setInfoMsg(null);
                      }}
                      className="text-[11px] font-bold text-brand-600 hover:underline"
                    >
                      비밀번호 재설정
                    </button>
                  </div>
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="비밀번호 입력"
                    className="w-full text-xs font-medium px-3.5 py-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-brand-500 bg-white"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting || !isSupabaseConfigured}
                  className="w-full py-3 bg-brand-600 hover:bg-brand-700 text-white font-extrabold rounded-xl shadow-md transition-all text-xs disabled:opacity-50"
                >
                  {!isSupabaseConfigured
                    ? 'Supabase 미설정 (.env 확인 필요)'
                    : isSubmitting
                    ? '인증 중...'
                    : '보안 로그인'}
                </button>
              </form>
            )}

            {/* 1-B) PASSWORD RESET FORM (ID + Name -> Direct New Password) */}
            {!authSession.isAuthenticated && mode === 'reset' && (
              <form onSubmit={handlePasswordReset} className="space-y-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                  이메일 인증 없이 등록된 <strong>사번(ID)</strong>과 <strong>이름</strong>을 확인한 뒤 새 비밀번호를 바로 설정할 수 있습니다.
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      사번 (ID) *
                    </label>
                    <input
                      type="text"
                      required
                      value={resetIdentifier}
                      onChange={(e) => setResetIdentifier(e.target.value)}
                      placeholder="예: 14196374"
                      className="w-full text-xs font-medium px-3 py-2 border border-slate-300 rounded-xl bg-white"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      등록된 이름 *
                    </label>
                    <input
                      type="text"
                      required
                      value={resetDisplayName}
                      onChange={(e) => setResetDisplayName(e.target.value)}
                      placeholder="예: 박상현"
                      className="w-full text-xs font-medium px-3 py-2 border border-slate-300 rounded-xl bg-white"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">새 비밀번호 *</label>
                    <input
                      type="password"
                      required
                      value={resetNewPassword}
                      onChange={(e) => setResetNewPassword(e.target.value)}
                      placeholder="6자 이상"
                      className="w-full text-xs font-medium px-3 py-2 border border-slate-300 rounded-xl bg-white"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">새 비밀번호 확인 *</label>
                    <input
                      type="password"
                      required
                      value={resetNewPasswordConfirm}
                      onChange={(e) => setResetNewPasswordConfirm(e.target.value)}
                      placeholder="비밀번호 재입력"
                      className="w-full text-xs font-medium px-3 py-2 border border-slate-300 rounded-xl bg-white"
                    />
                  </div>
                </div>
                <div className="flex space-x-2">
                  <button
                    type="button"
                    onClick={() => setMode('login')}
                    className="flex-1 py-2.5 rounded-xl border border-slate-300 text-slate-600 text-xs font-bold"
                  >
                    돌아가기
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="flex-1 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-extrabold flex items-center justify-center space-x-1"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>{isSubmitting ? '변경 중...' : '새 비밀번호 저장'}</span>
                  </button>
                </div>
              </form>
            )}

            {/* 2) SIGNUP FORM */}
            {!authSession.isAuthenticated && mode === 'signup' && (
              <form onSubmit={handleSignup} className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      사번 (로그인 ID) *
                    </label>
                    <input
                      type="text"
                      required
                      value={regEmployeeId}
                      onChange={(e) => setRegEmployeeId(e.target.value)}
                      placeholder="예: 14196374"
                      className="w-full text-xs font-medium px-3 py-2 border border-slate-300 rounded-xl bg-white"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      이름 / 별칭 *
                    </label>
                    <input
                      type="text"
                      required
                      value={regDisplayName}
                      onChange={(e) => setRegDisplayName(e.target.value)}
                      placeholder="예: 박상현"
                      className="w-full text-xs font-medium px-3 py-2 border border-slate-300 rounded-xl bg-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    이메일 (선택 · 공란 가능)
                  </label>
                  <input
                    type="email"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="선택 입력 (미입력 시 사번으로 로그인)"
                    className="w-full text-xs font-medium px-3 py-2 border border-slate-300 rounded-xl bg-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">비밀번호 *</label>
                    <input
                      type="password"
                      required
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="6자 이상"
                      className="w-full text-xs font-medium px-3 py-2 border border-slate-300 rounded-xl bg-white"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">비밀번호 확인 *</label>
                    <input
                      type="password"
                      required
                      value={regPasswordConfirm}
                      onChange={(e) => setRegPasswordConfirm(e.target.value)}
                      placeholder="비밀번호 재입력"
                      className="w-full text-xs font-medium px-3 py-2 border border-slate-300 rounded-xl bg-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      신청 권한 / 소속 *
                    </label>
                    <select
                      value={regRole}
                      onChange={(e) => {
                        const nextRole = e.target.value as Exclude<UserRole, 'L3_ADMIN'>;
                        setRegRole(nextRole);
                        if (nextRole !== 'L2_HP') {
                          setRegSlotNo('');
                        }
                      }}
                      className="w-full text-xs font-bold px-3 py-2 border border-slate-300 rounded-xl bg-white"
                    >
                      <option value="L2_HP">L2 HP 근무자</option>
                      <option value="L2_BANGAN">L2 방안부</option>
                      <option value="L1_VIEWER">L1 일반 조회</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">
                      소속 슬롯 {regRole === 'L2_BANGAN' ? '(방안부 미배정)' : '(선택)'}
                    </label>
                    <select
                      value={regSlotNo}
                      disabled={regRole === 'L2_BANGAN'}
                      onChange={(e) => {
                        setRegSlotNo(e.target.value);
                        if (e.target.value) {
                          setRegRole('L2_HP');
                        }
                      }}
                      className="w-full text-xs font-bold px-3 py-2 border border-slate-300 rounded-xl bg-white disabled:bg-slate-100 disabled:text-slate-400"
                    >
                      <option value="">
                        {regRole === 'L2_BANGAN' ? '방안부 (슬롯 미배정)' : '미지정'}
                      </option>
                      {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((s) => (
                        <option key={s} value={String(s)}>
                          Slot {s} (HP-0{s})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">연락처 (선택)</label>
                  <input
                    type="tel"
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    placeholder="010-0000-0000"
                    className="w-full text-xs font-medium px-3 py-2 border border-slate-300 rounded-xl bg-white"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting || !isSupabaseConfigured}
                  className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-xl shadow-md transition-all text-xs disabled:opacity-50"
                >
                  {isSubmitting ? '등록 처리 중...' : '사용자 등록 신청'}
                </button>
              </form>
            )}

            {/* 3) AUTHENTICATED ACCOUNT & PASSWORD MANAGEMENT */}
            {authSession.isAuthenticated && authSession.profile && (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-500">사번 (ID)</span>
                    <span className="font-mono font-extrabold text-slate-900">
                      {authSession.profile.employeeId || '미등록'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-500">이름 / 이메일</span>
                    <span className="font-bold text-slate-900">
                      {authSession.profile.displayName} ({formatDisplayEmail(authSession.profile.email)})
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-500">권한 / 승인 상태</span>
                    <span
                      className={`px-2 py-0.5 rounded-full font-extrabold text-[11px] ${
                        authSession.isApproved
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {authSession.profile.role} · {authSession.isApproved ? '승인 완료' : '승인 대기'}
                    </span>
                  </div>
                  {authSession.profile.slotNo && (
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-500">소속 교대 슬롯</span>
                      <span className="font-bold text-indigo-700">
                        Slot {authSession.profile.slotNo} ({authSession.profile.aliasCode})
                      </span>
                    </div>
                  )}
                </div>

                {authSession.profile.role === 'L3_ADMIN' && onOpenUserManagement && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenUserManagement();
                    }}
                    className="w-full py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-extrabold text-xs flex items-center justify-center space-x-1.5 shadow-sm"
                  >
                    <UserCog className="w-4 h-4" />
                    <span>사용자 관리 페이지 열기 (L3 관리자)</span>
                  </button>
                )}

                <form onSubmit={handlePasswordChange} className="space-y-2.5 pt-2 border-t border-slate-200">
                  <div className="text-xs font-extrabold text-slate-800 flex items-center space-x-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-brand-600" />
                    <span>비밀번호 변경</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="새 비밀번호 (6자+)"
                      className="w-full text-xs px-3 py-2 border border-slate-300 rounded-xl bg-white"
                    />
                    <input
                      type="password"
                      value={newPasswordConfirm}
                      onChange={(e) => setNewPasswordConfirm(e.target.value)}
                      placeholder="새 비밀번호 확인"
                      className="w-full text-xs px-3 py-2 border border-slate-300 rounded-xl bg-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold disabled:opacity-50"
                  >
                    {isSubmitting ? '변경 중...' : '비밀번호 변경 적용'}
                  </button>
                </form>

                <button
                  type="button"
                  onClick={async () => {
                    await onLogoutAndWipe();
                    onClose();
                  }}
                  className="w-full py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-extrabold flex items-center justify-center space-x-1.5"
                >
                  <LogOut className="w-4 h-4" />
                  <span>로그아웃 및 공용 PC 로컬 캐시 삭제</span>
                </button>
              </div>
            )}

            {/* Privacy Notice & Offline Preview Note */}
            {!authSession.isAuthenticated && (
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 text-[11px] text-slate-600">
                <div className="font-extrabold text-slate-800 flex items-center space-x-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  <span>개인정보 보호 및 승인제 안내</span>
                </div>
                <ul className="list-disc pl-4 space-y-1 leading-relaxed">
                  <li>
                    신규 등록 계정은 <code className="font-mono font-bold">승인 대기(pending)</code>로 생성되며, L3 관리자 승인 후 휴가·대근 원장 열람이 허용됩니다.
                  </li>
                  <li>
                    <strong>DB to DC 전략</strong>은 본인(<code className="font-mono font-bold">auth.uid() = user_id</code>) 단독 RLS로 L3 관리자 포함 타인 열람이 불가합니다.
                  </li>
                </ul>

                <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                  <span className="text-[10px] font-bold text-slate-500">비로그인 화면 체험 권한:</span>
                  <div className="flex items-center space-x-1">
                    {(['L1_VIEWER', 'L2_HP', 'L2_BANGAN', 'L3_ADMIN'] as UserRole[]).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => onSelectPreviewRole(r)}
                        className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                          currentRole === r
                            ? 'bg-brand-600 text-white border-brand-600'
                            : 'bg-white text-slate-600 border-slate-200'
                        }`}
                      >
                        {r === 'L2_BANGAN' ? '방안부' : r.split('_')[0]}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
