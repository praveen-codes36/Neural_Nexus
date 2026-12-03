import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Accessibility,
  AlertCircle,
  Calendar,
  Clock,
  Lock,
  MapPin,
  Printer,
  Search,
  ServerCrash,
  ShieldCheck,
} from 'lucide-react';
import { PublicHeader } from '../../components/layout/PublicHeader';
import { Button } from '../../components/ui/Button';
import { ApiAdapterError } from '../../services/apiClient';
import { publicPortalService } from '../../services/domainServices';
import { useAuthStore } from '../../store/useAuthStore';
import { useExaminationStore } from '../../store/useExaminationStore';
import { useInstitutionalStore } from '../../store/useInstitutionalStore';
import { useResourceStore } from '../../store/useResourceStore';
import { useSchedulingStore } from '../../store/useSchedulingStore';
import {
  validateRollNumberFormat,
  type PublicExamSeatEntry,
  type PublicSeatLookupResponse,
} from '../../utils/studentPortalLogic';
import { CampusWayfindingMapSvg } from './CampusWayfindingMapSvg';

const LOOKUP_COOLDOWN_MS = 700;

export function StudentPortalPage() {
  const dataMode = useAuthStore((s) => s.dataMode);
  const institution = useInstitutionalStore((s) => s.institution);
  const departments = useInstitutionalStore((s) => s.departments);
  const semesters = useInstitutionalStore((s) => s.semesters);
  const { examination, slots } = useExaminationStore();
  const { students, courses, rooms } = useResourceStore();
  const seatAllocations = useSchedulingStore((s) => s.seatAllocations);

  // Supports conditional multi-institution selector only when multiple campuses are configured
  const configuredInstitutions = useMemo(() => [institution], [institution]);

  const [selectedInstitutionCode, setSelectedInstitutionCode] = useState(institution.code);
  const [rollInput, setRollInput] = useState('CSE26B001');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [lookupResult, setLookupResult] = useState<PublicSeatLookupResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const lastSubmitTsRef = useRef<number>(0);

  const sampleRolls = useMemo(() => {
    if (dataMode === 'live-api') return [];
    const accStudent = students.find((s) => s.accessibilityNeed !== 'none');
    return [students[0]?.rollNumber, students[1]?.rollNumber, accStudent?.rollNumber].filter(
      (x): x is string => Boolean(x)
    );
  }, [dataMode, students]);

  const runLookup = useCallback(
    async (rawRoll: string, bypassCooldown = false) => {
      const check = validateRollNumberFormat(rawRoll);
      if (!check.valid) {
        setValidationError(check.error ?? 'Invalid Roll Number');
        setLookupResult(null);
        return;
      }
      if (dataMode === 'live-api' && !dateOfBirth && !verificationCode) {
        setValidationError('Enter your date of birth or institution-issued verification code.');
        setLookupResult(null);
        return;
      }

      const now = Date.now();
      if (!bypassCooldown && now - lastSubmitTsRef.current < LOOKUP_COOLDOWN_MS) {
        setValidationError('Please wait a moment before submitting another lookup request.');
        return;
      }
      lastSubmitTsRef.current = now;
      setValidationError(null);
      setLoading(true);

      const controller = new AbortController();
      try {
        const resp = await publicPortalService.lookupSeat(
          {
            rollNumber: check.normalized,
            institutionCode:
              configuredInstitutions.length > 1 ? selectedInstitutionCode : undefined,
            dateOfBirth: dateOfBirth || undefined,
            verificationCode: verificationCode || undefined,
            mode: dataMode,
            localContext:
              dataMode === 'development-seed'
                ? {
                    institution,
                    examination,
                    departments,
                    semesters,
                    students,
                    courses,
                    rooms,
                    slots,
                    seatAllocations,
                  }
                : undefined,
          },
          controller.signal
        );
        setLookupResult(resp);
        setSelectedExamId(resp.exams[0]?.allocationId ?? '');
      } catch (err) {
        const isApiErr = err instanceof ApiAdapterError;
        const status =
          isApiErr && err.statusCode === 401
            ? 'UNAUTHORIZED'
            : isApiErr && err.statusCode === 403
              ? 'UNAUTHORIZED'
              : isApiErr && err.statusCode === 409
                ? 'NOT_PUBLISHED'
                : isApiErr && err.statusCode === 422
                  ? 'INVALID_ID'
                  : isApiErr && err.statusCode === 404
                    ? 'NOT_FOUND'
                    : 'API_UNAVAILABLE';
        setLookupResult({
          status,
          message:
            err instanceof Error
              ? err.message
              : 'Public seat lookup service is temporarily unavailable.',
          institutionName: institution.name,
          institutionCode: institution.code,
          academicSession: institution.academicSession,
          examinationName: examination.name,
          publicationStatus: examination.status,
          cardTitle: 'Provisional Examination Seating Reference',
          isOfficialAdmitCard: false,
          verificationReference: `ERR-${Date.now()}`,
          lookedUpAt: new Date().toISOString(),
          student: null,
          exams: [],
          matchedRooms: [],
        });
      } finally {
        setLoading(false);
      }
    },
    [
      configuredInstitutions.length,
      selectedInstitutionCode,
      dateOfBirth,
      verificationCode,
      dataMode,
      institution,
      examination,
      departments,
      semesters,
      students,
      courses,
      rooms,
      slots,
      seatAllocations,
    ]
  );

  // Initial lookup on seed load for immediate campus demonstration
  useEffect(() => {
    if (dataMode === 'development-seed') {
      void runLookup('CSE26B001', true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataMode, examination.status]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runLookup(rollInput);
  };

  const selectedExam: PublicExamSeatEntry | null = useMemo(() => {
    if (!lookupResult || lookupResult.exams.length === 0) return null;
    return (
      lookupResult.exams.find((ex) => ex.allocationId === selectedExamId) ?? lookupResult.exams[0]
    );
  }, [lookupResult, selectedExamId]);

  const selectedRoom = useMemo(() => {
    if (!selectedExam || !lookupResult) return null;
    return (
      lookupResult.matchedRooms.find((r) => r.id === selectedExam.roomId) ??
      rooms.find((r) => r.id === selectedExam.roomId) ??
      null
    );
  }, [selectedExam, lookupResult, rooms]);

  return (
    <div className="min-h-screen flex flex-col bg-white text-[#0B2545]">
      <div className="no-print">
        <PublicHeader />
      </div>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
        {/* Search Card */}
        <section className="no-print bg-white border border-[#E2E8F0] rounded-lg p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#13315C] uppercase tracking-wider">
              ExamSync Public Student Portal
            </p>
            <span className="text-[11px] font-mono text-[#F28C28] font-semibold">
              {dataMode === 'live-api' ? 'Live Institution Lookup' : 'Development Seed Portal'}
            </span>
          </div>
          <h1 className="text-2xl font-display font-bold text-[#0B2545] mt-1">
            Find My Examination Seat
          </h1>
          <p className="text-xs sm:text-sm text-[#64748B] mt-1">
            {institution.name} · {institution.academicSession} · {institution.examinationCycle}
          </p>

          <form onSubmit={handleSubmit} className="mt-5 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end" noValidate>
            {configuredInstitutions.length > 1 && (
              <div className="sm:col-span-4">
                <label
                  htmlFor="portal-institution"
                  className="block text-xs font-semibold text-[#0B2545] mb-1.5"
                >
                  Institution
                </label>
                <select
                  id="portal-institution"
                  value={selectedInstitutionCode}
                  onChange={(e) => setSelectedInstitutionCode(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#E2E8F0] rounded-md text-[#0B2545]"
                >
                  {configuredInstitutions.map((inst) => (
                    <option key={inst.code} value={inst.code}>
                      {inst.shortName} ({inst.code})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className={configuredInstitutions.length > 1 ? 'sm:col-span-5' : 'sm:col-span-8'}>
              <label
                htmlFor="student-roll-input"
                className="block text-xs font-semibold text-[#0B2545] mb-1.5"
              >
                University Roll Number / Student ID
              </label>
              <div className="relative">
                <Search
                  className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  id="student-roll-input"
                  type="text"
                  value={rollInput}
                  onChange={(e) => setRollInput(e.target.value)}
                  placeholder="e.g., CSE26B001"
                  maxLength={20}
                  autoComplete="off"
                  className="w-full pl-9 pr-3 py-2.5 text-sm font-mono uppercase bg-white border border-[#E2E8F0] rounded-md text-[#0B2545] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#13315C]"
                />
              </div>
            </div>

            <div className={configuredInstitutions.length > 1 ? 'sm:col-span-3' : 'sm:col-span-4'}>
              <Button type="submit" variant="primary" className="w-full py-2.5" loading={loading}>
                Lookup Seat Assignment
              </Button>
            </div>

            {dataMode === 'live-api' && (
              <>
                <div className="sm:col-span-6">
                  <label
                    htmlFor="student-date-of-birth"
                    className="block text-xs font-semibold text-[#0B2545] mb-1.5"
                  >
                    Date of Birth (if required by your institution)
                  </label>
                  <input
                    id="student-date-of-birth"
                    type="date"
                    value={dateOfBirth}
                    onChange={(event) => setDateOfBirth(event.target.value)}
                    className="w-full px-3 py-2.5 text-sm bg-white border border-[#E2E8F0] rounded-md text-[#0B2545]"
                  />
                </div>
                <div className="sm:col-span-6">
                  <label
                    htmlFor="student-verification-code"
                    className="block text-xs font-semibold text-[#0B2545] mb-1.5"
                  >
                    Verification Code (if required by your institution)
                  </label>
                  <input
                    id="student-verification-code"
                    type="password"
                    value={verificationCode}
                    onChange={(event) => setVerificationCode(event.target.value)}
                    autoComplete="one-time-code"
                    maxLength={64}
                    className="w-full px-3 py-2.5 text-sm bg-white border border-[#E2E8F0] rounded-md text-[#0B2545]"
                  />
                </div>
              </>
            )}
          </form>

          {validationError && (
            <p role="alert" className="mt-2.5 text-xs text-[#C0392B] font-medium">
              {validationError}
            </p>
          )}

          {sampleRolls.length > 0 && (
            <div className="mt-4 pt-3 border-t border-[#E2E8F0] flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
              <span>Sample Roll Numbers:</span>
              {sampleRolls.map((roll) => (
                <button
                  key={roll}
                  type="button"
                  onClick={() => {
                    setRollInput(roll);
                    void runLookup(roll, true);
                  }}
                  className="font-mono text-[#13315C] underline underline-offset-2 hover:text-[#0B2545] cursor-pointer"
                >
                  {roll}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Explicit Error / Empty / Unpublished States */}
        {lookupResult && lookupResult.status !== 'FOUND' && (
          <section
            role="status"
            className="no-print border border-[#E2E8F0] rounded-lg p-6 bg-[#F8FAFC] flex items-start gap-3"
          >
            {lookupResult.status === 'API_UNAVAILABLE' ? (
              <ServerCrash className="w-5 h-5 text-[#C0392B] shrink-0 mt-0.5" aria-hidden="true" />
            ) : lookupResult.status === 'NOT_PUBLISHED' || lookupResult.status === 'UNAUTHORIZED' ? (
              <Lock className="w-5 h-5 text-[#F28C28] shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <AlertCircle className="w-5 h-5 text-[#13315C] shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <div>
              <h2 className="text-sm font-semibold text-[#0B2545]">
                {lookupResult.status === 'NOT_PUBLISHED'
                  ? 'Examination Seating Results Not Published'
                  : lookupResult.status === 'API_UNAVAILABLE'
                    ? 'Seat Lookup Service Unavailable'
                    : lookupResult.status === 'UNAUTHORIZED'
                      ? 'Lookup Request Not Authorized'
                      : lookupResult.status === 'NO_EXAM_ASSIGNED'
                        ? 'No Scheduled Examinations Found'
                        : 'No Matching Candidate Record'}
              </h2>
              <p className="text-xs text-[#64748B] mt-1">{lookupResult.message}</p>
            </div>
          </section>
        )}

        {/* Authorized Result & Wayfinding + Print Layout */}
        {lookupResult && lookupResult.status === 'FOUND' && lookupResult.student && (
          <>
            {/* Screen Interactive Result */}
            <div className="no-print space-y-5">
              {/* Student Profile Summary */}
              <section className="border border-[#E2E8F0] rounded-lg p-5 flex flex-wrap items-center justify-between gap-4 bg-white">
                <div>
                  <p className="text-xs font-mono font-bold text-[#13315C]">
                    {lookupResult.student.rollNumber}
                  </p>
                  <h2 className="text-xl font-display font-bold text-[#0B2545] mt-0.5">
                    {lookupResult.student.fullName}
                  </h2>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    {lookupResult.student.departmentName} ({lookupResult.student.departmentCode}) ·{' '}
                    {lookupResult.student.semesterName}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="text-left sm:text-right text-xs">
                    <span className="text-[#64748B] block">Accommodation</span>
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#0B2545] mt-0.5">
                      <Accessibility className="w-3.5 h-3.5 text-[#2E8B57]" aria-hidden="true" />
                      {lookupResult.student.accommodationSummary}
                    </span>
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
                    <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Print Seating Reference</span>
                  </Button>
                </div>
              </section>

              {/* Examination Schedule & Seat List */}
              <section className="border border-[#E2E8F0] rounded-lg overflow-hidden bg-white">
                <div className="px-5 py-3.5 border-b border-[#E2E8F0] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#0B2545]">
                    Assigned Examinations &amp; Seats ({lookupResult.exams.length})
                  </h3>
                  <span className="text-[11px] font-mono text-[#64748B]">
                    Select an examination to inspect 2D campus route
                  </span>
                </div>

                <div className="divide-y divide-[#E2E8F0]">
                  {lookupResult.exams.map((ex) => {
                    const isSelected = selectedExam?.allocationId === ex.allocationId;
                    return (
                      <div
                        key={ex.allocationId}
                        onClick={() => setSelectedExamId(ex.allocationId)}
                        className={`p-5 flex flex-wrap items-center justify-between gap-4 cursor-pointer transition-colors ${
                          isSelected ? 'bg-[#EFF6FF]/60' : 'hover:bg-[#F8FAFC]'
                        }`}
                      >
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-mono font-bold text-[#13315C]">
                              {ex.courseCode}
                            </span>
                            <span className="text-[11px] font-mono text-[#F28C28] font-semibold">
                              {ex.session}
                            </span>
                          </div>
                          <p className="text-sm font-semibold text-[#0B2545]">{ex.courseTitle}</p>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#64748B] tabular-nums pt-0.5">
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                              {ex.date} ({ex.startTime}–{ex.endTime})
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                              {ex.durationMinutes} mins
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                              {ex.building} · {ex.roomCode} (Floor {ex.floor}, {ex.wing} Wing)
                            </span>
                          </div>
                        </div>

                        <div className="border border-[#0B2545]/20 bg-white rounded-md px-4 py-2.5 text-center min-w-[120px] shrink-0">
                          <span className="block text-[11px] text-[#64748B]">Assigned Seat</span>
                          <span className="block text-xl font-mono font-bold text-[#0B2545] tabular-nums">
                            {ex.seatLabel}
                          </span>
                          <span className="block text-[10px] font-mono text-[#64748B] tabular-nums">
                            Row {ex.row} · Col {ex.column}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* 2D Campus Wayfinding Map */}
              <CampusWayfindingMapSvg room={selectedRoom} seatLabel={selectedExam?.seatLabel} />
            </div>

            {/* Print-Formatted Provisional Examination Seating Reference */}
            <section className="hidden print-only border border-[#0B2545] rounded p-6 space-y-5 bg-white">
              <div className="border-b-2 border-[#0B2545] pb-4 flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-mono font-bold uppercase tracking-wider text-[#13315C]">
                    ExamSync · {lookupResult.institutionName} ({lookupResult.institutionCode})
                  </p>
                  <h2 className="text-xl font-display font-bold text-[#0B2545] mt-1">
                    {lookupResult.cardTitle}
                  </h2>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    {lookupResult.examinationName} · Academic Session {lookupResult.academicSession}
                  </p>
                </div>
                <div className="text-right text-[11px] font-mono tabular-nums">
                  <p className="font-bold text-[#0B2545]">{lookupResult.verificationReference}</p>
                  <p className="text-[#64748B]">
                    Generated: {new Date(lookupResult.lookedUpAt).toLocaleString()}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 text-xs border border-[#E2E8F0] p-3 rounded">
                <div>
                  <span className="text-[#64748B]">Candidate Name:</span>{' '}
                  <strong className="text-[#0B2545]">{lookupResult.student.fullName}</strong>
                </div>
                <div>
                  <span className="text-[#64748B]">Roll Number:</span>{' '}
                  <strong className="font-mono text-[#0B2545]">
                    {lookupResult.student.rollNumber}
                  </strong>
                </div>
                <div>
                  <span className="text-[#64748B]">Department:</span>{' '}
                  <strong className="text-[#0B2545]">
                    {lookupResult.student.departmentName}
                  </strong>
                </div>
                <div>
                  <span className="text-[#64748B]">Accommodation:</span>{' '}
                  <strong className="text-[#0B2545]">
                    {lookupResult.student.accommodationSummary}
                  </strong>
                </div>
              </div>

              <table className="w-full text-left text-xs border-collapse border border-[#E2E8F0] tabular-nums">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-[#E2E8F0]">
                    <th className="p-2 border-r border-[#E2E8F0]">Date &amp; Session</th>
                    <th className="p-2 border-r border-[#E2E8F0]">Course</th>
                    <th className="p-2 border-r border-[#E2E8F0]">Duration</th>
                    <th className="p-2 border-r border-[#E2E8F0]">Building &amp; Hall</th>
                    <th className="p-2">Seat (Row/Col)</th>
                  </tr>
                </thead>
                <tbody>
                  {lookupResult.exams.map((ex) => (
                    <tr key={ex.allocationId} className="border-b border-[#E2E8F0]">
                      <td className="p-2 border-r border-[#E2E8F0] font-mono">
                        {ex.date} · {ex.session} ({ex.startTime}–{ex.endTime})
                      </td>
                      <td className="p-2 border-r border-[#E2E8F0]">
                        <span className="font-mono font-bold">{ex.courseCode}</span> —{' '}
                        {ex.courseTitle}
                      </td>
                      <td className="p-2 border-r border-[#E2E8F0] font-mono">
                        {ex.durationMinutes} min
                      </td>
                      <td className="p-2 border-r border-[#E2E8F0]">
                        {ex.building}, {ex.roomCode} (Fl {ex.floor}, {ex.wing})
                      </td>
                      <td className="p-2 font-mono font-bold">
                        {ex.seatLabel} (R{ex.row}/C{ex.column})
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="border-t border-[#E2E8F0] pt-3 text-[11px] text-[#64748B] space-y-1">
                <p className="font-semibold text-[#0B2545] inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#2E8B57]" aria-hidden="true" />
                  <span>Important Examination Hall Instructions</span>
                </p>
                <p>
                  1. Report to the assigned examination hall at least 25 minutes before session start with your valid Institution Photo ID Card.
                </p>
                <p>
                  2. This document is a Provisional Examination Seating Reference for hall wayfinding and verification; carry your university-stamped hall ticket where mandated by Senate rules.
                </p>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
