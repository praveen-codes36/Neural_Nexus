import { Link } from 'react-router-dom';
import { useTranslation } from '../../hooks/useTranslation';
import { useAuthStore } from '../../store/useAuthStore';

export function PublicHeader() {
  const { t } = useTranslation();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  return (
    <div className="sticky top-0 z-40 bg-white border-b border-[#E2E8F0]">
      <div className="h-[3px] w-full tricolor-hairline" aria-hidden="true" />
      <header className="max-w-[1280px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single text element wordmark */}
        <Link
          to="/"
          className="text-lg font-display font-bold tracking-tight text-[#0B2545] whitespace-nowrap shrink-0"
        >
          ExamSync
        </Link>

        {/* Zone 2: 4 concise single-line nav links */}
        <nav aria-label="Public Navigation" className="hidden md:flex items-center gap-6 text-sm font-medium text-[#64748B]">
          <a
            href="/#campus-model"
            className="hover:text-[#0B2545] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Architecture
          </a>
          <a
            href="/#capabilities"
            className="hover:text-[#0B2545] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Capabilities
          </a>
          <a
            href="/#impact"
            className="hover:text-[#0B2545] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            Scale
          </a>
          <Link
            to="/find-my-seat"
            className="hover:text-[#0B2545] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
          >
            {t.nav.findMySeat}
          </Link>
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center shrink-0">
          <Link
            to={isAuthenticated ? '/dashboard' : '/login'}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#0B2545] rounded-md hover:bg-[#13315C] transition-colors whitespace-nowrap shrink-0"
          >
            {isAuthenticated ? 'Open Workspace' : t.landing.primaryCta}
          </Link>
        </div>
      </header>
    </div>
  );
}
