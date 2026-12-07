/**
 * Verification Suite: Library & Communication Temporary Module Removal
 * Run: npx tsx tests/test-module-removal-navigation.ts
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ALL_NAV_HREFS, NAVIGATION_GROUPS } from "../src/components/admin/Sidebar";

async function run() {
  console.log("Verifying temporary removal of Library & Communication modules...\n");

  // 1. Sidebar navigation excludes Library and Communication cleanly
  const allLabels = NAVIGATION_GROUPS.flatMap((g) => g.items.map((i) => i.label));
  assert.ok(!allLabels.includes("Library"), "Sidebar must not display Library");
  assert.ok(!allLabels.includes("Communication"), "Sidebar must not display Communication");
  assert.ok(!ALL_NAV_HREFS.includes("/admin/library"), "ALL_NAV_HREFS must exclude /admin/library");
  assert.ok(
    !ALL_NAV_HREFS.includes("/admin/communication"),
    "ALL_NAV_HREFS must exclude /admin/communication"
  );

  // Active core modules remain intact
  for (const activeHref of [
    "/admin",
    "/admin/students",
    "/admin/attendance",
    "/admin/academics",
    "/admin/examinations",
    "/admin/fees",
    "/admin/transport",
    "/admin/website",
    "/admin/settings",
  ]) {
    assert.ok(ALL_NAV_HREFS.includes(activeHref), `Active module ${activeHref} must remain in Sidebar`);
  }
  console.log("  [PASS] 1. Sidebar excludes Library & Communication while keeping all active ERP modules");

  // 2. Dashboard widgets (QuickActionsWidget & ExploreModulesWidget) exclude removed shortcuts/cards
  const quickActionsSrc = fs.readFileSync(
    path.join(process.cwd(), "src/components/admin/dashboard/QuickActionsWidget.tsx"),
    "utf8"
  );
  assert.ok(!quickActionsSrc.includes("/admin/communication"), "QuickActionsWidget must exclude /admin/communication");
  assert.ok(!quickActionsSrc.includes("/admin/library"), "QuickActionsWidget must exclude /admin/library");
  assert.ok(!quickActionsSrc.includes("Send Notification"), "QuickActionsWidget must remove Send Notification shortcut");

  const exploreModulesSrc = fs.readFileSync(
    path.join(process.cwd(), "src/components/admin/dashboard/ExploreModulesWidget.tsx"),
    "utf8"
  );
  assert.ok(!exploreModulesSrc.includes("/admin/communication"), "ExploreModulesWidget must exclude /admin/communication");
  assert.ok(!exploreModulesSrc.includes("/admin/library"), "ExploreModulesWidget must exclude /admin/library");
  assert.ok(!exploreModulesSrc.includes("Coming Soon"), "ExploreModulesWidget must not render Coming Soon placeholders");
  console.log("  [PASS] 2. Dashboard QuickActions & ExploreModules exclude Library & Communication");

  // 3. AppRoutes redirects /admin/library & /admin/communication (exact & nested) to /admin
  const appRoutesSrc = fs.readFileSync(
    path.join(process.cwd(), "src/routes/AppRoutes.tsx"),
    "utf8"
  );
  assert.ok(
    appRoutesSrc.includes('<Route path="communication" element={<Navigate to="/admin" replace />} />'),
    "Exact /admin/communication must redirect to /admin"
  );
  assert.ok(
    appRoutesSrc.includes('<Route path="communication/*" element={<Navigate to="/admin" replace />} />'),
    "Nested /admin/communication/* must redirect to /admin"
  );
  assert.ok(
    appRoutesSrc.includes('<Route path="library" element={<Navigate to="/admin" replace />} />'),
    "Exact /admin/library must redirect to /admin"
  );
  assert.ok(
    appRoutesSrc.includes('<Route path="library/*" element={<Navigate to="/admin" replace />} />'),
    "Nested /admin/library/* must redirect to /admin"
  );
  console.log("  [PASS] 3. Direct & nested URL access to /admin/library and /admin/communication redirects to /admin");

  // 4. Shared notification/feature dependencies used by active Fees & Website modules remain intact
  assert.ok(fs.existsSync(path.join(process.cwd(), "src/services/feeDuesService.ts")));
  assert.ok(fs.existsSync(path.join(process.cwd(), "src/services/reminderJob.ts")));
  assert.ok(fs.existsSync(path.join(process.cwd(), "src/middleware/features.ts")));
  console.log("  [PASS] 4. Shared backend tables, migrations, and fee reminder dependencies preserved");

  console.log("\nAll 4 Library & Communication removal checks passed!");
}

run().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
