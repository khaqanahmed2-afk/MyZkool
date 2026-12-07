/**
 * MyZkool Permission Matrix
 * Source of Truth: docs/SPEC.md Section 4.4 + Academics & Examination Matrix
 */

import { PermissionKey, UserRole } from './types';

export const ROLE_DEFAULT_PERMISSIONS: Record<UserRole, PermissionKey[]> = {
  owner: [
    'students.read',
    'students.write',
    'students.archive',
    'students.import',
    'students.export',
    'students.promote',
    'students.reveal_sensitive',
    'students.medical',
    'fees.read',
    'fees.collect',
    'fees.receipt_cancel',
    'fees.structure_manage',
    'fees.concessions_approve',
    'fees.reports_view',
    'fees.waive_fine',
    'fees.policy_manage',
    'transport.read',
    'transport.manage',
    'transport.assign',
    'transport.driver_mode',
    'website.read',
    'website.edit',
    'website.publish',
    'settings.manage',
    'users.invite',
    'users.manage',
    'audit.view',
    'integrations.manage',
    'academics.read',
    'academics.config.manage',
    'academics.classes.manage',
    'academics.subjects.manage',
    'academics.timetable.manage',
    'academics.syllabus.manage',
    'academics.lesson_plans.write',
    'academics.lesson_plans.approve',
    'academics.homework.manage',
    'academics.promotion.execute',
    'academics.reports.view',
    'exams.read',
    'exams.setup.manage',
    'exams.schedule.manage',
    'exams.admit_cards.manage',
    'exams.marks.enter',
    'exams.marks.approve',
    'exams.grading.manage',
    'exams.results.publish',
    'exams.report_cards.manage',
    'exams.reports.view',
    'hr.read',
    'hr.staff.manage',
    'hr.organization.manage',
    'hr.attendance.read',
    'hr.attendance.manage',
    'hr.leaves.apply',
    'hr.leaves.approve',
    'hr.payroll.read',
    'hr.payroll.manage',
    'hr.payroll.pay',
    'hr.documents.read',
    'hr.documents.manage',
    'hr.id_cards.manage',
    'hr.access.manage',
    'hr.reports.view',
    'hr.settings.manage',
    'hr.sensitive.view',
  ],
  admin: [
    'students.read',
    'students.write',
    'students.archive',
    'students.import',
    'students.export',
    'students.promote',
    'fees.read',
    'transport.read',
    'website.read',
    'website.edit',
    'users.invite',
    'academics.read',
    'academics.config.manage',
    'academics.classes.manage',
    'academics.subjects.manage',
    'academics.timetable.manage',
    'academics.syllabus.manage',
    'academics.lesson_plans.write',
    'academics.lesson_plans.approve',
    'academics.homework.manage',
    'academics.promotion.execute',
    'academics.reports.view',
    'exams.read',
    'exams.setup.manage',
    'exams.schedule.manage',
    'exams.admit_cards.manage',
    'exams.marks.enter',
    'exams.marks.approve',
    'exams.grading.manage',
    'exams.results.publish',
    'exams.report_cards.manage',
    'exams.reports.view',
    'hr.read',
    'hr.staff.manage',
    'hr.organization.manage',
    'hr.attendance.read',
    'hr.attendance.manage',
    'hr.leaves.apply',
    'hr.leaves.approve',
    'hr.payroll.read',
    'hr.payroll.manage',
    'hr.payroll.pay',
    'hr.documents.read',
    'hr.documents.manage',
    'hr.id_cards.manage',
    'hr.access.manage',
    'hr.reports.view',
    'hr.settings.manage',
    'hr.sensitive.view',
  ],
  exam_controller: [
    'students.read',
    'academics.read',
    'academics.reports.view',
    'exams.read',
    'exams.setup.manage',
    'exams.schedule.manage',
    'exams.admit_cards.manage',
    'exams.marks.enter',
    'exams.marks.approve',
    'exams.grading.manage',
    'exams.results.publish',
    'exams.report_cards.manage',
    'exams.reports.view',
    'hr.read',
    'hr.attendance.read',
    'hr.leaves.apply',
  ],
  accountant: [
    'students.read',
    'fees.read',
    'fees.collect',
    'fees.receipt_cancel',
    'fees.structure_manage',
    'fees.concessions_approve',
    'fees.reports_view',
    'fees.waive_fine',
    'academics.read',
    'hr.read',
    'hr.attendance.read',
    'hr.leaves.apply',
    'hr.payroll.read',
    'hr.payroll.manage',
    'hr.payroll.pay',
    'hr.reports.view',
  ],
  teacher: [
    'students.read',
    'academics.read',
    'academics.syllabus.manage',
    'academics.lesson_plans.write',
    'academics.homework.manage',
    'exams.read',
    'exams.marks.enter',
    'exams.report_cards.manage',
    'hr.attendance.read',
    'hr.leaves.apply',
  ],
  driver: [
    'transport.read',
    'transport.driver_mode',
    'hr.leaves.apply',
  ],
  parent: [
    // Parents access only their linked children via specialized RLS policies
  ],
};

/**
 * Canonical set of all valid tenant-level permission identifiers.
 * Platform-level permissions (e.g. '*', 'schools.suspend') are explicitly excluded.
 */
export const VALID_PERMISSION_KEYS: ReadonlySet<string> = new Set<string>([
  ...Object.values(ROLE_DEFAULT_PERMISSIONS).flat(),
  'students.contacts.read',
  'students.medical.read',
  'students.medical.write',
  'students.documents.manage',
  'students.status.manage',
]);

/**
 * Normalizes application profile roles (e.g. school_admin, super_admin) to canonical matrix roles
 */
export function normalizePermissionRole(role?: string | null): UserRole | undefined {
  if (!role) return undefined;
  const r = role.toLowerCase().trim();
  if (r === 'super_admin' || r === 'owner') return 'owner';
  if (r === 'school_admin' || r === 'admin') return 'admin';
  if (r === 'exam_controller' || r === 'accountant' || r === 'teacher' || r === 'driver' || r === 'parent') {
    return r as UserRole;
  }
  return undefined;
}

/**
 * Validates and filters raw permission entries into valid additions and explicit restrictions.
 * Unknown, malformed, or platform-level permission keys are ignored (fail closed).
 */
export function filterValidPermissions(permissions: readonly string[] = []): string[] {
  if (!Array.isArray(permissions)) return [];
  const valid = new Set<string>();
  for (const entry of permissions) {
    if (typeof entry !== 'string') continue;
    const key = entry.trim();
    if (VALID_PERMISSION_KEYS.has(key)) {
      valid.add(key);
    }
  }
  return Array.from(valid);
}

/**
 * Canonical permission resolution mechanism.
 * Combines ROLE_DEFAULT_PERMISSIONS[role] with valid additional permissions,
 * applies any explicit restrictions ('-perm' or '!perm'), and deduplicates.
 * Missing or unknown roles fail closed ([]).
 */
export function resolveEffectivePermissions(
  role?: UserRole | string | null,
  extraPermissions: readonly string[] = []
): string[] {
  const normalized = normalizePermissionRole(role);
  if (!normalized) return [];

  const defaultPerms = ROLE_DEFAULT_PERMISSIONS[normalized] || [];
  if (normalized === 'owner') {
    return Array.from(new Set(defaultPerms));
  }

  const effective = new Set<string>(defaultPerms);
  const restrictions = new Set<string>();

  if (Array.isArray(extraPermissions)) {
    for (const rawEntry of extraPermissions) {
      if (typeof rawEntry !== 'string') continue;
      const entry = rawEntry.trim();
      if (!entry) continue;

      if (entry.startsWith('-') || entry.startsWith('!')) {
        const restrictedKey = entry.slice(1).trim();
        if (VALID_PERMISSION_KEYS.has(restrictedKey)) {
          restrictions.add(restrictedKey);
        }
        continue;
      }

      if (VALID_PERMISSION_KEYS.has(entry)) {
        effective.add(entry);
      }
    }
  }

  for (const denied of restrictions) {
    effective.delete(denied);
  }

  return Array.from(effective);
}

/**
 * Checks if a given role with optional extra permissions has the requested permission
 */
export function hasPermission(
  role: UserRole | string,
  permission: PermissionKey,
  extraPermissions: string[] = []
): boolean {
  const normalized = normalizePermissionRole(role);
  if (!normalized) return false;
  if (normalized === 'owner') return true;
  const effective = resolveEffectivePermissions(normalized, extraPermissions);
  return effective.includes(permission);
}
