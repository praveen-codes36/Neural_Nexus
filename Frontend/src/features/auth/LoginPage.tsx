import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, ArrowRight, Lock, Shield } from 'lucide-react';
import { PublicHeader } from '../../components/layout/PublicHeader';
import { Button } from '../../components/ui/Button';
import { Input, Select } from '../../components/ui/Input';
import { useAuthStore } from '../../store/useAuthStore';
import type { UserRole } from '../../types/domain';

const seedLoginSchema = z.object({
  email: z.string().email('Enter a valid institutional email address'),
  name: z.string().min(2, 'Enter your display name'),
  role: z.enum(['admin', 'coordinator', 'faculty', 'viewer']),
});

const liveLoginSchema = z.object({
  email: z.string().email('Enter a valid institutional email address'),
  password: z.string().min(6, 'Enter your account password (minimum 6 characters)'),
});

type SeedFormValues = z.infer<typeof seedLoginSchema>;
type LiveFormValues = z.infer<typeof liveLoginSchema>;

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const loginAsRole = useAuthStore((s) => s.loginAsRole);
  const loginWithCredentials = useAuthStore((s) => s.loginWithCredentials);
  const dataMode = useAuthStore((s) => s.dataMode);
  const setDataMode = useAuthStore((s) => s.setDataMode);
  const sessionNotice = useAuthStore((s) => s.sessionNotice);
  const clearSessionNotice = useAuthStore((s) => s.clearSessionNotice);

  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [isSubmittingLive, setIsSubmittingLive] = useState(false);

  const from = (location.state as { from?: string } | null)?.from ?? '/dashboard';

  const seedForm = useForm<SeedFormValues>({
    resolver: zodResolver(seedLoginSchema),
    defaultValues: {
      email: 'coe@examsync.edu.in',
      name: 'Prof. R. Subramanian',
      role: 'admin',
    },
  });

  const liveForm = useForm<LiveFormValues>({
    resolver: zodResolver(liveLoginSchema),
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const onSubmitSeed = (values: SeedFormValues) => {
    clearSessionNotice();
    loginAsRole(values.role as UserRole, values.email, values.name);
    navigate(from, { replace: true });
  };

  const onSubmitLive = async (values: LiveFormValues) => {
    clearSessionNotice();
    setLiveError(null);
    setIsSubmittingLive(true);
    try {
      await loginWithCredentials(values.email, values.password);
      navigate(from, { replace: true });
    } catch (err) {
      setLiveError(
        err instanceof Error ? err.message : 'Authentication failed against Live Backend API.'
      );
    } finally {
      setIsSubmittingLive(false);
    }
  };

  const quickLogin = (role: UserRole) => {
    clearSessionNotice();
    loginAsRole(role);
    navigate(from, { replace: true });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F6F9]">
      <PublicHeader />

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="max-w-4xl w-full grid grid-cols-1 md:grid-cols-12 bg-white border border-[#E2E8F0] rounded-lg overflow-hidden">
          {/* Left Institutional Briefing */}
          <div className="md:col-span-5 bg-[#0B2545] text-white p-7 flex flex-col justify-between">
            <div>
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#F28C28]">
                <Shield className="w-4 h-4" aria-hidden="true" />
                <span>Administrative Access Boundary</span>
              </div>
              <h1 className="text-xl font-display font-bold mt-3 leading-snug">
                Sign in to ExamSync Console
              </h1>
              <p className="text-xs text-slate-300 mt-3 leading-relaxed">
                Administrative workflows—including timetable generation, room assignments, and policy
                configuration—are isolated behind role-based session state. Tokens are never stored in browser storage.
              </p>

              <div className="mt-6 pt-5 border-t border-white/15 space-y-2 text-xs">
                <p className="font-semibold text-white">Data Adapter Mode</p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDataMode('development-seed');
                      setLiveError(null);
                      setAuthNotice('Development Seed adapter selected (local synthetic dataset).');
                    }}
                    className={`px-2.5 py-1.5 rounded text-xs font-medium cursor-pointer ${
                      dataMode === 'development-seed'
                        ? 'bg-[#F28C28] text-[#0B2545]'
                        : 'bg-white/10 text-white hover:bg-white/20'
                    }`}
                  >
                    Development Seed
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDataMode('live-api');
                      setLiveError(null);
                      setAuthNotice('Live API adapter selected (HTTP-only session cookie auth).');
                    }}
                    className={`px-2.5 py-1.5 rounded text-xs font-medium cursor-pointer ${
                      dataMode === 'live-api'
                        ? 'bg-[#2E8B57] text-white'
                        : 'bg-white/10 text-white hover:bg-white/20'
                    }`}
                  >
                    Live API
                  </button>
                </div>
                {authNotice && <p className="text-[11px] text-slate-300 pt-1">{authNotice}</p>}
              </div>
            </div>

            <div className="pt-6 border-t border-white/15 mt-6">
              <p className="text-xs text-slate-300">Are you a student checking your exam seat?</p>
              <Link
                to="/find-my-seat"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F28C28] hover:underline mt-1"
              >
                <span>Open Public Student Portal</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>

          {/* Right Form */}
          <div className="md:col-span-7 p-7">
            <h2 className="text-lg font-display font-bold text-[#0B2545]">
              {dataMode === 'live-api' ? 'Backend Session Sign In' : 'Development Seed Sign In'}
            </h2>
            <p className="text-xs text-[#64748B] mt-1">
              {dataMode === 'live-api'
                ? 'Authenticate via your Node.js/Express backend (/api/v1/auth/login).'
                : 'In Development Seed mode, sign in with a valid email and select an institutional role.'}
            </p>

            {(sessionNotice || liveError) && (
              <div
                role="alert"
                className="mt-4 p-3 rounded-md border border-[#C0392B]/30 bg-red-50/70 text-xs text-[#C0392B] flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{liveError ?? sessionNotice}</span>
              </div>
            )}

            {dataMode === 'live-api' ? (
              <form onSubmit={liveForm.handleSubmit(onSubmitLive)} className="mt-5 space-y-4" noValidate>
                <Input
                  label="Institutional Email"
                  type="email"
                  autoComplete="username"
                  {...liveForm.register('email')}
                  error={liveForm.formState.errors.email?.message}
                />
                <Input
                  label="Password"
                  type="password"
                  autoComplete="current-password"
                  {...liveForm.register('password')}
                  error={liveForm.formState.errors.password?.message}
                />
                <Button type="submit" variant="primary" className="w-full" loading={isSubmittingLive}>
                  <Lock className="w-4 h-4" aria-hidden="true" />
                  <span>Authenticate Session</span>
                </Button>
              </form>
            ) : (
              <>
                <form onSubmit={seedForm.handleSubmit(onSubmitSeed)} className="mt-5 space-y-4" noValidate>
                  <Input
                    label="Institutional Email"
                    type="email"
                    {...seedForm.register('email')}
                    error={seedForm.formState.errors.email?.message}
                  />
                  <Input
                    label="Officer / Faculty Name"
                    type="text"
                    {...seedForm.register('name')}
                    error={seedForm.formState.errors.name?.message}
                  />
                  <Select
                    label="Role Assignment"
                    {...seedForm.register('role')}
                    error={seedForm.formState.errors.role?.message}
                  >
                    <option value="admin">Controller of Examinations (Admin)</option>
                    <option value="coordinator">Examination Cell Coordinator</option>
                    <option value="faculty">Department Faculty Representative</option>
                    <option value="viewer">Academic Audit Observer (Read-Only)</option>
                  </Select>

                  <Button type="submit" variant="primary" className="w-full">
                    <Lock className="w-4 h-4" aria-hidden="true" />
                    <span>Sign In to Workspace</span>
                  </Button>
                </form>

                <div className="mt-6 pt-5 border-t border-[#E2E8F0]">
                  <p className="text-xs font-semibold text-[#0B2545] mb-2">
                    Quick Development Role Access
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => quickLogin('admin')}>
                      Sign in as Admin
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={() => quickLogin('coordinator')}>
                      Sign in as Coordinator
                    </Button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
