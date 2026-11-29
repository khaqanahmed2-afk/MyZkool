import React from "react";
import { LegalDocumentLayout } from "../../components/legal/LegalDocumentLayout";
import { TERMS_OF_SERVICE } from "../../data/legalPolicies";

export default function TermsOfServicePage() {
  return <LegalDocumentLayout policy={TERMS_OF_SERVICE} />;
}
