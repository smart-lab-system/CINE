import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { seedSession, SeedSession } from './helpers/grading-seed';

/**
 * Đợt 2 (đối chiếu hai đáp án) — schema: ba cột trạng thái ở ca, `source_run_id` ở gói, hai cột kết thúc ở dòng chạy,
 * `ruler_refuted_sha256` ở đáp án mẫu, và trigger chặn duyệt gói còn ca chờ. SQL thô trên DB e2e.
 */
describe('Đợt 2 — schema đối chiếu hai đáp án', () => {
  let app: INestApplication;
  let ds: DataSource;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    ds = app.get(DataSource);
  });
  afterAll(async () => app.close());

  let keyCursor = 0;
  const nextKey = (): string => `c${Date.now().toString(36)}${keyCursor++}`;

  async function bundleOf(ctx: SeedSession, version = 1, sourceRunId: string | null = null): Promise<string> {
    const [b] = await ds.query(
      `INSERT INTO examcollect.grading_test_bundle (exam_session_id, version, origin, created_by, source_run_id)
       VALUES ($1, $2, 'generated', $3, $4) RETURNING id`,
      [ctx.sessionId, version, ctx.teacherId, sourceRunId],
    );
    return b.id as string;
  }

  async function caseOf(
    bundleId: string,
    cols: { crossCheck?: string | null; checkOutput?: string | null; resolvedChoice?: string | null } = {},
  ): Promise<string> {
    const [c] = await ds.query(
      `INSERT INTO examcollect.grading_test_case
         (bundle_id, case_key, "group", input, expected_output, cross_check, check_output, resolved_choice)
       VALUES ($1, $2, 'co_ban', '1', '2', $3, $4, $5) RETURNING id`,
      [bundleId, nextKey(), cols.crossCheck ?? null, cols.checkOutput ?? null, cols.resolvedChoice ?? null],
    );
    return c.id as string;
  }

  const codeOf = async (p: Promise<unknown>): Promise<string | undefined> => {
    try {
      await p;
      return undefined;
    } catch (e) {
      return (e as { code?: string }).code ?? `ERR:${(e as Error).message}`;
    }
  };

  describe('ba cột ở grading_test_case', () => {
    it('INSERT ca có cross_check ngoài bốn giá trị bị CHECK từ chối', async () => {
      const ctx = await seedSession(ds, 'cc-enum');
      const b = await bundleOf(ctx);
      await expect(caseOf(b, { crossCheck: 'maybe' })).rejects.toThrow(/ck_grading_test_case_cross_check/);
    });

    it('pending mà check_output null bị từ chối', async () => {
      const ctx = await seedSession(ds, 'cc-pending-null');
      const b = await bundleOf(ctx);
      await expect(caseOf(b, { crossCheck: 'pending', checkOutput: null })).rejects.toThrow(
        /ck_grading_test_case_cross_check_pending/,
      );
    });

    it('resolved mà resolved_choice null bị từ chối', async () => {
      const ctx = await seedSession(ds, 'cc-resolved-null');
      const b = await bundleOf(ctx);
      await expect(caseOf(b, { crossCheck: 'resolved', resolvedChoice: null })).rejects.toThrow(
        /ck_grading_test_case_cross_check_resolved/,
      );
    });

    it('resolved_choice đặt khi cross_check khác resolved bị từ chối', async () => {
      const ctx = await seedSession(ds, 'cc-choice-stray');
      const b = await bundleOf(ctx);
      await expect(caseOf(b, { crossCheck: 'agreed', resolvedChoice: 'main' })).rejects.toThrow(
        /ck_grading_test_case_resolved_choice/,
      );
      await expect(caseOf(b, { crossCheck: null, resolvedChoice: 'main' })).rejects.toThrow(
        /ck_grading_test_case_resolved_choice/,
      );
    });

    it('resolved_choice ngoài bốn giá trị bị từ chối', async () => {
      const ctx = await seedSession(ds, 'cc-choice-enum');
      const b = await bundleOf(ctx);
      await expect(caseOf(b, { crossCheck: 'resolved', resolvedChoice: 'whatever' })).rejects.toThrow(
        /ck_grading_test_case_resolved_choice/,
      );
    });

    it('ca không điền ba cột vẫn INSERT được và đọc ra NULL; bốn trạng thái hợp lệ đều qua', async () => {
      const ctx = await seedSession(ds, 'cc-ok');
      const b = await bundleOf(ctx);
      const plain = await caseOf(b);
      const [row] = await ds.query(
        `SELECT cross_check, check_output, resolved_choice FROM examcollect.grading_test_case WHERE id = $1`,
        [plain],
      );
      expect(row).toEqual({ cross_check: null, check_output: null, resolved_choice: null });
      await caseOf(b, { crossCheck: 'not_checked' });
      await caseOf(b, { crossCheck: 'agreed' });
      await caseOf(b, { crossCheck: 'pending', checkOutput: '3' });
      await caseOf(b, { crossCheck: 'resolved', checkOutput: '3', resolvedChoice: 'check' });
      await caseOf(b, { crossCheck: 'resolved', resolvedChoice: 'dropped' });
    });
  });

  describe('grading_test_bundle.source_run_id', () => {
    it('trỏ tới dòng chạy không tồn tại bị FK từ chối; không điền thì INSERT được', async () => {
      const ctx = await seedSession(ds, 'cc-src-fk');
      await expect(bundleOf(ctx, 1, '00000000-0000-4000-8000-000000000000')).rejects.toThrow(/foreign key|fk_/i);
      await expect(bundleOf(ctx, 1)).resolves.toBeDefined();
    });

    it('trỏ tới dòng chạy có thật thì qua; source_run_id không đổi được về sau (gói chỉ đổi lúc duyệt)', async () => {
      const ctx = await seedSession(ds, 'cc-src-ok');
      const [run] = await ds.query(
        `INSERT INTO examcollect.grading_test_run (exam_session_id, kind, requested_by, status)
         VALUES ($1, 'generate_statement', $2, 'running') RETURNING id`,
        [ctx.sessionId, ctx.teacherId],
      );
      const b = await bundleOf(ctx, 1, run.id);
      const [other] = await ds.query(
        `INSERT INTO examcollect.grading_test_run (exam_session_id, kind, requested_by, status, finished_at)
         VALUES ($1, 'test_run', $2, 'pass', now()) RETURNING id`,
        [ctx.sessionId, ctx.teacherId],
      );
      expect(
        await codeOf(ds.query(`UPDATE examcollect.grading_test_bundle SET source_run_id = $2 WHERE id = $1`, [b, other.id])),
      ).toBe('55000');
    });
  });

  describe('trigger chặn duyệt gói còn ca chờ', () => {
    const approve = (bundleId: string, teacherId: string): Promise<unknown> =>
      ds.query(`UPDATE examcollect.grading_test_bundle SET approved_at = now(), approved_by = $2 WHERE id = $1`, [
        bundleId,
        teacherId,
      ]);

    it('UPDATE approved_at cho gói còn một ca pending bị từ chối (mã 55000)', async () => {
      const ctx = await seedSession(ds, 'cc-approve-pending');
      const b = await bundleOf(ctx);
      await caseOf(b, { crossCheck: 'agreed' });
      await caseOf(b, { crossCheck: 'pending', checkOutput: '9' });
      expect(await codeOf(approve(b, ctx.teacherId))).toBe('55000');
      const [row] = await ds.query(`SELECT approved_at FROM examcollect.grading_test_bundle WHERE id = $1`, [b]);
      expect(row.approved_at).toBeNull();
    });

    it('gói chỉ có ca agreed, resolved, not_checked hay NULL duyệt được', async () => {
      const ctx = await seedSession(ds, 'cc-approve-ok');
      const b = await bundleOf(ctx);
      await caseOf(b, { crossCheck: 'agreed' });
      await caseOf(b, { crossCheck: 'resolved', checkOutput: '9', resolvedChoice: 'check' });
      await caseOf(b, { crossCheck: 'not_checked' });
      await caseOf(b);
      expect(await codeOf(approve(b, ctx.teacherId))).toBeUndefined();
    });

    it('duyệt lần hai vẫn bị guard_test_bundle_approve_once từ chối (hành vi cũ nguyên vẹn)', async () => {
      const ctx = await seedSession(ds, 'cc-approve-twice');
      const b = await bundleOf(ctx);
      await caseOf(b, { crossCheck: 'agreed' });
      await approve(b, ctx.teacherId);
      expect(await codeOf(approve(b, ctx.teacherId))).toBe('55000');
    });

    it('ca pending của gói khác không cản gói này', async () => {
      const ctx = await seedSession(ds, 'cc-approve-other');
      const withPending = await bundleOf(ctx, 1);
      await caseOf(withPending, { crossCheck: 'pending', checkOutput: '1' });
      const clean = await bundleOf(ctx, 2);
      await caseOf(clean, { crossCheck: 'agreed' });
      expect(await codeOf(approve(clean, ctx.teacherId))).toBeUndefined();
    });
  });

  describe('grading_test_run: hai cột kết thúc mới', () => {
    async function runningRun(ctx: SeedSession): Promise<string> {
      const [run] = await ds.query(
        `INSERT INTO examcollect.grading_test_run (exam_session_id, kind, requested_by, status)
         VALUES ($1, 'generate_statement', $2, 'running') RETURNING id`,
        [ctx.sessionId, ctx.teacherId],
      );
      return run.id as string;
    }

    it('đóng dòng chạy kèm check_source_sha256 và check_usage qua được', async () => {
      const ctx = await seedSession(ds, 'cc-run-close');
      const id = await runningRun(ctx);
      const usage = { model: 'm', tokensIn: 1, tokensOut: 2, costUsd: null };
      expect(
        await codeOf(
          ds.query(
            `UPDATE examcollect.grading_test_run
                SET status = 'pass', finished_at = now(), check_source_sha256 = $2, check_usage = $3::jsonb
              WHERE id = $1`,
            [id, 'a'.repeat(64), JSON.stringify(usage)],
          ),
        ),
      ).toBeUndefined();
      const [row] = await ds.query(
        `SELECT check_source_sha256, check_usage FROM examcollect.grading_test_run WHERE id = $1`,
        [id],
      );
      expect(row.check_source_sha256).toBe('a'.repeat(64));
      expect(row.check_usage).toEqual(usage);
    });

    it('UPDATE đổi kind vẫn bị từ chối (danh sách trắng không bị nới thêm)', async () => {
      const ctx = await seedSession(ds, 'cc-run-kind');
      const id = await runningRun(ctx);
      expect(
        await codeOf(
          ds.query(
            `UPDATE examcollect.grading_test_run SET status = 'pass', finished_at = now(), kind = 'test_run' WHERE id = $1`,
            [id],
          ),
        ),
      ).toBe('55000');
    });

    it('cột mới không đổi được sau khi dòng đã kết thúc (một lần duy nhất)', async () => {
      const ctx = await seedSession(ds, 'cc-run-once');
      const id = await runningRun(ctx);
      await ds.query(`UPDATE examcollect.grading_test_run SET status = 'pass', finished_at = now() WHERE id = $1`, [id]);
      expect(
        await codeOf(
          ds.query(`UPDATE examcollect.grading_test_run SET check_source_sha256 = $2 WHERE id = $1`, [id, 'b'.repeat(64)]),
        ),
      ).toBe('55000');
    });
  });

  describe('grading_reference.ruler_refuted_sha256', () => {
    it('cột có, cho phép rỗng và là varchar(64)', async () => {
      const cols: { is_nullable: string; character_maximum_length: number }[] = await ds.query(
        `SELECT is_nullable, character_maximum_length FROM information_schema.columns
          WHERE table_schema = 'examcollect' AND table_name = 'grading_reference' AND column_name = 'ruler_refuted_sha256'`,
      );
      expect(cols).toEqual([{ is_nullable: 'YES', character_maximum_length: 64 }]);
    });
  });
});
