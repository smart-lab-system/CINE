import {
  dateAndMinutesToLocal,
  formatPeriodClock,
  getSchoolPeriod,
  inferEndPeriodFromEndMinutes,
  isExamDurationMinutes,
  isValidSchoolPeriod,
  type SchoolPeriod,
} from '@/lib/school-periods';
import { EXAM_TYPES, MAX_BACKDATE_MINUTES } from '../schema';

/**
 * Pure real-time validation engine for `/teacher/exam-sessions/new`.
 *
 * Aligned 100% with `createExamSessionSchema` in `../schema.ts` and
 * `SCHOOL_PERIODS` in `@/lib/school-periods.ts` (16 periods, 6h30–21h30,
 * `MAX_BACKDATE_MINUTES = 30`, `EXAM_DURATION_OPTIONS = [45, 60, 75, 90]`).
 */

export const SESSION_NAME_MAX_LENGTH = 200;
export const LAST_PERIOD_END_MINUTES = 21 * 60 + 30;
export const TOTAL_VALIDATION_CHECKS = 5 as const;

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export type ValidationErrorField =
  | 'classId'
  | 'semesterName'
  | 'roomId'
  | 'examType'
  | 'name'
  | 'examDate'
  | 'startPeriod'
  | 'endPeriod'
  | 'durationMinutes';

export type ValidationCheckKey = 'class' | 'room' | 'examType' | 'name' | 'schedule';

export type ValidationCheckItem = {
  key: ValidationCheckKey;
  label: string;
  passed: boolean;
  detail: string;
};

export type CreateSessionValidationInput = {
  name: string;
  classId: string;
  semesterId?: string;
  semesterName?: string;
  /** `null` when no class is selected yet; `0` triggers non-blocking `noRoster` warning. */
  studentCount: number | null;
  className?: string;
  roomId: string;
  roomName?: string;
  examType: string;
  /** `YYYY-MM-DD` or empty string. */
  examDate: string;
  /** `0` when unselected; 1–16 when selected. */
  startPeriod: number;
  /** `0` when unselected; 1–16 when selected. */
  endPeriod: number;
  /** `0` when unselected; 45 | 60 | 75 | 90 when selected. */
  durationMinutes: number;
};

export type ScheduleInfo = {
  startPeriod: number;
  endPeriod: number;
  startMinutes: number;
  examEndMinutes: number;
  slotEndMinutes: number;
  startClock: string;
  examEndClock: string;
  slotEndClock: string;
  durationMinutes: number;
  /** `slotEndMinutes - examEndMinutes`: >= 0 buffer, < 0 shortage. */
  bufferMinutes: number;
  exceedsLastPeriod: boolean;
  crossShift: boolean;
};

export type CreateSessionWarnings = {
  noRoster?: string;
  backdate?: string;
  crossShift?: string;
};

export type CreateSessionValidationResult = {
  valid: boolean;
  errors: Partial<Record<ValidationErrorField, string>>;
  warnings: CreateSessionWarnings;
  checks: ValidationCheckItem[];
  passedCount: number;
  totalChecks: typeof TOTAL_VALIDATION_CHECKS;
  minRequiredEnd: number | null;
  scheduleInfo: ScheduleInfo | null;
};

const SHIFT_SHORT: Readonly<Record<string, string>> = {
  'Buổi sáng': 'Buổi sáng',
  'Buổi chiều': 'Buổi chiều',
  'Buổi tối': 'Buổi tối',
};

function isValidIsoDate(dateStr: string): boolean {
  if (!DATE_PATTERN.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  const parsed = new Date(y, m - 1, d);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.getFullYear() === y &&
    parsed.getMonth() === m - 1 &&
    parsed.getDate() === d
  );
}

function validPeriodRow(period: number): SchoolPeriod | undefined {
  if (!Number.isFinite(period) || !isValidSchoolPeriod(period)) return undefined;
  return getSchoolPeriod(period);
}

export function evaluateCreateSessionValidation(
  input: CreateSessionValidationInput,
  nowMs: number = Date.now(),
): CreateSessionValidationResult {
  const errors: Partial<Record<ValidationErrorField, string>> = {};
  const warnings: CreateSessionWarnings = {};

  const classId = (input.classId ?? '').trim();
  const semesterId = (input.semesterId ?? '').trim();
  const semesterName = (input.semesterName ?? '').trim();
  const hasSemester = Boolean(semesterId) || Boolean(semesterName);

  // 1. Class & derived semester
  let classPassed = false;
  let classDetail = 'Chưa chọn lớp thi';
  if (!classId) {
    errors.classId = 'Vui lòng chọn lớp thi';
  } else if (!hasSemester) {
    const msg = 'Lớp thi chưa gắn học kỳ - chọn lớp khác hoặc liên hệ quản trị viên';
    errors.classId = msg;
    errors.semesterName = msg;
    classDetail = 'Lớp chưa gắn học kỳ';
  } else {
    classPassed = true;
    classDetail = semesterName ? `Đã chọn (${semesterName})` : 'Đã chọn lớp hợp lệ';
  }

  if (classId && input.studentCount === 0) {
    warnings.noRoster = `Lớp ${input.className || 'này'} chưa có sinh viên trong danh sách (0 SV). Bạn vẫn có thể tạo phiên thi, nhưng cần nhập danh sách lớp trước khi sinh viên vào phòng chờ.`;
  }

  // 2. Room
  const roomId = (input.roomId ?? '').trim();
  const roomName = (input.roomName ?? '').trim();
  const roomPassed = Boolean(roomId) || Boolean(roomName);
  if (!roomPassed) {
    errors.roomId = 'Vui lòng chọn phòng thi';
  }

  // 3. Exam type
  const examType = (input.examType ?? '').trim();
  const examTypePassed = (EXAM_TYPES as readonly string[]).includes(examType);
  if (!examTypePassed) {
    errors.examType = 'Vui lòng chọn loại kỳ thi';
  }

  // 4. Session name
  const trimmedName = (input.name ?? '').trim();
  let namePassed = false;
  let nameDetail = 'Chưa có tên phiên thi';
  if (trimmedName.length === 0) {
    errors.name = 'Vui lòng nhập tên phiên thi';
  } else if (trimmedName.length > SESSION_NAME_MAX_LENGTH) {
    errors.name = `Tên phiên thi tối đa ${SESSION_NAME_MAX_LENGTH} ký tự`;
    nameDetail = `Vượt giới hạn (${trimmedName.length}/${SESSION_NAME_MAX_LENGTH} ký tự)`;
  } else {
    namePassed = true;
    nameDetail = `${trimmedName.length}/${SESSION_NAME_MAX_LENGTH} ký tự`;
  }

  // 5. Schedule & time
  const examDate = (input.examDate ?? '').trim();
  const dateOk = isValidIsoDate(examDate);
  if (!examDate) {
    errors.examDate = 'Vui lòng chọn ngày thi';
  } else if (!dateOk) {
    errors.examDate = 'Ngày thi không hợp lệ';
  }

  const startPeriodNum = Number(input.startPeriod);
  const endPeriodNum = Number(input.endPeriod);
  const durationNum = Number(input.durationMinutes);

  const startRow = validPeriodRow(startPeriodNum);
  const endRow = validPeriodRow(endPeriodNum);
  const durationOk = Number.isFinite(durationNum) && isExamDurationMinutes(durationNum);

  if (!startRow) {
    errors.startPeriod = 'Vui lòng chọn tiết bắt đầu';
  }
  if (!endRow) {
    errors.endPeriod = 'Vui lòng chọn tiết kết thúc';
  }
  if (!durationOk) {
    errors.durationMinutes = 'Thời lượng thi phải là 45, 60, 75 hoặc 90 phút';
  }

  let minRequiredEnd: number | null = null;
  let scheduleInfo: ScheduleInfo | null = null;

  if (startRow && endRow && durationOk) {
    if (endRow.period < startRow.period) {
      errors.endPeriod = 'Tiết kết thúc phải từ tiết bắt đầu trở đi';
    } else {
      const startMinutes = startRow.startMinutes;
      const examEndMinutes = startMinutes + durationNum;
      const slotEndMinutes = endRow.endMinutes;
      const exceedsLastPeriod = examEndMinutes > LAST_PERIOD_END_MINUTES;
      const crossShift = startRow.label !== endRow.label;
      const bufferMinutes = slotEndMinutes - examEndMinutes;

      scheduleInfo = {
        startPeriod: startRow.period,
        endPeriod: endRow.period,
        startMinutes,
        examEndMinutes,
        slotEndMinutes,
        startClock: formatPeriodClock(startMinutes),
        examEndClock: formatPeriodClock(examEndMinutes),
        slotEndClock: formatPeriodClock(slotEndMinutes),
        durationMinutes: durationNum,
        bufferMinutes,
        exceedsLastPeriod,
        crossShift,
      };

      if (exceedsLastPeriod) {
        errors.endPeriod = `Ca thi kết thúc lúc ${formatPeriodClock(examEndMinutes)}, vượt quá Tiết 16 (${formatPeriodClock(LAST_PERIOD_END_MINUTES)}). Chọn tiết bắt đầu sớm hơn hoặc giảm thời lượng.`;
      } else if (slotEndMinutes < examEndMinutes) {
        const missingMinutes = examEndMinutes - slotEndMinutes;
        const neededEnd = inferEndPeriodFromEndMinutes(examEndMinutes, startRow.period);
        minRequiredEnd = neededEnd;
        errors.endPeriod =
          neededEnd !== null
            ? `Khung tiết hiện tại thiếu ${missingMinutes} phút cho bài thi ${durationNum} phút — cần chọn ít nhất tới Tiết ${neededEnd}.`
            : `Khung tiết hiện tại thiếu ${missingMinutes} phút cho bài thi ${durationNum} phút.`;
      }

      if (crossShift) {
        const fromLabel = SHIFT_SHORT[startRow.label] ?? startRow.label;
        const toLabel = SHIFT_SHORT[endRow.label] ?? endRow.label;
        warnings.crossShift = `Khung tiết vắt ngang ${fromLabel} → ${toLabel} (có giờ nghỉ giữa buổi) — kiểm tra lại có đúng ca thi không.`;
      }
    }
  }

  // Backdate check (aligned with MAX_BACKDATE_MINUTES = 30)
  if (dateOk && startRow) {
    const startMs = new Date(dateAndMinutesToLocal(examDate, startRow.startMinutes)).getTime();
    if (Number.isFinite(startMs) && Number.isFinite(nowMs)) {
      const diffMs = nowMs - startMs;
      if (diffMs > MAX_BACKDATE_MINUTES * 60_000) {
        errors.examDate = `Thời gian bắt đầu không được sớm hơn hiện tại quá ${MAX_BACKDATE_MINUTES} phút`;
      } else if (diffMs > 0) {
        const minutesPast = Math.max(1, Math.ceil(diffMs / 60_000));
        warnings.backdate = `Ca thi đã bắt đầu cách đây ${minutesPast} phút (vẫn nằm trong ngưỡng cho phép ${MAX_BACKDATE_MINUTES} phút).`;
      }
    }
  }

  const scheduleHasError = Boolean(
    errors.examDate || errors.startPeriod || errors.endPeriod || errors.durationMinutes,
  );
  const schedulePassed = Boolean(dateOk && startRow && endRow && durationOk && !scheduleHasError);

  let scheduleDetail = 'Chưa đủ ngày, tiết và thời lượng';
  if (schedulePassed && scheduleInfo) {
    scheduleDetail = `${scheduleInfo.startClock} → ${scheduleInfo.examEndClock} (Tiết ${scheduleInfo.startPeriod}–${scheduleInfo.endPeriod})`;
  } else if (errors.examDate) {
    scheduleDetail = errors.examDate;
  } else if (errors.endPeriod) {
    scheduleDetail = errors.endPeriod;
  } else if (errors.durationMinutes) {
    scheduleDetail = errors.durationMinutes;
  }

  const checks: ValidationCheckItem[] = [
    {
      key: 'class',
      label: 'Lớp thi & học kỳ',
      passed: classPassed,
      detail: classDetail,
    },
    {
      key: 'room',
      label: 'Phòng thi',
      passed: roomPassed,
      detail: roomPassed ? 'Đã chọn phòng thi' : 'Chưa chọn phòng thi',
    },
    {
      key: 'examType',
      label: 'Loại kỳ thi',
      passed: examTypePassed,
      detail: examTypePassed ? `Đã chọn (${examType})` : 'Chưa chọn loại kỳ thi',
    },
    {
      key: 'name',
      label: 'Tên phiên thi',
      passed: namePassed,
      detail: nameDetail,
    },
    {
      key: 'schedule',
      label: 'Lịch thi & thời lượng',
      passed: schedulePassed,
      detail: scheduleDetail,
    },
  ];

  const passedCount = checks.filter((item) => item.passed).length;
  const valid = Object.keys(errors).length === 0;

  return {
    valid,
    errors,
    warnings,
    checks,
    passedCount,
    totalChecks: TOTAL_VALIDATION_CHECKS,
    minRequiredEnd,
    scheduleInfo,
  };
}
