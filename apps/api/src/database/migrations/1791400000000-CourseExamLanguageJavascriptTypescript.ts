import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Kho đề: thêm `javascript` / `typescript` vào CHECK `ck_course_exam_language`
 * (form tạo đề + JPlag). Không đụng playground runners.
 */
export class CourseExamLanguageJavascriptTypescript1791400000000
  implements MigrationInterface
{
  name = 'CourseExamLanguageJavascriptTypescript1791400000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "examcollect"."course_exam" DROP CONSTRAINT IF EXISTS "ck_course_exam_language"`,
    );
    await q.query(`
      ALTER TABLE "examcollect"."course_exam"
        ADD CONSTRAINT "ck_course_exam_language" CHECK (
          "language" IN (
            'c', 'cpp', 'java', 'python',
            'javascript', 'typescript',
            'static', 'spring-boot', 'vite-react', 'express'
          )
        )
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "examcollect"."course_exam" DROP CONSTRAINT IF EXISTS "ck_course_exam_language"`,
    );
    await q.query(`
      ALTER TABLE "examcollect"."course_exam"
        ADD CONSTRAINT "ck_course_exam_language" CHECK (
          "language" IN (
            'c', 'cpp', 'java', 'python',
            'static', 'spring-boot', 'vite-react', 'express'
          )
        )
    `);
  }
}
