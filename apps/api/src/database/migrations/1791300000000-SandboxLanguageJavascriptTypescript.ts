import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Thêm `javascript` / `typescript` vào enum `sandbox_language` (JPlag + khai
 * gói nộp). Giữ `node` — dữ liệu cũ và map JPlag → javascript.
 *
 * Chỉ `ADD VALUE`: Postgres không cho dùng giá trị vừa thêm trong cùng giao dịch.
 */
export class SandboxLanguageJavascriptTypescript1791300000000
  implements MigrationInterface
{
  name = 'SandboxLanguageJavascriptTypescript1791300000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TYPE "examcollect"."sandbox_language" ADD VALUE IF NOT EXISTS 'javascript'`,
    );
    await q.query(
      `ALTER TYPE "examcollect"."sandbox_language" ADD VALUE IF NOT EXISTS 'typescript'`,
    );
  }

  public async down(): Promise<void> {
    throw new Error(
      'SandboxLanguageJavascriptTypescript1791300000000: không hoàn được — Postgres không bỏ được giá trị enum',
    );
  }
}
