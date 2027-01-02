// 客戶端學習軌跡批次寫入佇列
//
// 職責：
// 1. 累積 logEvent 的學習軌跡條目，避免每條都發出單一 Supabase insert（單次寫入瓶頸）。
// 2. 達到 size 閾值或計時器到期時，以陣列單次 batch insert 寫入雲端（符合 Cost & Quota Gate）。
// 3. 將佇列持久化到 sessionStorage，於頁面卸載（beforeunload）、標籤頁重新可見（visibilitychange）或網路恢復（online）時刷新。
// 4. 所有時間與隨機數皆透過參數注入（now / random），確保領域邏輯可測試且決定性。

import type { LearningLog } from './CloudDatabase';

export interface EventBatchQueueEntry {
  /** 佇列進入時間（ISO 字串，供除錯與去重使用） */
  enqueuedAt: string;
  /** 要寫入的學習軌跡 */
  log: LearningLog;
}

export interface EventBatchQueueOptions {
  /** 批次寫入的條目數量閾值，達到即自動 flush（預設 10） */
  batchSize?: number;
  /** 自動 flush 的間隔（毫秒，預設 3_000） */
  flushIntervalMs?: number;
  /** 佇列持久化的 sessionStorage 鍵名（預設 'event_batch_queue'） */
  storageKey?: string;
  /** 取得目前時間（可注入，預設 () => new Date()） */
  now?: () => Date;
  /** 產生隨機數（可注入，預設 Math.random） */
  random?: () => number;
}

/**
 * 學習軌跡批次寫入佇列。
 *
 * 所有對外可觀察的副作用（Supabase 寫入、sessionStorage 寫入、console.log）
 * 皆透過方法呼叫觸發，方便測試時以 stub 取代。
 */
export class EventBatchQueue {
  private readonly batchSize: number;
  private readonly flushIntervalMs: number;
  private readonly storageKey: string;
  private readonly now: () => Date;
  private readonly random: () => number;

  private queue: EventBatchQueueEntry[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private isFlushing = false;
  private flushFn: ((batch: EventBatchQueueEntry[]) => Promise<void>) | null = null;

  constructor(options: EventBatchQueueOptions = {}) {
    this.batchSize = options.batchSize ?? 10;
    this.flushIntervalMs = options.flushIntervalMs ?? 3_000;
    this.storageKey = options.storageKey ?? 'event_batch_queue';
    this.now = options.now ?? (() => new Date());
    this.random = options.random ?? Math.random;
  }

  /** 設定實際執行批次寫入的函式（由 CloudDatabase 注入 Supabase insert）。 */
  setFlush(fn: (batch: EventBatchQueueEntry[]) => Promise<void>): void {
    this.flushFn = fn;
  }

  /** 將一條學習軌跡加入佇列，並視需要觸發即時 flush。 */
  enqueue(log: LearningLog): void {
    const entry: EventBatchQueueEntry = {
      enqueuedAt: this.now().toISOString(),
      log,
    };
    this.queue.push(entry);
    this.persist();

    if (this.queue.length >= this.batchSize) {
      this.flush();
      return;
    }
    this.scheduleFlush();
  }

  /** 立即將佇列中所有條目批次寫入，並清空佇列。 */
  async flush(): Promise<void> {
    if (this.isFlushing || this.queue.length === 0) {
      return;
    }
    if (!this.flushFn) {
      console.warn('[EventBatchQueue] 未設定 flush 函式，無法寫入雲端。');
      return;
    }

    this.isFlushing = true;
    this.cancelTimer();

    let batch: EventBatchQueueEntry[] = [];
    try {
      batch = this.queue.splice(0, this.queue.length);
      await this.flushFn(batch);
      this.persist();
      console.info(
        `[EventBatchQueue] 批次寫入完成，筆數：${batch.length}`,
      );
    } catch (error) {
      // 寫入失敗時將條目退回佇列前端，保留重試機會
      this.queue.unshift(...batch);
      this.persist();
      console.error('[EventBatchQueue] 批次寫入失敗，條目已保留:', error);
    } finally {
      this.isFlushing = false;
      this.scheduleFlush();
    }
  }

  /** 排程下一次自動 flush（僅在尚未排程時設定）。 */
  private scheduleFlush(): void {
    if (this.flushTimer !== null) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flush();
    }, this.flushIntervalMs);
  }

  /** 取消目前的自動 flush 計時器。 */
  private cancelTimer(): void {
    if (this.flushTimer !== null) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
  }

  /** 將目前佇列序列化並寫入 sessionStorage。 */
  private persist(): void {
    try {
      const payload = {
        queue: this.queue,
        updatedAt: this.now().toISOString(),
      };
      sessionStorage.setItem(this.storageKey, JSON.stringify(payload));
    } catch (error) {
      console.error('[EventBatchQueue] 寫入 sessionStorage 失敗:', error);
    }
  }

  /** 從 sessionStorage 還原佇列。回傳還原的條目數量。 */
  load(): number {
    try {
      const raw = sessionStorage.getItem(this.storageKey);
      if (!raw) return 0;
      const payload = JSON.parse(raw) as {
        queue?: EventBatchQueueEntry[];
        updatedAt?: string;
      };
      if (Array.isArray(payload.queue)) {
        this.queue = payload.queue;
        return this.queue.length;
      }
    } catch (error) {
      console.error('[EventBatchQueue] 讀取 sessionStorage 失敗:', error);
    }
    return 0;
  }

  /** 回傳目前佇列長度（不會阻塞 flush）。 */
  size(): number {
    return this.queue.length;
  }

  /** 清除佇列與 sessionStorage，並停止計時器。 */
  clear(): void {
    this.cancelTimer();
    this.queue = [];
    try {
      sessionStorage.removeItem(this.storageKey);
    } catch (error) {
      console.error('[EventBatchQueue] 清除 sessionStorage 失敗:', error);
    }
  }

  /** 銷毀佇列（停止計時器、清除佇列）。供頁面卸載時呼叫。 */
  destroy(): void {
    this.cancelTimer();
    this.queue = [];
    this.flushFn = null;
  }
}

/** 預設單例佇列，由 CloudDatabase.logEvent 共用。 */
export const eventBatchQueue = new EventBatchQueue();
