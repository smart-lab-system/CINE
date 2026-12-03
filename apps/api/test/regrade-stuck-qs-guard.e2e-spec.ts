import { getQueueToken } from '@nestjs/bullmq';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Queue } from 'bullmq';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { ExamSessionEntity } from '../src/exam-session/entities/exam-session.entity';
import { GradingRunService } from '../src/grading/grading-run.service';
import { GRADING_QUEUE } from '../src/grading/grading.queue';
import { QS_ON_INVESTIGATOR_MESSAGE } from '../src/grading/qs-investigator-guard';
import { RegradeService } from '../src/grading/regrade.service';
import { forceStatus, seedResult, seedSession, SeedSession } from './helpers/grading-seed';

/**
 * Chốt chặn D10 ở các cửa XẾP LẠI HÀNG (không phải `startGrading`): `regradeStuck` và `RegradeService`. Dòng
 * `grading_result` đã tồn tại từ trước (tạo trước khi có chốt chặn, hoặc dữ liệu dựng tay) với `pipeline =
 * 'investigator'` mà rubric của dòng là rubric theo câu hỏi thì không được xếp job: bài sẽ ra điểm sai thang.
 *
 * Hàng đợi bị PAUSE để worker thật không nhặt job nào trong lúc test; mọi job thêm vào đều được dọn.
 */
describe('Xếp lại hàng — chặn rubric theo câu hỏi trên bài đi đường điều tra (e2e)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let queue: Queue;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    ds = app.get(DataSource);
    queue = app.get<Queue>(getQueueToken(GRADING_QUEUE));
    await queue.pause();
  }, 60_000);
  afterAll(async () => {
    await queue.resume();
    await app.close();
  });

  const markQs = (rubricId: string) => ds.query(`UPDATE examcollect.rubric SET kind = 'qs' WHERE id = $1`, [rubricId]);

  /** Rubric chung thứ hai của cùng giảng viên, cho dòng "hợp lệ" nằm cạnh dòng bị chặn. */
  async function secondQaRubric(ctx: SeedSession, name: string): Promise<string> {
    const [rubric] = await ds.query(
      `INSERT INTO examcollect.rubric (version, teacher_id, name) VALUES (1, $1, $2) RETURNING id`,
      [ctx.teacherId, `${name} ${Date.now()}`],
    );
    return rubric.id as string;
  }

  const sessionOf = (ctx: SeedSession) => ds.getRepository(ExamSessionEntity).findOneByOrFail({ id: ctx.sessionId });
  const jobOf = (submissionId: string) => queue.getJob(`grade-${submissionId}`);
  const cleanup = async (...submissionIds: string[]) => {
    for (const id of submissionIds) await (await jobOf(id))?.remove();
  };

  describe('regradeStuck', () => {
    it('dòng treo pipeline investigator + rubric theo câu hỏi → 400 đúng thông báo D10, không job nào được thêm', async () => {
      const ctx = await seedSession(ds, 'stuck-qs');
      await markQs(ctx.rubricId);
      const made = await seedResult(ds, ctx, 'investigator');

      await expect(app.get(GradingRunService).regradeStuck(await sessionOf(ctx), ctx.teacherId)).rejects.toThrow(
        QS_ON_INVESTIGATOR_MESSAGE,
      );
      expect(await jobOf(made.submissionId)).toBeUndefined();
    }, 60_000);

    it('dòng treo pipeline one_shot + rubric theo câu hỏi → vẫn xếp lại (đường đọc một lượt chấm đúng thang)', async () => {
      const ctx = await seedSession(ds, 'stuck-qs-oneshot');
      await markQs(ctx.rubricId);
      const made = await seedResult(ds, ctx, 'one_shot');

      const outcome = await app.get(GradingRunService).regradeStuck(await sessionOf(ctx), ctx.teacherId);

      expect(outcome).toEqual({ stuck: 1, requeued: 1 });
      expect(await jobOf(made.submissionId)).toBeDefined();
      await cleanup(made.submissionId);
    }, 60_000);

    it('một dòng bị chặn và một dòng hợp lệ → 400 và CẢ HAI không xếp lại (không xếp lại một nửa)', async () => {
      const ctx = await seedSession(ds, 'stuck-qs-mixed');
      await markQs(ctx.rubricId);
      const blocked = await seedResult(ds, ctx, 'investigator');
      const qaId = await secondQaRubric(ctx, 'QA bên cạnh');
      const fine = await seedResult(ds, { ...ctx, rubricId: qaId }, 'investigator');

      await expect(app.get(GradingRunService).regradeStuck(await sessionOf(ctx), ctx.teacherId)).rejects.toThrow(
        QS_ON_INVESTIGATOR_MESSAGE,
      );
      expect(await jobOf(blocked.submissionId)).toBeUndefined();
      expect(await jobOf(fine.submissionId)).toBeUndefined();
    }, 60_000);
  });
  describe('RegradeService', () => {
    const systemFailure = { ungradable_class: 'system', ungradable_reason: 'Dịch vụ AI không phản hồi.', confidence: 0 };

    it('regradeOne: bài không chấm được (system) đi investigator + rubric theo câu hỏi → 400 D10, không job', async () => {
      const ctx = await seedSession(ds, 'regrade-one-qs');
      await markQs(ctx.rubricId);
      const made = await seedResult(ds, ctx, 'investigator');
      await forceStatus(ds, made.resultId, 'flagged_for_review', systemFailure);

      await expect(app.get(RegradeService).regradeOne(ctx.teacherId, made.resultId)).rejects.toThrow(
        QS_ON_INVESTIGATOR_MESSAGE,
      );
      expect(await jobOf(made.submissionId)).toBeUndefined();
    }, 60_000);

    it('regradeUngradable hàng loạt: dòng bị chặn nằm trong skipped kèm lý do, dòng hợp lệ vẫn được xếp lại', async () => {
      const ctx = await seedSession(ds, 'regrade-bulk-qs');
      await markQs(ctx.rubricId);
      const blocked = await seedResult(ds, ctx, 'investigator');
      await forceStatus(ds, blocked.resultId, 'flagged_for_review', systemFailure);
      const qaId = await secondQaRubric(ctx, 'QA bên cạnh');
      const fine = await seedResult(ds, { ...ctx, rubricId: qaId }, 'investigator');
      await forceStatus(ds, fine.resultId, 'flagged_for_review', systemFailure);

      const outcome = await app.get(RegradeService).regradeUngradable(ctx.teacherId, ctx.sessionId, null);

      expect(outcome.requeued).toBe(1);
      expect(outcome.skipped).toEqual([{ resultId: blocked.resultId, reason: QS_ON_INVESTIGATOR_MESSAGE }]);
      expect(await jobOf(blocked.submissionId)).toBeUndefined();
      expect(await jobOf(fine.submissionId)).toBeDefined();
      await cleanup(fine.submissionId);
    }, 60_000);
  });
});
