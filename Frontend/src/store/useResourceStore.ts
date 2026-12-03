import { create } from 'zustand';
import type {
  Course,
  Faculty,
  Registration,
  RegistrationHistoryEntry,
  Room,
  Seat,
  Student,
  TeachingAssistant,
} from '../types/domain';
import { generateSeedDataset } from '../utils/seedData';
import { computeRoomCapacity } from '../utils/institutionalDataLogic';

const initialSeed = generateSeedDataset(20261202);

interface ResourceState {
  students: Student[];
  courses: Course[];
  registrations: Registration[];
  registrationHistory: RegistrationHistoryEntry[];
  faculty: Faculty[];
  teachingAssistants: TeachingAssistant[];
  rooms: Room[];
  seats: Seat[];

  addStudent: (student: Student) => void;
  addStudentsBatch: (batch: Student[]) => void;
  updateStudent: (id: string, patch: Partial<Student>) => void;
  bulkUpdateStudentsStatus: (ids: string[], status: Student['status']) => void;
  removeStudent: (id: string) => void;
  removeStudentsBatch: (ids: string[]) => void;

  addCourse: (course: Course) => void;
  addCoursesBatch: (batch: Course[]) => void;
  updateCourse: (id: string, patch: Partial<Course>) => void;
  removeCourse: (id: string) => void;

  addRegistration: (reg: Registration, meta?: { studentRoll: string; courseCode: string; actor: string }) => boolean;
  addRegistrationsBatch: (batch: Registration[], actor?: string) => number;
  toggleRegistrationVerified: (id: string, actor?: string) => void;
  verifyAllRegistrations: (ids: string[], actor?: string) => void;
  removeRegistration: (id: string, actor?: string) => void;

  addFaculty: (member: Faculty) => void;
  addFacultyBatch: (batch: Faculty[]) => void;
  updateFaculty: (id: string, patch: Partial<Faculty>) => void;
  toggleFacultyAvailability: (id: string) => void;

  addTeachingAssistant: (ta: TeachingAssistant) => void;
  updateTeachingAssistant: (id: string, patch: Partial<TeachingAssistant>) => void;
  toggleTaAvailability: (id: string) => void;

  addRoom: (room: Room) => void;
  updateRoom: (id: string, patch: Partial<Room>) => void;
  replaceRoomSeats: (roomId: string, nextRoomSeats: Seat[]) => void;

  reassignDepartmentDependencies: (fromDeptId: string, toDeptId: string) => void;
  resetResourcesToSeed: () => void;
}

export const useResourceStore = create<ResourceState>((set, get) => ({
  students: initialSeed.students,
  courses: initialSeed.courses,
  registrations: initialSeed.registrations,
  registrationHistory: [
    {
      id: 'reghist-init',
      timestamp: new Date().toISOString(),
      action: 'bulk-imported',
      studentRoll: 'ALL (600)',
      courseCode: 'ALL (161)',
      actor: 'System Seed Loader',
      note: `${initialSeed.registrations.length} verified baseline student-course registrations loaded.`,
    },
  ],
  faculty: initialSeed.faculty,
  teachingAssistants: initialSeed.teachingAssistants,
  rooms: initialSeed.rooms,
  seats: initialSeed.seats,

  addStudent: (student) =>
    set((s) => ({ students: [student, ...s.students] })),

  addStudentsBatch: (batch) =>
    set((s) => ({ students: [...batch, ...s.students] })),

  updateStudent: (id, patch) =>
    set((s) => ({
      students: s.students.map((st) => (st.id === id ? { ...st, ...patch } : st)),
    })),

  bulkUpdateStudentsStatus: (ids, status) => {
    const idSet = new Set(ids);
    set((s) => ({
      students: s.students.map((st) => (idSet.has(st.id) ? { ...st, status } : st)),
    }));
  },

  removeStudent: (id) =>
    set((s) => ({
      students: s.students.filter((st) => st.id !== id),
      registrations: s.registrations.filter((r) => r.studentId !== id),
    })),

  removeStudentsBatch: (ids) => {
    const idSet = new Set(ids);
    set((s) => ({
      students: s.students.filter((st) => !idSet.has(st.id)),
      registrations: s.registrations.filter((r) => !idSet.has(r.studentId)),
    }));
  },

  addCourse: (course) =>
    set((s) => ({ courses: [course, ...s.courses] })),

  addCoursesBatch: (batch) =>
    set((s) => ({ courses: [...batch, ...s.courses] })),

  updateCourse: (id, patch) =>
    set((s) => ({
      courses: s.courses.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    })),

  removeCourse: (id) =>
    set((s) => ({
      courses: s.courses.filter((c) => c.id !== id),
      registrations: s.registrations.filter((r) => r.courseId !== id),
    })),

  addRegistration: (reg, meta) => {
    const exists = get().registrations.some(
      (r) => r.studentId === reg.studentId && r.courseId === reg.courseId
    );
    if (exists) return false;
    set((s) => ({
      registrations: [{ ...reg, createdAt: reg.createdAt ?? new Date().toISOString() }, ...s.registrations],
      registrationHistory: [
        {
          id: `reghist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: new Date().toISOString(),
          action: 'enrolled' as const,
          studentRoll: meta?.studentRoll ?? reg.studentId,
          courseCode: meta?.courseCode ?? reg.courseId,
          actor: meta?.actor ?? 'Coordinator',
          note: `Type: ${reg.registrationType}`,
        },
        ...s.registrationHistory,
      ].slice(0, 80),
    }));
    return true;
  },

  addRegistrationsBatch: (batch, actor = 'Coordinator') => {
    const existingKeys = new Set(
      get().registrations.map((r) => `${r.studentId}::${r.courseId}`)
    );
    const uniqueToInsert: Registration[] = [];
    for (const reg of batch) {
      const key = `${reg.studentId}::${reg.courseId}`;
      if (!existingKeys.has(key)) {
        existingKeys.add(key);
        uniqueToInsert.push({ ...reg, createdAt: reg.createdAt ?? new Date().toISOString() });
      }
    }
    if (uniqueToInsert.length === 0) return 0;
    set((s) => ({
      registrations: [...uniqueToInsert, ...s.registrations],
      registrationHistory: [
        {
          id: `reghist-bulk-${Date.now()}`,
          timestamp: new Date().toISOString(),
          action: 'bulk-imported' as const,
          studentRoll: `${uniqueToInsert.length} student(s)`,
          courseCode: 'Batch Import',
          actor,
          note: `Committed ${uniqueToInsert.length} unique registration(s).`,
        },
        ...s.registrationHistory,
      ].slice(0, 80),
    }));
    return uniqueToInsert.length;
  },

  toggleRegistrationVerified: (id, actor = 'Coordinator') =>
    set((s) => {
      const target = s.registrations.find((r) => r.id === id);
      if (!target) return s;
      const st = s.students.find((x) => x.id === target.studentId);
      const c = s.courses.find((x) => x.id === target.courseId);
      const nextVerified = !target.verified;
      const entry: RegistrationHistoryEntry = {
        id: `reghist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        action: nextVerified ? 'verified' : 'unverified',
        studentRoll: st?.rollNumber ?? target.studentId,
        courseCode: c?.code ?? target.courseId,
        actor,
      };
      return {
        registrations: s.registrations.map((r) =>
          r.id === id ? { ...r, verified: nextVerified } : r
        ),
        registrationHistory: [entry, ...s.registrationHistory].slice(0, 80),
      };
    }),

  verifyAllRegistrations: (ids, actor = 'Coordinator') => {
    const idSet = new Set(ids);
    set((s) => ({
      registrations: s.registrations.map((r) =>
        idSet.has(r.id) ? { ...r, verified: true } : r
      ),
      registrationHistory: [
        {
          id: `reghist-${Date.now()}`,
          timestamp: new Date().toISOString(),
          action: 'verified' as const,
          studentRoll: `${ids.length} record(s)`,
          courseCode: 'Bulk Verification',
          actor,
        },
        ...s.registrationHistory,
      ].slice(0, 80),
    }));
  },

  removeRegistration: (id, actor = 'Coordinator') =>
    set((s) => {
      const target = s.registrations.find((r) => r.id === id);
      const st = target ? s.students.find((x) => x.id === target.studentId) : undefined;
      const c = target ? s.courses.find((x) => x.id === target.courseId) : undefined;
      return {
        registrations: s.registrations.filter((r) => r.id !== id),
        registrationHistory: target
          ? [
              {
                id: `reghist-${Date.now()}`,
                timestamp: new Date().toISOString(),
                action: 'removed' as const,
                studentRoll: st?.rollNumber ?? target.studentId,
                courseCode: c?.code ?? target.courseId,
                actor,
              },
              ...s.registrationHistory,
            ].slice(0, 80)
          : s.registrationHistory,
      };
    }),

  addFaculty: (member) =>
    set((s) => ({ faculty: [member, ...s.faculty] })),

  addFacultyBatch: (batch) =>
    set((s) => ({ faculty: [...batch, ...s.faculty] })),

  updateFaculty: (id, patch) =>
    set((s) => ({
      faculty: s.faculty.map((f) => (f.id === id ? { ...f, ...patch } : f)),
    })),

  toggleFacultyAvailability: (id) =>
    set((s) => ({
      faculty: s.faculty.map((f) => (f.id === id ? { ...f, available: !f.available } : f)),
    })),

  addTeachingAssistant: (ta) =>
    set((s) => ({ teachingAssistants: [ta, ...s.teachingAssistants] })),

  updateTeachingAssistant: (id, patch) =>
    set((s) => ({
      teachingAssistants: s.teachingAssistants.map((t) =>
        t.id === id ? { ...t, ...patch } : t
      ),
    })),

  toggleTaAvailability: (id) =>
    set((s) => ({
      teachingAssistants: s.teachingAssistants.map((t) =>
        t.id === id ? { ...t, available: !t.available } : t
      ),
    })),

  addRoom: (room) =>
    set((s) => {
      const newSeats: Seat[] = [];
      for (let r = 1; r <= room.rows; r++) {
        const rowLetter = r <= 26 ? String.fromCharCode(64 + r) : `R${r}`;
        for (let c = 1; c <= room.columns; c++) {
          newSeats.push({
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
      return {
        rooms: [...s.rooms, { ...room, available: room.available ?? true }],
        seats: [...s.seats, ...newSeats],
      };
    }),

  updateRoom: (id, patch) =>
    set((s) => ({
      rooms: s.rooms.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    })),

  replaceRoomSeats: (roomId, nextRoomSeats) =>
    set((s) => {
      const usableCapacity = computeRoomCapacity(nextRoomSeats);
      return {
        seats: [...s.seats.filter((seat) => seat.roomId !== roomId), ...nextRoomSeats],
        rooms: s.rooms.map((r) =>
          r.id === roomId ? { ...r, capacity: usableCapacity } : r
        ),
      };
    }),

  reassignDepartmentDependencies: (fromDeptId, toDeptId) =>
    set((s) => ({
      students: s.students.map((st) =>
        st.departmentId === fromDeptId ? { ...st, departmentId: toDeptId } : st
      ),
      courses: s.courses.map((c) =>
        c.departmentId === fromDeptId ? { ...c, departmentId: toDeptId } : c
      ),
      faculty: s.faculty.map((f) =>
        f.departmentId === fromDeptId ? { ...f, departmentId: toDeptId } : f
      ),
      teachingAssistants: s.teachingAssistants.map((t) =>
        t.departmentId === fromDeptId ? { ...t, departmentId: toDeptId } : t
      ),
    })),

  resetResourcesToSeed: () => {
    const fresh = generateSeedDataset(20261202);
    set({
      students: fresh.students,
      courses: fresh.courses,
      registrations: fresh.registrations,
      registrationHistory: [
        {
          id: `reghist-reset-${Date.now()}`,
          timestamp: new Date().toISOString(),
          action: 'bulk-imported',
          studentRoll: `ALL (${fresh.students.length})`,
          courseCode: `ALL (${fresh.courses.length})`,
          actor: 'Seed Reset',
        },
      ],
      faculty: fresh.faculty,
      teachingAssistants: fresh.teachingAssistants,
      rooms: fresh.rooms,
      seats: fresh.seats,
    });
  },
}));
