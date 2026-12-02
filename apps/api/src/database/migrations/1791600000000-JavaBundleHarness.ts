import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Mô tả bộ chạy gọi hàm Java của gói test (spec C, mục 5.6, D6). Null với gói cpp/python và gói cũ; kiểm khuôn ở
 * hợp đồng sandbox (`javaHarness`) và ở CHECK: chỉ nhận object JSON.
 */
export class JavaBundleHarness1791600000000 implements MigrationInterface {
  name = 'JavaBundleHarness1791600000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "examcollect"."grading_test_bundle"
        ADD COLUMN IF NOT EXISTS "harness" jsonb NULL
          CHECK ("harness" IS NULL OR jsonb_typeof("harness") = 'object');
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "examcollect"."grading_test_bundle"
        DROP COLUMN IF EXISTS "harness";
    `);
  }
}
