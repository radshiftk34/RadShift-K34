import React, { useState, useRef } from 'react';
import {
  Upload,
  CheckCircle2,
  AlertTriangle,
  Database,
  Trash2,
  Download,
  ShieldCheck,
  FileJson,
  Sparkles,
  Lock,
  LogIn,
} from 'lucide-react';
import { WorkRecord } from '../engine/reliefEngine';
import {
  parseAndValidateWorkRecordsJson,
  upsertWorkRecordsBatch,
  saveLocalWorkRecords,
  exportWorkRecordsToJson,
  WorkRecordsImportPreview,
} from '../services/workRecordsService';
import { isSupabaseConfigured } from '../services/supabaseClient';
import { AuthSessionState } from '../services/authService';

interface AdminSeedImporterProps {
  workRecords: WorkRecord[];
  onWorkRecordsChange: (records: WorkRecord[]) => void;
  isAdmin: boolean;
  authSession?: AuthSessionState;
  onOpenAuthModal?: () => void;
}

export const AdminSeedImporter: React.FC<AdminSeedImporterProps> = ({
  workRecords,
  onWorkRecordsChange,
  isAdmin,
  authSession,
  onOpenAuthModal,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<WorkRecordsImportPreview | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [pseudonymizeNames, setPseudonymizeNames] = useState<boolean>(true);
  const [generalizeSensitiveLeaves, setGeneralizeSensitiveLeaves] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const isRemoteAdminAuthenticated = Boolean(
    authSession?.isAuthenticated &&
      authSession?.isApproved &&
      authSession?.profile?.role === 'L3_ADMIN'
  );

  const handleFile = async (file: File) => {
    setStatusMsg(null);
    if (!file.name.toLowerCase().endsWith('.json')) {
      setPreview({
        isValid: false,
        error: 'JSON 파일(.json)만 업로드할 수 있습니다.',
        sourceLabel: file.name,
        totalRecords: 0,
        totalLeaves: 0,
        totalReliefs: 0,
        octToDec2026Count: 0,
        leavesBySubType: {},
        reliefsByShift: { N: 0, D: 0, A: 0 },
        sameUnitMatchRatePct: 0,
        records: [],
      });
      return;
    }

    const text = await file.text();
    const parsed = parseAndValidateWorkRecordsJson(text);
    setPreview(parsed);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  };

  const handleConfirmImport = async () => {
    if (!preview || !preview.isValid) return;
    setIsImporting(true);
    const res = await upsertWorkRecordsBatch(preview.records, {
      pseudonymizeNames,
      generalizeSensitiveLeaves,
    });
    setIsImporting(false);

    onWorkRecordsChange(res.sanitizedRecords);
    setPreview(null);
    setStatusMsg({
      type: res.remoteSaved || !isSupabaseConfigured ? 'success' : 'error',
      text: res.message,
    });
  };

  const handleClearRecords = () => {
    if (!window.confirm('로컬에 적재된 휴가·대근 이력 데이터를 모두 초기화하시겠습니까?')) return;
    saveLocalWorkRecords([]);
    onWorkRecordsChange([]);
    setPreview(null);
    setStatusMsg({
      type: 'success',
      text: '로컬 근태 이력 데이터가 초기화되었습니다.',
    });
  };

  const leaves2026 = workRecords.filter((r) => r.date.startsWith('2026-') && r.record_type === 'LEAVE').length;
  const reliefs2026 = workRecords.filter((r) => r.date.startsWith('2026-') && r.record_type === 'RELIEF').length;
  const q4CarryOver = workRecords.filter((r) => r.date >= '2026-10-01' && r.date <= '2026-12-31').length;

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex items-start sm:items-center space-x-2.5">
          <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center shrink-0">
            <FileJson className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="text-sm font-extrabold text-slate-900">
                2026년 휴가·대근 실데이터(JSON) 일괄 임포트
              </h3>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-200">
                Zero-Trust RLS · 비식별화 지원
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              GitHub Public 저장소에 실명 근태 데이터를 커밋하지 않고, 승인된 L3 관리자 화면에서 익명코드(HP-01~09)로 비식별화해 안전하게 적재합니다.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {workRecords.length > 0 && (
            <>
              <button
                type="button"
                onClick={() =>
                  exportWorkRecordsToJson(workRecords, {
                    pseudonymize: true,
                    generalizeSensitive: true,
                  })
                }
                className="min-h-[38px] sm:min-h-0 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold flex items-center space-x-1"
                title="실명과 민감 휴가 사유를 제거한 안전한 익명 백업 파일(.private.json)을 저장합니다"
              >
                <Download className="w-3.5 h-3.5" />
                <span>익명 백업(.json)</span>
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={handleClearRecords}
                  className="min-h-[38px] sm:min-h-0 px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold flex items-center space-x-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>초기화</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Zero-Trust Auth Banner for Remote DB */}
      {isSupabaseConfigured && isAdmin && !isRemoteAdminAuthenticated && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-900">
          <div className="flex items-start space-x-2">
            <Lock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-extrabold">원격 DB 적재 보호 중 (비로그인 상태): </span>
              <span>
                현재 업로드하면 브라우저 로컬에만 반영됩니다. 원격 Supabase DB(RLS)에 영구 적재하려면 승인된 <strong>L3 관리자 계정</strong>으로 로그인하세요.
              </span>
            </div>
          </div>
          {onOpenAuthModal && (
            <button
              type="button"
              onClick={onOpenAuthModal}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs flex items-center space-x-1 shrink-0 self-start sm:self-center"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>L3 로그인</span>
            </button>
          )}
        </div>
      )}

      {/* Current Loaded Status Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
          <span className="text-[10px] font-bold text-slate-400 block">현재 적재 총 건수</span>
          <span className="text-base font-black text-slate-900 mt-0.5 block">{workRecords.length}건</span>
        </div>
        <div className="p-3 rounded-xl bg-rose-50/70 border border-rose-200">
          <span className="text-[10px] font-bold text-rose-600 block">2026년 휴가 이력</span>
          <span className="text-base font-black text-rose-900 mt-0.5 block">{leaves2026}건</span>
        </div>
        <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200">
          <span className="text-[10px] font-bold text-indigo-600 block">2026년 대근 이력</span>
          <span className="text-base font-black text-indigo-900 mt-0.5 block">{reliefs2026}건</span>
        </div>
        <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
          <span className="text-[10px] font-bold text-emerald-700 block">2027 1분기 90일 연계(10~12월)</span>
          <span className="text-base font-black text-emerald-900 mt-0.5 block">{q4CarryOver}건</span>
        </div>
      </div>

      {/* Status Banner */}
      {statusMsg && (
        <div
          className={`p-3 rounded-xl border text-xs font-bold flex items-center space-x-2 ${
            statusMsg.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          {statusMsg.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          )}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* Drag-and-Drop Zone (Admin Only) */}
      {isAdmin ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`p-5 rounded-2xl border-2 border-dashed text-center cursor-pointer transition-all space-y-2 ${
            isDragging
              ? 'border-indigo-500 bg-indigo-50/70'
              : 'border-slate-300 bg-slate-50/60 hover:border-indigo-400 hover:bg-indigo-50/30'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleFile(file);
              e.target.value = '';
            }}
          />
          <div className="w-10 h-10 rounded-full bg-indigo-100 text-indigo-600 flex items-center justify-center mx-auto">
            <Upload className="w-5 h-5" />
          </div>
          <div className="text-xs font-extrabold text-slate-800">
            `RadShift_K34_2026_Leave_Relief_Data.json` 파일을 여기에 드래그하거나 탭하여 선택
          </div>
          <p className="text-[11px] text-slate-500">
            파일 스키마 검증 후 실명을 HP-01~09 코드로 자동 비식별화하여 안전하게 Upsert 합니다.
          </p>
        </div>
      ) : (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 font-semibold flex items-center space-x-2">
          <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0" />
          <span>데이터 일괄 임포트는 L3 관리자 권한에서만 실행할 수 있습니다.</span>
        </div>
      )}

      {/* Pre-Import Validation Preview + Privacy Controls */}
      {preview && (
        <div
          className={`p-4 rounded-2xl border space-y-3 text-xs ${
            preview.isValid
              ? 'bg-indigo-50/60 border-indigo-200'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {!preview.isValid ? (
            <div className="flex items-center space-x-2 font-bold">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>검증 실패: {preview.error}</span>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center space-x-2 font-extrabold text-indigo-950">
                  <Sparkles className="w-4 h-4 text-indigo-600" />
                  <span>사전 검증 통과 — {preview.sourceLabel}</span>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-black text-[11px]">
                  총 {preview.totalRecords}건 (휴가 {preview.totalLeaves} · 대근 {preview.totalReliefs})
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
                <div className="p-2.5 rounded-xl bg-white border border-indigo-100 space-y-1">
                  <div className="font-extrabold text-slate-700">휴가 유형별 분포</div>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(preview.leavesBySubType).map(([k, v]) => (
                      <span
                        key={k}
                        className="px-2 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200 font-bold"
                      >
                        {k} {v}건
                      </span>
                    ))}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-white border border-indigo-100 space-y-1">
                  <div className="font-extrabold text-slate-700">대근 직종별 분포 & 동일호기 매칭</div>
                  <div className="flex flex-wrap gap-1.5">
                    <span className="px-2 py-0.5 rounded bg-sky-50 text-sky-800 border border-sky-200 font-bold">
                      D 대근 {preview.reliefsByShift.D}건
                    </span>
                    <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-bold">
                      A 대근 {preview.reliefsByShift.A}건
                    </span>
                    <span className="px-2 py-0.5 rounded bg-purple-50 text-purple-800 border border-purple-200 font-bold">
                      N 대근 {preview.reliefsByShift.N}건
                    </span>
                    <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold">
                      동일호기 {preview.sameUnitMatchRatePct}%
                    </span>
                  </div>
                </div>
              </div>

              {/* Privacy-First Upload Options */}
              <div className="p-3 rounded-xl bg-emerald-50/80 border border-emerald-200 space-y-2 text-[11px]">
                <div className="font-extrabold text-emerald-900 flex items-center space-x-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  <span>개인정보 비식별화 적재 옵션 (권장 기본값 적용)</span>
                </div>
                <label className="flex items-start space-x-2 cursor-pointer text-emerald-950">
                  <input
                    type="checkbox"
                    checked={pseudonymizeNames}
                    onChange={(e) => setPseudonymizeNames(e.target.checked)}
                    className="mt-0.5 rounded border-emerald-400 text-emerald-600"
                  />
                  <span>
                    <strong>실명 제거 → 슬롯 익명코드(HP-01~HP-09)로 DB 적재</strong> (대근 알고리즘은 슬롯 번호로 100% 동일하게 동작하며, 승인된 화면에서만 필요 시 이름 매핑)
                  </span>
                </label>
                <label className="flex items-start space-x-2 cursor-pointer text-emerald-950">
                  <input
                    type="checkbox"
                    checked={generalizeSensitiveLeaves}
                    onChange={(e) => setGeneralizeSensitiveLeaves(e.target.checked)}
                    className="mt-0.5 rounded border-emerald-400 text-emerald-600"
                  />
                  <span>
                    <strong>민감 휴가 사유(질병휴가·돌봄휴가·경조) → &apos;휴가(비공개)&apos;로 일반화 저장</strong> (체크 해제 시에도 타인 화면에서는 자동 마스킹됨)
                  </span>
                </label>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-indigo-200/70">
                <span className="text-[11px] text-indigo-900 font-semibold">
                  2026년 10~12월 {preview.octToDec2026Count}건이 2027년 1~3월 90일 롤링 근로시간에 자동 연계됩니다.
                </span>
                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={() => setPreview(null)}
                    className="min-h-[40px] sm:min-h-0 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-600 font-bold"
                  >
                    취소
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmImport}
                    disabled={isImporting}
                    className="min-h-[40px] sm:min-h-0 px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold flex items-center space-x-1.5 shadow-sm disabled:opacity-50"
                  >
                    <Database className="w-3.5 h-3.5" />
                    <span>
                      {isImporting
                        ? '적재 중...'
                        : isRemoteAdminAuthenticated
                        ? '비식별화 후 Supabase RLS DB 적재'
                        : '로컬 원장에 안전 적재'}
                    </span>
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
