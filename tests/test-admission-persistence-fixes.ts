/**
 * Admission Form Persistence Fixes Verification Suite
 * Tests Mother Tongue, 12-digit Aadhaar, Step 6 Medical Info,
 * Last Class Result %, Draft save/reload, and Edit mode round-trip.
 */

import assert from "node:assert/strict";

const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (key: string) => store.get(key) || null,
  setItem: (key: string, value: string) => { store.set(key, String(value)); },
  removeItem: (key: string) => { store.delete(key); },
  clear: () => { store.clear(); },
  key: (index: number) => Array.from(store.keys())[index] || null,
  get length() { return store.size; },
};
import {
  admitStudentTransactional,
  getStudentProfile,
  getStudentWizardData,
  updateStudentFromWizard,
  saveStudentDraft,
  getStudentDraft,
  revealStudentAadhaar,
} from "../src/services/studentService";
import { getStudentLedgerDetails } from "../src/services/studentFeeLedgerService";
import { generateValidAadhaar } from "../src/utils/aadhaarValidation";
import type { AdmissionWizardPayload } from "../src/types/students";

const SCHOOL_ID = "0ae1f768-8ced-43aa-a6c5-9b53e4ab63fa";
const ACTOR_ID = "11111111-1111-4111-8111-111111111111";

async function main() {
  console.log("Running Admission Persistence Fixes tests...");

  const aadhaar = generateValidAadhaar("45678901234");
  const payload: AdmissionWizardPayload = {
    step1_basic: {
      first_name: "Rakesh",
      middle_name: "Kumar",
      last_name: "Singh",
      dob: "2014-05-10",
      gender: "male",
      blood_group: "B+",
      nationality: "Indian",
      religion: "Hindu",
      category: "general",
      mother_tongue: "Hindi",
    },
    step2_guardian: {
      father: {
        full_name: "Rajesh Singh",
        phone: "9876543210",
        relation: "father",
        is_primary_contact: true,
        whatsapp_consent: true,
      },
      current_address: {
        kind: "current",
        line1: "123 Gomti Nagar",
        city: "Lucknow",
        district: "Lucknow",
        state: "Uttar Pradesh",
        pin: "226010",
      },
      same_as_current: true,
    },
    step3_academic: {
      academic_year_id: "ay-2026",
      admission_date: "2026-04-01",
      class_id: "class-5",
      admission_type: "new",
      is_rte: false,
      medium: "English",
      previous_school: {
        school_name: "City Montessori School",
        board: "ICSE",
        last_class: "Class 4",
        tc_no: "TC-2026-88",
        result_percent: 91.5,
      },
    },
    step4_documents: [],
    step5_sensitive: {
      aadhaar_number: aadhaar,
    },
    step6_medical: {
      allergies: "Peanuts",
      conditions: "Mild Asthma",
      medications: "Inhaler",
      vision_hearing_aids: "None",
      emergency_instructions: "Keep inhaler accessible",
      doctor_name: "Dr. A. K. Verma",
      doctor_phone: "9876500001",
      preferred_hospital: "Apollo Hospital",
    },
    step7_transport: { opt_in: false },
    step8_fee: {
      fee_structure_id: "",
      previous_year_balance_rupees: 4500,
      previous_academic_year_label: "2025-2026",
    },
  };

  // 1. Draft save & reload
  const draftRes = await saveStudentDraft(SCHOOL_ID, ACTOR_ID, 6, payload);
  assert.ok(draftRes.draft, draftRes.error);
  const loadedDraft = await getStudentDraft(SCHOOL_ID, ACTOR_ID);
  assert.equal(loadedDraft.draft?.payload.step1_basic.mother_tongue, "Hindi");
  assert.equal(loadedDraft.draft?.payload.step5_sensitive?.aadhaar_number, aadhaar);
  assert.equal(loadedDraft.draft?.payload.step6_medical?.allergies, "Peanuts");
  assert.equal(loadedDraft.draft?.payload.step3_academic.previous_school?.result_percent, 91.5);
  console.log("  ✓ Draft save & reload preserves mother_tongue, Aadhaar, medical, and result_percent");

  // 2. Reject invalid Aadhaar length & invalid result_percent
  const badAadhaarPayload = structuredClone(payload);
  badAadhaarPayload.step5_sensitive = { aadhaar_number: "12345" };
  const badAadhaarRes = await admitStudentTransactional(SCHOOL_ID, badAadhaarPayload, ACTOR_ID, "owner");
  assert.ok(badAadhaarRes.error?.includes("12 digits"));

  const badResultPayload = structuredClone(payload);
  badResultPayload.step3_academic.previous_school!.result_percent = 105;
  const badResultRes = await admitStudentTransactional(SCHOOL_ID, badResultPayload, ACTOR_ID, "owner");
  assert.ok(badResultRes.error?.includes("0 and 100"));
  console.log("  ✓ Rejects non-12-digit Aadhaar and out-of-range result_percent");

  // 3. Complete admission & verify profile + wizard edit hydration
  const admitRes = await admitStudentTransactional(SCHOOL_ID, payload, ACTOR_ID, "owner");
  assert.ok(admitRes.student, admitRes.error);
  const studentId = admitRes.student.id;

  const profileRes = await getStudentProfile(SCHOOL_ID, studentId);
  assert.ok(profileRes.profile, profileRes.error);
  assert.equal(profileRes.profile.mother_tongue, "Hindi");
  assert.equal(profileRes.profile.blood_group, "B+");
  assert.equal(profileRes.profile.aadhaar_last4, aadhaar.slice(-4));
  assert.equal((profileRes.profile as any).aadhaar_enc, undefined);
  assert.equal(profileRes.profile.medical?.allergies, "Peanuts");
  assert.equal(profileRes.profile.medical?.conditions, "Mild Asthma");
  assert.equal(profileRes.profile.medical?.medications, "Inhaler");
  assert.equal(profileRes.profile.medical?.emergency_instructions, "Keep inhaler accessible");
  assert.equal(profileRes.profile.previous_schools?.[0]?.result_percent, 91.5);

  const revealRes = await revealStudentAadhaar(SCHOOL_ID, studentId, "Audit verification", ACTOR_ID, "owner");
  assert.equal(revealRes.aadhaar, aadhaar);

  const wizardData = await getStudentWizardData(SCHOOL_ID, studentId);
  assert.ok(wizardData.payload, wizardData.error);
  assert.equal(wizardData.payload.step1_basic.mother_tongue, "Hindi");
  assert.equal(wizardData.existingAadhaarLast4, aadhaar.slice(-4));
  assert.equal(wizardData.payload.step3_academic.previous_school?.result_percent, 91.5);
  assert.equal(wizardData.payload.step6_medical?.allergies, "Peanuts");
  assert.equal(wizardData.payload.step8_fee?.previous_year_balance_rupees, 4500);
  assert.equal(profileRes.profile.previous_year_balance_paise, 450000);

  const duesRaw = localStorage.getItem(`myzkool_student_dues_${SCHOOL_ID}`);
  const duesList = duesRaw ? JSON.parse(duesRaw) : [];
  const carryForwardDues = duesList.filter((d: any) => d.student_id === studentId && d.source === "carry_forward");
  assert.equal(carryForwardDues.length, 1, "Should create exactly one carry_forward due row");
  assert.equal(carryForwardDues[0].net_paise, 450000);
  assert.equal(carryForwardDues[0].balance_paise, 450000);

  const ledger = await getStudentLedgerDetails(SCHOOL_ID, studentId);
  if (ledger) {
    assert.equal(ledger.metrics.opening_balance_paise, 450000);
    assert.equal(ledger.metrics.closing_balance_paise, 450000, "Previous year balance must not be double-counted");
  }
  console.log("  ✓ Complete admission, profile/wizard hydration, and single-counted Previous Year Balance verified");

  // 4. Update existing student profile via updateStudentFromWizard
  const updatedPayload = structuredClone(wizardData.payload);
  updatedPayload.step1_basic.mother_tongue = "Urdu";
  updatedPayload.step3_academic.previous_school!.result_percent = 94.2;
  updatedPayload.step6_medical!.allergies = "Dust";

  const updateRes = await updateStudentFromWizard(SCHOOL_ID, studentId, updatedPayload, ACTOR_ID, "owner");
  assert.ok(updateRes.student, updateRes.error);

  const reloaded = await getStudentWizardData(SCHOOL_ID, studentId);
  assert.equal(reloaded.payload?.step1_basic.mother_tongue, "Urdu");
  assert.equal(reloaded.payload?.step3_academic.previous_school?.result_percent, 94.2);
  assert.equal(reloaded.payload?.step6_medical?.allergies, "Dust");
  console.log("  ✓ Edit existing student round-trip verified");

  console.log("Passed all Admission Persistence Fixes tests.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
