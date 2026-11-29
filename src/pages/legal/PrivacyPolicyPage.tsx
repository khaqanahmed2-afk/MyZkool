import React from "react";
import { LegalDocumentLayout } from "../../components/legal/LegalDocumentLayout";
import { PRIVACY_POLICY } from "../../data/legalPolicies";

export default function PrivacyPolicyPage() {
  return <LegalDocumentLayout policy={PRIVACY_POLICY} />;
}
