import { test, expect, type Page, type Route } from '@playwright/test';

// 實測目標（對應使用者兩問）：
// ① 老師端「目前顯示單元」與「限制單元」不一致時，派送是否被阻擋（alert + classroom_state 未被改寫）
// ② 學生端接收限制單元（active_unit）後，徽章 / 進度分母 / 目前題目是否切齊該單元

const HOST1_ID = 'hostone1';
const ROOM1 = 'ROOMHOST1';
const UNIT_A = 'E2E Unit A';
const UNIT_B = 'E2E Unit B';

const grammarQuestion = (id: string, noun: string, marker: string, unit: string) => ({
  id,
  type: 'grammar',
  ui_mode: 'BUILD',
  canvas_mode: 'BUILD',
  unit,
  targetNoun: noun,
  antecedent: { noun, number: 'singular', person: 'person' },
  correctAnswer: ['The', noun.replace(/^The\s+/i, ''), marker],
  chunks: [
    { id: `${id}-1`, text: 'The', draggable: true },
    { id: `${id}-2`, text: noun.replace(/^The\s+/i, ''), draggable: true },
    { id: `${id}-3`, text: marker, draggable: true },
  ],
  grammarFeature: {
    relative: { label: marker, tiles: [marker], correctAnswer: [marker] },
    preposition: { label: 'in a box', tiles: ['in', 'a', 'box'], correctAnswer: ['in', 'a', 'box'] },
  },
  explanation: { title: 'E2E', desc: marker },
});

const a1 = grammarQuestion('q-a1', 'The baker', 'unit-a-one-marker', UNIT_A);
const a2 = grammarQuestion('q-a2', 'The writer', 'unit-a-two-marker', UNIT_A);
const b1 = grammarQuestion('q-b1', 'The doctor', 'unit-b-one-marker', UNIT_B);
const b2 = grammarQuestion('q-b2', 'The teacher', 'unit-b-two-marker', UNIT_B);
const bankQuestions = [a1, a2, b1, b2];

const seedState = {
  users: [{ id: HOST1_ID, email: 'host1@example.com', password: 'password1' }],
  questions: bankQuestions.map((q, i) => ({
    id: q.id,
    data: { ...q, teacher_id: HOST1_ID, sortOrder: i },
    teacher_id: HOST1_ID,
    created_at: `2026-01-01T00:00:0${i}.000Z`,
    is_deleted: false,
  })),
  classroom_state: [
    { teacher_id: HOST1_ID, room_code: ROOM1, current_question_id: a1.id, timer_end_time: null, is_class_mode: false, target_count: 0, active_unit: null, updated_at: '2026-01-01T00:00:00.000Z' },
  ],
  learning_logs: [],
  seq: 0,
};
// --- Node-side shared backend (single source of truth for all pages) ---
type Row = Record<string, any>;
const shared = structuredClone(seedState) as {
  users: Array<{ id: string; email: string; password: string }>;
  questions: Array<{ id: string; data: any; teacher_id: string; created_at: string; is_deleted: boolean }>;
  classroom_state: Array<Row>;
  learning_logs: Array<Row>;
  seq: number;
};
const authUsers = new Map<string, { id: string; email: string }>();

const json = (route: Route, body: any, status = 200, extra: Record<string, string> = {}) =>
  route.fulfill({ status, contentType: 'application/json', headers: extra, body: JSON.stringify(body) });

const eqFilters = (q: URLSearchParams) => {
  const out: Array<{ col: string; val: string }> = [];
  for (const [k, v] of q.entries()) {
    if (k === 'select' || k === 'order') continue;
    if (v.startsWith('eq.')) out.push({ col: k, val: decodeURIComponent(v.slice(3)) });
  }
  return out;
};
const applyEq = (row: Row, filters: Array<{ col: string; val: string }>) =>
  filters.every((f) => String(row[f.col]) === f.val);

function handleRest(route: Route) {
  const req = route.request();
  const url = new URL(req.url());
  const table = url.pathname.split('/').pop() ?? '';
  const method = req.method();
  const headers = req.headers();
  const filters = eqFilters(url.searchParams);
  const rows: Row[] = ((shared as any)[table] ?? []) as Row[];
  const postBody = (() => { try { return JSON.parse(req.postData() ?? 'null'); } catch { return null; } })();

  if (method === 'GET') {
    let out = rows.filter((r) => applyEq(r, filters));
    const order = url.searchParams.get('order');
    if (order) {
      const [col, dir] = order.split('.');
      const asc = dir !== 'desc';
      out = [...out].sort((a, b) => {
        const cmp = String(a[col]).localeCompare(String(b[col]));
        return asc ? cmp : -cmp;
      });
    }
    const select = url.searchParams.get('select');
    let data: any = out.map((r) => ({ ...r }));
    if (select && select !== '*') {
      const cols = select.split(',').map((s) => s.trim()).filter(Boolean);
      data = data.map((r: Row) => { const o: Row = {}; for (const c of cols) o[c] = r[c]; return o; });
    }
    const accept = headers.accept ?? '';
    if (accept.includes('vnd.pgrst.object')) {
      if (!data.length) return json(route, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' }, 406);
      return json(route, data[0]);
    }
    return json(route, data);
  }

  if (method === 'POST' || method === 'PATCH' || method === 'PUT') {
    const incoming: Row[] = Array.isArray(postBody) ? postBody : postBody ? [postBody] : [];
    const prefer = headers.prefer ?? '';
    const upsert = prefer.includes('resolution=merge-duplicates') || method !== 'POST';
    const inserted: Row[] = [];
    for (const raw of incoming) {
      const row: Row = { ...raw };
      if (table === 'questions' && !row.created_at) row.created_at = new Date(Date.now() + shared.seq++).toISOString();
      if (table === 'questions' && row.teacher_id === undefined && row.data?.teacher_id) row.teacher_id = row.data.teacher_id;
      const conflictKey = table === 'classroom_state' ? 'teacher_id' : 'id';
      const idx = rows.findIndex((r: Row) => String(r[conflictKey]) === String(row[conflictKey]));
      if (method === 'PATCH' || method === 'PUT') {
        let any = false;
        for (const r of rows) if (applyEq(r, filters)) { Object.assign(r, row); inserted.push(r); any = true; }
        if (!any && idx !== -1) { Object.assign(rows[idx], row); inserted.push(rows[idx]); }
      } else if (upsert && idx !== -1) {
        rows[idx] = { ...rows[idx], ...row };
        inserted.push(rows[idx]);
      } else if (idx !== -1) {
        inserted.push(rows[idx]);
      } else {
        rows.push(row);
        inserted.push(row);
      }
    }
    if (prefer.includes('return=representation')) return json(route, inserted, method === 'POST' ? 201 : 200);
    return json(route, [], method === 'POST' ? 201 : 204);
  }

  if (method === 'DELETE') {
    (shared as any)[table] = rows.filter((r: Row) => !applyEq(r, filters));
    return json(route, [], 204);
  }
  return json(route, {}, 200);
}
function handleAuth(route: Route) {
  const req = route.request();
  const url = new URL(req.url());
  const path = url.pathname;
  const method = req.method();
  const body = (() => { try { return JSON.parse(req.postData() ?? '{}'); } catch { return {}; } })();

  if (path.endsWith('/auth/v1/token') && method === 'POST') {
    if (url.searchParams.get('grant_type') === 'password') {
      const { email, password } = body;
      let user = shared.users.find((u) => u.email === email && u.password === password);
      if (!user) {
        user = { id: String(email).split('@')[0].replace(/[^a-zA-Z0-9_-]/g, '') || 'teacher', email, password };
        shared.users.push(user);
      }
      const sessionUser = { id: user.id, email: user.email, aud: 'authenticated', role: 'authenticated' };
      authUsers.set(user.id, sessionUser);
      return json(route, { access_token: user.id, token_type: 'bearer', expires_in: 3600, refresh_token: `refresh-${user.id}`, user: sessionUser });
    }
    return json(route, { msg: 'invalid_grant' }, 400);
  }
  if (path.endsWith('/auth/v1/signup') && method === 'POST') {
    const { email, password } = body;
    let user = shared.users.find((u) => u.email === email);
    if (!user) {
      user = { id: String(email).split('@')[0].replace(/[^a-zA-Z0-9_-]/g, ''), email, password };
      shared.users.push(user);
    }
    const sessionUser = { id: user.id, email: user.email, aud: 'authenticated', role: 'authenticated' };
    authUsers.set(user.id, sessionUser);
    return json(route, { access_token: user.id, token_type: 'bearer', expires_in: 3600, refresh_token: `refresh-${user.id}`, user: sessionUser });
  }
  if (path.endsWith('/auth/v1/logout') && method === 'POST') return json(route, {}, 204);
  if (path.endsWith('/auth/v1/user') && method === 'GET') {
    const auth = req.headers().authorization ?? '';
    const token = auth.replace(/^Bearer\s+/i, '');
    const user = authUsers.get(token) ?? shared.users.find((u) => u.id === token);
    if (!user) return json(route, { msg: 'invalid JWT' }, 401);
    return json(route, { id: user.id, email: user.email, aud: 'authenticated', role: 'authenticated' });
  }
  return json(route, {}, 200);
}

function handleFunction(route: Route) {
  const req = route.request();
  const url = new URL(req.url());
  const name = url.pathname.split('/').pop() ?? '';
  const body = (() => { try { return JSON.parse(req.postData() ?? '{}'); } catch { return {}; } })();
  if (name !== 'teacher-action') return json(route, {});
  const auth = req.headers().authorization ?? '';
  const token = auth.replace(/^Bearer\s+/i, '');
  let teacherId: string | null = null;
  const byToken = shared.users.find((u) => u.id === token);
  if (byToken) teacherId = byToken.id;
  else if (token && token !== 'fake-key' && token !== 'dummy-anon-key') teacherId = token;
  if (!teacherId && body?.payload?.classroomId) {
    const roomRow = shared.classroom_state.find((r: Row) => r.room_code === body.payload.classroomId);
    teacherId = roomRow?.teacher_id ?? null;
  }
  if (!teacherId) return json(route, { error: 'Unauthorized' }, 401);
  const { action, payload } = body;
  let row = shared.classroom_state.find((r: Row) => r.teacher_id === teacherId);
  if (!row) {
    row = { teacher_id: teacherId, room_code: null, current_question_id: null, timer_end_time: null, is_class_mode: false, target_count: 0, active_unit: null, updated_at: new Date().toISOString() };
    shared.classroom_state.push(row);
  }
  const ensureRoom = () => {
    if (!row.room_code) row.room_code = ('ROOM' + String(teacherId).slice(0, 8).toUpperCase()).slice(0, 12);
  };
  if (action === 'PUSH_QUESTION') {
    row.current_question_id = payload?.questionId ?? null;
    row.timer_end_time = payload?.timerEndTime ?? null;
    ensureRoom();
    row.updated_at = new Date().toISOString();
    return json(route, { roomCode: row.room_code });
  }
  if (action === 'ADD_TIME') { row.timer_end_time = payload?.newEndTime ?? null; row.updated_at = new Date().toISOString(); return json(route, {}); }
  if (action === 'UPDATE_SETTINGS') {
    row.is_class_mode = payload?.isClassMode ?? row.is_class_mode;
    row.target_count = payload?.targetCount ?? row.target_count;
    ensureRoom();
    row.updated_at = new Date().toISOString();
    return json(route, { roomCode: row.room_code });
  }
  if (action === 'SET_ACTIVE_UNIT') { row.active_unit = payload?.unit ?? null; row.updated_at = new Date().toISOString(); return json(route, {}); }
  return json(route, {});
}
async function installRouteMocks(page: Page, bridge: (kind: string) => Promise<void>) {
  await page.route('**://localhost:54321/**', async (route) => {
    const url = route.request().url();
    try {
      let handled = true;
      if (url.includes('/rest/v1/')) handleRest(route);
      else if (url.includes('/auth/v1/')) handleAuth(route);
      else if (url.includes('/functions/v1/')) handleFunction(route);
      else if (url.includes('/realtime/v1/websocket')) await route.fulfill({ status: 200, body: '' });
      else handled = false;
      if (handled) await bridge('rest');
    } catch {
      await route.fulfill({ status: 500, body: '{}' });
    }
  });
}

async function preparePage(page: Page) {
  // No dialog handler here: tests register a single capturing handler
  // (Playwright invokes handlers in order; double-accept can throw).
  await page.addInitScript((state) => {
    (window as any).__E2E_STATE__ = structuredClone(state);
    (window as any).__E2E_SEED__ = structuredClone(state);
    (window as any).speechSynthesis = {
      speak: () => undefined,
      cancel: () => undefined,
      getVoices: () => [],
      onvoiceschanged: null,
    };
    (window as any).SpeechSynthesisUtterance = class { text = ''; lang = ''; rate = 1; volume = 1; voice: any = null; onstart: any = null; onend: any = null; constructor(t = '') { this.text = t; } };
    (window as any).AudioContext = class {
      createOscillator() { return { connect: () => undefined, start: () => undefined, stop: () => undefined, frequency: { setValueAtTime: () => undefined } }; }
      createGain() { return { connect: () => undefined, gain: { setValueAtTime: () => undefined } }; }
      destination = {};
      currentTime = 0;
      resume() { return Promise.resolve(); }
    };
    (window as any).__E2E_PUSH_STATE__ = (nextState: any) => {
      try {
        const bc = new BroadcastChannel('syntaxhunt-e2e');
        bc.postMessage({ type: 'state', state: structuredClone(nextState) });
        setTimeout(() => bc.close(), 500);
      } catch { /* ignore */ }
    };
  }, shared);
}

async function pushSharedTo(page: Page) {
  await page.evaluate((state) => {
    const bc = new BroadcastChannel('syntaxhunt-e2e');
    bc.postMessage({ type: 'state', state: structuredClone(state) });
    setTimeout(() => bc.close(), 500);
  }, structuredClone(shared)).catch(() => undefined);
}

async function syncFromPage(source: Page, pages: Page[], expected: { questionId?: string; activeUnit?: string }, maxAttempts = 40) {
  let lastSeen = 'none';
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const st = await source.evaluate(() => JSON.parse(JSON.stringify((window as any).__E2E_STATE__)));
    const row = st?.classroom_state?.find((r: any) => r.teacher_id === HOST1_ID);
    lastSeen = JSON.stringify({ q: row?.current_question_id ?? null, u: row?.active_unit ?? null });
    const okQ = !expected.questionId || row?.current_question_id === expected.questionId;
    const okU = expected.activeUnit === undefined || (row?.active_unit ?? null) === expected.activeUnit;
    if (okQ && okU) {
      shared.users = st.users;
      shared.questions = st.questions;
      shared.classroom_state = st.classroom_state;
      shared.learning_logs = st.learning_logs;
      shared.seq = st.seq;
      await Promise.all(pages.map((p) => pushSharedTo(p)));
      return;
    }
    await source.waitForTimeout(250);
  }
  throw new Error(`syncFromPage never reached ${JSON.stringify(expected)} (lastSeen=${lastSeen})`);
}

async function loginAsTeacher(page: Page, email: string, password: string) {
  await page.locator('.btn-analytics').click();
  await expect(page.locator('.auth-overlay')).toBeVisible();
  await page.locator('.auth-card input[type="email"]').fill(email);
  await page.locator('.auth-card input[type="password"]').fill(password);
  await page.getByRole('button', { name: /^登入$/ }).click();
  await expect(page.locator('.auth-overlay')).toHaveCount(0);
  const analyticsClose = page.locator('.analytics-overlay .btn-close').first();
  if (await analyticsClose.isVisible().catch(() => false)) {
    await analyticsClose.click();
  }
  await expect(page.getByRole('button', { name: /教師備課中心/ })).toBeVisible();
}

async function expectProgress(page: Page, label: string) {
  await expect(page.locator('.progress-bar')).toContainText(label, { timeout: 20_000 });
}
test.describe('Classroom unit lock (display unit vs locked unit)', () => {
  test.setTimeout(240_000);

  test('display/locked mismatch blocks push; aligned push succeeds; student shows locked unit', async ({ browser }) => {
    const viewport = { width: 1280, height: 1100 };
    const teacherCtx = await browser.newContext({ viewport });
    const studentCtx = await browser.newContext({ viewport });
    const teacher = await teacherCtx.newPage();
    const student = await studentCtx.newPage();
    await Promise.all([preparePage(teacher), preparePage(student)]);
    const pages = [teacher, student];
    const bridge = async () => { await Promise.all(pages.map((p) => pushSharedTo(p))); };
    await Promise.all(pages.map((p) => installRouteMocks(p, bridge)));

    const capturedDialogs: string[] = [];
    teacher.on('dialog', async (dialog) => {
      capturedDialogs.push(dialog.message());
      await dialog.accept();
    });
    const row = () => shared.classroom_state.find((r) => r.teacher_id === HOST1_ID);
    const ensureClassPanel = async () => {
      const content = teacher.locator('.class-mode-panel .panel-content');
      if (!(await content.isVisible().catch(() => false))) {
        await teacher.locator('.class-mode-panel .panel-header').click();
      }
      await expect(content).toBeVisible();
    };
    // Real Supabase realtime echoes postgres_changes back to the writing
    // client, but the fixture BroadcastChannel does not echo to the sender.
    // Re-deliver the row with a bumped updated_at so the fixture diff fires
    // postgres_changes on the teacher page itself (updating props.lockedUnit).
    const echoToPage = async (page: Page) => {
      const r = row();
      if (r) r.updated_at = new Date().toISOString();
      await pushSharedTo(page);
    };
    const pushItem = async (marker: string) => {
      const item = teacher.locator('.question-item', { hasText: marker }).first();
      await expect(item).toBeVisible();
      await item.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
      await item.getByRole('button', { name: /發送給全班/ }).click();
    };

    try {
      await teacher.goto(`/?room=${ROOM1}`);
      await expect(teacher.locator('[data-testid="room-entry"]')).toHaveCount(0);
      await expect(teacher.locator('.word-bank .tile', { hasText: 'unit-a-one-marker' }).first()).toBeVisible();
      await loginAsTeacher(teacher, 'host1@example.com', 'password1');
      expect(await teacher.evaluate(() => sessionStorage.getItem('teacher_id'))).toBe(HOST1_ID);

      await student.goto(`/?room=${ROOM1}`);
      await expect(student.locator('[data-testid="room-entry"]')).toHaveCount(0);
      await expect(student.locator('.word-bank .tile', { hasText: 'unit-a-one-marker' }).first()).toBeVisible();
      await expectProgress(student, '第 1 / 4 關');

      await teacher.getByRole('button', { name: /教師備課中心/ }).click();
      await expect(teacher.locator('.admin-modal')).toBeVisible();
      await expect(teacher.locator('.question-item')).toHaveCount(4);
      await expect(teacher.locator('.question-item').nth(0)).toContainText('unit-a-one-marker');
      await expect(teacher.locator('.question-item').nth(2)).toContainText('unit-b-one-marker');
      await ensureClassPanel();
      const lockSelect = teacher.locator('.unit-lock select');
      await lockSelect.selectOption(UNIT_B);
      await teacher.locator('.unit-lock button').click();
      await expect.poll(() => teacher.evaluate(() => sessionStorage.getItem('teacher_locked_unit')), { timeout: 20_000 }).toBe(UNIT_B);
      await syncFromPage(teacher, pages, { questionId: a1.id, activeUnit: UNIT_B });
      await echoToPage(teacher);
      // TeacherAdmin display unit follows props.lockedUnit (realtime echo) via watcher.
      await expect(teacher.locator('#unit-filter')).toHaveValue(`unit:${UNIT_B}`, { timeout: 20_000 });
      await expect(teacher.locator('.question-item')).toHaveCount(2);

      // ② Student receives the locked unit: badge + denominator + content switch to UNIT_B.
      await expect(student.locator('.locked-unit-badge')).toContainText(UNIT_B, { timeout: 20_000 });
      await expectProgress(student, '第 1 / 2 關');
      await expect(student.locator('.word-bank .tile', { hasText: 'unit-b-one-marker' }).first()).toBeVisible({ timeout: 20_000 });
      await expect(student.locator('.unit-selector')).toHaveCount(0);

      // ① Mismatch: display UNIT_A while UNIT_B is locked, then push a UNIT_A question.
      await teacher.locator('#unit-filter').selectOption(`unit:${UNIT_A}`);
      await expect(teacher.locator('.question-item')).toHaveCount(2);
      await expect(teacher.locator('.question-item').nth(0)).toContainText('unit-a-one-marker');
      await pushItem('unit-a-one-marker');
      await expect.poll(() => capturedDialogs.length, { timeout: 15_000 }).toBeGreaterThan(0);
      expect(capturedDialogs[capturedDialogs.length - 1]).toContain(UNIT_B);
      expect(capturedDialogs[capturedDialogs.length - 1]).toContain(UNIT_A);
      expect(row()?.current_question_id).toBe(a1.id);
      expect(row()?.active_unit).toBe(UNIT_B);

      // 'all' display variant: locked UNIT_B vs display 全部單元.
      await teacher.locator('#unit-filter').selectOption('all');
      await expect(teacher.locator('.question-item')).toHaveCount(4);
      const dialogsBeforeAll = capturedDialogs.length;
      await pushItem('unit-b-one-marker');
      await expect.poll(() => capturedDialogs.length, { timeout: 15_000 }).toBeGreaterThan(dialogsBeforeAll);
      expect(capturedDialogs[capturedDialogs.length - 1]).toContain('全部單元');
      expect(row()?.current_question_id).toBe(a1.id);

      // Alignment: display UNIT_B, push UNIT_B question b2 — must succeed and reach the student.
      await teacher.locator('#unit-filter').selectOption(`unit:${UNIT_B}`);
      await expect(teacher.locator('.question-item')).toHaveCount(2);
      await pushItem('unit-b-two-marker');
      await syncFromPage(teacher, pages, { questionId: b2.id, activeUnit: UNIT_B });
      await expectProgress(teacher, '第 2 / 2 關');
      await expect(student.locator('.locked-unit-badge')).toContainText(UNIT_B);
      await expectProgress(student, '第 2 / 2 關');
      await expect(student.locator('.word-bank .tile', { hasText: 'unit-b-two-marker' }).first()).toBeVisible({ timeout: 20_000 });
      await expect(student.locator('.word-bank .tile', { hasText: 'unit-a-one-marker' })).toHaveCount(0);
      expect(row()?.current_question_id).toBe(b2.id);
      expect(row()?.active_unit).toBe(UNIT_B);
    } finally {
      await Promise.allSettled([teacherCtx.close(), studentCtx.close()]);
    }
  });
});
