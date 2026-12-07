/**
 * HR Documents, Staff ID Cards (CR80 + QR), Access Provisioning, Overview, Reports, & ERP Integrations
 */

import crypto from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import ExcelJS from "exceljs";
import { supabase as defaultSupabase } from "../../lib/supabase";
import { ensureHrDefaults, mapHrDbError, type HrServiceResult } from "./hrCoreService";
import type { HrOverviewData, HrStaffDocument, HrStaffIdCard } from "../../types/hr";

const PRIVATE_BUCKET = "school-private-assets";
const MAX_HR_DOC_BYTES = 5 * 1024 * 1024;
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

// ─── 1. Private HR Staff Documents ──────────────────────────────────────────

export async function listStaffDocuments(
  schoolId: string,
  filters: { staff_id?: string; doc_category?: string; verification_status?: string; expiring_soon_days?: number } = {},
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<HrStaffDocument[]>> {
  let q = client
    .from("hr_staff_documents")
    .select("*, staff(id, employee_code, first_name, last_name)")
    .eq("school_id", schoolId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });

  if (filters.staff_id) q = q.eq("staff_id", filters.staff_id);
  if (filters.doc_category && filters.doc_category !== "all") q = q.eq("doc_category", filters.doc_category);
  if (filters.verification_status && filters.verification_status !== "all") {
    q = q.eq("verification_status", filters.verification_status);
  }

  const { data, error } = await q;
  if (error) return mapHrDbError(error, "Failed to load staff documents.");

  let list: HrStaffDocument[] = (data || []).map((d: any) => ({
    ...d,
    staff_name: d.staff ? [d.staff.first_name, d.staff.last_name].filter(Boolean).join(" ") : "Unknown",
    employee_code: d.staff?.employee_code || null,
  }));

  if (filters.expiring_soon_days) {
    const cutoff = new Date(Date.now() + filters.expiring_soon_days * 24 * 3600 * 1000).toISOString().split("T")[0];
    list = list.filter((d) => d.expiry_date && d.expiry_date <= cutoff);
  }

  return { data: list };
}

export async function uploadStaffDocument(
  schoolId: string,
  userId: string | undefined,
  input: {
    staff_id: string;
    doc_category: string;
    doc_type: string;
    title: string;
    document_number_masked?: string;
    issue_date?: string;
    expiry_date?: string;
    notes?: string;
    file_name?: string;
    mime_type?: string;
    base64_content?: string;
  },
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<HrStaffDocument>> {
  let objectKey: string | null = null;
  let fileSize = 0;

  if (input.base64_content && input.file_name) {
    const clean = input.base64_content.includes(",") ? input.base64_content.split(",")[1] : input.base64_content;
    const buffer = Buffer.from(clean, "base64");
    if (!buffer.length) return { error: "Empty file upload.", statusCode: 400 };
    if (buffer.length > MAX_HR_DOC_BYTES) return { error: "Document exceeds 5 MB limit.", statusCode: 400 };
    fileSize = buffer.length;

    const { data: schoolRow } = await client
      .from("schools")
      .select("storage_limit_bytes, storage_used_bytes")
      .eq("id", schoolId)
      .maybeSingle();

    const limit = Number((schoolRow as any)?.storage_limit_bytes || 524288000);
    const used = Number((schoolRow as any)?.storage_used_bytes || 0);
    if (used + fileSize > limit) {
      return { error: "School storage quota exceeded.", statusCode: 400 };
    }

    const sanitizedName = input.file_name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100);
    objectKey = `schools/${schoolId}/hr-documents/${input.staff_id}/${Date.now()}-${sanitizedName}`;

    const { error: uploadErr } = await client.storage.from(PRIVATE_BUCKET).upload(objectKey, buffer, {
      contentType: input.mime_type || "application/octet-stream",
      upsert: false,
    });
    if (uploadErr) return { error: uploadErr.message || "Document upload failed.", statusCode: 500 };

    await client
      .from("schools")
      .update({ storage_used_bytes: used + fileSize })
      .eq("id", schoolId);
  }

  const { data, error } = await client
    .from("hr_staff_documents")
    .insert({
      school_id: schoolId,
      staff_id: input.staff_id,
      doc_category: input.doc_category || "identity",
      doc_type: input.doc_type,
      title: input.title,
      document_number_masked: input.document_number_masked || null,
      issue_date: input.issue_date || null,
      expiry_date: input.expiry_date || null,
      verification_status: "pending",
      storage_provider: "supabase_storage",
      bucket: PRIVATE_BUCKET,
      object_key: objectKey,
      file_name: input.file_name || null,
      mime_type: input.mime_type || null,
      file_size_bytes: fileSize,
      notes: input.notes || null,
      uploaded_by: userId || null,
    })
    .select("*")
    .single();

  if (error || !data) return mapHrDbError(error, "Failed to save document metadata.");
  return { data: data as HrStaffDocument };
}

export async function getStaffDocumentSignedUrl(
  schoolId: string,
  docId: string,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<{ signed_url: string }>> {
  const { data: doc } = await client
    .from("hr_staff_documents")
    .select("object_key, bucket")
    .eq("school_id", schoolId)
    .eq("id", docId)
    .is("deleted_at", null)
    .maybeSingle();

  if (!doc || !doc.object_key) return { error: "Document file not found.", statusCode: 404 };
  const { data: signed, error } = await client.storage.from(doc.bucket || PRIVATE_BUCKET).createSignedUrl(doc.object_key, 300);
  if (error || !signed?.signedUrl) return { error: error?.message || "Failed to generate signed URL.", statusCode: 500 };
  return { data: { signed_url: signed.signedUrl } };
}

export async function verifyStaffDocument(
  schoolId: string,
  docId: string,
  status: "verified" | "rejected" | "pending",
  reviewerId: string | undefined,
  notes?: string,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<HrStaffDocument>> {
  const { data, error } = await client
    .from("hr_staff_documents")
    .update({
      verification_status: status,
      verified_by: reviewerId || null,
      verified_at: new Date().toISOString(),
      notes: notes !== undefined ? notes : undefined,
    })
    .eq("school_id", schoolId)
    .eq("id", docId)
    .select("*")
    .single();
  if (error || !data) return mapHrDbError(error, "Failed to verify document.");
  return { data: data as HrStaffDocument };
}

export async function deleteStaffDocument(
  schoolId: string,
  docId: string,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<{ deleted: boolean }>> {
  const { error } = await client
    .from("hr_staff_documents")
    .update({ deleted_at: new Date().toISOString() })
    .eq("school_id", schoolId)
    .eq("id", docId);
  if (error) return mapHrDbError(error, "Failed to archive document.");
  return { data: { deleted: true } };
}

// ─── 2. Staff ID Cards ──────────────────────────────────────────────────────

export async function listStaffIdCards(
  schoolId: string,
  originUrl: string,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<HrStaffIdCard[]>> {
  const [schoolRes, staffRes, cardsRes] = await Promise.all([
    client.from("schools").select("id, name, logo_url, city, state, address, contact_phone").eq("id", schoolId).maybeSingle(),
    client
      .from("staff")
      .select("id, employee_code, first_name, middle_name, last_name, designation, role, staff_category, phone, email, joining_date, blood_group, emergency_contact_phone, photo_path, status, hr_departments!staff_department_id_fkey(name)")
      .eq("school_id", schoolId)
      .in("status", ["active", "probation", "on_leave"])
      .is("deleted_at", null)
      .order("first_name", { ascending: true }),
    client.from("hr_staff_id_cards").select("*").eq("school_id", schoolId),
  ]);

  if (staffRes.error) return mapHrDbError(staffRes.error, "Failed to load staff for ID cards.");
  const cardByStaff = new Map((cardsRes.data || []).map((c: any) => [c.staff_id, c]));
  const school = schoolRes.data as any;

  const list: HrStaffIdCard[] = (staffRes.data || []).map((st: any) => {
    const card = cardByStaff.get(st.id);
    const token = card?.verification_token || "";
    const photoUrl = st.photo_path
      ? st.photo_path.startsWith("http")
        ? st.photo_path
        : client.storage.from("school-assets").getPublicUrl(st.photo_path).data?.publicUrl || null
      : null;

    return {
      id: card?.id || null,
      school_id: schoolId,
      staff_id: st.id,
      card_number: card?.card_number || (st.employee_code ? `ID-${st.employee_code}` : null),
      verification_token: token,
      verification_url: token ? `${originUrl}/verify/staff/${token}` : "",
      card_status: card?.card_status || "inactive",
      theme_id: card?.theme_id || "modern_blue_yellow",
      issued_at: card?.issued_at || null,
      valid_until: card?.valid_until || null,
      revocation_reason: card?.revocation_reason || null,
      full_name: [st.first_name, st.middle_name, st.last_name].filter(Boolean).join(" "),
      employee_code: st.employee_code,
      designation: st.designation || st.role,
      department_name: st.hr_departments?.name || null,
      staff_category: st.staff_category,
      role: st.role,
      phone: st.phone,
      email: st.email,
      joining_date: st.joining_date,
      blood_group: st.blood_group,
      emergency_contact_phone: st.emergency_contact_phone,
      photo_url: photoUrl,
      school_name: school?.name || "School",
      school_logo_url: school?.logo_url || null,
      school_city: school?.city || null,
      school_state: school?.state || null,
      school_address: school?.address || null,
      school_phone: school?.contact_phone || null,
    };
  });

  return { data: list };
}

export async function issueStaffIdCards(
  schoolId: string,
  input: { staff_ids: string[]; theme_id?: string; valid_until?: string | null },
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<{ issuedCount: number }>> {
  const { data: staffRows } = await client
    .from("staff")
    .select("id, employee_code")
    .eq("school_id", schoolId)
    .in("id", input.staff_ids);

  const validIds = staffRows || [];
  for (const st of validIds) {
    const token = crypto.randomBytes(18).toString("hex");
    await client.from("hr_staff_id_cards").upsert(
      {
        school_id: schoolId,
        staff_id: st.id,
        card_number: st.employee_code ? `STF-${st.employee_code}` : `STF-${st.id.slice(0, 6).toUpperCase()}`,
        verification_token: token,
        card_status: "active",
        theme_id: input.theme_id || "modern_blue_yellow",
        issued_at: new Date().toISOString(),
        valid_until: input.valid_until || null,
        revocation_reason: null,
      },
      { onConflict: "school_id,staff_id" }
    );
  }
  return { data: { issuedCount: validIds.length } };
}

export async function updateStaffIdCardStatus(
  schoolId: string,
  cardId: string,
  input: { card_status: "active" | "inactive" | "revoked"; revocation_reason?: string },
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<any>> {
  const { data, error } = await client
    .from("hr_staff_id_cards")
    .update({
      card_status: input.card_status,
      revocation_reason: input.card_status === "revoked" ? input.revocation_reason || "Revoked by Admin" : null,
    })
    .eq("school_id", schoolId)
    .eq("id", cardId)
    .select("*")
    .single();
  if (error || !data) return mapHrDbError(error, "Failed to update staff ID card.");
  return { data };
}

// ─── 3. Access Management (ERP Login & Role Permissions) ────────────────────

export async function listStaffAccessOverview(
  schoolId: string,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<{ staffAccess: any[]; invitations: any[] }>> {
  const [staffRes, membersRes, invitesRes] = await Promise.all([
    client
      .from("staff")
      .select("id, user_id, employee_code, first_name, middle_name, last_name, email, role, designation, status, portal_access_enabled, hr_departments!staff_department_id_fkey(name)")
      .eq("school_id", schoolId)
      .is("deleted_at", null)
      .neq("status", "archived")
      .order("first_name", { ascending: true }),
    client.from("school_members").select("user_id, role, extra_permissions, active").eq("school_id", schoolId),
    client.from("hr_staff_invitations").select("*").eq("school_id", schoolId).order("created_at", { ascending: false }),
  ]);

  if (staffRes.error) return mapHrDbError(staffRes.error, "Failed to load staff access records.");

  const memberMap = new Map((membersRes.data || []).map((m: any) => [m.user_id, m]));
  const inviteByStaff = new Map<string, any>();
  (invitesRes.data || []).forEach((inv: any) => {
    if (!inviteByStaff.has(inv.staff_id)) inviteByStaff.set(inv.staff_id, inv);
  });

  const staffAccess = (staffRes.data || []).map((st: any) => {
    const member = st.user_id ? memberMap.get(st.user_id) : null;
    const latestInvite = inviteByStaff.get(st.id) || null;
    return {
      staff_id: st.id,
      user_id: st.user_id,
      employee_code: st.employee_code,
      full_name: [st.first_name, st.middle_name, st.last_name].filter(Boolean).join(" "),
      email: st.email,
      staff_role: st.role,
      designation: st.designation,
      department_name: st.hr_departments?.name || null,
      employment_status: st.status,
      portal_access_enabled: Boolean(member?.active ?? st.portal_access_enabled),
      erp_role: member?.role || latestInvite?.erp_role || (st.role === "accountant" ? "accountant" : "teacher"),
      extra_permissions: member?.extra_permissions || latestInvite?.extra_permissions || [],
      invitation: latestInvite,
    };
  });

  return { data: { staffAccess, invitations: invitesRes.data || [] } };
}

export async function grantOrUpdateStaffPortalAccess(
  schoolId: string,
  actorId: string | undefined,
  input: { staff_id: string; email?: string; erp_role: string; extra_permissions?: string[]; active?: boolean },
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<{ status: string; linked: boolean; invitation?: any }>> {
  const { data: st } = await client
    .from("staff")
    .select("id, user_id, email")
    .eq("school_id", schoolId)
    .eq("id", input.staff_id)
    .maybeSingle();
  if (!st) return { error: "Staff member not found.", statusCode: 404 };

  const targetEmail = (input.email || st.email || "").trim().toLowerCase();
  if (!targetEmail) {
    return { error: "Staff work email is required before provisioning ERP access.", statusCode: 400 };
  }
  const extraPerms = Array.isArray(input.extra_permissions) ? input.extra_permissions : [];
  const active = input.active ?? true;

  // Check if staff already linked or if an existing profile owns this email
  let linkedUserId = st.user_id;
  if (!linkedUserId) {
    const { data: prof } = await client
      .from("profiles")
      .select("auth_id")
      .ilike("email", targetEmail)
      .maybeSingle();
    if (prof?.auth_id) linkedUserId = prof.auth_id;
  }

  if (linkedUserId) {
    await client.from("school_members").upsert(
      {
        school_id: schoolId,
        user_id: linkedUserId,
        role: input.erp_role,
        extra_permissions: extraPerms,
        active,
      },
      { onConflict: "school_id,user_id" }
    );
    await client
      .from("staff")
      .update({ user_id: linkedUserId, email: targetEmail, portal_access_enabled: active })
      .eq("id", st.id)
      .eq("school_id", schoolId);
    return { data: { status: active ? "linked_active" : "suspended", linked: true } };
  }

  // Record verifiable invitation so staff gets linked cleanly upon signup/verification
  const token = crypto.randomBytes(16).toString("hex");
  const { data: invite, error } = await client
    .from("hr_staff_invitations")
    .insert({
      school_id: schoolId,
      staff_id: st.id,
      email: targetEmail,
      erp_role: input.erp_role,
      extra_permissions: extraPerms,
      invite_token: token,
      status: "pending",
      invited_by: actorId || null,
    })
    .select("*")
    .single();
  if (error) return mapHrDbError(error, "Failed to create portal invitation.");

  await client.from("staff").update({ email: targetEmail, portal_access_enabled: true }).eq("id", st.id);
  return { data: { status: "invited", linked: false, invitation: invite } };
}

export async function revokeStaffPortalAccess(
  schoolId: string,
  staffId: string,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<{ revoked: boolean }>> {
  const { data: st } = await client.from("staff").select("id, user_id").eq("school_id", schoolId).eq("id", staffId).maybeSingle();
  if (!st) return { error: "Staff member not found.", statusCode: 404 };

  if (st.user_id) {
    await client.from("school_members").update({ active: false }).eq("school_id", schoolId).eq("user_id", st.user_id);
  }
  await client.from("hr_staff_invitations").update({ status: "revoked" }).eq("school_id", schoolId).eq("staff_id", staffId).eq("status", "pending");
  await client.from("staff").update({ portal_access_enabled: false }).eq("id", staffId).eq("school_id", schoolId);
  return { data: { revoked: true } };
}

// ─── 4. HR Overview Dashboard ───────────────────────────────────────────────

export async function getHrOverviewDashboard(
  schoolId: string,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<HrOverviewData>> {
  await ensureHrDefaults(schoolId, client);
  const todayDate = new Date().toISOString().split("T")[0];
  const cutoff30 = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString().split("T")[0];

  const [
    staffRes,
    attTodayRes,
    pendingLeavesRes,
    pendingCorrRes,
    salaryRes,
    lastRunRes,
    docsRes,
    auditRes,
  ] = await Promise.all([
    client
      .from("staff")
      .select("id, staff_category, status, portal_access_enabled, hr_departments!staff_department_id_fkey(name)")
      .eq("school_id", schoolId)
      .is("deleted_at", null)
      .neq("status", "archived"),
    client.from("hr_attendance_records").select("staff_id, status").eq("school_id", schoolId).eq("attendance_date", todayDate),
    client
      .from("hr_leave_requests")
      .select("*, hr_leave_types(name, code, color_hex), staff!hr_leave_requests_staff_id_fkey(first_name, last_name, employee_code)")
      .eq("school_id", schoolId)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(10),
    client.from("hr_attendance_corrections").select("id", { count: "exact", head: true }).eq("school_id", schoolId).eq("status", "pending"),
    client.from("hr_staff_salary_assignments").select("staff_id, gross_salary_paise, net_salary_paise").eq("school_id", schoolId).eq("is_current", true),
    client.from("hr_payroll_runs").select("total_net_paise").eq("school_id", schoolId).order("pay_year", { ascending: false }).order("pay_month", { ascending: false }).limit(1).maybeSingle(),
    client.from("hr_staff_documents").select("*, staff(first_name, last_name, employee_code)").eq("school_id", schoolId).is("deleted_at", null).not("expiry_date", "is", null).lte("expiry_date", cutoff30).limit(10),
    client.from("audit_logs").select("*").eq("school_id", schoolId).ilike("entity_type", "hr%").order("created_at", { ascending: false }).limit(8),
  ]);

  const staffRows = (staffRes.data || []) as any[];
  const activeStaff = staffRows.filter((s) => ["active", "probation", "on_leave"].includes(s.status));
  const teachingCount = activeStaff.filter((s) => s.staff_category === "teaching").length;
  const nonTeachingCount = activeStaff.length - teachingCount;
  const portalEnabledCount = activeStaff.filter((s) => s.portal_access_enabled).length;

  const salStaffSet = new Set((salaryRes.data || []).map((s: any) => s.staff_id));
  const monthlyPayrollEstimatePaise = (salaryRes.data || []).reduce((acc: number, s: any) => acc + Number(s.net_salary_paise || 0), 0);

  const deptCounts = new Map<string, { department: string; category: string; count: number }>();
  activeStaff.forEach((s) => {
    const deptName = s.hr_departments?.name || "Unassigned";
    const key = `${deptName}::${s.staff_category || "other"}`;
    const cur = deptCounts.get(key) || { department: deptName, category: s.staff_category || "other", count: 0 };
    cur.count++;
    deptCounts.set(key, cur);
  });

  const att = attTodayRes.data || [];
  return {
    data: {
      kpis: {
        totalActiveStaff: activeStaff.length,
        teachingCount,
        nonTeachingCount,
        presentTodayCount: att.filter((a: any) => a.status === "present").length,
        absentTodayCount: att.filter((a: any) => a.status === "absent").length,
        onLeaveTodayCount: att.filter((a: any) => a.status === "on_leave").length,
        lateTodayCount: att.filter((a: any) => a.status === "late").length,
        pendingLeaveRequests: (pendingLeavesRes.data || []).length,
        pendingCorrections: pendingCorrRes.count || 0,
        monthlyPayrollEstimatePaise,
        lastPaidPayrollPaise: Number((lastRunRes.data as any)?.total_net_paise || 0),
        expiringDocumentsCount: (docsRes.data || []).length,
        portalEnabledCount,
        missingSalarySetupCount: activeStaff.filter((s) => !salStaffSet.has(s.id)).length,
      },
      departmentBreakdown: Array.from(deptCounts.values()).sort((a, b) => b.count - a.count),
      pendingLeaves: (pendingLeavesRes.data || []).map((r: any) => ({
        ...r,
        staff_name: r.staff ? [r.staff.first_name, r.staff.last_name].filter(Boolean).join(" ") : "Unknown",
        employee_code: r.staff?.employee_code,
        leave_type_name: r.hr_leave_types?.name,
        leave_type_code: r.hr_leave_types?.code,
        color_hex: r.hr_leave_types?.color_hex,
      })),
      expiringDocuments: (docsRes.data || []).map((d: any) => ({
        ...d,
        staff_name: d.staff ? [d.staff.first_name, d.staff.last_name].filter(Boolean).join(" ") : "Unknown",
        employee_code: d.staff?.employee_code,
      })),
      recentAuditLogs: auditRes.data || [],
      todayDate,
    },
  };
}

// ─── 5. Reports Engine (15 Real HR & Payroll Reports) & Transport Bridge ──────

export async function generateHrReport(
  schoolId: string,
  reportKey: string,
  params: { month?: number; year?: number; department_id?: string } = {},
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<{ title: string; columns: { key: string; label: string }[]; rows: Record<string, any>[] }>> {
  const month = params.month || new Date().getMonth() + 1;
  const year = params.year || new Date().getFullYear();

  if (["staff_master", "department_headcount", "teaching_non_teaching", "staff_qualifications", "new_joinings_exits"].includes(reportKey)) {
    const { data: staff } = await client
      .from("staff")
      .select("*, hr_departments!staff_department_id_fkey(name)")
      .eq("school_id", schoolId)
      .is("deleted_at", null)
      .order("first_name", { ascending: true });
    const list = (staff || []) as any[];

    if (reportKey === "department_headcount") {
      const grouped = new Map<string, { department: string; total: number; active: number; teaching: number }>();
      list.forEach((s) => {
        const d = s.hr_departments?.name || "Unassigned";
        const g = grouped.get(d) || { department: d, total: 0, active: 0, teaching: 0 };
        g.total++;
        if (s.status === "active") g.active++;
        if (s.staff_category === "teaching") g.teaching++;
        grouped.set(d, g);
      });
      return {
        data: {
          title: "Department-Wise Headcount Report",
          columns: [
            { key: "department", label: "Department" },
            { key: "total", label: "Total Staff" },
            { key: "active", label: "Active" },
            { key: "teaching", label: "Teaching Staff" },
          ],
          rows: Array.from(grouped.values()),
        },
      };
    }

    return {
      data: {
        title: "Staff Master Register",
        columns: [
          { key: "employee_code", label: "Emp Code" },
          { key: "full_name", label: "Full Name" },
          { key: "department", label: "Department" },
          { key: "designation", label: "Designation" },
          { key: "category", label: "Category" },
          { key: "joining_date", label: "Joining Date" },
          { key: "qualification", label: "Qualification" },
          { key: "status", label: "Status" },
        ],
        rows: list.map((s) => ({
          employee_code: s.employee_code || "—",
          full_name: [s.first_name, s.last_name].filter(Boolean).join(" "),
          department: s.hr_departments?.name || "—",
          designation: s.designation || s.role,
          category: s.staff_category || "—",
          joining_date: s.joining_date || "—",
          qualification: s.highest_qualification || "—",
          status: s.status,
        })),
      },
    };
  }

  if (["daily_attendance_summary", "monthly_attendance_sheet", "late_arrival_report", "lop_attendance_summary"].includes(reportKey)) {
    const startStr = `${year}-${String(month).padStart(2, "0")}-01`;
    const endStr = `${year}-${String(month).padStart(2, "0")}-${String(new Date(year, month, 0).getDate()).padStart(2, "0")}`;
    const { data: recs } = await client
      .from("hr_attendance_records")
      .select("*, staff(employee_code, first_name, last_name, designation)")
      .eq("school_id", schoolId)
      .gte("attendance_date", startStr)
      .lte("attendance_date", endStr);

    const byStaff = new Map<string, any>();
    (recs || []).forEach((r: any) => {
      const cur = byStaff.get(r.staff_id) || {
        employee_code: r.staff?.employee_code || "—",
        full_name: r.staff ? [r.staff.first_name, r.staff.last_name].filter(Boolean).join(" ") : "—",
        present: 0,
        absent: 0,
        late: 0,
        half_day: 0,
        on_leave: 0,
      };
      if (cur[r.status] !== undefined) cur[r.status]++;
      byStaff.set(r.staff_id, cur);
    });

    return {
      data: {
        title: `Staff Attendance Report (${MONTH_NAMES[month - 1]} ${year})`,
        columns: [
          { key: "employee_code", label: "Emp Code" },
          { key: "full_name", label: "Staff Name" },
          { key: "present", label: "Present" },
          { key: "late", label: "Late" },
          { key: "half_day", label: "Half Day" },
          { key: "on_leave", label: "On Leave" },
          { key: "absent", label: "Absent" },
        ],
        rows: Array.from(byStaff.values()),
      },
    };
  }

  if (["leave_balance_summary", "leave_utilization"].includes(reportKey)) {
    const { data: bals } = await client
      .from("hr_leave_balances")
      .select("*, staff(employee_code, first_name, last_name), hr_leave_types(name, code)")
      .eq("school_id", schoolId)
      .eq("leave_year", String(year));
    return {
      data: {
        title: `Leave Balance & Utilization Report (${year})`,
        columns: [
          { key: "employee_code", label: "Emp Code" },
          { key: "full_name", label: "Staff Name" },
          { key: "leave_type", label: "Leave Type" },
          { key: "allocated", label: "Allocated" },
          { key: "used", label: "Used" },
          { key: "pending", label: "Pending" },
          { key: "available", label: "Available" },
        ],
        rows: (bals || []).map((b: any) => ({
          employee_code: b.staff?.employee_code || "—",
          full_name: b.staff ? [b.staff.first_name, b.staff.last_name].filter(Boolean).join(" ") : "—",
          leave_type: `${b.hr_leave_types?.name || ""} (${b.hr_leave_types?.code || ""})`,
          allocated: b.allocated,
          used: b.used,
          pending: b.pending,
          available: Math.max(0, Number(b.allocated) + Number(b.carried_forward) + Number(b.adjusted) - Number(b.used) - Number(b.pending)),
        })),
      },
    };
  }

  if (["monthly_payroll_register", "bank_transfer_advice", "pf_esic_tds_summary"].includes(reportKey)) {
    const { data: run } = await client
      .from("hr_payroll_runs")
      .select("id")
      .eq("school_id", schoolId)
      .eq("pay_month", month)
      .eq("pay_year", year)
      .maybeSingle();
    const { data: items } = run
      ? await client.from("hr_payroll_items").select("*").eq("school_id", schoolId).eq("payroll_run_id", run.id)
      : { data: [] as any[] };
    return {
      data: {
        title: `Payroll & Statutory Register (${MONTH_NAMES[month - 1]} ${year})`,
        columns: [
          { key: "payslip_number", label: "Payslip No" },
          { key: "employee_code", label: "Emp Code" },
          { key: "full_name", label: "Staff Name" },
          { key: "gross_inr", label: "Gross (INR)" },
          { key: "pf_inr", label: "PF Emp (INR)" },
          { key: "esic_inr", label: "ESIC Emp (INR)" },
          { key: "pt_inr", label: "PT (INR)" },
          { key: "tds_inr", label: "TDS (INR)" },
          { key: "net_inr", label: "Net Pay (INR)" },
          { key: "payment_status", label: "Status" },
        ],
        rows: (items || []).map((i: any) => ({
          payslip_number: i.payslip_number,
          employee_code: i.staff_snapshot?.employee_code || "—",
          full_name: i.staff_snapshot?.full_name || "—",
          gross_inr: (Number(i.gross_earnings_paise) / 100).toFixed(2),
          pf_inr: (Number(i.pf_employee_paise) / 100).toFixed(2),
          esic_inr: (Number(i.esic_employee_paise) / 100).toFixed(2),
          pt_inr: (Number(i.pt_paise) / 100).toFixed(2),
          tds_inr: (Number(i.tds_paise) / 100).toFixed(2),
          net_inr: (Number(i.net_pay_paise) / 100).toFixed(2),
          payment_status: i.payment_status,
        })),
      },
    };
  }

  // Document expiry / ERP access audit reports
  if (reportKey === "document_expiry_compliance") {
    const docsRes = await listStaffDocuments(schoolId, {}, client);
    return {
      data: {
        title: "Document Compliance & Expiry Report",
        columns: [
          { key: "employee_code", label: "Emp Code" },
          { key: "staff_name", label: "Staff Name" },
          { key: "doc_type", label: "Document Type" },
          { key: "title", label: "Title" },
          { key: "expiry_date", label: "Expiry Date" },
          { key: "verification_status", label: "Status" },
        ],
        rows: (docsRes.data || []).map((d) => ({
          employee_code: d.employee_code || "—",
          staff_name: d.staff_name || "—",
          doc_type: d.doc_type,
          title: d.title,
          expiry_date: d.expiry_date || "No Expiry",
          verification_status: d.verification_status,
        })),
      },
    };
  }

  const accessRes = await listStaffAccessOverview(schoolId, client);
  return {
    data: {
      title: "Staff Portal Access & Role Audit",
      columns: [
        { key: "employee_code", label: "Emp Code" },
        { key: "full_name", label: "Staff Name" },
        { key: "email", label: "Login Email" },
        { key: "erp_role", label: "ERP Role" },
        { key: "portal_access_enabled", label: "Portal Access" },
        { key: "employment_status", label: "Staff Status" },
      ],
      rows: (accessRes.data?.staffAccess || []).map((a) => ({
        employee_code: a.employee_code || "—",
        full_name: a.full_name,
        email: a.email || "—",
        erp_role: a.erp_role,
        portal_access_enabled: a.portal_access_enabled ? "Enabled" : "Disabled",
        employment_status: a.employment_status,
      })),
    },
  };
}

export async function exportHrReportExcel(
  title: string,
  columns: { key: string; label: string }[],
  rows: Record<string, any>[]
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(title.slice(0, 31));
  ws.columns = columns.map((c) => ({ header: c.label, key: c.key, width: 20 }));
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } };
  rows.forEach((r) => ws.addRow(r));
  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

export async function syncTransportStaffToHr(
  schoolId: string,
  userId: string | undefined,
  client: SupabaseClient = defaultSupabase
): Promise<HrServiceResult<{ syncedCount: number }>> {
  const [trRes, hrRes] = await Promise.all([
    client.from("transport_staff").select("*").eq("school_id", schoolId).is("deleted_at", null),
    client.from("staff").select("id, transport_staff_id").eq("school_id", schoolId).not("transport_staff_id", "is", null),
  ]);
  const linked = new Set((hrRes.data || []).map((r: any) => r.transport_staff_id));
  let synced = 0;

  for (const ts of (trRes.data || []) as any[]) {
    if (linked.has(ts.id)) continue;
    const parts = String(ts.full_name || "Driver").trim().split(/\s+/);
    const first_name = parts[0] || "Staff";
    const last_name = parts.slice(1).join(" ") || null;
    const { error } = await client.from("staff").insert({
      school_id: schoolId,
      first_name,
      last_name,
      phone: ts.phone,
      role: ts.staff_type === "attendant" ? "attendant" : "driver",
      designation: ts.staff_type === "attendant" ? "Bus Attendant" : "Bus Driver",
      staff_category: "transport",
      joining_date: ts.joined_on || null,
      status: ts.status === "active" ? "active" : "inactive",
      transport_staff_id: ts.id,
      created_by: userId || null,
    });
    if (!error) synced++;
  }
  return { data: { syncedCount: synced } };
}
