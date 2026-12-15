import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Bổ sung cột `skills` (mảng mã kỹ năng chấm chuyên biệt theo học phần) cho bảng
 * `examcollect.teacher_ai_agent` để gắn checklist chuyên môn vào pipeline chấm bài.
 */
export class TeacherAiAgentSkills1791900000000 implements MigrationInterface {
  name = 'TeacherAiAgentSkills1791900000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "examcollect"."teacher_ai_agent"
        ADD COLUMN IF NOT EXISTS "skills" text[] NOT NULL DEFAULT '{}';
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "examcollect"."teacher_ai_agent"
        DROP COLUMN IF EXISTS "skills";
    `);
  }
}
