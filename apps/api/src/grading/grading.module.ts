import { Logger, Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GRADING_QUEUE } from './grading.queue';
import { GradingProcessor } from './grading.processor';
import { RubricEntity } from './entities/rubric.entity';
import { RubricCriterionEntity } from './entities/rubric-criterion.entity';
import { RubricApproachEntity } from './entities/rubric-approach.entity';
import { GradingResultEntity } from './entities/grading-result.entity';
import { SubmissionEntity } from '../submission/entities/submission.entity';
import { RequiredDeliverableEntity } from '../exam-session/entities/required-deliverable.entity';
import { ClassEntity } from '../course/entities/class.entity';
import { StorageModule } from '../storage/storage.module';
import { ExamSessionModule } from '../exam-session/exam-session.module';
import { GradingService } from './grading.service';
import { GradingRunService } from './grading-run.service';
import { DeliverableLanguageService } from './deliverable-language.service';
import { GradingSummaryService } from './grading-summary.service';
import { GradingReferenceService } from './grading-reference.service';
import { ProblemController } from './problem/problem.controller';
import { ProblemService } from './problem/problem.service';
import { SubmissionTextService } from './submission-text.service';
import { GradingReferenceEntity } from './entities/grading-reference.entity';
import { GradingAnchorSnapshotEntity } from './entities/grading-anchor-snapshot.entity';
import { GradingAttemptEntity } from './entities/grading-attempt.entity';
import { RubricErrorEntity } from './entities/rubric-error.entity';
import { RubricErrorPriceEntity } from './entities/rubric-error-price.entity';
import { ErrorRuleSightingEntity } from './entities/error-rule-sighting.entity';
import { AnchorService } from './anchor.service';
import { ExamMaterialEntity } from '../exam-session/entities/exam-material.entity';
import { ContentResolverRegistry } from './content-resolver/content-resolver.registry';
import { CodeProjectResolver } from './content-resolver/code-project-resolver';
import { DocumentResolver } from './content-resolver/document-resolver';
import {
  SUBMISSION_CONTENT_RESOLVERS,
  SubmissionContentResolver,
} from './content-resolver/submission-content-resolver';
import { RubricService } from './rubric.service';
import { TeacherReviewService } from './teacher-review.service';
import { BulkReviewService } from './bulk-review.service';
import { ScoreService } from './scoring/score.service';
import { ErrorRuleService } from './rules/error-rule.service';
import { PriceService } from './rules/price.service';
import { ProposalService } from './rules/proposal.service';
import { RubricErrorService } from './rules/rubric-error.service';
import { RubricOverviewService } from './rules/rubric-overview.service';
import { RegradeController } from './regrade.controller';
import { RegradeService } from './regrade.service';
import { ErrorExceptionService } from './review/error-exception.service';
import { CriterionWaiverService } from './rules/criterion-waiver.service';
import { RubricErrorsController } from './rules/rubric-errors.controller';
import { RulesController } from './rules/rules.controller';
import { TestBundleController } from './test-bundle/test-bundle.controller';
import { TestBundleResolveService } from './test-bundle/test-bundle-resolve.service';
import { TestBundleService } from './test-bundle/test-bundle.service';
import { TestRunService } from './test-bundle/test-run.service';
import { TestRunStore } from './test-bundle/test-run.store';
import { AuditReviewController } from './audit/audit-review.controller';
import { AuditReviewService } from './audit/audit-review.service';
import { SubmissionBrowseService } from './submission-browse.service';
import { SubmissionExtractModule } from '../submission/extract/submission-extract.module';
import { AutoBreakerService } from './auto-breaker/auto-breaker.service';
import { ReviewGroupService } from './review-group/review-group.service';
import { ReviewGroupConfirmService } from './review-group/review-group-confirm.service';
import { InvestigationContextService } from './pipeline/investigation-context.service';
import { buildInvestigatorDeps, INVESTIGATOR_DEPS, InvestigatorDepsLifecycle } from './pipeline/investigator-deps';
import { InvestigatorRunService } from './pipeline/investigator-run.service';
import { TeacherReviewEntity } from './entities/teacher-review.entity';
import { TeacherAiAgentEntity } from './entities/teacher-ai-agent.entity';
import { ExamSessionEntity } from '../exam-session/entities/exam-session.entity';
import { GradingPipelineConfigEntity } from '../admin/entities/grading-pipeline-config.entity';
import { TeacherAiAgentsController } from './ai-agents/teacher-ai-agents.controller';
import { TeacherAiAgentsService } from './ai-agents/teacher-ai-agents.service';
import { GradingSandboxCaptureEntity } from './entities/grading-sandbox-capture.entity';
import { GradingSourceSnapshotEntity } from './entities/grading-source-snapshot.entity';
import {
  GradingEvidenceFlagEntity,
  GradingReconcileDecisionEntity,
} from './entities/grading-evidence-flag.entity';
import { SandboxCaptureService } from './evidence/sandbox-capture.service';
import { GradingEvidenceService } from './evidence/grading-evidence.service';
import { GradingEvidenceController } from './evidence/grading-evidence.controller';
import { AdminModule } from '../admin/admin.module';
import { GradingController } from './grading.controller';
import { AI_GRADING_PROVIDER } from './ai-provider/ai-grading-provider';
import { KeywordGradingProvider } from './ai-provider/keyword-grading.provider';
import { ClaudeGradingProvider } from './ai-provider/claude-grading.provider';
import { ClaudeAdvocateProvider } from './ai-provider/advocate.provider';
import { ADVOCATE_PROVIDER, AdvocateProvider } from './ai-provider/advocate-provider';
import { OpenAICompatibleAdvocateProvider } from './ai-provider/openai-compatible-advocate.provider';
import { FallbackAdvocateProvider } from './ai-provider/fallback-advocate.provider';
import {
  MAX_TIERS,
  readTier,
  selectGradingProvider,
} from './ai-provider/select-grading-provider';

// Chuyển ra file riêng 2026-09-24 để runner eval (không có Nest, không có
// DB) dựng đúng chuỗi mà worker chấm dùng. Re-export để mọi chỗ đang
// import từ module này không phải đổi.
export { readTier, selectGradingProvider };

/**
 * Chuỗi Advocate — CÙNG các bậc với chuỗi chấm, cùng thứ tự.
 *
 * Quyết định của chủ đồ án 2026-09-15. Không dùng chung chuỗi thì Advocate
 * gắn cứng Claude, mà Claude đang hết credit, nên cơ chế công bằng của cả
 * thiết kế sẽ tồn tại trên giấy và không chạy một lần nào.
 *
 * KHÔNG có bậc sàn. Khác biệt có chủ ý với chuỗi chấm: sàn tồn tại vì một
 * bài PHẢI có kết cục, còn Advocate là ý kiến THÊM — và không có ý kiến
 * nào tốt hơn một lập luận bênh vực dựng bằng đếm từ, thứ giảng viên sẽ
 * đọc và có thể tin. Mọi bậc chết thì chuỗi ném, `GradingService` bắt,
 * ghi log, và bài đi tiếp KHÔNG có ý kiến phản biện.
 *
 * Trả `null` khi không có bậc nào: `GradingService` đọc `null` là "tính
 * năng này chưa bật", khác hẳn với "đã chạy và không có gì để nói".
 */
export function selectAdvocateProvider(claude: ClaudeAdvocateProvider): AdvocateProvider | null {
  // Cùng lý do với chuỗi chấm: một bộ test không được tiêu tiền thật.
  if (process.env.NODE_ENV === 'test') {
    return null;
  }

  const tiers: { provider: AdvocateProvider; label: string }[] = [];
  for (let index = 1; index <= MAX_TIERS; index++) {
    const config = readTier(index);
    if (config) {
      tiers.push({
        provider: new OpenAICompatibleAdvocateProvider(config),
        label: config.tier,
      });
    }
  }
  if (process.env.ANTHROPIC_API_KEY?.trim()) {
    tiers.push({ provider: claude, label: `tầng Claude (${claude.name})` });
  }

  if (tiers.length === 0) {
    new Logger('GradingModule').warn(
      'Không có bậc model nào — lượt phản biện (Advocate) sẽ KHÔNG chạy. ' +
        'Bài lệch rubric vẫn được chấm và vẫn chuyển giảng viên, nhưng không ' +
        'có ý kiến thứ hai nào đi kèm.',
    );
    return null;
  }

  return new FallbackAdvocateProvider(tiers);
}

@Module({
  imports: [
    TypeOrmModule.forFeature([
      RubricEntity,
      RubricCriterionEntity,
      RubricApproachEntity,
      GradingResultEntity,
      TeacherReviewEntity,
      SubmissionEntity,
      RequiredDeliverableEntity,
      ClassEntity,
      GradingReferenceEntity,
      GradingAnchorSnapshotEntity,
      ExamMaterialEntity,
      GradingAttemptEntity,
      RubricErrorEntity,
      RubricErrorPriceEntity,
      ErrorRuleSightingEntity,
      TeacherAiAgentEntity,
      ExamSessionEntity,
      GradingPipelineConfigEntity,
      GradingSandboxCaptureEntity,
      GradingSourceSnapshotEntity,
      GradingEvidenceFlagEntity,
      GradingReconcileDecisionEntity,
    ]),
    StorageModule,
    ExamSessionModule,
    // Code Browser bài nộp (module tách riêng - tránh vòng IdeExtensions ↔ Grading).
    SubmissionExtractModule,
    // Sửa điểm sau khi đã công bố phải để lại dấu vết — Security rule 4.
    AdminModule,
    // Chấm điểm chạy trên hàng đợi: một job một bài (CLAUDE.md §7.1.3).
    BullModule.registerQueue({ name: GRADING_QUEUE }),
  ],
  controllers: [
    GradingController,
    RulesController,
    RubricErrorsController,
    TestBundleController,
    ProblemController,
    AuditReviewController,
    RegradeController,
    TeacherAiAgentsController,
    GradingEvidenceController,
  ],
  providers: [
    GradingService,
    TeacherAiAgentsService,
    SandboxCaptureService,
    GradingEvidenceService,
    TestBundleService,
    TestBundleResolveService,
    TestRunService,
    TestRunStore,
    AuditReviewService,
    SubmissionBrowseService,
    // Cầu dao tự chốt (spec 2026-10-21 §5.3): nhãn kiểm mẫu, tắt, bật lại. Phụ thuộc ScoreService; chiều ngược lại
    // đi qua các hàm thuần trong `auto-breaker/breaker-queries.ts`, không qua provider này.
    AutoBreakerService,
    // Gom bài bị gắn cờ theo lỗi để duyệt nhanh (spec 2026-10-21 §5.4). Chỉ đọc.
    ReviewGroupService,
    // Xác nhận hàng loạt một nhóm (§5.4): ghi `system_confirm` và chuyển `teacher_reviewed`, một giao dịch.
    ReviewGroupConfirmService,
    GradingRunService,
    DeliverableLanguageService,
    RegradeService,
    GradingSummaryService,
    GradingReferenceService,
    ProblemService,
    SubmissionTextService,
    DocumentResolver,
    CodeProjectResolver,
    ContentResolverRegistry,
    {
      // Danh sách resolver khai Ở ĐÂY và không ở đâu khác. Thêm nhánh ảnh
      // sau này là thêm một phần tử vào mảng này — không phải sửa GradingService.
      provide: SUBMISSION_CONTENT_RESOLVERS,
      useFactory: (
        doc: DocumentResolver,
        code: CodeProjectResolver,
      ): SubmissionContentResolver[] => [doc, code],
      inject: [DocumentResolver, CodeProjectResolver],
    },
    GradingProcessor,
    RubricService,
    TeacherReviewService,
    BulkReviewService,
    // Chỗ DUY NHẤT ghi `score_computation` (§2.2) — giá, luật, ngoại lệ, chốt đều gọi vào đây.
    ScoreService,
    ErrorRuleService,
    RubricErrorService,
    ProposalService,
    RubricOverviewService,
    PriceService,
    ErrorExceptionService,
    CriterionWaiverService,
    InvestigationContextService,
    // Bậc model + cổng sandbox của đường điều tra — e2e thay provider này bằng model kịch bản.
    { provide: INVESTIGATOR_DEPS, useFactory: () => buildInvestigatorDeps(process.env) },
    InvestigatorDepsLifecycle,
    InvestigatorRunService,
    AnchorService,
    ClaudeGradingProvider,
    KeywordGradingProvider,
    // Token RIÊNG, không đi qua `AI_GRADING_PROVIDER`: Advocate không phải
    // một implementation thay thế của việc chấm theo rubric — nó là một
    // vai KHÁC, hỏi một câu khác. Gộp hai token sẽ biến "chọn model nào"
    // và "có chạy lượt phản biện không" thành một quyết định, trong khi
    // chúng là hai.
    ClaudeAdvocateProvider,
    {
      provide: ADVOCATE_PROVIDER,
      useFactory: selectAdvocateProvider,
      inject: [ClaudeAdvocateProvider],
    },
    {
      provide: AI_GRADING_PROVIDER,
      useFactory: selectGradingProvider,
      inject: [ClaudeGradingProvider, KeywordGradingProvider],
    },
  ],
  exports: [
    GradingService,
    GradingRunService,
    GradingReferenceService,
    RubricService,
    ScoreService,
    TestBundleService,
    // Cho `exam-authoring` (sinh thước): sổ các lượt chạy và cổng sandbox. Chiều ngược lại không tồn tại.
    TestRunStore,
    INVESTIGATOR_DEPS,
  ],
})
export class GradingModule {}
