import { MigrationInterface, QueryRunner } from 'typeorm';

export class RosterApproval1792200000000 implements MigrationInterface {
  name = 'RosterApproval1792200000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "examcollect"."session_roster"
      ADD COLUMN IF NOT EXISTS "roster_approval" jsonb`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "examcollect"."session_roster"
      DROP COLUMN IF EXISTS "roster_approval"`);
  }
}
