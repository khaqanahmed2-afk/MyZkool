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
  ],
  driver: [
    'transport.read',
    'transport.driver_mode',
  ],
  parent: [
    // Parents access only their linked children via specialized RLS policies
  ],
};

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
  const rolePerms = ROLE_DEFAULT_PERMISSIONS[normalized] || [];
  if (rolePerms.includes(permission)) return true;
  return extraPermissions.includes(permission);
}
