import { create } from 'zustand';
import type { Department, Institution, Semester } from '../types/domain';
import { generateSeedDataset } from '../utils/seedData';

const initialSeed = generateSeedDataset(20261202);

interface InstitutionalState {
  institution: Institution;
  departments: Department[];
  semesters: Semester[];
  updateInstitution: (patch: Partial<Institution>) => void;
  addDepartment: (dept: Department) => void;
  addDepartmentsBatch: (depts: Department[]) => void;
  updateDepartment: (id: string, patch: Partial<Department>) => void;
  removeDepartment: (id: string) => void;
  addSemester: (semester: Semester) => void;
  updateSemester: (id: string, patch: Partial<Semester>) => void;
  toggleSemesterActive: (id: string) => void;
  resetInstitutionalSeed: () => void;
}

export const useInstitutionalStore = create<InstitutionalState>((set) => ({
  institution: initialSeed.institution,
  departments: initialSeed.departments,
  semesters: initialSeed.semesters,

  updateInstitution: (patch) =>
    set((s) => ({ institution: { ...s.institution, ...patch } })),

  addDepartment: (dept) =>
    set((s) => ({ departments: [...s.departments, dept] })),

  addDepartmentsBatch: (depts) =>
    set((s) => ({ departments: [...s.departments, ...depts] })),

  updateDepartment: (id, patch) =>
    set((s) => ({
      departments: s.departments.map((d) => (d.id === id ? { ...d, ...patch } : d)),
    })),

  removeDepartment: (id) =>
    set((s) => ({
      departments: s.departments.filter((d) => d.id !== id),
    })),

  addSemester: (semester) =>
    set((s) => ({ semesters: [...s.semesters, semester] })),

  updateSemester: (id, patch) =>
    set((s) => ({
      semesters: s.semesters.map((sem) => (sem.id === id ? { ...sem, ...patch } : sem)),
    })),

  toggleSemesterActive: (id) =>
    set((s) => ({
      semesters: s.semesters.map((sem) =>
        sem.id === id
          ? {
              ...sem,
              isActive: !sem.isActive,
              status: !sem.isActive ? 'active' : 'completed',
            }
          : sem
      ),
    })),

  resetInstitutionalSeed: () => {
    const fresh = generateSeedDataset(20261202);
    set({
      institution: fresh.institution,
      departments: fresh.departments,
      semesters: fresh.semesters,
    });
  },
}));
