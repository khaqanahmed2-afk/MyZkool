/**
 * HR Staff Attendance, Holidays, Attendance Corrections, & Leave Management Service
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase as defaultSupabase } from "../../lib/supabase";
import { ensureHrDefaults, mapHrDbError, type HrServiceResult } from "./hrCoreService";
import type {
  HrAttendanceCorrection,
  HrHoliday,
  HrLeaveBalance,
  HrLeaveRequest,
  HrLeaveType,
} from "../../types/hr";

function countDaysInclusive(startStr: string, endStr: string): number {
  const start = new Date(`${startStr}T00:00:00Z`);
  const end = new Date(`${endStr}T00:00:00Z`);
  const diff = Math.round((end.getTime() - start.getTime()) / (24 * 3600 * 1000)) + 1;
  return Math.max(1, diff);
}

function enumerateDates(startStr: string, endStr: string): string[] {
  const dates: string[] = [];
  const cur = new Date(`${startStr}T00:00:00Z`);
  const end = new Date(`${endStr}T00:00:00Z`);
  while (cur <= end && dates.length < 185) {
    dates.push(cur.toISOString().split("T")[0]);
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return dates;
}

// ─── Holidays ───────────────────────────────────────────────────────────────

export async function listHolidays(schoolId: string, year?: string, client: SupabaseClient = defaultSupabase): Promise<HrServiceResult<HrHoliday[]>> {
  let q = client.from("hr_holidays").select("*").eq("school_id", schoolId).order("holiday_date", { ascending: true });
  if (year) {
    q = q.gte("holiday_date", `${year}-01-01`).lte("holiday_date", `${year}-12-31`);
  }
  const { data, error } = await q;
  if (error) return mapHrDbError(error, "Failed to load holiday calendar.");
  return { data: (data || []) as HrHoliday[] };
}

export async function upsertHoliday(schoolId: string, input: any, id?: string, client: SupabaseClient = defaultSupabase): Promise<HrServiceResult<HrHoliday>> {
  const row = {
    school_id: schoolId,
    title: String(input.title || "").trim(),
    holiday_date: input.holiday_date,
    holiday_type: input.holiday_type || "school",
    description: input.description || null,
  };
  const q = id
    ? client.from("hr_holidays").update(row).eq("school_id", schoolId).eq("id", id).select("*").single()
    : client.from("hr_holidays").insert(row).select("*").single();
  const { data, error } = await q;
  if (error || !data) return mapHrDbError(error, "Failed to save holiday.");
  return { data: data as HrHoliday };
}

export async function deleteHoliday(schoolId: string, id: string, client: SupabaseClient = defaultSupabase): Promise<HrServiceResult<{ deleted: boolean }>> {
  const { error } = await client.from("hr_holidays").delete().eq("school_id", schoolId).eq("id", id);
  if (error) return mapHrDbError(error, "Failed to delete holiday.");
  return { data: { deleted: true } };
}

// ─── Staff Daily Attendance & Monthly Register ──────────────────────────────

export async function getStaffAttendanceForDate(
  schoolId: string,
  date: string,
  departmentId?: string,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<{
  date: string;
  isHoliday: boolean;
  holidayTitle?: string | null;
  staffRows: any[];
  summary: { total: number; present: number; absent: number; late: number; half_day: number; on_leave: number; unmarked: number };
}>> {
  const [staffRes, attRes, holidayRes, approvedLeavesRes] = await Promise.all([
    client
      .from("staff")
      .select("id, employee_code, first_name, middle_name, last_name, designation, role, staff_category, department_id, hr_departments!staff_department_id_fkey(id, name)")
      .eq("school_id", schoolId)
      .in("status", ["active", "probation", "on_leave"])
      .is("deleted_at", null)
      .order("first_name", { ascending: true }),
    client
      .from("hr_attendance_records")
      .select("*")
      .eq("school_id", schoolId)
      .eq("attendance_date", date),
    client
      .from("hr_holidays")
      .select("*")
      .eq("school_id", schoolId)
      .eq("holiday_date", date)
      .maybeSingle(),
    client
      .from("hr_leave_requests")
      .select("staff_id, is_half_day, hr_leave_types(code, name)")
      .eq("school_id", schoolId)
      .eq("status", "approved")
      .lte("start_date", date)
      .gte("end_date", date),
  ]);

  if (staffRes.error) return mapHrDbError(staffRes.error, "Failed to load staff for attendance.");

  const attMap = new Map((attRes.data || []).map((a: any) => [a.staff_id, a]));
  const leaveMap = new Map((approvedLeavesRes.data || []).map((l: any) => [l.staff_id, l]));

  let list = (staffRes.data || []) as any[];
  if (departmentId && departmentId !== "all") {
    list = list.filter((s) => s.department_id === departmentId);
  }

  const summary = { total: list.length, present: 0, absent: 0, late: 0, half_day: 0, on_leave: 0, unmarked: 0 };

  const staffRows = list.map((s) => {
    const rec = attMap.get(s.id);
    const leave = leaveMap.get(s.id);
    const effectiveStatus = rec?.status || (leave ? "on_leave" : holidayRes.data ? "holiday" : null);

    if (effectiveStatus === "present") summary.present++;
    else if (effectiveStatus === "absent") summary.absent++;
    else if (effectiveStatus === "late") summary.late++;
    else if (effectiveStatus === "half_day") summary.half_day++;
    else if (effectiveStatus === "on_leave") summary.on_leave++;
    else if (!holidayRes.data) summary.unmarked++;

    return {
      staff_id: s.id,
      employee_code: s.employee_code,
      full_name: [s.first_name, s.middle_name, s.last_name].filter(Boolean).join(" "),
      designation: s.designation || s.role,
      department_id: s.department_id,
      department_name: s.hr_departments?.name || null,
      attendance_id: rec?.id || null,
      status: effectiveStatus || "present",
      is_marked: Boolean(rec),
      check_in_time: rec?.check_in_time || null,
      check_out_time: rec?.check_out_time || null,
      late_minutes: rec?.late_minutes || 0,
      remarks: rec?.remarks || (leave ? `Approved Leave (${leave.hr_leave_types?.code || "Leave"})` : null),
      is_locked: Boolean(rec?.is_locked),
      source: rec?.source || (leave ? "leave_sync" : "manual"),
    };
  });

  return {
    data: {
      date,
      isHoliday: Boolean(holidayRes.data),
      holidayTitle: holidayRes.data?.title || null,
      staffRows,
      summary,
    },
  };
}

export async function saveStaffAttendanceBatch(
  schoolId: string,
  userId: string | undefined,
  attendanceDate: string,
  entries: {
    staff_id: string;
    status: string;
    check_in_time?: string | null;
    check_out_time?: string | null;
    late_minutes?: number;
    remarks?: string | null;
  }[],
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<{ savedCount: number }>> {
  const settings = await ensureHrDefaults(schoolId, client);

  // Enforce lock window if configured
  const { data: existingLocked } = await client
    .from("hr_attendance_records")
    .select("staff_id")
    .eq("school_id", schoolId)
    .eq("attendance_date", attendanceDate)
    .eq("is_locked", true);
  const lockedSet = new Set((existingLocked || []).map((r: any) => r.staff_id));

  const payload = entries
    .filter((e) => !lockedSet.has(e.staff_id))
    .map((e) => {
      let lateMins = e.late_minutes || 0;
      if (e.check_in_time && settings.default_shift_start && e.status === "late" && lateMins === 0) {
        const [sh, sm] = String(settings.default_shift_start).split(":").map(Number);
        const [ch, cm] = String(e.check_in_time).split(":").map(Number);
        if (!Number.isNaN(sh) && !Number.isNaN(ch)) {
          lateMins = Math.max(0, ch * 60 + cm - (sh * 60 + sm));
        }
      }
      return {
        school_id: schoolId,
        staff_id: e.staff_id,
        attendance_date: attendanceDate,
        status: e.status,
        check_in_time: e.check_in_time || null,
        check_out_time: e.check_out_time || null,
        late_minutes: lateMins,
        source: "manual",
        remarks: e.remarks || null,
        marked_by: userId || null,
      };
    });

  if (payload.length === 0) {
    return { error: "Selected attendance entries are locked and require a correction request.", statusCode: 400 };
  }

  const { error } = await client
    .from("hr_attendance_records")
    .upsert(payload, { onConflict: "school_id,staff_id,attendance_date" });

  if (error) return mapHrDbError(error, "Failed to save staff attendance.");
  return { data: { savedCount: payload.length } };
}

export async function getMonthlyAttendanceRegister(
  schoolId: string,
  month: number,
  year: number,
  departmentId?: string,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<{ month: number; year: number; daysInMonth: number; holidays: HrHoliday[]; staffSummaries: any[] }>> {
  const daysInMonth = new Date(year, month, 0).getDate();
  const startStr = `${year}-${String(month).padStart(2, "0")}-01`;
  const endStr = `${year}-${String(month).padStart(2, "0")}-${String(daysInMonth).padStart(2, "0")}`;

  const [staffRes, recRes, holRes] = await Promise.all([
    client
      .from("staff")
      .select("id, employee_code, first_name, middle_name, last_name, designation, role, department_id, hr_departments!staff_department_id_fkey(id, name)")
      .eq("school_id", schoolId)
      .in("status", ["active", "probation", "on_leave"])
      .is("deleted_at", null)
      .order("first_name", { ascending: true }),
    client
      .from("hr_attendance_records")
      .select("*")
      .eq("school_id", schoolId)
      .gte("attendance_date", startStr)
      .lte("attendance_date", endStr),
    client
      .from("hr_holidays")
      .select("*")
      .eq("school_id", schoolId)
      .gte("holiday_date", startStr)
      .lte("holiday_date", endStr),
  ]);

  if (staffRes.error) return mapHrDbError(staffRes.error, "Failed to load monthly attendance register.");

  let staffList = (staffRes.data || []) as any[];
  if (departmentId && departmentId !== "all") {
    staffList = staffList.filter((s) => s.department_id === departmentId);
  }

  const recByStaff = new Map<string, Map<string, any>>();
  (recRes.data || []).forEach((r: any) => {
    if (!recByStaff.has(r.staff_id)) recByStaff.set(r.staff_id, new Map());
    recByStaff.get(r.staff_id)!.set(r.attendance_date, r);
  });

  const staffSummaries = staffList.map((s) => {
    const map = recByStaff.get(s.id) || new Map();
    const daily: Record<string, string> = {};
    let present = 0;
    let absent = 0;
    let late = 0;
    let halfDay = 0;
    let onLeave = 0;

    map.forEach((rec, dateKey) => {
      daily[dateKey] = rec.status;
      if (rec.status === "present") present++;
      else if (rec.status === "absent") absent++;
      else if (rec.status === "late") late++;
      else if (rec.status === "half_day") halfDay++;
      else if (rec.status === "on_leave") onLeave++;
    });

    return {
      staff_id: s.id,
      employee_code: s.employee_code,
      full_name: [s.first_name, s.middle_name, s.last_name].filter(Boolean).join(" "),
      department_name: s.hr_departments?.name || null,
      designation: s.designation || s.role,
      daily,
      counts: { present, absent, late, half_day: halfDay, on_leave: onLeave },
    };
  });

  return {
    data: {
      month,
      year,
      daysInMonth,
      holidays: (holRes.data || []) as HrHoliday[],
      staffSummaries,
    },
  };
}

// ─── Attendance Corrections ────────────────────────────────────────────────

export async function listAttendanceCorrections(
  schoolId: string,
  status?: string,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<HrAttendanceCorrection[]>> {
  let q = client
    .from("hr_attendance_corrections")
    .select("*, staff(id, employee_code, first_name, last_name)")
    .eq("school_id", schoolId)
    .order("created_at", { ascending: false });
  if (status && status !== "all") q = q.eq("status", status);

  const { data, error } = await q;
  if (error) return mapHrDbError(error, "Failed to load attendance corrections.");
  return {
    data: (data || []).map((c: any) => ({
      ...c,
      staff_name: c.staff ? [c.staff.first_name, c.staff.last_name].filter(Boolean).join(" ") : "Unknown",
      employee_code: c.staff?.employee_code || null,
    })),
  };
}

export async function createAttendanceCorrection(
  schoolId: string,
  userId: string | undefined,
  input: any,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<HrAttendanceCorrection>> {
  const { data: existingRec } = await client
    .from("hr_attendance_records")
    .select("id, status")
    .eq("school_id", schoolId)
    .eq("staff_id", input.staff_id)
    .eq("attendance_date", input.attendance_date)
    .maybeSingle();

  const { data, error } = await client
    .from("hr_attendance_corrections")
    .insert({
      school_id: schoolId,
      attendance_record_id: existingRec?.id || null,
      staff_id: input.staff_id,
      attendance_date: input.attendance_date,
      previous_status: existingRec?.status || null,
      new_status: input.new_status,
      requested_check_in: input.requested_check_in || null,
      requested_check_out: input.requested_check_out || null,
      reason: input.reason,
      status: "pending",
      requested_by: userId || null,
    })
    .select("*")
    .single();
  if (error || !data) return mapHrDbError(error, "Failed to submit correction request.");
  return { data: data as HrAttendanceCorrection };
}

export async function reviewAttendanceCorrection(
  schoolId: string,
  correctionId: string,
  decision: "approved" | "rejected",
  reviewerId: string | undefined,
  remarks?: string,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<HrAttendanceCorrection>> {
  const { data: corr } = await client
    .from("hr_attendance_corrections")
    .select("*")
    .eq("school_id", schoolId)
    .eq("id", correctionId)
    .maybeSingle();
  if (!corr) return { error: "Correction request not found.", statusCode: 404 };
  if (corr.status !== "pending") return { error: "Correction request has already been reviewed.", statusCode: 400 };

  const { data: updated, error } = await client
    .from("hr_attendance_corrections")
    .update({
      status: decision,
      reviewed_by: reviewerId || null,
      reviewed_at: new Date().toISOString(),
      review_remarks: remarks || null,
    })
    .eq("school_id", schoolId)
    .eq("id", correctionId)
    .select("*")
    .single();
  if (error || !updated) return mapHrDbError(error, "Failed to update correction status.");

  if (decision === "approved") {
    await client.from("hr_attendance_records").upsert(
      {
        school_id: schoolId,
        staff_id: corr.staff_id,
        attendance_date: corr.attendance_date,
        status: corr.new_status,
        check_in_time: corr.requested_check_in || null,
        check_out_time: corr.requested_check_out || null,
        source: "correction",
        remarks: `Approved correction: ${corr.reason}`,
        marked_by: reviewerId || null,
      },
      { onConflict: "school_id,staff_id,attendance_date" }
    );
  }

  return { data: updated as HrAttendanceCorrection };
}

// ─── Leave Types, Balances & Requests ───────────────────────────────────────

export async function listLeaveTypes(schoolId: string, client: SupabaseClient = defaultSupabase): Promise<HrServiceResult<HrLeaveType[]>> {
  await ensureHrDefaults(schoolId, client);
  const { data, error } = await client
    .from("hr_leave_types")
    .select("*")
    .eq("school_id", schoolId)
    .order("name", { ascending: true });
  if (error) return mapHrDbError(error, "Failed to load leave types.");
  return { data: (data || []) as HrLeaveType[] };
}

export async function upsertLeaveType(schoolId: string, input: any, id?: string, client: SupabaseClient = defaultSupabase): Promise<HrServiceResult<HrLeaveType>> {
  const row = {
    school_id: schoolId,
    name: input.name,
    code: String(input.code || "").toUpperCase(),
    annual_quota: Number(input.annual_quota ?? 12),
    is_paid: input.is_paid ?? true,
    allow_carry_forward: Boolean(input.allow_carry_forward),
    max_carry_forward: Number(input.max_carry_forward ?? 0),
    requires_document: Boolean(input.requires_document),
    applicable_gender: input.applicable_gender || "all",
    color_hex: input.color_hex || "#2563EB",
    is_active: input.is_active ?? true,
  };
  const q = id
    ? client.from("hr_leave_types").update(row).eq("school_id", schoolId).eq("id", id).select("*").single()
    : client.from("hr_leave_types").insert(row).select("*").single();
  const { data, error } = await q;
  if (error || !data) return mapHrDbError(error, "Failed to save leave type.");
  return { data: data as HrLeaveType };
}

export async function listLeaveBalances(
  schoolId: string,
  leaveYear: string,
  staffId?: string,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<HrLeaveBalance[]>> {
  await ensureHrDefaults(schoolId, client);
  let q = client
    .from("hr_leave_balances")
    .select("*, hr_leave_types(id, name, code, color_hex, is_paid), staff(id, employee_code, first_name, last_name)")
    .eq("school_id", schoolId)
    .eq("leave_year", leaveYear);
  if (staffId) q = q.eq("staff_id", staffId);

  const { data, error } = await q;
  if (error) return mapHrDbError(error, "Failed to load leave balances.");

  return {
    data: (data || []).map((b: any) => ({
      ...b,
      leave_type_name: b.hr_leave_types?.name,
      leave_type_code: b.hr_leave_types?.code,
      color_hex: b.hr_leave_types?.color_hex,
      is_paid: b.hr_leave_types?.is_paid,
      staff_name: b.staff ? [b.staff.first_name, b.staff.last_name].filter(Boolean).join(" ") : undefined,
      available: Math.max(0, Number(b.allocated) + Number(b.carried_forward) + Number(b.adjusted) - Number(b.used) - Number(b.pending)),
    })),
  };
}

export async function initializeLeaveBalancesForYear(
  schoolId: string,
  leaveYear: string,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<{ allocatedRows: number }>> {
  const [staffRes, typesRes] = await Promise.all([
    client.from("staff").select("id, gender").eq("school_id", schoolId).in("status", ["active", "probation", "on_leave"]).is("deleted_at", null),
    client.from("hr_leave_types").select("*").eq("school_id", schoolId).eq("is_active", true),
  ]);
  const rows: any[] = [];
  for (const st of staffRes.data || []) {
    for (const lt of typesRes.data || []) {
      if (lt.applicable_gender !== "all" && st.gender && lt.applicable_gender !== st.gender) continue;
      rows.push({
        school_id: schoolId,
        staff_id: st.id,
        leave_type_id: lt.id,
        leave_year: leaveYear,
        allocated: Number(lt.annual_quota || 0),
      });
    }
  }
  if (rows.length > 0) {
    await client.from("hr_leave_balances").upsert(rows, {
      onConflict: "school_id,staff_id,leave_type_id,leave_year",
      ignoreDuplicates: true,
    });
  }
  return { data: { allocatedRows: rows.length } };
}

export async function listLeaveRequests(
  schoolId: string,
  filters: { status?: string; staff_id?: string } = {},
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<HrLeaveRequest[]>> {
  let q = client
    .from("hr_leave_requests")
    .select("*, hr_leave_types(id, name, code, color_hex, is_paid), staff!hr_leave_requests_staff_id_fkey(id, employee_code, first_name, last_name, hr_departments!staff_department_id_fkey(name))")
    .eq("school_id", schoolId)
    .order("created_at", { ascending: false });
  if (filters.status && filters.status !== "all") q = q.eq("status", filters.status);
  if (filters.staff_id) q = q.eq("staff_id", filters.staff_id);

  const { data, error } = await q;
  if (error) return mapHrDbError(error, "Failed to load leave requests.");

  return {
    data: (data || []).map((r: any) => ({
      ...r,
      staff_name: r.staff ? [r.staff.first_name, r.staff.last_name].filter(Boolean).join(" ") : "Unknown",
      employee_code: r.staff?.employee_code || null,
      department_name: r.staff?.hr_departments?.name || null,
      leave_type_name: r.hr_leave_types?.name || null,
      leave_type_code: r.hr_leave_types?.code || null,
      is_paid: r.hr_leave_types?.is_paid,
      color_hex: r.hr_leave_types?.color_hex,
    })),
  };
}

export async function applyLeaveRequest(
  schoolId: string,
  userId: string | undefined,
  input: any,
  client: SupabaseClient = defaultSupabase,
  options: { canApplyForOthers?: boolean } = {}
): Promise<HrServiceResult<HrLeaveRequest>> {
  const totalDays = input.is_half_day ? 0.5 : countDaysInclusive(input.start_date, input.end_date);
  const leaveYear = input.start_date.slice(0, 4);

  // Verify staff record belongs to school and check self-submission boundary
  const { data: targetStaff } = await client
    .from("staff")
    .select("id, user_id")
    .eq("school_id", schoolId)
    .eq("id", input.staff_id)
    .maybeSingle();

  if (!targetStaff) {
    return { error: "Staff member not found in this school.", statusCode: 404 };
  }

  if (!options.canApplyForOthers && (!userId || targetStaff.user_id !== userId)) {
    return {
      error: "Forbidden: You can only submit leave requests for your own staff profile.",
      code: "FORBIDDEN",
      statusCode: 403,
    };
  }

  // Check overlapping pending/approved leave
  const { data: overlap } = await client
    .from("hr_leave_requests")
    .select("id")
    .eq("school_id", schoolId)
    .eq("staff_id", input.staff_id)
    .in("status", ["pending", "approved"])
    .lte("start_date", input.end_date)
    .gte("end_date", input.start_date)
    .limit(1);
  if (overlap && overlap.length > 0) {
    return { error: "An overlapping leave request already exists for these dates.", code: "OVERLAP", statusCode: 409 };
  }

  const { data: leaveType } = await client
    .from("hr_leave_types")
    .select("*")
    .eq("school_id", schoolId)
    .eq("id", input.leave_type_id)
    .maybeSingle();
  if (!leaveType) return { error: "Leave type not found.", statusCode: 404 };

  // Ensure balance row exists & check balance for paid limited leaves
  const { data: bal } = await client
    .from("hr_leave_balances")
    .select("*")
    .eq("school_id", schoolId)
    .eq("staff_id", input.staff_id)
    .eq("leave_type_id", input.leave_type_id)
    .eq("leave_year", leaveYear)
    .maybeSingle();

  let balanceRow = bal;
  if (!balanceRow) {
    const { data: createdBal } = await client
      .from("hr_leave_balances")
      .insert({
        school_id: schoolId,
        staff_id: input.staff_id,
        leave_type_id: input.leave_type_id,
        leave_year: leaveYear,
        allocated: Number(leaveType.annual_quota || 0),
      })
      .select("*")
      .single();
    balanceRow = createdBal;
  }

  if (leaveType.is_paid && Number(leaveType.annual_quota || 0) > 0 && balanceRow) {
    const available =
      Number(balanceRow.allocated) + Number(balanceRow.carried_forward) + Number(balanceRow.adjusted) - Number(balanceRow.used) - Number(balanceRow.pending);
    if (totalDays > available) {
      return {
        error: `Insufficient ${leaveType.name} balance (${available} days available, requested ${totalDays} days). Consider applying under Loss of Pay (LWP).`,
        code: "INSUFFICIENT_BALANCE",
        statusCode: 400,
      };
    }
  }

  const { data: inserted, error } = await client
    .from("hr_leave_requests")
    .insert({
      school_id: schoolId,
      staff_id: input.staff_id,
      leave_type_id: input.leave_type_id,
      leave_year: leaveYear,
      start_date: input.start_date,
      end_date: input.end_date,
      total_days: totalDays,
      is_half_day: Boolean(input.is_half_day),
      half_day_session: input.is_half_day ? input.half_day_session || "first_half" : null,
      reason: input.reason,
      handover_staff_id: input.handover_staff_id || null,
      status: "pending",
      applied_by: userId || null,
    })
    .select("*")
    .single();

  if (error || !inserted) return mapHrDbError(error, "Failed to submit leave request.");

  if (balanceRow) {
    await client
      .from("hr_leave_balances")
      .update({ pending: Number(balanceRow.pending || 0) + totalDays })
      .eq("id", balanceRow.id);
  }

  return { data: inserted as HrLeaveRequest };
}

export async function cancelLeaveRequest(
  schoolId: string,
  requestId: string,
  userId: string | undefined,
  comment?: string,
  client: SupabaseClient = defaultSupabase,
  options: { canCancelOthers?: boolean } = {}
): Promise<HrServiceResult<HrLeaveRequest>> {
  const { data: reqRow } = await client
    .from("hr_leave_requests")
    .select("*, staff:staff!hr_leave_requests_staff_id_fkey(user_id)")
    .eq("school_id", schoolId)
    .eq("id", requestId)
    .maybeSingle();

  if (!reqRow) return { error: "Leave request not found.", statusCode: 404 };

  const staffOwnerUserId = (reqRow as any).staff?.user_id;
  const isOwnRequest = Boolean(userId && (reqRow.applied_by === userId || staffOwnerUserId === userId));

  if (!options.canCancelOthers && !isOwnRequest) {
    return {
      error: "Forbidden: You can only cancel your own pending leave requests.",
      code: "FORBIDDEN",
      statusCode: 403,
    };
  }

  if (reqRow.status !== "pending" && !options.canCancelOthers) {
    return {
      error: "Only pending leave requests can be cancelled by the requester.",
      code: "INVALID_STATE_TRANSITION",
      statusCode: 400,
    };
  }

  return reviewLeaveRequest(schoolId, requestId, "cancelled", userId, comment, client, {
    allowSelfCancel: isOwnRequest,
  });
}

export async function reviewLeaveRequest(
  schoolId: string,
  requestId: string,
  decision: "approved" | "rejected" | "cancelled",
  reviewerId: string | undefined,
  comment?: string,
  client: SupabaseClient = defaultSupabase,
  options: { callerRole?: string; allowSelfCancel?: boolean } = {}
): Promise<HrServiceResult<HrLeaveRequest>> {
  const { data: reqRow } = await client
    .from("hr_leave_requests")
    .select("*, staff:staff!hr_leave_requests_staff_id_fkey(user_id)")
    .eq("school_id", schoolId)
    .eq("id", requestId)
    .maybeSingle();

  if (!reqRow) return { error: "Leave request not found.", statusCode: 404 };

  const prevStatus = reqRow.status;

  // Enforce strict state machine transitions
  if (prevStatus === "rejected" || prevStatus === "cancelled") {
    return { error: `Leave request is already ${prevStatus} and cannot be modified.`, code: "INVALID_STATE_TRANSITION", statusCode: 400 };
  }
  if (prevStatus === "approved" && decision !== "cancelled") {
    return { error: `Approved leave requests can only be cancelled, not ${decision}.`, code: "INVALID_STATE_TRANSITION", statusCode: 400 };
  }
  if (prevStatus === "pending" && !["approved", "rejected", "cancelled"].includes(decision)) {
    return { error: "Invalid leave review decision.", code: "INVALID_STATE_TRANSITION", statusCode: 400 };
  }

  // Enforce self-approval/self-rejection prohibition unless explicit business rule (school owner acting on own record)
  const staffUserId = (reqRow as any).staff?.user_id;
  const isRequesterSelf = Boolean(
    reviewerId && (staffUserId === reviewerId || reqRow.applied_by === reviewerId)
  );
  const normalizedCallerRole = (options.callerRole || "").toLowerCase().trim();
  const isOwner = normalizedCallerRole === "owner" || normalizedCallerRole === "super_admin";

  if ((decision === "approved" || decision === "rejected") && isRequesterSelf && !isOwner) {
    return {
      error: "Self-approval forbidden: staff members cannot approve or reject their own leave requests.",
      code: "SELF_APPROVAL_FORBIDDEN",
      statusCode: 403,
    };
  }

  // Prefer atomic transactional RPC when available on live/local Postgres
  if (typeof (client as any).rpc === "function") {
    try {
      const { data: rpcData, error: rpcErr } = await client.rpc("review_hr_leave_request", {
        p_school_id: schoolId,
        p_request_id: requestId,
        p_decision: decision,
        p_comment: comment || null,
      });

      if (!rpcErr && rpcData) {
        return { data: rpcData as HrLeaveRequest };
      }

      // If RPC exists and rejected the operation for security/business rules, surface error immediately
      if (rpcErr && rpcErr.code !== "PGRST202" && !rpcErr.message?.includes("Could not find the function")) {
        const mappedStatus = rpcErr.code === "42501" ? 403 : 400;
        return {
          error: rpcErr.message || "Leave review rejected.",
          code: rpcErr.code === "42501" ? "FORBIDDEN" : "LEAVE_REVIEW_ERROR",
          statusCode: mappedStatus,
        };
      }
    } catch {
      // Fall through only when running against mock clients without RPC support
    }
  }

  // Optimistic conditional transition (.eq('status', prevStatus)) prevents concurrent duplicate balance updates
  const { data: updated, error } = await client
    .from("hr_leave_requests")
    .update({
      status: decision,
      reviewed_by: decision === "cancelled" && options.allowSelfCancel ? null : reviewerId || null,
      reviewed_at: new Date().toISOString(),
      review_comment: comment || null,
    })
    .eq("school_id", schoolId)
    .eq("id", requestId)
    .eq("status", prevStatus)
    .select("*")
    .maybeSingle();

  if (error) return mapHrDbError(error, "Failed to update leave request.");
  if (!updated) {
    return {
      error: "Leave request state changed concurrently and was not re-processed.",
      code: "CONCURRENT_MODIFICATION",
      statusCode: 409,
    };
  }

  // Adjust leave balance once for this atomic transition
  const { data: bal } = await client
    .from("hr_leave_balances")
    .select("*")
    .eq("school_id", schoolId)
    .eq("staff_id", reqRow.staff_id)
    .eq("leave_type_id", reqRow.leave_type_id)
    .eq("leave_year", reqRow.leave_year)
    .maybeSingle();

  const days = Number(reqRow.total_days);
  if (bal) {
    let nextPending = Number(bal.pending || 0);
    let nextUsed = Number(bal.used || 0);

    if (prevStatus === "pending") {
      nextPending = Math.max(0, nextPending - days);
      if (decision === "approved") {
        nextUsed += days;
      }
    } else if (prevStatus === "approved" && decision === "cancelled") {
      nextUsed = Math.max(0, nextUsed - days);
    }

    await client
      .from("hr_leave_balances")
      .update({ pending: nextPending, used: nextUsed })
      .eq("id", bal.id);
  }

  // Sync approved dates into hr_attendance_records as 'on_leave' (or half_day)
  if (decision === "approved") {
    const dates = enumerateDates(reqRow.start_date, reqRow.end_date);
    const attStatus = reqRow.is_half_day ? "half_day" : "on_leave";
    await client.from("hr_attendance_records").upsert(
      dates.map((d) => ({
        school_id: schoolId,
        staff_id: reqRow.staff_id,
        attendance_date: d,
        status: attStatus,
        source: "leave_sync",
        remarks: `Approved leave: ${reqRow.reason}`,
        marked_by: reviewerId || null,
      })),
      { onConflict: "school_id,staff_id,attendance_date" }
    );
  }

  return { data: updated as HrLeaveRequest };
}
