import { ConflictException, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { ExamSessionEntity } from '../../exam-session/entities/exam-session.entity';
import { GRADING_LOCKED_MESSAGE, isGradingLocked } from '../grading-lock';
import { refuteRuler } from '../grading-reference-refute';
import { assertBundleRouteAllowed } from '../problem/session-route-guard';
import { ResolveCasesDto } from './dto/resolve-cases.dto';
import { planResolutions, TEACHER_DROPPED_REASON } from './resolve-cases';
import { BundleCaseInput, CASE_COLUMNS, CaseRow, TestBundleService } from './test-bundle.service';

/**
 * Xác nhận các ca CHỜ của một gói (đợt 2): giảng viên chọn, với mỗi ca hai đáp án bất đồng, output nào đúng (hay tự gõ, hay bỏ ca).
 * Gói là append-only, nên "xác nhận" là MỘT phiên bản mới cho cả lô; phiên bản cũ nguyên vẹn (và vẫn không duyệt được vì còn ca chờ).
 *
 * Tách khỏi `TestBundleService` để file đó không vượt 500 dòng. Ghi/đọc ca dùng lại `insertCases`, `nextVersion`, `findOwnedBundle` của nó.
 */
@Injectable()
export class TestBundleResolveService {
  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly bundles: TestBundleService,
  ) {}

  /**
   * `refuted`: có ca nào giảng viên chọn output của lượt KIỂM (hay chữ gõ khác đáp án chính), tức đáp án chính đã bị bác. Khi đó `refuteRuler`
   * hạ độ tin cậy của đáp án mẫu TRONG CÙNG transaction, nhưng chỉ khi đáp án hiện hành vẫn là đáp án đã sinh gói này: `trustChanged` nói nó có
   * đổi không, `note` nói lý do khi không đổi. Xác nhận ca thành công trong cả hai trường hợp.
   */
  async resolveCases(
    session: ExamSessionEntity,
    bundleId: string,
    teacherId: string,
    dto: ResolveCasesDto,
  ): Promise<{ id: string; version: number; refuted: boolean; trustChanged: boolean; note: string | null }> {
    const bundle = await this.bundles.findOwnedBundle(session.id, bundleId); // 404 nếu gói không thuộc phiên

    return this.ds.transaction(async (m) => {
      // Khoá giảng viên và hàng phiên TRƯỚC mọi kiểm tra bên dưới: `approve` xin cùng khoá, nên "đã duyệt chưa" đọc ở đây không đổi
      // giữa lúc kiểm và lúc ghi. Kiểm khoá chấm cũng CHỈ ở đây, trong transaction, không ở ngoài: chấm có thể bắt đầu ngay sau một lần kiểm ngoài.
      await assertBundleRouteAllowed(m, session.id);
      if (await isGradingLocked(m, session.id)) throw new ConflictException(GRADING_LOCKED_MESSAGE);
      const [{ approved_at: approvedAt }] = await m.query(`SELECT approved_at FROM examcollect.grading_test_bundle WHERE id = $1`, [bundleId]);
      if (approvedAt) {
        throw new ConflictException(`Gói test ${bundleId} đã được duyệt — không xác nhận ca được nữa. Gói đã duyệt không còn ca chờ để xác nhận.`);
      }

      const rows: CaseRow[] = await m.query(`SELECT ${CASE_COLUMNS} FROM examcollect.grading_test_case WHERE bundle_id = $1 ORDER BY case_key`, [bundleId]);
      const pending = rows.filter((r) => r.cross_check === 'pending');
      if (pending.length === 0) {
        throw new ConflictException(`Gói test ${bundleId} không còn ca chờ xác nhận.`);
      }

      const plan = planResolutions(
        pending.map((r) => ({ caseKey: r.case_key, expectedOutput: r.expected_output, checkOutput: r.check_output as string })),
        dto.resolutions,
      );
      // Cùng luật với `dropCase`: một gói test phải còn ít nhất một ca chấm được. Ca hệ thống đã bỏ không tính.
      const remaining = rows.filter((r) => r.auto_dropped_reason === null && !plan.byKey.get(r.case_key)?.dropped);
      if (remaining.length === 0) {
        throw new ConflictException(
          'Không bỏ hết được ca chờ: gói sẽ không còn ca nào chấm được. Một gói test phải còn ít nhất một ca — nếu không muốn dùng gói này thì tạo gói khác.',
        );
      }

      const version = await this.bundles.nextVersion(m, session.id);
      const harness = bundle.harness ? JSON.stringify(bundle.harness) : null;
      const [next] = await m.query(
        `INSERT INTO examcollect.grading_test_bundle (exam_session_id, version, origin, created_by, problem_id, harness, source_run_id)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7) RETURNING id, version`,
        // Cùng câu, origin, bộ chạy Java và dòng chạy đã sinh gói như gói đang xác nhận: mất `source_run_id` là mất đường truy về đáp án đã sinh ra nó.
        [session.id, version, bundle.origin, teacherId, bundle.problem_id, harness, bundle.source_run_id ?? null],
      );
      await this.bundles.insertCases(
        m,
        next.id,
        rows.map((r): BundleCaseInput => {
          const planned = plan.byKey.get(r.case_key);
          const carried = {
            caseKey: r.case_key,
            group: r.group,
            input: r.input,
            constraintQuote: r.constraint_quote,
            checkOutput: r.check_output,
          };
          if (!planned) {
            return { ...carried, expectedOutput: r.expected_output, autoDroppedReason: r.auto_dropped_reason, crossCheck: r.cross_check, resolvedChoice: r.resolved_choice };
          }
          return {
            ...carried,
            expectedOutput: planned.expectedOutput,
            autoDroppedReason: planned.dropped ? TEACHER_DROPPED_REASON : null,
            crossCheck: 'resolved',
            resolvedChoice: planned.resolvedChoice,
          };
        }),
      );
      const refutation = plan.refuted ? await refuteRuler(m, session, bundleId) : { trustChanged: false, note: null };
      return { id: next.id as string, version: next.version as number, refuted: plan.refuted, ...refutation };
    });
  }
}
