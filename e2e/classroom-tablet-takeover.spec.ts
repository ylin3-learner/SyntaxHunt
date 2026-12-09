import { test, expect, type BrowserContext, type Page, type Route } from '@playwright/test';

const HOST1_ID = 'hostone1';
const ROOM1 = 'ROOMHOST1';
// Real-world scenario: one teacher account, whiteboard -> student tablets sync
// the bank, then the teacher tablet takes over control of BOTH displays.
const buildQuestion = {
  id: 'q-build',
  type: 'grammar',
  ui_mode: 'BUILD',
  canvas_mode: 'BUILD',
  targetNoun: 'The baker',
  antecedent: { noun: 'The baker', number: 'singular', person: 'person' },
  correctAnswer: ['The', 'baker', 'build-marker'],
  chunks: [
    { id: 'q-build-1', text: 'The', draggable: true },
    { id: 'q-build-2', text: 'baker', draggable: true },
    { id: 'q-build-3', text: 'build-marker', draggable: true },
  ],
  grammarFeature: {
    relative: { label: 'build-marker', tiles: ['build-marker'], correctAnswer: ['build-marker'] },
    preposition: { label: 'in a box', tiles: ['in', 'a', 'box'], correctAnswer: ['in', 'a', 'box'] },
  },
  explanation: { title: 'E2E', desc: 'build-marker' },
};
const reduceQuestion = {
  id: 'q-reduce',
  type: 'grammar',
  ui_mode: 'REDUCE',
  canvas_mode: 'REDUCE',
  targetNoun: 'The writer reduce-marker',
  antecedent: { noun: 'The writer reduce-marker', number: 'singular', person: 'person' },
  contextCloze: { prefix: 'The writer reduce-marker', suffix: 'is Mr. Lee.' },
  correctAnswer: ['with', 'a dictionary'],
  chunks: [
    { id: 'q-reduce-1', text: 'who', draggable: true },
    { id: 'q-reduce-2', text: 'is', draggable: true },
    { id: 'q-reduce-3', text: 'carrying', draggable: true },
    { id: 'q-reduce-4', text: '[a dictionary]', draggable: true, isTargetKeep: true },
    { id: 'q-reduce-5', text: 'with', draggable: false, isTargetKeep: true },
  ],
  grammarFeature: {
    relative: { label: 'who is carrying', tiles: ['who', 'is', 'carrying'], correctAnswer: ['who', 'is', 'carrying'] },
    preposition: { label: 'with a dictionary', tiles: ['with', 'a', 'dictionary'], correctAnswer: ['with', 'a dictionary'] },
  },
  explanation: { title: 'E2E', desc: 'reduce-marker' },
};
const chunkQuestion = {
  id: 'q-chunk',
  type: 'chunk',
  ui_mode: 'BUILD',
  canvas_mode: 'BUILD',
  targetNoun: 'The chunk-marker boy',
  antecedent: { noun: 'The chunk-marker boy', number: 'singular', person: 'person' },
  chunks: [
    { id: 'q-chunk-1', text: 'The', draggable: true },
    { id: 'q-chunk-2', text: 'chunk-marker', draggable: true },
  ],
  correctAnswer: ['The', 'chunk-marker'],
  previewData: {
    targetImage: '',
    targetNoun: 'The chunk-marker boy',
    chunkText: 'The chunk-marker boy',
    chunkZh: 'chunk-zh-meaning',
    quizOptions: [
      { text: 'The chunk-marker boy', isCorrect: true },
      { text: 'A chunk boy', isCorrect: false },
      { text: 'Chunk boys', isCorrect: false },
    ],
  },
  explanation: { title: 'E2E', desc: 'chunk-marker' },
};
const contrastQuestion = {
  id: 'q-contrast',
  type: 'contrast',
  ui_mode: 'BUILD',
  canvas_mode: 'BUILD',
  targetNoun: 'cat-contrast-marker',
  antecedent: { noun: 'cat-contrast-marker', number: 'singular', person: 'person' },
  correctAnswer: ['cat-contrast-marker'],
  chunks: [{ id: 'q-contrast-1', text: 'cat-contrast-marker', draggable: true }],
  contrastData: {
    chineseSentence: '穿紅衣的貓在睡覺',
    chineseHighlight: '穿紅衣的',
    modifierImage: '',
    nounImage: '',
    layout: 'modifier-right',
  },
  grammarFeature: {
    relative: { label: 'in-red-clothes', tiles: ['in-red-clothes'], correctAnswer: ['in-red-clothes'] },
    preposition: { label: 'in red', tiles: ['in', 'red'], correctAnswer: ['in', 'red'] },
  },
  explanation: { title: 'E2E', desc: 'contrast-marker' },
};
const standardQuestion = {
  id: 'q-standard',
  type: 'standard',
  mode: 'build',
  ui_mode: 'BUILD',
  canvas_mode: 'BUILD',
  targetNoun: 'The standard-marker girl',
  antecedent: { noun: 'The standard-marker girl', number: 'singular', person: 'person' },
  enabledStages: ['input', 'macro', 'micro', 'noticing'],
  correctAnswer: ['The', 'standard-marker', 'girl'],
  chunks: [
    { id: 'q-standard-1', text: 'The', draggable: true },
    { id: 'q-standard-2', text: 'standard-marker', draggable: true },
    { id: 'q-standard-3', text: 'girl', draggable: true },
  ],
  grammarFeature: {
    relative: { label: 'who-loves-books', tiles: ['who', 'loves', 'books'], correctAnswer: ['who', 'loves', 'books'] },
    preposition: { label: 'in a library', tiles: ['in', 'a', 'library'], correctAnswer: ['in', 'a', 'library'] },
  },
  inputData: {
    audioText: 'The standard-marker girl loves books.',
    options: [
      { image: '', text: 'standard-correct', isCorrect: true },
      { image: '', text: 'standard-wrong', isCorrect: false },
    ],
  },
  noticingData: {
    examples: ['The standard-marker girl loves books.'],
    question: 'Which word marks the standard question?',
    options: [
      { text: 'standard-noticing-correct', isCorrect: true },
      { text: 'other', isCorrect: false },
    ],
    explanation: 'standard-noticing-explanation',
  },
  explanation: { title: 'E2E', desc: 'standard-marker' },
};
// Bank order (sortOrder): standard sits in the middle so completing its
// noticing stage advances locally instead of landing on the summary screen.
const bankQuestions = [buildQuestion, standardQuestion, reduceQuestion, chunkQuestion, contrastQuestion];

const seedState = {
  users: [
    { id: HOST1_ID, email: 'host1@example.com', password: 'password1' },
  ],
  questions: bankQuestions.map((q, i) => ({
    id: q.id,
    data: { ...q, teacher_id: HOST1_ID, sortOrder: i },
    teacher_id: HOST1_ID,
    created_at: `2026-01-01T00:00:0${i}.000Z`,
    is_deleted: false,
  })),
  classroom_state: [
    { teacher_id: HOST1_ID, room_code: ROOM1, current_question_id: buildQuestion.id, timer_end_time: null, is_class_mode: false, target_count: 0, active_unit: null, updated_at: '2026-01-01T00:00:00.000Z' },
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
  page.on('dialog', async (dialog) => {
    await dialog.accept();
  });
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
    // Bridge: deliver server state over BroadcastChannel only. Never assign
    // window.__E2E_STATE__ here — the fixture channel handler diffs
    // prev-vs-next to synthesize postgres_changes, so pre-assigning the
    // next state would make the diff empty and swallow the event.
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
  // The browser runs the aliased in-page fixture, whose own state is the
  // per-page source of truth. NEVER overwrite window.__E2E_STATE__ here:
  // the fixture channel handler diffs prev-vs-next to synthesize the
  // postgres_changes event, so pre-assigning the next state would make
  // the diff always empty and the push would silently vanish. Instead,
  // deliver the server state over BroadcastChannel and let the fixture
  // handler adopt it and fire the realtime event.
  await page.evaluate((state) => {
    const bc = new BroadcastChannel('syntaxhunt-e2e');
    bc.postMessage({ type: 'state', state: structuredClone(state) });
    setTimeout(() => bc.close(), 500);
  }, structuredClone(shared)).catch(() => undefined);
}

async function syncFromTablet(tablet: Page, pages: Page[], expectedQuestionId: string, maxAttempts = 40) {
  // Tablet pushes run against its own in-page fixture state (the REST
  // route layer never sees them), so poll the tablet until its state
  // shows the pushed question, then promote that state to the Node-side
  // `shared` truth and deliver it to every display page.
  let lastSeen = 'none';
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    // JSON round-trip instead of structuredClone: the fixture state may
    // hold un-cloneable values (DataCloneError), and only the plain-data
    // slices need to reach the Node-side `shared` truth.
    const tabletState = await tablet.evaluate(() => JSON.parse(JSON.stringify((window as any).__E2E_STATE__)));
    const row = tabletState?.classroom_state?.find((r: any) => r.teacher_id === HOST1_ID);
    lastSeen = String(row?.current_question_id ?? 'none');
    if (row?.current_question_id === expectedQuestionId) {
      shared.users = tabletState.users;
      shared.questions = tabletState.questions;
      shared.classroom_state = tabletState.classroom_state;
      shared.learning_logs = tabletState.learning_logs;
      shared.seq = tabletState.seq;
      await Promise.all(pages.map((p) => pushSharedTo(p)));
      return;
    }
    await tablet.waitForTimeout(250);
  }
  throw new Error(`tablet fixture state never showed classroom_state.current_question_id=${expectedQuestionId} (lastSeen=${lastSeen})`);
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
// Push click can be swallowed once (sidebar scroll settle / edit-form focus):
// verify the tablet fixture state flipped, retry the click once if not.
async function pushViaAdmin(tablet: Page, pages: Page[], marker: string, questionId: string) {
  for (let attempt = 0; attempt < 2; attempt++) {
    await openAdminAndPush(tablet, marker);
    try {
      await syncFromTablet(tablet, pages, questionId, 16);
      return;
    } catch (e) {
      if (attempt === 1) throw e;
    }
  }
}

async function expectProgress(page: Page, label: string) {
  await expect(page.locator('.progress-bar')).toContainText(label, { timeout: 20_000 });
}

// The whiteboard/tablet are display clients: a student's local success
// (success-bg, filled slots) never mirrors onto them. What syncs is
// presence: trackCompleted() publishes {status:'completed'}, which the
// fixture stores on the classroom_state row as __presencePayload.
// Canvas success fires ~1.5s before handleSuccess/trackCompleted, so
// wait for the STUDENT page to report completed presence first, then
// the cross-page state sync, then assert the display page observes it.
async function expectPresenceCompleted(page: Page, expectedPage?: Page) {
  const reader = async (p: Page) => p.evaluate(() => {
    const row = (window as any).__E2E_STATE__?.classroom_state?.find((r: any) => r.teacher_id === 'hostone1');
    if (!row) return null;
    // Presence is per-key; the student's completed entry is the synced signal.
    const byKey = row.__presenceByKey ?? {};
    if (Object.values<any>(byKey).some((v) => v?.status === 'completed')) return 'completed';
    return row.__presencePayload?.status ?? null;
  });
  await expect.poll(() => reader(expectedPage ?? page), { timeout: 20_000 }).toBe('completed');
  if (expectedPage) {
    await expect.poll(() => reader(page), { timeout: 20_000 }).toBe('completed');
  }
}

async function solveBuild(page: Page, tokens: string[]) {
  for (const [i, token] of tokens.entries()) {
    await page.locator('.word-bank .tile', { hasText: token }).first().click();
    await expect(page.locator('.answer-area .tile')).toHaveCount(i + 1, { timeout: 10_000 });
  }
  await page.locator('.check-answer-button').click();
  // success-bg is bound on the inner .answer-area, not the section.
  await expect(page.locator('.answer-area')).toHaveClass(/success-bg/, { timeout: 20_000 });
}

async function solveReduce(page: Page) {
  for (let i = 0; i < 3; i++) {
    await page.locator('.removable-word').first().click();
  }
  await expect(page.locator('.target-word')).toHaveCount(2);
  await page.locator('.target-word .reorder-btn').first().click();
  await expect(page.locator('.reduce-sentence-mode')).toHaveClass(/success-bg/, { timeout: 20_000 });
}

async function solveChunk(page: Page) {
  await expect(page.locator('.quiz-btn')).toHaveCount(3);
  await page.locator('.quiz-btn', { hasText: 'The chunk-marker boy' }).click();
  await expect(page.locator('.quiz-btn.is-success')).toBeVisible();
}

async function dragPieceToSlot(page: Page, piece: ReturnType<Page['locator']>, slotIndex: 0 | 1) {
  const board = page.locator('.puzzle-board');
  const boardBox = await board.boundingBox();
  if (!boardBox) throw new Error('puzzle board not visible');
  const pieceBox = await piece.boundingBox();
  if (!pieceBox) throw new Error('puzzle piece not visible');
  const startX = pieceBox.x + pieceBox.width / 2;
  const startY = pieceBox.y + pieceBox.height / 2;
  // Slots are positioned by left: 180px (A) / 320px (B) inside the board.
  const targetX = boardBox.x + (slotIndex === 0 ? 180 : 320) + 60;
  const targetY = startY;
  const steps = 24;
  // ContrastPuzzle measures drag distance in client px against the board's
  // own 180/320 slot offsets, so move in several pointermove steps and let
  // the final position land within the slot's hover band.
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(startX + ((targetX - startX) * i) / steps, startY);
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(60);
  await page.mouse.up();
}

async function solveContrast(page: Page) {
  await expect(page.locator('.puzzle-board')).toBeVisible();
  await expect(page.locator('.slot-text').first()).toBeVisible();
  // layout = modifier-right -> noun in A (0), modifier in B (1)
  const nounPiece = page.locator('.puzzle-piece').nth(1);
  const modifierPiece = page.locator('.puzzle-piece').nth(0);
  await dragPieceToSlot(page, nounPiece, 0);
  await expect(page.locator('.slot').first()).toHaveClass(/filled/);
  await dragPieceToSlot(page, modifierPiece, 1);
  await expect(page.locator('.explanation-card')).toBeVisible({ timeout: 20_000 });
  await page.locator('.btn-continue').click();
  // Local success with class mode off advances to the success stage.
  await expect(page.locator('.progress-bar')).toContainText('第 5 / 5 關');
}


async function solveStandard(page: Page) {
  await expect(page.locator('.option-card')).toHaveCount(2, { timeout: 20_000 });
  await page.locator('.option-card', { hasText: 'standard-correct' }).click();
  await expect(page.locator('[data-test="canvas-bg"]')).toBeVisible({ timeout: 20_000 });
    await page.locator('[data-test="draggable-block"]').click();
  await page.locator('[data-test="drop-zone"]').click();
  await expect(page.locator('.magnetic-canvas')).toBeVisible({ timeout: 20_000 });
  // micro (BUILD): click tiles in order, no explicit check needed
  await solveBuildOnStandard(page);
  await expect(page.locator('.noticing-board')).toBeVisible({ timeout: 20_000 });
  // noticing: correct answer then continue. Noticing-complete advances the
  // local student's flow to the next question (reduce, idx=2) — only the
  // teacher's push switches the shared question, so the display stays on
  // the standard question until the next push.
  await page.locator('.option-btn', { hasText: 'standard-noticing-correct' }).click();
  await page.locator('.btn-continue').click();
  await expect(page.locator('.progress-bar')).toContainText('第 3 / 5 關');
}

async function solveBuildOnStandard(page: Page) {
  for (const [i, token] of ['The', 'standard-marker', 'girl'].entries()) {
    await page.locator('.word-bank .tile', { hasText: token }).first().click();
    await expect(page.locator('.answer-area .tile')).toHaveCount(i + 1, { timeout: 10_000 });
  }
  await page.locator('.check-answer-button').click();
  // success-bg is bound on the inner .answer-area, not the section.
  await expect(page.locator('.answer-area')).toHaveClass(/success-bg/, { timeout: 20_000 });
}

test.describe('Teacher tablet takeover (same account, 3 clients)', () => {
  test.setTimeout(240_000);

  test('whiteboard logout keeps display sync; tablet pushes non-linear order; every question renders and interacts', async ({ browser }) => {
    const viewport = { width: 1280, height: 1100 };
    const whiteboardCtx = await browser.newContext({ viewport });
    const tabletCtx = await browser.newContext({ viewport });
    const studentCtx = await browser.newContext({ viewport });
    const whiteboard = await whiteboardCtx.newPage();
    const tablet = await tabletCtx.newPage();
    const student = await studentCtx.newPage();
    await Promise.all([preparePage(whiteboard), preparePage(tablet), preparePage(student)]);
    const pages = [whiteboard, tablet, student];
    const bridge = async () => { await Promise.all(pages.map((p) => pushSharedTo(p))); };
    await Promise.all(pages.map((p) => installRouteMocks(p, bridge)));

    try {
      // Act 1: teacher opens the admin on the SMART WHITEBOARD and shows QR.
      await whiteboard.goto(`/?room=${ROOM1}`);
      await expect(whiteboard.locator('[data-testid="room-entry"]')).toHaveCount(0);
      await expect(whiteboard.locator('.word-bank .tile', { hasText: 'build-marker' }).first()).toBeVisible();
      await loginAsTeacher(whiteboard, 'host1@example.com', 'password1');
      expect(await whiteboard.evaluate(() => sessionStorage.getItem('teacher_id'))).toBe(HOST1_ID);

      await whiteboard.getByRole('button', { name: /教師備課中心/ }).click();
      await expect(whiteboard.locator('.admin-modal')).toBeVisible();
      await whiteboard.locator('.btn-show-qr').click();
      await expect(whiteboard.locator('.qr-overlay')).toBeVisible();
      const qrUrlText = (await whiteboard.locator('.url-hint').innerText()).trim();
      expect(qrUrlText).toContain(`room=${ROOM1}`);
      const qrUrl = new URL(qrUrlText, 'http://localhost:5173/');
      await whiteboard.getByRole('button', { name: '關閉視窗' }).click();

      // Act 2: student tablet scans the QR and syncs the teacher's whole bank.
      await student.goto(qrUrl.pathname + qrUrl.search);
      await expect(student.locator('[data-testid="room-entry"]')).toHaveCount(0);
      await expect(student.locator('.word-bank .tile', { hasText: 'build-marker' }).first()).toBeVisible();
      expect(await student.evaluate(() => sessionStorage.getItem('room_code'))).toBe(ROOM1);
      expect(await student.evaluate(() => sessionStorage.getItem('teacher_id'))).toBe(HOST1_ID);
      await expectProgress(student, '第 1 / 5 關');

      // Act 3: whiteboard logs out but STAYS on the page as a display.
      await whiteboard.locator('.admin-modal').getByRole('button', { name: /完成備課，開始上課/ }).click();
      await expect(whiteboard.locator('.admin-modal')).toHaveCount(0);
      await whiteboard.getByRole('button', { name: /登出教師/ }).click();
      await expect(whiteboard.locator('.btn-logout')).toHaveCount(0);
      // Display keeps rendering the current question after logout.
      await expect(whiteboard.locator('.word-bank .tile', { hasText: 'build-marker' }).first()).toBeVisible();
      await expectProgress(whiteboard, '第 1 / 5 關');
      // Act 4: teacher TABLET logs in with the SAME account and opens admin.
      // The tablet joins by room code, not by scanning a QR.
      await tablet.goto(`/?room=${ROOM1}`);
      await expect(tablet.locator('[data-testid="room-entry"]')).toHaveCount(0);
      await loginAsTeacher(tablet, 'host1@example.com', 'password1');
      expect(await tablet.evaluate(() => sessionStorage.getItem('teacher_id'))).toBe(HOST1_ID);
      expect(await tablet.evaluate(() => sessionStorage.getItem('room_code'))).toBe(ROOM1);
      await tablet.getByRole('button', { name: /教師備課中心/ }).click();
      await expect(tablet.locator('.admin-modal')).toBeVisible();
      await expect(tablet.locator('.question-item')).toHaveCount(5);
      // Bank order check: sidebar lists questions in sortOrder.
      await expect(tablet.locator('.question-item').nth(0)).toContainText('build-marker');
      await expect(tablet.locator('.question-item').nth(1)).toContainText('standard-marker');
      await expect(tablet.locator('.question-item').nth(4)).toContainText('contrast-marker');

      // Act 5: non-linear push order Q3(reduce) -> Q1(build) -> Q5(contrast)
      // -> Q4(chunk) -> Q2(standard). Each push must sync BOTH displays.
      await pushViaAdmin(tablet, pages, 'reduce-marker', 'q-reduce');
      await expectProgress(tablet, '第 3 / 5 關');
      await expectProgress(whiteboard, '第 3 / 5 關');
      await expectProgress(student, '第 3 / 5 關');
      await expect(whiteboard.locator('.target-word')).toHaveCount(2);
      await expect(student.locator('.target-word')).toHaveCount(2);
      await solveReduce(student);
      await expectPresenceCompleted(student);
      await syncFromTablet(student, pages, 'q-reduce');
      await expectPresenceCompleted(whiteboard);

      await pushViaAdmin(tablet, pages, 'build-marker', 'q-build');
      await expectProgress(tablet, '第 1 / 5 關');
      await expectProgress(whiteboard, '第 1 / 5 關');
      await expectProgress(student, '第 1 / 5 關');
      await solveBuild(student, ['The', 'baker', 'build-marker']);
      await expectPresenceCompleted(student);
      await syncFromTablet(student, pages, 'q-build');
      await expectPresenceCompleted(whiteboard);

      await pushViaAdmin(tablet, pages, 'contrast-marker', 'q-contrast');
      await expectProgress(tablet, '第 5 / 5 關');
      await expectProgress(whiteboard, '第 5 / 5 關');
      await expectProgress(student, '第 5 / 5 關');
      await expect(whiteboard.locator('.puzzle-board')).toBeVisible();
      await expect(student.locator('.puzzle-board')).toBeVisible();
      await solveContrast(student);
      await expectPresenceCompleted(student);
      await syncFromTablet(student, pages, 'q-contrast');
      await expectPresenceCompleted(tablet);

      await pushViaAdmin(tablet, pages, 'chunk-marker', 'q-chunk');
      await expectProgress(tablet, '第 4 / 5 關');
      await expectProgress(whiteboard, '第 4 / 5 關');
      await expectProgress(student, '第 4 / 5 關');
      await expect(whiteboard.locator('.quiz-btn')).toHaveCount(3);
      await solveChunk(student);
      // Chunk success advances the student locally to the NEXT bank question,
      // while the tablet/whiteboard stay on the pushed question. Lock in this
      // shipped behavior explicitly.
      await expectProgress(student, '第 5 / 5 關');

      await pushViaAdmin(tablet, pages, 'standard-marker', 'q-standard');
      await expectProgress(tablet, '第 2 / 5 關');
      await expectProgress(whiteboard, '第 2 / 5 關');
      await expectProgress(student, '第 2 / 5 關');
      await expect(student.locator('.option-card')).toHaveCount(2);
      await expect(whiteboard.locator('.option-card')).toHaveCount(2);
      await solveStandard(student);
      await expect(whiteboard.locator('.option-card')).toHaveCount(2);

      // Final state: all three clients still share teacher + room identity,
      // and the whiteboard remains logged out as a pure display.
      expect(await whiteboard.evaluate(() => sessionStorage.getItem('teacher_id'))).toBe(HOST1_ID);
      expect(await whiteboard.evaluate(() => sessionStorage.getItem('room_code'))).toBe(ROOM1);
      expect(await student.evaluate(() => sessionStorage.getItem('teacher_id'))).toBe(HOST1_ID);
      expect(await tablet.evaluate(() => sessionStorage.getItem('teacher_id'))).toBe(HOST1_ID);
      await expect(whiteboard.locator('.btn-logout')).toHaveCount(0);
    } finally {
      await Promise.allSettled([whiteboardCtx.close(), tabletCtx.close(), studentCtx.close()]);
    }
  });
});

