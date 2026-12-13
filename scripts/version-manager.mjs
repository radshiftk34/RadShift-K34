#!/usr/bin/env node

/**
 * RadShift_K34 깃허브 연동 & 버전 관리 통합 매니저 (v2)
 *
 * 지원 기능:
 * 1. 정보보기 (info): 현재 버전, 빌드 번호, 커밋 대기 변경사항, 미푸시 커밋, 릴리즈 목록 조회
 * 2. 버전 선언 (bump): 워킹 트리 변경사항 포함 일괄 스테이징/커밋 + SemVer 갱신 + CHANGELOG/version.json + Git Tag
 * 3. 깃허브 푸시 (push): 미커밋 변경사항 감지/안전 커밋 -> 원격 동기화 확인 -> 커밋 및 태그 푸시
 * 4. 버전별 푸시 (push-tag): 특정 버전 태그만 원격 저장소로 푸시
 * 5. 버전 복원 (restore): 특정 버전 태그 시점으로 안전 복원 (복원 전용 브랜치 분기)
 * 6. 원스톱 릴리즈 (release-push): 작업 변경사항 포함 버전 선언 -> 문서 생성 -> 태그 -> 깃허브 푸시 일괄 처리
 * 7. 대화형 메뉴 (interactive): 인자 없이 실행 시 번호 선택 콘솔 UI 구동
 */

import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import readline from 'readline';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const versionJsonPath = path.join(rootDir, 'version.json');
const packageJsonPath = path.join(rootDir, 'package.json');
const changelogPath = path.join(rootDir, 'CHANGELOG.md');
const releasesDir = path.join(rootDir, 'docs', 'releases');

// Sensitive file patterns that must NEVER be committed to a Public GitHub repo
const FORBIDDEN_FILE_PATTERNS = [
  /^\.env($|\.)/i,
  /Leave_Relief_Data.*\.json$/i,
  /dc_strategy_profile.*\.json$/i,
  /\.private\.json$/i,
];

if (!fs.existsSync(releasesDir)) {
  fs.mkdirSync(releasesDir, { recursive: true });
}

// -------------------------------------------------------------
// Helper: Safe Git Execution & URL Sanitization
// -------------------------------------------------------------
function runGit(cmd, options = {}) {
  try {
    const out = execSync(`git ${cmd}`, {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: options.stdio || 'pipe',
    });
    if (typeof out !== 'string') return '';
    return options.preserveLeadingSpace ? out.replace(/\s+$/, '') : out.trim();
  } catch (err) {
    if (options.throwOnError) throw err;
    return null;
  }
}

function maskRemoteUrl(url) {
  if (!url) return '설정되지 않음';
  return url.replace(/(https?:\/\/[^:/@\s]+:)([^@\s]+)(@)/i, '$1****$3');
}

function getCleanRepoWebUrl(url) {
  if (!url || url === '설정되지 않음') return 'https://github.com/radshiftk34/RadShift-K34';
  return url
    .replace(/(https?:\/\/)[^@\s]+@/i, '$1')
    .replace(/\.git$/i, '');
}

// -------------------------------------------------------------
// Helper: Working Tree & Remote Sync Inspection
// -------------------------------------------------------------
function getWorkingTreeStatus() {
  const porcelain = runGit('status --porcelain', { preserveLeadingSpace: true }) || '';
  const lines = porcelain
    .split('\n')
    .map((l) => l.replace(/\r$/, ''))
    .filter(Boolean);

  const modified = [];
  const untracked = [];
  const staged = [];

  for (const line of lines) {
    const x = line[0];
    const y = line[1];
    const filePath = line.slice(3).trim();
    if (x === '?' && y === '?') {
      untracked.push(filePath);
    } else {
      if (x !== ' ' && x !== '?') staged.push(filePath);
      if (y !== ' ' && y !== '?') modified.push(filePath);
    }
  }

  return {
    total: lines.length,
    lines,
    modified,
    untracked,
    staged,
    isDirty: lines.length > 0,
  };
}

function getRemoteAheadBehind(branch) {
  const counts = runGit(`rev-list --left-right --count origin/${branch}...HEAD`);
  if (!counts) return { behind: 0, ahead: 0, hasUpstream: false };
  const [behindStr, aheadStr] = counts.split(/\s+/);
  return {
    behind: Number(behindStr) || 0,
    ahead: Number(aheadStr) || 0,
    hasUpstream: true,
  };
}

function checkForbiddenStagedFiles() {
  const stagedRaw = runGit('diff --cached --name-only') || '';
  const files = stagedRaw
    .split('\n')
    .map((f) => f.trim())
    .filter(Boolean);

  const violations = files.filter((filePath) => {
    const base = path.basename(filePath);
    return FORBIDDEN_FILE_PATTERNS.some((re) => re.test(base) || re.test(filePath));
  });

  return { files, violations };
}

function stageAllSafely() {
  runGit('add -A', { throwOnError: true });
  const { files, violations } = checkForbiddenStagedFiles();
  if (violations.length > 0) {
    // Unstage forbidden files immediately to prevent accidental leak
    for (const v of violations) {
      runGit(`reset HEAD -- "${v}"`);
    }
    throw new Error(
      `[보안 차단] 개인정보 또는 시크릿 파일이 커밋 대상에 감지되어 중단했습니다: ${violations.join(', ')}`
    );
  }
  return files;
}

function commitWorkingChanges(commitMessage) {
  const wt = getWorkingTreeStatus();
  if (!wt.isDirty) {
    return { committed: false, fileCount: 0 };
  }

  const stagedFiles = stageAllSafely();
  if (stagedFiles.length === 0) {
    return { committed: false, fileCount: 0 };
  }

  const safeMsg = (commitMessage || 'chore: update workspace changes').replace(/"/g, '\\"');
  runGit(`commit -m "${safeMsg}"`, { throwOnError: true });
  return { committed: true, fileCount: stagedFiles.length };
}

// -------------------------------------------------------------
// Helper: Read Metadata
// -------------------------------------------------------------
function getProjectMetadata() {
  let pkg = { version: '1.0.0' };
  try {
    pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
  } catch (e) {}

  let versionData = {
    version: pkg.version,
    buildNumber: 1,
    lastReleaseDate: new Date().toISOString().split('T')[0],
    updates: [],
  };

  if (fs.existsSync(versionJsonPath)) {
    try {
      versionData = JSON.parse(fs.readFileSync(versionJsonPath, 'utf8'));
    } catch (e) {}
  }

  const currentBranch = runGit('rev-parse --abbrev-ref HEAD') || 'main';
  const currentCommit = runGit('rev-parse --short HEAD') || 'unknown';
  const rawRemoteUrl = runGit('config --get remote.origin.url') || '';
  const remoteUrlMasked = maskRemoteUrl(rawRemoteUrl);
  const repoWebUrl = getCleanRepoWebUrl(rawRemoteUrl);

  const tagsRaw = runGit('tag --sort=-creatordate') || '';
  const tags = tagsRaw ? tagsRaw.split('\n').map((t) => t.trim()).filter(Boolean) : [];

  const workingTree = getWorkingTreeStatus();
  const syncStatus = getRemoteAheadBehind(currentBranch);

  return {
    pkg,
    versionData,
    currentVersion: pkg.version || versionData.version || '1.0.0',
    buildNumber: versionData.buildNumber || 1,
    currentBranch,
    currentCommit,
    remoteUrlMasked,
    repoWebUrl,
    tags,
    workingTree,
    syncStatus,
  };
}

// -------------------------------------------------------------
// 1. 정보보기 (Info)
// -------------------------------------------------------------
function showInfo() {
  const meta = getProjectMetadata();

  console.log('\n======================================================');
  console.log(' 📌 RadShift_K34 프로젝트 및 버전 정보');
  console.log('======================================================');
  console.log(`- 현재 버전 (SemVer) : v${meta.currentVersion}`);
  console.log(`- 현재 빌드 번호     : #${meta.buildNumber}`);
  console.log(`- 현재 Git 브랜치    : ${meta.currentBranch}`);
  console.log(`- 최신 커밋 해시     : ${meta.currentCommit}`);
  console.log(`- 깃허브 원격 저장소 : ${meta.remoteUrlMasked}`);
  console.log(`- 미커밋 변경 파일   : ${meta.workingTree.total}건 (수정 ${meta.workingTree.modified.length} · 신규 ${meta.workingTree.untracked.length} · 스테이징 ${meta.workingTree.staged.length})`);
  console.log(
    `- 원격 동기화 상태   : 로컬 앞섬(미푸시) ${meta.syncStatus.ahead}커밋 / 원격 앞섬 ${meta.syncStatus.behind}커밋`
  );
  console.log(`- 생성된 버전 태그   : ${meta.tags.length > 0 ? meta.tags.slice(0, 8).join(', ') : '없음'}`);

  if (meta.workingTree.isDirty) {
    console.log('\n[커밋 대기 중인 변경 파일 (최대 10건)]');
    meta.workingTree.lines.slice(0, 10).forEach((l) => console.log(`  ${l}`));
    if (meta.workingTree.total > 10) {
      console.log(`  ... 외 ${meta.workingTree.total - 10}건`);
    }
  }

  if (meta.versionData.updates && meta.versionData.updates.length > 0) {
    console.log('\n[최근 릴리즈 이력 (최대 3건)]');
    meta.versionData.updates.slice(0, 3).forEach((u, idx) => {
      console.log(`  ${idx + 1}. [v${u.version}] ${u.date} - ${u.title || '업데이트'}`);
      if (u.notes && u.notes.length > 0) {
        u.notes.slice(0, 3).forEach((n) => console.log(`     * ${n}`));
      }
    });
  }
  console.log('======================================================\n');
}

// -------------------------------------------------------------
// Helper: Collect & Categorize Commits
// -------------------------------------------------------------
function collectCommitsSinceLastTag() {
  const meta = getProjectMetadata();
  const lastTag = meta.tags[0] || '';
  const logCmd = lastTag ? `log ${lastTag}..HEAD --oneline` : 'log -n 25 --oneline';

  const logOutput = runGit(logCmd) || '';
  let commits = [];
  if (logOutput) {
    commits = logOutput
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        const parts = line.split(' ');
        return { hash: parts[0], message: parts.slice(1).join(' ') };
      });
  }

  const categorized = {
    added: [],
    fixed: [],
    changed: [],
    docs: [],
    security: [],
    chore: [],
  };

  let hasBreaking = false;
  let hasFeat = false;
  let hasFix = false;

  for (const { message } of commits) {
    const lower = message.toLowerCase();
    if (lower.includes('breaking change') || lower.includes('!')) hasBreaking = true;

    if (lower.startsWith('feat:') || lower.startsWith('feat(') || lower.startsWith('add:')) {
      hasFeat = true;
      categorized.added.push(message.replace(/^(feat|add)(\([^)]+\))?:\s*/i, ''));
    } else if (lower.startsWith('fix:') || lower.startsWith('fix(') || lower.startsWith('bug:')) {
      hasFix = true;
      categorized.fixed.push(message.replace(/^(fix|bug)(\([^)]+\))?:\s*/i, ''));
    } else if (lower.startsWith('refactor:') || lower.startsWith('perf:') || lower.startsWith('style:')) {
      categorized.changed.push(message.replace(/^(refactor|perf|style)(\([^)]+\))?:\s*/i, ''));
    } else if (lower.startsWith('security:') || lower.includes('security')) {
      categorized.security.push(message.replace(/^security(\([^)]+\))?:\s*/i, ''));
    } else if (lower.startsWith('docs:') || lower.startsWith('docs(')) {
      categorized.docs.push(message.replace(/^docs(\([^)]+\))?:\s*/i, ''));
    } else {
      categorized.chore.push(message.replace(/^(chore|test)(\([^)]+\))?:\s*/i, ''));
    }
  }

  return { commits, categorized, hasBreaking, hasFeat, hasFix, lastTag };
}

// -------------------------------------------------------------
// 2. 버전 선언 및 문서 자동 생성 (Bump Version)
//    [수정] 워킹 트리의 모든 소스 변경사항도 함께 안전 커밋!
// -------------------------------------------------------------
function bumpVersion(bumpTarget = 'auto', options = {}) {
  const meta = getProjectMetadata();
  const { commits, categorized, hasBreaking, hasFeat } = collectCommitsSinceLastTag();

  let [major, minor, patch] = meta.currentVersion.split('.').map(Number);
  if (isNaN(major)) major = 1;
  if (isNaN(minor)) minor = 0;
  if (isNaN(patch)) patch = 0;

  let newVersion = meta.currentVersion;
  let determinedType = bumpTarget;

  if (bumpTarget === 'auto') {
    if (hasBreaking) determinedType = 'major';
    else if (hasFeat) determinedType = 'minor';
    else determinedType = 'patch';
  }

  if (determinedType === 'major') {
    newVersion = `${major + 1}.0.0`;
  } else if (determinedType === 'minor') {
    newVersion = `${major}.${minor + 1}.0`;
  } else if (determinedType === 'patch') {
    newVersion = `${major}.${minor}.${patch + 1}`;
  } else if (/^\d+\.\d+\.\d+$/.test(determinedType)) {
    newVersion = determinedType;
  } else {
    console.error(`❌ 유효하지 않은 버전 또는 타입입니다: ${bumpTarget}`);
    return null;
  }

  const tagExists = meta.tags.includes(`v${newVersion}`);
  if (tagExists) {
    console.warn(`⚠️ 태그 v${newVersion}가 이미 존재합니다. 기존 태그를 최신 커밋으로 갱신합니다.`);
  }

  const todayStr = new Date().toISOString().split('T')[0];
  const newBuildNumber = meta.buildNumber + 1;
  const releaseTitle =
    options.title ||
    (commits.length > 0
      ? commits[0].message
      : meta.workingTree.isDirty
      ? `Release v${newVersion} (${meta.workingTree.total}개 파일 변경 반영)`
      : `Release v${newVersion}`);

  if (options.notes && Array.isArray(options.notes)) {
    categorized.changed.push(...options.notes);
  } else if (typeof options.notes === 'string' && options.notes.trim()) {
    categorized.changed.push(options.notes.trim());
  }

  console.log(`\n======================================================`);
  console.log(`🚀 버전 선언 및 릴리즈 노트 생성: v${meta.currentVersion} -> v${newVersion}`);
  console.log(`- 릴리즈 일자: ${todayStr} (빌드 #${newBuildNumber})`);
  console.log(`- 릴리즈 제목: ${releaseTitle}`);
  console.log(`- 포함될 작업 변경 파일: ${meta.workingTree.total}건`);
  console.log(`======================================================`);

  // A. Update package.json
  const pkg = meta.pkg;
  pkg.version = newVersion;
  fs.writeFileSync(packageJsonPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');

  // B. Prepare update item for version.json
  const summaryNotes = [];
  if (categorized.added.length > 0) summaryNotes.push(...categorized.added.map((s) => `[신규] ${s}`));
  if (categorized.fixed.length > 0) summaryNotes.push(...categorized.fixed.map((s) => `[수정] ${s}`));
  if (categorized.changed.length > 0) summaryNotes.push(...categorized.changed.map((s) => `[개선] ${s}`));
  if (categorized.docs.length > 0) summaryNotes.push(...categorized.docs.map((s) => `[문서] ${s}`));
  if (summaryNotes.length === 0) {
    summaryNotes.push(
      meta.workingTree.isDirty
        ? `소스 및 UI 업데이트 (${meta.workingTree.total}개 파일 변경 반영)`
        : '정기 유지보수 및 내부 성능 최적화'
    );
  }

  const updateItem = {
    version: newVersion,
    date: todayStr,
    build: newBuildNumber,
    title: releaseTitle,
    notes: summaryNotes,
    breaking: hasBreaking,
  };

  const versionData = meta.versionData;
  versionData.version = newVersion;
  versionData.buildNumber = newBuildNumber;
  versionData.lastReleaseDate = todayStr;
  versionData.updates = [updateItem, ...(versionData.updates || []).filter((u) => u.version !== newVersion)];
  fs.writeFileSync(versionJsonPath, JSON.stringify(versionData, null, 2) + '\n', 'utf8');

  // C. Update CHANGELOG.md
  let changelogContent = '';
  if (fs.existsSync(changelogPath)) {
    changelogContent = fs.readFileSync(changelogPath, 'utf8');
  } else {
    changelogContent = '# Changelog\n\nAll notable changes to this project will be documented in this file.\n\n';
  }

  let releaseMdSection = `\n## [${newVersion}] - ${todayStr}\n### ${releaseTitle}\n\n`;
  if (categorized.added.length > 0) {
    releaseMdSection += `### ✨ Added (신규 기능)\n` + categorized.added.map((m) => `- ${m}`).join('\n') + '\n\n';
  }
  if (categorized.changed.length > 0) {
    releaseMdSection += `### 🔄 Changed (변경/개선)\n` + categorized.changed.map((m) => `- ${m}`).join('\n') + '\n\n';
  }
  if (categorized.fixed.length > 0) {
    releaseMdSection += `### 🐛 Fixed (버그 수정)\n` + categorized.fixed.map((m) => `- ${m}`).join('\n') + '\n\n';
  }
  if (categorized.docs.length > 0) {
    releaseMdSection += `### 📝 Documentation (문서)\n` + categorized.docs.map((m) => `- ${m}`).join('\n') + '\n\n';
  }

  if (changelogContent.includes('## [')) {
    const firstHeaderIndex = changelogContent.indexOf('## [');
    changelogContent =
      changelogContent.slice(0, firstHeaderIndex) +
      releaseMdSection.trim() +
      '\n\n' +
      changelogContent.slice(firstHeaderIndex);
  } else {
    changelogContent += releaseMdSection;
  }
  fs.writeFileSync(changelogPath, changelogContent, 'utf8');

  // D. Create docs/releases/vX.Y.Z.md
  const releaseDocPath = path.join(releasesDir, `v${newVersion}.md`);
  const releaseDocContent = `# Release Notes - v${newVersion}\n\n- **배포 버전**: v${newVersion}\n- **릴리즈 일자**: ${todayStr}\n- **빌드 번호**: #${newBuildNumber}\n- **릴리즈 제목**: ${releaseTitle}\n\n---\n\n${releaseMdSection}`;
  fs.writeFileSync(releaseDocPath, releaseDocContent, 'utf8');

  // E. Git stage ALL workspace changes safely (respecting .gitignore + forbidden file guard) & commit + tag
  if (!options.skipGit) {
    try {
      const stagedFiles = stageAllSafely();
      console.log(`📦 스테이징 완료: 총 ${stagedFiles.length}개 파일`);

      const safeTitle = releaseTitle.replace(/"/g, '\\"');
      runGit(`commit -m "chore(release): v${newVersion} - ${safeTitle}"`, { throwOnError: true });
      const tagFlag = tagExists ? '-f -a' : '-a';
      runGit(`tag ${tagFlag} v${newVersion} -m "Release v${newVersion}: ${safeTitle}"`, { throwOnError: true });
      console.log(`✅ Git 커밋 및 태그 생성 완료: v${newVersion} (${stagedFiles.length}개 파일 포함)`);
    } catch (gitErr) {
      console.error('❌ Git 커밋 또는 태그 생성 실패:', gitErr.message);
      return null;
    }
  }

  console.log(`🎉 v${newVersion} 선언 및 문서 자동 작성이 완료되었습니다!`);
  return { newVersion, releaseTitle, summaryNotes };
}

// -------------------------------------------------------------
// 3. 깃허브 원격 저장소 푸시 (Push)
//    [수정] 미커밋 변경사항 자동 감지·커밋 + 원격 동기화 확인 + 정확한 오류 진단
// -------------------------------------------------------------
function pushToGitHub(options = {}) {
  const metaBefore = getProjectMetadata();
  console.log('\n======================================================');
  console.log(`🚀 깃허브 원격 저장소 푸시 시작`);
  console.log(`- 원격 저장소 : ${metaBefore.remoteUrlMasked}`);
  console.log(`- 현재 브랜치 : ${metaBefore.currentBranch}`);
  console.log(`- 최신 버전   : v${metaBefore.currentVersion}`);
  console.log(`- 미커밋 파일 : ${metaBefore.workingTree.total}건`);
  console.log('======================================================');

  // Step 0: Auto-commit pending workspace changes if requested or in CLI mode
  if (metaBefore.workingTree.isDirty) {
    if (options.autoCommit !== false) {
      const msg =
        options.commitMessage ||
        `feat: update RadShift_K34 (${metaBefore.workingTree.total} files, v${metaBefore.currentVersion})`;
      console.log(`\n[0/3] 커밋되지 않은 변경사항 ${metaBefore.workingTree.total}건 자동 커밋 중...`);
      try {
        const res = commitWorkingChanges(msg);
        if (res.committed) {
          console.log(`✅ ${res.fileCount}개 파일 커밋 완료: "${msg}"`);
        }
      } catch (commitErr) {
        console.error(`\n❌ 자동 커밋 실패: ${commitErr.message}`);
        return false;
      }
    } else {
      console.warn(`\n⚠️ 커밋되지 않은 변경사항 ${metaBefore.workingTree.total}건이 남아 있어 푸시에서 제외됩니다.`);
    }
  }

  // Step 1: Fetch remote to verify ahead/behind state
  console.log('\n[1/3] 원격 저장소 상태 확인 중 (git fetch origin)...');
  try {
    execSync('git fetch origin --prune', { cwd: rootDir, stdio: 'pipe' });
  } catch (fetchErr) {
    console.warn('⚠️ 원격 상태 조회(fetch) 실패 (네트워크/인증 문제일 수 있음). 푸시를 시도합니다...');
  }

  const meta = getProjectMetadata();
  if (meta.syncStatus.behind > 0) {
    console.error(`\n❌ 원격 저장소(origin/${meta.currentBranch})에 로컬보다 앞선 커밋이 ${meta.syncStatus.behind}건 있습니다.`);
    console.error(`   먼저 아래 명령으로 원격 변경사항을 합친 뒤 다시 푸시하세요:`);
    console.error(`   git pull --rebase origin ${meta.currentBranch}\n`);
    return false;
  }

  if (meta.syncStatus.ahead === 0 && !meta.workingTree.isDirty && !options.pushTagsOnly) {
    console.log('\nℹ️  로컬 커밋이 이미 깃허브와 동일한 최신 상태입니다. (태그 동기화만 확인합니다)');
  }

  try {
    console.log(`\n[2/3] 커밋 푸시 중 (git push origin ${meta.currentBranch})...`);
    execSync(`git push origin ${meta.currentBranch}`, { cwd: rootDir, stdio: 'inherit' });

    console.log(`\n[3/3] 버전 태그 푸시 중 (git push origin --tags)...`);
    execSync(`git push origin --tags`, { cwd: rootDir, stdio: 'inherit' });

    console.log('\n✅ 깃허브 푸시가 성공적으로 완료되었습니다!');
    console.log(`👉 저장소 확인: ${meta.repoWebUrl}`);
    console.log(`👉 Actions 배포 상태: ${meta.repoWebUrl}/actions`);
    console.log(`👉 웹앱 서비스 주소: https://radshiftk34.github.io/RadShift-K34/\n`);
    return true;
  } catch (error) {
    const errText = `${error.message || ''}`;
    console.error('\n❌ 깃허브 푸시 중 오류가 발생했습니다.');
    console.error('------------------------------------------------------');
    if (errText) {
      console.error(`상세 오류: ${maskRemoteUrl(errText)}`);
    }
    console.error('💡 [원인별 해결 방법]');
    console.error('1. 인증/권한 오류 (403 / Authentication failed):');
    console.error('   - GitHub Personal Access Token(PAT)이 만료되었거나 권한(repo, workflow)이 부족합니다.');
    console.error('   - 새 PAT 발급 후 원격 URL 갱신:');
    console.error('     git remote set-url origin https://radshiftk34:<NEW_PAT>@github.com/radshiftk34/RadShift-K34.git');
    console.error('2. 원격 브랜치 충돌 (rejected / non-fast-forward):');
    console.error(`   - git pull --rebase origin ${meta.currentBranch} 실행 후 다시 푸시하세요.`);
    console.error('3. GitHub Push Protection (시크릿 감지 차단):');
    console.error('   - 코드나 커밋에 API 키/토큰이 포함되었는지 확인하고 제거 후 커밋하세요.');
    console.error('------------------------------------------------------\n');
    return false;
  }
}

// -------------------------------------------------------------
// 4. 특정 버전 태그만 푸시 (Push Specific Tag)
// -------------------------------------------------------------
function pushSpecificTag(targetTag) {
  const meta = getProjectMetadata();
  let tag = targetTag;
  if (!tag) {
    if (meta.tags.length === 0) {
      console.log('❌ 등록된 태그가 없습니다.');
      return false;
    }
    tag = meta.tags[0];
  }

  if (!tag.startsWith('v')) tag = `v${tag}`;

  console.log(`\n🚀 버전 태그 [${tag}] 원격 푸시 중 (git push origin ${tag})...`);
  try {
    execSync(`git push origin ${tag}`, { cwd: rootDir, stdio: 'inherit' });
    console.log(`✅ 태그 [${tag}] 푸시 완료!\n`);
    return true;
  } catch (e) {
    console.error(`❌ 태그 [${tag}] 푸시 실패:`, maskRemoteUrl(e.message));
    return false;
  }
}

// -------------------------------------------------------------
// 5. 특정 버전으로 복원 (Restore / Rollback)
// -------------------------------------------------------------
function restoreVersion(targetTag) {
  const meta = getProjectMetadata();
  if (meta.tags.length === 0) {
    console.log('❌ 복원 가능한 버전 태그가 존재하지 않습니다.');
    return false;
  }

  let tag = targetTag;
  if (!tag) {
    console.log('\n[사용 가능한 버전 태그 목록]');
    meta.tags.forEach((t, i) => console.log(`  ${i + 1}. ${t}`));
    console.log('\n복원할 버전 태그를 지정해 주세요. (예: node scripts/version-manager.mjs restore v1.0.0)');
    return false;
  }

  if (!tag.startsWith('v') && meta.tags.includes(`v${tag}`)) {
    tag = `v${tag}`;
  }

  if (!meta.tags.includes(tag)) {
    console.error(`❌ 태그 [${tag}]를 찾을 수 없습니다. (현재 태그: ${meta.tags.join(', ')})`);
    return false;
  }

  if (meta.workingTree.isDirty) {
    console.warn('\n⚠️ 현재 저장소에 커밋되지 않은 수정 내용이 존재합니다.');
    console.warn('복원을 진행하기 전에 현재 변경사항을 커밋하거나 임시 저장(git stash)하는 것을 권장합니다.');
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const newBranchName = `restore/${tag}-${timestamp}`;

  console.log('\n======================================================');
  console.log(`🔄 버전 복원 (Rollback to ${tag})`);
  console.log(`- 복원 대상 태그 : ${tag}`);
  console.log(`- 안전 복원 모드 : 새 브랜치 [${newBranchName}]를 생성하여 체크아웃합니다.`);
  console.log('======================================================');

  try {
    execSync(`git checkout -b ${newBranchName} ${tag}`, { cwd: rootDir, stdio: 'inherit' });
    console.log(`\n✅ 복원 브랜치 [${newBranchName}]가 생성되고 태그 [${tag}] 시점으로 체크아웃되었습니다.`);
    console.log(`👉 기존 메인 브랜치로 돌아가려면: git checkout ${meta.currentBranch}\n`);
    return true;
  } catch (err) {
    console.error('❌ 복원 중 오류 발생:', err.message);
    return false;
  }
}

// -------------------------------------------------------------
// 6. 원스톱 릴리즈 (Release & Push)
// -------------------------------------------------------------
function releaseAndPush(bumpTarget = 'auto', options = {}) {
  const result = bumpVersion(bumpTarget, options);
  if (!result) return false;
  return pushToGitHub({ ...options, autoCommit: false });
}

// -------------------------------------------------------------
// 7. 대화형 인터랙티브 메뉴 (Interactive Console)
// -------------------------------------------------------------
function startInteractiveMenu() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  const prompt = (query) => new Promise((resolve) => rl.question(query, resolve));

  async function showMenu() {
    const meta = getProjectMetadata();
    console.clear();
    console.log('==============================================================');
    console.log('  🚀 RadShift_K34 깃허브 푸시 & 버전 관리 도구 (Version Manager)');
    console.log('==============================================================');
    console.log(`  * 현재 버전: v${meta.currentVersion} (빌드 #${meta.buildNumber}) | 브랜치: ${meta.currentBranch}`);
    console.log(`  * 원격 저장소: ${meta.remoteUrlMasked}`);
    console.log(
      `  * 변경 상태: 미커밋 ${meta.workingTree.total}개 파일 | 미푸시 ${meta.syncStatus.ahead}커밋`
    );
    console.log('--------------------------------------------------------------');
    console.log('  [1] 버전 정보 및 변경 파일 상태 조회 (Info)');
    console.log('  [2] 새 버전 선언 및 전체 변경사항 커밋·태그 생성 (Version Bump)');
    console.log('  [3] 깃허브 원격 저장소 푸시 (미커밋 자동 커밋 + Push)');
    console.log('  [4] 특정 버전 태그만 푸시 (Push Specific Tag)');
    console.log('  [5] 특정 버전으로 복원 / 롤백 (Restore / Rollback)');
    console.log('  [6] [원스톱] 변경사항 전체 커밋 + 버전 선언 + 깃 푸시 일괄 실행');
    console.log('  [0] 종료 (Exit)');
    console.log('==============================================================');

    const choice = (await prompt('\n원하는 작업 번호를 입력하세요: ')).trim();

    switch (choice) {
      case '1':
        showInfo();
        await prompt('\n엔터 키를 누르면 메뉴로 돌아갑니다...');
        return showMenu();

      case '2': {
        console.log('\n[버전 증가 유형 선택]');
        console.log('  1. Patch (패치/버그 수정: v' + meta.currentVersion + ' -> 자동 계산)');
        console.log('  2. Minor (기능 추가/UI 개편: v' + meta.currentVersion + ' -> 자동 계산)');
        console.log('  3. Major (대규모 개편: v' + meta.currentVersion + ' -> 자동 계산)');
        console.log('  4. 직접 버전 번호 입력 (예: 1.6.0)');
        const subChoice = (await prompt('선택 (기본: 1): ')).trim() || '1';
        let target = 'patch';
        if (subChoice === '2') target = 'minor';
        else if (subChoice === '3') target = 'major';
        else if (subChoice === '4') {
          target = (await prompt('버전 번호를 입력하세요 (예: 1.6.0): ')).trim();
        }

        const title = (await prompt('릴리즈 제목(요약)을 입력하세요 (엔터 시 자동 생성): ')).trim();
        const note = (await prompt('추가할 업데이트 메모를 입력하세요 (선택 사항): ')).trim();

        bumpVersion(target, { title: title || undefined, notes: note ? [note] : [] });
        await prompt('\n엔터 키를 누르면 메뉴로 돌아갑니다...');
        return showMenu();
      }

      case '3': {
        let commitMsg;
        if (meta.workingTree.isDirty) {
          console.log(`\n📦 커밋되지 않은 변경 파일이 ${meta.workingTree.total}건 있습니다.`);
          const answer = (await prompt('변경된 모든 파일을 자동 커밋 후 푸시할까요? (Y/n): ')).trim().toLowerCase();
          if (answer === 'n' || answer === 'no') {
            pushToGitHub({ autoCommit: false });
          } else {
            commitMsg = (await prompt('커밋 메시지를 입력하세요 (엔터 시 자동 메시지 사용): ')).trim();
            pushToGitHub({ autoCommit: true, commitMessage: commitMsg || undefined });
          }
        } else {
          pushToGitHub({ autoCommit: false });
        }
        await prompt('\n엔터 키를 누르면 메뉴로 돌아갑니다...');
        return showMenu();
      }

      case '4': {
        if (meta.tags.length === 0) {
          console.log('❌ 등록된 버전 태그가 없습니다.');
        } else {
          console.log('\n[보유 중인 버전 태그]');
          meta.tags.slice(0, 10).forEach((t, i) => console.log(`  ${i + 1}. ${t}`));
          const tagInput =
            (await prompt('푸시할 태그를 입력하세요 (기본: 최신 태그 ' + meta.tags[0] + '): ')).trim() ||
            meta.tags[0];
          pushSpecificTag(tagInput);
        }
        await prompt('\n엔터 키를 누르면 메뉴로 돌아갑니다...');
        return showMenu();
      }

      case '5': {
        if (meta.tags.length === 0) {
          console.log('❌ 복원 가능한 버전 태그가 없습니다.');
        } else {
          console.log('\n[복원 가능한 버전 태그]');
          meta.tags.slice(0, 10).forEach((t, i) => console.log(`  ${i + 1}. ${t}`));
          const tagInput = (await prompt('복원할 태그를 입력하세요: ')).trim();
          if (tagInput) {
            restoreVersion(tagInput);
          }
        }
        await prompt('\n엔터 키를 누르면 메뉴로 돌아갑니다...');
        return showMenu();
      }

      case '6': {
        console.log('\n[원스톱 릴리즈 & 깃 푸시 (전체 변경사항 포함)]');
        const target = (await prompt('버전 유형 (patch / minor / major / 직접입력, 기본: patch): ')).trim() || 'patch';
        const title = (await prompt('릴리즈 제목을 입력하세요 (엔터 시 기본값): ')).trim();
        const note = (await prompt('추가 업데이트 내역 메모 (선택): ')).trim();

        releaseAndPush(target, { title: title || undefined, notes: note ? [note] : [] });
        await prompt('\n엔터 키를 누르면 메뉴로 돌아갑니다...');
        return showMenu();
      }

      case '0':
      case 'q':
      case 'exit':
        console.log('\n프로그램을 종료합니다. 안녕히 가세요!\n');
        rl.close();
        process.exit(0);
        break;

      default:
        console.log('잘못된 선택입니다. 다시 입력해 주세요.');
        await new Promise((r) => setTimeout(r, 1000));
        return showMenu();
    }
  }

  showMenu();
}

// -------------------------------------------------------------
// CLI Argument Parser Entrypoint
// -------------------------------------------------------------
const args = process.argv.slice(2);
const command = args[0] ? args[0].toLowerCase() : null;

if (!command || command === 'menu' || command === '-i' || command === '--interactive') {
  startInteractiveMenu();
} else if (command === 'info' || command === 'status') {
  showInfo();
} else if (command === 'bump' || command === 'release') {
  const target = args[1] || 'auto';
  let title = '';
  let notes = [];
  for (let i = 2; i < args.length; i++) {
    if (args[i] === '--title' && args[i + 1]) title = args[++i];
    if (args[i] === '--notes' && args[i + 1]) notes.push(args[++i]);
  }
  const ok = bumpVersion(target, { title, notes });
  if (!ok) process.exit(1);
} else if (command === 'push') {
  let commitMessage = '';
  for (let i = 1; i < args.length; i++) {
    if ((args[i] === '-m' || args[i] === '--message') && args[i + 1]) {
      commitMessage = args[++i];
    }
  }
  const ok = pushToGitHub({ autoCommit: true, commitMessage: commitMessage || undefined });
  if (!ok) process.exit(1);
} else if (command === 'push-tag') {
  const ok = pushSpecificTag(args[1]);
  if (!ok) process.exit(1);
} else if (command === 'restore' || command === 'rollback') {
  const ok = restoreVersion(args[1]);
  if (!ok) process.exit(1);
} else if (command === 'release-push') {
  const target = args[1] || 'patch';
  let title = '';
  let notes = [];
  for (let i = 2; i < args.length; i++) {
    if (args[i] === '--title' && args[i + 1]) title = args[++i];
    if (args[i] === '--notes' && args[i + 1]) notes.push(args[++i]);
  }
  const ok = releaseAndPush(target, { title, notes });
  if (!ok) process.exit(1);
} else {
  console.log(`\n사용법 안내:`);
  console.log(`  node scripts/version-manager.mjs                               # 대화형 메뉴 구동`);
  console.log(`  node scripts/version-manager.mjs info                          # 버전 정보 및 변경 파일 상태 조회`);
  console.log(`  node scripts/version-manager.mjs bump [patch|minor|..]         # 전체 변경사항 커밋 + 버전 선언 + 태그`);
  console.log(`  node scripts/version-manager.mjs push [-m "커밋메시지"]        # 미커밋 자동 커밋 + 깃허브 원격 푸시`);
  console.log(`  node scripts/version-manager.mjs push-tag [tag]                # 특정 태그만 푸시`);
  console.log(`  node scripts/version-manager.mjs restore [tag]                 # 특정 버전으로 복원`);
  console.log(`  node scripts/version-manager.mjs release-push [target]         # 전체 커밋 + 버전선언 + 깃푸시 일괄실행\n`);
}
