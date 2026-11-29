export interface LegalSection {
  id: string;
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
  subsections?: Array<{
    id: string;
    heading: string;
    paragraphs?: string[];
    bullets?: string[];
  }>;
  contactCard?: boolean;
}

export interface LegalPolicyDocument {
  slug: "privacy-policy" | "terms-of-service" | "refund-policy" | "grievance-officer";
  route: string;
  title: string;
  seoTitle: string;
  seoDescription: string;
  effectiveDate: string;
  lastUpdated: string;
  introNote: string;
  sections: LegalSection[];
}

import { BUSINESS_LEGAL_INFO } from "./businessInfo";
export { BUSINESS_LEGAL_INFO };

export const PRIVACY_POLICY: LegalPolicyDocument = {
  slug: "privacy-policy",
  route: "/privacy-policy",
  title: "Privacy Policy",
  seoTitle: "Privacy Policy | MyZkool",
  seoDescription:
    "MyZkool Privacy Policy explaining how personal information is collected, processed, stored, and protected under applicable Indian law.",
  effectiveDate: "29 November 2026",
  lastUpdated: "29 November 2026",
  introNote:
    "Owned and operated by Zuber Ahmad, Sole Proprietor (Udyam Registered), India.",
  sections: [
    {
      id: "introduction",
      heading: "1. Introduction",
      paragraphs: [
        "MyZkool is a cloud-based school management and educational administration platform owned and operated by Zuber Ahmad, a Udyam-registered sole proprietor carrying on business under the trade name MyZkool in India.",
        "MyZkool is committed to protecting the privacy, confidentiality and security of personal information entrusted to us by educational institutions, students, parents, guardians, teachers, employees and website visitors.",
        "This Privacy Policy explains how personal information is collected, processed, used, stored, disclosed and protected through our website, software and associated services.",
      ],
    },
    {
      id: "scope",
      heading: "2. Scope of This Policy",
      paragraphs: ["This policy applies to:"],
      bullets: [
        "Educational institutions and school administrators.",
        "Students, parents and legal guardians.",
        "Teachers and school employees.",
        "Registered customers and authorised users.",
        "Website visitors and prospective customers.",
      ],
    },
    {
      id: "information-collected",
      heading: "3. Information We Collect",
      subsections: [
        {
          id: "school-information",
          heading: "3.1 School Information",
          bullets: [
            "School name, logo and address.",
            "Official contact information.",
            "Affiliation and registration details.",
            "UDISE+ information.",
            "Academic and administrative records.",
          ],
        },
        {
          id: "student-information",
          heading: "3.2 Student Information",
          bullets: [
            "Name, date of birth, gender and photograph.",
            "Admission number, registration number and roll number.",
            "Class, section and academic history.",
            "Attendance and examination records.",
            "Fee, payment and transportation records.",
            "Address and supporting admission documents.",
            "Medical and emergency contact information, where necessary.",
          ],
        },
        {
          id: "aadhaar-information",
          heading: "3.3 Aadhaar Information",
          paragraphs: [
            "Where lawfully required for school administrative purposes, MyZkool may store only the last four digits of a student's Aadhaar number.",
            "MyZkool does not require the retention of complete Aadhaar numbers. Educational institutions must not upload unmasked Aadhaar documents or enter complete Aadhaar numbers into other platform fields.",
            "Aadhaar-related information must remain optional unless collection is specifically required under applicable law.",
          ],
        },
        {
          id: "parent-guardian-information",
          heading: "3.4 Parent and Guardian Information",
          bullets: [
            "Name and relationship with the student.",
            "Mobile number and email address.",
            "Residential address.",
            "Emergency contact information.",
            "Communication and payment records.",
          ],
        },
        {
          id: "staff-information",
          heading: "3.5 Staff Information",
          bullets: [
            "Name and contact details.",
            "Employment and professional information.",
            "Attendance and administrative records.",
            "Photographs and authorised signatures.",
            "Supporting employment documents.",
          ],
        },
        {
          id: "financial-payment-information",
          heading: "3.6 Financial and Payment Information",
          paragraphs: [
            "Online payments may be processed through Razorpay. Payment credentials submitted directly to Razorpay are handled according to its applicable privacy and security policies.",
          ],
          bullets: [
            "Transaction reference numbers.",
            "Invoice and billing information.",
            "Payment amounts, dates and status.",
            "Subscription and refund information.",
          ],
        },
        {
          id: "technical-information",
          heading: "3.7 Technical Information",
          bullets: [
            "IP address.",
            "Browser and device information.",
            "Login and session information.",
            "Website usage statistics.",
            "Application logs and diagnostic information.",
          ],
        },
      ],
    },
    {
      id: "purpose-of-processing",
      heading: "4. Purpose of Processing",
      paragraphs: ["Personal information may be processed for the following purposes:"],
      bullets: [
        "Providing and maintaining school management services.",
        "Managing student admissions and records.",
        "Recording attendance and academic performance.",
        "Managing fees, payments and financial records.",
        "Supporting examinations and results.",
        "Managing staff and transportation.",
        "Providing school website management functionality.",
        "Facilitating authorised school-parent communication.",
        "Processing subscriptions and payments.",
        "Providing customer and technical support.",
        "Improving platform performance and reliability.",
        "Preventing fraud and unauthorised activities.",
        "Complying with applicable legal obligations.",
      ],
    },
    {
      id: "data-fiduciary-processor",
      heading: "5. Data Fiduciary and Data Processor",
      paragraphs: [
        "Educational institutions generally act as Data Fiduciaries where they determine the purposes and means of processing school-managed personal information.",
        "MyZkool generally acts as a Data Processor when processing such information under the authorised instructions of an educational institution.",
        "MyZkool may independently act as a Data Fiduciary for information processed for account administration, billing, customer support, website analytics and legal obligations.",
        "Additional responsibilities may be established through a Data Processing Agreement.",
      ],
    },
    {
      id: "childrens-data",
      heading: "6. Children's Data Protection",
      paragraphs: [
        "MyZkool recognises the importance of protecting the personal information of children.",
        "Educational institutions must establish lawful grounds for processing children's information and obtain verifiable parental or lawful guardian consent wherever required.",
        "MyZkool does not permit the sale of children's personal information or its use for targeted advertising.",
        "Tracking or behavioural monitoring of children shall not be undertaken except where expressly permitted by applicable law.",
        "Access to student information shall be restricted to appropriately authorised persons.",
      ],
    },
    {
      id: "consent-lawful-processing",
      heading: "7. Consent and Lawful Processing",
      paragraphs: [
        "Personal information shall be processed on grounds permitted under applicable Indian law.",
        "Where consent is required, appropriate notices shall explain the information collected and the purposes for which it is processed.",
        "Individuals may withdraw consent through the applicable school or MyZkool support channel. Withdrawal shall not affect processing that remains necessary or permitted under applicable law.",
      ],
    },
    {
      id: "third-party-providers",
      heading: "8. Third-Party Service Providers",
      paragraphs: [
        "MyZkool uses third-party services, including:",
        "These providers may process information necessary to perform their respective services.",
        "Additional integrations, where enabled, shall be disclosed through appropriate notices and governed by applicable contractual and privacy requirements.",
      ],
      bullets: [
        "Supabase for database and backend infrastructure.",
        "Vercel for website and application hosting.",
        "Razorpay for online payment processing.",
        "Google Analytics for website usage analysis.",
        "Vercel Analytics for website usage and performance analysis.",
      ],
    },
    {
      id: "cookies-analytics",
      heading: "9. Cookies and Analytics",
      paragraphs: [
        "MyZkool may use cookies and similar technologies for authentication, session management, security, user preferences, performance monitoring and website analytics.",
        "Google Analytics and Vercel Analytics may process technical and website usage information.",
        "Non-essential tracking shall be managed in accordance with applicable legal and consent requirements.",
        "Confidential school records, student identifiers, medical information, Aadhaar information and sensitive financial information must not be transmitted to analytics providers.",
        "Analytics shall not be used for prohibited tracking or behavioural monitoring of children.",
      ],
    },
    {
      id: "information-sharing",
      heading: "10. Information Sharing",
      paragraphs: [
        "MyZkool does not sell personal information.",
        "Information may be disclosed to:",
        "Information shall not be disclosed for unrelated commercial purposes without an appropriate lawful basis.",
      ],
      bullets: [
        "Authorised representatives of the relevant educational institution.",
        "Infrastructure and technical service providers.",
        "Payment processing providers.",
        "Professional advisers subject to confidentiality obligations.",
        "Government authorities where disclosure is legally required.",
      ],
    },
    {
      id: "storage-international-transfers",
      heading: "11. Data Storage and International Transfers",
      paragraphs: [
        "MyZkool's primary application and database infrastructure is configured to use server regions located in India.",
        "Certain third-party services, content delivery systems, analytics services and technical support operations may involve processing outside India.",
        "Any international processing shall be subject to applicable Indian legal requirements and data transfer restrictions.",
      ],
    },
    {
      id: "data-security",
      heading: "12. Data Security",
      paragraphs: [
        "MyZkool seeks to maintain reasonable technical and organisational safeguards proportionate to the nature of the personal information processed.",
        "Security arrangements include, where applicable:",
        "Security measures shall be maintained and reviewed according to operational requirements and applicable law.",
        "No electronic system can guarantee absolute security.",
      ],
      bullets: [
        "Secure authentication.",
        "Role-based access controls.",
        "School-specific data access restrictions.",
        "Secure data transmission.",
        "Restricted administrative access.",
        "Data minimisation and masking.",
        "Daily database backups.",
      ],
    },
    {
      id: "backups-recovery",
      heading: "13. Database Backups and Recovery",
      paragraphs: [
        "MyZkool maintains daily database backups to support operational continuity and data recovery.",
        "Access to backups shall be restricted to authorised personnel.",
        "Backup retention and recovery capabilities depend on infrastructure configuration, backup integrity and applicable legal requirements.",
      ],
    },
    {
      id: "retention-deletion",
      heading: "14. Data Retention and Deletion",
      paragraphs: [
        "School-managed information is retained during the active subscription period as necessary to provide contracted services.",
        "Following subscription expiry or termination, school-managed information will ordinarily remain available for authorised export or restoration for up to 60 calendar days.",
        "After this period, information shall be scheduled for deletion or anonymisation, except where continued retention is legally required.",
        "Backup copies may remain temporarily within applicable backup retention cycles and shall be protected against unauthorised access or use.",
        "Transaction records, cybersecurity logs, statutory records and information subject to legal preservation requirements may be retained for longer periods where required by law.",
      ],
    },
    {
      id: "individual-rights",
      heading: "15. Individual Privacy Rights",
      paragraphs: [
        "Subject to applicable law, individuals may exercise rights relating to:",
        "Requests concerning school-managed information should ordinarily be submitted to the relevant educational institution.",
        "MyZkool shall provide appropriate assistance where required.",
        "Requests concerning information independently controlled by MyZkool may be submitted to our Grievance Officer.",
      ],
      bullets: [
        "Access to information concerning personal data.",
        "Correction, completion and updating of personal data.",
        "Erasure of personal information.",
        "Withdrawal of consent.",
        "Grievance redressal.",
        "Nomination of another individual to exercise applicable rights.",
      ],
    },
    {
      id: "data-breaches",
      heading: "16. Personal Data Breaches",
      paragraphs: [
        "Where a personal data breach or cybersecurity incident is identified, MyZkool shall take appropriate steps to investigate, contain and mitigate the incident.",
        "Affected educational institutions, individuals and competent authorities shall be notified where required and within applicable statutory timelines.",
      ],
    },
    {
      id: "applicable-laws",
      heading: "17. Applicable Laws",
      paragraphs: [
        "This Privacy Policy shall operate in accordance with applicable Indian laws, including:",
        "Requirements under the DPDP framework shall apply according to their respective statutory commencement dates.",
      ],
      bullets: [
        "Information Technology Act, 2000.",
        "Information Technology (Reasonable Security Practices and Procedures and Sensitive Personal Data or Information) Rules, 2011, where applicable.",
        "Digital Personal Data Protection Act, 2023.",
        "Digital Personal Data Protection Rules, 2025.",
        "Applicable Aadhaar-related laws and regulations.",
        "Applicable cybersecurity directions issued by CERT-In.",
      ],
    },
    {
      id: "changes",
      heading: "18. Changes to This Privacy Policy",
      paragraphs: [
        "MyZkool may update this Privacy Policy to reflect changes in services, processing activities, operational practices or legal requirements.",
        "Material changes shall be communicated where appropriate.",
      ],
    },
    {
      id: "contact",
      heading: "19. Grievance Officer and Contact Information",
      paragraphs: [
        "Privacy-related requests, complaints and concerns may be submitted through the official email address.",
      ],
      contactCard: true,
    },
  ],
};

export const TERMS_OF_SERVICE: LegalPolicyDocument = {
  slug: "terms-of-service",
  route: "/terms-of-service",
  title: "Terms of Service",
  seoTitle: "Terms of Service | MyZkool",
  seoDescription:
    "Terms of Service governing access to and use of the MyZkool cloud school management platform operated by Zuber Ahmad.",
  effectiveDate: "29 November 2026",
  lastUpdated: "29 November 2026",
  introNote:
    "Governed by the laws of India. Owned and operated by Zuber Ahmad, Sole Proprietor (Udyam Registered).",
  sections: [
    {
      id: "introduction",
      heading: "1. Introduction",
      paragraphs: [
        "These Terms of Service govern access to and use of MyZkool, a cloud-based school management platform owned and operated by Zuber Ahmad, a Udyam-registered sole proprietor carrying on business under the trade name MyZkool in India.",
        "By accepting a subscription agreement or accessing the platform as an authorised user, you agree to comply with these Terms.",
      ],
    },
    {
      id: "description-of-services",
      heading: "2. Description of Services",
      paragraphs: [
        "MyZkool provides educational administration and school management services.",
        "Depending on the subscribed plan, services may include:",
        "Available features, service limits and contractual commitments shall be specified in the applicable subscription agreement.",
      ],
      bullets: [
        "Student Information Management.",
        "Online Admissions.",
        "Attendance Management.",
        "Fee Management.",
        "Staff and HR Management.",
        "Examination and Results Management.",
        "Transport Management.",
        "School Website Builder.",
        "Administrative reports and analytics.",
      ],
    },
    {
      id: "eligibility-authorisation",
      heading: "3. Eligibility and Authorisation",
      paragraphs: [
        "Subscription agreements must be entered into by legally competent individuals or authorised representatives of educational institutions.",
        "Students and other minors may access permitted functionality under appropriate school or parental authorisation.",
        "Individuals entering into agreements on behalf of an educational institution must possess the necessary authority to do so.",
      ],
    },
    {
      id: "account-registration-security",
      heading: "4. Account Registration and Security",
      paragraphs: [
        "Customers must provide accurate registration information and maintain the confidentiality of account credentials.",
        "Educational institutions are responsible for managing authorised accounts, assigning appropriate permissions and promptly reporting suspected unauthorised access.",
      ],
    },
    {
      id: "subscription-plans-pricing",
      heading: "5. Subscription Plans and Pricing",
      paragraphs: [
        "MyZkool offers customised subscription plans based on institutional requirements.",
        "Subscription pricing may depend on:",
        "Pricing, billing schedules, included services and applicable limitations shall be communicated before purchase.",
      ],
      bullets: [
        "Student capacity.",
        "Selected modules.",
        "Storage requirements.",
        "Subscription duration.",
        "Implementation and support requirements.",
        "Separately agreed custom services.",
      ],
    },
    {
      id: "payments-taxes",
      heading: "6. Payments and Taxes",
      paragraphs: [
        "Subscription payments may be processed through Razorpay or another authorised payment method communicated by MyZkool.",
        "Customers must pay subscription charges according to their agreed billing schedule.",
        "Taxes shall be charged only where applicable and legally permitted, taking into account the proprietor's applicable tax registration obligations.",
      ],
    },
    {
      id: "subscription-renewals",
      heading: "7. Subscription Renewals",
      paragraphs: [
        "Subscription renewals shall be governed by the applicable subscription agreement.",
        "Automatic recurring payments shall apply only where expressly authorised by the customer.",
        "Customers may cancel future renewals in accordance with the Refund & Cancellation Policy.",
      ],
    },
    {
      id: "customer-responsibilities",
      heading: "8. Customer Responsibilities",
      paragraphs: [
        "Educational institutions are responsible for:",
        "MyZkool provides administrative software and does not replace professional legal, accounting or regulatory advice.",
      ],
      bullets: [
        "Maintaining accurate student and administrative records.",
        "Establishing lawful grounds for processing personal information.",
        "Obtaining parental or guardian consent where required.",
        "Assigning appropriate access permissions.",
        "Complying with applicable educational and financial regulations.",
        "Reviewing official records and documents generated through the platform.",
        "Reporting suspected security incidents promptly.",
      ],
    },
    {
      id: "school-data-ownership",
      heading: "9. School Data and Ownership",
      paragraphs: [
        "Educational institutions retain their applicable rights and control over school-managed information, subject to the legal rights of individuals whose information is processed.",
        "MyZkool may process such information for authorised service delivery and other lawful purposes.",
        "MyZkool does not acquire ownership of school-managed personal information merely because it is stored on the platform.",
      ],
    },
    {
      id: "intellectual-property",
      heading: "10. Intellectual Property",
      paragraphs: [
        "The MyZkool software, branding, source code, designs and proprietary components belong to their respective lawful owners.",
        "Customers receive a limited, non-exclusive and non-transferable right to use subscribed services during the applicable subscription period.",
        "Unauthorised reproduction, distribution, resale or commercial exploitation of proprietary components is prohibited.",
      ],
    },
    {
      id: "acceptable-use",
      heading: "11. Acceptable Use",
      paragraphs: [
        "Users must not:",
        "Good-faith security concerns should be reported through the official support channels.",
      ],
      bullets: [
        "Access another institution's information without authorisation.",
        "Attempt to compromise platform security.",
        "Upload malicious software or unlawful content.",
        "Misuse personal or confidential information.",
        "Interfere with platform availability.",
        "Engage in fraudulent or unlawful activities.",
        "Share credentials with unauthorised individuals.",
      ],
    },
    {
      id: "school-website-content",
      heading: "12. School Website Content",
      paragraphs: [
        "Educational institutions are responsible for ensuring that information published through their school websites is accurate, lawful and appropriately authorised.",
        "Schools must obtain necessary permissions before publishing student photographs, staff information or other personal information.",
        "MyZkool may restrict unlawful content where reasonably necessary and legally permitted.",
      ],
    },
    {
      id: "third-party-services",
      heading: "13. Third-Party Services",
      paragraphs: [
        "Certain functionality may depend on third-party services, including Supabase, Vercel and Razorpay.",
        "These services may be subject to separate terms, privacy policies and technical limitations.",
        "MyZkool remains responsible for its own contractual and legal obligations.",
      ],
    },
    {
      id: "service-availability",
      heading: "14. Service Availability and Maintenance",
      paragraphs: [
        "MyZkool aims to provide reliable services.",
        "Temporary interruptions may occur due to maintenance, software updates, infrastructure failures or circumstances beyond reasonable control.",
        "Guaranteed availability commitments, where offered, must be expressly specified in a written Service Level Agreement.",
      ],
    },
    {
      id: "backups-recovery",
      heading: "15. Daily Backups and Recovery",
      paragraphs: [
        "MyZkool maintains daily database backups to support service continuity and operational recovery.",
        "Recovery capabilities and restoration timelines may vary depending on the nature of an incident, backup integrity and available infrastructure.",
        "Customers are encouraged to maintain independent copies of essential institutional records.",
        "Nothing in this section limits MyZkool's applicable data protection and security obligations.",
      ],
    },
    {
      id: "confidentiality",
      heading: "16. Confidentiality",
      paragraphs: [
        "MyZkool and its customers shall take reasonable measures to protect confidential information obtained through their contractual relationship.",
        "Confidential information shall not be disclosed to unauthorised parties except where disclosure is legally required.",
      ],
    },
    {
      id: "suspension-termination",
      heading: "17. Suspension and Termination",
      paragraphs: [
        "MyZkool may suspend or terminate access where reasonably necessary due to:",
        "Where reasonably possible, customers shall receive appropriate notice and an opportunity to resolve the issue.",
      ],
      bullets: [
        "Non-payment of agreed subscription charges.",
        "Material violation of these Terms.",
        "Fraudulent or unlawful activity.",
        "Serious security risks.",
        "Binding legal requirements.",
      ],
    },
    {
      id: "data-export-retention",
      heading: "18. Data Export and Retention",
      paragraphs: [
        "Following subscription expiry or termination, school-managed information will ordinarily remain available for authorised export or restoration for up to 60 calendar days.",
        "Customers should request and verify their data export before this period expires.",
        "Subsequent deletion, backup retention and legally required record preservation shall be governed by the Privacy Policy and applicable law.",
      ],
    },
    {
      id: "refunds-cancellation",
      heading: "19. Refunds and Cancellation",
      paragraphs: [
        "Refunds and cancellations shall be governed by the published Refund & Cancellation Policy.",
        "Eligible initial subscription purchases qualify for a seven-calendar-day refund window, subject to the policy's stated conditions.",
        "Nothing in these Terms restricts mandatory statutory rights.",
      ],
    },
    {
      id: "limitation-of-liability",
      heading: "20. Limitation of Liability",
      paragraphs: [
        "To the extent permitted by applicable law, MyZkool shall not be liable for indirect or consequential losses arising solely from circumstances outside its reasonable control.",
        "Nothing in these Terms excludes or limits liability for fraud, unlawful conduct or obligations that cannot lawfully be excluded.",
      ],
    },
    {
      id: "force-majeure",
      heading: "21. Force Majeure",
      paragraphs: [
        "Neither party shall be responsible for failures caused by events reasonably beyond its control, except where applicable law or contractual obligations provide otherwise.",
        "Affected parties shall take reasonable steps to mitigate disruption.",
      ],
    },
    {
      id: "changes",
      heading: "22. Changes to Services and Terms",
      paragraphs: [
        "MyZkool may update its services and these Terms to reflect legal, operational or technical changes.",
        "Material changes affecting existing contractual commitments shall be communicated appropriately.",
      ],
    },
    {
      id: "severability",
      heading: "23. Severability",
      paragraphs: [
        "If any provision of these Terms is determined to be invalid or unenforceable, the remaining provisions shall continue to apply to the extent permitted by law.",
      ],
    },
    {
      id: "governing-law",
      heading: "24. Governing Law and Jurisdiction",
      paragraphs: [
        "These Terms shall be governed by the laws of India.",
        "Parties are encouraged to resolve disputes amicably through the MyZkool grievance redressal mechanism.",
        "Unresolved disputes may be submitted to competent courts in Ayodhya, Uttar Pradesh, where such courts have lawful jurisdiction, subject to mandatory statutory rights and applicable jurisdictional requirements.",
      ],
    },
    {
      id: "contact",
      heading: "25. Contact Information",
      paragraphs: [
        "Support Hours: Saturday to Thursday, 10:00 AM to 6:00 PM IST, excluding applicable public holidays.",
      ],
      contactCard: true,
    },
  ],
};

export const REFUND_POLICY: LegalPolicyDocument = {
  slug: "refund-policy",
  route: "/refund-policy",
  title: "Refund & Cancellation Policy",
  seoTitle: "Refund & Cancellation Policy | MyZkool",
  seoDescription:
    "MyZkool Refund & Cancellation Policy covering the 7-day refund window, cancellation procedures, processing timelines, and school fee payments.",
  effectiveDate: "29 November 2026",
  lastUpdated: "29 November 2026",
  introNote:
    "Covers subscription payments, seven-calendar-day initial refund eligibility, cancellations, and Razorpay processing.",
  sections: [
    {
      id: "introduction",
      heading: "1. Introduction",
      paragraphs: [
        "MyZkool, owned and operated by Zuber Ahmad as a sole proprietorship, provides subscription-based school management software and related services.",
        "This policy explains the conditions applicable to subscription payments, refunds, cancellations and payment-related concerns.",
      ],
    },
    {
      id: "subscription-payments",
      heading: "2. Subscription Payments",
      paragraphs: [
        "MyZkool offers customised subscription arrangements based on the requirements of educational institutions.",
        "Subscription charges, available features, billing periods and additional costs shall be communicated before payment.",
        "Online payments may be processed through Razorpay.",
      ],
    },
    {
      id: "seven-day-refund",
      heading: "3. Seven-Day Refund Policy",
      paragraphs: [
        "Customers purchasing a new MyZkool subscription may request cancellation and a refund within seven calendar days from the date of initial payment.",
        "Eligible customers shall receive a refund of their initial subscription charges, subject to transaction verification and the exclusions stated in this policy.",
        "The seven-day refund window applies to initial subscription purchases unless a separate written agreement provides otherwise.",
      ],
    },
    {
      id: "refund-eligibility",
      heading: "4. Refund Eligibility",
      paragraphs: ["Refunds shall be available where applicable for:"],
      bullets: [
        "Eligible initial subscription cancellations within seven calendar days.",
        "Duplicate payments.",
        "Incorrect or excess billing.",
        "Successful payments without subscription activation.",
        "Material failure to deliver agreed paid services.",
        "Other circumstances where refunds are required under applicable law.",
      ],
    },
    {
      id: "non-refundable-charges",
      heading: "5. Non-Refundable Charges",
      paragraphs: [
        "Subject to applicable legal requirements, the following may be non-refundable:",
        "These exclusions shall not override mandatory statutory rights.",
      ],
      bullets: [
        "Voluntary cancellation after the seven-day refund period.",
        "Unused subscription periods after expiry of the refund window.",
        "Completed custom development services separately agreed upon.",
        "Completed onboarding or migration services expressly identified as non-refundable before purchase.",
        "Separately purchased third-party services.",
      ],
    },
    {
      id: "subscription-cancellation",
      heading: "6. Subscription Cancellation",
      paragraphs: [
        "Customers may request cancellation by contacting myzkool.official@gmail.com.",
        "Cancellation shall prevent future renewals, subject to applicable contractual arrangements and payment authorisations.",
        "Unless a refund is approved or otherwise agreed, access may continue until the end of the paid subscription period.",
      ],
    },
    {
      id: "refund-request-procedure",
      heading: "7. Refund Request Procedure",
      paragraphs: [
        "Customers requesting a refund should provide:",
        "Refund requests should be submitted to myzkool.official@gmail.com.",
        "Customers must not disclose passwords, OTPs or confidential banking credentials.",
      ],
      bullets: [
        "School or organisation name.",
        "Registered email address or contact number.",
        "Invoice number, where available.",
        "Payment transaction reference.",
        "Payment date and amount.",
        "Reason for requesting a refund.",
      ],
    },
    {
      id: "processing-timeline",
      heading: "8. Refund Processing Timeline",
      paragraphs: [
        "Approved refunds shall ordinarily be initiated within 7–10 business days from the date of approval.",
        "Refunds shall generally be issued to the original payment method.",
        "The actual credit date may depend on Razorpay, the relevant banking institution and the payment method used.",
        "Customers shall be informed if additional transaction verification is required.",
      ],
    },
    {
      id: "failed-duplicate-transactions",
      heading: "9. Failed and Duplicate Transactions",
      paragraphs: [
        "Where a payment has been debited without successful subscription activation, the customer should contact MyZkool with the relevant transaction reference.",
        "MyZkool shall assist in verifying the transaction and arranging subscription activation or an appropriate refund.",
      ],
    },
    {
      id: "school-fee-payments",
      heading: "10. School Fee Payments",
      paragraphs: [
        "Payments made by parents or guardians towards tuition fees, admission fees, transportation charges or other institutional fees are separate from MyZkool subscription payments.",
        "Refund eligibility for school fee payments shall ordinarily be determined by the respective educational institution according to its policies and legal obligations.",
        "MyZkool may provide technical assistance with transaction verification.",
      ],
    },
    {
      id: "upgrades-downgrades",
      heading: "11. Subscription Upgrades and Downgrades",
      paragraphs: [
        "Subscription upgrades, downgrades and associated billing adjustments shall be governed by the applicable quotation or subscription agreement.",
        "Additional charges, credits or adjustments shall be disclosed before confirmation.",
      ],
    },
    {
      id: "data-following-cancellation",
      heading: "12. Data Following Cancellation",
      paragraphs: [
        "Following subscription expiry or termination, school-managed information will ordinarily remain available for authorised export or restoration for up to 60 calendar days.",
        "Customers should request and verify their data export before this period expires.",
        "Subsequent deletion and backup retention shall be governed by the Privacy Policy and applicable law.",
      ],
    },
    {
      id: "statutory-rights",
      heading: "13. Statutory Rights",
      paragraphs: [
        "Nothing in this policy excludes or restricts mandatory refund, cancellation or consumer protection rights available under Indian law.",
      ],
    },
    {
      id: "changes",
      heading: "14. Changes to This Policy",
      paragraphs: [
        "MyZkool may update this policy to reflect changes in services, payment arrangements or legal requirements.",
        "Material changes shall be communicated where appropriate.",
      ],
    },
    {
      id: "contact",
      heading: "15. Contact Information",
      paragraphs: ["Applicable public holidays are excluded."],
      contactCard: true,
    },
  ],
};

export const GRIEVANCE_POLICY: LegalPolicyDocument = {
  slug: "grievance-officer",
  route: "/grievance-officer",
  title: "Grievance Redressal Policy",
  seoTitle: "Grievance Redressal Policy | MyZkool",
  seoDescription:
    "Official MyZkool Grievance Redressal Policy and Grievance Officer contact details (Zuber Ahmad, Mawai, Ayodhya, Uttar Pradesh).",
  effectiveDate: "29 November 2026",
  lastUpdated: "29 November 2026",
  introNote:
    "Grievance Officer: Zuber Ahmad • Acknowledgement within 48 hours • Resolution target within 15 calendar days.",
  sections: [
    {
      id: "introduction",
      heading: "1. Introduction",
      paragraphs: [
        "MyZkool is committed to maintaining transparency, accountability, responsible personal data processing and fair resolution of customer complaints.",
        "This policy establishes a formal grievance redressal mechanism for concerns relating to the MyZkool platform, website and associated services.",
      ],
    },
    {
      id: "scope",
      heading: "2. Scope of Grievances",
      paragraphs: ["Users may raise grievances concerning:"],
      bullets: [
        "Personal information and privacy.",
        "Unauthorised access or disclosure.",
        "Correction or deletion of personal information.",
        "Personal data breaches and cybersecurity concerns.",
        "Subscription billing and payments.",
        "Refunds and cancellations.",
        "Platform functionality and service delivery.",
        "Misuse of services.",
        "Other customer service concerns.",
      ],
    },
    {
      id: "grievance-officer",
      heading: "3. Grievance Officer",
      paragraphs: ["Applicable public holidays are excluded."],
      contactCard: true,
    },
    {
      id: "how-to-submit",
      heading: "4. How to Submit a Grievance",
      paragraphs: [
        "Grievances may be submitted by email to myzkool.official@gmail.com.",
        "Complainants should provide:",
        "Passwords, OTPs, complete Aadhaar numbers and confidential banking credentials must not be included.",
      ],
      bullets: [
        "Full name and contact information.",
        "School or institution name, where applicable.",
        "A clear description of the grievance.",
        "Relevant invoice or transaction information, where applicable.",
        "Necessary supporting documentation.",
      ],
    },
    {
      id: "acknowledgement",
      heading: "5. Grievance Acknowledgement",
      paragraphs: [
        "MyZkool aims to acknowledge grievances within 48 hours of receipt or within any shorter period required by applicable law.",
        "Additional information may be requested where necessary to investigate the complaint.",
      ],
    },
    {
      id: "resolution",
      heading: "6. Grievance Resolution",
      paragraphs: [
        "MyZkool aims to resolve grievances within 15 calendar days of receipt.",
        "Where additional investigation is necessary, complainants shall be informed appropriately.",
        "All grievances shall be handled within applicable statutory timelines.",
      ],
    },
    {
      id: "school-managed-info",
      heading: "7. School-Managed Personal Information",
      paragraphs: [
        "Grievances concerning student records, academic results, attendance, school fees or other school-controlled information may require action by the relevant educational institution.",
        "MyZkool shall provide appropriate assistance where required.",
      ],
    },
    {
      id: "data-rights",
      heading: "8. Personal Data Rights Requests",
      paragraphs: [
        "Individuals may submit applicable requests concerning:",
        "Appropriate identity verification may be required before confidential information is disclosed or modified.",
      ],
      bullets: [
        "Access to information about personal data.",
        "Correction and updating of personal information.",
        "Erasure of personal information.",
        "Withdrawal of consent.",
        "Nomination rights.",
        "Other applicable statutory privacy rights.",
      ],
    },
    {
      id: "security-reporting",
      heading: "9. Security Incident Reporting",
      paragraphs: [
        "Suspected data breaches, unauthorised access or cybersecurity incidents should be reported promptly to the official email address.",
        "MyZkool shall investigate reported incidents and take appropriate action according to applicable security and legal requirements.",
      ],
    },
    {
      id: "escalation",
      heading: "10. Escalation and Legal Remedies",
      paragraphs: [
        "If a grievance remains unresolved, the complainant may request further review through the official grievance channel.",
        "Where applicable, complainants may pursue remedies before competent authorities, including the Data Protection Board of India, in accordance with applicable statutory procedures.",
        "Nothing in this policy restricts access to remedies available under Indian law.",
      ],
    },
    {
      id: "confidentiality",
      heading: "11. Confidentiality",
      paragraphs: [
        "Grievances and supporting documentation shall be handled with appropriate confidentiality.",
        "Information shall be disclosed only to authorised persons responsible for investigating or resolving the matter, or where disclosure is legally required.",
      ],
    },
    {
      id: "updates",
      heading: "12. Policy Updates",
      paragraphs: [
        "MyZkool may update this policy to reflect legal requirements, operational changes or updated contact information.",
        "MyZkool remains committed to fair, transparent and timely grievance resolution.",
      ],
    },
  ],
};

export const ALL_LEGAL_POLICIES: LegalPolicyDocument[] = [
  PRIVACY_POLICY,
  TERMS_OF_SERVICE,
  REFUND_POLICY,
  GRIEVANCE_POLICY,
];
