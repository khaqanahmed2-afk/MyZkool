import React from "react";
import { LegalDocumentLayout } from "../../components/legal/LegalDocumentLayout";
import { REFUND_POLICY } from "../../data/legalPolicies";

export default function RefundPolicyPage() {
  return <LegalDocumentLayout policy={REFUND_POLICY} />;
}
