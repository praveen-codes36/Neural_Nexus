import test from 'node:test';
import assert from 'node:assert/strict';
import { generateSeedDataset } from './seedData';
import {
  assertMandatoryRulesIntegrity,
  buildExaminationSlotsFromCalendar,
  calculateTaStaffingRequirement,
  clonePolicy,
  computePolicyDiff,
  validateExaminationCalendar,
  validateFullPolicy,
} from './policyEngine';

test('validateExaminationCalendar catches reversed dates, overlapping sessions, and empty active windows', () => {
  const seed = generateSeedDataset(20261202);

  // Reversed dates
  const badRange = { ...seed.defaultPolicy.calendar, startDate: '2026-12-20', endDate: '2026-12-07' };
  const r1 = validateExaminationCalendar(badRange);
  assert.equal(r1.valid, false);
  assert.ok(r1.errors.some((e) => e.message.includes('precede')));

  // Overlapping FN and AN sessions
  const overlap = { ...seed.defaultPolicy.calendar, fnEndTime: '15:00', anStartTime: '14:30' };
  const r2 = validateExaminationCalendar(overlap);
  assert.equal(r2.valid, false);
  assert.ok(r2.errors.some((e) => e.message.includes('overlap')));

  // Valid calendar generates 28 slots across 14 active days
  const valid = validateExaminationCalendar(seed.defaultPolicy.calendar);
  assert.equal(valid.valid, true);
  assert.equal(valid.generatedSlotsCount, 28);

  // Marking 2 holidays reduces slots accurately
  const withHolidays = {
    ...seed.defaultPolicy.calendar,
    holidays: [
      { date: '2026-12-10', reason: 'Institute Convocation' },
      { date: '2026-12-13', reason: 'Sunday Holiday' },
    ],
  };
  const slotsAfter = buildExaminationSlotsFromCalendar(seed.examination.id, withHolidays);
  assert.equal(slotsAfter.length, 24);
});

test('mandatory rules cannot be downgraded and faculty quotas validate unverified entries', () => {
  const seed = generateSeedDataset(20261202);
  const tampered = clonePolicy(seed.defaultPolicy);
  (tampered.mandatoryRules as unknown as Record<string, boolean>).preventDirectStudentClashes = false;

  const integrityIssues = assertMandatoryRulesIntegrity(tampered.mandatoryRules);
  assert.equal(integrityIssues.length, 1);

  const validPolicy = clonePolicy(seed.defaultPolicy);
  validPolicy.facultyQuotas[0].regularDutyQuota = null;
  const fullCheck = validateFullPolicy(validPolicy);
  assert.equal(fullCheck.valid, false);
  assert.ok(fullCheck.issues.some((i) => i.section === 'Faculty Quotas'));
});

test('calculateTaStaffingRequirement computes live requirement from real room capacities and rounding method', () => {
  const seed = generateSeedDataset(20261202);
  const reqCeil = calculateTaStaffingRequirement({
    rooms: seed.rooms,
    slots: seed.slots,
    taConfig: { ...seed.defaultPolicy.taConfig, seatsPerTa: 40, roundingMethod: 'ceil', reservePolicy: 'fixed-per-slot', reserveValue: 2 },
    taPerRoom: 1,
    teachingAssistants: seed.teachingAssistants,
  });

  // 4 halls of 80 (2 each), 2 halls of 70 (2 each), 1 hall of 60 (2), 1 sick room of 12 (1) => 13 operational + 2 reserve = 15
  assert.equal(reqCeil.totalUsableSeats, 452);
  assert.equal(reqCeil.baseTasPerSlotByRatio, 13);
  assert.equal(reqCeil.reserveTasPerSlot, 2);
  assert.equal(reqCeil.totalTasNeededPerSlot, 15);
  assert.equal(reqCeil.isRegistrySufficientForPeakSlot, true);
});

test('computePolicyDiff captures field changes cleanly for pre-publish summary', () => {
  const seed = generateSeedDataset(20261202);
  const next = clonePolicy(seed.defaultPolicy);
  next.minPreparationGapDays = 2;
  next.taConfig.seatsPerTa = 35;
  next.facultyQuotas[0].regularDutyQuota = 5;

  const diffs = computePolicyDiff(seed.defaultPolicy, next);
  assert.ok(diffs.some((d) => d.fieldPath === 'minPreparationGapDays' && d.before === '1' && d.after === '2'));
  assert.ok(diffs.some((d) => d.fieldPath === 'taConfig.seatsPerTa' && d.before === '40' && d.after === '35'));
  assert.ok(diffs.some((d) => d.section === 'Faculty Quotas'));
});
