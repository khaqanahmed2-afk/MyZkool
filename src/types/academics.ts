/**
 * Domain types for Phase 1: Academic Foundation
 * (Sessions, Terms, Calendar, Working Days, Classes, Sections, Class Teachers, Subjects, Allocations)
 */

export type AcademicYearStatus = "draft" | "active" | "closing" | "archived";
export type AcademicYearFormat = "apr_mar" | "jan_dec" | "custom";

export interface AcademicSessionRecord {
  id: string;
  school_id: string;
  start_year: number;
  end_year: number;
  label: string;
  start_date: string;
  end_date: string;
  is_current: boolean;
  status: AcademicYearStatus;
  academic_year_format: AcademicYearFormat;
  closed_at?: string | null;
  closed_by?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface AcademicTerm {
  id: string;
  school_id: string;
  academic_year_id: string;
  name: string;
  code?: string | null;
  sort_order: number;
  start_date: string;
  end_date: string;
  is_active: boolean;
  status: "active" | "archived";
  created_at?: string;
  updated_at?: string;
}

export type CalendarEventType = "holiday" | "exam" | "event" | "ptm" | "vacation" | "other";

export interface AcademicCalendarEvent {
  id: string;
  school_id: string;
  academic_year_id: string;
  term_id?: string | null;
  event_type: CalendarEventType;
  title: string;
  description?: string | null;
  start_date: string;
  end_date: string;
  is_holiday: boolean;
  applies_to_all_classes: boolean;
  created_by?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface SchoolWorkingDay {
  id?: string;
  school_id: string;
  academic_year_id: string;
  weekday: number; // 0 = Sun, 1 = Mon .. 6 = Sat
  is_working: boolean;
  label?: string | null;
}

export interface AcademicClassRecord {
  id: string;
  school_id: string;
  academic_year_id: string;
  name: string;
  display_name?: string | null;
  code?: string | null;
  sort_order: number;
  status: "active" | "archived";
  student_count?: number;
  sections?: AcademicSectionRecord[];
  created_at?: string;
  updated_at?: string;
}

export interface AcademicSectionRecord {
  id: string;
  school_id: string;
  academic_year_id: string;
  class_id: string;
  name: string;
  display_name?: string | null;
  sort_order: number;
  capacity: number;
  room_no?: string | null;
  class_teacher_id?: string | null;
  status: "active" | "archived";
  student_count?: number;
  class_teacher?: {
    assignment_id: string;
    staff_id: string;
    full_name: string;
    employee_code?: string | null;
    email?: string | null;
    phone?: string | null;
  } | null;
  created_at?: string;
  updated_at?: string;
}

export interface TeacherStaffOption {
  id: string;
  school_id: string;
  user_id?: string | null;
  employee_code?: string | null;
  first_name: string;
  last_name?: string | null;
  full_name: string;
  email?: string | null;
  phone?: string | null;
  designation?: string | null;
  status: string;
}

export interface StudentAllocationRow {
  enrollment_id: string;
  student_id: string;
  admission_no: string;
  first_name: string;
  middle_name?: string | null;
  last_name: string;
  full_name: string;
  gender?: string | null;
  class_id: string;
  class_name?: string;
  section_id: string | null;
  section_name?: string | null;
  roll_no: string | null;
  status: string;
}

export type SubjectCategory = "compulsory" | "elective" | "co_scholastic";
export type AcademicSubjectType =
  | "core"
  | "compulsory"
  | "elective"
  | "co_scholastic"
  | "activity"
  | "other";

export interface AcademicSubjectRecord {
  id: string;
  school_id: string;
  academic_year_id: string;
  name: string;
  code?: string | null;
  subject_type: AcademicSubjectType;
  theory_applicable: boolean;
  practical_applicable: boolean;
  status: "active" | "archived";
  sort_order: number;
  created_at?: string;
  updated_at?: string;
}

export interface ClassSubjectMapping {
  id: string;
  school_id: string;
  academic_year_id: string;
  class_id: string;
  subject_id: string;
  category: SubjectCategory;
  periods_per_week: number;
  has_theory: boolean;
  has_practical: boolean;
  is_active: boolean;
  sort_order: number;
  subject?: AcademicSubjectRecord;
}

export interface TeacherSubjectAssignmentRecord {
  id: string;
  school_id: string;
  academic_year_id: string;
  section_id: string;
  subject_id: string;
  staff_id: string;
  periods_per_week: number;
  status: "active" | "inactive";
  staff?: TeacherStaffOption;
  subject?: AcademicSubjectRecord;
  section_name?: string;
  class_id?: string;
  class_name?: string;
}

export interface StudentElectiveEnrollmentRecord {
  id: string;
  school_id: string;
  academic_year_id: string;
  student_enrollment_id: string;
  student_id: string;
  subject_id: string;
  status: "active" | "dropped";
}

// ============================================================================
// Phase 2: Timetable & Academic Overview Types
// ============================================================================

export type PeriodType = "teaching" | "break" | "assembly" | "lunch";

export interface PeriodTemplate {
  id: string;
  school_id: string;
  academic_year_id: string;
  name: string;
  code?: string | null;
  period_order: number;
  start_time: string;
  end_time: string;
  period_type: PeriodType;
  is_active: boolean;
}

export interface TimetableVersion {
  id: string;
  school_id: string;
  academic_year_id: string;
  name: string;
  version_number: number;
  effective_from: string;
  effective_to?: string | null;
  status: "draft" | "published" | "archived";
  published_at?: string | null;
  notes?: string | null;
  created_at?: string;
}

export interface TimetableEntryRecord {
  id: string;
  school_id: string;
  academic_year_id: string;
  version_id: string;
  section_id: string;
  subject_id: string;
  staff_id?: string | null;
  weekday: number;
  period_id: string;
  room_no?: string | null;
  notes?: string | null;
  subject_name?: string;
  subject_code?: string | null;
  teacher_name?: string | null;
  section_name?: string;
  class_id?: string;
  class_name?: string;
  period_name?: string;
}

export interface TeacherSubstitutionRecord {
  id: string;
  school_id: string;
  academic_year_id: string;
  substitution_date: string;
  timetable_entry_id: string;
  original_staff_id?: string | null;
  substitute_staff_id: string;
  reason?: string | null;
  status: "assigned" | "completed" | "cancelled";
  original_teacher_name?: string | null;
  substitute_teacher_name?: string | null;
  class_section_label?: string | null;
  subject_name?: string | null;
  period_name?: string | null;
}

export interface AcademicOverviewData {
  session: AcademicSessionRecord | null;
  metrics: {
    totalClasses: number;
    activeSections: number;
    totalSubjects: number;
    assignedTeachers: number;
    enrolledStudents: number;
    todaysClasses: number;
    pendingLessonPlans: number;
    activeHomework: number;
    timetableConflicts: number;
  };
  syllabusProgressByClass: Array<{
    class_id: string;
    class_name: string;
    completion_pct: number;
    completed_chapters: number;
    total_chapters: number;
  }>;
  todaysSchedule: TimetableEntryRecord[];
  upcomingEvents: AcademicCalendarEvent[];
  warnings: Array<{
    code: string;
    title: string;
    description: string;
    href: string;
  }>;
}

// ============================================================================
// Phase 3: Syllabus, Lesson Plans, Homework & Academic Reports
// ============================================================================

export interface SyllabusTopicRecord {
  id: string;
  school_id: string;
  chapter_id: string;
  title: string;
  description?: string | null;
  sort_order: number;
}

export interface SyllabusChapterRecord {
  id: string;
  school_id: string;
  unit_id: string;
  title: string;
  target_date?: string | null;
  planned_periods: number;
  sort_order: number;
  topics: SyllabusTopicRecord[];
  progress?: {
    id?: string;
    section_id: string;
    status: "not_started" | "in_progress" | "completed";
    periods_taken: number;
    completed_date?: string | null;
    remarks?: string | null;
  } | null;
}

export interface SyllabusUnitRecord {
  id: string;
  school_id: string;
  syllabus_id: string;
  title: string;
  sort_order: number;
  chapters: SyllabusChapterRecord[];
}

export interface SyllabusRecord {
  id: string;
  school_id: string;
  academic_year_id: string;
  class_id: string;
  subject_id: string;
  class_name?: string;
  subject_name?: string;
  title: string;
  description?: string | null;
  status: "draft" | "active" | "archived";
  units: SyllabusUnitRecord[];
  completion_pct?: number;
}

export type LessonPlanStatus = "draft" | "submitted" | "approved" | "delivered" | "completed" | "rejected";

export interface LessonPlanRecord {
  id: string;
  school_id: string;
  academic_year_id: string;
  section_id: string;
  subject_id: string;
  staff_id?: string | null;
  chapter_id?: string | null;
  title: string;
  teaching_date: string;
  objectives?: string | null;
  teaching_method?: string | null;
  resources_needed?: string | null;
  classroom_activities?: string | null;
  assessment_details?: string | null;
  status: LessonPlanStatus;
  class_name?: string;
  section_name?: string;
  subject_name?: string;
  teacher_name?: string | null;
  chapter_title?: string | null;
  topic_ids?: string[];
  attachments?: Array<{
    id: string;
    file_name: string;
    storage_path: string;
    mime_type?: string | null;
    file_size_bytes: number;
    signed_url?: string | null;
  }>;
  reviews?: Array<{
    id: string;
    decision: string;
    feedback?: string | null;
    reviewed_at: string;
  }>;
}

export interface HomeworkRecord {
  id: string;
  school_id: string;
  academic_year_id: string;
  subject_id: string;
  staff_id?: string | null;
  title: string;
  instructions: string;
  assignment_date: string;
  due_date: string;
  submission_mode: "offline" | "online" | "none";
  max_marks?: number | null;
  status: "draft" | "published" | "closed" | "archived";
  subject_name?: string;
  teacher_name?: string | null;
  targets: Array<{
    id: string;
    class_id: string;
    section_id: string;
    class_name?: string;
    section_name?: string;
  }>;
  attachments?: Array<{
    id: string;
    file_name: string;
    storage_path: string;
    signed_url?: string | null;
  }>;
  submission_summary?: {
    total_students: number;
    submitted_count: number;
    reviewed_count: number;
    pending_count: number;
  };
}

export interface HomeworkSubmissionRow {
  student_id: string;
  student_enrollment_id: string;
  full_name: string;
  admission_no: string;
  roll_no?: string | null;
  status: "pending" | "submitted" | "late" | "reviewed" | "exempted";
  submitted_at?: string | null;
  marks_obtained?: number | null;
  feedback?: string | null;
}

export interface AcademicReportBundle {
  classStrength: Array<{
    class_name: string;
    section_name: string;
    capacity: number;
    enrolled_students: number;
    occupancy_pct: number;
    class_teacher: string;
  }>;
  teacherWorkload: Array<{
    staff_id: string;
    teacher_name: string;
    employee_code: string;
    assigned_subjects: number;
    weekly_periods: number;
  }>;
  syllabusSummary: Array<{
    class_name: string;
    section_name: string;
    subject_name: string;
    total_chapters: number;
    completed_chapters: number;
    in_progress_chapters: number;
    completion_pct: number;
  }>;
  lessonPlanSummary: Array<{
    teacher_name: string;
    total_plans: number;
    approved_or_completed: number;
    pending_approval: number;
  }>;
  homeworkSummary: Array<{
    title: string;
    subject_name: string;
    due_date: string;
    status: string;
    submitted_count: number;
    total_target_students: number;
  }>;
  subjectAllocation: Array<{
    class_name: string;
    section_name: string;
    subject_name: string;
    category: string;
    teacher_name: string;
    periods_per_week: number;
  }>;
  promotionSummary: Array<{
    batch_id: string;
    from_year_label: string;
    to_year_label: string;
    promoted: number;
    retained: number;
    graduated: number;
    held: number;
    created_at: string;
  }>;
}

