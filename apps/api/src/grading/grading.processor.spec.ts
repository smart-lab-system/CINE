import { Job, UnrecoverableError } from 'bullmq';
import { noTierAvailableError } from './ai-provider/provider-failure';
import { GradingProcessor } from './grading.processor';
import { GradingService } from './grading.service';
import { GradeSubmissionJob, GRADE_JOB_TIMEOUT_MS } from './grading.queue';

/**
 * Processor chỉ có ba việc, và cả ba đều là thứ hỏng âm thầm nếu sai:
 * uỷ quyền cho service, phân loại lỗi trước khi để BullMQ retry, và
 * không để một lời gọi treo giữ slot mãi.
 */
describe('GradingProcessor', () => {
  const gradeOneById = jest.fn();
  const markUngradable = jest.fn();
  let processor: GradingProcessor;

  function jobFor(overrides: Partial<GradeSubmissionJob> = {}): Job<GradeSubmissionJob> {
    return {
      data: {
        submissionId: 's1',
        requiredFilename: 'Cau1.docx',
        rubricId: 'r1',
        teacherId: 't1',
        ...overrides,
      },
    } as unknown as Job<GradeSubmissionJob>;
  }

  beforeEach(() => {
    gradeOneById.mockReset();
    gradeOneById.mockResolvedValue(undefined);
    markUngradable.mockReset();
    markUngradable.mockResolvedValue(undefined);
    processor = new GradingProcessor({ gradeOneById, markUngradable } as unknown as GradingService);
  });

  it('uỷ quyền một job cho GradingService.gradeOneById', async () => {
    await processor.process(jobFor());

    expect(gradeOneById).toHaveBeenCalledWith({
      submissionId: 's1',
      requiredFilename: 'Cau1.docx',
      rubricId: 'r1',
      teacherId: 't1',
    });
  });

  it('để lỗi TẠM THỜI thoát ra để BullMQ retry', async () => {
    // Bắt và log ở đây là cách im lặng biến một bài chưa chấm thành một
    // bài "đã xong".
    gradeOneById.mockRejectedValue(new Error('model timeout'));

    await expect(processor.process(jobFor())).rejects.toThrow('model timeout');
  });

  it('rate limit (429) vẫn retry được — nó tự hết', async () => {
    gradeOneById.mockRejectedValue(Object.assign(new Error('rate limited'), { status: 429 }));

    const caught = await processor.process(jobFor()).catch((error: unknown) => error);

    expect(caught).toBeInstanceOf(Error);
    expect(caught).not.toBeInstanceOf(UnrecoverableError);
  });

  it('5xx vẫn retry được', async () => {
    gradeOneById.mockRejectedValue(Object.assign(new Error('upstream down'), { status: 503 }));

    const caught = await processor.process(jobFor()).catch((error: unknown) => error);

    expect(caught).not.toBeInstanceOf(UnrecoverableError);
  });

  it('400 KHÔNG retry — sai cấu hình thì thử lại vẫn sai', async () => {
    // Đây là ca đắt nhất nếu bỏ sót: deploy nhầm một model id thì 40 bài
    // × 3 lần = 120 lời gọi chắc chắn thất bại, mỗi lần chiếm một slot,
    // trước khi có ai kịp biết.
    gradeOneById.mockRejectedValue(
      Object.assign(new Error('invalid model id'), { status: 400 }),
    );

    await expect(processor.process(jobFor())).rejects.toBeInstanceOf(UnrecoverableError);
  });

  it('hết bậc cho bài QS (noTierAvailableError) → KHÔNG retry, và lý do đi nguyên văn, không bị cắt thành câu chung', async () => {
    // Không có `status` nên `describeError` giữ nguyên message: đó là chữ giảng viên sẽ đọc ở
    // `ungradable_reason`. Có `status` thì nó thành "HTTP 4xx … (nội dung lỗi bị cắt)".
    const message = 'mọi bậc model đều trả output không dùng được và sàn không chọn được cách giải của rubric QS — bài cần giảng viên chấm tay';
    gradeOneById.mockRejectedValue(noTierAvailableError(message));

    const caught = (await processor.process(jobFor()).catch((e: unknown) => e)) as Error;

    expect(caught).toBeInstanceOf(UnrecoverableError);
    expect(caught.message).toBe(message);
  });

  describe('onFailed với lỗi hết bậc của bài QS', () => {
    const message = 'mọi bậc model đều không dùng được và sàn không chọn được cách giải của rubric QS — bài cần giảng viên chấm tay';
    const failedJob = (attemptsMade: number) =>
      ({ id: 'j1', attemptsMade, opts: { attempts: 3 }, data: { submissionId: 's1' } }) as unknown as Job<GradeSubmissionJob>;

    it('lỗi không-thử-lại (UnrecoverableError) → markUngradable ngay với đúng message, dù còn lượt', async () => {
      await processor.onFailed(failedJob(1), new UnrecoverableError(message));

      expect(markUngradable).toHaveBeenCalledWith('s1', message);
    });

    it('lỗi chưa có cờ (không bậc nào được gọi) còn lượt thử → CHƯA markUngradable; hết lượt thì có, với cùng message', async () => {
      await processor.onFailed(failedJob(1), noTierAvailableError(message, false));
      expect(markUngradable).not.toHaveBeenCalled();

      await processor.onFailed(failedJob(3), noTierAvailableError(message, false));
      expect(markUngradable).toHaveBeenCalledWith('s1', message);
    });
  });

  it('lỗi hết bậc CHƯA có cờ (không bậc nào được gọi) → process() ném lại nguyên lỗi để BullMQ thử lại', async () => {
    gradeOneById.mockRejectedValue(noTierAvailableError('các bậc model đang nghỉ …', false));

    const caught = await processor.process(jobFor()).catch((e: unknown) => e);

    expect(caught).not.toBeInstanceOf(UnrecoverableError);
    expect(caught).toMatchObject({ name: 'NoTierAvailableError' });
  });

  it('KHÔNG đưa văn bản lỗi của API vào chỗ nào đọc được', async () => {
    // Ca rò rỉ thật sắp tới ở Task 5: `Anthropic.APIError.message` ở một
    // số shape 400 được dựng từ body server trả về — mà body đó là
    // request của CHÍNH TA, tức chứa lại bài làm của sinh viên. Nhánh
    // catch này đứng ở tầng đã cầm dữ liệu đó, nên nó không được in
    // nguyên văn lời của tầng dưới.
    //
    // `failedReason` của `UnrecoverableError` nằm trong Redis và hiện ra
    // ở mọi bảng quản trị hàng đợi — nên nó là đích cần kiểm, không phải
    // chỉ dòng log.
    const essay = 'Thuật toán sắp xếp nổi bọt hoạt động bằng cách MSSV 2011060123';
    gradeOneById.mockRejectedValue(
      Object.assign(new Error(`400 invalid_request_error: {"content":"${essay}"}`), {
        status: 400,
        type: 'invalid_request_error',
      }),
    );

    const caught = (await processor.process(jobFor()).catch((e: unknown) => e)) as Error;

    expect(caught).toBeInstanceOf(UnrecoverableError);
    expect(caught.message).not.toContain(essay);
    // Chốt chặn CẤU TRÚC, không chỉ chốt một chuỗi. Shape lỗi của SDK sẽ
    // đổi, và lần đổi sau có thể mang bài làm vào qua `headers` hay
    // `request` thay vì `message`. Khẳng định "không có JSON nào ở đây"
    // sống sót qua những lần đổi ấy; khẳng định "không chứa đúng câu
    // essay này" thì không.
    expect(caught.message).not.toMatch(/[{}]/);
    // Vẫn phải đủ để đi sửa: hai thứ đó nói được đi đọc chỗ nào.
    expect(caught.message).toContain('400');
    expect(caught.message).toContain('invalid_request_error');
  });

  it('lỗi RETRY ĐƯỢC cũng phải sạch — nó vẫn bị ghi vào Redis', async () => {
    // bullmq 6.3.4 `Job.moveToFailed` gán `failedReason = err.message`
    // TRƯỚC khi hỏi `shouldRetry`, rồi truyền nó vào `moveToDelayed`.
    // Nên một lần thử hỏng ở giữa chừng cũng ghi message thô vào Redis,
    // và `removeOnFail: false` giữ nó ở đó.
    const essay = 'Cây nhị phân tìm kiếm của em MSSV 2011060456';
    gradeOneById.mockRejectedValue(
      Object.assign(new Error(`503 overloaded: {"content":"${essay}"}`), {
        status: 503,
        type: 'overloaded_error',
      }),
    );

    const caught = (await processor.process(jobFor()).catch((e: unknown) => e)) as Error & {
      status?: number;
    };

    expect(caught.message).not.toContain(essay);
    expect(caught.message).toContain('503');
    // `status` phải sống sót: nó là thứ `isPermanentFailure` đọc, và
    // che message không được phép biến một 503 thành một lỗi vô danh.
    expect(caught.status).toBe(503);
    expect(caught).not.toBeInstanceOf(UnrecoverableError);
  });

  it('GIỮ NGUYÊN message của lỗi do chính repo này dựng', async () => {
    // Lỗi không có `status` là lỗi của ta — timeout, file quá lớn, lỗi
    // lập trình. Message của chúng đã an toàn và là thứ duy nhất có ích;
    // cắt luôn cả nhóm này sẽ làm mọi sự cố nội bộ trở nên mù.
    gradeOneById.mockRejectedValue(new Error('file vượt 200k ký tự'));

    const caught = (await processor.process(jobFor()).catch((e: unknown) => e)) as Error;

    expect(caught.message).toContain('file vượt 200k ký tự');
  });

  it('404 KHÔNG retry', async () => {
    gradeOneById.mockRejectedValue(Object.assign(new Error('not found'), { status: 404 }));

    await expect(processor.process(jobFor())).rejects.toBeInstanceOf(UnrecoverableError);
  });

  it('408 VẪN retry — timeout là thứ tự hết, khác hẳn 4xx còn lại', async () => {
    gradeOneById.mockRejectedValue(Object.assign(new Error('request timeout'), { status: 408 }));

    const caught = await processor.process(jobFor()).catch((error: unknown) => error);

    expect(caught).not.toBeInstanceOf(UnrecoverableError);
  });

  it('bỏ một lời gọi treo thay vì giữ slot vô hạn', async () => {
    // BullMQ 6 không có `timeout` ở cấp job (đã kiểm base-job-options),
    // nên trần này do processor tự dựng. Không có nó, với concurrency 5
    // thì 5 bài treo là dừng cả hàng đợi và không gì tự gỡ ra.
    jest.useFakeTimers();
    try {
      gradeOneById.mockReturnValue(new Promise(() => {}));

      const running = processor.process(jobFor());
      // Bám HẰNG SỐ, không bám con số: trần này đọc từ env và đã đổi một
      // lần (120s → 240s, sau khi đo lượt phản biện mất 61s). Một test ghi
      // cứng con số sẽ đỏ vì cấu hình đổi chứ không vì hành vi sai.
      const assertion = expect(running).rejects.toThrow(
        new RegExp(`quá ${GRADE_JOB_TIMEOUT_MS}ms`),
      );
      await jest.advanceTimersByTimeAsync(GRADE_JOB_TIMEOUT_MS + 1);
      await assertion;
    } finally {
      jest.useRealTimers();
    }
  });

  it('không để timer treo lại sau một bài chấm nhanh', async () => {
    // Quên `clearTimeout` thì mỗi bài giữ event loop sống thêm hai phút,
    // và `app.close()` trong e2e treo vì đúng lý do đó.
    jest.useFakeTimers();
    try {
      await processor.process(jobFor());

      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });
});
