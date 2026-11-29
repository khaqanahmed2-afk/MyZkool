import React from "react";
import { LegalDocumentLayout } from "../../components/legal/LegalDocumentLayout";
import { GRIEVANCE_POLICY } from "../../data/legalPolicies";

export default function GrievanceRedressalPage() {
  return <LegalDocumentLayout policy={GRIEVANCE_POLICY} />;
}
