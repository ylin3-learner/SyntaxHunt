import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import TeacherAnalytics from '../src/components/TeacherAnalytics.vue';

const realtime = vi.hoisted(() => ({
  callback: undefined as unknown,
  statusCallback: undefined as unknown,
}));
const localLog = {
  id: 7,
  student_name: '匿名學生',
  question_id: 'q-local',
  error_code: 'R:VERB:FORM',
  sst: 'Misformation' as const,
  source: 'local' as const,
};
const languageToolLog = {
  id: 8,
  student_name: '匿名學生',
  question_id: 'q-language-tool',
  error_code: 'HE_VERB_AGR',
  source: 'languagetool' as const,
  category: 'Grammar',
  rule_id: 'HE_VERB_AGR',
};
const chunkDistractorLogs = [
  {
    id: 9,
    student_name: '匿名學生',
    question_id: 'q-chunk',
    error_code: 'CHUNK_DISTRACTOR',
    source: 'local' as const,
    category: 'chunk_distractor',
    rule_id: 'look after',
  },
  {
    id: 10,
    student_name: '匿名學生',
    question_id: 'q-chunk',
    error_code: 'CHUNK_DISTRACTOR',
    source: 'local' as const,
    category: 'chunk_distractor',
    rule_id: 'look after',
  },
];

const exportMock = vi.hoisted(() => vi.fn(async () => ({
  baseName: 'SyntaxHunt_全班分析_全班',
  pageCount: 2,
  sliceCount: 3,
  sections: ['sst'],
})));

vi.mock('../src/infrastructure/analyticsCapture', () => ({
  exportAnalyticsSections: exportMock,
}));

vi.mock('../src/services/CloudDatabase', () => ({
  CloudDatabase: {
    fetchLogs: vi.fn(async () => [localLog, languageToolLog, ...chunkDistractorLogs]),
    clearAllLogs: vi.fn(async () => true),
  },
}));

vi.mock('../src/services/supabaseClient', () => ({
  supabase: {
    channel: vi.fn(() => {
      const channel = {
        on: vi.fn((_event: string, _filter: unknown, callback: unknown) => {
          realtime.callback = callback;
          return channel;
        }),
        subscribe: vi.fn((callback: unknown) => {
          realtime.statusCallback = callback;
          return channel;
        }),
      };
      return channel;
    }),
    removeChannel: vi.fn(async () => 'ok'),
  },
}));

describe('TeacherAnalytics realtime diagnosis updates', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('separates local SST data from LanguageTool categories and rule IDs', async () => {
    const wrapper = mount(TeacherAnalytics, { props: { questionBank: [] } });
    await flushPromises();

    expect(wrapper.text()).toContain('動詞形式錯誤');
    expect(wrapper.text()).toContain('HE_VERB_AGR');
    expect(wrapper.text()).toContain('Grammar');
    expect(wrapper.text()).toContain('片語題錯誤選項');
    expect(wrapper.text()).toContain('look after');
    expect(wrapper.text()).toContain('2 次');
    expect(wrapper.text()).toContain('1 次（100%）');

    const receive = realtime.callback as (payload: {
      eventType: string;
      new: Record<string, unknown>;
      old: Record<string, unknown>;
    }) => void;
    receive({
      eventType: 'UPDATE',
      new: { ...languageToolLog, category: 'Style', rule_id: 'STYLE_WORDINESS' },
      old: languageToolLog,
    });
    await flushPromises();

    expect(wrapper.text()).toContain('STYLE_WORDINESS');
    expect(wrapper.text()).toContain('Style');
    expect(wrapper.text()).not.toContain('HE_VERB_AGR');
    expect(wrapper.text()).toContain('1 次（100%）');
    wrapper.unmount();
  });

  it('immediately adds newly inserted incorrect-answer records', async () => {
    const wrapper = mount(TeacherAnalytics, { props: { questionBank: [] } });
    await flushPromises();

    const receive = realtime.callback as (payload: {
      eventType: string;
      new: Record<string, unknown>;
      old: Record<string, unknown>;
    }) => void;
    receive({
      eventType: 'INSERT',
      new: {
        id: 11,
        student_name: '匿名學生',
        question_id: 'q-new',
        error_code: 'M:VERB',
        source: 'local',
      },
      old: {},
    });
    await flushPromises();

    expect(wrapper.text()).toContain('遺漏動詞');
    expect(wrapper.text()).toContain('總計收集 5 筆學習紀錄');
    wrapper.unmount();
  });

  it('reloads records after the Realtime channel reconnects', async () => {
    const wrapper = mount(TeacherAnalytics, { props: { questionBank: [] } });
    await flushPromises();

    const updateStatus = realtime.statusCallback as (status: string) => void;
    updateStatus('SUBSCRIBED');
    updateStatus('CHANNEL_ERROR');
    updateStatus('SUBSCRIBED');
    await flushPromises();

    const { CloudDatabase } = await import('../src/services/CloudDatabase');
    expect(CloudDatabase.fetchLogs).toHaveBeenCalledTimes(2);
    wrapper.unmount();
  });

  it('opens multiple error nodes at once and supports expand-all', async () => {
    const wrapper = mount(TeacherAnalytics, { props: { questionBank: [] } });
    await flushPromises();

    // 新增第二個錯誤節點（M:VERB → 遺漏動詞），驗證多開不互斥
    const receive = realtime.callback as (payload: {
      eventType: string;
      new: Record<string, unknown>;
      old: Record<string, unknown>;
    }) => void;
    receive({
      eventType: 'INSERT',
      new: {
        id: 21,
        student_name: '匿名學生',
        question_id: 'q-second',
        error_code: 'M:VERB',
        source: 'local',
      },
      old: {},
    });
    await flushPromises();

    const expandAll = wrapper.findAll('button').find((b) => b.text().includes('全部展開'));
    expect(expandAll).toBeTruthy();
    await expandAll?.trigger('click');
    await flushPromises();

    // 兩個節點的處方卡同時可見（舊版單選展開只能開一個）
    expect(wrapper.text()).toContain('遺漏動詞');
    expect(wrapper.text()).toContain('動詞形式錯誤');
    expect(wrapper.findAll('.prescription-card').length).toBeGreaterThanOrEqual(2);
    wrapper.unmount();
  });

  it('exports via the capture layer with the full-class scope by default', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    // jsdom 無 requestAnimationFrame：同步 stub 使匯出 handler 的雙 rAF 立即完成
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    const wrapper = mount(TeacherAnalytics, { props: { questionBank: [] } });
    await flushPromises();

    // Above-the-Fold：匯出/展開入口位於固定標題列（header 內、下拉選單旁）
    const header = wrapper.find('.header');
    expect(header.exists()).toBe(true);
    const exportBtn = header.findAll('button').find((b) => b.text().includes('匯出 PDF/PNG'));
    expect(exportBtn).toBeTruthy();
    await exportBtn?.trigger('click');
    await flushPromises();

    expect(exportMock).toHaveBeenCalledTimes(1);
    const [container, scope] = exportMock.mock.calls[0] as unknown[];
    expect(container).toBeInstanceOf(Element);
    expect(scope).toBe('全班');
    expect(alertSpy).toHaveBeenCalledWith(expect.stringContaining('匯出完成'));
    alertSpy.mockRestore();
    rafSpy.mockRestore();
    wrapper.unmount();
  });

  it('forces full-class scope on export even when a seat filter is active', async () => {
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => {});
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    const wrapper = mount(TeacherAnalytics, { props: { questionBank: [] } });
    await flushPromises();

    // 先選了座號篩選（全班總覽下拉切到座號），匯出仍須含全班
    wrapper.find('.seat-select').setValue('A01');
    await flushPromises();

    const exportBtn = wrapper.findAll('button').find((b) => b.text().includes('匯出 PDF/PNG'));
    await exportBtn?.trigger('click');
    await flushPromises();

    expect(exportMock).toHaveBeenCalledTimes(1);
    const [, scope] = exportMock.mock.calls[0] as unknown[];
    expect(scope).toBe('全班');
    alertSpy.mockRestore();
    rafSpy.mockRestore();
    wrapper.unmount();
  });

  // TX-UI-BUG：無 mock 預設資料的初始瞬間（isLoading=true、logs 為空），
  // 「全部展開」與「匯出 PDF/PNG」仍須存在於標題列且未被 v-if/v-show 隱藏，
  // 僅在無資料時 disabled——杜絕單元測試 mock 掩蓋的真實渲染盲區。
  it('shows expand-all and export buttons in the header before any data loads', async () => {
    const { CloudDatabase } = await import('../src/services/CloudDatabase');
    (CloudDatabase.fetchLogs as ReturnType<typeof vi.fn>).mockImplementation(
      () => new Promise(() => {}),
    );

    const wrapper = mount(TeacherAnalytics, { props: { questionBank: [] } });
    // 不 flushPromises：停在 onMounted 初始狀態（loading 中、logs 空）
    const header = wrapper.find('.header');
    expect(header.exists()).toBe(true);

    const expandBtn = header.find('.btn-expand');
    const exportBtn = header.find('.btn-export');
    expect(expandBtn.exists()).toBe(true);
    expect(exportBtn.exists()).toBe(true);
    expect(expandBtn.text()).toContain('全部展開');
    expect(exportBtn.text()).toContain('匯出 PDF/PNG');
    // 無資料時僅 disabled，不得隱藏
    expect(expandBtn.isVisible()).toBe(true);
    expect(exportBtn.isVisible()).toBe(true);
    expect((exportBtn.element as HTMLButtonElement).disabled).toBe(true);
    wrapper.unmount();
  });

  // TX-UI-BUG：資料載入完畢但為空集合時，按鈕仍在標題列可見（只是 disabled）
  it('keeps expand-all and export buttons visible when the log set is empty', async () => {
    const { CloudDatabase } = await import('../src/services/CloudDatabase');
    (CloudDatabase.fetchLogs as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    const wrapper = mount(TeacherAnalytics, { props: { questionBank: [] } });
    await flushPromises();

    const header = wrapper.find('.header');
    const expandBtn = header.find('.btn-expand');
    const exportBtn = header.find('.btn-export');
    expect(expandBtn.exists()).toBe(true);
    expect(exportBtn.exists()).toBe(true);
    expect(expandBtn.isVisible()).toBe(true);
    expect(exportBtn.isVisible()).toBe(true);
    expect((expandBtn.element as HTMLButtonElement).disabled).toBe(true);
    expect((exportBtn.element as HTMLButtonElement).disabled).toBe(true);
    wrapper.unmount();
  });
});
