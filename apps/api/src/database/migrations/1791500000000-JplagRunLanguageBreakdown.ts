import { MigrationInterface, QueryRunner } from 'typeorm';

/** Per-language JPlag results + weighted similarity headline for exam runs. */
export class JplagRunLanguageBreakdown1791500000000 implements MigrationInterface {
  name = 'JplagRunLanguageBreakdown1791500000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "examcollect"."ide_extension_jplag_run"
        ADD COLUMN IF NOT EXISTS "language_breakdown" jsonb;
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "examcollect"."ide_extension_jplag_run"
        DROP COLUMN IF EXISTS "language_breakdown";
    `);
  }
}
