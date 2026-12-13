import { WorkRecord } from '../engine/reliefEngine';

export const SENSITIVE_STORAGE_KEYS = [
  'radshift_work_records_history_v1',
  'radshift_personal_dc_strategy_v1',
] as const;

const SENSITIVE_LEAVE_KEYWORDS = ['질병', '병가', '돌봄', '경조', '산재', '난임', '출산'];

/**
 * Format standardized anonymized HP slot code (HP-01 ~ HP-09)
 */
export function getAliasCode(slotNo: number): string {
  return `HP-${String(slotNo).padStart(2, '0')}`;
}

/**
 * Check whether a stored worker_name is already pseudonymized
 */
export function isPseudonymizedName(name?: string | null): boolean {
  if (!name) return true;
  return /^HP-0?\d+$/i.test(name.trim()) || /^Slot\s*\d+$/i.test(name.trim()) || name.includes('비식별');
}

/**
 * Resolve worker display name with privacy enforcement:
 * - If anonymize is true -> always HP-0X
 * - If DB stored pseudonymized HP-0X and user is allowed real-name lookup -> map from slotLookup
 */
export function resolveWorkerDisplayName(
  slotNo: number,
  rawName: string | null | undefined,
  anonymize: boolean,
  slotNameLookup?: Record<number, string>
): string {
  if (anonymize) {
    return getAliasCode(slotNo);
  }
  if (rawName && !isPseudonymizedName(rawName)) {
    return rawName;
  }
  if (slotNameLookup && slotNameLookup[slotNo]) {
    return slotNameLookup[slotNo];
  }
  return getAliasCode(slotNo);
}

/**
 * Check if a leave sub-type contains sensitive personal/medical/family information
 */
export function isSensitiveLeaveSubType(subType?: string | null): boolean {
  if (!subType) return false;
  return SENSITIVE_LEAVE_KEYWORDS.some((kw) => subType.includes(kw));
}

/**
 * Mask sensitive leave reasons (e.g., 질병휴가, 돌봄휴가) for non-admin / non-owner viewers
 * or whenever privacy masking is enabled.
 */
export function maskSensitiveLeaveSubType(
  subType: string,
  options: {
    isAdmin?: boolean;
    isOwnRecord?: boolean;
    forceMask?: boolean;
  }
): string {
  if (!isSensitiveLeaveSubType(subType)) {
    return subType;
  }
  if (options.forceMask) {
    return '휴가(비공개)';
  }
  if (options.isAdmin || options.isOwnRecord) {
    return subType;
  }
  return '휴가(비공개)';
}

/**
 * Sanitize work records before persisting to Supabase DB or exporting backups.
 * Default privacy-first strategy:
 *  - pseudonymizeNames = true  -> replaces real worker_name / matched_counterpart with HP-01..HP-09
 *  - generalizeSensitiveLeaves -> replaces medical/caregiving leave reasons with '휴가(비공개)'
 * Note: The 100-point relief engine & 48h/7d/90d audit operate purely on `slot_no`,
 * so pseudonymizing names preserves 100% algorithmic accuracy while eliminating PII in DB storage.
 */
export function sanitizeWorkRecordsForStorage(
  records: WorkRecord[],
  options: {
    pseudonymizeNames: boolean;
    generalizeSensitiveLeaves: boolean;
    nameToSlotMap?: Record<string, number>;
  }
): WorkRecord[] {
  // Build automatic name -> slot_no lookup from the batch itself + optional external map
  const lookup: Record<string, number> = { ...(options.nameToSlotMap || {}) };
  for (const r of records) {
    if (r.worker_name && !isPseudonymizedName(r.worker_name) && r.slot_no >= 1 && r.slot_no <= 9) {
      lookup[r.worker_name.trim()] = r.slot_no;
    }
  }

  return records.map((r) => {
    const next: WorkRecord = { ...r };

    if (options.pseudonymizeNames) {
      next.worker_name = getAliasCode(r.slot_no);
      if (r.matched_counterpart) {
        const counterpartSlot = lookup[r.matched_counterpart.trim()];
        next.matched_counterpart = counterpartSlot
          ? getAliasCode(counterpartSlot)
          : isPseudonymizedName(r.matched_counterpart)
          ? r.matched_counterpart
          : '동료(비식별)';
      }
    }

    if (
      options.generalizeSensitiveLeaves &&
      r.record_type === 'LEAVE' &&
      isSensitiveLeaveSubType(r.sub_type)
    ) {
      next.sub_type = '휴가(비공개)';
    }

    return next;
  });
}

/**
 * Immediately wipe sensitive attendance & personal DC strategy caches from browser localStorage
 * (called on sign-out or shared-PC quick privacy wipe)
 */
export function wipeSensitiveLocalStorage(): void {
  try {
    for (const key of SENSITIVE_STORAGE_KEYS) {
      localStorage.removeItem(key);
    }
  } catch (err) {
    console.error('Failed to wipe sensitive local storage:', err);
  }
}
