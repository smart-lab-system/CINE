import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

/**
 * Bộ dữ liệu một câu DSA cho đường Java (spec C, mục 5.6 và Task 11): `reference.java` (đáp án chuẩn chữ ký),
 * `cases.json` (chỉ ĐỐI SỐ, không có đầu ra mong đợi: đầu ra sinh từ đáp án chạy trên worker), và `sub/*.java`.
 */

const METHOD = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const CASE_NAME = /^[A-Za-z0-9_.-]{1,64}$/;

export const casesFile = z.object({
  method: z.string().regex(METHOD, 'tên phương thức phải là định danh Java'),
  cases: z
    .array(
      z.object({
        name: z.string().regex(CASE_NAME, 'tên ca: chữ, số, _ . -'),
        group: z.string().min(1).max(100),
        args: z.array(z.unknown()).min(1),
      }),
    )
    .min(1)
    .max(200),
});
export type CasesFile = z.infer<typeof casesFile>;

export interface QuestionData {
  id: string;
  dir: string;
  reference: string;
  method: string;
  cases: CasesFile['cases'];
  samples: { file: string; source: string }[];
}

/** Đối số một ca thành stdin của bộ chạy: một dòng JSON, đúng khuôn của CineHarness. */
export function argsStdin(args: unknown[]): string {
  return JSON.stringify(args);
}

/** Đọc một thư mục câu. Thiếu `reference.java` hay `cases.json` thì ném lỗi nêu tên tệp, không đoán. */
export function loadQuestion(dir: string): QuestionData {
  const refPath = join(dir, 'reference.java');
  const casesPath = join(dir, 'cases.json');
  if (!existsSync(refPath)) throw new Error(`thiếu reference.java trong ${dir}`);
  if (!existsSync(casesPath)) throw new Error(`thiếu cases.json trong ${dir}`);
  const parsed = casesFile.safeParse(JSON.parse(readFileSync(casesPath, 'utf8')));
  if (!parsed.success) {
    throw new Error(`cases.json của ${dir} sai khuôn: ${parsed.error.issues[0]?.message ?? 'không rõ'}`);
  }
  const subDir = join(dir, 'sub');
  const samples = existsSync(subDir)
    ? readdirSync(subDir)
        .filter((f) => f.endsWith('.java'))
        .sort()
        .map((f) => ({ file: `${dir.split(/[\\/]/).pop()}/${f}`, source: readFileSync(join(subDir, f), 'utf8') }))
    : [];
  return {
    id: dir.split(/[\\/]/).pop() ?? dir,
    dir,
    reference: readFileSync(refPath, 'utf8'),
    method: parsed.data.method,
    cases: parsed.data.cases,
    samples,
  };
}
