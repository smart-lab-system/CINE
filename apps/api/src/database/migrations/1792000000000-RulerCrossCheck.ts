import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Đợt 2 của "sinh test theo rubric": đối chiếu hai đáp án độc lập.
 *
 * - `grading_test_case`: `cross_check` (not_checked | agreed | pending | resolved), `check_output`,
 *   `resolved_choice` (main | check | typed | dropped). Ca `pending` ở lại trong gói nhưng không được chấm cho tới khi
 *   giảng viên chọn; chọn xong là một PHIÊN BẢN gói mới (bảng ca chỉ thêm, `guard_append_only`).
 * - `grading_test_bundle.source_run_id`: dòng chạy đã SINH gói. Đặt lúc INSERT gói do hệ thống sinh, không bao giờ đổi
 *   (`guard_test_bundle_approve_once` so cả dòng). Dùng để tìm đúng đáp án đã sinh ra gói khi giảng viên bác nó.
 * - `grading_test_run`: `check_source_sha256`, `check_usage` — kết quả của lượt kiểm, ghi lúc kết thúc dòng chạy, nên
 *   hai cột này phải vào danh sách trắng của `guard_test_run_finish_once` ngay trong migration này.
 * - `grading_reference.ruler_refuted_sha256`: băm của đáp án mẫu mà giảng viên đã bác (chọn đáp án kiểm hay tự nhập).
 * - Trigger MỚI `guard_test_bundle_no_pending_approve`: lưới cuối chặn duyệt gói còn ca chờ. KHÔNG sửa
 *   `guard_test_bundle_approve_once`: bản hiện hành đã được nới ở `1789610000000-ExamProblemBackfill`.
 *
 * `migrationsTransactionMode` là 'none' nên một lần hỏng giữa chừng để lại schema nửa vời: mọi câu ở đây lặp lại được
 * (IF NOT EXISTS / DROP ... IF EXISTS / CREATE OR REPLACE). Áp lên DB thật bằng `-t all`.
 */
export class RulerCrossCheck1792000000000 implements MigrationInterface {
  name = 'RulerCrossCheck1792000000000';

  private static readonly WHITELIST_BEFORE =
    `'status' - 'finished_at' - 'host' - 'cases' - 'test_bundle_id' - 'source_sha256' - 'updated_at'
                           - 'prompt_version' - 'model_used' - 'tokens_in' - 'tokens_out' - 'cost_usd'`;

  private finishOnceFunction(whitelist: string): string {
    return `
      CREATE OR REPLACE FUNCTION examcollect.guard_test_run_finish_once() RETURNS trigger
      LANGUAGE plpgsql SET search_path TO 'examcollect', 'public' AS $$
      BEGIN
        IF OLD.status <> 'running' OR NEW.status = 'running'
           OR (to_jsonb(NEW) - ${whitelist})
              IS DISTINCT FROM
              (to_jsonb(OLD) - ${whitelist}) THEN
          RAISE EXCEPTION 'Lượt chạy % chỉ ghi được việc kết thúc, và chỉ một lần', OLD.id
            USING ERRCODE = 'object_not_in_prerequisite_state';
        END IF;
        RETURN NEW;
      END $$
    `;
  }

  private async addConstraintOnce(q: QueryRunner, table: string, name: string, ddl: string): Promise<void> {
    await q.query(`
      DO $do$ BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
           WHERE conname = '${name}' AND conrelid = 'examcollect.${table}'::regclass
        ) THEN
          ALTER TABLE "examcollect"."${table}" ADD CONSTRAINT "${name}" ${ddl};
        END IF;
      END $do$
    `);
  }

  public async up(q: QueryRunner): Promise<void> {
    // --- ca ---
    await q.query(`ALTER TABLE "examcollect"."grading_test_case"
      ADD COLUMN IF NOT EXISTS "cross_check" text,
      ADD COLUMN IF NOT EXISTS "check_output" text,
      ADD COLUMN IF NOT EXISTS "resolved_choice" text`);
    await this.addConstraintOnce(
      q,
      'grading_test_case',
      'ck_grading_test_case_cross_check',
      `CHECK ("cross_check" IS NULL OR "cross_check" IN ('not_checked', 'agreed', 'pending', 'resolved'))`,
    );
    await this.addConstraintOnce(
      q,
      'grading_test_case',
      'ck_grading_test_case_cross_check_pending',
      `CHECK ("cross_check" IS DISTINCT FROM 'pending' OR "check_output" IS NOT NULL)`,
    );
    await this.addConstraintOnce(
      q,
      'grading_test_case',
      'ck_grading_test_case_cross_check_resolved',
      `CHECK ("cross_check" IS DISTINCT FROM 'resolved' OR "resolved_choice" IS NOT NULL)`,
    );
    // COALESCE: `cross_check = 'resolved'` là NULL khi cross_check NULL, và CHECK cho qua một biểu thức NULL.
    await this.addConstraintOnce(
      q,
      'grading_test_case',
      'ck_grading_test_case_resolved_choice',
      `CHECK ("resolved_choice" IS NULL
              OR ("resolved_choice" IN ('main', 'check', 'typed', 'dropped') AND COALESCE("cross_check", '') = 'resolved'))`,
    );

    // --- dòng chạy ---
    await q.query(`ALTER TABLE "examcollect"."grading_test_run"
      ADD COLUMN IF NOT EXISTS "check_source_sha256" varchar(64),
      ADD COLUMN IF NOT EXISTS "check_usage" jsonb`);
    await q.query(
      this.finishOnceFunction(`'check_source_sha256' - 'check_usage' - ${RulerCrossCheck1792000000000.WHITELIST_BEFORE}`),
    );

    // --- gói: dòng chạy đã sinh nó ---
    await q.query(`ALTER TABLE "examcollect"."grading_test_bundle" ADD COLUMN IF NOT EXISTS "source_run_id" uuid`);
    await this.addConstraintOnce(
      q,
      'grading_test_bundle',
      'fk_grading_test_bundle_source_run',
      `FOREIGN KEY ("source_run_id") REFERENCES "examcollect"."grading_test_run"("id") ON DELETE RESTRICT`,
    );

    // --- đáp án mẫu ---
    await q.query(`ALTER TABLE "examcollect"."grading_reference" ADD COLUMN IF NOT EXISTS "ruler_refuted_sha256" varchar(64)`);

    // --- chặn duyệt gói còn ca chờ ---
    await q.query(`
      CREATE OR REPLACE FUNCTION examcollect.guard_test_bundle_no_pending_approve() RETURNS trigger
      LANGUAGE plpgsql SET search_path TO 'examcollect', 'public' AS $$
      BEGIN
        IF OLD.approved_at IS NULL AND NEW.approved_at IS NOT NULL
           AND EXISTS (SELECT 1 FROM examcollect.grading_test_case c WHERE c.bundle_id = NEW.id AND c.cross_check = 'pending') THEN
          RAISE EXCEPTION 'Gói test % còn ca chờ xác nhận, chưa duyệt được', OLD.id
            USING ERRCODE = 'object_not_in_prerequisite_state';
        END IF;
        RETURN NEW;
      END $$
    `);
    await q.query(`DROP TRIGGER IF EXISTS "trg_grading_test_bundle_no_pending_approve" ON "examcollect"."grading_test_bundle"`);
    await q.query(`CREATE TRIGGER "trg_grading_test_bundle_no_pending_approve" BEFORE UPDATE ON "examcollect"."grading_test_bundle" FOR EACH ROW EXECUTE FUNCTION examcollect.guard_test_bundle_no_pending_approve()`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TRIGGER IF EXISTS "trg_grading_test_bundle_no_pending_approve" ON "examcollect"."grading_test_bundle"`);
    await q.query(`DROP FUNCTION IF EXISTS examcollect.guard_test_bundle_no_pending_approve()`);

    await q.query(`ALTER TABLE "examcollect"."grading_reference" DROP COLUMN IF EXISTS "ruler_refuted_sha256"`);

    await q.query(`ALTER TABLE "examcollect"."grading_test_bundle" DROP CONSTRAINT IF EXISTS "fk_grading_test_bundle_source_run"`);
    await q.query(`ALTER TABLE "examcollect"."grading_test_bundle" DROP COLUMN IF EXISTS "source_run_id"`);

    // Thân gốc của hàm, y như `1789680000000-GradingTestRun`, rồi mới gỡ hai cột mà bản mới nhắc tới.
    await q.query(this.finishOnceFunction(RulerCrossCheck1792000000000.WHITELIST_BEFORE));
    await q.query(`ALTER TABLE "examcollect"."grading_test_run"
      DROP COLUMN IF EXISTS "check_source_sha256",
      DROP COLUMN IF EXISTS "check_usage"`);

    for (const name of [
      'ck_grading_test_case_resolved_choice',
      'ck_grading_test_case_cross_check_resolved',
      'ck_grading_test_case_cross_check_pending',
      'ck_grading_test_case_cross_check',
    ]) {
      await q.query(`ALTER TABLE "examcollect"."grading_test_case" DROP CONSTRAINT IF EXISTS "${name}"`);
    }
    await q.query(`ALTER TABLE "examcollect"."grading_test_case"
      DROP COLUMN IF EXISTS "resolved_choice",
      DROP COLUMN IF EXISTS "check_output",
      DROP COLUMN IF EXISTS "cross_check"`);
  }
}
