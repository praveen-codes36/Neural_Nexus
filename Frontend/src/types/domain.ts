export type DataMode = 'development-seed' | 'live-api';

export type UserRole = 'admin' | 'coordinator' | 'faculty' | 'viewer';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  departmentCode?: string;
  designation: string;
}

export interface Institution {
  id: string;
  name: string;
  shortName: string;
  code: string;
  type: 'NIT' | 'IIT' | 'Central University' | 'State University';
  city: string;
  state: string;
  academicSession: string;
  examinationCycle: string;
  examWindowDays: number;
  startDate: string;
  endDate: string;
  controllerOfExaminations: string;
  contactEmail: string;
  isSampleData: boolean;
}

export interface Department {
  id: string;
  code: string;
  name: string;
  institutionId?: string;
  buildingBlock: string;
  headOfDepartment: string;
  status?: 'active' | 'archived';
  studentCount?: number;
}

export interface Semester {
  id: string;
  code: string;
  name: string;
  number: number;
  academicYear: string;
  departmentId?: string;
  cohortLabel?: string;
  status?: 'active' | 'planned' | 'completed';
  isActive: boolean;
}

export type AccessibilityRequirement =
  | 'none'
  | 'wheelchair-ground-floor'
  | 'extra-time-30m'
  | 'scribe-required'
  | 'large-print'
  | 'medical-isolation';

export interface Student {
  id: string;
  rollNumber: string;
  name: string;
  email: string;
  departmentId: string;
  semesterId: string;
  batchYear: number;
  accessibilityNeed: AccessibilityRequirement;
  status: 'active' | 'detained' | 'deferred';
}

export interface Course {
  id: string;
  code: string;
  title: string;
  departmentId: string;
  semesterId: string;
  credits: number;
  examType: 'theory' | 'practical' | 'open-elective';
  category?: 'Core' | 'Elective' | 'Lab' | 'Open Elective';
  durationMinutes: number;
  facultyId: string;
  requiresLab: boolean;
}

export interface RegistrationHistoryEntry {
  id: string;
  timestamp: string;
  action: 'enrolled' | 'verified' | 'unverified' | 'removed' | 'bulk-imported';
  studentRoll: string;
  courseCode: string;
  actor: string;
  note?: string;
}

export interface Registration {
  id: string;
  studentId: string;
  courseId: string;
  semesterId: string;
  registrationType: 'regular' | 'backlog' | 'audit';
  verified: boolean;
  createdAt?: string;
}

export interface Faculty {
  id: string;
  employeeCode: string;
  name: string;
  email: string;
  phone?: string;
  departmentId: string;
  designation: 'Professor' | 'Associate Professor' | 'Assistant Professor';
  maxInvigilationDuties: number;
  available: boolean;
  eligibleForInvigilation?: boolean;
  unavailableDates?: string[];
  leaveDates?: string[];
}

export interface TeachingAssistant {
  id: string;
  rollCode: string;
  name: string;
  email: string;
  departmentId: string;
  program: 'PhD' | 'MTech';
  maxDuties: number;
  available: boolean;
  eligible?: boolean;
  unavailableDates?: string[];
}

export interface Seat {
  id: string;
  roomId: string;
  row: number;
  column: number;
  label: string;
  accessible: boolean;
  usable: boolean;
}

export interface Room {
  id: string;
  code: string;
  name: string;
  building: string;
  floor: number;
  isGroundFloor?: boolean;
  wing?: 'West' | 'Center' | 'East';
  rows: number;
  columns: number;
  capacity: number;
  accessible: boolean;
  isSickRoom: boolean;
  available?: boolean;
  layoutConfigured?: boolean;
  hasPowerBackup?: boolean;
  hasCctv?: boolean;
}

export interface Examination {
  id: string;
  name: string;
  academicSession: string;
  startDate: string;
  endDate: string;
  status: 'draft' | 'scheduled' | 'validated' | 'published';
}

export interface ExaminationSlot {
  id: string;
  examinationId: string;
  dayIndex: number;
  date: string;
  session: 'FN' | 'AN';
  label: string;
  startTime: string;
  endTime: string;
}

export interface CalendarHoliday {
  date: string;
  reason: string;
}

export interface CalendarPolicyConfig {
  startDate: string;
  endDate: string;
  examDurationMinutes: number;
  sessionsPerDay: 1 | 2;
  fnStartTime: string;
  fnEndTime: string;
  anStartTime: string;
  anEndTime: string;
  holidays: CalendarHoliday[];
  nonWorkingWeekdays: number[];
  institutionCode: string;
  academicSession: string;
}

export interface MandatoryRulesConfig {
  preventDirectStudentClashes: true;
  enforceRoomCapacityCeiling: true;
  enforceAccessibilityAccommodations: true;
  enforceFacultyEligibility: true;
  requireDedicatedSickRoom: boolean;
  enforceStrictPreparationGap: boolean;
  enforceStrictDepartmentMixing: boolean;
  enforceStrictSeatAdjacency: boolean;
  enforceFacultyQuotaCaps: boolean;
  enforceTaWorkloadFairness: boolean;
}

export interface OptimizationPreferencesConfig {
  targetRoomUtilizationPercent: number;
  departmentInterleavingWeight: number;
  seatAdjacencyAvoidanceWeight: number;
  facultyWorkloadBalanceWeight: number;
  taWorkloadBalanceWeight: number;
}

export interface FacultyDesignationQuota {
  id: string;
  designation: string;
  regularDutyQuota: number | null;
  reserveDutyQuota: number | null;
  eligible: boolean;
  active: boolean;
  defaultOrigin: string;
}

export interface TaPolicyConfig {
  seatsPerTa: number;
  roundingMethod: 'ceil' | 'round' | 'floor';
  maxWorkloadDifference: number;
  reservePolicy: 'none' | 'fixed-per-slot' | 'percentage';
  reserveValue: number;
  eligiblePrograms: Array<'PhD' | 'MTech'>;
  requireVerifiedEligibility: boolean;
  requireFullWindowAvailability: boolean;
  minAvailableSlotsRequired: number;
}

export interface PolicyFieldDiff {
  section:
    | 'Calendar'
    | 'Mandatory Rules'
    | 'Optimization Preferences'
    | 'Faculty Quotas'
    | 'TA Configuration';
  fieldPath: string;
  label: string;
  before: string;
  after: string;
}

export interface PolicyChangeEntry {
  version: string;
  timestamp: string;
  author: string;
  action: 'created' | 'draft-saved' | 'published' | 'reverted';
  summary: string;
  diffs: PolicyFieldDiff[];
}

export interface Policy {
  id: string;
  version: string;
  name: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  status: 'draft' | 'published' | 'archived';
  sourceAttribution: string;
  changeHistory: PolicyChangeEntry[];

  // Core flat solver flags (kept synced with structured sections for backward compatibility)
  minPreparationGapDays: number;
  maxExamsPerDayPerStudent: number;
  enforceDepartmentInterleaving: boolean;
  reserveSickRoomCapacity: number;
  prioritizeGroundFloorForAccessibility: boolean;
  maxConsecutiveDutiesPerFaculty: number;
  invigilatorsPerRoom: number;
  taPerRoom: number;
  allowMorningAndAfternoonSameDay: boolean;

  // Structured Policy & Configuration Centre sections
  calendar: CalendarPolicyConfig;
  mandatoryRules: MandatoryRulesConfig;
  optimizationPreferences: OptimizationPreferencesConfig;
  facultyQuotas: FacultyDesignationQuota[];
  taConfig: TaPolicyConfig;
}

export interface RoomAllocation {
  id: string;
  slotId: string;
  roomId: string;
  courseIds: string[];
  assignedStudentCount: number;
  roomCapacity: number;
  utilizationPercent: number;
}

export interface SeatAllocation {
  id: string;
  slotId: string;
  roomId: string;
  seatId: string;
  seatLabel: string;
  row: number;
  column: number;
  studentId: string;
  courseId: string;
  departmentId: string;
  isAccessibleSeat: boolean;
}

export interface FacultyAssignment {
  id: string;
  slotId: string;
  roomId: string;
  facultyId: string;
  role: 'Chief Invigilator' | 'Invigilator' | 'Relief Squad';
}

export interface TAAssignment {
  id: string;
  slotId: string;
  roomId: string;
  taId: string;
  role: 'Hall Assistant' | 'Accessibility Scribe Escort';
}

export interface TimetableEntry {
  id: string;
  courseId: string;
  slotId: string;
  roomAllocations: RoomAllocation[];
  enrolledCount: number;
}

export interface Timetable {
  id: string;
  examinationId: string;
  generatedAt: string;
  mode: DataMode;
  policyId?: string;
  policyVersion?: string;
  policySnapshotSummary?: string;
  entries: TimetableEntry[];
  unscheduledCourseIds: string[];
}

export interface ValidationIssue {
  id: string;
  severity: 'error' | 'warning' | 'info';
  category:
    | 'student-clash'
    | 'preparation-gap'
    | 'room-capacity'
    | 'seating-adjacency'
    | 'accessibility'
    | 'invigilation'
    | 'unscheduled-course';
  title: string;
  description: string;
  affectedEntityIds: string[];
}

export interface ValidationReport {
  id: string;
  generatedAt: string;
  status: 'passed' | 'warnings' | 'failed';
  totalChecksRun: number;
  hardViolationsCount: number;
  softWarningsCount: number;
  studentClashesCount: number;
  gapViolationsCount: number;
  capacityOverflowCount: number;
  adjacencyConflictsCount: number;
  accessibilityUnmetCount: number;
  averageRoomUtilization: number;
  issues: ValidationIssue[];
}

export interface GenerationJob {
  id: string;
  status: 'idle' | 'running' | 'completed' | 'failed';
  startedAt: string | null;
  completedAt: string | null;
  progressPercent: number;
  stageLabel: string;
  scheduledCount: number;
  totalCoursesCount: number;
  errorMessage: string | null;
}

export interface ApiClientConfig {
  baseUrl: string;
  mode: DataMode;
  timeoutMs: number;
}

export type ActivityCategory =
  | 'dataset-import'
  | 'student-update'
  | 'faculty-change'
  | 'policy-change'
  | 'generation-attempt'
  | 'department-update'
  | 'semester-update'
  | 'room-update';

export interface ActivityRecord {
  id: string;
  category: ActivityCategory;
  title: string;
  detail: string;
  actor: string;
  timestamp: string;
  status: 'completed' | 'warning' | 'failed';
  targetRoute: string;
}

export interface HistoricalBaselineSnapshot {
  capturedAt: string;
  studentCount: number;
  courseCount: number;
  roomCount: number;
  availableFacultyCount: number;
}

export type ServiceConnectionStatus =
  | 'connected'
  | 'standby-seed'
  | 'checking'
  | 'unavailable'
  | 'unknown';

export interface SystemHealthState {
  backendStatus: ServiceConnectionStatus;
  backendMessage: string;
  databaseStatus: ServiceConnectionStatus;
  databaseMessage: string;
  optimizerStatus: ServiceConnectionStatus;
  optimizerMessage: string;
  lastSyncedAt: string | null;
}
