/**
 * Verification Suite: Multi-Tenant School Authorization & School Switcher Isolation
 * Run: npx tsx tests/test-school-authorization-isolation.ts
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { Request, Response } from "express";
import {
  resolveRequestedSchoolAccess,
  resolveVerifiedAuthorizedSchools,
} from "../src/lib/schoolAuthorization";
import { requireSchoolContext } from "../src/middleware/auth";
import { getAuthenticatedSupabaseClient } from "../src/middleware/masterAdminAuth";
import {
  clearTenantLocalCaches,
  getAuthorizedSchoolsForUser,
  getSchoolForCurrentUser,
} from "../src/services/schoolService";

const PEACE_SCHOOL = {
  id: "b70261ef-37f1-46c8-a148-2c496a9d33a8",
  name: "Peace Convent School",
  subdomain: "peace-convent-school1",
  school_type: "K-12",
  affiliation_board: "CBSE",
  official_email: "info@peaceconvent.in",
  contact_phone: "+91-9800000001",
  address: "Main Road",
  city: "Lucknow",
  district: "Lucknow",
  state: "Uttar Pradesh",
  pin_code: "226001",
  onboarding_completed: true,
  onboarding_step: 10,
  created_by: "62f0436b-8e83-46ca-8716-7814f8699a09",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const GREEN_VALLEY_SCHOOL = {
  id: "420fe0cf-adb4-4ff6-8f6f-d2aa1b407974",
  name: "Green Valley Public School",
  subdomain: "green-valley",
  school_type: "K-12",
  affiliation_board: "CBSE",
  official_email: "info@greenvalley.in",
  contact_phone: "+91-9800000002",
  address: "Park Avenue",
  city: "Kanpur",
  district: "Kanpur",
  state: "Uttar Pradesh",
  pin_code: "208001",
  onboarding_completed: true,
  onboarding_step: 10,
  created_by: "10fdeaba-e76f-4aea-a409-71e431560119",
  created_at: "2026-01-02T00:00:00Z",
  updated_at: "2026-01-02T00:00:00Z",
};

const SECOND_BRANCH_SCHOOL = {
  ...PEACE_SCHOOL,
  id: "c9999999-37f1-46c8-a148-2c496a9d33a8",
  name: "Apex Academy Branch",
  subdomain: "apex-branch",
  created_by: "10fdeaba-e76f-4aea-a409-71e431560119",
};

const RASHID_USER_ID = PEACE_SCHOOL.created_by;
const KHAQAN_USER_ID = GREEN_VALLEY_SCHOOL.created_by;

function createMockSupabaseForDataset(dataset: {
  schools: any[];
  schoolMembers: any[];
  profiles: any[];
}) {
  return {
    from(table: string) {
      let filters: Array<(row: any) => boolean> = [];
      let singleMode = false;

      const execute = () => {
        let rows =
          table === "schools"
            ? [...dataset.schools]
            : table === "school_members"
            ? [...dataset.schoolMembers]
            : table === "profiles"
            ? [...dataset.profiles]
            : [];

        for (const f of filters) {
          rows = rows.filter(f);
        }

        if (singleMode) {
          return Promise.resolve({ data: rows[0] ?? null, error: null });
        }
        return Promise.resolve({ data: rows, error: null });
      };

      const chain: any = {
        select: () => chain,
        eq(col: string, val: any) {
          filters.push((row) => row?.[col] === val);
          return chain;
        },
        in(col: string, vals: any[]) {
          const set = new Set(vals);
          filters.push((row) => set.has(row?.[col]));
          return chain;
        },
        maybeSingle() {
          singleMode = true;
          return execute();
        },
        then(onFulfilled: any, onRejected: any) {
          return execute().then(onFulfilled, onRejected);
        },
      };
      return chain;
    },
  } as any;
}

function createMemoryLocalStorage() {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    getItem(k: string) {
      return store.has(k) ? store.get(k)! : null;
    },
    setItem(k: string, v: string) {
      store.set(k, String(v));
    },
    removeItem(k: string) {
      store.delete(k);
    },
    clear() {
      store.clear();
    },
  };
}

function createMockResponse() {
  let statusCode = 200;
  let body: any = null;
  const res: any = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: any) {
      body = payload;
      return res;
    },
    getStatus: () => statusCode,
    getBody: () => body,
  };
  return res as Response & { getStatus: () => number; getBody: () => any };
}

async function run() {
  console.log("Running Multi-Tenant School Authorization & Switcher Isolation Tests...\n");

  // 1. Single-school admin (Rashid Khan) only resolves Peace Convent School
  const dbWithBothSchools = createMockSupabaseForDataset({
    schools: [PEACE_SCHOOL, GREEN_VALLEY_SCHOOL],
    schoolMembers: [
      { school_id: PEACE_SCHOOL.id, user_id: RASHID_USER_ID, role: "owner", active: true, extra_permissions: [] },
      { school_id: GREEN_VALLEY_SCHOOL.id, user_id: KHAQAN_USER_ID, role: "owner", active: true, extra_permissions: [] },
      // Inactive membership must NEVER grant access
      { school_id: GREEN_VALLEY_SCHOOL.id, user_id: RASHID_USER_ID, role: "admin", active: false, extra_permissions: [] },
    ],
    profiles: [
      { auth_id: RASHID_USER_ID, school_id: PEACE_SCHOOL.id, role: "school_admin" },
      { auth_id: KHAQAN_USER_ID, school_id: GREEN_VALLEY_SCHOOL.id, role: "school_admin" },
    ],
  });

  const rashidResolution = await resolveVerifiedAuthorizedSchools(dbWithBothSchools, RASHID_USER_ID);
  assert.equal(rashidResolution.authorizedSchools.length, 1, "Rashid should see exactly 1 school");
  assert.equal(rashidResolution.authorizedSchools[0].id, PEACE_SCHOOL.id);
  assert.equal(rashidResolution.authorizedSchools[0].name, "Peace Convent School");
  assert.ok(!rashidResolution.allowedSchoolIds.has(GREEN_VALLEY_SCHOOL.id), "Green Valley must not appear for Rashid");
  console.log("  [PASS] 1. Single-school admin sees ONLY authorized school (inactive memberships excluded)");

  // 2. Separate school account (Khaqan Ahmad) sees ONLY Green Valley Public School
  const khaqanResolution = await resolveVerifiedAuthorizedSchools(dbWithBothSchools, KHAQAN_USER_ID);
  assert.equal(khaqanResolution.authorizedSchools.length, 1, "Khaqan should see exactly 1 school");
  assert.equal(khaqanResolution.authorizedSchools[0].id, GREEN_VALLEY_SCHOOL.id);
  assert.ok(!khaqanResolution.allowedSchoolIds.has(PEACE_SCHOOL.id), "Peace Convent must not appear for Khaqan");
  console.log("  [PASS] 2. Separate school admin sees ONLY Green Valley Public School");

  // 3. Reject unauthorized school IDs via header, body, query, param & conflicting IDs
  const headerDeny = resolveRequestedSchoolAccess({
    ...rashidResolution,
    requestedHeaderSchoolId: GREEN_VALLEY_SCHOOL.id,
  });
  assert.equal(headerDeny.ok, false);
  if (!headerDeny.ok) {
    assert.equal(headerDeny.status, 403);
    assert.equal(headerDeny.code, "CROSS_TENANT_FORBIDDEN");
  }

  const queryDeny = resolveRequestedSchoolAccess({
    ...rashidResolution,
    requestedQuerySchoolId: GREEN_VALLEY_SCHOOL.id,
  });
  assert.equal(queryDeny.ok, false);
  if (!queryDeny.ok) assert.equal(queryDeny.status, 403);

  const paramDeny = resolveRequestedSchoolAccess({
    ...rashidResolution,
    requestedParamSchoolId: GREEN_VALLEY_SCHOOL.id,
  });
  assert.equal(paramDeny.ok, false);
  if (!paramDeny.ok) assert.equal(paramDeny.status, 403);

  const bodyDeny = resolveRequestedSchoolAccess({
    ...rashidResolution,
    requestedBodySchoolId: GREEN_VALLEY_SCHOOL.id,
  });
  assert.equal(bodyDeny.ok, false);
  if (!bodyDeny.ok) assert.equal(bodyDeny.status, 403);
  console.log("  [PASS] 3. Cross-tenant school IDs rejected with 403 across header/body/query/param");

  // 4. Legitimate multi-school access & switching validation
  const multiSchoolDb = createMockSupabaseForDataset({
    schools: [PEACE_SCHOOL, SECOND_BRANCH_SCHOOL, GREEN_VALLEY_SCHOOL],
    schoolMembers: [
      { school_id: PEACE_SCHOOL.id, user_id: RASHID_USER_ID, role: "owner", active: true, extra_permissions: [] },
      { school_id: SECOND_BRANCH_SCHOOL.id, user_id: RASHID_USER_ID, role: "admin", active: true, extra_permissions: [] },
    ],
    profiles: [
      { auth_id: RASHID_USER_ID, school_id: PEACE_SCHOOL.id, role: "school_admin" },
    ],
  });

  const multiRes = await resolveVerifiedAuthorizedSchools(multiSchoolDb, RASHID_USER_ID);
  assert.equal(multiRes.authorizedSchools.length, 2, "Multi-school admin sees 2 authorized schools");
  assert.equal(multiRes.authorizedSchools[0].name, "Apex Academy Branch");
  assert.equal(multiRes.authorizedSchools[1].name, "Peace Convent School");
  assert.ok(!multiRes.allowedSchoolIds.has(GREEN_VALLEY_SCHOOL.id), "Unrelated 3rd school still excluded");

  const validSwitch = resolveRequestedSchoolAccess({
    ...multiRes,
    requestedHeaderSchoolId: SECOND_BRANCH_SCHOOL.id,
  });
  assert.equal(validSwitch.ok, true);
  if (validSwitch.ok) {
    assert.equal(validSwitch.schoolId, SECOND_BRANCH_SCHOOL.id);
    assert.equal(validSwitch.role, "admin");
  }

  const invalidMultiSwitch = resolveRequestedSchoolAccess({
    ...multiRes,
    requestedHeaderSchoolId: GREEN_VALLEY_SCHOOL.id,
  });
  assert.equal(invalidMultiSwitch.ok, false);
  console.log("  [PASS] 4. Legitimate multi-school access preserved; unrelated 3rd school blocked");

  // 5. Middleware requireSchoolContext blocks mismatched header/query/param even in test mode
  let nextCalled = false;
  const mockReqBadQuery = {
    headers: {},
    body: {},
    query: { school_id: GREEN_VALLEY_SCHOOL.id },
    params: {},
    schoolId: PEACE_SCHOOL.id,
    user: { id: RASHID_USER_ID, school_id: PEACE_SCHOOL.id, role: "school_admin" },
  } as unknown as Request;
  const mockResBadQuery = createMockResponse();
  await requireSchoolContext(mockReqBadQuery, mockResBadQuery, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, false);
  assert.equal(mockResBadQuery.getStatus(), 403);
  assert.equal(mockResBadQuery.getBody()?.code, "CROSS_TENANT_FORBIDDEN");
  console.log("  [PASS] 5. Express middleware requireSchoolContext rejects mismatched query school_id with 403");

  // 6. Local cache isolation & cache cleanup on logout/switch
  const originalLocalStorage = (globalThis as any).localStorage;
  const memStorage = createMemoryLocalStorage();
  (globalThis as any).localStorage = memStorage;

  try {
    memStorage.setItem(`myzkool_school_profile_${RASHID_USER_ID}`, JSON.stringify(PEACE_SCHOOL));
    memStorage.setItem(`myzkool_school_profile_${KHAQAN_USER_ID}`, JSON.stringify(GREEN_VALLEY_SCHOOL));
    memStorage.setItem(`myzkool_school_profile_school_${GREEN_VALLEY_SCHOOL.id}`, JSON.stringify(GREEN_VALLEY_SCHOOL));
    memStorage.setItem("myzkool_active_school_id", GREEN_VALLEY_SCHOOL.id);
    memStorage.setItem("myzkool_website_draft_cache", "{\"stale\":true}");
    memStorage.setItem("myzkool_remembered_login_email", "myzkool.official@gmail.com");

    const rashidLocalSchools = await getAuthorizedSchoolsForUser(RASHID_USER_ID);
    assert.equal(rashidLocalSchools.schools.length, 1, "localStorage fallback must isolate per user");
    assert.equal(rashidLocalSchools.schools[0].id, PEACE_SCHOOL.id);

    const forbiddenLocalLookup = await getSchoolForCurrentUser(RASHID_USER_ID, GREEN_VALLEY_SCHOOL.id);
    assert.equal(forbiddenLocalLookup.school, null, "Must deny access to another user's cached school_id");

    clearTenantLocalCaches();
    assert.equal(memStorage.getItem("myzkool_active_school_id"), null);
    assert.equal(memStorage.getItem("myzkool_website_draft_cache"), null);
    assert.equal(memStorage.getItem(`myzkool_school_profile_${KHAQAN_USER_ID}`), null);
    assert.equal(
      memStorage.getItem("myzkool_remembered_login_email"),
      "myzkool.official@gmail.com",
      "Remembered login email should remain intact",
    );
    console.log("  [PASS] 6. Frontend cache isolation and logout/switch cleanup verified");
  } finally {
    if (originalLocalStorage === undefined) {
      delete (globalThis as any).localStorage;
    } else {
      (globalThis as any).localStorage = originalLocalStorage;
    }
  }

  // 7. Verify Master Admin vs School Admin isolation markers and UI switcher rules
  const masterAuthSource = fs.readFileSync(
    path.join(process.cwd(), "src/middleware/masterAdminAuth.ts"),
    "utf-8",
  );
  assert.ok(
    masterAuthSource.includes('"x-myzkool-master-scope": "true"'),
    "Master Admin client must mark explicit master scope header",
  );
  assert.equal(typeof getAuthenticatedSupabaseClient, "function");

  const schoolAuthSource = fs.readFileSync(
    path.join(process.cwd(), "src/routes/schoolAuthRoutes.ts"),
    "utf-8",
  );
  assert.ok(!schoolAuthSource.includes("x-myzkool-master-scope"), "School routes must never set master scope header");

  const selectorSource = fs.readFileSync(
    path.join(process.cwd(), "src/components/admin/SchoolSelector.tsx"),
    "utf-8",
  );
  assert.ok(selectorSource.includes("const canSwitchSchools = schoolsList.length > 1;"));
  assert.ok(selectorSource.includes('data-testid="school-display-single"'));
  assert.ok(selectorSource.includes('data-testid="school-switcher-trigger"'));
  assert.ok(!selectorSource.includes("Sunrise International School"), "Hardcoded placeholder school name must be removed");
  console.log("  [PASS] 7. Master Admin scope separation & SchoolSelector single-school UI contract verified");

  console.log("\nAll 7 school authorization & isolation checks passed!");
}

run().catch((err) => {
  console.error("Test failure:", err);
  process.exit(1);
});
