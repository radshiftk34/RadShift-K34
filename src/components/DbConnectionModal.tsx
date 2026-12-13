import React, { useState, useEffect } from 'react';
import { checkDbConnection, DbStatus } from '../services/dbSyncService';
import migrationSqlText from '../../supabase/migrations/20261210000000_relief_and_dc_strategy.sql?raw';
import {
  Database,
  CheckCircle2,
  AlertTriangle,
  X,
  Copy,
  ExternalLink,
  RefreshCw,
  Server,
  Check,
} from 'lucide-react';

interface DbConnectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRefreshData?: () => void;
}

export const DbConnectionModal: React.FC<DbConnectionModalProps> = ({
  isOpen,
  onClose,
  onRefreshData,
}) => {
  const [status, setStatus] = useState<DbStatus | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [copiedSql, setCopiedSql] = useState<boolean>(false);

  const handleTestConnection = async () => {
    setIsLoading(true);
    const res = await checkDbConnection();
    setStatus(res);
    setIsLoading(false);
  };

  useEffect(() => {
    if (isOpen) {
      handleTestConnection();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleCopySqlGuide = () => {
    navigator.clipboard.writeText(migrationSqlText);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 2500);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="공유 PostgreSQL 데이터베이스 연동 상태"
    >
      <div
        className="bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 max-w-2xl w-full p-5 sm:p-6 space-y-4 sm:space-y-5 max-h-[90dvh] overflow-y-auto safe-bottom"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto sm:hidden" />
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 sm:pb-4 gap-2">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-extrabold text-slate-900 text-sm sm:text-base">
                공유 데이터베이스(Supabase) 연동 상태
              </h3>
              <p className="text-xs text-slate-500">
                발전소 교대근무자 전원 실시간 동기화 및 2-Layer 영구 저장소
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors shrink-0"
            aria-label="닫기"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Current Connection Status Card */}
        <div
          className={`p-5 rounded-2xl border transition-all ${
            status?.isConnected
              ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
              : status?.isConfigured
              ? 'bg-rose-50/70 border-rose-200 text-rose-950'
              : 'bg-amber-50/70 border-amber-200 text-amber-950'
          }`}
        >
          <div className="flex items-start justify-between">
            <div className="flex items-start space-x-3">
              {status?.isConnected ? (
                <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle
                  className={`w-6 h-6 shrink-0 mt-0.5 ${
                    status?.isConfigured ? 'text-rose-600' : 'text-amber-600'
                  }`}
                />
              )}
              <div>
                <h4 className="font-bold text-sm">
                  {status?.isConnected
                    ? '공유 데이터베이스에 정상 연결되었습니다.'
                    : status?.isConfigured
                    ? 'DB 엔드포인트 응답 오류'
                    : '공유 DB 미설정 (현재 로컬 메모리 모드)'}
                </h4>
                <p className="text-xs mt-1 leading-relaxed opacity-90">
                  {status?.message || '연결 상태를 진단 중입니다...'}
                </p>
              </div>
            </div>

            <button
              onClick={handleTestConnection}
              disabled={isLoading}
              className="px-3 py-1.5 bg-white shadow-xs border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-bold flex items-center space-x-1 shrink-0 ml-2"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>연결 재검사</span>
            </button>
          </div>

          {/* Connection Details */}
          <div className="mt-4 pt-3 border-t border-current/10 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            <div>
              <span className="opacity-70 font-medium">연결 호스트: </span>
              <span className="font-mono font-bold truncate block mt-0.5">
                {status?.url || 'VITE_SUPABASE_URL'}
              </span>
            </div>
            <div>
              <span className="opacity-70 font-medium">네트워크 지연시간 (Ping): </span>
              <span className="font-mono font-bold block mt-0.5">
                {status?.pingMs !== undefined ? `${status.pingMs} ms` : '-'}
              </span>
            </div>
          </div>

          {/* Per-Table Schema Diagnostics */}
          {status?.schemaChecks && status.schemaChecks.length > 0 && (
            <div className="mt-3 pt-3 border-t border-current/10 space-y-1.5">
              <div className="text-[11px] font-extrabold opacity-80">
                테이블 스키마 진단 ({status.needsMigration ? '신규 마이그레이션 SQL 실행 필요' : '전체 정상'})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                {status.schemaChecks.map((sc) => (
                  <div
                    key={sc.table}
                    className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between ${
                      sc.exists
                        ? sc.rlsProtected
                          ? 'bg-indigo-50/80 border-indigo-200 text-indigo-900'
                          : 'bg-white/80 border-emerald-200 text-emerald-900'
                        : 'bg-rose-100/80 border-rose-300 text-rose-900 font-bold'
                    }`}
                  >
                    <span className="truncate">{sc.label}</span>
                    <span className="font-mono shrink-0 ml-2">
                      {sc.exists
                        ? sc.rlsProtected
                          ? '🔒 RLS 잠금'
                          : sc.rowCount !== undefined
                          ? `OK (${sc.rowCount})`
                          : 'OK'
                        : '미생성'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 4-Step Setup Guide */}
        <div className="space-y-3">
          <h4 className="font-extrabold text-slate-800 text-xs flex items-center space-x-1.5">
            <Server className="w-4 h-4 text-brand-600" />
            <span>공유 데이터베이스(Supabase) 3분 연동 4단계 가이드</span>
          </h4>

          <div className="space-y-2.5 text-xs">
            {/* Step 1 */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-start space-x-3">
              <span className="w-5 h-5 rounded-full bg-brand-600 text-white font-black text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                1
              </span>
              <div className="flex-1">
                <span className="font-bold text-slate-900">Supabase 무료 계정 생성 및 프로젝트 생성</span>
                <p className="text-slate-500 mt-0.5">
                  <a
                    href="https://supabase.com"
                    target="_blank"
                    rel="noreferrer"
                    className="text-brand-600 font-bold underline inline-flex items-center space-x-1"
                  >
                    <span>https://supabase.com</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>{' '}
                  접속 후 무료 프로젝트 생성 (Region: Seoul ap-northeast-2 선택)
                </p>
              </div>
            </div>

            {/* Step 2 */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-start space-x-3">
              <span className="w-5 h-5 rounded-full bg-brand-600 text-white font-black text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                2
              </span>
              <div className="flex-1">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-bold text-slate-900">
                    DB 스키마 생성 / 신규 마이그레이션 SQL 실행
                  </span>
                  <button
                    type="button"
                    onClick={handleCopySqlGuide}
                    className="px-2.5 py-1 bg-white hover:bg-slate-100 text-brand-700 border border-brand-200 rounded-lg text-[10px] font-bold flex items-center space-x-1 shadow-xs"
                  >
                    {copiedSql ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedSql ? '마이그레이션 SQL 복사됨!' : '신규 마이그레이션 SQL 복사'}</span>
                  </button>
                </div>
                <p className="text-slate-500 mt-0.5">
                  • <strong>기존 DB 업데이트</strong>: 위 버튼으로 복사한{' '}
                  <code className="bg-slate-200 px-1 py-0.5 rounded font-mono text-[11px] text-purple-700">
                    supabase/migrations/20261210000000_relief_and_dc_strategy.sql
                  </code>{' '}
                  을 SQL Editor에 붙여넣고 [Run] 실행 (기존 데이터 100% 유지)<br />
                  • <strong>신규 DB 최초 생성</strong>:{' '}
                  <code className="bg-slate-200 px-1 py-0.5 rounded font-mono text-[11px] text-purple-700">
                    supabase/complete_setup.sql
                  </code>{' '}
                  전체 실행
                </p>
              </div>
            </div>

            {/* Step 3 */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-start space-x-3">
              <span className="w-5 h-5 rounded-full bg-brand-600 text-white font-black text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                3
              </span>
              <div className="flex-1">
                <span className="font-bold text-slate-900">API 키 복사 및 .env 파일 생성</span>
                <p className="text-slate-500 mt-0.5">
                  Supabase 좌측 하단 <strong className="text-slate-700">[Project Settings] → [API]</strong>에서{' '}
                  <span className="font-mono text-brand-700">Project URL</span> 및{' '}
                  <span className="font-mono text-brand-700">anon public key</span>를 복사하여 프로젝트 루트의{' '}
                  <code className="bg-slate-200 px-1 py-0.5 rounded font-mono text-[11px]">.env</code> 파일에 입력
                </p>
              </div>
            </div>

            {/* Step 4 */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-start space-x-3">
              <span className="w-5 h-5 rounded-full bg-brand-600 text-white font-black text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                4
              </span>
              <div className="flex-1">
                <span className="font-bold text-slate-900">start.bat 재실행 후 완료</span>
                <p className="text-slate-500 mt-0.5">
                  로컬 서비스를 재실행하면 본 창에 <span className="font-bold text-emerald-600">'정상 연결됨'</span> 초록색 불이 켜지며 모든 기기에서 데이터가 실시간 연동됩니다.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-slate-400">
            * GitHub 공개 저장소 배포 시 비밀번호/실명 노출 없이 안전하게 보호됩니다.
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            {onRefreshData && status?.isConnected && (
              <button
                type="button"
                onClick={() => {
                  onRefreshData();
                  onClose();
                }}
                className="min-h-[42px] sm:min-h-0 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs shadow-sm"
              >
                DB 데이터 불러오기
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] sm:min-h-0 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs"
            >
              닫기
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
