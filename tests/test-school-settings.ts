/**
 * School Settings Module Verification Tests
 * Tests validation, normalization, multi-entry deduplication, UDISE+, PIN,
 * Indian mobile numbers, academic year consistency, and excluded fields.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  validateSchoolSettings,
  normalizeIndianMobile,
  isValidIndianMobile,
  isValidUdiseCode,
  isValidPinCode,
  type SchoolSettingsFormValues,
} from "../src/services/schoolSettingsService";

function makeValidValues(): SchoolSettingsFormValues {
  return {
    logo_url: "https://example.com/logo.png",
    name: "Greenfield Public School",
    subdomain: "greenfield-public",
    school_type: "senior_secondary",
    affiliation_board: "cbse",
    affiliation_number: "2130456",
    udise_code: "09150100101",
    official_email: "info@greenfield.edu.in",
    additional_emails: ["admissions@greenfield.edu.in"],
    contact_phone: "9876543210",
    additional_phones: ["9876543211"],
    principal_name: "Dr. Sunita Verma",
    principal_signature_path: null,
    campus_name: "Main Campus",
    address: "Plot 12, Knowledge Park",
    address_line_2: "",
    city: "Lucknow",
    district: "Lucknow",
    state: "Uttar Pradesh",
    pin_code: "226001",
    country: "India",
    academic_year_id: "ay-2026-27",
    academic_year_label: "2026–2027",
    academic_year_start_date: "2026-04-01",
    academic_year_end_date: "2027-03-31",
    academic_year_format: "apr_mar",
  };
}

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log("Running School Settings tests...");

test("accepts a complete valid 6-section configuration", () => {
  const res = validateSchoolSettings(makeValidValues());
  assert.equal(res.isValid, true, JSON.stringify(res.errors));
});

test("allows optional fields (affiliation_number, udise_code, address_line_2, principal_signature_path) to be empty", () => {
  const v = makeValidValues();
  v.affiliation_number = "";
  v.udise_code = "";
  v.address_line_2 = "";
  v.principal_signature_path = null;
  v.additional_emails = [];
  v.additional_phones = [];
  const res = validateSchoolSettings(v);
  assert.equal(res.isValid, true, JSON.stringify(res.errors));
});

test("rejects invalid UDISE+ code when provided (must be 11 digits)", () => {
  assert.equal(isValidUdiseCode("09150100101"), true);
  assert.equal(isValidUdiseCode("12345"), false);
  assert.equal(isValidUdiseCode("0915010010A"), false);

  const v = makeValidValues();
  v.udise_code = "12345";
  const res = validateSchoolSettings(v);
  assert.equal(res.isValid, false);
  assert.ok(res.errors.udise_code);
});

test("validates Indian mobile numbers and normalizes +91 / 0 prefixes", () => {
  assert.equal(normalizeIndianMobile("+91 98765-43210"), "9876543210");
  assert.equal(normalizeIndianMobile("09876543210"), "9876543210");
  assert.equal(isValidIndianMobile("9876543210"), true);
  assert.equal(isValidIndianMobile("1234567890"), false);

  const v = makeValidValues();
  v.contact_phone = "1234567890";
  const res = validateSchoolSettings(v);
  assert.equal(res.isValid, false);
  assert.ok(res.errors.contact_phone);
});

test("prevents duplicate additional emails and additional mobile numbers", () => {
  const v = makeValidValues();
  v.additional_emails = ["INFO@greenfield.edu.in"];
  v.additional_phones = ["+919876543210"];
  const res = validateSchoolSettings(v);
  assert.equal(res.isValid, false);
  assert.ok(res.errors.additional_emails?.[0]);
  assert.ok(res.errors.additional_phones?.[0]);
});

test("validates 6-digit PIN code", () => {
  assert.equal(isValidPinCode("226001"), true);
  assert.equal(isValidPinCode("22600"), false);

  const v = makeValidValues();
  v.pin_code = "ABC123";
  const res = validateSchoolSettings(v);
  assert.equal(res.isValid, false);
  assert.ok(res.errors.pin_code);
});

test("validates academic year start/end date order and label consistency", () => {
  const v1 = makeValidValues();
  v1.academic_year_end_date = "2026-03-01";
  const r1 = validateSchoolSettings(v1);
  assert.equal(r1.isValid, false);
  assert.ok(r1.errors.academic_year_end_date);

  const v2 = makeValidValues();
  v2.academic_year_label = "2025–2026";
  const r2 = validateSchoolSettings(v2);
  assert.equal(r2.isValid, false);
  assert.ok(r2.errors.academic_year_label);
});

test("rejects reserved or invalid subdomains", () => {
  const v = makeValidValues();
  v.subdomain = "admin";
  const res = validateSchoolSettings(v);
  assert.equal(res.isValid, false);
  assert.ok(res.errors.subdomain);
});

test("verifies excluded sections/fields are NOT present in SchoolSettingsPage", () => {
  const pageSrc = fs.readFileSync(
    path.resolve("src/pages/admin/settings/SchoolSettingsPage.tsx"),
    "utf-8"
  );
  const excludedTerms = [
    "School Staff",
    "Add Staff Member",
    "Staff Signature",
    "Staff Photo",
    "School Administration",
    "School Management Type",
    "School Administrator Name",
    "Administrator Email",
    "Administrator Mobile Number",
  ];
  for (const term of excludedTerms) {
    assert.equal(
      pageSrc.includes(term),
      false,
      `Excluded term "${term}" should not appear in SchoolSettingsPage.tsx`
    );
  }
});

console.log(`Passed ${passed} School Settings tests.`);
