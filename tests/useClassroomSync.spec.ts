import { beforeEach, describe, expect, it, vi } from 'vitest';

const realtime = vi.hoisted(() => {
  const track = vi.fn();
  const subscribe = vi.fn();
  const channel: any = {
    state: 'joined',
    track,
    send: vi.fn(),
    on: vi.fn(),
    subscribe,
    presenceState: vi.fn(() => ({})),
  };
  channel.on.mockReturnValue(channel);
  subscribe.mockImplementation((callback: any) => {
    channel.subscribeCallback = callback;
    return channel;
  });

  const from = vi.fn(() => ({
    select: vi.fn(() => ({
      eq: vi.fn(() => ({
        maybeSingle: vi.fn(async () => ({
          data: { current_question_id: null, timer_end_time: null, is_class_mode: false, target_count: 10, active_unit: null, room_code: 'ABCD12' },
          error: null,
        })),
      })),
    })),
  }));

  return {
    channel,
    track,
    from,
    supabase: {
      channel: vi.fn(() => channel),
      removeChannel: vi.fn(),
      from,
      functions: { invoke: vi.fn(async () => ({ data: {}, error: null })) },
    },
  };
});

vi.mock('../src/services/supabaseClient', () => ({
  supabase: realtime.supabase,
}));

import { presenceKey, PRESENCE_RETRY_DELAY_MS, useClassroomSync } from '../src/composables/useClassroomSync';

describe('useClassroomSync presence 錯誤分流', () => {
  let onReceive: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    realtime.channel.state = 'joined';
    realtime.channel.on.mockReturnValue(realtime.channel);
    realtime.channel.subscribe.mockImplementation((callback: any) => {
      realtime.channel.subscribeCallback = callback;
      return realtime.channel;
    });
    realtime.track.mockResolvedValue('ok');
    onReceive = vi.fn();
    useClassroomSync().joinRoom(onReceive, 'teacher-123', 'student-1');
    onReceive.mockClear();
  });

  it('presenceKey 與常數供去重/重試策略測試', () => {
    expect(presenceKey('answering', 'A1')).toBe('answering:A1');
    expect(presenceKey('completed')).toBe('completed:');
    expect(PRESENCE_RETRY_DELAY_MS).toBe(1000);
  });

  it('channel 未 joined 時不呼叫 track，也不發送 PRESENCE_ERROR', async () => {
    realtime.channel.state = 'joining';
    const { trackAnswering } = useClassroomSync();

    await trackAnswering('A1');

    expect(realtime.track).not.toHaveBeenCalled();
    expect(onReceive).not.toHaveBeenCalledWith('PRESENCE_ERROR', expect.anything());
    expect(onReceive).not.toHaveBeenCalledWith('SYNC_ERROR', expect.anything());
  });

  it('相同 payload 去重：連續 trackAnswering 只送一次', async () => {
    const { trackAnswering } = useClassroomSync();

    await trackAnswering('A1');
    await trackAnswering('A1');

    expect(realtime.track).toHaveBeenCalledTimes(1);
    expect(realtime.track).toHaveBeenCalledWith({ status: 'answering', seatCode: 'A1' });
  });

  it('track timeout 後退避重試成功，不發送任何錯誤事件', async () => {
    realtime.track
      .mockResolvedValueOnce('timed out')
      .mockResolvedValueOnce('ok');
    const { trackAnswering } = useClassroomSync();

    await trackAnswering('B2');
    expect(onReceive).not.toHaveBeenCalledWith('PRESENCE_ERROR', expect.anything());
    expect(onReceive).not.toHaveBeenCalledWith('SYNC_ERROR', expect.anything());

    await vi.advanceTimersByTimeAsync(PRESENCE_RETRY_DELAY_MS);

    expect(realtime.track).toHaveBeenCalledTimes(2);
    expect(onReceive).not.toHaveBeenCalledWith('PRESENCE_ERROR', expect.anything());
    expect(onReceive).not.toHaveBeenCalledWith('SYNC_ERROR', expect.anything());
  });

  it('重試仍失敗只發 PRESENCE_ERROR，不發 SYNC_ERROR', async () => {
    realtime.track.mockResolvedValue('timed out');
    const { trackCompleted } = useClassroomSync();

    await trackCompleted('C3');
    await vi.advanceTimersByTimeAsync(PRESENCE_RETRY_DELAY_MS);

    expect(realtime.track).toHaveBeenCalledTimes(2);
    expect(onReceive).toHaveBeenCalledWith('PRESENCE_ERROR', { message: 'Presence 更新失敗：timed out' });
    expect(onReceive).not.toHaveBeenCalledWith('SYNC_ERROR', expect.anything());
  });

  it('初始 presence 失敗不阻斷 classroom_state 主同步拉取', async () => {
    realtime.track.mockResolvedValue('timed out');
    const { joinRoom } = useClassroomSync();
    const receive = vi.fn();
    joinRoom(receive, 'teacher-456', 'student-2');
    const callback = realtime.channel.subscribeCallback;

    await callback('SUBSCRIBED');

    expect(realtime.from).toHaveBeenCalledWith('classroom_state');
    expect(receive).toHaveBeenCalledWith('PRESENCE_ERROR', { message: 'Presence 更新失敗：timed out' });
    expect(receive).toHaveBeenCalledWith('SYNC_STATE', expect.objectContaining({ timerEndTime: null }));
    expect(receive).not.toHaveBeenCalledWith('SYNC_ERROR', expect.anything());
  });
});
