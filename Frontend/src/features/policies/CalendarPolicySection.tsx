import { useMemo, useState } from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Plus, Trash2, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Panel } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import type { CalendarPolicyConfig, Policy } from '../../types/domain';
import type { CalendarValidationResult } from '../../utils/policyEngine';

interface CalendarPolicySectionProps {
  policy: Policy;
  validation: CalendarValidationResult;
  onChange: (next: Policy) => void;
}

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function parseYearMonth(dateStr: string): { year: number; month: number } {
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(dateStr);
  if (!m) return { year: 2026, month: 11 };
  return { year: Number(m[1]), month: Number(m[2]) - 1 };
}

function formatIsoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function CalendarPolicySection({
  policy,
  validation,
  onChange,
}: CalendarPolicySectionProps) {
  const { calendar } = policy;
  const initialYm = parseYearMonth(calendar.startDate);
  const [viewYear, setViewYear] = useState(initialYm.year);
  const [viewMonth, setViewMonth] = useState(initialYm.month);
  const [pickerMode, setPickerMode] = useState<'range' | 'holiday'>('range');
  const [rangeAnchor, setRangeAnchor] = useState<string | null>(null);
  const [holidayReason, setHolidayReason] = useState('Declared Institutional Holiday');
  const [manualHolidayDate, setManualHolidayDate] = useState('');
  const [manualHolidayReason, setManualHolidayReason] = useState('');

  const updateCalendar = (patch: Partial<CalendarPolicyConfig>) => {
    onChange({
      ...policy,
      calendar: {
        ...calendar,
        ...patch,
      },
    });
  };

  const holidayMap = useMemo(
    () => new Map(calendar.holidays.map((h) => [h.date, h.reason])),
    [calendar.holidays]
  );

  const monthDays = useMemo(() => {
    const firstDayWeekday = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay();
    const totalDays = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
    const cells: Array<{ date: string | null; dayNum: number | null; weekday: number }> = [];
    for (let i = 0; i < firstDayWeekday; i++) {
      cells.push({ date: null, dayNum: null, weekday: i });
    }
    for (let d = 1; d <= totalDays; d++) {
      const dateStr = formatIsoDate(viewYear, viewMonth, d);
      const wd = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
      cells.push({ date: dateStr, dayNum: d, weekday: wd });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const handleCalendarDayClick = (dateStr: string) => {
    if (pickerMode === 'range') {
      if (!rangeAnchor) {
        setRangeAnchor(dateStr);
        updateCalendar({ startDate: dateStr, endDate: dateStr });
      } else {
        const start = rangeAnchor <= dateStr ? rangeAnchor : dateStr;
        const end = rangeAnchor <= dateStr ? dateStr : rangeAnchor;
        setRangeAnchor(null);
        updateCalendar({ startDate: start, endDate: end });
      }
      return;
    }

    if (holidayMap.has(dateStr)) {
      updateCalendar({
        holidays: calendar.holidays.filter((h) => h.date !== dateStr),
      });
    } else {
      updateCalendar({
        holidays: [
          ...calendar.holidays,
          { date: dateStr, reason: holidayReason.trim() || 'Institutional Holiday' },
        ].sort((a, b) => a.date.localeCompare(b.date)),
      });
    }
  };

  const toggleNonWorkingWeekday = (dayIdx: number) => {
    const exists = calendar.nonWorkingWeekdays.includes(dayIdx);
    const next = exists
      ? calendar.nonWorkingWeekdays.filter((d) => d !== dayIdx)
      : [...calendar.nonWorkingWeekdays, dayIdx].sort((a, b) => a - b);
    updateCalendar({ nonWorkingWeekdays: next });
  };

  const handleAddManualHoliday = () => {
    if (!manualHolidayDate) return;
    const filtered = calendar.holidays.filter((h) => h.date !== manualHolidayDate);
    updateCalendar({
      holidays: [
        ...filtered,
        {
          date: manualHolidayDate,
          reason: manualHolidayReason.trim() || 'Institutional Holiday',
        },
      ].sort((a, b) => a.date.localeCompare(b.date)),
    });
    setManualHolidayDate('');
    setManualHolidayReason('');
  };

  const stepMonth = (delta: number) => {
    const dt = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(dt.getUTCFullYear());
    setViewMonth(dt.getUTCMonth());
  };

  return (
    <div className="space-y-6">
      {validation.errors.length > 0 ? (
        <div
          role="alert"
          className="border border-[#C0392B]/40 bg-red-50/70 rounded-lg p-4 space-y-1.5"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-[#C0392B]">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Calendar Configuration Validation ({validation.errors.length} issue(s))</span>
          </div>
          <ul className="list-disc pl-5 text-xs text-[#0B2545] space-y-1">
            {validation.errors.map((err, idx) => (
              <li key={`${err.field}-${idx}`}>
                <span className="font-semibold uppercase mr-1.5">[{err.severity}]</span>
                {err.message}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="border border-[#2E8B57]/30 bg-emerald-50/50 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#2E8B57]">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              Calendar window validated: {validation.activeDates.length} active examination day(s) ·{' '}
              {validation.generatedSlotsCount} schedulable session slots
            </span>
          </div>
          <span className="text-[11px] font-mono text-[#64748B] tabular-nums">
            {calendar.institutionCode} · {calendar.academicSession}
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Panel
          title="Examination Window & Session Timings"
          subtitle="Configure institutional exam dates, paper duration, and Forenoon/Afternoon session slots"
          className="lg:col-span-5"
        >
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Examination Start Date"
                type="date"
                value={calendar.startDate}
                onChange={(e) => {
                  setRangeAnchor(null);
                  updateCalendar({ startDate: e.target.value });
                }}
              />
              <Input
                label="Examination End Date"
                type="date"
                value={calendar.endDate}
                onChange={(e) => {
                  setRangeAnchor(null);
                  updateCalendar({ endDate: e.target.value });
                }}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Exam Duration (Minutes)"
                type="number"
                min={30}
                max={360}
                value={calendar.examDurationMinutes}
                onChange={(e) =>
                  updateCalendar({ examDurationMinutes: Number(e.target.value) || 0 })
                }
                helperText="Standard theory paper length (30–360 mins)."
              />
              <div>
                <label
                  htmlFor="sessions-per-day"
                  className="block text-xs font-semibold text-[#0B2545] tracking-wide mb-1.5"
                >
                  Sessions Per Day
                </label>
                <select
                  id="sessions-per-day"
                  value={calendar.sessionsPerDay}
                  onChange={(e) =>
                    updateCalendar({ sessionsPerDay: Number(e.target.value) === 1 ? 1 : 2 })
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-[#E2E8F0] rounded-md text-[#0B2545] focus:outline-none focus:border-[#13315C]"
                >
                  <option value={2}>2 Sessions (FN + AN)</option>
                  <option value={1}>1 Session (FN Only)</option>
                </select>
              </div>
            </div>

            <div className="border-t border-[#E2E8F0] pt-4 space-y-3">
              <p className="text-xs font-semibold text-[#0B2545]">Session Timing Windows</p>
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Forenoon (FN) Start"
                  type="time"
                  value={calendar.fnStartTime}
                  onChange={(e) => updateCalendar({ fnStartTime: e.target.value })}
                />
                <Input
                  label="Forenoon (FN) End"
                  type="time"
                  value={calendar.fnEndTime}
                  onChange={(e) => updateCalendar({ fnEndTime: e.target.value })}
                />
              </div>

              {calendar.sessionsPerDay === 2 && (
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label="Afternoon (AN) Start"
                    type="time"
                    value={calendar.anStartTime}
                    onChange={(e) => updateCalendar({ anStartTime: e.target.value })}
                  />
                  <Input
                    label="Afternoon (AN) End"
                    type="time"
                    value={calendar.anEndTime}
                    onChange={(e) => updateCalendar({ anEndTime: e.target.value })}
                  />
                </div>
              )}
            </div>

            <div className="border-t border-[#E2E8F0] pt-4 space-y-2">
              <p className="text-xs font-semibold text-[#0B2545]">
                Institutional Non-Working Weekdays
              </p>
              <p className="text-[11px] text-[#64748B]">
                Checked weekdays are excluded when generating active examination slots.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {WEEKDAY_LABELS.map((label, idx) => {
                  const checked = calendar.nonWorkingWeekdays.includes(idx);
                  return (
                    <label
                      key={label}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs border rounded-md cursor-pointer ${
                        checked
                          ? 'bg-[#0B2545] text-white border-[#0B2545]'
                          : 'bg-white text-[#0B2545] border-[#E2E8F0]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleNonWorkingWeekday(idx)}
                        className="sr-only"
                      />
                      <span>{label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-[#E2E8F0] pt-4 grid grid-cols-2 gap-3">
              <Input
                label="Institution Code"
                value={calendar.institutionCode}
                onChange={(e) => updateCalendar({ institutionCode: e.target.value })}
              />
              <Input
                label="Academic Session"
                value={calendar.academicSession}
                onChange={(e) => updateCalendar({ academicSession: e.target.value })}
              />
            </div>
          </div>
        </Panel>

        <Panel
          title="Visual Date-Range & Holiday Picker"
          subtitle="Click dates directly to define the exam span or mark institutional holidays"
          className="lg:col-span-7"
          actions={
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setPickerMode('range');
                  setRangeAnchor(null);
                }}
                className={`px-3 py-1.5 text-xs font-semibold border rounded-md cursor-pointer ${
                  pickerMode === 'range'
                    ? 'bg-[#0B2545] text-white border-[#0B2545]'
                    : 'bg-white text-[#0B2545] border-[#E2E8F0]'
                }`}
              >
                Select Date Range
              </button>
              <button
                type="button"
                onClick={() => {
                  setPickerMode('holiday');
                  setRangeAnchor(null);
                }}
                className={`px-3 py-1.5 text-xs font-semibold border rounded-md cursor-pointer ${
                  pickerMode === 'holiday'
                    ? 'bg-[#F28C28] text-[#0B2545] border-[#F28C28]'
                    : 'bg-white text-[#0B2545] border-[#E2E8F0]'
                }`}
              >
                Toggle Holidays
              </button>
            </div>
          }
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-[#F4F6F9] border border-[#E2E8F0] rounded-md px-3 py-2">
              <div className="flex items-center gap-2">
                <CalendarIcon className="w-4 h-4 text-[#13315C]" aria-hidden="true" />
                <span className="text-xs font-semibold text-[#0B2545]">
                  {MONTH_NAMES[viewMonth]} {viewYear}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label="Previous month"
                  onClick={() => stepMonth(-1)}
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label="Next month"
                  onClick={() => stepMonth(1)}
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>

            {pickerMode === 'range' ? (
              <p className="text-xs text-[#64748B]">
                {rangeAnchor
                  ? `Range start selected (${rangeAnchor}). Click an end date to complete the examination window.`
                  : 'Click any calendar date to set the examination start date, then click a second date for the end date.'}
              </p>
            ) : (
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[200px]">
                  <Input
                    label="Default Holiday Reason (applied on day click)"
                    value={holidayReason}
                    onChange={(e) => setHolidayReason(e.target.value)}
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-7 gap-1.5 text-center" role="grid" aria-label="Examination calendar picker">
              {WEEKDAY_LABELS.map((wd) => (
                <div key={wd} className="text-[11px] font-semibold text-[#64748B] py-1">
                  {wd}
                </div>
              ))}
              {monthDays.map((cell, idx) => {
                if (!cell.date || cell.dayNum === null) {
                  return <div key={`empty-${idx}`} className="h-10" />;
                }
                const isStart = cell.date === calendar.startDate;
                const isEnd = cell.date === calendar.endDate;
                const inRange =
                  calendar.startDate &&
                  calendar.endDate &&
                  cell.date >= calendar.startDate &&
                  cell.date <= calendar.endDate;
                const holiday = holidayMap.get(cell.date);
                const isNonWorking = calendar.nonWorkingWeekdays.includes(cell.weekday);

                let cellStyle =
                  'bg-white border-[#E2E8F0] text-[#0B2545] hover:border-[#13315C]';
                if (holiday) {
                  cellStyle =
                    'bg-amber-50 border-[#F28C28] text-[#0B2545] font-semibold';
                } else if (isStart || isEnd) {
                  cellStyle = 'bg-[#0B2545] border-[#0B2545] text-white font-semibold';
                } else if (inRange && isNonWorking) {
                  cellStyle = 'bg-slate-100 border-slate-300 text-[#64748B] line-through';
                } else if (inRange) {
                  cellStyle = 'bg-[#13315C]/10 border-[#13315C]/40 text-[#0B2545] font-medium';
                } else if (isNonWorking) {
                  cellStyle = 'bg-slate-50 border-[#E2E8F0] text-[#94A3B8]';
                }

                return (
                  <button
                    key={cell.date}
                    type="button"
                    aria-label={`${cell.date}${holiday ? ` Holiday: ${holiday}` : inRange ? ' In examination window' : ''}`}
                    onClick={() => handleCalendarDayClick(cell.date!)}
                    className={`h-11 border rounded-md flex flex-col items-center justify-center text-xs tabular-nums transition-colors cursor-pointer ${cellStyle}`}
                  >
                    <span>{cell.dayNum}</span>
                    {holiday && (
                      <span className="text-[9px] uppercase tracking-wider text-[#B45309] leading-none">
                        HOL
                      </span>
                    )}
                    {!holiday && (isStart || isEnd) && (
                      <span className="text-[9px] uppercase tracking-wider opacity-85 leading-none">
                        {isStart && isEnd ? '1D' : isStart ? 'START' : 'END'}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#64748B] pt-1">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-[#0B2545] inline-block" /> Start / End Bound
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-[#13315C]/15 border border-[#13315C]/40 inline-block" /> Active Exam Window
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-amber-50 border border-[#F28C28] inline-block" /> Holiday Excluded
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-slate-100 border border-slate-300 inline-block" /> Non-Working Weekday
              </span>
            </div>

            <div className="border-t border-[#E2E8F0] pt-4 space-y-3">
              <p className="text-xs font-semibold text-[#0B2545]">
                Declared Examination Holidays ({calendar.holidays.length})
              </p>
              <div className="flex flex-wrap items-end gap-2">
                <Input
                  label="Holiday Date"
                  type="date"
                  value={manualHolidayDate}
                  onChange={(e) => setManualHolidayDate(e.target.value)}
                />
                <div className="flex-1 min-w-[180px]">
                  <Input
                    label="Reason / Gazetted Notice"
                    placeholder="e.g., Convocation Day / Public Holiday"
                    value={manualHolidayReason}
                    onChange={(e) => setManualHolidayReason(e.target.value)}
                  />
                </div>
                <Button type="button" variant="outline" size="md" onClick={handleAddManualHoliday}>
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add Holiday</span>
                </Button>
              </div>

              {calendar.holidays.length > 0 && (
                <div className="divide-y divide-[#E2E8F0] border border-[#E2E8F0] rounded-md">
                  {calendar.holidays.map((h) => (
                    <div
                      key={h.date}
                      className="flex items-center justify-between px-3 py-2 text-xs bg-white"
                    >
                      <div className="flex items-center gap-3">
                        <span className="font-mono font-semibold text-[#0B2545] tabular-nums">
                          {h.date}
                        </span>
                        <span className="text-[#64748B]">{h.reason}</span>
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove holiday ${h.date}`}
                        onClick={() =>
                          updateCalendar({
                            holidays: calendar.holidays.filter((item) => item.date !== h.date),
                          })
                        }
                        className="text-[#C0392B] hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Remove</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </Panel>
      </div>
    </div>
  );
}
