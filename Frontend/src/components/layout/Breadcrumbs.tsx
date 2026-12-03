import { Link, useLocation } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useTranslation } from '../../hooks/useTranslation';

export function Breadcrumbs() {
  const location = useLocation();
  const { t } = useTranslation();

  const routeNames: Record<string, string> = {
    dashboard: t.nav.dashboard,
    institution: t.nav.institution,
    departments: t.nav.departments,
    semesters: t.nav.semesters,
    students: t.nav.students,
    courses: t.nav.courses,
    registrations: t.nav.registrations,
    faculty: t.nav.faculty,
    'teaching-assistants': t.nav.assistants,
    infrastructure: t.nav.infrastructure,
    policies: t.nav.policies,
    scheduling: t.nav.scheduling,
    timetable: t.nav.timetable,
    seating: t.nav.seating,
    duties: t.nav.duties,
    'preparation-gap': t.nav.prepGap,
    accessibility: t.nav.accessibility,
    validation: t.nav.validation,
    'what-if': t.nav.whatIf,
    reports: t.nav.reports,
    settings: t.nav.settings,
  };

  const segments = location.pathname.split('/').filter(Boolean);

  return (
    <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-[#64748B]">
      <Link to="/dashboard" className="hover:text-[#0B2545] font-medium transition-colors">
        ExamSync
      </Link>
      {segments.map((seg, idx) => {
        const path = '/' + segments.slice(0, idx + 1).join('/');
        const label = routeNames[seg] ?? seg;
        const isLast = idx === segments.length - 1;
        return (
          <span key={path} className="inline-flex items-center gap-1.5">
            <ChevronRight className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            {isLast ? (
              <span className="font-semibold text-[#0B2545]" aria-current="page">
                {label}
              </span>
            ) : (
              <Link to={path} className="hover:text-[#0B2545] transition-colors">
                {label}
              </Link>
            )}
          </span>
        );
      })}
    </nav>
  );
}
