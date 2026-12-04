/**
 * Domain types for Examination Module (Independent from Academics UI, linked via central IDs)
 */

export type ExamStatus = "draft" | "scheduled" | "marks_entry" | "moderation" | "published" | "archived";

export interface ExamTypeRecord {
  id: string;
  school_id: string;
  name: string;
  code?: string | null;
  description?: string | null;
  default_weightage_pct: number;
  sort_order: number;
  status: "active" | "archived";
}

export interface ExamRecord {
  id: string;
  school_id: string;
  academic_year_id: string;
  term_id?: string | null;
  exam_type_id: string;
  name: string;
  code?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  instructions?: string | null;
  status: ExamStatus;
  published_at?: string | null;
  exam_type_name?: string;
  term_name?: string | null;
  class_ids?: string[];
  class_names?: string[];
  participant_count?: number;
}

export interface ExamAssessmentComponentRecord {
  id: string;
  school_id: string;
  exam_subject_id: string;
  name: string;
  component_type: "theory" | "practical" | "internal" | "oral" | "project" | "other";
  max_marks: number;
  passing_marks: number;
  weightage_pct: number;
  sort_order: number;
}

export interface ExamSubjectConfigRecord {
  id: string;
  school_id: string;
  exam_id: string;
  class_id: string;
  subject_id: string;
  class_name?: string;
  subject_name?: string;
  subject_code?: string | null;
  max_marks: number;
  passing_marks: number;
  is_optional: boolean;
  include_in_result: boolean;
  sort_order: number;
  components: ExamAssessmentComponentRecord[];
}

export interface ExamParticipantRecord {
  id: string;
  school_id: string;
  exam_id: string;
  student_id: string;
  student_enrollment_id: string;
  class_id: string;
  section_id?: string | null;
  eligibility_status: "eligible" | "detained" | "exempted" | "withheld";
  remarks?: string | null;
  full_name?: string;
  admission_no?: string;
  class_name?: string;
  section_name?: string | null;
  class_roll_no?: string | null;
}

export interface ExamRoomRecord {
  id: string;
  school_id: string;
  name: string;
  code?: string | null;
  capacity: number;
  building_floor?: string | null;
  status: "active" | "archived";
}

export interface ExamScheduleEntryRecord {
  id: string;
  school_id: string;
  exam_id: string;
  exam_subject_id?: string | null;
  class_id: string;
  subject_id: string;
  exam_date: string;
  start_time: string;
  end_time: string;
  shift_name?: string | null;
  room_id?: string | null;
  room_no?: string | null;
  notes?: string | null;
  class_name?: string;
  subject_name?: string;
  room_name?: string | null;
  invigilators?: Array<{
    id: string;
    staff_id: string;
    staff_name: string;
    role: "chief" | "invigilator" | "reliever";
  }>;
}

export interface AdmitCardTemplateRecord {
  id: string;
  school_id: string;
  name: string;
  show_photo: boolean;
  show_qr: boolean;
  show_instructions: boolean;
  instructions_text?: string | null;
  header_note?: string | null;
  footer_note?: string | null;
  is_default: boolean;
}

export interface ExamAdmitCardRecord {
  id: string;
  school_id: string;
  exam_id: string;
  student_id: string;
  exam_roll_number_id?: string | null;
  template_id?: string | null;
  verification_code: string;
  status: "generated" | "issued" | "withheld" | "revoked";
  withhold_reason?: string | null;
  generated_at: string;
  issued_at?: string | null;
  roll_number?: string;
  seat_number?: string | null;
  room_name?: string | null;
  student_name?: string;
  admission_no?: string;
  father_name?: string | null;
  photo_url?: string | null;
  class_id?: string;
  class_name?: string;
  section_name?: string | null;
}

// ============================================================================
// Phase 5: Grading, Marks Entry, Result Engine & Overview
// ============================================================================

export interface GradeBoundaryRecord {
  id: string;
  school_id: string;
  grading_scheme_id: string;
  grade_label: string;
  min_percentage: number;
  max_percentage: number;
  grade_point?: number | null;
  remarks?: string | null;
  sort_order: number;
}

export interface GradingSchemeRecord {
  id: string;
  school_id: string;
  name: string;
  scheme_type: "percentage" | "gpa" | "marks_band";
  description?: string | null;
  is_default: boolean;
  status: "active" | "archived";
  boundaries: GradeBoundaryRecord[];
}

export interface ExamPassingRuleRecord {
  id: string;
  school_id: string;
  exam_id: string;
  class_id: string;
  grading_scheme_id?: string | null;
  min_overall_percentage: number;
  require_subject_pass: boolean;
  require_component_pass: boolean;
  max_compartment_subjects: number;
  grace_marks_limit: number;
}

export interface MarksRosterRow {
  student_id: string;
  student_name: string;
  admission_no: string;
  roll_number?: string | null;
  section_id?: string | null;
  section_name?: string | null;
  eligibility_status: string;
  attendance_status: "present" | "absent" | "exempted" | "not_assessed" | "pending";
  marks_obtained: number | null;
  max_marks: number;
  remarks?: string | null;
}

export interface MarksGridBundle {
  batch: {
    id: string;
    status: "draft" | "submitted" | "approved" | "locked";
  } | null;
  max_marks: number;
  passing_marks: number;
  rows: MarksRosterRow[];
}

export interface ExamResultRunRecord {
  id: string;
  school_id: string;
  exam_id: string;
  class_id: string;
  class_name?: string;
  version_number: number;
  total_students: number;
  passed_count: number;
  compartment_count: number;
  failed_count: number;
  withheld_count: number;
  highest_percentage: number;
  average_percentage: number;
  status: "computed" | "published" | "superseded";
  computed_at: string;
  published_at?: string | null;
}

export interface ExamResultRowRecord {
  id: string;
  run_id: string;
  student_id: string;
  student_name: string;
  admission_no: string;
  roll_number?: string | null;
  section_id?: string | null;
  section_name?: string | null;
  total_obtained: number;
  total_max: number;
  percentage: number;
  gpa?: number | null;
  overall_grade?: string | null;
  result_status: "pass" | "compartment" | "fail" | "withheld" | "absent";
  rank_in_class?: number | null;
  rank_in_section?: number | null;
  is_withheld: boolean;
  subjects: Array<{
    subject_id: string;
    subject_name: string;
    marks_obtained: number | null;
    max_marks: number;
    percentage: number | null;
    grade: string | null;
    attendance_status: string;
    is_pass: boolean;
  }>;
}

export interface ExamOverviewData {
  metrics: {
    totalExams: number;
    upcomingExams: number;
    marksEntryPending: number;
    publishedResults: number;
  };
  recentExams: ExamRecord[];
  warnings: Array<{
    code: string;
    title: string;
    description: string;
    href: string;
  }>;
}

// ============================================================================
// Phase 6: Report Cards, Exam Reports & Promotion Integration
// ============================================================================

export interface ReportCardTemplateRecord {
  id: string;
  school_id: string;
  name: string;
  show_attendance: boolean;
  show_rank: boolean;
  show_class_teacher_remark: boolean;
  show_principal_remark: boolean;
  show_grading_legend: boolean;
  header_note?: string | null;
  footer_note?: string | null;
  is_default: boolean;
}

export interface StudentReportCardBundle {
  student_id: string;
  student_name: string;
  admission_no: string;
  father_name?: string | null;
  mother_name?: string | null;
  dob?: string | null;
  class_name: string;
  section_name?: string | null;
  roll_number?: string | null;
  exam_name: string;
  session_label: string;
  total_obtained: number;
  total_max: number;
  percentage: number;
  gpa?: number | null;
  overall_grade?: string | null;
  result_status: string;
  rank_in_class?: number | null;
  attendance_summary: {
    total_days: number;
    present_days: number;
    attendance_pct: number;
  };
  subjects: Array<{
    subject_id: string;
    subject_name: string;
    marks_obtained: number | null;
    max_marks: number;
    percentage: number | null;
    grade: string | null;
    attendance_status: string;
    is_pass: boolean;
    component_breakdown?: Array<{ name: string; marks_obtained: number | null; max_marks: number }>;
  }>;
  remarks: {
    class_teacher_remark?: string | null;
    principal_remark?: string | null;
    promoted_to_class_label?: string | null;
    conduct_grade?: string | null;
  };
}

export interface ExamAnalyticsBundle {
  examName: string;
  classStats: Array<{
    class_name: string;
    total_students: number;
    passed_count: number;
    compartment_count: number;
    failed_count: number;
    pass_pct: number;
    average_pct: number;
    highest_pct: number;
  }>;
  subjectStats: Array<{
    class_name: string;
    subject_name: string;
    appeared_count: number;
    passed_count: number;
    absent_count: number;
    average_marks: number;
    highest_marks: number;
    pass_pct: number;
  }>;
  toppers: Array<{
    rank: number;
    student_name: string;
    admission_no: string;
    class_name: string;
    section_name: string;
    percentage: number;
    overall_grade: string;
  }>;
}

export interface PromotionCandidateRow {
  student_id: string;
  source_enrollment_id: string;
  admission_no: string;
  full_name: string;
  current_class_id: string;
  current_class_name: string;
  current_section_id: string | null;
  current_section_name: string | null;
  roll_no: string | null;
  exam_result_status: string | null;
  exam_percentage: number | null;
  recommended_decision: "promote" | "retain" | "graduate" | "hold";
  outstanding_dues_paise: number;
}


