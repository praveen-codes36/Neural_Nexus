import type {
  AccessibilityRequirement,
  Course,
  Department,
  Examination,
  ExaminationSlot,
  Faculty,
  Institution,
  Policy,
  Registration,
  Room,
  Seat,
  Semester,
  Student,
  TeachingAssistant,
} from '../types/domain';

/**
 * Deterministic Mulberry32 PRNG for reproducible synthetic development data.
 * Sample scale targets (development dataset only):
 * - 8 departments
 * - 4 semesters
 * - 600 students
 * - 161 courses
 * - 40 faculty
 * - 23 teaching assistants
 * - 6 regular rooms + 1 designated sick room
 * - 14-day examination window
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST_NAMES = [
  'Aarav', 'Aditi', 'Akash', 'Ananya', 'Arjun', 'Bhavna', 'Chaitanya', 'Deepika',
  'Devansh', 'Divya', 'Esha', 'Gaurav', 'Harsh', 'Ishita', 'Kabir', 'Kavya',
  'Kiran', 'Kritika', 'Lakshay', 'Manish', 'Meera', 'Nikhil', 'Nandini', 'Omkar',
  'Pallavi', 'Pranav', 'Priya', 'Rahul', 'Riya', 'Rohan', 'Sanya', 'Siddharth',
  'Sneha', 'Tanvi', 'Utkarsh', 'Vaishnavi', 'Varun', 'Vidya', 'Vikram', 'Yash',
];

const LAST_NAMES = [
  'Sharma', 'Verma', 'Patel', 'Reddy', 'Nair', 'Iyer', 'Kulkarni', 'Deshmukh',
  'Gupta', 'Singh', 'Choudhary', 'Mishra', 'Banerjee', 'Mukherjee', 'Joshi', 'Rao',
  'Bhatt', 'Mehta', 'Agarwal', 'Tiwari', 'Menon', 'Pillai', 'Saxena', 'Chopra',
];

const COURSE_SUBJECTS: Record<string, string[]> = {
  CSE: [
    'Data Structures & Algorithms', 'Operating Systems', 'Computer Networks',
    'Database Management Systems', 'Compiler Design', 'Theory of Computation',
    'Distributed Systems', 'Machine Learning Foundations', 'Computer Architecture',
    'Software Engineering', 'Cryptography & Network Security', 'Cloud Computing Systems',
    'Parallel Algorithms', 'Artificial Intelligence', 'Formal Verification',
    'Information Retrieval', 'Embedded Systems Design', 'Human-Computer Interaction',
    'Graph Theory & Combinatorics', 'Digital Logic Design', 'Programming Paradigms',
  ],
  ECE: [
    'Analog Electronic Circuits', 'Digital Signal Processing', 'VLSI Design',
    'Microprocessors & Microcontrollers', 'Electromagnetic Fields', 'Communication Systems',
    'Control Systems Engineering', 'Optical Fiber Communications', 'RF & Microwave Engineering',
    'Embedded Real-Time Systems', 'Wireless Sensor Networks', 'Semiconductor Devices',
    'Information Theory & Coding', 'Antenna & Wave Propagation', 'CMOS Circuit Design',
    'Radar & Satellite Systems', 'Instrumentation & Sensors', 'Network Analysis & Synthesis',
    'Nanoelectronics', 'Biomedical Signal Processing',
  ],
  ME: [
    'Engineering Thermodynamics', 'Fluid Mechanics', 'Strength of Materials',
    'Kinematics of Machinery', 'Heat & Mass Transfer', 'Manufacturing Processes',
    'Finite Element Analysis', 'Machine Design', 'Internal Combustion Engines',
    'Refrigeration & Air Conditioning', 'Robotics & Mechatronics', 'CAD/CAM Systems',
    'Operations Research', 'Industrial Tribology', 'Composite Materials',
    'Gas Dynamics & Propulsion', 'Vibration & Acoustics', 'Metrology & Quality Control',
    'Computational Fluid Dynamics', 'Power Plant Engineering',
  ],
  CE: [
    'Structural Analysis', 'Geotechnical Engineering', 'Fluid Mechanics & Hydraulics',
    'Transportation Engineering', 'Environmental Engineering', 'Reinforced Concrete Design',
    'Steel Structures Design', 'Surveying & Geomatics', 'Hydrology & Water Resources',
    'Construction Planning & Management', 'Foundation Engineering', 'Urban Mobility Systems',
    'Prestressed Concrete', 'Earthquake Resistant Design', 'Remote Sensing & GIS',
    'Pavement Materials & Design', 'Solid Waste Management', 'Bridge Engineering',
    'Soil Dynamics', 'Building Materials & Technology',
  ],
  EE: [
    'Electrical Machines', 'Power Systems Analysis', 'Power Electronics',
    'Control System Theory', 'High Voltage Engineering', 'Switchgear & Protection',
    'Renewable Energy Systems', 'Smart Grid Technologies', 'Electrical Measurements',
    'Digital Control Systems', 'Electric Drives & Traction', 'Signals & Systems',
    'Microgrid Control', 'Power System Economics', 'Electromagnetic Compatibility',
    'Industrial Automation & PLC', 'HVDC Transmission', 'Energy Storage Systems',
    'Optimal Control', 'Reliability of Power Systems',
  ],
  CHE: [
    'Chemical Process Calculations', 'Chemical Reaction Engineering', 'Mass Transfer Operations',
    'Heat Transfer Operations', 'Process Dynamics & Control', 'Thermodynamics of Solutions',
    'Transport Phenomena', 'Process Equipment Design', 'Polymer Science & Technology',
    'Petroleum Refining Engineering', 'Biochemical Engineering', 'Environmental Pollution Control',
    'Process Modeling & Simulation', 'Catalysis & Surface Chemistry', 'Membrane Separation Processes',
    'Plant Design & Economics', 'Electrochemical Engineering', 'Nanotechnology in Catalysis',
    'Fluid Particle Mechanics', 'Industrial Safety & Hazard Analysis',
  ],
  BT: [
    'Molecular Biology', 'Genetics & Genomics', 'Bioprocess Engineering',
    'Enzyme Technology', 'Immunology', 'Bioinformatics & Sequence Analysis',
    'Cell Biology & Tissue Culture', 'Recombinant DNA Technology', 'Microbial Biotechnology',
    'Protein Engineering', 'Downstream Processing', 'Biomedical Instrumentation',
    'Structural Biology', 'Metabolic Engineering', 'Plant Biotechnology',
    'Biostatistics & Experimental Design', 'Environmental Biotechnology', 'Nanobiotechnology',
    'Systems Biology', 'Pharmaceutical Biotechnology',
  ],
  HSS: [
    'Engineering Economics', 'Technical & Institutional Communication', 'Science, Technology & Society',
    'Constitutional Law & Ethics', 'Macroeconomic Policy', 'Cognitive Psychology',
    'Operations & Supply Chain Economics', 'Modern Indian Administrative History',
    'Environmental Policy & Governance', 'Organizational Behaviour', 'Logic & Philosophy of Science',
    'Quantitative Social Research', 'Public Finance & Infrastructure', 'Intellectual Property Rights',
    'Urban Sociology', 'Applied Linguistics', 'Industrial Relations', 'Decision Theory',
    'Ethics in Digital Governance', 'Design Thinking & Public Systems',
  ],
};

export interface SeedDataset {
  institution: Institution;
  departments: Department[];
  semesters: Semester[];
  students: Student[];
  courses: Course[];
  registrations: Registration[];
  faculty: Faculty[];
  teachingAssistants: TeachingAssistant[];
  rooms: Room[];
  seats: Seat[];
  examination: Examination;
  slots: ExaminationSlot[];
  defaultPolicy: Policy;
}

export function generateSeedDataset(seed = 20261202): SeedDataset {
  const rng = createSeededRng(seed);

  const institution: Institution = {
    id: 'inst-nitt-dev',
    name: 'National Institute of Technology, Sample Campus',
    shortName: 'NIT Sample Campus',
    code: 'INST-DEV-001',
    type: 'NIT',
    city: 'Tiruchirappalli',
    state: 'Tamil Nadu',
    academicSession: '2026–27 (Autumn)',
    examinationCycle: 'End-Semester Theory Examinations (Sample)',
    examWindowDays: 14,
    startDate: '2026-12-07',
    endDate: '2026-12-20',
    controllerOfExaminations: 'Prof. R. Subramanian (Sample)',
    contactEmail: 'coe-sample@examsync.edu.in',
    isSampleData: true,
  };

  const deptSpecs: Array<{ code: string; name: string; block: string }> = [
    { code: 'CSE', name: 'Computer Science & Engineering', block: 'Academic Block A' },
    { code: 'ECE', name: 'Electronics & Communication Engineering', block: 'Academic Block B' },
    { code: 'ME', name: 'Mechanical Engineering', block: 'Workshop & Design Wing' },
    { code: 'CE', name: 'Civil Engineering', block: 'Structures & Survey Block' },
    { code: 'EE', name: 'Electrical & Electronics Engineering', block: 'Power Systems Wing' },
    { code: 'CHE', name: 'Chemical Engineering', block: 'Process Engineering Block' },
    { code: 'BT', name: 'Biotechnology', block: 'Life Sciences Annex' },
    { code: 'HSS', name: 'Humanities & Social Sciences', block: 'Central Lecture Complex' },
  ];

  const departments: Department[] = deptSpecs.map((d, idx) => ({
    id: `dept-${d.code.toLowerCase()}`,
    code: d.code,
    name: d.name,
    institutionId: institution.id,
    buildingBlock: d.block,
    headOfDepartment: `Prof. ${FIRST_NAMES[(idx * 5) % FIRST_NAMES.length]} ${LAST_NAMES[(idx * 3) % LAST_NAMES.length]}`,
    status: 'active',
  }));

  const semesters: Semester[] = [
    { id: 'sem-1', code: 'SEM-I', name: 'Semester I (First Year)', number: 1, academicYear: '2026-27', departmentId: 'all', cohortLabel: '2026–2030 UG Batch', status: 'active', isActive: true },
    { id: 'sem-3', code: 'SEM-III', name: 'Semester III (Second Year)', number: 3, academicYear: '2026-27', departmentId: 'all', cohortLabel: '2025–2029 UG Batch', status: 'active', isActive: true },
    { id: 'sem-5', code: 'SEM-V', name: 'Semester V (Third Year)', number: 5, academicYear: '2026-27', departmentId: 'all', cohortLabel: '2024–2028 UG Batch', status: 'active', isActive: true },
    { id: 'sem-7', code: 'SEM-VII', name: 'Semester VII (Final Year)', number: 7, academicYear: '2026-27', departmentId: 'all', cohortLabel: '2023–2027 UG Batch', status: 'active', isActive: true },
  ];

  // 40 faculty across 8 departments (5 per department)
  const designations: Faculty['designation'][] = [
    'Professor',
    'Associate Professor',
    'Assistant Professor',
    'Assistant Professor',
    'Associate Professor',
  ];
  const faculty: Faculty[] = [];
  for (let dIdx = 0; dIdx < departments.length; dIdx++) {
    const dept = departments[dIdx];
    for (let f = 0; f < 5; f++) {
      const idx = dIdx * 5 + f;
      const first = FIRST_NAMES[(idx * 7 + 3) % FIRST_NAMES.length];
      const last = LAST_NAMES[(idx * 5 + 1) % LAST_NAMES.length];
      faculty.push({
        id: `fac-${String(idx + 1).padStart(3, '0')}`,
        employeeCode: `FAC-${dept.code}-${String(f + 1).padStart(2, '0')}`,
        name: `Dr. ${first} ${last}`,
        email: `${first.toLowerCase()}.${last.toLowerCase()}${idx}@sample.edu.in`,
        phone: `+91-94430-${String(10100 + idx).slice(-5)}`,
        departmentId: dept.id,
        designation: designations[f],
        maxInvigilationDuties: 6,
        available: true,
        eligibleForInvigilation: true,
        unavailableDates: [],
        leaveDates: [],
      });
    }
  }

  // 23 teaching assistants distributed across departments
  const teachingAssistants: TeachingAssistant[] = [];
  for (let i = 0; i < 23; i++) {
    const dept = departments[i % departments.length];
    const first = FIRST_NAMES[(i * 11 + 2) % FIRST_NAMES.length];
    const last = LAST_NAMES[(i * 7 + 4) % LAST_NAMES.length];
    teachingAssistants.push({
      id: `ta-${String(i + 1).padStart(3, '0')}`,
      rollCode: `TA-${dept.code}-${String(i + 1).padStart(2, '0')}`,
      name: `${first} ${last}`,
      email: `ta.${first.toLowerCase()}.${i + 1}@sample.edu.in`,
      departmentId: dept.id,
      program: i % 3 === 0 ? 'PhD' : 'MTech',
      maxDuties: 8,
      available: true,
      eligible: true,
      unavailableDates: [],
    });
  }

  // 161 courses: 20 per department for 7 depts + 21 for CSE = 161 courses
  const courses: Course[] = [];
  let courseCounter = 1;
  for (let dIdx = 0; dIdx < departments.length; dIdx++) {
    const dept = departments[dIdx];
    const titles = COURSE_SUBJECTS[dept.code];
    const countForDept = dept.code === 'CSE' ? 21 : 20;
    const deptFaculty = faculty.filter((f) => f.departmentId === dept.id);
    for (let c = 0; c < countForDept; c++) {
      const sem = semesters[c % semesters.length];
      const level = sem.number * 100 + (Math.floor(c / 4) + 1) * 10 + (c % 9);
      const isOpenElective = dept.code === 'HSS' || c % 9 === 8;
      courses.push({
        id: `crs-${String(courseCounter).padStart(3, '0')}`,
        code: `${dept.code}${level}`,
        title: titles[c % titles.length],
        departmentId: dept.id,
        semesterId: sem.id,
        credits: c % 4 === 0 ? 4 : 3,
        examType: isOpenElective ? 'open-elective' : 'theory',
        category: isOpenElective ? 'Open Elective' : c % 5 === 4 ? 'Elective' : 'Core',
        durationMinutes: 180,
        facultyId: deptFaculty[c % deptFaculty.length].id,
        requiresLab: false,
      });
      courseCounter++;
    }
  }

  // 600 students distributed evenly across 8 departments (75 each, ~18-19 per semester)
  const accessibilityPool: AccessibilityRequirement[] = [
    'wheelchair-ground-floor',
    'extra-time-30m',
    'scribe-required',
    'large-print',
    'medical-isolation',
  ];
  const students: Student[] = [];
  for (let s = 0; s < 600; s++) {
    const dept = departments[s % departments.length];
    const sem = semesters[Math.floor(s / departments.length) % semesters.length];
    const batchYear = 2026 - Math.floor((sem.number - 1) / 2);
    const seq = Math.floor(s / departments.length) + 1;
    const first = FIRST_NAMES[Math.floor(rng() * FIRST_NAMES.length)];
    const last = LAST_NAMES[Math.floor(rng() * LAST_NAMES.length)];
    // ~4% of students have recorded accessibility needs
    let accessibilityNeed: AccessibilityRequirement = 'none';
    if (s % 25 === 7) {
      accessibilityNeed = accessibilityPool[(s / 25) | 0 % accessibilityPool.length] || 'wheelchair-ground-floor';
      accessibilityNeed = accessibilityPool[Math.floor(s / 25) % accessibilityPool.length];
    }
    students.push({
      id: `stu-${String(s + 1).padStart(3, '0')}`,
      rollNumber: `${dept.code}${String(batchYear).slice(-2)}B${String(seq).padStart(3, '0')}`,
      name: `${first} ${last}`,
      email: `${dept.code.toLowerCase()}${String(batchYear).slice(-2)}b${String(seq).padStart(3, '0')}@sample.edu.in`,
      departmentId: dept.id,
      semesterId: sem.id,
      batchYear,
      accessibilityNeed,
      status: 'active',
    });
  }

  // Update department studentCounts
  for (const dept of departments) {
    dept.studentCount = students.filter((st) => st.departmentId === dept.id).length;
  }

  // Generate registrations: each student registers for 4 core courses in their dept+sem
  // plus 1 HSS / open elective course
  const registrations: Registration[] = [];
  let regCounter = 1;
  const hssCourses = courses.filter((c) => c.departmentId === 'dept-hss');
  for (const student of students) {
    const matchingCourses = courses.filter(
      (c) => c.departmentId === student.departmentId && c.semesterId === student.semesterId
    );
    const chosen = matchingCourses.slice(0, 4);
    for (const course of chosen) {
      registrations.push({
        id: `reg-${String(regCounter++).padStart(4, '0')}`,
        studentId: student.id,
        courseId: course.id,
        semesterId: student.semesterId,
        registrationType: 'regular',
        verified: true,
      });
    }
    // Add 1 HSS/open-elective matching the semester if available
    const electivePool = hssCourses.filter((c) => c.semesterId === student.semesterId);
    const elective = electivePool.length > 0
      ? electivePool[Math.floor(rng() * electivePool.length)]
      : hssCourses[Math.floor(rng() * hssCourses.length)];
    if (elective && !chosen.some((c) => c.id === elective.id)) {
      registrations.push({
        id: `reg-${String(regCounter++).padStart(4, '0')}`,
        studentId: student.id,
        courseId: elective.id,
        semesterId: student.semesterId,
        registrationType: 'regular',
        verified: true,
      });
    }
  }

  // Ensure every single one of the 161 courses has enrolled students so none are orphaned
  const registeredCourseIds = new Set(registrations.map((r) => r.courseId));
  const missingCourses = courses.filter((c) => !registeredCourseIds.has(c.id));
  missingCourses.forEach((mc, idx) => {
    const matchingStudents = students.filter(
      (st) => st.departmentId === mc.departmentId && st.semesterId === mc.semesterId
    );
    const fallbackStudents =
      matchingStudents.length > 0
        ? matchingStudents
        : students.filter((st) => st.semesterId === mc.semesterId);
    const subset = fallbackStudents.slice(0, 12);
    for (const st of subset) {
      registrations.push({
        id: `reg-${String(regCounter++).padStart(4, '0')}`,
        studentId: st.id,
        courseId: mc.id,
        semesterId: st.semesterId,
        registrationType: 'regular',
        verified: true,
      });
    }
    if (subset.length === 0 && students[idx % students.length]) {
      const st = students[idx % students.length];
      registrations.push({
        id: `reg-${String(regCounter++).padStart(4, '0')}`,
        studentId: st.id,
        courseId: mc.id,
        semesterId: st.semesterId,
        registrationType: 'regular',
        verified: true,
      });
    }
  });

  // 6 regular rooms + 1 designated sick room (7 rooms total across 3 floors)
  const rooms: Room[] = [
    {
      id: 'room-lh101',
      code: 'LH-101',
      name: 'Ground Lecture Hall West',
      building: 'Central Examination Complex',
      floor: 1,
      wing: 'West',
      rows: 8,
      columns: 10,
      capacity: 80,
      accessible: true,
      isSickRoom: false,
      available: true,
      hasPowerBackup: true,
      hasCctv: true,
    },
    {
      id: 'room-lh102',
      code: 'LH-102',
      name: 'Ground Lecture Hall East',
      building: 'Central Examination Complex',
      floor: 1,
      wing: 'East',
      rows: 8,
      columns: 10,
      capacity: 80,
      accessible: true,
      isSickRoom: false,
      available: true,
      hasPowerBackup: true,
      hasCctv: true,
    },
    {
      id: 'room-med101',
      code: 'MED-101',
      name: 'Designated Medical & Sick Room',
      building: 'Central Examination Complex',
      floor: 1,
      wing: 'Center',
      rows: 3,
      columns: 4,
      capacity: 12,
      accessible: true,
      isSickRoom: true,
      available: true,
      hasPowerBackup: true,
      hasCctv: false,
    },
    {
      id: 'room-lh201',
      code: 'LH-201',
      name: 'Second Floor Hall West',
      building: 'Central Examination Complex',
      floor: 2,
      wing: 'West',
      rows: 8,
      columns: 10,
      capacity: 80,
      accessible: false,
      isSickRoom: false,
      available: true,
      hasPowerBackup: true,
      hasCctv: true,
    },
    {
      id: 'room-lh202',
      code: 'LH-202',
      name: 'Second Floor Hall East',
      building: 'Central Examination Complex',
      floor: 2,
      wing: 'East',
      rows: 7,
      columns: 10,
      capacity: 70,
      accessible: false,
      isSickRoom: false,
      available: true,
      hasPowerBackup: true,
      hasCctv: true,
    },
    {
      id: 'room-lh301',
      code: 'LH-301',
      name: 'Third Floor Hall West',
      building: 'Central Examination Complex',
      floor: 3,
      wing: 'West',
      rows: 7,
      columns: 10,
      capacity: 70,
      accessible: false,
      isSickRoom: false,
      available: true,
      hasPowerBackup: true,
      hasCctv: true,
    },
    {
      id: 'room-lh302',
      code: 'LH-302',
      name: 'Third Floor Hall East',
      building: 'Central Examination Complex',
      floor: 3,
      wing: 'East',
      rows: 6,
      columns: 10,
      capacity: 60,
      accessible: false,
      isSickRoom: false,
      available: true,
      hasPowerBackup: true,
      hasCctv: true,
    },
  ];

  const seats: Seat[] = [];
  for (const room of rooms) {
    for (let r = 1; r <= room.rows; r++) {
      const rowLetter = String.fromCharCode(64 + r);
      for (let c = 1; c <= room.columns; c++) {
        seats.push({
          id: `${room.id}-r${r}c${c}`,
          roomId: room.id,
          row: r,
          column: c,
          label: `${rowLetter}${c}`,
          accessible: room.accessible && r <= 2,
          usable: true,
        });
      }
    }
  }

  const examination: Examination = {
    id: 'exam-2026-aut',
    name: 'Autumn 2026 End-Semester Examinations (Sample)',
    academicSession: '2026–27 (Autumn)',
    startDate: '2026-12-07',
    endDate: '2026-12-20',
    status: 'published',
  };

  // 14-day examination window: 2 slots per day (FN & AN) = 28 slots
  const slots: ExaminationSlot[] = [];
  const baseDate = new Date('2026-12-07T00:00:00Z');
  for (let d = 0; d < 14; d++) {
    const dt = new Date(baseDate.getTime() + d * 86400000);
    const dateStr = dt.toISOString().slice(0, 10);
    slots.push({
      id: `slot-d${d + 1}-fn`,
      examinationId: examination.id,
      dayIndex: d + 1,
      date: dateStr,
      session: 'FN',
      label: `Day ${d + 1} · Forenoon (${dateStr})`,
      startTime: '09:30',
      endTime: '12:30',
    });
    slots.push({
      id: `slot-d${d + 1}-an`,
      examinationId: examination.id,
      dayIndex: d + 1,
      date: dateStr,
      session: 'AN',
      label: `Day ${d + 1} · Afternoon (${dateStr})`,
      startTime: '14:30',
      endTime: '17:30',
    });
  }

  const createdIso = '2026-11-15T09:00:00.000Z';
  const defaultPolicy: Policy = {
    id: 'pol-2026-aut',
    version: '1.0.0',
    name: 'Autumn 2026 Institutional Examination Policy',
    createdBy: 'Prof. R. Subramanian (Controller of Examinations)',
    createdAt: createdIso,
    updatedAt: createdIso,
    status: 'published',
    sourceAttribution: 'Institutional Development Seed Baseline — Editable per Campus Mandate',
    changeHistory: [
      {
        version: '1.0.0',
        timestamp: createdIso,
        author: 'Prof. R. Subramanian',
        action: 'published',
        summary: 'Initial baseline institutional examination policy published.',
        diffs: [],
      },
    ],

    minPreparationGapDays: 1,
    maxExamsPerDayPerStudent: 1,
    enforceDepartmentInterleaving: true,
    reserveSickRoomCapacity: 12,
    prioritizeGroundFloorForAccessibility: true,
    maxConsecutiveDutiesPerFaculty: 2,
    invigilatorsPerRoom: 2,
    taPerRoom: 1,
    allowMorningAndAfternoonSameDay: false,

    calendar: {
      startDate: '2026-12-07',
      endDate: '2026-12-20',
      examDurationMinutes: 180,
      sessionsPerDay: 2,
      fnStartTime: '09:30',
      fnEndTime: '12:30',
      anStartTime: '14:30',
      anEndTime: '17:30',
      holidays: [],
      nonWorkingWeekdays: [],
      institutionCode: institution.code,
      academicSession: institution.academicSession,
    },
    mandatoryRules: {
      preventDirectStudentClashes: true,
      enforceRoomCapacityCeiling: true,
      enforceAccessibilityAccommodations: true,
      enforceFacultyEligibility: true,
      requireDedicatedSickRoom: true,
      enforceStrictPreparationGap: false,
      enforceStrictDepartmentMixing: false,
      enforceStrictSeatAdjacency: false,
      enforceFacultyQuotaCaps: true,
      enforceTaWorkloadFairness: true,
    },
    optimizationPreferences: {
      targetRoomUtilizationPercent: 85,
      departmentInterleavingWeight: 8,
      seatAdjacencyAvoidanceWeight: 9,
      facultyWorkloadBalanceWeight: 7,
      taWorkloadBalanceWeight: 7,
    },
    facultyQuotas: [
      {
        id: 'fq-prof',
        designation: 'Professor',
        regularDutyQuota: 4,
        reserveDutyQuota: 2,
        eligible: true,
        active: true,
        defaultOrigin: 'Institutional Seed Baseline — Verify against Senate Norms',
      },
      {
        id: 'fq-assoc',
        designation: 'Associate Professor',
        regularDutyQuota: 6,
        reserveDutyQuota: 2,
        eligible: true,
        active: true,
        defaultOrigin: 'Institutional Seed Baseline — Verify against Senate Norms',
      },
      {
        id: 'fq-asst',
        designation: 'Assistant Professor',
        regularDutyQuota: 6,
        reserveDutyQuota: 3,
        eligible: true,
        active: true,
        defaultOrigin: 'Institutional Seed Baseline — Verify against Senate Norms',
      },
    ],
    taConfig: {
      seatsPerTa: 40,
      roundingMethod: 'ceil',
      maxWorkloadDifference: 2,
      reservePolicy: 'fixed-per-slot',
      reserveValue: 2,
      eligiblePrograms: ['PhD', 'MTech'],
      requireVerifiedEligibility: true,
      requireFullWindowAvailability: false,
      minAvailableSlotsRequired: 2,
    },
  };

  return {
    institution,
    departments,
    semesters,
    students,
    courses,
    registrations,
    faculty,
    teachingAssistants,
    rooms,
    seats,
    examination,
    slots,
    defaultPolicy,
  };
}
