import React, { useState } from 'react';
import { UserRole } from '../services/supabaseClient';
import {
  AuthSessionState,
  fetchCurrentAuthSession,
  signInWithIdentifier,
  signUpWithDetails,
  resetPasswordByIdAndName,
  loadLoginPreferences,
  saveLoginPreferences,
  formatDisplayEmail,
} from '../services/authService';
import {
  Lock,
  LogIn,
  UserPlus,
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  Clock,
  RefreshCw,
  LogOut,
  KeyRound,
  ArrowRight,
  Loader2,
} from 'lucide-react';

interface LoginGateProps {
  authSession: AuthSessionState;
  onAuthUpdated: (session: AuthSessionState) => void;
  onLogoutAndWipe: () => Promise<void>;
}

const ROLE_DISPLAY: Record<UserRole, string> = {
  L3_ADMIN: 'L3 최고 관리자',
  L2_HP: 'L2 HP 근무자',
  L2_BANGAN: 'L2 방안부',
  L1_VIEWER: 'L1 일반 조회',
};

export const LoginGate: React.FC<LoginGateProps> = ({
  authSession,
  onAuthUpdated,
  onLogoutAndWipe,
}) => {
  const initialPrefs = loadLoginPreferences();

  const [mode, setMode] = useState<'login' | 'signup' | 'reset'>('login');

  // Login form state
  const [identifier, setIdentifier] = useState(initialPrefs.savedIdentifier);
  const [password, setPassword] = useState('');
  const [rememberId, setRememberId] = useState(initialPrefs.rememberId);
  const [autoLogin, setAutoLogin] = useState(initialPrefs.autoLogin);
  const [loginFailed, setLoginFailed] = useState(false);

  // Signup / account request form state
  const [regEmployeeId, setRegEmployeeId] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regDisplayName, setRegDisplayName] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regPasswordConfirm, setRegPasswordConfirm] = useState('');
  const [regRole, setRegRole] = useState<Exclude<UserRole, 'L3_ADMIN'>>('L2_HP');
  const [regSlotNo, setRegSlotNo] = useState<string>('');
  const [regPhone, setRegPhone] = useState('');

  // Reset password state (ID + Name -> New Password, no email verification)
  const [resetIdentifier, setResetIdentifier] = useState('');
  const [resetDisplayName, setResetDisplayName] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetNewPasswordConfirm, setResetNewPasswordConfirm] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRefreshingStatus, setIsRefreshingStatus] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const switchToSignupWithPrefill = () => {
    const trimmed = identifier.trim();
    if (trimmed) {
      if (trimmed.includes('@')) {
        if (!regEmail) setRegEmail(trimmed);
      } else {
        if (!regEmployeeId) setRegEmployeeId(trimmed);
      }
    }
    setErrorMsg(null);
    setInfoMsg(null);
    setLoginFailed(false);
    setMode('signup');
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setLoginFailed(false);

    if (!identifier.trim() || !password) {
      setErrorMsg('사번(ID) 또는 이메일과 비밀번호를 입력해 주세요.');
      return;
    }

    saveLoginPreferences({
      rememberId,
      savedIdentifier: identifier.trim(),
      autoLogin,
    });

    setIsSubmitting(true);
    const res = await signInWithIdentifier(identifier, password);
    setIsSubmitting(false);

    if (!res.success) {
      setErrorMsg(res.error || '로그인에 실패했습니다.');
      setLoginFailed(true);
      return;
    }

    if (res.session) {
      onAuthUpdated(res.session);
    }
    setPassword('');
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
      setErrorMsg('이메일을 입력할 경우 유효한 형식으로 입력해 주세요. (공란 가능)');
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
      setErrorMsg(res.error || '계정 생성 요청에 실패했습니다.');
      return;
    }

    saveLoginPreferences({
      rememberId: true,
      savedIdentifier: regEmployeeId.trim(),
      autoLogin,
    });
    setIdentifier(regEmployeeId.trim());
    setRememberId(true);
    setRegPassword('');
    setRegPasswordConfirm('');

    if (res.autoLoggedIn) {
      const nextSession = await fetchCurrentAuthSession();
      onAuthUpdated(nextSession);
      return;
    }

    setInfoMsg(res.message);
    setMode('login');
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

  const handleRefreshApproval = async () => {
    setIsRefreshingStatus(true);
    const next = await fetchCurrentAuthSession();
    setIsRefreshingStatus(false);
    onAuthUpdated(next);
  };

  // 1) Loading session spinner
  if (authSession.isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
        <div className="bg-white rounded-3xl border border-slate-200 shadow-lg p-8 max-w-sm w-full text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-brand-600 text-white font-black text-xl flex items-center justify-center mx-auto shadow-md shadow-brand-500/25">
            RS
          </div>
          <div className="flex items-center justify-center space-x-2 text-slate-700 font-extrabold text-sm">
            <Loader2 className="w-4 h-4 animate-spin text-brand-600" />
            <span>로그인 세션 확인 중...</span>
          </div>
          <p className="text-xs text-slate-500">
            RadShift_K34 고리 3,4호기 HP 교대근무 관리 시스템
          </p>
        </div>
      </div>
    );
  }

  // 2) Authenticated but pending or rejected approval screen
  if (authSession.isAuthenticated && !authSession.isApproved && authSession.profile) {
    const p = authSession.profile;
    const isRejected = p.status === 'rejected';
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
        <div className="bg-white rounded-3xl border border-slate-200 shadow-xl p-6 sm:p-8 max-w-md w-full space-y-5">
          <div className="text-center space-y-2">
            <div
              className={`w-14 h-14 rounded-2xl mx-auto flex items-center justify-center shadow-md ${
                isRejected
                  ? 'bg-rose-100 text-rose-700 border border-rose-200'
                  : 'bg-amber-100 text-amber-700 border border-amber-200'
              }`}
            >
              {isRejected ? <AlertTriangle className="w-7 h-7" /> : <Clock className="w-7 h-7" />}
            </div>
            <h1 className="text-lg sm:text-xl font-extrabold text-slate-950">
              {isRejected ? '접근이 차단된 계정입니다' : '관리자 승인 대기 중입니다'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              {isRejected
                ? '계정 접근 권한이 제한되어 있습니다. L3 관리자에게 문의해 주세요.'
                : '계정 생성 요청이 정상 접수되었습니다. L3 관리자 승인 완료 후 즉시 근무표 및 시스템을 이용하실 수 있습니다.'}
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-500">사번 (ID)</span>
              <span className="font-mono font-extrabold text-slate-900">{p.employeeId || '미등록'}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-500">이름</span>
              <span className="font-extrabold text-slate-900">{p.displayName}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-500">이메일</span>
              <span className="font-semibold text-slate-700">{formatDisplayEmail(p.email)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-500">신청 권한</span>
              <span className="font-extrabold text-brand-700">{ROLE_DISPLAY[p.role] || p.role}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-500">승인 상태</span>
              <span
                className={`px-2 py-0.5 rounded-full font-extrabold text-[11px] ${
                  isRejected
                    ? 'bg-rose-100 text-rose-800'
                    : 'bg-amber-100 text-amber-900'
                }`}
              >
                {isRejected ? '접근 차단' : '승인 대기 (pending)'}
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              onClick={handleRefreshApproval}
              disabled={isRefreshingStatus}
              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs sm:text-sm font-extrabold flex items-center justify-center space-x-1.5 shadow-sm disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshingStatus ? 'animate-spin' : ''}`} />
              <span>{isRefreshingStatus ? '확인 중...' : '승인 상태 새로고침'}</span>
            </button>
            <button
              type="button"
              onClick={onLogoutAndWipe}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs sm:text-sm font-extrabold flex items-center justify-center space-x-1.5"
            >
              <LogOut className="w-4 h-4" />
              <span>로그아웃</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 3) Unauthenticated Login & Account Creation Gate
  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-100 via-slate-50 to-white flex flex-col items-center justify-center p-4 safe-bottom">
      <div className="max-w-md w-full bg-white rounded-3xl shadow-xl border border-slate-200 p-5 sm:p-7 space-y-5">
        {/* Brand Header */}
        <div className="flex items-center space-x-3.5">
          <div className="w-12 h-12 rounded-2xl bg-brand-600 flex items-center justify-center text-white font-black text-lg shadow-lg shadow-brand-500/25 shrink-0">
            RS
          </div>
          <div className="min-w-0">
            <div className="flex items-center space-x-1.5">
              <h1 className="text-lg font-extrabold text-slate-950 tracking-tight">RadShift_K34</h1>
              <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-extrabold">
                보안 접속
              </span>
            </div>
            <p className="text-xs text-slate-600 font-medium mt-0.5">
              한수원 고리 3,4호기 방사선관리(HP) 교대근무 시스템
            </p>
          </div>
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setErrorMsg(null);
              setInfoMsg(null);
              setLoginFailed(false);
            }}
            className={`min-h-[40px] py-2 rounded-lg text-xs sm:text-[13px] font-extrabold flex items-center justify-center space-x-1.5 transition-all ${
              mode === 'login' || mode === 'reset'
                ? 'bg-white text-brand-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <LogIn className="w-4 h-4" />
            <span>로그인</span>
          </button>
          <button
            type="button"
            onClick={switchToSignupWithPrefill}
            className={`min-h-[40px] py-2 rounded-lg text-xs sm:text-[13px] font-extrabold flex items-center justify-center space-x-1.5 transition-all ${
              mode === 'signup'
                ? 'bg-white text-emerald-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <UserPlus className="w-4 h-4" />
            <span>계정 생성 · 요청</span>
          </button>
        </div>

        {/* Error Alert (+ Direct jump to Account Request on login failure) */}
        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 font-bold space-y-2.5">
            <div className="flex items-start space-x-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{errorMsg}</span>
            </div>
            {loginFailed && mode === 'login' && (
              <button
                type="button"
                onClick={switchToSignupWithPrefill}
                className="w-full min-h-[38px] px-3 py-2 rounded-lg bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs font-extrabold flex items-center justify-center space-x-1.5 transition-colors"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>계정이 없으신가요? 계정 생성 및 승인 요청하기</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Info Alert */}
        {infoMsg && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-bold flex items-start space-x-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{infoMsg}</span>
          </div>
        )}

        {/* LOGIN FORM */}
        {mode === 'login' && (
          <form onSubmit={handleLogin} className="space-y-3.5">
            <div>
              <label className="text-xs font-extrabold text-slate-800 block mb-1.5">
                사번(ID) 또는 이메일
              </label>
              <input
                type="text"
                required
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="예: 14196374 또는 user@khnp.co.kr"
                className="w-full min-h-[44px] text-sm sm:text-[13px] font-semibold px-3.5 py-2.5 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 bg-white"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-extrabold text-slate-800">비밀번호</label>
                <button
                  type="button"
                  onClick={() => {
                    setResetIdentifier(identifier);
                    setMode('reset');
                    setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className="text-xs font-bold text-brand-700 hover:underline"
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
                className="w-full min-h-[44px] text-sm sm:text-[13px] font-semibold px-3.5 py-2.5 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 bg-white"
              />
            </div>

            {/* Remember ID & Auto Login Checkboxes */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <label className="inline-flex items-center space-x-2 text-xs font-bold text-slate-700 cursor-pointer select-none min-h-[32px]">
                <input
                  type="checkbox"
                  checked={rememberId}
                  onChange={(e) => setRememberId(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                />
                <span>사용자 정보 저장</span>
              </label>

              <label className="inline-flex items-center space-x-2 text-xs font-bold text-slate-700 cursor-pointer select-none min-h-[32px]">
                <input
                  type="checkbox"
                  checked={autoLogin}
                  onChange={(e) => setAutoLogin(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                />
                <span>자동 로그인 유지</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full min-h-[46px] py-3 bg-brand-600 hover:bg-brand-700 text-white font-extrabold rounded-xl shadow-md transition-all text-sm sm:text-[13px] flex items-center justify-center space-x-1.5 disabled:opacity-50"
            >
              <Lock className="w-4 h-4" />
              <span>{isSubmitting ? '로그인 중...' : '로그인'}</span>
            </button>

            <div className="pt-2 border-t border-slate-200 text-center">
              <button
                type="button"
                onClick={switchToSignupWithPrefill}
                className="text-xs font-extrabold text-emerald-700 hover:text-emerald-800 hover:underline inline-flex items-center space-x-1 py-1"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>계정이 없으신가요? 계정 생성 및 승인 요청</span>
              </button>
            </div>
          </form>
        )}

        {/* PASSWORD RESET FORM (ID + Name -> Direct New Password, no email verification) */}
        {mode === 'reset' && (
          <form onSubmit={handlePasswordReset} className="space-y-3">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 font-medium leading-relaxed">
              이메일 인증 없이 등록된 <strong>사번(ID)</strong>과 <strong>이름</strong>을 확인한 뒤 새 비밀번호를 바로 설정할 수 있습니다.
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-xs font-extrabold text-slate-800 block mb-1">
                  사번 (ID) *
                </label>
                <input
                  type="text"
                  required
                  value={resetIdentifier}
                  onChange={(e) => setResetIdentifier(e.target.value)}
                  placeholder="예: 14196374"
                  className="w-full min-h-[42px] text-sm sm:text-xs font-semibold px-3 py-2 border border-slate-300 rounded-xl bg-white"
                />
              </div>
              <div>
                <label className="text-xs font-extrabold text-slate-800 block mb-1">
                  등록된 이름 *
                </label>
                <input
                  type="text"
                  required
                  value={resetDisplayName}
                  onChange={(e) => setResetDisplayName(e.target.value)}
                  placeholder="예: 박상현"
                  className="w-full min-h-[42px] text-sm sm:text-xs font-semibold px-3 py-2 border border-slate-300 rounded-xl bg-white"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-xs font-extrabold text-slate-800 block mb-1">
                  새 비밀번호 *
                </label>
                <input
                  type="password"
                  required
                  autoComplete="new-password"
                  value={resetNewPassword}
                  onChange={(e) => setResetNewPassword(e.target.value)}
                  placeholder="6자 이상"
                  className="w-full min-h-[42px] text-sm sm:text-xs font-semibold px-3 py-2 border border-slate-300 rounded-xl bg-white"
                />
              </div>
              <div>
                <label className="text-xs font-extrabold text-slate-800 block mb-1">
                  새 비밀번호 확인 *
                </label>
                <input
                  type="password"
                  required
                  autoComplete="new-password"
                  value={resetNewPasswordConfirm}
                  onChange={(e) => setResetNewPasswordConfirm(e.target.value)}
                  placeholder="비밀번호 재입력"
                  className="w-full min-h-[42px] text-sm sm:text-xs font-semibold px-3 py-2 border border-slate-300 rounded-xl bg-white"
                />
              </div>
            </div>
            <div className="flex space-x-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setErrorMsg(null);
                }}
                className="flex-1 min-h-[44px] py-2.5 rounded-xl border border-slate-300 text-slate-700 text-xs font-extrabold"
              >
                돌아가기
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="flex-1 min-h-[44px] py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-extrabold flex items-center justify-center space-x-1.5 disabled:opacity-50"
              >
                <KeyRound className="w-4 h-4" />
                <span>{isSubmitting ? '변경 중...' : '새 비밀번호 저장'}</span>
              </button>
            </div>
          </form>
        )}

        {/* SIGNUP / ACCOUNT REQUEST FORM */}
        {mode === 'signup' && (
          <form onSubmit={handleSignup} className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-xs font-extrabold text-slate-800 block mb-1">
                  사번 (로그인 ID) *
                </label>
                <input
                  type="text"
                  required
                  value={regEmployeeId}
                  onChange={(e) => setRegEmployeeId(e.target.value)}
                  placeholder="예: 14196374"
                  className="w-full min-h-[42px] text-sm sm:text-xs font-semibold px-3 py-2 border border-slate-300 rounded-xl bg-white"
                />
              </div>
              <div>
                <label className="text-xs font-extrabold text-slate-800 block mb-1">
                  이름 / 별칭 *
                </label>
                <input
                  type="text"
                  required
                  value={regDisplayName}
                  onChange={(e) => setRegDisplayName(e.target.value)}
                  placeholder="예: 홍길동"
                  className="w-full min-h-[42px] text-sm sm:text-xs font-semibold px-3 py-2 border border-slate-300 rounded-xl bg-white"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-extrabold text-slate-800 block mb-1">
                이메일 (선택 · 공란 가능)
              </label>
              <input
                type="email"
                value={regEmail}
                onChange={(e) => setRegEmail(e.target.value)}
                placeholder="선택 입력 (미입력 시 사번으로 로그인)"
                className="w-full min-h-[42px] text-sm sm:text-xs font-semibold px-3 py-2 border border-slate-300 rounded-xl bg-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-xs font-extrabold text-slate-800 block mb-1">비밀번호 *</label>
                <input
                  type="password"
                  required
                  autoComplete="new-password"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="6자 이상"
                  className="w-full min-h-[42px] text-sm sm:text-xs font-semibold px-3 py-2 border border-slate-300 rounded-xl bg-white"
                />
              </div>
              <div>
                <label className="text-xs font-extrabold text-slate-800 block mb-1">비밀번호 확인 *</label>
                <input
                  type="password"
                  required
                  autoComplete="new-password"
                  value={regPasswordConfirm}
                  onChange={(e) => setRegPasswordConfirm(e.target.value)}
                  placeholder="비밀번호 재입력"
                  className="w-full min-h-[42px] text-sm sm:text-xs font-semibold px-3 py-2 border border-slate-300 rounded-xl bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-xs font-extrabold text-slate-800 block mb-1">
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
                  className="w-full min-h-[42px] text-xs font-extrabold px-3 py-2 border border-slate-300 rounded-xl bg-white"
                >
                  <option value="L2_HP">L2 HP 근무자</option>
                  <option value="L2_BANGAN">L2 방안부</option>
                  <option value="L1_VIEWER">L1 일반 조회</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-extrabold text-slate-800 block mb-1">
                  소속 슬롯 {regRole === 'L2_BANGAN' ? '(미배정)' : '(선택)'}
                </label>
                <select
                  value={regSlotNo}
                  disabled={regRole === 'L2_BANGAN'}
                  onChange={(e) => {
                    setRegSlotNo(e.target.value);
                    if (e.target.value) setRegRole('L2_HP');
                  }}
                  className="w-full min-h-[42px] text-xs font-extrabold px-3 py-2 border border-slate-300 rounded-xl bg-white disabled:bg-slate-100 disabled:text-slate-400"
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
              <label className="text-xs font-extrabold text-slate-800 block mb-1">연락처 (선택)</label>
              <input
                type="tel"
                value={regPhone}
                onChange={(e) => setRegPhone(e.target.value)}
                placeholder="010-0000-0000"
                className="w-full min-h-[42px] text-sm sm:text-xs font-semibold px-3 py-2 border border-slate-300 rounded-xl bg-white"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full min-h-[46px] py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold rounded-xl shadow-md transition-all text-sm sm:text-[13px] disabled:opacity-50"
            >
              {isSubmitting ? '계정 생성 요청 중...' : '계정 생성 및 승인 요청'}
            </button>
          </form>
        )}

        {/* Security Footer */}
        <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-start space-x-2 leading-relaxed">
          <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <span>
            신규 등록 계정은 L3 관리자 승인 후 활성화됩니다. 공용 PC에서는{' '}
            <strong className="text-slate-800">자동 로그인 유지</strong>를 해제하고 사용 후 로그아웃해 주세요.
          </span>
        </div>
      </div>
    </div>
  );
};
