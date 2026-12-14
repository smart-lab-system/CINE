import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { Roles } from '../../auth/roles.decorator';
import { RolesGuard } from '../../auth/roles.guard';
import {
  CreateTeacherAiAgentDto,
  DryRunTeacherAiAgentDto,
  ListTeacherAiAgentsQueryDto,
  UpdateTeacherAiAgentDto,
} from './teacher-ai-agents.dto';
import { TeacherAiAgentsService } from './teacher-ai-agents.service';

/**
 * CRUD AI Agent chấm bài dành cho Giảng viên (`/teacher/ai-agents`).
 *
 * Agent mặc định hệ thống (`sys-*`) chỉ đọc & cho phép nhân bản; mọi thao tác
 * sửa/xoá chỉ áp dụng cho agent tùy chỉnh thuộc quyền sở hữu của giảng viên gọi API.
 */
@Controller('teacher/ai-agents')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('teacher')
export class TeacherAiAgentsController {
  constructor(private readonly teacherAiAgents: TeacherAiAgentsService) {}

  @Get()
  list(@Query() query: ListTeacherAiAgentsQueryDto, @Req() req: Request) {
    return this.teacherAiAgents.listForTeacher(req.user!.sub, query);
  }

  @Get('meta')
  meta(@Req() req: Request) {
    return this.teacherAiAgents.getMeta(req.user!.sub);
  }

  @Get(':id')
  getOne(@Param('id') id: string, @Req() req: Request) {
    return this.teacherAiAgents.getOneForTeacher(id, req.user!.sub);
  }

  @Post()
  create(@Body() dto: CreateTeacherAiAgentDto, @Req() req: Request) {
    return this.teacherAiAgents.createForTeacher(req.user!.sub, dto);
  }

  @Post('dry-run')
  @HttpCode(200)
  dryRun(@Body() dto: DryRunTeacherAiAgentDto, @Req() req: Request) {
    return this.teacherAiAgents.dryRunForTeacher(req.user!.sub, dto);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateTeacherAiAgentDto,
    @Req() req: Request,
  ) {
    return this.teacherAiAgents.updateForTeacher(id, req.user!.sub, dto);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Req() req: Request) {
    return this.teacherAiAgents.deleteForTeacher(id, req.user!.sub);
  }
}
