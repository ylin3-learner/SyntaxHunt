// E2E-only Supabase double, aliased in by Vite when mode === 'test'.
// Shared state is injected per page via window.__E2E_STATE__ by Playwright so
// multiple browser contexts observe one coherent fake backend (REST + auth +
// Realtime postgres_changes/presence/broadcast + functions.invoke).

type Row = Record<string, any>;

interface E2EState {
  users: Array<{ id: string; email: string; password: string }>;
  questions: Array<{ id: string; data: any; teacher_id: string; created_at: string; is_deleted: boolean }>;
  classroom_state: Array<Row>;
  learning_logs: Array<Row>;
  seq: number;
}

const getState = (): E2EState => {
  const w: any = globalThis as any;
  if (!w.__E2E_STATE__) {
    w.__E2E_STATE__ = { users: [], questions: [], classroom_state: [], learning_logs: [], seq: 0 } as E2EState;
  }
  return w.__E2E_STATE__ as E2EState;
};

let bc: BroadcastChannel | null = null;
const getBC = (): BroadcastChannel | null => {
  if (!bc && typeof BroadcastChannel !== 'undefined') bc = new BroadcastChannel('syntaxhunt-e2e');
  return bc;
};
const publishState = () => {
  try { getBC()?.postMessage({ type: 'state', state: structuredClone(getState()) }); } catch { /* ignore */ }
};

let currentUser: { id: string; email: string } | null = null;
const authListeners = new Set<(event: string, session: any) => void>();
const emitAuth = (event: string) => {
  const session = currentUser ? { access_token: currentUser.id, user: currentUser } : null;
  authListeners.forEach((cb) => cb(event, session));
};

class FakeChannel {
  topic: string;
  state: string = 'joining';
  private handlers: Array<{ type: string; filter: any; cb: (payload: any) => void }> = [];
  private presenceKey: string | null = null;
  private closed = false;
  constructor(topic: string, public opts?: any) {
    this.topic = topic;
    this.presenceKey = opts?.config?.presence?.key ?? null;
    this.wireBC();
  }
  on(type: string, filter: any, cb: (payload: any) => void) {
    this.handlers.push({ type, filter, cb });
    return this;
  }
  private fire(type: string, payload: any, filterTable?: string) {
    for (const h of this.handlers) {
      if (h.type !== type) continue;
      if (filterTable && h.filter?.table && h.filter.table !== filterTable) continue;
      h.cb(payload);
    }
  }
  private wireBC() {
    const ch = getBC();
    if (!ch) return;
    ch.addEventListener('message', (ev: MessageEvent) => {
      const msg = ev.data ?? {};
      if (msg.type === 'state') {
        let prev: E2EState;
        try { prev = structuredClone(getState()); } catch { prev = getState(); }
        // Stale-delivery guard: a late Node-side bridge delivery (older
        // updated_at) must not revert a fresher in-page write (e.g. the
        // teacher tablet's own push) back to the previous question.
        const incoming = msg.state as E2EState;
        for (const row of incoming.classroom_state ?? []) {
          const local = prev.classroom_state.find((r: Row) => r.teacher_id === row.teacher_id);
          if (local && String(row.updated_at ?? '') < String(local.updated_at ?? '')) {
            const idx = incoming.classroom_state.indexOf(row);
            incoming.classroom_state[idx] = { ...row, current_question_id: local.current_question_id, updated_at: local.updated_at };
          }
        }
        (globalThis as any).__E2E_STATE__ = incoming;
        const next = incoming;
        for (const row of next.classroom_state) {
          const old = prev.classroom_state.find((r: Row) => r.teacher_id === row.teacher_id);
          // Presence writes are NOT DB row changes: comparing raw rows would
          // fire a spurious UPDATE on every track(), making every client
          // re-fetch/re-mount the current question (wiping in-progress answers).
          const stripPresence = (r: Row) => {
            const { __presenceKey: _k, __presencePayload: _p, __presenceByKey: _by, ...rest } = r;
            return rest;
          };
          const changed = !old || JSON.stringify(stripPresence(old)) !== JSON.stringify(stripPresence(row));
          if (changed && !this.closed) {
            this.fire('postgres_changes', { eventType: 'UPDATE', new: row, old: old ?? {} }, 'classroom_state');
          }
        }
        if (!this.closed) this.firePresence();
      } else if (msg.type === 'broadcast' && msg.channel === this.topic && !this.closed) {
        this.fire('broadcast', msg.payload ?? {}, undefined);
      } else if (msg.type === 'presence' && !this.closed) {
        this.firePresence();
      }
    });
  }
  private firePresence() {
    this.fire('presence', { presenceState: this.presenceState() }, undefined);
  }
  subscribe(cb?: (status: string, err?: any) => void) {
    queueMicrotask(() => {
      if (this.closed) { this.state = 'closed'; cb?.('CHANNEL_ERROR'); return; }
      // Mirror real realtime-js: channel.state reaches 'joined' before the
      // SUBSCRIBED callback fires, so presence track() guards pass.
      this.state = 'joined';
      cb?.('SUBSCRIBED');
      this.firePresence();
    });
    return this;
  }
  async track(payload: any) {
    if (this.presenceKey) {
      const state = getState();
      const m = this.topic.match(/classroom_sync_(.+)/);
      const teacherId = m?.[1];
      if (teacherId) {
        let row = state.classroom_state.find((r: Row) => r.teacher_id === teacherId);
        if (!row) {
          row = { teacher_id: teacherId, room_code: null, current_question_id: null, timer_end_time: null, is_class_mode: false, target_count: 0, active_unit: null };
          state.classroom_state.push(row);
        }
        // Presence is per presence-key (Supabase semantics): one client's
        // track() must NOT clobber another client's payload. Store a map.
        row.__presenceByKey = { ...(row.__presenceByKey ?? {}), [this.presenceKey]: payload };
        row.__presenceKey = this.presenceKey;
        row.__presencePayload = payload;
      }
    }
    publishState();
    return 'ok';
  }
  send(msg: any) {
    try { getBC()?.postMessage({ type: 'broadcast', channel: this.topic, event: msg?.event, payload: msg?.payload }); } catch { /* ignore */ }
    this.fire('broadcast', msg?.payload ?? {}, undefined);
    return Promise.resolve('ok');
  }
  presenceState() {
    const state = getState();
    const result: Record<string, any[]> = {};
    for (const r of state.classroom_state) {
      if (`classroom_sync_${r.teacher_id}` !== this.topic) continue;
      const byKey = r.__presenceByKey ?? (r.__presenceKey ? { [r.__presenceKey]: r.__presencePayload } : {});
      for (const [key, payload] of Object.entries<any>(byKey)) {
        result[key] = [{ ...(payload ?? { status: 'answering' }) }];
      }
    }
    return result;
  }
  unsubscribe() { this.closed = true; this.state = 'closed'; return Promise.resolve('ok'); }
}

class QueryBuilder {
  private table: string;
  private filters: Array<{ col: string; val: any }> = [];
  private orderCol: string | null = null;
  private orderAsc = true;
  private selectCols: string | null = null;
  private mode: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
  private payload: any = null;
  private upsertOpts: any = null;
  private singleMode: 'none' | 'single' | 'maybeSingle' = 'none';
  constructor(table: string) { this.table = table; }
  select(cols?: string) { this.selectCols = cols ?? '*'; return this; }
  eq(col: string, val: any) { this.filters.push({ col, val }); return this; }
  neq(col: string, val: any) { this.filters.push({ col, val }); return this; }
  order(col: string, opts?: { ascending?: boolean }) { this.orderCol = col; this.orderAsc = opts?.ascending !== false; return this; }
  limit() { return this; }
  range() { return this; }
  single() { this.singleMode = 'single'; return this; }
  maybeSingle() { this.singleMode = 'maybeSingle'; return this; }
  insert(rows: any) { this.mode = 'insert'; this.payload = rows; return this; }
  upsert(rows: any, opts?: any) { this.mode = 'upsert'; this.payload = rows; this.upsertOpts = opts; return this; }
  update(obj: any) { this.mode = 'update'; this.payload = obj; return this; }
  delete() { this.mode = 'delete'; return this; }
  then<TResult1 = { data: any; error: any }, TResult2 = never>(
    onfulfilled?: ((value: { data: any; error: any }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected) as PromiseLike<TResult1 | TResult2>;
  }
  catch(onR?: any) { return this.execute().catch(onR); }
  finally(cb?: any) { return this.execute().finally(cb); }
  private rows(): Row[] {
    const state = getState();
    const table = (state as any)[this.table] as Row[] | undefined;
    return Array.isArray(table) ? table : [];
  }
  private matches(row: Row) {
    return this.filters.every((f) => {
      const v = row[f.col];
      return v === f.val || String(v) === String(f.val);
    });
  }
  private async execute(): Promise<{ data: any; error: any }> {
    const state = getState();
    if (this.mode === 'insert' || this.mode === 'upsert') {
      const incoming = Array.isArray(this.payload) ? this.payload : [this.payload];
      const table = this.rows();
      const inserted: Row[] = [];
      for (const raw of incoming) {
        const row: Row = { ...raw };
        if (this.table === 'questions' && !row.created_at) row.created_at = new Date(Date.now() + state.seq++).toISOString();
        if (this.table === 'questions' && row.teacher_id === undefined && row.data?.teacher_id) row.teacher_id = row.data.teacher_id;
        const conflictKey = this.table === 'classroom_state' ? 'teacher_id' : 'id';
        const idx = table.findIndex((r: Row) => String(r[conflictKey]) === String(row[conflictKey]));
        if (this.mode === 'upsert' && idx !== -1) table[idx] = { ...table[idx], ...row };
        else if (idx !== -1 && this.mode === 'insert' && this.table === 'questions') { /* duplicate: ignore */ }
        else table.push(row);
        inserted.push(row);
      }
      publishState();
      return this.finish(inserted.length ? inserted : null);
    }
    if (this.mode === 'update') {
      const table = this.rows();
      const updated: Row[] = [];
      for (const row of table) {
        if (this.matches(row)) { Object.assign(row, this.payload); updated.push(row); }
      }
      publishState();
      return this.finish(updated.length ? updated : null);
    }
    if (this.mode === 'delete') {
      const table = this.rows();
      (state as any)[this.table] = table.filter((r: Row) => !this.matches(r));
      publishState();
      return this.finish(null);
    }
    let out = this.rows().filter((r: Row) => this.matches(r));
    if (this.table === 'questions') out = out.filter((r: Row) => r.is_deleted !== true);
    if (this.orderCol) {
      const col = this.orderCol;
      const asc = this.orderAsc;
      out = [...out].sort((a, b) => {
        const cmp = String(a[col]).localeCompare(String(b[col]));
        return asc ? cmp : -cmp;
      });
    }
    let data: any = out.map((r: Row) => ({ ...r }));
    if (this.selectCols && this.selectCols !== '*') {
      const cols = this.selectCols.split(',').map((s) => s.trim()).filter(Boolean);
      data = data.map((r: Row) => { const o: Row = {}; for (const c of cols) o[c] = r[c]; return o; });
    }
    return this.finish(data);
  }
  private finish(data: any): { data: any; error: any } {
    if (this.singleMode === 'single') {
      const arr = Array.isArray(data) ? data : data ? [data] : [];
      if (!arr.length) return { data: null, error: { message: 'JSON object requested, multiple (or no) rows returned' } };
      return { data: arr[0], error: null };
    }
    if (this.singleMode === 'maybeSingle') {
      const arr = Array.isArray(data) ? data : data ? [data] : [];
      return { data: arr[0] ?? null, error: null };
    }
    return { data, error: null };
  }
}


const ok = (data: any) => ({ data, error: null });
const err = (message: string) => ({ data: null, error: { message } });

function teacherIdFromAuthHeader(authHeader?: string | null): string | null {
  if (!authHeader) return null;
  const token = authHeader.replace(/^Bearer\s+/i, '');
  const state = getState();
  const byToken = state.users.find((u) => u.id === token);
  if (byToken) return byToken.id;
  if (token && token !== 'e2e-token') return token;
  return currentUser?.id ?? null;
}

const authApi = {
  async signInWithPassword({ email, password }: { email: string; password: string }) {
    const state = getState();
    let user = state.users.find((u) => u.email === email && u.password === password);
    if (!user) {
      user = { id: email.split('@')[0].replace(/[^a-zA-Z0-9_-]/g, '') || 'teacher', email, password };
      state.users.push(user);
      publishState();
    }
    currentUser = { id: user.id, email: user.email };
    emitAuth('SIGNED_IN');
    return ok({ user: currentUser, session: { access_token: user.id, user: currentUser } });
  },
  async signUp({ email, password }: { email: string; password: string }) {
    const state = getState();
    let user = state.users.find((u) => u.email === email);
    if (!user) {
      user = { id: email.split('@')[0].replace(/[^a-zA-Z0-9_-]/g, ''), email, password };
      state.users.push(user);
      publishState();
    }
    currentUser = { id: user.id, email: user.email };
    emitAuth('SIGNED_IN');
    return ok({ user: currentUser, session: { access_token: user.id, user: currentUser } });
  },
  async signOut() { currentUser = null; emitAuth('SIGNED_OUT'); return ok(null); },
  async getUser() { return ok({ user: currentUser }); },
  async getSession() {
    if (!currentUser) return ok({ session: null });
    return ok({ session: { access_token: currentUser.id, user: currentUser } });
  },
  onAuthStateChange(cb: (event: string, session: any) => void) {
    authListeners.add(cb);
    queueMicrotask(() => cb('INITIAL_SESSION', currentUser ? { access_token: currentUser.id, user: currentUser } : null));
    return { data: { subscription: { unsubscribe: () => authListeners.delete(cb) } } };
  },
};

const functionsApi = {
  async invoke(name: string, opts?: any) {
    const state = getState();
    if (name !== 'teacher-action') return ok({});
    const body = opts?.body ?? {};
    const headers = opts?.headers ?? {};
    const authHeader = headers.Authorization ?? headers.authorization ?? null;
    let teacherId = teacherIdFromAuthHeader(authHeader) ?? currentUser?.id ?? null;
    if (!teacherId && body?.payload?.classroomId) {
      const roomRow = state.classroom_state.find((r: Row) => r.room_code === body.payload.classroomId);
      teacherId = roomRow?.teacher_id ?? null;
    }
    if (!teacherId) return err('Unauthorized');
    const { action, payload } = body;
    let row = state.classroom_state.find((r: Row) => r.teacher_id === teacherId);
    if (!row) {
      row = { teacher_id: teacherId, room_code: null, current_question_id: null, timer_end_time: null, is_class_mode: false, target_count: 0, active_unit: null, updated_at: new Date().toISOString() };
      state.classroom_state.push(row);
    }
    const ensureRoom = () => {
      if (!row.room_code) row.room_code = ('ROOM' + String(teacherId).slice(0, 8).toUpperCase()).slice(0, 12);
    };
    if (action === 'PUSH_QUESTION') {
      row.current_question_id = payload?.questionId ?? null;
      row.timer_end_time = payload?.timerEndTime ?? null;
      ensureRoom();
      row.updated_at = new Date().toISOString();
      publishState();
      return ok({ roomCode: row.room_code });
    }
    if (action === 'ADD_TIME') {
      row.timer_end_time = payload?.newEndTime ?? null;
      row.updated_at = new Date().toISOString();
      publishState();
      return ok({});
    }
    if (action === 'UPDATE_SETTINGS') {
      row.is_class_mode = payload?.isClassMode ?? row.is_class_mode;
      row.target_count = payload?.targetCount ?? row.target_count;
      ensureRoom();
      row.updated_at = new Date().toISOString();
      publishState();
      return ok({ roomCode: row.room_code });
    }
    if (action === 'SET_ACTIVE_UNIT') {
      row.active_unit = payload?.unit ?? null;
      row.updated_at = new Date().toISOString();
      publishState();
      return ok({});
    }
    return ok({});
  },
};

const channelInstances: FakeChannel[] = [];

class FakeClient {
  auth = authApi;
  functions = functionsApi;
  from(table: string) { return new QueryBuilder(table); }
  channel(name: string, opts?: any) { const c = new FakeChannel(name, opts); channelInstances.push(c); return c; }
  removeChannel(ch: FakeChannel) { ch?.unsubscribe?.(); return Promise.resolve('ok'); }
  getChannels() { return channelInstances.filter((c) => !(c as any).closed); }
}

export function createClient(_url: string, _key: string, _opts?: any) { return new FakeClient(); }
export type RealtimeChannel = FakeChannel;
export default { createClient };

