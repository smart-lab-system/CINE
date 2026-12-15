import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * `{SOMAY}` được resolve lúc agent:join và trước đây chỉ sống trên socket.
 * Thư mục trên máy thi đúng, nhưng lúc thu bài render lại tên file với ghế
 * rỗng nên ra UNKNOWN. Cột này giữ nhãn ghế để render lại sau khi socket đóng.
 */
export class SubmissionSeatLabel1791700000000 implements MigrationInterface {
  name = 'SubmissionSeatLabel1791700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "examcollect"."submission"
        ADD COLUMN IF NOT EXISTS "seat_label" character varying(200)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "examcollect"."submission"
        DROP COLUMN IF EXISTS "seat_label"
    `);
  }
}
