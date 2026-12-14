import { Body, Controller, Get, Param, Patch, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { AiAgentsService } from './ai-agents.service';
import {
  GetAiAgentsOverviewQueryDto,
  ListAiAuditSpendQueryDto,
  UpdateAiAgentDto,
  UpdateAiBudgetDto,
} from './dto/admin-ai-agents.dto';

/**
 * Quản lý AI Agent, đổi model LLM theo tier, cấu hình ngân sách InvestigationBudget
 * và kiểm toán chi tiêu token (Postgres + ViLao AI v2) — chỉ dành cho quản trị viên (`admin`).
 */
@Controller('admin/ai-agents')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class AiAgentsController {
  constructor(private readonly aiAgents: AiAgentsService) {}

  @Get('overview')
  overview(@Query() query: GetAiAgentsOverviewQueryDto) {
    return this.aiAgents.getOverview(query.period ?? '30d', {
      refresh: Boolean(query.refresh),
    });
  }

  @Get('models')
  models() {
    return this.aiAgents.listModels();
  }

  @Patch(':agentId')
  updateAgent(
    @Param('agentId') agentId: string,
    @Body() dto: UpdateAiAgentDto,
    @Req() req: Request,
  ) {
    return this.aiAgents.updateAgent(agentId, dto, req.user!.sub);
  }

  @Put('budget')
  updateBudget(@Body() dto: UpdateAiBudgetDto, @Req() req: Request) {
    return this.aiAgents.updateBudget(dto, req.user!.sub);
  }

  @Get('audit-spend')
  auditSpend(@Query() query: ListAiAuditSpendQueryDto) {
    return this.aiAgents.listAuditSpend(query);
  }
}
