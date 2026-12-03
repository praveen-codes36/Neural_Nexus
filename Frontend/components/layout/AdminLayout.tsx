import React, { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Accessibility,
  BarChart3,
  Bell,
  BookOpen,
  Building,
  Building2,
  Calendar,
  CalendarClock,
  CalendarDays,
  CheckSquare,
  ChevronDown,
  ClipboardList,
  Compass,
  Eye,
  FileSpreadsheet,
  FlaskConical,
  GraduationCap,
  Grid3X3,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  ShieldCheck,
  Sliders,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useTranslation } from '../../hooks/useTranslation';
import { useAuthStore } from '../../store/useAuthStore';
import { useInstitutionalStore } from '../../store/useInstitutionalStore';
import { useUiStore } from '../../store/useUiStore';
import { Breadcrumbs } from './Breadcrumbs';
import { GlobalSearchModal } from '../common/GlobalSearchModal';

interface NavGroup {
  group: string;
  items: Array<{
    to: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }>;
}

export function AdminLayout() {
  const { t, language, setLanguage } = useTranslation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const dataMode = useAuthStore((s) => s.dataMode);
  const institution = useInstitutionalStore((s) => s.institution);

  const {
    highContrast,
    toggleHighContrast,
    fontSize,
    setFontSize,
    reduceMotion,
    toggleReduceMotion,
    sidebarCollapsed,
    toggleSidebarCollapsed,
    mobileMenuOpen,
    setMobileMenuOpen,
    setSearchModalOpen,
    notifications,
    markAllNotificationsRead,
  } = useUiStore();

  const [notifOpen, setNotifOpen] = useState(false);
  const [a11yOpen, setA11yOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [collapsedTooltip, setCollapsedTooltip] = useState<{ label: string; top: number } | null>(
    null
  );

  const headerControlsRef = useRef<HTMLDivElement>(null);
  const unreadCount = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        headerControlsRef.current &&
        !headerControlsRef.current.contains(event.target as Node)
      ) {
        setNotifOpen(false);
        setA11yOpen(false);
        setProfileOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setNotifOpen(false);
        setA11yOpen(false);
        setProfileOpen(false);
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [setMobileMenuOpen]);

  const navGroups: NavGroup[] = [
    {
      group: 'Overview',
      items: [{ to: '/dashboard', label: t.nav.dashboard, icon: LayoutDashboard }],
    },
    {
      group: 'Institution',
      items: [
        { to: '/departments', label: t.nav.departments, icon: Layers },
        { to: '/semesters', label: t.nav.semesters, icon: CalendarDays },
        { to: '/students', label: t.nav.students, icon: GraduationCap },
        { to: '/courses', label: t.nav.courses, icon: BookOpen },
        { to: '/registrations', label: t.nav.registrations, icon: ClipboardList },
      ],
    },
    {
      group: 'Resources',
      items: [
        { to: '/faculty', label: t.nav.faculty, icon: Users },
        { to: '/teaching-assistants', label: t.nav.assistants, icon: UserCheck },
        { to: '/infrastructure', label: t.nav.infrastructure, icon: Building2 },
      ],
    },
    {
      group: 'Examination Operations',
      items: [
        { to: '/policies', label: t.nav.policies, icon: Sliders },
        { to: '/scheduling', label: t.nav.scheduling, icon: CalendarClock },
        { to: '/timetable', label: t.nav.timetable, icon: Calendar },
        { to: '/seating', label: t.nav.seating, icon: Grid3X3 },
        { to: '/duties', label: t.nav.duties, icon: CheckSquare },
      ],
    },
    {
      group: 'Intelligence',
      items: [
        { to: '/preparation-gap', label: t.nav.prepGap, icon: BarChart3 },
        { to: '/accessibility', label: t.nav.accessibility, icon: Accessibility },
        { to: '/validation', label: t.nav.validation, icon: ShieldCheck },
        { to: '/what-if', label: t.nav.whatIf, icon: FlaskConical },
        { to: '/reports', label: t.nav.reports, icon: FileSpreadsheet },
      ],
    },
    {
      group: 'System',
      items: [{ to: '/settings', label: t.nav.settings, icon: Settings }],
    },
  ];

  const showTooltipForElement = (label: string, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    setCollapsedTooltip({ label, top: rect.top + rect.height / 2 });
  };

  const renderSidebarContent = (collapsed: boolean, isMobile = false) => (
    <div className="flex flex-col h-full">
      {/* Institutional Identity Header */}
      <div className="px-3.5 py-3.5 border-b border-[#E2E8F0] flex items-center justify-between gap-2 shrink-0">
        {collapsed ? (
          <div className="w-full flex flex-col items-center gap-2">
            <NavLink
              to="/institution"
              title={`${institution.name} — Institution Profile`}
              aria-label="ExamSync Institution Profile"
              className="w-9 h-9 rounded-md bg-[#0B2545] text-white flex items-center justify-center hover:bg-[#13315C] transition-colors"
            >
              <Compass className="w-4 h-4 text-[#F28C28]" aria-hidden="true" />
            </NavLink>
            <button
              type="button"
              onClick={toggleSidebarCollapsed}
              aria-label="Expand sidebar navigation"
              aria-expanded={false}
              title="Expand sidebar"
              className="p-1.5 text-[#64748B] hover:text-[#0B2545] hover:bg-[#F4F6F9] rounded-md cursor-pointer transition-colors"
            >
              <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <>
            <div className="min-w-0">
              <NavLink
                to="/"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2 text-[#0B2545] font-display font-bold text-base tracking-tight whitespace-nowrap"
              >
                <Compass className="w-5 h-5 text-[#13315C] shrink-0" aria-hidden="true" />
                <span>ExamSync</span>
              </NavLink>
              <NavLink
                to="/institution"
                onClick={() => setMobileMenuOpen(false)}
                className="mt-1 flex items-center gap-1.5 text-[11px] text-[#64748B] hover:text-[#0B2545] truncate transition-colors"
                title={`${institution.name} · Manage Institution Profile`}
              >
                <Building className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span className="truncate">{institution.shortName}</span>
              </NavLink>
            </div>
            {!isMobile && (
              <button
                type="button"
                onClick={toggleSidebarCollapsed}
                aria-label="Collapse sidebar navigation"
                aria-expanded={true}
                title="Collapse sidebar"
                className="p-1.5 text-[#64748B] hover:text-[#0B2545] hover:bg-[#F4F6F9] rounded-md cursor-pointer shrink-0 transition-colors"
              >
                <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </>
        )}
      </div>

      {/* Grouped Domain Navigation */}
      <nav
        aria-label="Primary Workspace Navigation"
        className={`flex-1 overflow-y-auto py-3.5 space-y-4 ${collapsed ? 'px-2' : 'px-3'}`}
      >
        {navGroups.map((group) => (
          <div key={group.group}>
            {!collapsed ? (
              <p className="px-2.5 mb-1.5 text-[11px] font-semibold tracking-wider text-[#64748B] uppercase">
                {group.group}
              </p>
            ) : (
              <div className="mx-2 mb-1.5 border-t border-[#E2E8F0]" aria-hidden="true" />
            )}
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      onClick={() => setMobileMenuOpen(false)}
                      title={collapsed ? item.label : undefined}
                      aria-label={collapsed ? item.label : undefined}
                      onMouseEnter={(e) => {
                        if (collapsed) showTooltipForElement(item.label, e.currentTarget);
                      }}
                      onMouseLeave={() => {
                        if (collapsed) setCollapsedTooltip(null);
                      }}
                      onFocus={(e) => {
                        if (collapsed) showTooltipForElement(item.label, e.currentTarget);
                      }}
                      onBlur={() => {
                        if (collapsed) setCollapsedTooltip(null);
                      }}
                      className={({ isActive }) =>
                        `flex items-center rounded-md text-sm transition-colors ${
                          collapsed
                            ? 'justify-center p-2.5'
                            : 'gap-2.5 px-2.5 py-2'
                        } ${
                          isActive
                            ? 'bg-[#0B2545] text-white font-medium'
                            : 'text-[#0B2545]/80 hover:bg-[#F4F6F9] hover:text-[#0B2545]'
                        }`
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              isActive ? 'text-[#F28C28]' : 'text-current'
                            }`}
                            aria-hidden="true"
                          />
                          {!collapsed && <span className="truncate">{item.label}</span>}
                        </>
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Bottom Portal Link & Adapter Indicator */}
      <div className={`border-t border-[#E2E8F0] bg-[#F4F6F9]/70 shrink-0 ${collapsed ? 'p-2' : 'p-3 space-y-2'}`}>
        {collapsed ? (
          <NavLink
            to="/find-my-seat"
            title={t.nav.findMySeat}
            aria-label={t.nav.findMySeat}
            onMouseEnter={(e) => showTooltipForElement(t.nav.findMySeat, e.currentTarget)}
            onMouseLeave={() => setCollapsedTooltip(null)}
            className="flex items-center justify-center p-2 text-xs font-medium text-[#13315C] bg-white border border-[#E2E8F0] rounded-md hover:border-[#13315C] transition-colors"
          >
            <Search className="w-4 h-4" aria-hidden="true" />
          </NavLink>
        ) : (
          <>
            <NavLink
              to="/find-my-seat"
              onClick={() => setMobileMenuOpen(false)}
              className="flex items-center justify-between px-3 py-2 text-xs font-medium text-[#13315C] bg-white border border-[#E2E8F0] rounded-md hover:border-[#13315C] transition-colors"
            >
              <span>{t.nav.findMySeat}</span>
              <span aria-hidden="true">→</span>
            </NavLink>
            <div className="flex items-center justify-between text-[11px] text-[#64748B] px-1">
              <span>{dataMode === 'development-seed' ? t.common.devSeedBadge : t.common.liveApiBadge}</span>
              <NavLink to="/institution" className="text-[#13315C] hover:underline">
                Profile
              </NavLink>
            </div>
          </>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F6F9]">
      {/* Thin saffron-white-green inspired institutional hairline */}
      <div className="h-[3px] w-full tricolor-hairline shrink-0" aria-hidden="true" />

      <div className="flex-1 flex min-w-0">
        {/* Desktop Collapsible Sidebar */}
        <aside
          className={`hidden lg:block shrink-0 bg-white border-r border-[#E2E8F0] lg:sticky lg:top-[3px] lg:h-[calc(100vh-3px)] ${
            reduceMotion ? '' : 'transition-[width] duration-200 ease-out'
          } ${sidebarCollapsed ? 'w-[72px]' : 'w-64'}`}
        >
          {renderSidebarContent(sidebarCollapsed, false)}
        </aside>

        {/* Floating Tooltip for Collapsed Desktop Sidebar */}
        {sidebarCollapsed && collapsedTooltip && (
          <div
            role="tooltip"
            style={{ top: collapsedTooltip.top }}
            className="hidden lg:block fixed left-[78px] -translate-y-1/2 z-50 pointer-events-none px-2.5 py-1.5 rounded bg-[#0B2545] text-white text-xs font-medium whitespace-nowrap shadow-md"
          >
            {collapsedTooltip.label}
          </div>
        )}

        {/* Mobile Slide-Over Navigation Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex" role="dialog" aria-modal="true" aria-label="Workspace navigation">
            <div
              className="fixed inset-0 bg-slate-900/50"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative w-72 max-w-[85vw] bg-white h-full border-r border-[#E2E8F0] z-10 flex flex-col">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation drawer"
                className="absolute top-3 right-3 p-2.5 text-[#64748B] hover:text-[#0B2545] rounded-md cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
              {renderSidebarContent(false, true)}
            </aside>
          </div>
        )}

        {/* Main Workspace Area */}
        <div className="flex-1 flex flex-col min-w-0">
          <header className="bg-white border-b border-[#E2E8F0] px-4 lg:px-6 h-16 flex items-center justify-between gap-4 shrink-0 sticky top-0 z-30">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden p-2.5 -ml-2 text-[#0B2545] hover:bg-[#F4F6F9] rounded-md cursor-pointer"
              >
                <Menu className="w-5 h-5" aria-hidden="true" />
              </button>

              <div className="flex items-center gap-3 min-w-0">
                <div className="hidden sm:block truncate">
                  <Breadcrumbs />
                </div>
                <span className="hidden xl:inline text-slate-300" aria-hidden="true">
                  |
                </span>
                <div className="hidden xl:flex items-center gap-1.5 text-xs text-[#64748B] whitespace-nowrap shrink-0 tabular-nums">
                  <span className="font-medium text-[#0B2545]">{institution.academicSession}</span>
                  <span aria-hidden="true">·</span>
                  <span>{institution.examinationCycle}</span>
                </div>
              </div>
            </div>

            <div ref={headerControlsRef} className="flex items-center gap-2 shrink-0">
              {/* Global Search */}
              <button
                type="button"
                onClick={() => setSearchModalOpen(true)}
                aria-label="Open global search"
                className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-[#64748B] bg-[#F4F6F9] border border-[#E2E8F0] rounded-md hover:text-[#0B2545] hover:border-slate-300 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Search className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Search</span>
                <kbd className="hidden md:inline text-[10px] font-mono text-slate-400">⌘K</kbd>
              </button>

              {/* Language Switcher */}
              <div
                className="flex items-center border border-[#E2E8F0] rounded-md overflow-hidden bg-[#F4F6F9] shrink-0"
                role="group"
                aria-label="Language switcher"
              >
                <button
                  type="button"
                  onClick={() => setLanguage('en')}
                  className={`px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                    language === 'en' ? 'bg-[#0B2545] text-white' : 'text-[#64748B] hover:text-[#0B2545]'
                  }`}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => setLanguage('hi')}
                  className={`px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                    language === 'hi' ? 'bg-[#0B2545] text-white' : 'text-[#64748B] hover:text-[#0B2545]'
                  }`}
                >
                  हिं
                </button>
              </div>

              {/* Accessibility Controls Popover */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setA11yOpen((o) => !o);
                    setNotifOpen(false);
                    setProfileOpen(false);
                  }}
                  aria-label="Accessibility display controls"
                  aria-expanded={a11yOpen}
                  className="p-2 text-[#0B2545] border border-[#E2E8F0] rounded-md hover:bg-[#F4F6F9] cursor-pointer"
                >
                  <Eye className="w-4 h-4" aria-hidden="true" />
                </button>
                {a11yOpen && (
                  <div className="absolute right-0 mt-2 w-64 bg-white border border-[#E2E8F0] rounded-lg shadow-lg p-4 z-40 space-y-3">
                    <p className="text-xs font-semibold text-[#0B2545]">Accessibility Controls</p>
                    <label className="flex items-center justify-between text-xs text-[#0B2545] cursor-pointer">
                      <span>High Contrast Mode</span>
                      <input
                        type="checkbox"
                        checked={highContrast}
                        onChange={toggleHighContrast}
                        className="accent-[#0B2545]"
                      />
                    </label>
                    <label className="flex items-center justify-between text-xs text-[#0B2545] cursor-pointer">
                      <span>Reduce Motion</span>
                      <input
                        type="checkbox"
                        checked={reduceMotion}
                        onChange={toggleReduceMotion}
                        className="accent-[#0B2545]"
                      />
                    </label>
                    <div className="space-y-1">
                      <span className="block text-xs text-[#64748B]">Font Size</span>
                      <div className="grid grid-cols-3 gap-1">
                        {(['sm', 'md', 'lg'] as const).map((sz) => (
                          <button
                            key={sz}
                            type="button"
                            onClick={() => setFontSize(sz)}
                            className={`py-1 text-xs rounded border cursor-pointer ${
                              fontSize === sz
                                ? 'bg-[#0B2545] text-white border-[#0B2545]'
                                : 'bg-white text-[#0B2545] border-[#E2E8F0]'
                            }`}
                          >
                            {sz === 'sm' ? 'Compact' : sz === 'md' ? 'Default' : 'Large'}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Notification Centre */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setNotifOpen((o) => !o);
                    setA11yOpen(false);
                    setProfileOpen(false);
                  }}
                  aria-label={`Notifications (${unreadCount} unread)`}
                  aria-expanded={notifOpen}
                  className="relative p-2 text-[#0B2545] border border-[#E2E8F0] rounded-md hover:bg-[#F4F6F9] cursor-pointer"
                >
                  <Bell className="w-4 h-4" aria-hidden="true" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 px-1 min-w-[16px] h-4 text-[10px] font-semibold bg-[#F28C28] text-[#0B2545] rounded-full flex items-center justify-center tabular-nums">
                      {unreadCount}
                    </span>
                  )}
                </button>
                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 bg-white border border-[#E2E8F0] rounded-lg shadow-lg z-40 overflow-hidden">
                    <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#E2E8F0]">
                      <span className="text-xs font-semibold text-[#0B2545]">Notification Centre</span>
                      <button
                        type="button"
                        onClick={markAllNotificationsRead}
                        className="text-xs text-[#13315C] hover:underline cursor-pointer"
                      >
                        Mark all read
                      </button>
                    </div>
                    <ul className="max-h-72 overflow-y-auto divide-y divide-[#E2E8F0]">
                      {notifications.map((n) => (
                        <li key={n.id} className={`px-4 py-3 text-xs ${n.read ? 'bg-white' : 'bg-[#F4F6F9]/70'}`}>
                          <p className="font-semibold text-[#0B2545]">{n.title}</p>
                          <p className="text-[#64748B] mt-0.5">{n.message}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* User Profile Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setProfileOpen((o) => !o);
                    setNotifOpen(false);
                    setA11yOpen(false);
                  }}
                  aria-label="User profile menu"
                  aria-expanded={profileOpen}
                  className="flex items-center gap-2 px-2.5 py-1.5 border border-[#E2E8F0] rounded-md bg-white hover:bg-[#F4F6F9] cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span className="w-6 h-6 rounded bg-[#13315C] text-white text-xs font-semibold flex items-center justify-center shrink-0">
                    {user?.name?.charAt(0) ?? 'E'}
                  </span>
                  <span className="hidden md:inline text-xs font-medium text-[#0B2545] max-w-[130px] truncate">
                    {user?.name ?? 'Coordinator'}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-[#64748B] hidden md:inline shrink-0" aria-hidden="true" />
                </button>
                {profileOpen && (
                  <div className="absolute right-0 mt-2 w-64 bg-white border border-[#E2E8F0] rounded-lg shadow-lg p-3 z-40 space-y-2">
                    <div className="pb-2 border-b border-[#E2E8F0]">
                      <p className="text-xs font-semibold text-[#0B2545]">{user?.name}</p>
                      <p className="text-[11px] text-[#64748B]">{user?.designation}</p>
                      <p className="text-[11px] text-[#64748B] mt-0.5">{user?.email}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        navigate('/institution');
                      }}
                      className="w-full text-left px-2 py-1.5 text-xs text-[#0B2545] hover:bg-[#F4F6F9] rounded cursor-pointer"
                    >
                      Institution Profile
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        navigate('/settings');
                      }}
                      className="w-full text-left px-2 py-1.5 text-xs text-[#0B2545] hover:bg-[#F4F6F9] rounded cursor-pointer"
                    >
                      Platform Settings
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        logout();
                        navigate('/login');
                      }}
                      className="w-full flex items-center gap-2 px-2 py-1.5 text-xs text-[#C0392B] hover:bg-red-50 rounded cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{t.nav.logout}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </header>

          {/* Compact Mobile/Tablet Session & Breadcrumb Strip */}
          <div className="xl:hidden px-4 lg:px-6 py-2 bg-[#F4F6F9] border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="sm:hidden">
              <Breadcrumbs />
            </div>
            <span className="text-[#64748B] tabular-nums">
              {institution.shortName} · {institution.academicSession} · {institution.examinationCycle}
            </span>
          </div>

          <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
            <Outlet />
          </main>
        </div>
      </div>

      <GlobalSearchModal />
    </div>
  );
}
