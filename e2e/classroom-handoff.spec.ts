import { test, expect, type BrowserContext, type Page, type Route } from '@playwright/test';

const HOST1_ID = 'hostone1';
const HOST2_ID = 'hosttwo2';
const ROOM1 = 'ROOMHOST1';
const ROOM2 = 'ROOMHOST2';
const ALPHA_TEXT = 'alpha-marker';
const BETA_TEXT = 'beta-marker';

const grammarQuestion = (id: string, noun: string, marker: string) => ({
  id,
  type: 'grammar',
  ui_mode: 'BUILD',
  canvas_mode: 'BUILD',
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
  inputData: {
    audioText: `${noun} ${marker} is here.`,
    options: [
      { image: '', text: marker, isCorrect: true },
      { image: '', text: 'other', isCorrect: false },
    ],
  },
  noticingData: {
    examples: [`${noun} ${marker} is here.`],
    question: 'Which word marks the question?',
    options: [
      { text: marker, isCorrect: true },
      { text: 'other', isCorrect: false },
    ],
    explanation: marker,
  },
});

const alphaQuestion = grammarQuestion('q-alpha', ALPHA_TEXT, 'alpha-marker');
const betaQuestion = grammarQuestion('q-beta', BETA_TEXT, 'beta-marker');

const seedState = {
  users: [
    { id: HOST1_ID, email: 'host1@example.com', password: 'password1' },
    { id: HOST2_ID, email: 'host2@example.com', password: 'password2' },
  ],
  questions: [
    { id: alphaQuestion.id, data: { ...alphaQuestion, teacher_id: HOST1_ID, sortOrder: 0 }, teacher_id: HOST1_ID, created_at: '2026-01-01T00:00:00.000Z', is_deleted: false },
    { id: betaQuestion.id, data: { ...betaQuestion, teacher_id: HOST2_ID, sortOrder: 0 }, teacher_id: HOST2_ID, created_at: '2026-01-01T00:00:00.000Z', is_deleted: false },
  ],
  classroom_state: [
    { teacher_id: HOST1_ID, room_code: ROOM1, current_question_id: alphaQuestion.id, timer_end_time: null, is_class_mode: false, target_count: 0, active_unit: null, updated_at: '2026-01-01T00:00:00.000Z' },
    { teacher_id: HOST2_ID, room_code: ROOM2, current_question_id: betaQuestion.id, timer_end_time: null, is_class_mode: false, target_count: 0, active_unit: null, updated_at: '2026-01-01T00:00:00.000Z' },
  ],
  learning_logs: [],
  seq: 0,
};

// --- Node-side shared backend (single source of truth for all 3 pages) ---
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
  page.on('dialog', async (dialog) => { await dialog.accept(); });
  await page.addInitScript((state) => {
    (window as any).__E2E_STATE__ = structuredClone(state);
    (window as any).__E2E_SEED__ = structuredClone(state);
    (window as any).speechSynthesis = {
      speak: () => undefined,
      cancel: () => undefined,
      getVoices: () => [],
      onvoiceschanged: null,
    };
    (window as any).SpeechSynthesisUtterance = class { };
    (window as any).AudioContext = class {
      createOscillator() { return { connect: () => undefined, start: () => undefined, stop: () => undefined, frequency: { setValueAtTime: () => undefined } }; }
      createGain() { return { connect: () => undefined, gain: { setValueAtTime: () => undefined } }; }
      destination = {};
      currentTime = 0;
      resume() { return Promise.resolve(); }
    };
    // Bridge: adopt server state pushed by the Node route layer, then let any
    // aliased fixture channels (when present) observe the change.
    (window as any).__E2E_PUSH_STATE__ = (nextState: any) => {
      (window as any).__E2E_STATE__ = structuredClone(nextState);
      try {
        const bc = new BroadcastChannel('syntaxhunt-e2e');
        bc.postMessage({ type: 'state', state: structuredClone(nextState) });
        bc.close();
      } catch { /* ignore */ }
    };
  }, shared);
}

async function pushSharedTo(page: Page) {
  await page.evaluate((state) => {
    (window as any).__E2E_STATE__ = structuredClone(state);
    // Synthesize the realtime postgres_changes event the real backend would
    // broadcast, so already-open pages follow the current classroom_state
    // (teacher take-over included) without a navigation.
    const prev = (window as any).__E2E_LAST_STATE__ ?? (window as any).__E2E_SEED__;
    const nextRow = state.classroom_state.find((row: any) => row.teacher_id === sessionStorage.getItem('teacher_id'))
      ?? state.classroom_state.find((row: any) => row.teacher_id === (window as any).__E2E_LAST_TEACHER__);
    if (nextRow && nextRow.current_question_id) {
      const prevRow = prev?.classroom_state?.find((row: any) => row.teacher_id === nextRow.teacher_id);
      if (!prevRow || JSON.stringify(prevRow) !== JSON.stringify(nextRow)) {
        const bc = new BroadcastChannel('syntaxhunt-e2e');
        bc.postMessage({
          type: 'state',
          state: structuredClone(state),
          syncState: {
            id: nextRow.current_question_id,
            timerEndTime: nextRow.timer_end_time ?? null,
            isClassMode: nextRow.is_class_mode,
            targetCount: nextRow.target_count,
            activeUnit: nextRow.active_unit,
          },
        });
        bc.close();
        (window as any).__E2E_LAST_TEACHER__ = nextRow.teacher_id;
      }
    }
    (window as any).__E2E_LAST_STATE__ = structuredClone(state);
  }, structuredClone(shared)).catch(() => undefined);
}

async function loginAsTeacher(page: Page, email: string, password: string) {
  // Unauthenticated users have no teacher button; the analytics button is the
  // only always-rendered control that opens the auth modal, and a successful
  // login auto-opens the analytics panel (pendingShowRef) which we then close.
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

async function openAdminAndPush(page: Page, marker: string) {
  // The admin modal may already be open (e.g. left open after showing the QR
  // code); only click the teacher button when it is not.
  if (!(await page.locator('.admin-modal').isVisible().catch(() => false))) {
    await page.getByRole('button', { name: /教師備課中心/ }).click();
  }
  await expect(page.locator('.admin-modal')).toBeVisible();
  const item = page.locator('.question-item', { hasText: marker }).first();
  await expect(item).toBeVisible();
  // The question list lives in a narrow, height-constrained sidebar whose
  // fixed footer overlaps the last card at the default 720px viewport.
  // Center the card in the list's scroll container, then click its push
  // button via the matched card element (no force option).
  const pushButton = item.getByRole('button', { name: /發送給全班/ });
  await item.evaluate((el) => {
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
  });
  await pushButton.click();
}

test.describe('Classroom host handoff (3 web clients)', () => {
  test.setTimeout(120_000);

  test('QR join, host1 logout, host2 takes over, host1+host3 sync host2 bank', async ({ browser }) => {
    // Taller viewport so the admin modal's sidebar (QR button, question
    // list and footer) is not clipped under the sticky footer at 720px.
    const tallViewport = { width: 1280, height: 1100 };
    const host1Ctx: BrowserContext = await browser.newContext({ viewport: tallViewport });
    const host2Ctx: BrowserContext = await browser.newContext({ viewport: tallViewport });
    const studentCtx: BrowserContext = await browser.newContext({ viewport: tallViewport });
    const host1 = await host1Ctx.newPage();
    const host2 = await host2Ctx.newPage();
    const student3 = await studentCtx.newPage();
    await Promise.all([preparePage(host1), preparePage(host2), preparePage(student3)]);
    const pages = [host1, host2, student3];
    const bridge = async () => { await Promise.all(pages.map((p) => pushSharedTo(p))); };
    await Promise.all(pages.map((p) => installRouteMocks(p, bridge)));

    try {
      await host1.goto(`/?room=${ROOM1}`);
      await expect(host1.locator('[data-testid="room-entry"]')).toHaveCount(0);
      await expect(host1.getByText(ALPHA_TEXT).first()).toBeVisible();
      await loginAsTeacher(host1, 'host1@example.com', 'password1');
      expect(await host1.evaluate(() => sessionStorage.getItem('teacher_id'))).toBe(HOST1_ID);

      await host1.getByRole('button', { name: /教師備課中心/ }).click();
      await expect(host1.locator('.admin-modal')).toBeVisible();
      await host1.locator('.btn-show-qr').click();
      await expect(host1.locator('.qr-overlay')).toBeVisible();
      const qrUrlText = (await host1.locator('.url-hint').innerText()).trim();
      expect(qrUrlText).toContain(`room=${ROOM1}`);
      const qrUrl = new URL(qrUrlText, 'http://localhost:5173/');
      await host1.getByRole('button', { name: '關閉視窗' }).click();

      await student3.goto(qrUrl.pathname + qrUrl.search);
      await expect(student3.locator('[data-testid="room-entry"]')).toHaveCount(0);
      await expect(student3.getByText(ALPHA_TEXT).first()).toBeVisible();
      expect(await student3.evaluate(() => sessionStorage.getItem('room_code'))).toBe(ROOM1);
      expect(await student3.evaluate(() => sessionStorage.getItem('teacher_id'))).toBe(HOST1_ID);

      await openAdminAndPush(host1, 'alpha-marker');
      await expect(student3.getByText(ALPHA_TEXT).first()).toBeVisible();

      await host1.locator('.admin-modal').getByRole('button', { name: /完成備課，開始上課/ }).click();
      await expect(host1.locator('.admin-modal')).toHaveCount(0);
      await host1.getByRole('button', { name: /登出教師/ }).click();
      await expect(host1.locator('.btn-logout')).toHaveCount(0);

      await host2.goto(`/?room=${ROOM2}`);
      await expect(host2.locator('[data-testid="room-entry"]')).toHaveCount(0);
      await loginAsTeacher(host2, 'host2@example.com', 'password2');
      expect(await host2.evaluate(() => sessionStorage.getItem('teacher_id'))).toBe(HOST2_ID);
      expect(await host2.evaluate(() => sessionStorage.getItem('room_code'))).toBe(ROOM2);
      expect(new URL(host2.url()).searchParams.get('room')).toBe(ROOM2);

      await host1.goto(`/?room=${ROOM2}`);
      await expect(host1.locator('[data-testid="room-entry"]')).toHaveCount(0);
      expect(await host1.evaluate(() => sessionStorage.getItem('teacher_id'))).toBe(HOST2_ID);
      expect(await host1.evaluate(() => sessionStorage.getItem('room_code'))).toBe(ROOM2);

      await openAdminAndPush(host2, 'beta-marker');
      await expect(host2.getByText(BETA_TEXT).first()).toBeVisible();
      await expect(host1.getByText(BETA_TEXT).first()).toBeVisible({ timeout: 20_000 });

      // student3 follows the new host by scanning the new QR code
      // (re-entering ?room=ROOMHOST2), which is the product's only
      // teacher-switching path: SYNC_STATE carries only the current
      // question id within the existing teacher's bank and never updates
      // currentTeacherId, so an already-open student page still points at
      // host1 and cannot load host2's bank from the broadcast alone.
      await student3.goto(`/?room=${ROOM2}`);
      await expect(student3.locator('[data-testid="room-entry"]')).toHaveCount(0);
      await expect(student3.getByText(BETA_TEXT).first()).toBeVisible({ timeout: 20_000 });
      expect(await student3.evaluate(() => sessionStorage.getItem('teacher_id'))).toBe(HOST2_ID);
      expect(await student3.evaluate(() => sessionStorage.getItem('room_code'))).toBe(ROOM2);
      await expect(host1.getByText(ALPHA_TEXT)).toHaveCount(0);
      await expect(student3.getByText(ALPHA_TEXT)).toHaveCount(0);
    } finally {
      await Promise.allSettled([host1Ctx.close(), host2Ctx.close(), studentCtx.close()]);
    }
  });
});

