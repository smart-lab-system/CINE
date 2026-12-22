import { MigrationInterface, QueryRunner } from 'typeorm';

export class JoinMachineIdentity1792300000000 implements MigrationInterface {
  name = 'JoinMachineIdentity1792300000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "examcollect"."agent_connection_event"
      ADD COLUMN IF NOT EXISTS "machine_id" varchar(64),
      ADD COLUMN IF NOT EXISTS "hostname" varchar(100),
      ADD COLUMN IF NOT EXISTS "mac_address" varchar(17),
      ADD COLUMN IF NOT EXISTS "computer_id" uuid,
      ADD COLUMN IF NOT EXISTS "seat_label" varchar(200),
      ADD COLUMN IF NOT EXISTS "room_name" varchar(200)`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "examcollect"."agent_connection_event"
      DROP COLUMN IF EXISTS "machine_id",
      DROP COLUMN IF EXISTS "hostname",
      DROP COLUMN IF EXISTS "mac_address",
      DROP COLUMN IF EXISTS "computer_id",
      DROP COLUMN IF EXISTS "seat_label",
      DROP COLUMN IF EXISTS "room_name"`);
  }
}
