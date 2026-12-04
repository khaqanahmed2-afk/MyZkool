# Decisions log
Each line records a [DECISION] item from the spec, the default used, and the phase.

- [DECISION A4.6] Promotion undo window: 24-hour undo window enabled from batch execution; blocked if attendance or fee receipts exist in target academic year. Default: 24h, Phase 1.
- [DECISION A4.7] TC approval workflow: Admin prepares draft TC and Owner approves prior to final issuance; printable letterhead with QR verification code and duplicate marking. Default: on, Phase 1.
- [DECISION B4.7] Online payment gateway provider: Razorpay as default adapter, Phase 5.
- [DECISION ACAD-1] Year-scoped academic masters: Reuse existing year-scoped classes, sections, subjects, and student_enrollments (roll_no) with transactional session copy instead of introducing duplicate class_sections or global class tables. Phase 1.
- [DECISION ACAD-2] Staff-backed teacher allocations: New class_teacher_assignments and teacher_subject_assignments reference staff(school_id, id) so all teachers (with or without login accounts) can be assigned. Phase 1.
- [DECISION ACAD-3] Academic & Exam feature availability: Academics routes are accessible across all school plans; Timetable & Examinations preserve Pro/trial feature gating in features.ts unless overridden. Phase 1.
