import {
  supabase,
  isSupabaseConfigured,
  createEphemeralSupabaseClient,
  UserProfile,
  UserRole,
} from './supabaseClient';
import { wipeSensitiveLocalStorage } from '../utils/privacy';
import { recordRemoteAuditLog } from './dbSyncService';

export interface AuthSessionState {
  isAuthenticated: boolean;
  isApproved: boolean;
  userId: string | null;
  email: string | null;
  profile: UserProfile | null;
  isLoading: boolean;
}

export const INITIAL_AUTH_STATE: AuthSessionState = {
  isAuthenticated: false,
  isApproved: false,
  userId: null,
  email: null,
  profile: null,
  isLoading: isSupabaseConfigured,
};

/**
 * Designated primary L3 Admin metadata (NO password is ever stored in source code!)
 */
export const PRIMARY_ADMIN_META = {
  employeeId: '14196374',
  email: 'sanghyunpark@khnp.co.kr',
  displayName: '박상현',
  slotNo: 5,
} as const;

export const INTERNAL_EMAIL_DOMAIN = 'noemail.radshift.com';

const SAVED_LOGIN_ID_KEY = 'radshift_saved_login_id_v1';
const REMEMBER_ID_KEY = 'radshift_remember_id_v1';
const AUTO_LOGIN_KEY = 'radshift_auto_login_v1';
const SESSION_ALIVE_KEY = 'radshift_session_alive_v1';

export interface LoginPreferences {
  rememberId: boolean;
  savedIdentifier: string;
  autoLogin: boolean;
}

export function loadLoginPreferences(): LoginPreferences {
  try {
    const rememberRaw = localStorage.getItem(REMEMBER_ID_KEY);
    const autoRaw = localStorage.getItem(AUTO_LOGIN_KEY);
    const savedIdentifier = localStorage.getItem(SAVED_LOGIN_ID_KEY) || '';
    return {
      rememberId: rememberRaw === null ? true : rememberRaw === 'true',
      savedIdentifier,
      autoLogin: autoRaw === null ? true : autoRaw === 'true',
    };
  } catch {
    return { rememberId: true, savedIdentifier: '', autoLogin: true };
  }
}

export function saveLoginPreferences(prefs: LoginPreferences): void {
  try {
    localStorage.setItem(REMEMBER_ID_KEY, String(prefs.rememberId));
    localStorage.setItem(AUTO_LOGIN_KEY, String(prefs.autoLogin));
    if (prefs.rememberId && prefs.savedIdentifier.trim()) {
      localStorage.setItem(SAVED_LOGIN_ID_KEY, prefs.savedIdentifier.trim());
    } else {
      localStorage.removeItem(SAVED_LOGIN_ID_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function markBrowserSessionAlive(): void {
  try {
    sessionStorage.setItem(SESSION_ALIVE_KEY, '1');
  } catch {
    // ignore
  }
}

function isBrowserSessionAlive(): boolean {
  try {
    return sessionStorage.getItem(SESSION_ALIVE_KEY) === '1';
  } catch {
    return true;
  }
}

/**
 * Generate a deterministic internal auth email when a user registers without an email address.
 * Enables 사번(ID) + 비밀번호 login seamlessly on Supabase Auth.
 */
export function buildInternalAuthEmail(employeeId: string): string {
  const clean = employeeId.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
  return `emp.${clean || 'user'}@${INTERNAL_EMAIL_DOMAIN}`;
}

export function isInternalAuthEmail(email?: string | null): boolean {
  return Boolean(email && email.toLowerCase().endsWith(`@${INTERNAL_EMAIL_DOMAIN}`));
}

export function formatDisplayEmail(email?: string | null): string {
  if (!email || isInternalAuthEmail(email)) return '미등록';
  return email;
}

function mapProfileRow(row: any): UserProfile {
  return {
    id: row.id,
    email: row.email || '',
    employeeId: row.employee_id || undefined,
    displayName: row.display_name || row.email?.split('@')[0] || '사용자',
    aliasCode: row.alias_code || (row.slot_no ? `HP-0${row.slot_no}` : 'HP-00'),
    phone: row.phone || undefined,
    role: (row.role || 'L1_VIEWER') as UserRole,
    status: (row.status || 'pending') as 'pending' | 'approved' | 'rejected',
    slotNo: row.slot_no ?? undefined,
    telegramUserId: row.telegram_user_id ?? undefined,
    lastLoginAt: row.last_login_at || undefined,
    createdAt: row.created_at || undefined,
    updatedAt: row.updated_at || undefined,
  };
}

/**
 * Resolve either 사번(employee_id) or email to the canonical login email
 */
export async function resolveLoginEmail(identifier: string): Promise<string | null> {
  const clean = identifier.trim();
  if (!clean) return null;
  if (clean.includes('@')) {
    return clean.toLowerCase();
  }

  // Primary designated admin employee ID fallback (works even before RPC migration is applied)
  if (clean === PRIMARY_ADMIN_META.employeeId) {
    return PRIMARY_ADMIN_META.email;
  }

  if (!isSupabaseConfigured) return null;

  try {
    const { data, error } = await supabase.rpc('resolve_login_email', {
      p_identifier: clean,
    });
    if (!error && typeof data === 'string' && data.includes('@')) {
      return data.toLowerCase();
    }
  } catch {
    // ignore RPC fallback errors
  }

  // Fallback for accounts registered with 사번(ID) only (no email entered)
  return buildInternalAuthEmail(clean);
}

/**
 * Load current authenticated Supabase user & their RBAC profile
 */
export async function fetchCurrentAuthSession(): Promise<AuthSessionState> {
  if (!isSupabaseConfigured) {
    return {
      isAuthenticated: false,
      isApproved: false,
      userId: null,
      email: null,
      profile: null,
      isLoading: false,
    };
  }

  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session?.user) {
      return {
        isAuthenticated: false,
        isApproved: false,
        userId: null,
        email: null,
        profile: null,
        isLoading: false,
      };
    }

    // If user explicitly disabled auto-login and opened a brand new browser session, sign out cleanly
    const prefs = loadLoginPreferences();
    if (!prefs.autoLogin && !isBrowserSessionAlive()) {
      await supabase.auth.signOut().catch(() => {});
      return {
        isAuthenticated: false,
        isApproved: false,
        userId: null,
        email: null,
        profile: null,
        isLoading: false,
      };
    }
    markBrowserSessionAlive();

    const user = session.user;
    const { data: profileRow, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    if (error || !profileRow) {
      const lowerEmail = (user.email || '').toLowerCase();
      const isPrimaryAdmin = lowerEmail === PRIMARY_ADMIN_META.email;
      return {
        isAuthenticated: true,
        isApproved: isPrimaryAdmin,
        userId: user.id,
        email: user.email || null,
        profile: {
          id: user.id,
          email: user.email || '',
          employeeId:
            user.user_metadata?.employee_id ||
            (isPrimaryAdmin ? PRIMARY_ADMIN_META.employeeId : undefined),
          displayName:
            user.user_metadata?.display_name ||
            (isPrimaryAdmin ? PRIMARY_ADMIN_META.displayName : user.email?.split('@')[0] || '사용자'),
          aliasCode:
            user.user_metadata?.alias_code || (isPrimaryAdmin ? 'HP-05' : 'HP-00'),
          phone: user.user_metadata?.phone || undefined,
          role: isPrimaryAdmin ? 'L3_ADMIN' : 'L1_VIEWER',
          status: isPrimaryAdmin ? 'approved' : 'pending',
          slotNo: user.user_metadata?.slot_no
            ? Number(user.user_metadata.slot_no)
            : isPrimaryAdmin
            ? PRIMARY_ADMIN_META.slotNo
            : undefined,
        },
        isLoading: false,
      };
    }

    const profile = mapProfileRow(profileRow);
    return {
      isAuthenticated: true,
      isApproved: profile.status === 'approved',
      userId: user.id,
      email: user.email || profile.email,
      profile,
      isLoading: false,
    };
  } catch {
    return {
      isAuthenticated: false,
      isApproved: false,
      userId: null,
      email: null,
      profile: null,
      isLoading: false,
    };
  }
}

/**
 * Sign in via Supabase Auth using either 사번(Employee ID) or Email + Password
 */
export async function signInWithIdentifier(
  identifier: string,
  password: string
): Promise<{ success: boolean; session?: AuthSessionState; error?: string }> {
  if (!isSupabaseConfigured) {
    return { success: false, error: 'Supabase가 설정되지 않았습니다.' };
  }

  const resolvedEmail = await resolveLoginEmail(identifier);
  if (!resolvedEmail) {
    return {
      success: false,
      error: `사번 '${identifier.trim()}'에 매칭되는 등록 계정을 찾을 수 없습니다. 이메일 주소로 로그인하거나 먼저 사용자 등록을 진행해 주세요.`,
    };
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email: resolvedEmail,
    password,
  });

  if (error) {
    return {
      success: false,
      error:
        error.message === 'Invalid login credentials'
          ? '사번(이메일) 또는 비밀번호가 올바르지 않습니다.'
          : error.message === 'Email not confirmed'
          ? '이메일 인증이 완료되지 않았습니다. 받은편지함의 인증 메일을 확인하거나 Supabase Dashboard → Authentication에서 인증 처리해 주세요.'
          : error.message,
    };
  }

  // Mark current browser session active for non-autoLogin sessions
  markBrowserSessionAlive();

  // Record last_login_at (non-blocking)
  if (data.user) {
    supabase
      .from('profiles')
      .update({ last_login_at: new Date().toISOString() })
      .eq('id', data.user.id)
      .then(() => {});
  }

  const nextSession = await fetchCurrentAuthSession();
  return { success: true, session: nextSession };
}

// Backward-compatible alias
export const signInWithEmail = signInWithIdentifier;

/**
 * Self-service User Registration -> auto-creates pending profile (Zero-Trust default)
 */
export async function signUpWithDetails(params: {
  employeeId: string;
  email?: string;
  password: string;
  displayName: string;
  role?: Exclude<UserRole, 'L3_ADMIN'>;
  slotNo?: number | null;
  phone?: string;
}): Promise<{ success: boolean; message: string; error?: string; autoLoggedIn?: boolean }> {
  if (!isSupabaseConfigured) {
    return { success: false, message: '', error: 'Supabase가 설정되지 않았습니다.' };
  }

  const cleanEmpId = params.employeeId.trim();
  const rawEmail = (params.email || '').trim().toLowerCase();
  if (!cleanEmpId && !rawEmail) {
    return { success: false, message: '', error: '사번(ID)을 입력해 주세요.' };
  }
  const cleanEmail = rawEmail || buildInternalAuthEmail(cleanEmpId);
  const cleanName = params.displayName.trim() || cleanEmpId || cleanEmail.split('@')[0];
  const requestedRole: Exclude<UserRole, 'L3_ADMIN'> =
    params.role === 'L2_BANGAN' || params.role === 'L2_HP' || params.role === 'L1_VIEWER'
      ? params.role
      : params.slotNo && params.slotNo >= 1 && params.slotNo <= 9
      ? 'L2_HP'
      : 'L1_VIEWER';
  const slotNo =
    requestedRole === 'L2_BANGAN'
      ? null
      : params.slotNo && params.slotNo >= 1 && params.slotNo <= 9
      ? params.slotNo
      : null;
  const aliasCode = slotNo
    ? `HP-0${slotNo}`
    : requestedRole === 'L2_BANGAN'
    ? 'BANGAN'
    : 'HP-00';
  const isPrimaryAdmin =
    cleanEmail === PRIMARY_ADMIN_META.email || cleanEmpId === PRIMARY_ADMIN_META.employeeId;
  const finalRole: UserRole = isPrimaryAdmin ? 'L3_ADMIN' : requestedRole;

  const { data, error } = await supabase.auth.signUp({
    email: cleanEmail,
    password: params.password,
    options: {
      data: {
        employee_id: cleanEmpId || null,
        display_name: cleanName,
        alias_code: aliasCode,
        requested_role: finalRole,
        slot_no: slotNo,
        phone: params.phone?.trim() || null,
      },
    },
  });

  if (error) {
    return {
      success: false,
      message: '',
      error: error.message.includes('already registered')
        ? '이미 등록된 사번(또는 이메일)입니다. 로그인 탭에서 접속해 주세요.'
        : error.message,
    };
  }

  // Ensure profile row exists with requested role if session was immediately issued
  if (data.user && data.session) {
    await supabase.from('profiles').upsert(
      {
        id: data.user.id,
        email: cleanEmail,
        employee_id: cleanEmpId || null,
        display_name: cleanName,
        alias_code: aliasCode,
        phone: params.phone?.trim() || null,
        slot_no: slotNo ?? (isPrimaryAdmin ? PRIMARY_ADMIN_META.slotNo : null),
        role: finalRole,
        status: isPrimaryAdmin ? 'approved' : 'pending',
      },
      { onConflict: 'id' }
    );
  }

  const roleLabel =
    finalRole === 'L2_BANGAN'
      ? 'L2 방안부'
      : finalRole === 'L2_HP'
      ? 'L2 HP 근무자'
      : finalRole === 'L3_ADMIN'
      ? 'L3 관리자'
      : 'L1 일반 조회';

  return {
    success: true,
    autoLoggedIn: Boolean(data.session),
    message: isPrimaryAdmin
      ? '지정 관리자(L3_ADMIN) 계정이 등록되었습니다. 사번(ID)과 비밀번호로 바로 로그인하세요.'
      : `${roleLabel} 계정으로 등록이 완료되었습니다. 사번(ID)과 비밀번호로 바로 로그인할 수 있으며, L3 관리자 승인 후 권한이 활성화됩니다.`,
  };
}

/**
 * Change currently logged-in user's password
 */
export async function updateOwnPassword(
  newPassword: string
): Promise<{ success: boolean; message: string; error?: string }> {
  if (!isSupabaseConfigured) return { success: false, message: '', error: 'Supabase 미연결' };
  if (newPassword.length < 6) {
    return { success: false, message: '', error: '새 비밀번호는 최소 6자 이상이어야 합니다.' };
  }
  const { error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) return { success: false, message: '', error: error.message };
  return { success: true, message: '비밀번호가 안전하게 변경되었습니다.' };
}

/**
 * Reset password directly without email verification by matching 사번(ID) + 이름(display_name)
 */
export async function resetPasswordByIdAndName(params: {
  identifier: string;
  displayName: string;
  newPassword: string;
}): Promise<{ success: boolean; message: string; error?: string }> {
  if (!isSupabaseConfigured) {
    return { success: false, message: '', error: 'Supabase 미연결 상태입니다.' };
  }

  const cleanId = params.identifier.trim();
  const cleanName = params.displayName.trim();
  if (!cleanId || !cleanName) {
    return { success: false, message: '', error: '사번(ID)과 이름을 모두 입력해 주세요.' };
  }
  if (params.newPassword.length < 6) {
    return { success: false, message: '', error: '새 비밀번호는 최소 6자 이상이어야 합니다.' };
  }

  const { data, error } = await supabase.rpc('reset_password_by_id_and_name', {
    p_identifier: cleanId,
    p_display_name: cleanName,
    p_new_password: params.newPassword,
  });

  if (error) {
    const isMissingRpc =
      error.code === 'PGRST202' ||
      error.message.toLowerCase().includes('could not find the function') ||
      error.message.toLowerCase().includes('does not exist');
    return {
      success: false,
      message: '',
      error: isMissingRpc
        ? 'DB 비밀번호 재설정 함수(reset_password_by_id_and_name)가 아직 설치되지 않았습니다. L3 관리자가 Supabase SQL Editor에서 최신 마이그레이션 SQL을 실행해 주세요.'
        : error.message,
    };
  }

  if (!data || data.success !== true) {
    return {
      success: false,
      message: '',
      error: data?.error || '사번(ID)과 이름이 일치하는 계정을 찾을 수 없습니다.',
    };
  }

  return {
    success: true,
    message: '비밀번호가 성공적으로 변경되었습니다. 새 비밀번호로 바로 로그인해 주세요.',
  };
}

/**
 * Send password reset email to a user
 */
export async function sendPasswordResetEmail(
  emailOrId: string
): Promise<{ success: boolean; message: string; error?: string }> {
  if (!isSupabaseConfigured) return { success: false, message: '', error: 'Supabase 미연결' };
  const email = await resolveLoginEmail(emailOrId);
  if (!email || isInternalAuthEmail(email)) {
    return {
      success: false,
      message: '',
      error: '이메일이 등록되지 않은 계정입니다. L3 관리자에게 비밀번호 재설정을 요청해 주세요.',
    };
  }
  const { error } = await supabase.auth.resetPasswordForEmail(email);
  if (error) return { success: false, message: '', error: error.message };
  return {
    success: true,
    message: `${email} 주소로 비밀번호 재설정 메일을 발송했습니다.`,
  };
}

/**
 * Sign out from Supabase Auth and immediately wipe sensitive local caches (shared-PC defense)
 */
export async function signOutAndWipe(): Promise<void> {
  wipeSensitiveLocalStorage();
  if (isSupabaseConfigured) {
    try {
      await supabase.auth.signOut();
    } catch {
      // ignore sign-out network errors
    }
  }
}

/**
 * L3 Admin: fetch all registered user profiles (for UserManagementAdmin)
 */
export async function fetchAllProfilesForAdmin(): Promise<{
  profiles: UserProfile[];
  error?: string;
}> {
  if (!isSupabaseConfigured) return { profiles: [], error: 'Supabase가 설정되지 않았습니다.' };
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) {
    return { profiles: [], error: error.message };
  }
  return { profiles: (data || []).map(mapProfileRow) };
}

/**
 * L3 Admin: directly create a new user account without overwriting the admin's current session
 */
export async function createUserByAdmin(params: {
  employeeId: string;
  email?: string;
  password: string;
  displayName: string;
  role: UserRole;
  status: 'pending' | 'approved' | 'rejected';
  slotNo?: number | null;
  phone?: string;
}): Promise<{ success: boolean; message: string; error?: string }> {
  if (!isSupabaseConfigured) return { success: false, message: '', error: 'Supabase 미연결' };

  const cleanEmpId = params.employeeId.trim();
  const rawEmail = (params.email || '').trim().toLowerCase();
  if (!cleanEmpId && !rawEmail) {
    return { success: false, message: '', error: '사번(ID)을 입력해 주세요.' };
  }
  const cleanEmail = rawEmail || buildInternalAuthEmail(cleanEmpId);
  const cleanName = params.displayName.trim() || cleanEmpId || cleanEmail.split('@')[0];
  const slotNo =
    params.role === 'L2_BANGAN'
      ? null
      : params.slotNo && params.slotNo >= 1 && params.slotNo <= 9
      ? params.slotNo
      : null;
  const aliasCode = slotNo
    ? `HP-0${slotNo}`
    : params.role === 'L2_BANGAN'
    ? 'BANGAN'
    : 'HP-00';

  // Use ephemeral non-persisting client so the L3 Admin stays signed in
  const ephemeral = createEphemeralSupabaseClient();
  const { data: signUpData, error: signUpError } = await ephemeral.auth.signUp({
    email: cleanEmail,
    password: params.password,
    options: {
      data: {
        employee_id: cleanEmpId || null,
        display_name: cleanName,
        alias_code: aliasCode,
        requested_role: params.role,
        slot_no: slotNo,
        phone: params.phone?.trim() || null,
      },
    },
  });

  if (signUpError) {
    return {
      success: false,
      message: '',
      error: signUpError.message.includes('already registered')
        ? '이미 Supabase Auth에 등록된 이메일입니다.'
        : signUpError.message,
    };
  }

  const newUserId = signUpData.user?.id;
  if (newUserId) {
    // Upsert/update profile with admin-chosen role & status via the admin's authenticated client
    const { error: profErr } = await supabase.from('profiles').upsert(
      {
        id: newUserId,
        email: cleanEmail,
        employee_id: cleanEmpId || null,
        display_name: cleanName,
        alias_code: aliasCode,
        phone: params.phone?.trim() || null,
        role: params.role,
        status: params.status,
        slot_no: slotNo,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' }
    );

    if (profErr) {
      return {
        success: false,
        message: '',
        error: `Auth 계정은 생성되었으나 profiles 저장 실패: ${profErr.message}`,
      };
    }
  }

  await recordRemoteAuditLog(
    'ADMIN_CREATE_USER',
    `관리자가 사용자 [${cleanEmpId || '-'}] ${cleanName} (${cleanEmail}, ${params.role}, ${params.status}) 계정을 등록함`,
    cleanEmail
  );

  return {
    success: true,
    message: `사용자 ${cleanName} (${cleanEmpId || cleanEmail}) 계정이 등록되었습니다.`,
  };
}

/**
 * L3 Admin: update user profile (role, approval status, employeeId, slotNo, displayName, phone)
 */
export async function updateUserProfileAccess(
  profileId: string,
  updates: {
    employeeId?: string | null;
    displayName?: string;
    phone?: string | null;
    role?: UserRole;
    status?: 'pending' | 'approved' | 'rejected';
    slotNo?: number | null;
  }
): Promise<{ success: boolean; error?: string }> {
  if (!isSupabaseConfigured) return { success: false, error: 'Supabase 미연결' };

  const payload: Record<string, any> = { updated_at: new Date().toISOString() };
  if (updates.employeeId !== undefined) payload.employee_id = updates.employeeId?.trim() || null;
  if (updates.displayName !== undefined) payload.display_name = updates.displayName.trim();
  if (updates.phone !== undefined) payload.phone = updates.phone?.trim() || null;
  if (updates.role) payload.role = updates.role;
  if (updates.status) payload.status = updates.status;
  if (updates.slotNo !== undefined) {
    payload.slot_no = updates.slotNo;
    payload.alias_code = updates.slotNo ? `HP-0${updates.slotNo}` : 'HP-00';
  }

  const { error } = await supabase.from('profiles').update(payload).eq('id', profileId);
  if (error) return { success: false, error: error.message };

  await recordRemoteAuditLog(
    'ADMIN_UPDATE_USER',
    `관리자가 사용자(${profileId.slice(0, 8)}) 권한/상태 수정: ${JSON.stringify({
      role: updates.role,
      status: updates.status,
      slotNo: updates.slotNo,
    })}`,
    profileId
  );

  return { success: true };
}

/**
 * L3 Admin: remove a user profile record (revokes all RLS data access immediately)
 */
export async function deleteUserProfileByAdmin(
  profileId: string,
  label: string
): Promise<{ success: boolean; error?: string }> {
  if (!isSupabaseConfigured) return { success: false, error: 'Supabase 미연결' };

  const { error } = await supabase.from('profiles').delete().eq('id', profileId);
  if (error) return { success: false, error: error.message };

  await recordRemoteAuditLog(
    'ADMIN_DELETE_USER',
    `관리자가 사용자 프로필(${label})을 삭제하여 RLS 접근 권한을 회수함`,
    label
  );

  return { success: true };
}
