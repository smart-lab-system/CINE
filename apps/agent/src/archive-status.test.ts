import { describe, expect, it } from 'vitest';
import {
  fetchSessionItems,
  indexArchiveResults,
  loginTeacher,
  parseSubmissionItems,
  resultKey,
  runArchiveCheck,
  waitForArchiveResults,
  type SubmissionCheckItem,
} from './archive-status';

function item(mssv: string, status: SubmissionCheckItem['archiveCheckStatus']): SubmissionCheckItem {
  return {
    studentMssv: mssv,
    requiredDeliverableId: 'z1',
    archiveCheckStatus: status,
    archiveMissingEntries: status === 'failed' ? ['Main.java'] : null,
    archiveCheckError: null,
  };
}

function fakeClock(): { now: () => number; sleep: (ms: number) => Promise<void>; slept: number[] } {
  let t = 0;
  const slept: number[] = [];
  return {
    now: () => t,
    sleep: async (ms: number) => {
      slept.push(ms);
      t += ms;
    },
    slept,
  };
}

describe('waitForArchiveResults', () => {
  it('returns at once when nothing is pending', async () => {
    const clock = fakeClock();
    const run = await waitForArchiveResults({
      fetchItems: async () => [item('MSSVTEST01', 'passed')],
      timeoutMs: 60_000,
      intervalMs: 2000,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(run).toMatchObject({ enabled: true, timedOut: false, reason: null, waitedMs: 0 });
    expect(clock.slept).toEqual([]);
  });

  it('polls until the pending rows settle', async () => {
    const clock = fakeClock();
    const responses = [
      [item('MSSVTEST01', 'pending'), item('MSSVTEST02', 'pending')],
      [item('MSSVTEST01', 'passed'), item('MSSVTEST02', 'pending')],
      [item('MSSVTEST01', 'passed'), item('MSSVTEST02', 'failed')],
    ];
    let call = 0;
    const run = await waitForArchiveResults({
      fetchItems: async () => responses[Math.min(call++, responses.length - 1)],
      timeoutMs: 60_000,
      intervalMs: 2000,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(run.timedOut).toBe(false);
    expect(run.items[1].archiveCheckStatus).toBe('failed');
    expect(clock.slept).toEqual([2000, 2000]);
  });

  it('stops at the timeout and reports the rows still pending', async () => {
    const clock = fakeClock();
    const run = await waitForArchiveResults({
      fetchItems: async () => [item('MSSVTEST01', 'pending')],
      timeoutMs: 5000,
      intervalMs: 2000,
      now: clock.now,
      sleep: clock.sleep,
    });
    expect(run.timedOut).toBe(true);
    expect(run.reason).toContain('Còn 1 bài');
    expect(run.waitedMs).toBeGreaterThanOrEqual(5000);
  });
});

describe('indexArchiveResults', () => {
  it('keys results by student and deliverable', () => {
    const index = indexArchiveResults([item('MSSVTEST01', 'failed')]);
    expect(index.get(resultKey('MSSVTEST01', 'z1'))).toEqual({
      status: 'failed',
      missingEntries: ['Main.java'],
      error: null,
    });
    expect(index.get(resultKey('MSSVTEST02', 'z1'))).toBeUndefined();
  });
});

describe('parseSubmissionItems', () => {
  it('keeps well-formed rows and drops malformed ones without throwing', () => {
    const items = parseSubmissionItems({
      items: [
        { studentMssv: 'MSSVTEST01', requiredDeliverableId: 'z1', archiveCheckStatus: 'passed' },
        { studentMssv: 'MSSVTEST02', requiredDeliverableId: 'z1', archiveCheckStatus: 'bogus' },
        'not-an-object',
        { requiredDeliverableId: 'z1', archiveCheckStatus: 'passed' },
      ],
    });
    expect(items).toEqual([
      {
        studentMssv: 'MSSVTEST01',
        requiredDeliverableId: 'z1',
        archiveCheckStatus: 'passed',
        archiveMissingEntries: null,
        archiveCheckError: null,
      },
    ]);
  });

  it('throws when the body has no items array', () => {
    expect(() => parseSubmissionItems({ rows: [] })).toThrow('không có mảng items');
  });
});

describe('loginTeacher and fetchSessionItems', () => {
  it('logs in and sends the bearer token on the submissions request', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchFn = (async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      if (String(url).endsWith('/auth/login')) {
        return new Response(JSON.stringify({ accessToken: 'tok-1' }), { status: 200 });
      }
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    }) as typeof fetch;

    const token = await loginTeacher('http://api.test', 'gv@example.com', 'secret', fetchFn);
    expect(token).toBe('tok-1');
    expect(calls[0].init?.method).toBe('POST');

    await fetchSessionItems('http://api.test', token, 'sess-1', fetchFn);
    expect(calls[1].url).toBe('http://api.test/exam-sessions/sess-1/submissions');
    expect((calls[1].init?.headers as Record<string, string>).Authorization).toBe('Bearer tok-1');
  });

  it('reports a wrong password as an error, not a crash', async () => {
    const fetchFn = (async () => new Response('{}', { status: 401 })) as typeof fetch;
    await expect(loginTeacher('http://api.test', 'gv@example.com', 'wrong', fetchFn)).rejects.toThrow('HTTP 401');
  });
});

describe('runArchiveCheck', () => {
  it('explains why nothing was checked when the teacher credentials are missing', async () => {
    const run = await runArchiveCheck({
      backendUrl: 'http://api.test',
      examSessionId: 'sess-1',
      email: undefined,
      password: undefined,
      timeoutMs: 1000,
    });
    expect(run.enabled).toBe(false);
    expect(run.reason).toContain('MOCK_TEACHER_EMAIL');
  });

  it('explains why nothing was checked when no session was joined', async () => {
    const run = await runArchiveCheck({
      backendUrl: 'http://api.test',
      examSessionId: null,
      email: 'gv@example.com',
      password: 'secret',
      timeoutMs: 1000,
    });
    expect(run.enabled).toBe(false);
  });

  it('turns a failed login into a disabled run instead of throwing', async () => {
    const fetchFn = (async () => new Response('{}', { status: 401 })) as typeof fetch;
    const run = await runArchiveCheck(
      {
        backendUrl: 'http://api.test',
        examSessionId: 'sess-1',
        email: 'gv@example.com',
        password: 'wrong',
        timeoutMs: 1000,
      },
      fetchFn,
    );
    expect(run.enabled).toBe(false);
    expect(run.reason).toContain('HTTP 401');
  });
});
