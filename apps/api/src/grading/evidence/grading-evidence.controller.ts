import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { RolesGuard } from '../../auth/roles.guard';
import { Roles } from '../../auth/roles.decorator';
import { ExamSessionService } from '../../exam-session/exam-session.service';
import { GradingService } from '../grading.service';
import { GradingEvidenceService } from './grading-evidence.service';
import {
  EvidencePlaygroundRunDto,
  ReconcileDecisionDto,
  ToggleEvidenceFlagDto,
} from './grading-evidence.dto';

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
export class GradingEvidenceController {
  constructor(
    private readonly evidence: GradingEvidenceService,
    private readonly examSessions: ExamSessionService,
    private readonly grading: GradingService,
  ) {}

  @Get('exam-sessions/:sessionId/evidence-matrix')
  @Roles('teacher')
  async getSessionMatrix(@Param('sessionId', ParseUUIDPipe) sessionId: string, @Req() req: Request) {
    await this.examSessions.findEntityForOwner(sessionId, req.user!.sub);
    return this.evidence.getSessionEvidenceMatrix(sessionId);
  }

  @Get('exam-sessions/:sessionId/evidence-reconciliation')
  @Roles('teacher')
  async getSessionReconciliation(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Query('excludeFlagged') excludeFlagged: string | undefined,
    @Req() req: Request,
  ) {
    await this.examSessions.findEntityForOwner(sessionId, req.user!.sub);
    return this.evidence.getSessionReconciliation(sessionId, excludeFlagged === 'true');
  }

  @Post('exam-sessions/:sessionId/evidence-flags/toggle')
  @Roles('teacher')
  async toggleFlag(
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Body() dto: ToggleEvidenceFlagDto,
    @Req() req: Request,
  ) {
    await this.examSessions.findEntityForOwner(sessionId, req.user!.sub);
    return this.evidence.toggleCaseFlag(sessionId, req.user!.sub, dto);
  }

  @Post('grading/results/:resultId/reconcile-decision')
  @Roles('teacher')
  async saveReconcileDecision(
    @Param('resultId', ParseUUIDPipe) resultId: string,
    @Body() dto: ReconcileDecisionDto,
    @Req() req: Request,
  ) {
    const result = await this.grading.findResultForOwner(resultId, req.user!.sub);
    const examSessionId = result.submission?.examSessionId;
    return this.evidence.saveReconcileDecision(result.id, examSessionId, req.user!.sub, dto);
  }

  @Get('grading/results/:resultId/evidence')
  @Roles('teacher')
  async getResultEvidence(@Param('resultId', ParseUUIDPipe) resultId: string, @Req() req: Request) {
    await this.grading.findResultForOwner(resultId, req.user!.sub);
    return this.evidence.getResultEvidence(resultId);
  }

  @Get('grading/results/:resultId/source-snapshot')
  @Roles('teacher')
  async getSourceSnapshot(@Param('resultId', ParseUUIDPipe) resultId: string, @Req() req: Request) {
    await this.grading.findResultForOwner(resultId, req.user!.sub);
    return this.evidence.getResultSourceSnapshot(resultId);
  }

  @Post('grading/results/:resultId/playground-run')
  @Roles('teacher')
  @Throttle({ default: { ttl: 60_000, limit: 15 } })
  async runPlayground(
    @Param('resultId', ParseUUIDPipe) resultId: string,
    @Body() dto: EvidencePlaygroundRunDto,
    @Req() req: Request,
  ) {
    await this.grading.findResultForOwner(resultId, req.user!.sub);
    return this.evidence.runPlayground(resultId, dto);
  }

  @Get('grading/captures/:captureId/image')
  @Roles('teacher')
  async getCaptureImage(
    @Param('captureId', ParseUUIDPipe) captureId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const { capture, integrityValid, pngBuffer } = await this.evidence.getCaptureForTeacher(captureId);
    await this.grading.findResultForOwner(capture.gradingResultId, req.user!.sub);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.setHeader('X-Capture-Integrity', integrityValid ? 'verified' : 'tampered');
    res.setHeader('X-Capture-Seal-Id', capture.sealId);
    res.send(pngBuffer);
  }

  @Get('grading/captures/:captureId/transcript')
  @Roles('teacher')
  async getCaptureTranscript(@Param('captureId', ParseUUIDPipe) captureId: string, @Req() req: Request) {
    const { capture, integrityValid } = await this.evidence.getCaptureForTeacher(captureId);
    await this.grading.findResultForOwner(capture.gradingResultId, req.user!.sub);
    return {
      id: capture.id,
      caseName: capture.caseName,
      sealId: capture.sealId,
      workerNode: capture.workerNode,
      capturedAt: capture.capturedAt.toISOString(),
      integrityValid,
      integritySha256: capture.integritySha256,
      transcript: capture.consoleTranscript,
    };
  }
}
