# Changelog


## [1.5.27] - 2026-12-23
### 보안 로그인 게이트·권한별 메뉴 제어·휴가/대근 분리 등록·월중 인원교체 자동 분리 및 엑셀 서식 고도화

### ✨ Added (신규 기능)
- 접속 시 로그인 세션 자동 확인 게이트(`LoginGate`), 사용자 정보 저장 및 자동 로그인 유지 기능 추가
- 이메일 인증 없이 **사번(ID) + 등록된 이름**으로 즉시 비밀번호 재설정(RPC) 기능 추가
- 휴가 선등록(`휴가만 먼저 등록`) 및 대근 별도/추후 매칭(`대근 미배정 휴가 대기 목록`) 기능 추가
- 상단 헤더에 로그인 사용자 정보 배지 및 로그아웃 버튼 배치
- Supabase Free 플랜 7일 비활성 정지 방지용 3일 주기 GitHub Actions Keep-Alive 워크플로우 추가

### 🔄 Changed (변경/개선)
- 사용자 등록 시 이메일을 공란(선택 입력)으로 허용하고 이메일 인증 절차를 생략하도록 개선
- RBAC 권한별 메뉴 제한 적용 (`L1`: 월간·연간 / `L2`: 월간·연간·오늘·휴가대근 / `L3`: 전체)
- 월간 개인 달력 및 오늘/내일 대시보드에서 로그인 사용자를 기본 선택하도록 개선
- 연간 근무표 하단 비교·정산·타임라인 섹션을 L3 관리자 전용으로 제한하고, 엑셀(`.xlsx`) 다운로드 시 교대근무표 단일 시트만 서식 적용 출력

### 🐛 Fixed (버그 수정)
- 사용자 등록 시 `L2 방안부` 권한 신청 및 DB 트리거 저장 누락 문제 해결
- 근무이력관리(`slotMembers`) 기간 기준으로 월중 인원 교체(예: 2027-02-27 이은경→이재겸)를 자동 행 분리하도록 수정하고 개인 달력 동일 인원 중복 표시 통합
- 2026년도 과거 휴가 이력이 대근 미배정 대기 목록에 노출되지 않도록 배정 완료 처리

## [1.5.26] - 2026-12-22
### Release v1.5.26 (8개 파일 변경 반영)

## [1.5.25] - 2026-12-22
### Release v1.5.25 (5개 파일 변경 반영)

## [1.5.24] - 2026-12-22
### Release v1.5.24 (10개 파일 변경 반영)

## [1.5.23] - 2026-12-13
### 새로고침 시 마지막 조회 화면 상태 복원 (URL 해시 + 로컬 저장소)

### 🔄 Changed (변경/개선)
- F5/모바일 새로고침 시 메인 탭·하위 탭·연도·월·날짜·보기 모드 자동 복원

## [1.5.22] - 2026-12-13
### Release v1.5.22 (1개 파일 변경 반영)

## [1.5.21] - 2026-12-13
### Release v1.5.21 (41개 파일 변경 반영)

## [1.5.20] - 2026-12-08
### Release v1.5.20

## [1.2.0] - 2026-11-25
### Full UI Implementation & One-Step Diagnostic Test Suite

### ✨ Added (신규 기능)
- complete full UI implementation and One-Step Diagnostic Test Module
- add local dev server launcher and integrated git & version manager CLI/batch tools

### 📝 Documentation (문서)
- clarify wage peak personnel replacement notes in timeline

## [1.1.0] - 2026-11-25

### 주요 내용 (Highlights)
- MINOR 정기 유지보수 및 업데이트 반영





이 프로젝트의 모든 주요 업데이트 내역은 본 문서에 기록됩니다.
형식은 [Keep a Changelog](https://keepachangelog.com/ko/1.0.0/) 규격과 [Semantic Versioning](https://semver.org/lang/ko/)을 따릅니다.

---

## [1.0.0] - 2026-11-25

### 주요 내용 (Highlights)
- **2026년 9인 정상 체제 및 2027년 8+1 방안부 지원 시나리오 무결점 엔진 구현**
- 2026년 및 2027년 365일 전수 단위 테스트 통과 (일일 커버리지 오류 0건, 최대 연속근무 3일 이하, 역순환 0건)
- 고정 9슬롯 및 표 행 위치 불변 원칙 준수
- 2027년 대한민국 법정공휴일/대체공휴일 24일 DB 탑재

### Added (신규 기능)
- `src/engine/shiftEngine.ts`: 순수 TypeScript 결정론적 교대근무 엔진 (21일 통상 블록, 일요 경계일 조정 유형 1~3, 84일 호기 이동, 8인 결원 대체, 8+1 방안부 지원, 9인 복원 잔여 14일 통상)
- `src/engine/holidays.ts`: 2026년 및 2027년 우주항공청 월력요항 기준 공휴일 DB
- `src/engine/__tests__/shiftEngine.test.ts`: Vitest 기반 2026/2027 365일 전수 검증 테스트 슈트 (13개 테스트 전원 통과)
- `src/components/TodayDashboard.tsx`: 오늘/내일 교대조 현황 카드, 일일 커버리지 검증 배지, 개인별 14일 캘린더 조회
- `src/components/MonthlyMatrix.tsx`: 2-Layer 월간 매트릭스 편집기 (L3 관리자 셀 탭 퀵 팔레트, Diff 미리보기 및 초기화)
- `src/components/LeaveReliefModal.tsx`: 휴가 신청 및 알고리즘 기반 대근자 자동 추천 Top 3 모달
- `src/components/ScenarioSimulator.tsx`: 2026 vs 2027 연간 통계 비교표 및 8+1 타임라인
- `src/components/TelegramBotSimulator.tsx`: 텔레그램 단톡방 대화 및 `[제가 대근할게요]` 인라인 버튼 시뮬레이터
- `src/components/VersionModal.tsx`: 앱 내 실시간 버전 및 누적 업데이트 내역 조회 모달
- `src/utils/excelExport.ts`: 원본 양식 엑셀(.xlsx) 시트 3종 내보내기 (월별 근무표, 비교표, 크레딧 정산표)
- `src/utils/icsExport.ts`: 개인별 모바일 캘린더 동기화 (.ics iCalendar)
- `scripts/release.mjs`: semver 기반 자동 버전 bump 및 CHANGELOG/릴리즈 노트 생성 스크립트
- `supabase/migrations/`: PostgreSQL 테이블 8종 스키마, 엄격한 RLS 정책, 초기 9슬롯 및 시나리오 시드 데이터
- `supabase/functions/`: Deno Edge Functions (`telegram-webhook`, `daily-briefing-cron`)
- `.github/workflows/deploy.yml`: GitHub Actions를 통한 GitHub Pages 자동 빌드 및 배포 파이프라인

### Security (보안)
- Public GitHub 배포 시 소스코드 내 실명, 텔레그램 봇 토큰, Service Role Key 노출 방지 (로그인 전 빈 화면 유지)
- Supabase Auth 승인제 (`status = 'approved'`) 및 PostgreSQL Row Level Security 적용
- 관리자 토글형 실명 / 슬롯코드(HP-01~HP-09) 익명화 뷰 지원
