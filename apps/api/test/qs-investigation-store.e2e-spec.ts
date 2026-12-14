import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { largestProductApproaches, qsRecord, qsStoredWith } from '../src/grading/decision/testing/qs-result';
import { GradingResultEntity } from '../src/grading/entities/grading-result.entity';
import { GradingService } from '../src/grading/grading.service';
import { loadResultDetail } from '../src/grading/scoring/result-detail';
import { ScoreService } from '../src/grading/scoring/score.service';
import type { StoredInvestigation } from '../src/grading/scoring/stored-investigation';
import { seedResult, seedSession, SeedSession } from './helpers/grading-seed';
import { seedInvestigatorSession, seedPinnedBundle, seedPrices, seedQsRubric, seedRule, storedWith } from './helpers/investigator-seed';

const META = { modelUsed: 'm', tokensIn: 100, tokensOut: 20, sandboxHost: null };

/**
 * Lưu trữ của đường điều tra rubric theo câu hỏi (spec B, task 8): khoá cách giải ghi CÙNG `UPDATE` với
 * `ai_total_score` (guard bất biến đóng băng nó ngay sau đó), danh sách kết quả trả khoá đó, và hồ sơ QS lẫn hồ sơ
 * rubric chung cũ đều đọc lại được qua cột jsonb (Review Focus 4).
 */
describe('Hồ sơ điều tra rubric theo câu hỏi (e2e)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let scores: ScoreService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    ds = app.get(DataSource);
    scores = app.get(ScoreService);
  });
  afterAll(async () => app.close());

  /** Bài `investigator` ở `ai_grading` với MỘT lượt chấm đang chạy là lượt hiện hành. */
  async function running(ctx: SeedSession): Promise<{ resultId: string; attemptId: string }> {
    const { resultId } = await seedResult(ds, ctx, 'investigator');
    const [a] = await ds.query(
      `INSERT INTO examcollect.grading_attempt (grading_result_id, attempt_no, triggered_by) VALUES ($1, 1, $2) RETURNING id`,
      [resultId, ctx.teacherId],
    );
    await ds.query(`UPDATE examcollect.grading_result SET current_attempt_id = $2 WHERE id = $1`, [resultId, a.id]);
    return { resultId, attemptId: a.id };
  }

  /** Bài QS đã chấm xong qua `finishAttempt`: rubric "Tích lớn nhất", Sliding Window đạt mọi bước → 7,00. */
  async function scoredQs(label: string) {
    const ctx = await seedSession(ds, label);
    const approaches = await seedQsRubric(
      ds,
      ctx.rubricId,
      largestProductApproaches().map((a) => ({
        key: a.key,
        name: a.name,
        steps: a.steps.map((s) => ({ description: s.description, maxPoints: s.maxPoints })),
      })),
    );
    await seedPinnedBundle(ds, ctx);
    const r = await running(ctx);
    const stored = qsStoredWith({ approaches: [qsRecord(approaches[0], 'met')] });
    const out = await scores.finishAttempt(r.resultId, r.attemptId, stored, META);
    expect(out).toMatchObject({ kind: 'scored', scoreHundredths: 700 });
    return { ctx, resultId: r.resultId, stored, selected: approaches[0].key };
  }

  /** Bài rubric chung cũ: hồ sơ KHÔNG có `qs` lẫn `challenge` (trước bước 6), chấm qua cùng `finishAttempt`. */
  async function scoredLegacyRules(label: string) {
    const ctx = await seedSession(ds, label);
    await seedInvestigatorSession(ds, ctx);
    const bien = await seedRule(ds, ctx.teacherId, 'sai_bien', 'tinh_dung', { kind: 'test_group_failed', group: 'bien' });
    await seedPrices(ds, ctx.teacherId, { [bien.ruleId]: '1.50' });
    const seen = [{ ruleKey: 'sai_bien', checkedBy: 'machine' as const }];
    const stored: StoredInvestigation = storedWith(seen);
    expect('qs' in stored).toBe(false);
    expect('challenge' in stored).toBe(false);
    const r = await running(ctx);
    await scores.finishAttempt(r.resultId, r.attemptId, stored, META);
    return { ctx, resultId: r.resultId };
  }

  const entityOf = (id: string) => ds.getRepository(GradingResultEntity).findOneByOrFail({ id });

  it('khoá bất biến: sau khi bài QS có ai_total_score, một UPDATE riêng đổi selected_approach_key bị trigger từ chối', async () => {
    const { resultId, selected } = await scoredQs('qs-store-immutable');
    const [row] = await ds.query(`SELECT ai_total_score, selected_approach_key FROM examcollect.grading_result WHERE id = $1`, [resultId]);
    // Hai cột có mặt cùng lúc: chỉ ghi được nếu chúng đi CÙNG một UPDATE (writeInitial).
    expect(row).toEqual({ ai_total_score: '7.00', selected_approach_key: selected });

    const attempt = ds.query(`UPDATE examcollect.grading_result SET selected_approach_key = 'khac' WHERE id = $1`, [resultId]);
    await expect(attempt).rejects.toThrow(/immutable/i);
    await expect(attempt).rejects.toMatchObject({ code: '55000' }); // object_not_in_prerequisite_state
    const [after] = await ds.query(`SELECT selected_approach_key FROM examcollect.grading_result WHERE id = $1`, [resultId]);
    expect(after.selected_approach_key).toBe(selected);
  });

  it('listForSession trả selectedApproachKey của bài QS đường điều tra, điểm hiện tại từ lượt tính', async () => {
    const { ctx, resultId, selected } = await scoredQs('qs-store-list');
    const view = await app.get(GradingService).listForSession(ctx.sessionId);
    const row = view.find((v) => v.id === resultId)!;
    expect(row).toMatchObject({
      pipeline: 'investigator',
      selectedApproachKey: selected,
      aiTotalScore: 7,
      currentScore: 7,
      currentScoreSource: 'computation',
      status: 'flagged_for_review',
      criterionResults: [],
    });
  });

  it('loadResultDetail đọc được hồ sơ QS và hồ sơ rubric chung cũ (Review Focus 4)', async () => {
    const qs = await scoredQs('qs-store-detail-qs');
    const qsDetail = await loadResultDetail(ds, await entityOf(qs.resultId));
    expect(qsDetail.currentScore).toBe(7);
    expect(qsDetail.investigation).toEqual(qs.stored.result);
    expect(qsDetail.breakdown?.errors).toEqual([]);
    expect(qsDetail.breakdown?.qs?.selectedApproachKey).toBe(qs.selected);
    expect(qsDetail.challengeNotes).toEqual([]);
    expect(qsDetail.challengeVerdicts).toEqual([]);

    const legacy = await scoredLegacyRules('qs-store-detail-legacy');
    const legacyDetail = await loadResultDetail(ds, await entityOf(legacy.resultId));
    expect(legacyDetail.currentScore).toBe(8.5);
    expect(legacyDetail.breakdown?.qs).toBeUndefined();
    expect(legacyDetail.breakdown?.errors.map((e) => e.ruleKey)).toEqual(['sai_bien']);
    expect(legacyDetail.challengeNotes).toEqual([]);
  });

  it('lượt tính lại đọc hồ sơ QS từ cột jsonb (bộ đọc chấp nhận khối qs) và ra cùng điểm; hồ sơ rubric chung cũ cũng vậy', async () => {
    const qs = await scoredQs('qs-store-reread-qs');
    const again = await scores.preview(qs.resultId, (rules) => rules);
    expect(again).toMatchObject({ outcome: 'flagged', scoreHundredths: 700 });
    expect(again.breakdown.qs?.selectedApproachKey).toBe(qs.selected);

    const legacy = await scoredLegacyRules('qs-store-reread-legacy');
    const legacyAgain = await scores.preview(legacy.resultId, (rules) => rules);
    expect(legacyAgain.scoreHundredths).toBe(850);
    expect(legacyAgain.breakdown.qs).toBeUndefined();
  });
});
