-- ==============================================================================
-- RadShift_K34 Zero-Trust Privacy, User Management & v1.6 Incremental Migration
-- [기능 및 보안 정책]
-- 1) profiles 확장: employee_id(사번), phone, last_login_at 추가
--    - resolve_login_email(identifier): 사번(ID) 또는 이메일 로그인 지원 RPC
--    - on_auth_user_created 트리거: 신규 가입 시 기본 status='pending' 등록
--      (단, 지정 관리자 사번 14196374 / sanghyunpark@khnp.co.kr 은 L3_ADMIN 자동 승인)
-- 2) work_records_history / leave_relief_requests: 비로그인(anon) 접근 완전 차단,
--    승인된 인증 사용자(profiles.status='approved')만 열람, L3_ADMIN만 일괄 관리
--    (L2_HP는 본인 슬롯의 PENDING 신청만 INSERT 허용)
-- 3) user_dc_strategy_profiles / user_dc_planned_actions:
--    오직 본인(auth.uid() = user_id)만 열람·수정 가능 (L3 관리자 포함 타인 완전 차단)
-- [실행 방법] Supabase 대시보드 -> SQL Editor -> New query -> 전체 붙여넣기 -> Run
-- ==============================================================================

create extension if not exists "uuid-ossp";
create extension if not exists pgcrypto with schema extensions;

-- 0. profiles 사용자 관리 컬럼 보강 (사번, 연락처, 최근 로그인) 및 role CHECK 제약 보장
alter table public.profiles add column if not exists employee_id text;
alter table public.profiles add column if not exists phone text;
alter table public.profiles add column if not exists last_login_at timestamptz;
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('L1_VIEWER', 'L2_HP', 'L2_BANGAN', 'L3_ADMIN'));

create unique index if not exists uq_profiles_employee_id
  on public.profiles (employee_id)
  where employee_id is not null and employee_id <> '';

-- 보안 헬퍼 함수 (RLS 무한 재귀 방지를 위해 security definer 사용)
create or replace function public.is_approved_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and status = 'approved'
  );
$$;

create or replace function public.is_approved_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and status = 'approved' and role = 'L3_ADMIN'
  );
$$;

create or replace function public.current_user_slot_no()
returns int
language sql
stable
security definer
set search_path = public
as $$
  select slot_no from public.profiles
  where id = auth.uid() and status = 'approved'
  limit 1;
$$;

-- 사번(ID) 또는 이메일로 로그인용 이메일 안전 조회 RPC (비밀번호 검증은 Supabase Auth 수행)
create or replace function public.resolve_login_email(p_identifier text)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_clean text := trim(coalesce(p_identifier, ''));
  v_email text;
begin
  if v_clean = '' then
    return null;
  end if;

  if position('@' in v_clean) > 0 then
    return lower(v_clean);
  end if;

  select email into v_email
  from public.profiles
  where employee_id = v_clean
  limit 1;

  return v_email;
end;
$$;

grant execute on function public.resolve_login_email(text) to anon, authenticated;

-- 이메일 인증 없이 사번(ID) + 이름 일치 확인 후 즉시 비밀번호 재설정 RPC
create or replace function public.reset_password_by_id_and_name(
  p_identifier text,
  p_display_name text,
  p_new_password text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_id text := lower(trim(coalesce(p_identifier, '')));
  v_name text := lower(trim(coalesce(p_display_name, '')));
  v_user_id uuid;
  v_status text;
begin
  if v_id = '' or v_name = '' then
    return jsonb_build_object('success', false, 'error', '사번(ID)과 이름을 모두 입력해 주세요.');
  end if;

  if length(coalesce(p_new_password, '')) < 6 then
    return jsonb_build_object('success', false, 'error', '새 비밀번호는 최소 6자 이상이어야 합니다.');
  end if;

  select p.id, p.status
  into v_user_id, v_status
  from public.profiles p
  where (
    lower(coalesce(p.employee_id, '')) = v_id
    or lower(coalesce(p.email, '')) = v_id
  )
  and lower(trim(coalesce(p.display_name, ''))) = v_name
  limit 1;

  if v_user_id is null then
    return jsonb_build_object('success', false, 'error', '입력하신 사번(ID)과 이름이 일치하는 등록 계정을 찾을 수 없습니다.');
  end if;

  if v_status = 'rejected' then
    return jsonb_build_object('success', false, 'error', '접근이 차단된 계정입니다. L3 관리자에게 문의해 주세요.');
  end if;

  update auth.users
  set
    encrypted_password = extensions.crypt(p_new_password, extensions.gen_salt('bf')),
    email_confirmed_at = coalesce(email_confirmed_at, now()),
    updated_at = now()
  where id = v_user_id;

  return jsonb_build_object('success', true);
end;
$$;

grant execute on function public.reset_password_by_id_and_name(text, text, text) to anon, authenticated;

-- 신규 Supabase Auth 가입 시 자동으로 profiles에 등록
-- (지정 최고관리자 sanghyunpark@khnp.co.kr / 사번 14196374 는 L3_ADMIN 자동 승인, 그 외 pending)
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(coalesce(new.email, ''));
  v_emp_id text := nullif(trim(coalesce(new.raw_user_meta_data->>'employee_id', '')), '');
  v_slot_no int := nullif(trim(coalesce(new.raw_user_meta_data->>'slot_no', '')), '')::int;
  v_req_role text := nullif(trim(coalesce(new.raw_user_meta_data->>'requested_role', '')), '');
  v_is_bootstrap_admin boolean := (v_email = 'sanghyunpark@khnp.co.kr' or v_emp_id = '14196374');
  v_role text := case
    when v_is_bootstrap_admin then 'L3_ADMIN'
    when v_req_role in ('L1_VIEWER', 'L2_HP', 'L2_BANGAN') then v_req_role
    when v_slot_no is not null then 'L2_HP'
    else 'L1_VIEWER'
  end;
begin
  insert into public.profiles (
    id, email, employee_id, display_name, alias_code, phone, role, status, slot_no
  )
  values (
    new.id,
    v_email,
    coalesce(v_emp_id, case when v_is_bootstrap_admin then '14196374' else null end),
    coalesce(
      nullif(trim(coalesce(new.raw_user_meta_data->>'display_name', '')), ''),
      case when v_is_bootstrap_admin then '박상현' else split_part(v_email, '@', 1) end
    ),
    coalesce(
      nullif(trim(coalesce(new.raw_user_meta_data->>'alias_code', '')), ''),
      case
        when v_slot_no is not null then 'HP-' || lpad(v_slot_no::text, 2, '0')
        when v_role = 'L2_BANGAN' then 'BANGAN'
        when v_is_bootstrap_admin then 'HP-05'
        else 'HP-00'
      end
    ),
    nullif(trim(coalesce(new.raw_user_meta_data->>'phone', '')), ''),
    v_role,
    case when v_is_bootstrap_admin then 'approved' else 'pending' end,
    case when v_role = 'L2_BANGAN' then null else coalesce(v_slot_no, case when v_is_bootstrap_admin then 5 else null end) end
  )
  on conflict (id) do update
  set
    email = excluded.email,
    employee_id = coalesce(public.profiles.employee_id, excluded.employee_id),
    updated_at = now();

  -- 이메일 인증 과정 생략: 신규 가입 계정 즉시 인증 완료 처리
  update auth.users
  set email_confirmed_at = coalesce(email_confirmed_at, now())
  where id = new.id and email_confirmed_at is null;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- 기존 auth.users 중 지정 관리자(sanghyunpark@khnp.co.kr) 이메일 인증 확정(사내 방화벽 대비) 및 L3_ADMIN 프로필 자동 승격
update auth.users
set email_confirmed_at = coalesce(email_confirmed_at, now())
where lower(email) = 'sanghyunpark@khnp.co.kr' and email_confirmed_at is null;

insert into public.profiles (id, email, employee_id, display_name, alias_code, role, status, slot_no)
select
  u.id,
  lower(u.email),
  '14196374',
  coalesce(nullif(u.raw_user_meta_data->>'display_name', ''), '박상현'),
  'HP-05',
  'L3_ADMIN',
  'approved',
  5
from auth.users u
where lower(u.email) = 'sanghyunpark@khnp.co.kr'
on conflict (id) do update
set
  employee_id = '14196374',
  display_name = coalesce(nullif(public.profiles.display_name, ''), '박상현'),
  alias_code = 'HP-05',
  role = 'L3_ADMIN',
  status = 'approved',
  slot_no = 5,
  updated_at = now();

-- Slot 5 (박상현) 이메일 최신화
update public.rotation_slots
set email = 'sanghyunpark@khnp.co.kr', updated_at = now()
where slot_no = 5 and member_name = '박상현';

-- 1. work_records_history (2026 WTMS710 실데이터 및 확정 휴가·대근 원장 테이블)
create table if not exists public.work_records_history (
  id uuid primary key default uuid_generate_v4(),
  external_id text,
  record_date date not null,
  slot_no int not null check (slot_no between 1 and 9),
  worker_name text not null,
  record_type text not null check (record_type in ('LEAVE', 'RELIEF')),
  sub_type text not null default '연차휴가',
  relief_shift text check (relief_shift is null or relief_shift in ('N', 'D', 'A')),
  relief_shift_key text not null default '',
  time_range text,
  own_scheduled_shift text not null default 'X',
  unit_no int not null check (unit_no in (3, 4)),
  cycle_phase int,
  matched_counterpart text,
  same_unit_match boolean,
  comp_type text not null default 'OT_PAY' check (comp_type in ('OT_PAY', 'SWAP_CREDIT')),
  status text not null default 'APPROVED' check (status in ('APPROVED', 'PENDING', 'CANCELLED')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.work_records_history add column if not exists external_id text;
alter table public.work_records_history add column if not exists relief_shift_key text not null default '';
alter table public.work_records_history add column if not exists cycle_phase int;
alter table public.work_records_history add column if not exists same_unit_match boolean;
alter table public.work_records_history add column if not exists comp_type text not null default 'OT_PAY';
alter table public.work_records_history add column if not exists status text not null default 'APPROVED';

update public.work_records_history
set relief_shift_key = coalesce(relief_shift, '')
where relief_shift_key = '' and relief_shift is not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'uq_work_records_history_key'
  ) then
    alter table public.work_records_history
      add constraint uq_work_records_history_key
      unique (record_date, slot_no, record_type, relief_shift_key);
  end if;
end $$;

create index if not exists idx_work_records_history_date
  on public.work_records_history (record_date);

create index if not exists idx_work_records_history_slot_date
  on public.work_records_history (slot_no, record_date);

-- 2. leave_relief_requests 컬럼 확장 (알고리즘 추천 스냅샷 및 48h/7d/90d 지표)
alter table public.leave_relief_requests
  add column if not exists recommended_candidates_json jsonb,
  add column if not exists constraint_tier text check (constraint_tier is null or constraint_tier in ('SAFE_52H', 'FLEX_56H', 'CAUTION_64H')),
  add column if not exists hours_7d_after int,
  add column if not exists hours_90d_after int,
  add column if not exists shifts_48h_after int;

-- 3. user_dc_strategy_profiles (개인 전용 DB->DC 전환 파라미터 — 본인만 접근 가능)
create table if not exists public.user_dc_strategy_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  target_conversion_quarter text not null default '2027-Q2' check (target_conversion_quarter in ('2027-Q1', '2027-Q2', '2027-Q3', '2027-Q4')),
  slot_no int not null default 5 check (slot_no between 1 and 9),
  base_wage_monthly numeric not null default 0,
  hourly_ordinary_wage numeric not null default 0,
  base_avg_salary_a numeric not null default 0,
  base_avg_bonus_b jsonb not null default '{}'::jsonb,
  payout_rate_e jsonb not null default '{}'::jsonb,
  dc_quarterly_base jsonb not null default '{}'::jsonb,
  eval_grade_scenario text not null default 'B_DROP' check (eval_grade_scenario in ('A_KEEP', 'B_DROP')),
  expected_dc_return_rate numeric not null default 0.06,
  target_monthly_relief numeric not null default 2.5,
  min_relief_gap_days int not null default 6,
  updated_at timestamptz not null default now()
);

-- 4. user_dc_planned_actions (개인 시뮬레이션 대근·휴가 계획표 — 본인만 접근 가능)
create table if not exists public.user_dc_planned_actions (
  id uuid primary key default uuid_generate_v4(),
  user_id uuid not null references auth.users(id) on delete cascade,
  action_date date not null,
  action_type text not null check (action_type in ('PLANNED_RELIEF', 'PLANNED_LEAVE')),
  relief_shift text check (relief_shift is null or relief_shift in ('N', 'D', 'A')),
  comp_mode text not null default 'OT_PAY' check (comp_mode in ('OT_PAY', 'SWAP_CREDIT')),
  is_completed boolean not null default false,
  memo text,
  created_at timestamptz not null default now(),
  unique (user_id, action_date, action_type)
);

-- ==============================================================================
-- 5. Zero-Trust 권한 부여 및 엄격한 RLS 정책 (민감 테이블 anon 접근 완전 차단!)
-- ==============================================================================
grant usage on schema public to anon, authenticated;

-- 민감 개인정보 테이블에서 anon 권한 완전 회수 (비로그인 조회/쓰기 원천 차단)
revoke all on public.profiles from anon;
revoke all on public.work_records_history from anon;
revoke all on public.leave_relief_requests from anon;
revoke all on public.user_dc_strategy_profiles from anon;
revoke all on public.user_dc_planned_actions from anon;

-- 로그인(authenticated) 역할에만 최소 필요 권한 부여 (실제 접근은 아래 RLS가 강제)
grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.work_records_history to authenticated;
grant select, insert, update, delete on public.leave_relief_requests to authenticated;
grant select, insert, update, delete on public.user_dc_strategy_profiles to authenticated;
grant select, insert, update, delete on public.user_dc_planned_actions to authenticated;

alter table public.profiles enable row level security;
alter table public.work_records_history enable row level security;
alter table public.leave_relief_requests enable row level security;
alter table public.user_dc_strategy_profiles enable row level security;
alter table public.user_dc_planned_actions enable row level security;

-- [profiles] 본인 프로필 조회·수정 및 L3 관리자 전체 관리(조회/수정/삭제)
drop policy if exists "Allow read profiles" on public.profiles;
drop policy if exists "Self read own profile" on public.profiles;
drop policy if exists "Self insert own profile" on public.profiles;
drop policy if exists "Self update own profile" on public.profiles;
drop policy if exists "Admin manage profiles" on public.profiles;
drop policy if exists "Admin delete profiles" on public.profiles;

create policy "Self read own profile"
  on public.profiles for select
  to authenticated
  using (id = auth.uid() or public.is_approved_admin());

create policy "Self insert own profile"
  on public.profiles for insert
  to authenticated
  with check (id = auth.uid() or public.is_approved_admin());

create policy "Self update own profile"
  on public.profiles for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

create policy "Admin manage profiles"
  on public.profiles for update
  to authenticated
  using (public.is_approved_admin())
  with check (public.is_approved_admin());

create policy "Admin delete profiles"
  on public.profiles for delete
  to authenticated
  using (public.is_approved_admin());

-- [work_records_history] 승인된 인증 사용자만 SELECT / L3_ADMIN 전체 관리 / L2_HP 본인 신청만 INSERT
drop policy if exists "Approved users read work_records_history" on public.work_records_history;
drop policy if exists "Admin manage work_records_history" on public.work_records_history;
drop policy if exists "L2 HP insert own pending work_records_history" on public.work_records_history;

create policy "Approved users read work_records_history"
  on public.work_records_history for select
  to authenticated
  using (public.is_approved_user());

create policy "Admin manage work_records_history"
  on public.work_records_history for all
  to authenticated
  using (public.is_approved_admin())
  with check (public.is_approved_admin());

create policy "L2 HP insert own pending work_records_history"
  on public.work_records_history for insert
  to authenticated
  with check (
    public.is_approved_user()
    and status = 'PENDING'
    and slot_no = public.current_user_slot_no()
  );

-- [leave_relief_requests] 비로그인 차단, 승인된 인증 사용자만 열람/신청, 관리자 승인
drop policy if exists "Allow read leave_relief_requests" on public.leave_relief_requests;
drop policy if exists "Allow write leave_relief_requests" on public.leave_relief_requests;
drop policy if exists "Approved users read leave_relief_requests" on public.leave_relief_requests;
drop policy if exists "Approved users insert leave_relief_requests" on public.leave_relief_requests;
drop policy if exists "Admin manage leave_relief_requests" on public.leave_relief_requests;

create policy "Approved users read leave_relief_requests"
  on public.leave_relief_requests for select
  to authenticated
  using (public.is_approved_user());

create policy "Approved users insert leave_relief_requests"
  on public.leave_relief_requests for insert
  to authenticated
  with check (public.is_approved_user());

create policy "Admin manage leave_relief_requests"
  on public.leave_relief_requests for all
  to authenticated
  using (public.is_approved_admin())
  with check (public.is_approved_admin());

-- [user_dc_strategy_profiles & user_dc_planned_actions]
-- 오직 본인(auth.uid() = user_id)만 열람·수정 가능 (L3 관리자 포함 타인 완전 차단!)
drop policy if exists "Owner only user_dc_strategy_profiles" on public.user_dc_strategy_profiles;
create policy "Owner only user_dc_strategy_profiles"
  on public.user_dc_strategy_profiles for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Owner only user_dc_planned_actions" on public.user_dc_planned_actions;
create policy "Owner only user_dc_planned_actions"
  on public.user_dc_planned_actions for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- PostgREST 스키마 캐시 즉시 새로고침
notify pgrst, 'reload schema';
