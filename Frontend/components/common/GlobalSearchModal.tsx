import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen, Building2, GraduationCap, Navigation, Search, X } from 'lucide-react';
import { useResourceStore } from '../../store/useResourceStore';
import { useUiStore } from '../../store/useUiStore';

interface SearchResultItem {
  id: string;
  title: string;
  subtitle: string;
  category: 'Route' | 'Student' | 'Course' | 'Room';
  path: string;
}

const APP_ROUTES: Array<{ label: string; path: string; keywords: string }> = [
  { label: 'Dashboard', path: '/dashboard', keywords: 'overview summary metrics' },
  { label: 'Institution Profile', path: '/institution', keywords: 'university nit metadata cycle' },
  { label: 'Departments', path: '/departments', keywords: 'cse ece me ce ee hod block' },
  { label: 'Semesters', path: '/semesters', keywords: 'odd even active academic cohort' },
  { label: 'Students Registry', path: '/students', keywords: 'roll number learners accessibility' },
  { label: 'Courses Catalogue', path: '/courses', keywords: 'subjects syllabus credits' },
  { label: 'Course Registrations', path: '/registrations', keywords: 'enrollments mapping' },
  { label: 'Faculty Invigilators', path: '/faculty', keywords: 'professors teachers duties' },
  { label: 'Teaching Assistants', path: '/teaching-assistants', keywords: 'phd mtech escorts' },
  { label: 'Campus Infrastructure', path: '/infrastructure', keywords: 'rooms halls sick room capacity' },
  { label: 'Examination Policies', path: '/policies', keywords: 'gap days interleaving constraints' },
  { label: 'Scheduling Engine', path: '/scheduling', keywords: 'solver generate timetable' },
  { label: 'Master Timetable', path: '/timetable', keywords: 'dates sessions slots' },
  { label: 'Seating Matrix', path: '/seating', keywords: 'seats rows columns floor' },
  { label: 'Invigilation Duties', path: '/duties', keywords: 'roster assignments' },
  { label: 'Preparation Gap Analysis', path: '/preparation-gap', keywords: 'student gaps consecutive exams' },
  { label: 'Accessibility Accommodations', path: '/accessibility', keywords: 'wheelchair scribe medical room' },
  { label: 'Validation Audit', path: '/validation', keywords: 'clashes conflicts verification' },
  { label: 'What-If Simulator', path: '/what-if', keywords: 'scenario simulation rooms gap' },
  { label: 'Reports & Exports', path: '/reports', keywords: 'csv json download print' },
  { label: 'Platform Settings', path: '/settings', keywords: 'api base url adapter accessibility' },
];

export function GlobalSearchModal() {
  const open = useUiStore((s) => s.searchModalOpen);
  const setOpen = useUiStore((s) => s.setSearchModalOpen);
  const students = useResourceStore((s) => s.students);
  const courses = useResourceStore((s) => s.courses);
  const rooms = useResourceStore((s) => s.rooms);
  const navigate = useNavigate();
  const [query, setQuery] = useState('');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(!open);
      } else if (e.key === 'Escape' && open) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, setOpen]);

  const results = useMemo<SearchResultItem[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return APP_ROUTES.slice(0, 8).map((r) => ({
        id: `route-${r.path}`,
        title: r.label,
        subtitle: r.path,
        category: 'Route',
        path: r.path,
      }));
    }

    const items: SearchResultItem[] = [];

    for (const r of APP_ROUTES) {
      if (r.label.toLowerCase().includes(q) || r.keywords.includes(q) || r.path.includes(q)) {
        items.push({
          id: `route-${r.path}`,
          title: r.label,
          subtitle: r.path,
          category: 'Route',
          path: r.path,
        });
      }
    }

    for (const s of students) {
      if (s.rollNumber.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)) {
        items.push({
          id: s.id,
          title: `${s.rollNumber} · ${s.name}`,
          subtitle: `Student · ${s.email}`,
          category: 'Student',
          path: `/students?q=${encodeURIComponent(s.rollNumber)}`,
        });
        if (items.length >= 16) break;
      }
    }

    for (const c of courses) {
      if (c.code.toLowerCase().includes(q) || c.title.toLowerCase().includes(q)) {
        items.push({
          id: c.id,
          title: `${c.code} · ${c.title}`,
          subtitle: `Course · ${c.credits} credits`,
          category: 'Course',
          path: `/courses?q=${encodeURIComponent(c.code)}`,
        });
        if (items.length >= 22) break;
      }
    }

    for (const rm of rooms) {
      if (rm.code.toLowerCase().includes(q) || rm.name.toLowerCase().includes(q)) {
        items.push({
          id: rm.id,
          title: `${rm.code} · ${rm.name}`,
          subtitle: `Floor ${rm.floor} · Capacity ${rm.capacity}`,
          category: 'Room',
          path: '/infrastructure',
        });
      }
    }

    return items.slice(0, 15);
  }, [query, students, courses, rooms]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Global ExamSync Search"
      className="fixed inset-0 z-50 flex items-start justify-center pt-20 bg-slate-900/50 p-4"
      onClick={() => setOpen(false)}
    >
      <div
        className="bg-white border border-[#E2E8F0] rounded-lg max-w-xl w-full shadow-lg overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-[#E2E8F0]">
          <Search className="w-4 h-4 text-[#64748B]" aria-hidden="true" />
          <input
            type="search"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search roll numbers, course codes, rooms, or workspace pages..."
            aria-label="Search ExamSync"
            className="flex-1 text-sm text-[#0B2545] bg-transparent focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close search"
            className="p-1 text-[#64748B] hover:text-[#0B2545] rounded cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <ul className="max-h-80 overflow-y-auto divide-y divide-[#E2E8F0]">
          {results.length === 0 ? (
            <li className="px-4 py-8 text-center text-xs text-[#64748B]">
              No matching routes, students, courses, or rooms found.
            </li>
          ) : (
            results.map((item) => {
              const Icon =
                item.category === 'Student'
                  ? GraduationCap
                  : item.category === 'Course'
                    ? BookOpen
                    : item.category === 'Room'
                      ? Building2
                      : Navigation;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      navigate(item.path);
                      setOpen(false);
                      setQuery('');
                    }}
                    className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#F4F6F9] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Icon className="w-4 h-4 text-[#13315C] shrink-0" aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#0B2545] truncate">{item.title}</p>
                        <p className="text-xs text-[#64748B] truncate">{item.subtitle}</p>
                      </div>
                    </div>
                    <span className="text-xs text-[#64748B] shrink-0">{item.category}</span>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </div>
    </div>
  );
}
