import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCHOOL_PERIODS, dateAndMinutesToLocal, getSchoolPeriod } from '@/lib/school-periods';
import { createExamSessionSchema } from '../schema';
import {
  evaluateCreateSessionValidation,
  type CreateSessionValidationInput,
} from './create-session-validation';

const CLASS_ID = '11111111-1111-4111-8111-111111111111';
const SEMESTER_ID = '22222222-2222-4222-8222-222222222222';
const ROOM_ID = '33333333-3333-4333-8333-333333333333';
const FUTURE_DATE = '2030-06-15';
const DURATIONS = [45, 60, 75, 90] as const;
const PERIODS = SCHOOL_PERIODS.map((row) => row.period);

function makeInput(
  overrides: Partial<CreateSessionValidationInput> = {},
): CreateSessionValidationInput {
  return {
    name: 'Giữa kỳ Lập trình Web WEB001 HK1 2026-2027',
    classId: CLASS_ID,
    semesterId: SEMESTER_ID,
    semesterName: 'HK1 2026-2027',
    studentCount: 35,
    className: 'WEB001',
    roomId: ROOM_ID,
    examType: 'GK',
    examDate: FUTURE_DATE,
    startPeriod: 7,
    endPeriod: 8,
    durationMinutes: 90,
    ...overrides,
  };
}

function toSchemaPayload(input: CreateSessionValidationInput) {
  return {
    name: input.name,
    classId: input.classId,
    roomId: input.roomId,
    roomName: input.roomName ?? '',
    semesterId: input.semesterId ?? '',
    semesterName: input.semesterName ?? '',
    examType: input.examType,
    examDate: input.examDate,
    startPeriod: input.startPeriod,
    endPeriod: input.endPeriod,
    durationMinutes: input.durationMinutes,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2030-06-14T08:00:00'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('T1-NEW-01 & T1-NEW-02: class, derived semester, and roster warnings', () => {
  it('passes happy path with 5/5 checks and zero NaN/undefined in scheduleInfo', () => {
    const res = evaluateCreateSessionValidation(makeInput());
    expect(res.valid).toBe(true);
    expect(res.errors).toEqual({});
    expect(res.warnings).toEqual({});
    expect(res.passedCount).toBe(5);
    expect(res.totalChecks).toBe(5);
    expect(res.minRequiredEnd).toBeNull();
    expect(res.scheduleInfo).toEqual({
      startPeriod: 7,
      endPeriod: 8,
      startMinutes: 12 * 60 + 30,
      examEndMinutes: 14 * 60,
      slotEndMinutes: 14 * 60 + 10,
      startClock: '12h30',
      examEndClock: '14h00',
      slotEndClock: '14h10',
      durationMinutes: 90,
      bufferMinutes: 10,
      exceedsLastPeriod: false,
      crossShift: false,
    });
  });

  it('blocks when class is missing or has no derived semester', () => {
    const emptyClass = evaluateCreateSessionValidation(
      makeInput({ classId: '', semesterId: '', semesterName: '', studentCount: null }),
    );
    expect(emptyClass.valid).toBe(false);
    expect(emptyClass.errors.classId).toBe('Vui lòng chọn lớp thi');

    const noSemester = evaluateCreateSessionValidation(
      makeInput({ semesterId: '', semesterName: '' }),
    );
    expect(noSemester.valid).toBe(false);
    expect(noSemester.errors.classId).toContain('chưa gắn học kỳ');
    expect(noSemester.passedCount).toBe(4);
  });

  it('emits non-blocking noRoster warning when studentCount === 0', () => {
    const res = evaluateCreateSessionValidation(makeInput({ studentCount: 0, className: 'WEB001' }));
    expect(res.valid).toBe(true);
    expect(res.passedCount).toBe(5);
    expect(res.warnings.noRoster).toContain('WEB001');
    expect(res.warnings.noRoster).toContain('0 SV');
  });
});

describe('T1-NEW-03 & T1-NEW-04: room, examType, and session name limits', () => {
  it('validates roomId and examType (TK/GK/CK)', () => {
    expect(evaluateCreateSessionValidation(makeInput({ roomId: '' })).errors.roomId).toBe(
      'Vui lòng chọn phòng thi',
    );
    expect(evaluateCreateSessionValidation(makeInput({ examType: '' })).errors.examType).toBe(
      'Vui lòng chọn loại kỳ thi',
    );
    for (const t of ['TK', 'GK', 'CK']) {
      expect(evaluateCreateSessionValidation(makeInput({ examType: t })).valid).toBe(true);
    }
  });

  it('rejects empty/whitespace name and names > 200 chars, accepts exactly 200 chars', () => {
    expect(evaluateCreateSessionValidation(makeInput({ name: '   ' })).errors.name).toBe(
      'Vui lòng nhập tên phiên thi',
    );
    expect(evaluateCreateSessionValidation(makeInput({ name: 'a'.repeat(200) })).valid).toBe(true);
    const over = evaluateCreateSessionValidation(makeInput({ name: 'a'.repeat(201) }));
    expect(over.valid).toBe(false);
    expect(over.errors.name).toBe('Tên phiên thi tối đa 200 ký tự');
  });
});

describe('T1-NEW-05, T1-NEW-06 & T1-NEW-07: period order, short slot, and > 21h30 overflow', () => {
  it('blocks endPeriod < startPeriod', () => {
    const res = evaluateCreateSessionValidation(makeInput({ startPeriod: 9, endPeriod: 7 }));
    expect(res.valid).toBe(false);
    expect(res.errors.endPeriod).toBe('Tiết kết thúc phải từ tiết bắt đầu trở đi');
    expect(res.scheduleInfo).toBeNull();
  });

  it('detects Tiết 7–7 + 90p shortage (40m missing) and computes minRequiredEnd = 8', () => {
    const shortRes = evaluateCreateSessionValidation(
      makeInput({ startPeriod: 7, endPeriod: 7, durationMinutes: 90 }),
    );
    expect(shortRes.valid).toBe(false);
    expect(shortRes.minRequiredEnd).toBe(8);
    expect(shortRes.errors.endPeriod).toContain('thiếu 40 phút');
    expect(shortRes.errors.endPeriod).toContain('Tiết 8');
    expect(shortRes.scheduleInfo?.bufferMinutes).toBe(-40);

    const fixedRes = evaluateCreateSessionValidation(
      makeInput({ startPeriod: 7, endPeriod: 8, durationMinutes: 90 }),
    );
    expect(fixedRes.valid).toBe(true);
    expect(fixedRes.minRequiredEnd).toBeNull();
    expect(fixedRes.scheduleInfo?.bufferMinutes).toBe(10);
  });

  it('blocks Tiết 16 + 90p (> 21h30) with minRequiredEnd = null, allows Tiết 16 + 45p', () => {
    const overflow = evaluateCreateSessionValidation(
      makeInput({ startPeriod: 16, endPeriod: 16, durationMinutes: 90 }),
    );
    expect(overflow.valid).toBe(false);
    expect(overflow.minRequiredEnd).toBeNull();
    expect(overflow.scheduleInfo?.exceedsLastPeriod).toBe(true);
    expect(overflow.errors.endPeriod).toContain('22h10');
    expect(overflow.errors.endPeriod).toContain('21h30');

    const fits = evaluateCreateSessionValidation(
      makeInput({ startPeriod: 16, endPeriod: 16, durationMinutes: 45 }),
    );
    expect(fits.valid).toBe(true);
    expect(fits.scheduleInfo?.bufferMinutes).toBe(5);
  });
});

describe('T1-NEW-08: backdate boundaries with fake timers (-31m, -30m, -15m, +10m)', () => {
  const startMs = new Date(
    dateAndMinutesToLocal(FUTURE_DATE, getSchoolPeriod(7)!.startMinutes),
  ).getTime();

  it('-31m triggers blocking error on examDate', () => {
    const res = evaluateCreateSessionValidation(makeInput(), startMs + 31 * 60_000);
    expect(res.valid).toBe(false);
    expect(res.errors.examDate).toBe(
      'Thời gian bắt đầu không được sớm hơn hiện tại quá 30 phút',
    );
    expect(res.warnings.backdate).toBeUndefined();
  });

  it('-30m is valid (inclusive boundary) with backdate warning', () => {
    const res = evaluateCreateSessionValidation(makeInput(), startMs + 30 * 60_000);
    expect(res.valid).toBe(true);
    expect(res.errors.examDate).toBeUndefined();
    expect(res.warnings.backdate).toContain('30 phút');
  });

  it('-15m is valid with backdate warning', () => {
    const res = evaluateCreateSessionValidation(makeInput(), startMs + 15 * 60_000);
    expect(res.valid).toBe(true);
    expect(res.warnings.backdate).toContain('15 phút');
  });

  it('+10m (in the future) is valid with no backdate warning', () => {
    const res = evaluateCreateSessionValidation(makeInput(), startMs - 10 * 60_000);
    expect(res.valid).toBe(true);
    expect(res.warnings.backdate).toBeUndefined();
  });
});

describe('T1-NEW-09: cross-shift warnings (Tiết 6–7 & Tiết 12–13)', () => {
  it('warns on Tiết 6–7 (Buổi sáng → Buổi chiều) without blocking', () => {
    const res = evaluateCreateSessionValidation(
      makeInput({ startPeriod: 6, endPeriod: 7, durationMinutes: 60 }),
    );
    expect(res.valid).toBe(true);
    expect(res.warnings.crossShift).toContain('Buổi sáng');
    expect(res.warnings.crossShift).toContain('Buổi chiều');
  });

  it('warns on Tiết 12–13 (Buổi chiều → Buổi tối) without blocking', () => {
    const res = evaluateCreateSessionValidation(
      makeInput({ startPeriod: 12, endPeriod: 13, durationMinutes: 60 }),
    );
    expect(res.valid).toBe(true);
    expect(res.warnings.crossShift).toContain('Buổi chiều');
    expect(res.warnings.crossShift).toContain('Buổi tối');
  });

  it('does not warn within the same shift', () => {
    const res = evaluateCreateSessionValidation(
      makeInput({ startPeriod: 7, endPeriod: 8, durationMinutes: 90 }),
    );
    expect(res.warnings.crossShift).toBeUndefined();
  });
});

describe('T1-NEW-10: full schema parity & live check-count invariant', () => {
  it('matches createExamSessionSchema across all 16×16×4 period/duration combinations', () => {
    const mismatches: string[] = [];
    for (const s of PERIODS) {
      for (const e of PERIODS) {
        for (const dur of DURATIONS) {
          const inp = makeInput({ startPeriod: s, endPeriod: e, durationMinutes: dur });
          const evalRes = evaluateCreateSessionValidation(inp);
          const schemaRes = createExamSessionSchema.safeParse(toSchemaPayload(inp));
          if (evalRes.valid !== schemaRes.success) {
            mismatches.push(`${s}-${e}-${dur}: eval=${evalRes.valid} schema=${schemaRes.success}`);
          }
          if ((evalRes.passedCount === 5) !== evalRes.valid) {
            mismatches.push(`${s}-${e}-${dur}: count=${evalRes.passedCount} valid=${evalRes.valid}`);
          }
        }
      }
    }
    expect(mismatches).toEqual([]);
  });

  it('matches createExamSessionSchema across backdate boundaries (-31m, -30m, -15m, +10m)', () => {
    const startMs = new Date(
      dateAndMinutesToLocal(FUTURE_DATE, getSchoolPeriod(7)!.startMinutes),
    ).getTime();
    for (const offset of [31, 30, 15, -10]) {
      vi.setSystemTime(startMs + offset * 60_000);
      const inp = makeInput();
      const evalRes = evaluateCreateSessionValidation(inp);
      const schemaRes = createExamSessionSchema.safeParse(toSchemaPayload(inp));
      expect({ offset, valid: evalRes.valid }).toEqual({ offset, valid: schemaRes.success });
    }
  });
});
