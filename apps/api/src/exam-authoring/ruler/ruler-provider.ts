import { HttpException } from '@nestjs/common';
import { AuthoringUsage } from '../ai-provider/exam-authoring-provider';
import { RulerProposal } from './ruler-core';
import type { RubricGroupIntent } from '../../grading/rules/rubric-group-intents';
import { CheckerLanguage, RulerLanguage } from './ruler-prompt';

/**
 * Seam của model đề xuất THƯỚC (đáp án + ca test) từ một đề cố định. Tách khỏi `ExamAuthoringProvider`: soạn đề
 * sinh ra CẢ đề, còn đây nhận đề sẵn có và không bao giờ sinh lại nó; hai việc khác nhau, và dùng chung interface buộc
 * mọi bản giả của soạn đề phải khai thêm một method không liên quan.
 */
export interface RulerRequest {
  /** Đề của câu, đã trích thành văn bản. */
  statement: string;
  language: RulerLanguage;
  /** Có thì là mã đáp án của giảng viên: model chỉ đề xuất ca, không viết đáp án. */
  teacherAnswer?: string;
  /** Nhóm test của các luật máy trong rubric của câu; vắng khi không có, và khi đó prompt không đổi. */
  rubricGroups?: RubricGroupIntent[];
}

export interface RulerOutcome {
  proposal: RulerProposal;
  usage: AuthoringUsage;
  /** Phiên bản khuôn prompt, ghi cùng lượt sinh. */
  promptVersion: string;
}

/**
 * Lượt KIỂM độc lập (đợt 2): chỉ đề và ngôn ngữ. Không có đáp án chính, đáp án giảng viên, ca hay nhóm theo rubric: model kiểm
 * không được thấy gì có thể làm nó lặp lại sai lầm của đáp án chính.
 */
export interface RulerCheckRequest {
  statement: string;
  language: CheckerLanguage;
}

export interface RulerCheckOutcome {
  /** Mã nguồn đáp án kiểm (brute-force). KHÔNG BAO GIỜ là nguồn của `expected_output`: chỉ để đối chiếu. */
  checkAnswer: string;
  usage: AuthoringUsage;
  promptVersion: string;
}

export interface RulerProvider {
  readonly name: string;
  propose(request: RulerRequest): Promise<RulerOutcome>;
  proposeChecker(request: RulerCheckRequest): Promise<RulerCheckOutcome>;
}

export const RULER_PROVIDER = Symbol('RULER_PROVIDER');

/**
 * Lỗi của provider KÈM token đã tiêu. Một lượt hỏng SAU khi có response (từ chối, hết trần, JSON hỏng) vẫn tốn tiền
 * thật, nên người gọi phải ghi usage trước khi trả lỗi; lỗi TRƯỚC khi có response thì `usage` là null.
 */
export class RulerProviderFailure extends Error {
  constructor(
    readonly httpError: HttpException,
    readonly usage: AuthoringUsage | null,
  ) {
    super(httpError.message);
    this.name = 'RulerProviderFailure';
  }
}
