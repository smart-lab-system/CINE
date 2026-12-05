/**
 * Danh tính giả cho mock-agent. Không bao giờ là MSSV thật.
 *
 * Mặc định sinh `MSSVTEST01`… (chữ và số, 4-20 ký tự, đúng ràng buộc API).
 * Với tiền tố 6 chữ số, sinh MSSV 8 chữ số `<tiền tố><01..99>`, khớp một
 * roster đã import (roster chỉ nhận đúng 8 chữ số).
 */

export interface MockIdentity {
  fullName: string;
  studentId: string;
}

export const ROSTER_MSSV_DIGITS = 8;
export const MSSV_PREFIX_DIGITS = 6;
/** Số thứ tự lớn nhất còn đủ chữ số: 2 chữ số cuối => 99 (không phải 100). */
export const MSSV_PREFIX_MAX_COUNT = 10 ** (ROSTER_MSSV_DIGITS - MSSV_PREFIX_DIGITS) - 1;

/** Trả về thông báo lỗi, hoặc null nếu tiền tố và số lượng hợp lệ. */
export function mssvPrefixError(raw: string, count: number): string | null {
  if (!new RegExp(`^\\d{${MSSV_PREFIX_DIGITS}}$`).test(raw)) {
    return `--mssv-prefix phải đúng ${MSSV_PREFIX_DIGITS} chữ số, nhận được: "${raw}"`;
  }
  if (count > MSSV_PREFIX_MAX_COUNT) {
    return `Với --mssv-prefix, tối đa ${MSSV_PREFIX_MAX_COUNT} máy (MSSV ${ROSTER_MSSV_DIGITS} chữ số), nhận được --count ${count}.`;
  }
  return null;
}

export function generateIdentities(count: number, mssvPrefix: string | undefined): MockIdentity[] {
  if (mssvPrefix !== undefined) {
    const suffixWidth = ROSTER_MSSV_DIGITS - mssvPrefix.length;
    const identities: MockIdentity[] = [];
    for (let i = 1; i <= count; i++) {
      const suffix = String(i).padStart(suffixWidth, '0');
      identities.push({
        fullName: `Sinh viên test ${suffix}`,
        studentId: `${mssvPrefix}${suffix}`,
      });
    }
    return identities;
  }

  // Width grows with `count` so e.g. --count 150 still zero-pads
  // consistently ("001".."150") instead of losing sort order at "099"/"100".
  const width = Math.max(2, String(count).length);
  const identities: MockIdentity[] = [];
  for (let i = 1; i <= count; i++) {
    const suffix = String(i).padStart(width, '0');
    identities.push({
      fullName: `Sinh viên test ${suffix}`,
      // Letters and digits only, 4-20 chars: exactly ck_submission_mssv and
      // the AgentJoinDto rule it mirrors. These used to read
      // "MSSV_TEST_01" - the underscores passed agent:join back when it only
      // checked length, and would then have been rejected by the DB at the
      // moment the submission row was written, i.e. at the end of the exam.
      studentId: `MSSVTEST${suffix}`,
    });
  }
  return identities;
}
