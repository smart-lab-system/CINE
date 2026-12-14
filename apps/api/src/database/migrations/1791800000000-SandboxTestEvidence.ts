import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Hệ thống bằng chứng kiểm thử tự động (Sandbox Test Evidence Hub):
 * - `grading_sandbox_capture`: bản ghi chụp nguyên bản từ sandbox worker (ảnh PNG + nhật ký + mã toàn vẹn SHA-256),
 *   được bảo vệ bởi trigger `trg_grading_sandbox_capture_immutable` chặn mọi UPDATE/DELETE ở tầng DB.
 * - `grading_source_snapshot`: bản chụp các tệp mã nguồn đã biên dịch cho từng bài làm.
 * - `grading_evidence_flag`: gắn cờ rà soát cột ca kiểm thử ở cấp phiên chấm.
 * - `grading_reconcile_decision`: quyết định đối chiếu điểm chấm ↔ kiểm thử của giảng viên.
 */
export class SandboxTestEvidence1791800000000 implements MigrationInterface {
  name = 'SandboxTestEvidence1791800000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "examcollect"."grading_sandbox_capture" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "exam_session_id" uuid NOT NULL,
        "grading_result_id" uuid NOT NULL,
        "grading_attempt_id" uuid NULL,
        "case_name" varchar(120) NOT NULL,
        "origin" varchar(16) NOT NULL DEFAULT 'bundle',
        "tool_call_id" varchar(40) NULL,
        "status" varchar(32) NOT NULL,
        "worker_node" varchar(160) NOT NULL,
        "language" varchar(32) NOT NULL,
        "compiler_cmd" text NULL,
        "run_cmd" text NULL,
        "stdin_text" text NOT NULL DEFAULT '',
        "expected_text" text NULL,
        "raw_stdout" text NOT NULL DEFAULT '',
        "raw_stderr" text NOT NULL DEFAULT '',
        "diff_text" text NULL,
        "exit_code" integer NULL,
        "wall_ms" integer NOT NULL DEFAULT 0,
        "peak_mem_kb" integer NULL,
        "captured_at" timestamptz NOT NULL DEFAULT now(),
        "console_transcript" text NOT NULL,
        "console_png" bytea NULL,
        "integrity_sha256" varchar(64) NOT NULL,
        "seal_id" varchar(80) NOT NULL,
        CONSTRAINT "pk_grading_sandbox_capture" PRIMARY KEY ("id"),
        CONSTRAINT "fk_grading_sandbox_capture_session" FOREIGN KEY ("exam_session_id")
          REFERENCES "examcollect"."exam_session"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_grading_sandbox_capture_result" FOREIGN KEY ("grading_result_id")
          REFERENCES "examcollect"."grading_result"("id") ON DELETE CASCADE,
        CONSTRAINT "ck_grading_sandbox_capture_origin"
          CHECK ("origin" IN ('bundle', 'ad_hoc'))
      );
    `);

    await q.query(`
      CREATE INDEX IF NOT EXISTS "idx_grading_sandbox_capture_result"
        ON "examcollect"."grading_sandbox_capture" ("grading_result_id", "captured_at" DESC);
    `);

    await q.query(`
      CREATE INDEX IF NOT EXISTS "idx_grading_sandbox_capture_session_case"
        ON "examcollect"."grading_sandbox_capture" ("exam_session_id", "case_name");
    `);

    // Trigger bảo vệ tính bất biến tuyệt đối cho bản chụp từ Worker: cấm UPDATE và DELETE trực tiếp.
    await q.query(`
      CREATE OR REPLACE FUNCTION "examcollect"."guard_sandbox_capture_immutable"()
      RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'grading_sandbox_capture is immutable (cannot % row %)', TG_OP, OLD.id;
      END;
      $$ LANGUAGE plpgsql;
    `);

    await q.query(`
      DROP TRIGGER IF EXISTS "trg_grading_sandbox_capture_immutable" ON "examcollect"."grading_sandbox_capture";
      CREATE TRIGGER "trg_grading_sandbox_capture_immutable"
        BEFORE UPDATE OR DELETE ON "examcollect"."grading_sandbox_capture"
        FOR EACH ROW
        EXECUTE FUNCTION "examcollect"."guard_sandbox_capture_immutable"();
    `);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "examcollect"."grading_source_snapshot" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "grading_result_id" uuid NOT NULL,
        "grading_attempt_id" uuid NULL,
        "language" varchar(32) NOT NULL,
        "compiler_info" text NULL,
        "files" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "source_sha256" varchar(64) NOT NULL,
        CONSTRAINT "pk_grading_source_snapshot" PRIMARY KEY ("id"),
        CONSTRAINT "fk_grading_source_snapshot_result" FOREIGN KEY ("grading_result_id")
          REFERENCES "examcollect"."grading_result"("id") ON DELETE CASCADE,
        CONSTRAINT "ck_grading_source_snapshot_files_array"
          CHECK (jsonb_typeof("files") = 'array')
      );
    `);

    await q.query(`
      CREATE INDEX IF NOT EXISTS "idx_grading_source_snapshot_result"
        ON "examcollect"."grading_source_snapshot" ("grading_result_id", "created_at" DESC);
    `);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "examcollect"."grading_evidence_flag" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "exam_session_id" uuid NOT NULL,
        "case_name" varchar(120) NOT NULL,
        "flagged_by" uuid NOT NULL,
        "reason" text NULL,
        CONSTRAINT "pk_grading_evidence_flag" PRIMARY KEY ("id"),
        CONSTRAINT "fk_grading_evidence_flag_session" FOREIGN KEY ("exam_session_id")
          REFERENCES "examcollect"."exam_session"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_grading_evidence_flag_account" FOREIGN KEY ("flagged_by")
          REFERENCES "examcollect"."account"("id") ON DELETE RESTRICT
      );
    `);

    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "uq_grading_evidence_flag_session_case"
        ON "examcollect"."grading_evidence_flag" ("exam_session_id", "case_name");
    `);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "examcollect"."grading_reconcile_decision" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "exam_session_id" uuid NOT NULL,
        "grading_result_id" uuid NOT NULL,
        "decision" varchar(16) NOT NULL,
        "decided_by" uuid NOT NULL,
        "note" text NULL,
        CONSTRAINT "pk_grading_reconcile_decision" PRIMARY KEY ("id"),
        CONSTRAINT "fk_grading_reconcile_decision_session" FOREIGN KEY ("exam_session_id")
          REFERENCES "examcollect"."exam_session"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_grading_reconcile_decision_result" FOREIGN KEY ("grading_result_id")
          REFERENCES "examcollect"."grading_result"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_grading_reconcile_decision_account" FOREIGN KEY ("decided_by")
          REFERENCES "examcollect"."account"("id") ON DELETE RESTRICT,
        CONSTRAINT "ck_grading_reconcile_decision_value"
          CHECK ("decision" IN ('review', 'kept'))
      );
    `);

    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "uq_grading_reconcile_decision_result"
        ON "examcollect"."grading_reconcile_decision" ("grading_result_id");
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "examcollect"."uq_grading_reconcile_decision_result";`);
    await q.query(`DROP TABLE IF EXISTS "examcollect"."grading_reconcile_decision";`);
    await q.query(`DROP INDEX IF EXISTS "examcollect"."uq_grading_evidence_flag_session_case";`);
    await q.query(`DROP TABLE IF EXISTS "examcollect"."grading_evidence_flag";`);
    await q.query(`DROP INDEX IF EXISTS "examcollect"."idx_grading_source_snapshot_result";`);
    await q.query(`DROP TABLE IF EXISTS "examcollect"."grading_source_snapshot";`);
    await q.query(`DROP TRIGGER IF EXISTS "trg_grading_sandbox_capture_immutable" ON "examcollect"."grading_sandbox_capture";`);
    await q.query(`DROP FUNCTION IF EXISTS "examcollect"."guard_sandbox_capture_immutable"();`);
    await q.query(`DROP INDEX IF EXISTS "examcollect"."idx_grading_sandbox_capture_session_case";`);
    await q.query(`DROP INDEX IF EXISTS "examcollect"."idx_grading_sandbox_capture_result";`);
    await q.query(`DROP TABLE IF EXISTS "examcollect"."grading_sandbox_capture";`);
  }
}
