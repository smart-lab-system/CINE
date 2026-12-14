import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GradingAttemptEntity } from '../grading/entities/grading-attempt.entity';
import { AuditLogEntity } from './entities/audit-log.entity';
import { CostBudgetEntity } from './entities/cost-budget.entity';
import { GradingPipelineConfigEntity } from './entities/grading-pipeline-config.entity';
import { AuditLogService } from './audit-log.service';
import { AuditLogController } from './audit-log.controller';
import { AiAgentsService } from './ai-agents.service';
import { AiAgentsController } from './ai-agents.controller';
import { VilaoClientService } from './vilao/vilao-client.service';

/**
 * CLAUDE.md's module map puts AuditLog here. Only the service is exported —
 * the repository stays private so nothing outside can bypass
 * `recordUserAction` and write an entry with no actor.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      AuditLogEntity,
      CostBudgetEntity,
      GradingPipelineConfigEntity,
      GradingAttemptEntity,
    ]),
  ],
  controllers: [AuditLogController, AiAgentsController],
  providers: [AuditLogService, VilaoClientService, AiAgentsService],
  exports: [AuditLogService, AiAgentsService],
})
export class AdminModule {}
