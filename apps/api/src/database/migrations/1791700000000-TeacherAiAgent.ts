import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Bảng `teacher_ai_agent` cho phép giảng viên tạo, sửa, nhân bản và xoá AI Agent
 * tùy chỉnh cho từng học phần, kèm cột `ai_agent_id` trên `exam_session` (ON DELETE RESTRICT)
 * để ghim cấu hình agent khi chuẩn bị chấm bài.
 */
export class TeacherAiAgent1791700000000 implements MigrationInterface {
  name = 'TeacherAiAgent1791700000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "examcollect"."teacher_ai_agent" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "owner_id" uuid NOT NULL,
        "slug" varchar(80) NOT NULL,
        "name" varchar(160) NOT NULL,
        "role" varchar(300) NOT NULL,
        "course_name" varchar(200) NULL,
        "deliverable_type" varchar(32) NOT NULL DEFAULT 'code_project',
        "pipeline" varchar(32) NOT NULL DEFAULT 'investigator',
        "primary_model" varchar(120) NOT NULL,
        "fallback_model" varchar(120) NULL,
        "system_prompt" text NOT NULL,
        "confidence_threshold" numeric(4,3) NOT NULL DEFAULT 0.850,
        "tools" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "max_tokens" integer NOT NULL DEFAULT 100000,
        "max_rounds" integer NOT NULL DEFAULT 10,
        "max_tool_calls" integer NOT NULL DEFAULT 15,
        "max_wall_sec" integer NOT NULL DEFAULT 180,
        "enabled" boolean NOT NULL DEFAULT true,
        "cloned_from_id" varchar(80) NULL,
        CONSTRAINT "pk_teacher_ai_agent" PRIMARY KEY ("id"),
        CONSTRAINT "fk_teacher_ai_agent_owner" FOREIGN KEY ("owner_id")
          REFERENCES "examcollect"."account"("id") ON DELETE CASCADE,
        CONSTRAINT "ck_teacher_ai_agent_pipeline"
          CHECK ("pipeline" IN ('investigator', 'advocate', 'one_shot')),
        CONSTRAINT "ck_teacher_ai_agent_deliverable_type"
          CHECK ("deliverable_type" IN ('code_project', 'document', 'mixed')),
        CONSTRAINT "ck_teacher_ai_agent_confidence"
          CHECK ("confidence_threshold" >= 0.500 AND "confidence_threshold" <= 0.990),
        CONSTRAINT "ck_teacher_ai_agent_tools_array"
          CHECK (jsonb_typeof("tools") = 'array'),
        CONSTRAINT "ck_teacher_ai_agent_budget_positive"
          CHECK ("max_tokens" > 0 AND "max_rounds" > 0 AND "max_tool_calls" >= 0 AND "max_wall_sec" > 0)
      );
    `);

    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "uq_teacher_ai_agent_owner_slug"
        ON "examcollect"."teacher_ai_agent" ("owner_id", "slug");
    `);

    await q.query(`
      CREATE INDEX IF NOT EXISTS "idx_teacher_ai_agent_owner_enabled"
        ON "examcollect"."teacher_ai_agent" ("owner_id", "enabled");
    `);

    await q.query(`
      ALTER TABLE "examcollect"."exam_session"
        ADD COLUMN IF NOT EXISTS "ai_agent_id" uuid NULL;
    `);

    await q.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'fk_exam_session_ai_agent'
        ) THEN
          ALTER TABLE "examcollect"."exam_session"
            ADD CONSTRAINT "fk_exam_session_ai_agent"
            FOREIGN KEY ("ai_agent_id")
            REFERENCES "examcollect"."teacher_ai_agent"("id")
            ON DELETE RESTRICT;
        END IF;
      END $$;
    `);

    await q.query(`
      CREATE INDEX IF NOT EXISTS "idx_exam_session_ai_agent"
        ON "examcollect"."exam_session" ("ai_agent_id")
        WHERE "ai_agent_id" IS NOT NULL;
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "examcollect"."idx_exam_session_ai_agent";`);
    await q.query(`
      ALTER TABLE "examcollect"."exam_session"
        DROP CONSTRAINT IF EXISTS "fk_exam_session_ai_agent";
    `);
    await q.query(`
      ALTER TABLE "examcollect"."exam_session"
        DROP COLUMN IF EXISTS "ai_agent_id";
    `);
    await q.query(`DROP INDEX IF EXISTS "examcollect"."idx_teacher_ai_agent_owner_enabled";`);
    await q.query(`DROP INDEX IF EXISTS "examcollect"."uq_teacher_ai_agent_owner_slug";`);
    await q.query(`DROP TABLE IF EXISTS "examcollect"."teacher_ai_agent";`);
  }
}
