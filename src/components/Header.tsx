import React, { useState, useEffect } from 'react';
import { UserRole } from '../services/supabaseClient';
import { isTabAllowedForRole } from '../utils/rbac';
import versionData from '../../version.json';
import {
  Calendar,
  Shield,
  Users,
  Download,
  Eye,
  EyeOff,
  Bot,
  Sliders,
  Cpu,
  RotateCw,
  FileSpreadsheet,
  Database,
  CalendarCheck,
  Menu,
  X,
  LayoutGrid,
  Tag,
  Check,
  TrendingUp,
  Lock,
  ShieldCheck,
  UserCog,
  LogOut,
} from 'lucide-react';

interface HeaderProps {
  currentRole: UserRole;
  onRoleChange: (role: UserRole) => void;
  year?: number;
  anonymize: boolean;
  onToggleAnonymize: () => void;
  activeTab: string;
  onTabChange: (tab: string) => void;
  onExportExcel: () => void;
  onOpenVersionModal: () => void;
  isDbConnected?: boolean;
  onOpenDbModal?: () => void;
  isAuthenticated?: boolean;
  isApproved?: boolean;
  canSwitchRole?: boolean;
  userDisplayName?: string | null;
  userEmployeeId?: string | null;
  userSlotNo?: number | null;
  onOpenAuthModal?: () => void;
  onLogout?: () => Promise<void> | void;
}

interface NavTabItem {
  id: string;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
  highlight?: boolean;
}

const ROLE_OPTIONS: Array<{
  role: UserRole;
  label: string;
  shortLabel: string;
  desc: string;
  activeClass: string;
}> = [
  {
    role: 'L1_VIEWER',
    label: 'L1 뷰어',
    shortLabel: 'L1',
    desc: '조회 전용',
    activeClass: 'bg-brand-600 text-white shadow-sm font-semibold',
  },
  {
    role: 'L2_HP',
    label: 'L2 HP',
    shortLabel: 'L2 HP',
    desc: '휴가·대근',
    activeClass: 'bg-brand-600 text-white shadow-sm font-semibold',
  },
  {
    role: 'L2_BANGAN',
    label: 'L2 방안부',
    shortLabel: '방안부',
    desc: '일근 지원표',
    activeClass: 'bg-indigo-600 text-white shadow-sm font-semibold',
  },
  {
    role: 'L3_ADMIN',
    label: 'L3 관리자',
    shortLabel: 'L3',
    desc: '전체 편집',
    activeClass: 'bg-purple-600 text-white shadow-sm font-semibold',
  },
];

export const Header: React.FC<HeaderProps> = ({
  currentRole,
  onRoleChange,
  year = 2026,
  anonymize,
  onToggleAnonymize,
  activeTab,
  onTabChange,
  onExportExcel,
  onOpenVersionModal,
  isDbConnected = false,
  onOpenDbModal,
  isAuthenticated = false,
  isApproved = false,
  canSwitchRole = true,
  userDisplayName,
  userEmployeeId,
  userSlotNo,
  onOpenAuthModal,
  onLogout,
}) => {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Close mobile drawer on Escape
  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMobileMenuOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMobileMenuOpen]);

  const allTabs: NavTabItem[] = [
    { id: 'matrix', label: '월간 근무표', shortLabel: '월간표', icon: Sliders, badge: '메인' },
    { id: 'annual', label: '연간 근무표 (엑셀 양식)', shortLabel: '연간표', icon: FileSpreadsheet, badge: '공식 양식' },
    { id: 'dashboard', label: '오늘/내일 대시보드', shortLabel: '오늘/내일', icon: Calendar },
    { id: 'leave', label: '휴가·대근 관리', shortLabel: '휴가·대근', icon: Users, badge: '100점' },
    { id: 'dc-strategy', label: 'DB to DC 전략', shortLabel: 'DB→DC', icon: TrendingUp, badge: '2027' },
    { id: 'scenario', label: '시뮬레이터 (원형 큐)', shortLabel: '시뮬레이터', icon: RotateCw },
    { id: 'telegram', label: '텔레그램 봇 연동', shortLabel: '텔레그램', icon: Bot },
    { id: 'bangan', label: '방안부 일근 지원표', shortLabel: '방안부', icon: CalendarCheck, badge: '8+1' },
    {
      id: 'members',
      label: '슬롯·인원 및 근무 관리',
      shortLabel: '인원 관리',
      icon: Shield,
      badge: '관리자',
      highlight: currentRole === 'L3_ADMIN',
    },
    {
      id: 'users',
      label: '사용자 관리 (계정·승인)',
      shortLabel: '사용자 관리',
      icon: UserCog,
      badge: 'RBAC',
      highlight: true,
    },
    {
      id: 'onestep-test',
      label: '원스텝 종합 진단',
      shortLabel: '종합 진단',
      icon: Cpu,
      badge: 'L3 전용',
      highlight: true,
    },
  ].filter((tab) => isTabAllowedForRole(tab.id, currentRole));

  // Primary 4 tabs in mobile bottom navigation bar
  const mobilePrimaryTabIds = ['matrix', 'dashboard', 'leave', 'annual'];
  const mobilePrimaryTabs = mobilePrimaryTabIds
    .map((id) => allTabs.find((t) => t.id === id))
    .filter(Boolean) as NavTabItem[];
  const mobileSecondaryTabs = allTabs.filter((t) => !mobilePrimaryTabIds.includes(t.id));
  const isSecondaryTabActive = mobileSecondaryTabs.some((t) => t.id === activeTab);

  const currentRoleInfo = ROLE_OPTIONS.find((r) => r.role === currentRole) || ROLE_OPTIONS[0];

  const handleSelectTab = (tabId: string) => {
    onTabChange(tabId);
    setIsMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <>
      <header className="bg-white/95 backdrop-blur-md border-b border-slate-200 sticky top-0 z-30 shadow-sm safe-top">
        <div className="max-w-[1780px] mx-auto px-3 sm:px-6 lg:px-8">
          {/* Top Bar */}
          <div className="flex items-center justify-between h-14 md:h-16 gap-2">
            {/* Logo & Service Name */}
            <div className="flex items-center space-x-2.5 sm:space-x-3 min-w-0">
              <div className="w-9 h-9 md:w-10 md:h-10 rounded-xl bg-gradient-to-tr from-brand-700 to-brand-500 flex items-center justify-center text-white shadow-md shadow-brand-500/20 font-bold text-base md:text-lg shrink-0">
                RS
              </div>
              <div className="min-w-0">
                <div className="flex items-center space-x-1.5 sm:space-x-2">
                  <span className="font-extrabold text-slate-900 tracking-tight text-base md:text-lg truncate">
                    RadShift_K34
                  </span>
                  {currentRole === 'L3_ADMIN' && (
                    <button
                      onClick={onOpenVersionModal}
                      className="hidden sm:inline-flex items-center px-2 py-0.5 rounded text-xs font-bold bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 transition-colors shrink-0"
                      title="버전 정보 및 업데이트 내역 보기 (L3 관리자 전용)"
                    >
                      v{versionData.version}
                    </button>
                  )}
                  <span className="inline-flex items-center px-1.5 sm:px-2 py-0.5 rounded text-[11px] sm:text-xs font-semibold bg-brand-50 text-brand-700 border border-brand-200 shrink-0">
                    <span className="sm:hidden">{year}</span>
                    <span className="hidden sm:inline">
                      {year === 2026 ? '2026 정상 9인' : '2027 정상 9인'}
                    </span>
                  </span>
                </div>
                <p className="text-xs text-slate-500 hidden md:block truncate">
                  한수원 고리 3,4호기 방사선관리(HP) 교대근무 관리 시스템
                </p>
              </div>
            </div>

            {/* Quick Controls — Mobile Compact + Desktop Full */}
            <div className="flex items-center space-x-1.5 sm:space-x-2 lg:space-x-3 shrink-0">
              {/* Mobile Role Pill (opens menu sheet to switch) */}
              <button
                type="button"
                onClick={() => setIsMobileMenuOpen(true)}
                className={`md:hidden inline-flex items-center px-2 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                  currentRole === 'L3_ADMIN'
                    ? 'bg-purple-50 text-purple-700 border-purple-200'
                    : currentRole === 'L2_BANGAN'
                    ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                    : 'bg-brand-50 text-brand-700 border-brand-200'
                }`}
                aria-label={`현재 권한 ${currentRoleInfo.label}, 탭하여 변경`}
              >
                {currentRoleInfo.shortLabel}
              </button>

              {/* Anonymize Toggle */}
              <button
                type="button"
                onClick={onToggleAnonymize}
                className={`min-w-[38px] min-h-[38px] md:min-w-0 md:min-h-0 p-2 rounded-lg text-xs font-medium border flex items-center justify-center space-x-1 transition-colors ${
                  anonymize
                    ? 'bg-purple-50 text-purple-700 border-purple-200'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
                title={anonymize ? '실명으로 보기' : '슬롯코드로 익명화 보기'}
                aria-label={anonymize ? '실명으로 전환' : '슬롯코드로 익명화'}
              >
                {anonymize ? (
                  <EyeOff className="w-4 h-4 text-purple-600" aria-hidden="true" />
                ) : (
                  <Eye className="w-4 h-4 text-slate-500" aria-hidden="true" />
                )}
                <span className="hidden lg:inline">
                  {anonymize ? '익명(HP-01)' : '실명 표시'}
                </span>
              </button>

              {/* Logged-in User Info Pill + Logout Button */}
              {onOpenAuthModal && (
                <button
                  type="button"
                  onClick={onOpenAuthModal}
                  className={`min-h-[38px] md:min-h-0 px-2 md:px-2.5 py-1.5 rounded-lg text-xs font-extrabold border flex items-center justify-center space-x-1.5 transition-colors max-w-[160px] sm:max-w-none ${
                    isAuthenticated && isApproved
                      ? 'bg-emerald-50 text-emerald-900 border-emerald-300 hover:bg-emerald-100'
                      : isAuthenticated
                      ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                      : 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100'
                  }`}
                  title={
                    isAuthenticated && isApproved
                      ? `로그인 계정: ${userDisplayName || '사용자'}${userEmployeeId ? ` (${userEmployeeId})` : ''} · 클릭하여 내 계정/비밀번호 관리`
                      : isAuthenticated
                      ? '로그인됨 (L3 관리자 승인 대기 중)'
                      : 'Supabase 보안 로그인'
                  }
                  aria-label="로그인 계정 정보 및 설정"
                >
                  {isAuthenticated && isApproved ? (
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                  ) : (
                    <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span className="truncate">
                    {isAuthenticated && userDisplayName ? (
                      <>
                        <span>{userDisplayName}</span>
                        {userSlotNo ? (
                          <span className="hidden xl:inline text-emerald-700 font-bold ml-1">
                            (S{userSlotNo})
                          </span>
                        ) : userEmployeeId ? (
                          <span className="hidden xl:inline text-emerald-700 font-mono font-bold ml-1">
                            ({userEmployeeId})
                          </span>
                        ) : null}
                      </>
                    ) : isAuthenticated ? (
                      '승인대기'
                    ) : (
                      '로그인'
                    )}
                  </span>
                </button>
              )}

              {isAuthenticated && onLogout && (
                <button
                  type="button"
                  onClick={() => onLogout()}
                  className="min-w-[38px] min-h-[38px] md:min-w-0 md:min-h-0 px-2 md:px-2.5 py-1.5 rounded-lg text-xs font-extrabold border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 flex items-center justify-center space-x-1 transition-colors"
                  title="로그아웃 및 로컬 캐시 삭제"
                  aria-label="로그아웃"
                >
                  <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">로그아웃</span>
                </button>
              )}

              {/* DB Connection Pill */}
              {onOpenDbModal && (
                <button
                  type="button"
                  onClick={onOpenDbModal}
                  className={`min-w-[38px] min-h-[38px] md:min-w-0 md:min-h-0 px-2 md:px-2.5 py-1.5 rounded-lg text-xs font-bold border flex items-center justify-center space-x-1.5 transition-colors ${
                    isDbConnected
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                      : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                  }`}
                  title="공유 PostgreSQL 데이터베이스(Supabase) 연동 상태 확인 및 설정"
                  aria-label={isDbConnected ? 'DB 연결됨, 상태 확인' : 'DB 미연결, 설정 열기'}
                >
                  <Database className="w-3.5 h-3.5" aria-hidden="true" />
                  <span
                    className="w-2 h-2 rounded-full inline-block"
                    style={{ backgroundColor: isDbConnected ? '#10b981' : '#f59e0b' }}
                  />
                  <span className="hidden lg:inline">
                    {isDbConnected ? 'DB 연결됨' : 'DB 설정'}
                  </span>
                </button>
              )}

              {/* Excel Download Button (Desktop/Tablet) */}
              <button
                type="button"
                onClick={onExportExcel}
                className="hidden sm:inline-flex items-center space-x-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg shadow-sm transition-colors"
                aria-label="엑셀 파일 다운로드"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden md:inline">엑셀(.xlsx)</span>
              </button>

              {/* Role Switcher (L3 Admin preview only) or Read-Only Role Badge */}
              {canSwitchRole ? (
                <div className="hidden md:flex items-center space-x-1 bg-slate-100 rounded-lg p-1 text-xs">
                  <span className="text-slate-500 text-[10px] uppercase font-bold px-1.5 hidden xl:inline">
                    권한:
                  </span>
                  {ROLE_OPTIONS.map((opt) => {
                    const isActive = currentRole === opt.role;
                    return (
                      <button
                        type="button"
                        key={opt.role}
                        onClick={() => onRoleChange(opt.role)}
                        className={`px-2 py-1 rounded-md transition-all font-medium whitespace-nowrap ${
                          isActive ? opt.activeClass : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div
                  className={`hidden md:inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-extrabold border whitespace-nowrap ${
                    currentRole === 'L2_BANGAN'
                      ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                      : currentRole === 'L2_HP'
                      ? 'bg-brand-50 text-brand-800 border-brand-200'
                      : 'bg-slate-100 text-slate-700 border-slate-200'
                  }`}
                >
                  {currentRoleInfo.label}
                </div>
              )}

              {/* Mobile Menu Trigger Button */}
              <button
                type="button"
                onClick={() => setIsMobileMenuOpen(true)}
                className="md:hidden min-w-[38px] min-h-[38px] p-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors"
                aria-label="전체 메뉴 및 설정 열기"
                aria-expanded={isMobileMenuOpen}
              >
                <Menu className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Desktop / Tablet Tab Navigation */}
          <nav
            aria-label="주요 메뉴"
            className="hidden md:flex space-x-1.5 lg:space-x-2 border-t border-slate-100 overflow-x-auto no-scrollbar py-2"
          >
            {allTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  type="button"
                  key={tab.id}
                  onClick={() => handleSelectTab(tab.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex items-center space-x-1.5 py-2 px-3 rounded-xl text-[13px] font-bold whitespace-nowrap shrink-0 transition-all ${
                    isActive
                      ? tab.highlight
                        ? 'bg-purple-600 text-white shadow-sm'
                        : 'bg-brand-600 text-white shadow-sm'
                      : 'text-slate-700 hover:text-slate-950 hover:bg-slate-100'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 ${
                      isActive ? 'text-white' : 'text-slate-500'
                    }`}
                  />
                  <span>{tab.label}</span>
                  {tab.badge && (
                    <span
                      className={`px-1.5 py-0.5 text-[10.5px] rounded-full font-extrabold ${
                        isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-100 text-slate-700 border border-slate-200'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label="모바일 하단 내비게이션"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 shadow-[0_-4px_20px_rgba(15,23,42,0.1)] safe-bottom"
      >
        <div
          className={`grid items-stretch px-1.5 pt-1.5 gap-0.5 ${
            mobilePrimaryTabs.length <= 2 ? 'grid-cols-3' : 'grid-cols-5'
          }`}
        >
          {mobilePrimaryTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                type="button"
                key={tab.id}
                onClick={() => handleSelectTab(tab.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex flex-col items-center justify-center py-1.5 px-1 rounded-xl min-h-[56px] transition-colors relative ${
                  isActive
                    ? 'bg-brand-50 text-brand-700 font-extrabold'
                    : 'text-slate-600 font-semibold active:bg-slate-100'
                }`}
              >
                {isActive && (
                  <span className="absolute top-0.5 w-7 h-1 rounded-full bg-brand-600" />
                )}
                <Icon className={`w-5 h-5 mb-0.5 ${isActive ? 'text-brand-600' : 'text-slate-500'}`} />
                <span className="text-[11.5px] leading-tight tracking-tight truncate max-w-full">
                  {tab.shortLabel}
                </span>
              </button>
            );
          })}

          {/* More / All Menu Tab */}
          <button
            type="button"
            onClick={() => setIsMobileMenuOpen(true)}
            aria-expanded={isMobileMenuOpen}
            className={`flex flex-col items-center justify-center py-1.5 px-1 rounded-xl min-h-[56px] transition-colors relative ${
              isSecondaryTabActive || isMobileMenuOpen
                ? 'bg-purple-50 text-purple-700 font-extrabold'
                : 'text-slate-600 font-semibold active:bg-slate-100'
            }`}
          >
            {isSecondaryTabActive && (
              <span className="absolute top-0.5 w-7 h-1 rounded-full bg-purple-600" />
            )}
            <LayoutGrid
              className={`w-5 h-5 mb-0.5 ${
                isSecondaryTabActive || isMobileMenuOpen ? 'text-purple-600' : 'text-slate-500'
              }`}
            />
            <span className="text-[11.5px] leading-tight tracking-tight">전체메뉴</span>
          </button>
        </div>
      </nav>

      {/* Mobile Bottom Sheet / Drawer Menu */}
      {isMobileMenuOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 flex items-end bg-slate-900/50 backdrop-blur-xs"
          onClick={() => setIsMobileMenuOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="전체 메뉴 및 설정"
        >
          <div
            className="w-full bg-white rounded-t-3xl shadow-2xl border-t border-slate-200 max-h-[86dvh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drag Handle & Header */}
            <div className="px-5 pt-3 pb-3 border-b border-slate-100">
              <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto mb-3" />
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">전체 메뉴 및 설정</h2>
                  <p className="text-xs text-slate-500">
                    고리 3,4호기 HP 교대근무 ({year}년 정상 9인)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors"
                  aria-label="메뉴 닫기"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="overflow-y-auto px-5 py-4 space-y-5 safe-bottom">
              {/* Logged-in Account Card in Mobile Drawer */}
              {isAuthenticated && userDisplayName && (
                <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-emerald-950 truncate">
                      {userDisplayName}
                      {userEmployeeId ? ` (${userEmployeeId})` : ''}
                    </div>
                    <div className="text-[11px] font-bold text-emerald-700 mt-0.5">
                      {currentRoleInfo.label}
                      {userSlotNo ? ` · Slot ${userSlotNo}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {onOpenAuthModal && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsMobileMenuOpen(false);
                          onOpenAuthModal();
                        }}
                        className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-white border border-emerald-300 text-emerald-800 text-xs font-extrabold"
                      >
                        내 계정
                      </button>
                    )}
                    {onLogout && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsMobileMenuOpen(false);
                          onLogout();
                        }}
                        className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-extrabold flex items-center space-x-1"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>로그아웃</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
              {/* Secondary Navigation Tabs */}
              {mobileSecondaryTabs.length > 0 && (
                <div>
                  <h3 className="text-xs font-extrabold text-slate-500 uppercase tracking-wider mb-2.5">
                    관리 · 시뮬레이션 · 지원 메뉴
                  </h3>
                  <div className="grid grid-cols-2 gap-2.5">
                    {mobileSecondaryTabs.map((tab) => {
                      const Icon = tab.icon;
                      const isActive = activeTab === tab.id;
                      return (
                        <button
                          type="button"
                          key={tab.id}
                          onClick={() => handleSelectTab(tab.id)}
                          aria-current={isActive ? 'page' : undefined}
                          className={`flex flex-col items-start p-3.5 rounded-2xl border text-left transition-all min-h-[76px] justify-between ${
                            isActive
                              ? tab.highlight
                                ? 'bg-purple-600 text-white border-purple-600 shadow-md'
                                : 'bg-brand-50 text-brand-800 border-brand-300 ring-1 ring-brand-200'
                              : 'bg-slate-50/80 text-slate-800 border-slate-200 active:bg-slate-100'
                          }`}
                        >
                          <div className="flex items-center justify-between w-full">
                            <Icon
                              className={`w-5 h-5 ${
                                isActive
                                  ? tab.highlight
                                    ? 'text-white'
                                    : 'text-brand-600'
                                  : 'text-slate-500'
                              }`}
                            />
                            {tab.badge && (
                              <span
                                className={`px-1.5 py-0.5 text-[10px] rounded-full font-bold ${
                                  isActive && tab.highlight
                                    ? 'bg-purple-800 text-purple-100'
                                    : 'bg-white text-slate-700 border border-slate-200'
                                }`}
                              >
                                {tab.badge}
                              </span>
                            )}
                          </div>
                          <span className="text-xs font-bold leading-snug mt-2">
                            {tab.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Role Switcher (L3 Admin preview only) */}
              {canSwitchRole && (
                <div>
                  <h3 className="text-xs font-extrabold text-slate-500 uppercase tracking-wider mb-2.5">
                    사용자 권한 전환 (RBAC)
                  </h3>
                  <div className="grid grid-cols-2 gap-2">
                    {ROLE_OPTIONS.map((opt) => {
                      const isActive = currentRole === opt.role;
                      return (
                        <button
                          type="button"
                          key={opt.role}
                          onClick={() => onRoleChange(opt.role)}
                          className={`p-3 rounded-xl border text-left transition-all flex items-center justify-between min-h-[52px] ${
                            isActive
                              ? opt.role === 'L3_ADMIN'
                                ? 'bg-purple-600 text-white border-purple-600 shadow-sm'
                                : opt.role === 'L2_BANGAN'
                                ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                                : 'bg-brand-600 text-white border-brand-600 shadow-sm'
                              : 'bg-white text-slate-700 border-slate-200'
                          }`}
                        >
                          <div>
                            <div className="text-xs font-extrabold">{opt.label}</div>
                            <div
                              className={`text-[11px] ${
                                isActive ? 'text-white/80' : 'text-slate-400'
                              }`}
                            >
                              {opt.desc}
                            </div>
                          </div>
                          {isActive && <Check className="w-4 h-4 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Quick Actions */}
              <div>
                <h3 className="text-xs font-extrabold text-slate-500 uppercase tracking-wider mb-2.5">
                  빠른 작업 및 도구
                </h3>
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => {
                      onExportExcel();
                      setIsMobileMenuOpen(false);
                    }}
                    className="w-full min-h-[46px] px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center justify-center space-x-2 shadow-sm"
                  >
                    <Download className="w-4 h-4" />
                    <span>{year}년 근무표 엑셀(.xlsx) 다운로드</span>
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onToggleAnonymize();
                      }}
                      className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold border flex items-center justify-center space-x-1.5 ${
                        anonymize
                          ? 'bg-purple-50 text-purple-700 border-purple-200'
                          : 'bg-slate-50 text-slate-700 border-slate-200'
                      }`}
                    >
                      {anonymize ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      <span>{anonymize ? '익명(HP-01)' : '실명 표시 중'}</span>
                    </button>

                    {onOpenDbModal && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsMobileMenuOpen(false);
                          onOpenDbModal();
                        }}
                        className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold border flex items-center justify-center space-x-1.5 ${
                          isDbConnected
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        <Database className="w-4 h-4" />
                        <span>{isDbConnected ? 'DB 연결됨' : 'DB 설정'}</span>
                      </button>
                    )}
                  </div>

                  {currentRole === 'L3_ADMIN' && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        onOpenVersionModal();
                      }}
                      className="w-full min-h-[44px] px-3 py-2 bg-purple-50 text-purple-800 border border-purple-200 rounded-xl text-xs font-bold flex items-center justify-center space-x-1.5"
                    >
                      <Tag className="w-4 h-4" />
                      <span>시스템 버전 v{versionData.version} · 업데이트 내역</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
