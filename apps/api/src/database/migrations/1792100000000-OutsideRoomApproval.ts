import { MigrationInterface, QueryRunner } from 'typeorm';

export class OutsideRoomApproval1792100000000 implements MigrationInterface {
  name = 'OutsideRoomApproval1792100000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "examcollect"."session_roster"
      ADD COLUMN IF NOT EXISTS "outside_room_approval" jsonb`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "examcollect"."session_roster"
      DROP COLUMN IF EXISTS "outside_room_approval"`);
  }
}
