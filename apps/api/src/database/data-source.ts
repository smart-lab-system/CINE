import "dotenv/config";
import { readFileSync } from "node:fs";
import { DataSource, DataSourceOptions } from "typeorm";
import { AccountEntity } from "../identity/entities/account.entity";
import { ClassEntity } from "../course/entities/class.entity";
import { EnrollmentEntity } from "../course/entities/enrollment.entity";
import { ExamSessionEntity } from "../exam-session/entities/exam-session.entity";
import { ExamProblemEntity } from "../exam-session/entities/exam-problem.entity";
import { SessionRosterEntity } from "../exam-session/entities/session-roster.entity";
import { GradingReferenceEntity } from "../grading/entities/grading-reference.entity";
import { GradingAnchorSnapshotEntity } from "../grading/entities/grading-anchor-snapshot.entity";
import { RequiredDeliverableEntity } from "../exam-session/entities/required-deliverable.entity";
import { RequiredDeliverableEntryEntity } from "../exam-session/entities/required-deliverable-entry.entity";
import { ExamMaterialEntity } from "../exam-session/entities/exam-material.entity";
import { AgentConnectionEventEntity } from "../agent-connection/entities/agent-connection-event.entity";
import { SubmissionEntity } from "../submission/entities/submission.entity";
import { RubricEntity } from "../grading/entities/rubric.entity";
import { RubricCriterionEntity } from "../grading/entities/rubric-criterion.entity";
import { RubricApproachEntity } from "../grading/entities/rubric-approach.entity";
import { GradingResultEntity } from "../grading/entities/grading-result.entity";
import { TeacherReviewEntity } from "../grading/entities/teacher-review.entity";
import { GradeExportEntity } from "../grading/entities/grade-export.entity";
import { GradeExportRowEntity } from "../grade-export/entities/grade-export-row.entity";
import { CalibrationRunEntity } from "../calibration/entities/calibration-run.entity";
import { AiUsageEntity } from "../exam-authoring/entities/ai-usage.entity";
import { CourseExamEntity } from "../exam-bank/entities/course-exam.entity";
import { CourseExamQuestionEntity } from "../exam-bank/entities/course-exam-question.entity";
import { AuditLogEntity } from "../admin/entities/audit-log.entity";
import { RubricTemplateEntity } from "../admin/entities/rubric-template.entity";
import { CostBudgetEntity } from "../admin/entities/cost-budget.entity";
import { GradingPipelineConfigEntity } from "../admin/entities/grading-pipeline-config.entity";
import { ErrorRuleEntity } from "../grading/entities/error-rule.entity";
import { ErrorRuleRevisionEntity } from "../grading/entities/error-rule-revision.entity";
import { PriceTableVersionEntity } from "../grading/entities/price-table-version.entity";
import { RulePriceEntity } from "../grading/entities/rule-price.entity";
import { RubricErrorEntity } from "../grading/entities/rubric-error.entity";
import { RubricErrorPriceEntity } from "../grading/entities/rubric-error-price.entity";
import { ErrorRuleSightingEntity } from "../grading/entities/error-rule-sighting.entity";
import { GradingTestBundleEntity } from "../grading/entities/grading-test-bundle.entity";
import { GradingTestCaseEntity } from "../grading/entities/grading-test-case.entity";
import { GradingTestRunEntity } from "../grading/entities/grading-test-run.entity";
import { GradingAttemptEntity } from "../grading/entities/grading-attempt.entity";
import { ScoreComputationEntity } from "../grading/entities/score-computation.entity";
import { CriterionWaiverEntity } from "../grading/entities/criterion-waiver.entity";
import { AuditSampleReviewEntity } from "../grading/entities/audit-sample-review.entity";
import { AcademicYearEntity } from "../master-data/entities/academic-year.entity";
import { SemesterEntity } from "../master-data/entities/semester.entity";
import { CourseEntity } from "../master-data/entities/course.entity";
import { NominalClassEntity } from "../master-data/entities/nominal-class.entity";
import { StudentEntity } from "../master-data/entities/student.entity";
import { RoomEntity } from "../master-data/entities/room.entity";
import { ComputerEntity } from "../master-data/entities/computer.entity";
import { IdeExtensionEntity } from "../ide-extensions/entities/ide-extension.entity";
import { IdeExtensionVersionEntity } from "../ide-extensions/entities/ide-extension-version.entity";
import { IdeExtensionJplagRunEntity } from "../ide-extensions/entities/ide-extension-jplag-run.entity";
import { IdeExtensionPolicyEntity } from "../ide-extensions/entities/ide-extension-policy.entity";
import { IdeExtensionPolicyItemEntity } from "../ide-extensions/entities/ide-extension-policy-item.entity";
import { IdeExtensionScanEntity } from "../ide-extensions/entities/ide-extension-scan.entity";
import { IdeExtensionScanItemEntity } from "../ide-extensions/entities/ide-extension-scan-item.entity";
import { IdeExtensionSessionSummaryEntity } from "../ide-extensions/entities/ide-extension-session-summary.entity";
import { LabMgmtSessionEntity } from "../ide-extensions/entities/lab-mgmt-session.entity";
import { LabMgmtMachineEntity } from "../ide-extensions/entities/lab-mgmt-machine.entity";
import { LabRoomProposalEntity } from "../ide-extensions/entities/lab-room-proposal.entity";
import { LabRoomProposalMachineEntity } from "../ide-extensions/entities/lab-room-proposal-machine.entity";
import { PlaygroundRunEntity } from "../playground/entities/playground-run.entity";
import { TeacherAiAgentEntity } from "../grading/entities/teacher-ai-agent.entity";
import { GradingSandboxCaptureEntity } from "../grading/entities/grading-sandbox-capture.entity";
import { GradingSourceSnapshotEntity } from "../grading/entities/grading-source-snapshot.entity";
import {
  GradingEvidenceFlagEntity,
  GradingReconcileDecisionEntity,
} from "../grading/entities/grading-evidence-flag.entity";

/**
 * TLS for the Postgres connection, decided by env so one build runs
 * against both the local Docker Postgres (no TLS offered at all) and a
 * managed provider (Supabase, which refuses plaintext).
 *
 * Three states out of two variables:
 *   DATABASE_SSL unset / not 'true'         -> no TLS        (local Docker)
 *   DATABASE_SSL=true                       -> TLS, server certificate NOT verified
 *   DATABASE_SSL=true + DATABASE_SSL_CA=... -> TLS, server certificate verified
 *
 * The middle state encrypts the wire but does not authenticate the server,
 * so it cannot detect a man-in-the-middle. It is where Supabase's own
 * connection strings land you, and it is a NAMED tradeoff, not an
 * oversight: closing it needs the CA bundle deployed next to the API
 * (Supabase dashboard -> Settings -> Database -> SSL certificate), which
 * a Vercel/CI build does not have by default. Set DATABASE_SSL_CA the
 * moment that file is deployable.
 *
 * Default is OFF rather than ON: a wrong default here fails at connect
 * time on every existing local setup, and silently weakening TLS is worse
 * than making the remote case declare itself.
 */
type PostgresSslOptions = false | { rejectUnauthorized: boolean; ca?: string };

export function sslOptions(): PostgresSslOptions {
  if (process.env.DATABASE_SSL !== "true") {
    return false;
  }

  const caPath = process.env.DATABASE_SSL_CA;
  if (!caPath) {
    return { rejectUnauthorized: false };
  }

  // Read once at module load, not per connection: an unreadable/missing CA
  // has to stop the process HERE, while the path is still the obvious
  // suspect. Deferred, it resurfaces later as a connection failure that
  // reads exactly like the database being down.
  return { rejectUnauthorized: true, ca: readFileSync(caPath, "utf8") };
}

// Entities are the source of truth for the schema (2026-08-27 decision) —
// each one fully declares its own columns/types/constraints/relations, and
// `pnpm migration:generate` diffs them against the live DB to produce the
// next migration. The generated migration is still hand-augmented for
// anything decorators can't express: trigger functions/triggers,
// audit_log's RANGE partitioning, and CHECK constraints too irregular for
// @Check() — see apps/api/src/database/migrations/sql/0001_initial_schema.sql.
export const dataSourceOptions: DataSourceOptions = {
  type: "postgres",
  url: process.env.DATABASE_URL,
  schema: process.env.DATABASE_SCHEMA ?? "examcollect",
  ssl: sslOptions(),
  // Supabase session-mode pooler (port 5432) rejects clients past its
  // pool_size (15 here). node-pg otherwise keeps up to 10 connections per
  // process, so a second API or a short psql/migration client hits
  // EMAXCONNSESSION. Cap this process and leave room for that extra client.
  extra: { max: 5 },
  entities: [
    AccountEntity,
    ClassEntity,
    EnrollmentEntity,
    ExamSessionEntity,
    SessionRosterEntity,
    RequiredDeliverableEntity,
    RequiredDeliverableEntryEntity,
    ExamMaterialEntity,
    AgentConnectionEventEntity,
    SubmissionEntity,
    RubricEntity,
    RubricCriterionEntity,
    RubricApproachEntity,
    GradingResultEntity,
    GradingReferenceEntity,
    ExamProblemEntity,
    GradingAnchorSnapshotEntity,
    TeacherReviewEntity,
    GradeExportEntity,
    GradeExportRowEntity,
    CalibrationRunEntity,
    AiUsageEntity,
    CourseExamEntity,
    CourseExamQuestionEntity,
    AuditLogEntity,
    RubricTemplateEntity,
    CostBudgetEntity,
    GradingPipelineConfigEntity,
    ErrorRuleEntity,
    ErrorRuleRevisionEntity,
    PriceTableVersionEntity,
    RulePriceEntity,
    RubricErrorEntity,
    RubricErrorPriceEntity,
    ErrorRuleSightingEntity,
    GradingTestBundleEntity,
    GradingTestCaseEntity,
    GradingTestRunEntity,
    GradingAttemptEntity,
    ScoreComputationEntity,
    CriterionWaiverEntity,
    AuditSampleReviewEntity,
    AcademicYearEntity,
    SemesterEntity,
    CourseEntity,
    NominalClassEntity,
    StudentEntity,
    RoomEntity,
    ComputerEntity,
    IdeExtensionEntity,
    IdeExtensionVersionEntity,
    IdeExtensionJplagRunEntity,
    IdeExtensionPolicyEntity,
    IdeExtensionPolicyItemEntity,
    IdeExtensionScanEntity,
    IdeExtensionScanItemEntity,
    IdeExtensionSessionSummaryEntity,
    LabMgmtSessionEntity,
    LabMgmtMachineEntity,
    LabRoomProposalEntity,
    LabRoomProposalMachineEntity,
    PlaygroundRunEntity,
    TeacherAiAgentEntity,
    GradingSandboxCaptureEntity,
    GradingSourceSnapshotEntity,
    GradingEvidenceFlagEntity,
    GradingReconcileDecisionEntity,
  ],
  migrations: [__dirname + "/migrations/*.{js,ts}"],
  // The initial migration's SQL file already wraps itself in BEGIN/COMMIT
  // (hand-augmented after generation with triggers/partitioning). Running
  // TypeORM's own transaction wrapper on top would nest a COMMIT inside
  // TypeORM's transaction and commit it early, so per-migration files own
  // their own transaction boundaries instead.
  migrationsTransactionMode: "none",
  synchronize: false,
  logging: process.env.NODE_ENV === "development",
};

export default new DataSource(dataSourceOptions);
