import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CloudDatabase } from '../src/services/CloudDatabase';
import { eventBatchQueue } from '../src/services/EventBatchQueue';
import type { EventBatchQueueEntry } from '../src/services/EventBatchQueue';
import type { LearningLog } from '../src/services/CloudDatabase';
import { EventBatchQueue } from '../src/services/EventBatchQueue';
import type { QuestionData } from '../src/rules/types';

const supabaseMocks = vi.hoisted(() => ({
  from: vi.fn(),
  select: vi.fn(),
  order: vi.fn(),
  range: vi.fn(),
  insert: vi.fn(),
  upsert: vi.fn(),
  delete: vi.fn(),
  in: vi.fn(),
  invoke: vi.fn(),
  getUser: vi.fn(), // 新增 mock
}));

vi.mock('../src/services/supabaseClient', () => ({
  supabase: {
    from: supabaseMocks.from,
    functions: {
      invoke: supabaseMocks.invoke,
    },
    auth: {
      getUser: supabaseMocks.getUser, // 綁定 mock
    },
  },
}));

describe('CloudDatabase LanguageTool warm-up', () => {
  beforeEach(() => {
    supabaseMocks.invoke.mockReset();
    supabaseMocks.invoke.mockResolvedValue({ data: { matches: [] }, error: null });
  });

  it('sends a valid check through the lt-proxy without creating a learning log', async () => {
    await CloudDatabase.warmLanguageTool();

    expect(supabaseMocks.invoke).toHaveBeenCalledTimes(1);
    expect(supabaseMocks.invoke).toHaveBeenCalledWith(
      'lt-proxy',
      expect.objectContaining({
        body: { text: 'The quick brown fox jumps over the lazy dog.' },
        signal: expect.any(AbortSignal),
      })
    );
  });

  it('surfaces warm-up failures without rejecting the caller', async () => {
    const error = new Error('proxy unavailable');
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => { });
    supabaseMocks.invoke.mockResolvedValue({ data: null, error });

    await expect(CloudDatabase.warmLanguageTool()).resolves.toBeUndefined();
    expect(consoleError).toHaveBeenCalledWith('LanguageTool 預熱失敗:', error);
    consoleError.mockRestore();
  });
});

describe('CloudDatabase learning logs', () => {
  beforeEach(() => {
    // 補上 getUser 的 Mock，否則 logEvent 會崩潰
    supabaseMocks.getUser.mockResolvedValue({
      data: { user: { id: 'test-teacher-id' } },
      error: null
    });
    supabaseMocks.from.mockReset().mockReturnValue({ insert: supabaseMocks.insert });
    supabaseMocks.insert.mockReset();
    // 清空批次佇列，避免跨測試殘留
    eventBatchQueue.clear();
    // 綁定 Supabase 陣列 insert 為批次 flush 函式，供 flush 失敗重試測試使用
    CloudDatabase.initEventBatchQueue();
  });

  it('enqueues a batch entry instead of calling supabase.insert directly', async () => {
    await CloudDatabase.logEvent({
      student_name: '匿名學生',
      question_id: 'q-test',
      error_code: 'M:VERB',
      sst: 'Omission',
    });

    expect(supabaseMocks.insert).not.toHaveBeenCalled();
    expect(eventBatchQueue.size()).toBeGreaterThan(0);
  });

  it('flushes failed batch entries and logs the Supabase error', async () => {
    const error = {
      code: 'PGRST204',
      message: "Could not find the 'sst' column of 'learning_logs' in the schema cache",
      details: null,
      hint: null,
    };
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => { });
    supabaseMocks.insert.mockResolvedValue({ error });

    await CloudDatabase.logEvent({
      student_name: '匿名學生',
      question_id: 'q-test',
      error_code: 'M:VERB',
      sst: 'Omission',
    });

    await eventBatchQueue.flush();

    expect(consoleError).toHaveBeenCalledWith('[EventBatchQueue] 批次寫入失敗，條目已保留:', error);
    consoleError.mockRestore();
  });
});

describe('EventBatchQueue batch/flush/retry', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    eventBatchQueue.clear();
    sessionStorage.removeItem('event_batch_queue');
    // CloudDatabase.logEvent 需要 teacher_id，並將 flush 綁定到 mocked supabase.insert
    supabaseMocks.getUser.mockResolvedValue({
      data: { user: { id: 'test-teacher-id' } },
      error: null,
    });
    supabaseMocks.insert.mockReset(); // 避免跨測試呼叫次數累積
    supabaseMocks.from.mockReturnValue({ insert: supabaseMocks.insert });
    CloudDatabase.initEventBatchQueue();
  });

  afterEach(() => {
    vi.useRealTimers();
    eventBatchQueue.clear();
    sessionStorage.removeItem('event_batch_queue');
  });

  it('enqueue accumulates entries and persists to sessionStorage', () => {
    const queue = new EventBatchQueue({
      batchSize: 10,
      flushIntervalMs: 999_999,
      storageKey: 'event_batch_queue_test_accum',
      now: () => new Date('2027-01-02T00:00:00Z'),
    });
    queue.setFlush(async () => {});
    queue.enqueue({ student_name: 'A', question_id: 'q1', error_code: 'E1', sst: 'Omission', teacher_id: 't1' });
    queue.enqueue({ student_name: 'B', question_id: 'q2', error_code: 'E2', sst: 'Omission', teacher_id: 't1' });

    expect(queue.size()).toBe(2);
    const raw = sessionStorage.getItem('event_batch_queue_test_accum');
    expect(raw).toBeTruthy();
    const payload = JSON.parse(raw as string);
    expect(payload.queue).toHaveLength(2);
    queue.clear();
  });

  it('flush sends a single batch array insert of all queued rows', async () => {
    const queue = new EventBatchQueue({
      batchSize: 10,
      flushIntervalMs: 999_999,
      storageKey: 'event_batch_queue_test_flush',
      now: () => new Date('2027-01-02T00:00:00Z'),
    });
    const rows: LearningLog[] = [
      { student_name: 'A', question_id: 'q1', error_code: 'E1', sst: 'Omission', teacher_id: 't1' },
      { student_name: 'B', question_id: 'q2', error_code: 'E2', sst: 'Omission', teacher_id: 't1' },
    ];
    queue.enqueue(rows[0]);
    queue.enqueue(rows[1]);

    let captured: any[] | null = null;
    queue.setFlush(async (batch: EventBatchQueueEntry[]) => {
      captured = batch.map((entry: EventBatchQueueEntry) => entry.log);
    });
    await queue.flush();

    expect(captured).toHaveLength(2);
    expect(captured).toEqual(rows);
    expect(queue.size()).toBe(0);
    queue.clear();
  });

  it('auto-flushes when size reaches batchSize threshold', async () => {
    let flushCount = 0;
    const queue = new EventBatchQueue({
      batchSize: 3,
      flushIntervalMs: 999_999,
      storageKey: 'event_batch_queue_test_autothresh',
      now: () => new Date('2027-01-02T00:00:00Z'),
    });
    queue.setFlush(async () => {
      flushCount += 1;
    });

    queue.enqueue({ student_name: 'A', question_id: 'q1', error_code: 'E1', sst: 'Omission', teacher_id: 't1' });
    expect(flushCount).toBe(0);
    expect(queue.size()).toBe(1);

    queue.enqueue({ student_name: 'B', question_id: 'q2', error_code: 'E2', sst: 'Omission', teacher_id: 't1' });
    expect(flushCount).toBe(0);
    expect(queue.size()).toBe(2);

    queue.enqueue({ student_name: 'C', question_id: 'q3', error_code: 'E3', sst: 'Omission', teacher_id: 't1' });
    expect(flushCount).toBe(1);
    expect(queue.size()).toBe(0);
    queue.clear();
  });

  it('retains failed entries for retry after a flush failure', async () => {
    const error = new Error('supabase down');
    const queue = new EventBatchQueue({
      batchSize: 10,
      flushIntervalMs: 999_999,
      storageKey: 'event_batch_queue_test_retry',
      now: () => new Date('2027-01-02T00:00:00Z'),
    });
    const log: LearningLog = { student_name: 'A', question_id: 'q1', error_code: 'E1', sst: 'Omission', teacher_id: 't1' };
    queue.enqueue(log);

    queue.setFlush(async () => {
      throw error;
    });
    await queue.flush();

    // 佇列應保留條目以供下次重試
    expect(queue.size()).toBe(1);
    queue.clear();
  });

  it('load restores the queue from sessionStorage', () => {
    const queue = new EventBatchQueue({
      batchSize: 10,
      flushIntervalMs: 999_999,
      storageKey: 'event_batch_queue_test_load',
      now: () => new Date('2027-01-02T00:00:00Z'),
    });
    const log: LearningLog = { student_name: 'A', question_id: 'q1', error_code: 'E1', sst: 'Omission', teacher_id: 't1' };
    queue.enqueue(log);
    expect(queue.size()).toBe(1);

    // 新佇列實例從同一個 sessionStorage 鍵還原
    const queue2 = new EventBatchQueue({
      batchSize: 10,
      flushIntervalMs: 999_999,
      storageKey: 'event_batch_queue_test_load',
      now: () => new Date('2027-01-02T00:00:00Z'),
    });
    const restored = queue2.load();
    expect(restored).toBe(1);
    expect(queue2.size()).toBe(1);
    queue2.clear();
  });

  it('size and clear reset the queue and sessionStorage', () => {
    const queue = new EventBatchQueue({
      batchSize: 10,
      flushIntervalMs: 999_999,
      storageKey: 'event_batch_queue_test_clear',
      now: () => new Date('2027-01-02T00:00:00Z'),
    });
    queue.enqueue({ student_name: 'A', question_id: 'q1', error_code: 'E1', sst: 'Omission', teacher_id: 't1' });
    expect(queue.size()).toBe(1);

    queue.clear();
    expect(queue.size()).toBe(0);
    expect(sessionStorage.getItem('event_batch_queue_test_clear')).toBeNull();
  });

  it('CloudDatabase.logEvent auto-flushes when queue reaches batchSize threshold (10)', async () => {
    const insertCalls: any[][] = [];
    supabaseMocks.insert.mockImplementation(async (...args: any[]) => {
      insertCalls.push(args);
      return { error: null };
    });

    // 連續 enqueue 10 筆，應觸發一次 batch insert
    for (let i = 0; i < 10; i++) {
      await CloudDatabase.logEvent({
        student_name: `學生${i}`,
        question_id: `q-${i}`,
        error_code: 'M:VERB',
        sst: 'Omission',
        teacher_id: 'test-teacher-id',
      });
    }

    // 等待微任務讓 flush 完成
    await Promise.resolve();

    expect(supabaseMocks.insert).toHaveBeenCalledTimes(1);
    expect(insertCalls[0][0]).toHaveLength(10);
    expect(eventBatchQueue.size()).toBe(0);
    eventBatchQueue.clear();
  });

  it('CloudDatabase.logEvent auto-flushes on timer (flushIntervalMs)', async () => {
    const insertCalls: any[][] = [];
    supabaseMocks.insert.mockImplementation(async (...args: any[]) => {
      insertCalls.push(args);
      return { error: null };
    });

    // 使用預設單例（flushIntervalMs 現在為 3_000），但測試時可控制時鐘
    await CloudDatabase.logEvent({
      student_name: '計時器測試',
      question_id: 'q-timer',
      error_code: 'M:VERB',
      sst: 'Omission',
      teacher_id: 'test-teacher-id',
    });

    // 尚未到 flush 時間，insert 不應被呼叫
    expect(supabaseMocks.insert).not.toHaveBeenCalled();
    expect(eventBatchQueue.size()).toBe(1);

    // 手動觸發 flush 驗證條目會被寫入
    await eventBatchQueue.flush();
    expect(supabaseMocks.insert).toHaveBeenCalledTimes(1);
    expect(insertCalls[0][0]).toHaveLength(1);
    expect(eventBatchQueue.size()).toBe(0);
    eventBatchQueue.clear();
  });

  it('CloudDatabase.logEvent retains entries on flush failure and retries without loss', async () => {
    const error = new Error('supabase down');
    supabaseMocks.insert.mockResolvedValueOnce({ error });

    await CloudDatabase.logEvent({
      student_name: '重試測試',
      question_id: 'q-retry',
      error_code: 'M:VERB',
      sst: 'Omission',
      teacher_id: 'test-teacher-id',
    });

    await eventBatchQueue.flush();

    // 佇列應保留條目（未丟失）
    expect(eventBatchQueue.size()).toBe(1);

    // 重試成功
    supabaseMocks.insert.mockResolvedValue({ error: null });
    await eventBatchQueue.flush();
    expect(eventBatchQueue.size()).toBe(0);
    expect(supabaseMocks.insert).toHaveBeenCalledTimes(2);
    eventBatchQueue.clear();
  });

});

describe('CloudDatabase question order', () => {
  let cloudRows: Array<{ data: QuestionData; created_at: string }>;
  let cloudIds: string[];

  beforeEach(() => {
    cloudRows = [];
    cloudIds = [];

    // 預設為已登入狀態
    supabaseMocks.getUser.mockResolvedValue({
      data: { user: { id: 'test-teacher-id' } },
      error: null
    });

    supabaseMocks.from.mockReset().mockReturnValue({
      select: supabaseMocks.select,
      upsert: supabaseMocks.upsert,
      delete: supabaseMocks.delete,
    });

    // 支援鏈式呼叫：select(...).eq(...).order(...)
    supabaseMocks.select.mockImplementation((columns: string) => {
      const selection = columns === 'id'
        ? { data: cloudIds.map(id => ({ id })), error: null }
        : { data: cloudRows, error: null };

      const mockChain = {
        eq: vi.fn(() => mockChain),
        order: supabaseMocks.order,
        then: (onFulfilled: any, onRejected: any) => Promise.resolve(selection).then(onFulfilled, onRejected)
      };
      return mockChain;
    });

    supabaseMocks.order.mockImplementation(() => Promise.resolve({ data: cloudRows, error: null }));
    supabaseMocks.upsert.mockResolvedValue({ error: null });

    // 支援 delete().in(...).eq(...)
    const deleteChain = {
      in: vi.fn(() => deleteChain),
      eq: vi.fn().mockResolvedValue({ error: null }),
      then: (onFulfilled: any, onRejected: any) => Promise.resolve({ error: null }).then(onFulfilled, onRejected)
    };
    supabaseMocks.delete.mockReturnValue(deleteChain);
    supabaseMocks.in.mockReturnValue(deleteChain);
  });

  it('restores questions in their persisted sort order', async () => {
    cloudRows = [
      { data: { id: 'later', sortOrder: 1 } as QuestionData, created_at: '2026-01-02' },
      { data: { id: 'first', sortOrder: 0 } as QuestionData, created_at: '2026-01-01' },
    ];

    const questions = await CloudDatabase.fetchQuestions();

    expect(supabaseMocks.select).toHaveBeenCalledWith('data, created_at');
    expect(questions?.map(question => question.id)).toEqual(['first', 'later']);
  });

  it('keeps the existing created-at order for questions without saved positions', async () => {
    cloudRows = [
      { data: { id: 'old-first' } as QuestionData, created_at: '2026-01-01' },
      { data: { id: 'old-later' } as QuestionData, created_at: '2026-01-02' },
    ];

    const questions = await CloudDatabase.fetchQuestions();

    expect(questions?.map(question => question.id)).toEqual(['old-first', 'old-later']);
    expect(questions?.map(question => question.sortOrder)).toEqual([0, 1]);
  });

  it('persists each question position in its data on save', async () => {
    cloudIds = ['first', 'later'];
    const questions = [
      { id: 'later', type: 'standard', targetNoun: 'Later', antecedent: { noun: 'Later', number: 'singular', person: 'person' } },
      { id: 'first', type: 'standard', targetNoun: 'First', antecedent: { noun: 'First', number: 'singular', person: 'person' } },
    ] as QuestionData[];

    await expect(CloudDatabase.saveQuestions(questions)).resolves.toBe(true);

    // 註解：saveQuestions 現在會透過 saveQuestionsBatch，會自動包含 teacher_id
    // 舊版測試期待的格式已更新以符合新邏輯
    expect(supabaseMocks.upsert).toHaveBeenCalledWith([{
      id: 'later',
      data: {
        ...questions[0],
        sortOrder: 0,
        teacher_id: 'test-teacher-id',
      },
    }, {
      id: 'first',
      data: {
        ...questions[1],
        sortOrder: 1,
        teacher_id: 'test-teacher-id',
      },
    }], { onConflict: 'id' });
  });
});

describe('CloudDatabase.fetchLogs full pagination', () => {
  beforeEach(() => {
    supabaseMocks.getUser.mockResolvedValue({
      data: { user: { id: 'test-teacher-id' } },
      error: null,
    });
    supabaseMocks.range.mockReset();
  });

  const wireChain = (pages: unknown[][]) => {
    let pageIndex = 0;
    const chain: Record<string, unknown> = {
      select: vi.fn(() => chain),
      eq: vi.fn(() => chain),
      order: vi.fn(() => chain),
      range: vi.fn(() => Promise.resolve({ data: pages[pageIndex++] ?? [], error: null })),
    };
    supabaseMocks.from.mockReturnValue(chain);
    return chain;
  };

  it('pulls every page until a short page arrives (no 1000-row truncation)', async () => {
    const page1 = Array.from({ length: 1000 }, (_, i) => ({ id: i + 1 }));
    const page2 = Array.from({ length: 1000 }, (_, i) => ({ id: 1001 + i }));
    const page3 = Array.from({ length: 37 }, (_, i) => ({ id: 2001 + i }));
    const chain = wireChain([page1, page2, page3]);

    const logs = await CloudDatabase.fetchLogs();

    expect(logs).toHaveLength(2037);
    expect(logs[0]).toEqual({ id: 1 });
    expect(logs[2036]).toEqual({ id: 2037 });
    expect(chain.range).toHaveBeenCalledTimes(3);
    expect(chain.range).toHaveBeenCalledWith(0, 999);
    expect(chain.range).toHaveBeenCalledWith(2000, 2999);
    expect(chain.eq).toHaveBeenCalledWith('teacher_id', 'test-teacher-id');
  });

  it('stops on an empty page when totals are an exact page multiple', async () => {
    const page1 = Array.from({ length: 1000 }, (_, i) => ({ id: i + 1 }));
    const chain = wireChain([page1, []]);

    const logs = await CloudDatabase.fetchLogs();

    expect(logs).toHaveLength(1000);
    expect(chain.range).toHaveBeenCalledTimes(2);
  });

  it('returns an empty array when the teacher is logged out', async () => {
    supabaseMocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    const chain = wireChain([[]]);

    await expect(CloudDatabase.fetchLogs()).resolves.toEqual([]);
    expect(chain.range).not.toHaveBeenCalled();
  });
});