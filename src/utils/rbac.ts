import { UserRole } from '../services/supabaseClient';

const L1_ALLOWED_TABS = new Set<string>(['matrix', 'annual']);
const L2_ALLOWED_TABS = new Set<string>(['matrix', 'annual', 'dashboard', 'leave']);
const L3_ALLOWED_TABS = new Set<string>([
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
]);

/**
 * Check whether a navigation tab is accessible for the given user role.
 * - L1_VIEWER: 월간 근무표, 연간 근무표
 * - L2_HP / L2_BANGAN: 월간 근무표, 연간 근무표, 오늘/내일 대시보드, 휴가·대근 관리
 * - L3_ADMIN: 전체 메뉴
 */
export function isTabAllowedForRole(tabId: string, role: UserRole): boolean {
  if (role === 'L3_ADMIN') return L3_ALLOWED_TABS.has(tabId);
  if (role === 'L2_HP' || role === 'L2_BANGAN') return L2_ALLOWED_TABS.has(tabId);
  return L1_ALLOWED_TABS.has(tabId);
}
