import rawData from './master2027Data.json';

export interface MasterMemberRow {
  unit: string; // '3', '4', '지원'
  name: string;
  shifts: string[];
  slotNo?: number;
}

export interface MasterMonth {
  month: number;
  days: number[];
  dows: string[];
  members: MasterMemberRow[];
  remark: string;
}

export interface MasterScheduleData {
  title: string;
  subtitle: string;
  months: MasterMonth[];
  comparisonTable: string[][];
  creditTable: string[][];
  timelineTable: string[][];
}

export const master2027Data = rawData as MasterScheduleData;

// Name to anonymized slot code mapping
export const MEMBER_ANONYMIZED_MAP: Record<string, string> = {
  '신욱제': 'HP-08',
  '손정기': 'HP-02',
  '박경욱': 'HP-03',
  '임원택': 'HP-04',
  '박상현': 'HP-05',
  '나상흠': 'HP-05',
  '권재호': 'HP-06',
  '이근현': 'HP-07',
  '송명관': 'HP-09',
  '최창호': 'HP-01',
  '정영철': 'HP-01',
  '이재겸': 'HP-01',
  '방안부지원': '방안부지원',
};

export function getAnonymizedName(name: string, anonymize: boolean): string {
  if (!anonymize) return name;
  return MEMBER_ANONYMIZED_MAP[name] || name;
}

/**
 * Returns exact badge styling matching the official 2027 Excel color scheme:
 * - [주황 3D/4D] 통상Day
 * - [노랑 3D* / 4D*] 평일스왑
 * - [민트 일근] 방안부일근
 * - [파랑 D] 주간/휴일투입
 * - [황갈색 A] 오후
 * - [보라 N/3N] 야간
 * - [연두 X] 대체휴무
 */
export function getExcelBadgeStyle(code: string): string {
  const c = code.trim();
  switch (c) {
    case '3D':
    case '4D':
      return 'bg-orange-200/90 text-orange-950 border-orange-400 font-extrabold shadow-sm';
    case '3D*':
    case '4D*':
      return 'bg-yellow-200 text-yellow-950 border-yellow-500 font-extrabold shadow-sm';
    case '일근':
      return 'bg-emerald-100 text-emerald-950 border-emerald-400 font-extrabold shadow-sm';
    case 'D':
      return 'bg-sky-100 text-sky-900 border-sky-400 font-extrabold';
    case 'A':
      return 'bg-amber-100 text-amber-950 border-amber-400 font-extrabold';
    case 'N':
    case '3N':
      return 'bg-purple-100 text-purple-950 border-purple-400 font-extrabold';
    case 'X':
      return 'bg-slate-100 text-slate-600 border-slate-300 font-semibold';
    case '연차':
    case '대근':
      return 'bg-rose-100 text-rose-900 border-rose-400 font-extrabold';
    case '':
      return 'bg-transparent text-transparent border-transparent';
    default:
      return 'bg-slate-100 text-slate-800 border-slate-300 font-bold';
  }
}
