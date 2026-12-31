import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

const HTML_PATH = path.resolve('public/wish-island-3d.html');
const html = fs.readFileSync(HTML_PATH, 'utf8');

function loadCore() {
  const match = html.match(/<script id="wish-island-core">([\s\S]*?)<\/script>/);
  assert.ok(match, 'Expected decoupled <script id="wish-island-core"> block');
  const ctx: Record<string, any> = { console, Math, Date, Set, Map, JSON, Object, Array, Number, String, Boolean, RegExp, Error, Promise, setTimeout, clearTimeout };
  ctx.globalThis = ctx;
  vm.runInNewContext(match[1], ctx, { filename: 'wish-island-3d-core.js' });
  assert.ok(ctx.WishIsland3DCore);
  return ctx.WishIsland3DCore;
}

function makeMemStore(initial: Record<string, string> = {}) {
  const m = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => { m.set(k, String(v)); },
    removeItem: (k: string) => { m.delete(k); },
    dump: () => Object.fromEntries(m.entries())
  };
}

test('single-file & new feature constraints', () => {
  const urls = (html.match(/https?:\/\/[^\s"'<>]+/g) || []).filter(u => u !== 'http://www.w3.org/2000/svg');
  assert.ok(urls.length >= 1);
  const allowedUrls = new Set([
    'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js',
    'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm',
    'https://awvkfslqdpztqhrpaybn.supabase.co',
    'https://schema.org',
    'https://ISI_DOMAIN_PUBLIK_KAMU/',
    'https://ISI_DOMAIN_PUBLIK_KAMU/og-panorama.png',
    'https://nama-proyek.supabase.co'
  ]);
  for (const u of urls) assert.ok(allowedUrls.has(u), `Unexpected external URL: ${u}`);
  assert.equal(/service_role/i.test(html), false, 'Must never reference service_role key');
  assert.equal(/\.from\s*\(\s*['"]wishes['"]\s*\)/.test(html), false, 'Must never query wishes table directly');
  assert.equal(/\.channel\s*\(/.test(html), false, 'Must not subscribe to Realtime channels');

  assert.equal(/OrbitControls|EffectComposer|UnrealBloomPass/i.test(html), false, 'Must not import Three.js addons');
  assert.equal(/backdrop-filter\s*:/i.test(html), false, 'Must not use CSS backdrop-filter');
  assert.equal(/0x000000\b/i.test(html), false, 'Must not use pure #000 outlines');
  assert.ok(html.includes('May your wishes bloom into reality.'), 'Must include exact Goddess quote');
  assert.ok(html.includes('Semoga harapanmu bermekaran menjadi kenyataan.'), 'Must include Indonesian subtitle');
  assert.ok(html.includes('Ke Pohon Harapan untuk Menulis'), 'Must include outer-zone CTA to Pohon Harapan');
  assert.ok(html.includes('Laki-laki') && html.includes('Perempuan'), 'Must include gender selection');
  assert.ok(html.includes('data-start="true"'), 'Must include start button');
  assert.equal(/Rak Botol Harapan|FIREFLY_TIPS/i.test(html), false, 'Must remove outer wish racks and firefly checklists');
});

test('continuous sculpted terrain & simplified learning-only outer areas', () => {
  const Core = loadCore();
  const peakY = Core.getTerrainHeight(0, 0);
  const shoreY = Core.getTerrainHeight(0, 32);
  assert.ok(peakY >= 8.8 && peakY <= 11.2, `Peak height out of range: ${peakY}`);
  assert.ok(shoreY >= 0.3 && shoreY <= 1.4, `Shore height out of range: ${shoreY}`);
  assert.ok(Core.getTerrainHeight(66, 0) < 0 && Core.getTerrainHeight(0, -66) < 0);

  assert.equal(Core.AREAS.peak.isLearningOnly, false);
  for (const id of ['shore', 'bamboo', 'meadow', 'cliff']) {
    assert.equal(Core.AREAS[id].isLearningOnly, true, `${id} must be learning-only`);
    assert.ok(Core.AREAS[id].examples.length >= 2);
  }
  assert.equal(Core.isWalkable(0, 0), false);
  assert.equal(Core.isWalkable(0, 42), true);
  assert.equal(Core.isWalkable(-27.5, -1.5), false);
});

test('ValidatorAdapter exact 7-field JSON with zone_context: "peak"', () => {
  const { ValidatorAdapter: V, LEARNING_LESSONS, TENSES } = loadCore();
  const keys = ['correction_if_needed', 'detected_tense', 'grammar_score', 'is_safe', 'matches_target_tense', 'spirit_reply_id', 'zone_context'];

  assert.ok(TENSES.hope_wish, 'Expected TENSES.hope_wish category');
  for (const k of ['shore', 'bamboo', 'meadow', 'cliff', 'hope_wish']) {
    assert.ok(LEARNING_LESSONS[k], `Missing LEARNING_LESSONS.${k}`);
    assert.ok(LEARNING_LESSONS[k].examples.length >= 2);
  }

  const r = V.validateOffline('I will write a gentle note tonight.', 'will');
  assert.deepEqual(Object.keys(r).sort(), keys);
  assert.equal(r.is_safe, true);
  assert.equal(r.zone_context, 'peak');
  assert.equal(r.detected_tense, 'will');
  assert.equal(r.matches_target_tense, true);

  assert.ok(V.validateOffline('I going to study tomorrow.', 'be_going_to').correction_if_needed.includes('am / is / are'));
  assert.ok(V.validateOffline('We are meeting at the pier.', 'present_continuous').grammar_score < 80);
  assert.ok(V.validateOffline('Tomorrow I will be watch clouds.', 'future_continuous').correction_if_needed.includes('V-ing'));
  assert.ok(V.validateOffline('By May I will have finish it.', 'future_perfect').correction_if_needed.includes('V3'));

  // Smart coach metadata via analyzeWish()
  const hopeOk = V.analyzeWish('I hope I will visit Japan soon.', 'hope_wish');
  assert.equal(hopeOk.detectedType, 'hope_wish');
  assert.equal(hopeOk.mismatch, false);
  assert.ok(Array.isArray(hopeOk.highlights) && hopeOk.highlights.length >= 1);

  const mismatch = V.analyzeWish('I am going to learn calligraphy next week.', 'will');
  assert.equal(mismatch.detectedType, 'be_going_to');
  assert.equal(mismatch.mismatch, true);

  const hopeErr = V.analyzeWish('I wish I will pass the test.', 'hope_wish');
  assert.ok(hopeErr.message.includes('hope') || hopeErr.tips.some((t: string) => t.toLowerCase().includes('hope')));

  assert.equal(V.validateOffline('   ', 'will').is_safe, false);
  assert.equal(V.validateOffline('aaaaaaaa', 'will').is_safe, false);
  assert.equal(V.validateOffline('fuck this', 'will').is_safe, false);
  assert.equal(V.validateOffline('test@mail.com', 'will').is_safe, false);
  assert.equal(V.validateOffline('0812-3456-7890 call me', 'will').is_safe, false);
});

test('StorageAdapter async CRUD, gender persistence, migration & JSON round-trip', async () => {
  const Core = loadCore();
  const empty = makeMemStore();
  const s = Core.createStorageAdapter(empty);
  const seeded = await s.listWishes();
  assert.equal(seeded.length, 48);
  assert.ok(seeded.every((w: any) => w.is_sample === true));
  assert.ok(seeded.some((w: any) => w.tense === 'hope_wish'));
  assert.ok(seeded.every((w: any) => typeof w.translationId === 'string' && w.translationId.length > 0));
  assert.ok(empty.dump()['wish_island_3d_v1']);

  s.savePrefs({ gender: 'female', lastName: 'Sora' });
  const created = await s.createWish({ name: 'Sora', message: 'I will bloom calmly tomorrow.', tense: 'will', spirit_reply_id: 'sp_will' });
  assert.equal((await s.cheerWish(created.id)).likes, 1);
  assert.equal((await s.deleteWish(created.id, 'bad')).deleted, false);
  assert.equal((await s.deleteWish(created.id, s.getOwnerToken())).deleted, true);

  const legacy = makeMemStore({
    wish_island_v2: JSON.stringify({
      lastName: 'Dina', timeOfDay: 'malam',
      wishes: [{ id: 'v2-1', zoneId: 'harbor', name: 'Dina', message: 'I will smile tomorrow.', tense: 'will', likes: 3 }]
    })
  });
  const sMig = Core.createStorageAdapter(legacy);
  const migrated = await sMig.listWishes();
  assert.equal(migrated.length, 1);
  assert.equal(migrated[0].translationId, '');
  assert.equal(migrated[0].grammarNoteId, '');
  assert.equal(sMig.getState().timeOfDay, 'malam');
  assert.equal(sMig.importStateJSON(s.exportStateJSON()), 48);
});

test('Supabase Backend Adapter tense mapping, 5 exact RPCs, Anonymous Auth & offline merge', async () => {
  const Core = loadCore();
  assert.equal(Core.isSupabaseConfigured(Core.SUPABASE_CONFIG), true, 'Active SUPABASE_CONFIG should be configured');
  assert.equal(
    Core.isSupabaseConfigured({ url: 'ISI_DENGAN_PROJECT_URL_SUPABASE', publishableKey: 'ISI_DENGAN_PUBLISHABLE_OR_ANON_KEY' }),
    false,
    'Placeholder config must start offline'
  );

  // Tense mapping round-trip
  const localKeys = ['will', 'be_going_to', 'present_continuous', 'future_continuous', 'future_perfect', 'hope_wish'];
  const dbKeys = ['will', 'going_to', 'present_continuous', 'future_continuous', 'future_perfect', 'hope_wish'];
  localKeys.forEach((lk, i) => {
    assert.equal(Core.toDbTense(lk), dbKeys[i]);
    assert.equal(Core.fromDbTense(dbKeys[i]), lk);
  });

  // Offline placeholder mode skips SDK cleanly
  const offStore = makeMemStore();
  const sOff = Core.createStorageAdapter(offStore, {
    supabaseConfig: { url: 'ISI_DENGAN_PROJECT_URL_SUPABASE', publishableKey: 'ISI_DENGAN_PUBLISHABLE_OR_ANON_KEY' }
  });
  const offInit = await sOff.init();
  assert.equal(offInit.mode, 'offline');
  assert.equal(sOff.getStorageMode(), 'offline');
  const offWish = await sOff.createWish({ name: 'Raka', text: 'I will keep smiling tomorrow.', tense: 'will' });
  assert.equal(offWish.is_mine, true);
  assert.equal(offWish.synced, false);

  // Mock Supabase client asserting exact 5 RPCs and zero .from() / .channel()
  const calls: Array<{ name: string; args: any }> = [];
  let anonCalls = 0;
  let createError: any = null;
  const serverUuid = '11111111-2222-4333-8444-555555555555';
  const otherUuid = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const mockClient = {
    auth: {
      getSession: async () => ({ data: { session: null } }),
      signInAnonymously: async () => { anonCalls++; return { data: { session: { user: { id: 'anon-1' } } }, error: null }; }
    },
    from() { throw new Error('Direct .from() query is forbidden'); },
    channel() { throw new Error('Realtime .channel() is forbidden'); },
    async rpc(name: string, args: any) {
      calls.push({ name, args });
      if (name === 'list_public_wishes') {
        return {
          data: [{
            id: otherUuid, author_name: 'Mina', tense_type: 'going_to',
            text: 'I am going to visit Kyoto next year.', translation_id: 'Aku akan ke Kyoto.',
            grammar_note_id: 'Rencana matang.', cheers_count: 2, created_at: '2026-12-28T00:00:00Z',
            is_mine: false, has_cheered: false
          }],
          error: null
        };
      }
      if (name === 'create_wish') {
        if (createError) return { data: null, error: createError };
        return {
          data: [{
            id: serverUuid, author_name: args.p_author_name, tense_type: args.p_tense_type,
            text: args.p_text, translation_id: args.p_translation_id, grammar_note_id: args.p_grammar_note_id,
            cheers_count: 0, created_at: '2026-12-28T00:00:00Z', is_mine: true, has_cheered: false
          }],
          error: null
        };
      }
      if (name === 'cheer_wish') {
        return { data: { wish_id: args.p_wish_id, cheers_count: 3, already_cheered: false }, error: null };
      }
      if (name === 'report_wish') {
        return { data: { reported: true, already_reported: false }, error: null };
      }
      if (name === 'delete_own_wish') {
        return { data: args.p_wish_id === serverUuid, error: null };
      }
      throw new Error(`Unexpected RPC: ${name}`);
    }
  };

  const onlineStore = makeMemStore();
  const sOn = Core.createStorageAdapter(onlineStore, {
    supabaseConfig: { url: 'https://example.supabase.co', publishableKey: 'sb_publishable_test' },
    createClientFactory: async () => mockClient
  });
  // Seed one unsynced local wish to ensure server merge preserves it
  await sOn.createWish({ name: 'Lokal', text: 'I will stay curious forever.', tense: 'will' });
  const initRes = await sOn.init();
  assert.equal(initRes.mode, 'online');
  assert.equal(anonCalls, 1);

  const fetched = await sOn.listWishes({ limit: 80, refresh: true });
  assert.ok(fetched.some((w: any) => w.id === otherUuid && w.tense === 'be_going_to'));
  assert.ok(sOn.getState().wishes.some((w: any) => w.name === 'Lokal' && w.synced === false));

  // Random shuffle RPC call
  await sOn.listWishes({ limit: 45, random: true });
  const lastList = calls.filter(c => c.name === 'list_public_wishes').pop();
  assert.deepEqual(Object.assign({}, lastList?.args), { p_limit: 45, p_tense_type: null, p_random: true });

  // Server validation error mapping
  createError = { message: 'PROFANITY_DETECTED' };
  await assert.rejects(() => sOn.createWish({ name: 'Raka', text: 'I will be calm.', tense: 'will' }), /kurang pantas/i);
  createError = null;

  const created = await sOn.createWish({
    author_name: 'Raka', text: 'I am going to learn calligraphy.', tense: 'be_going_to',
    translation_id: 'Aku akan belajar kaligrafi.', grammar_note_id: 'Rencana niat.'
  });
  assert.equal(created.id, serverUuid);
  assert.equal(created.is_mine, true);

  const cheered = await sOn.cheerWish(otherUuid);
  assert.equal(cheered.likes, 3);
  assert.equal(sOn.hasCheered(otherUuid), true);

  const rep = await sOn.reportWish(otherUuid, 'Spam / iklan');
  assert.equal(rep.reported, true);
  assert.equal(sOn.isReported(otherUuid), true);

  const ownW = sOn.getState().wishes.find((w: any) => w.id === serverUuid);
  assert.equal(sOn.canReportWish(ownW), false);
  assert.equal((await sOn.deleteWish(serverUuid, sOn.getOwnerToken())).deleted, true);

  assert.deepEqual(
    ['list_public_wishes', 'create_wish', 'cheer_wish', 'report_wish', 'delete_own_wish'].every(n => calls.some(c => c.name === n)),
    true
  );
});

test('Supabase sync audit fixes: read_only mode, strict RPC errors, auth retry, single-row return & override lock', async () => {
  const Core = loadCore();
  assert.equal(Core.ALLOW_SERVER_OVERRIDE, false, 'ALLOW_SERVER_OVERRIDE must stay false in production');

  // Stale wish_island_supabase_cfg_v1 must be ignored when ALLOW_SERVER_OVERRIDE is false
  const staleCfgStore = makeMemStore({
    [Core.SERVER_CFG_KEY]: JSON.stringify({ url: 'https://nama-proyek.supabase.co', publishableKey: 'sb_publishable_stale' })
  });
  const resolved = Core.resolveSupabaseConfig(staleCfgStore, Core.SUPABASE_CONFIG);
  assert.equal(resolved.source, 'default');
  assert.equal(resolved.config.url, Core.SUPABASE_CONFIG.url);

  // Read-only mode: signInAnonymously fails, yet list_public_wishes still pulls fresh newest-first rows
  const roUuidNew = '22222222-3333-4444-8555-666666666666';
  const roUuidOld = '33333333-4444-4555-8666-777777777777';
  const roCalls: Array<{ name: string; args: any }> = [];
  const roClient = {
    auth: {
      getSession: async () => ({ data: { session: null } }),
      signInAnonymously: async () => ({ data: { session: null }, error: { message: 'Anonymous sign-ins are disabled' } })
    },
    async rpc(name: string, args: any) {
      roCalls.push({ name, args });
      if (name === 'list_public_wishes') {
        return {
          data: [
            { id: roUuidOld, author_name: 'Bima', tense_type: 'will', text: 'I will read tonight.', cheers_count: 1, created_at: '2026-12-28T09:00:00Z', is_mine: false, has_cheered: false },
            { id: roUuidNew, author_name: 'Sari', tense_type: 'hope_wish', text: 'I hope I will pass.', cheers_count: 0, created_at: '2026-12-28T18:30:00Z', is_mine: false, has_cheered: false }
          ],
          error: null
        };
      }
      return { data: null, error: { message: 'AUTH_REQUIRED' } };
    }
  };
  const roStore = makeMemStore();
  const sRo = Core.createStorageAdapter(roStore, {
    supabaseConfig: { url: 'https://example.supabase.co', publishableKey: 'sb_publishable_test' },
    createClientFactory: async () => roClient
  });
  const roInit = await sRo.init();
  assert.equal(roInit.mode, 'read_only');
  assert.equal(roInit.canReadOnline, true);
  assert.equal(roInit.hasWriteAuth, false);

  // First listWishes() without refresh:true MUST pull fresh limit 100, p_random:false and sort newest-first
  const roList = await sRo.listWishes();
  assert.deepEqual(Object.assign({}, roCalls[0].args), { p_limit: 100, p_tense_type: null, p_random: false });
  assert.equal(roList[0].id, roUuidNew);
  assert.equal(roList[1].id, roUuidOld);

  // createWish in read_only mode MUST throw AUTH_REQUIRED and NOT silently save locally
  const countBefore = sRo.getState().wishes.length;
  await assert.rejects(
    () => sRo.createWish({ author_name: 'Sari', text: 'I will stay brave.', tense: 'will' }),
    (err: any) => err && err.code === 'AUTH_REQUIRED' && /Anonymous Sign-Ins/i.test(err.userMessage)
  );
  assert.equal(sRo.getState().wishes.length, countBefore);

  // Auth retry once on AUTH_REQUIRED, single-row create_wish return shape, strict RPC errors, and genuine network fallback
  let authAttempts = 0;
  let createMode: 'auth_then_ok' | 'pgrst202' | 'code_42501' | 'pii' | 'network' = 'auth_then_ok';
  let firstCreateCall = true;
  const singleUuid = '44444444-5555-4666-8777-888888888888';
  const retryClient = {
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'u-1' } } } }),
      signInAnonymously: async () => {
        authAttempts++;
        return { data: { session: { user: { id: 'u-2' } } }, error: null };
      }
    },
    async rpc(name: string, args: any) {
      if (name === 'list_public_wishes') return { data: [], error: null };
      if (name === 'create_wish') {
        if (createMode === 'auth_then_ok' && firstCreateCall) {
          firstCreateCall = false;
          return { data: null, error: { code: '42501', message: 'AUTH_REQUIRED' } };
        }
        if (createMode === 'auth_then_ok') {
          return {
            data: {
              id: singleUuid, author_name: args.p_author_name, tense_type: args.p_tense_type,
              text: args.p_text, translation_id: args.p_translation_id, grammar_note_id: args.p_grammar_note_id,
              cheers_count: 0, created_at: '2026-12-29T10:00:00Z', is_mine: true, has_cheered: false
            },
            error: null
          };
        }
        if (createMode === 'pgrst202') return { data: null, error: { code: 'PGRST202', message: 'Function not found' } };
        if (createMode === 'code_42501') return { data: null, error: { code: '42501', message: 'permission denied' } };
        if (createMode === 'pii') return { data: null, error: { message: 'PII_OR_LINK_DETECTED' } };
        if (createMode === 'network') throw new TypeError('Failed to fetch');
      }
      return { data: null, error: null };
    }
  };
  const sRetry = Core.createStorageAdapter(makeMemStore(), {
    supabaseConfig: { url: 'https://example.supabase.co', publishableKey: 'sb_publishable_test' },
    createClientFactory: async () => retryClient
  });
  await sRetry.init();
  const createdSingle = await sRetry.createWish({ author_name: 'Nia', text: 'I will keep learning English.', tense: 'will' });
  assert.equal(authAttempts, 1, 'Should retry anonymous auth once on AUTH_REQUIRED/42501');
  assert.equal(createdSingle.id, singleUuid);
  assert.equal(createdSingle.synced, true);

  createMode = 'pgrst202';
  await assert.rejects(() => sRetry.createWish({ text: 'I will finish soon.', tense: 'will' }), /belum sesuai versi terbaru/i);

  createMode = 'code_42501';
  await assert.rejects(() => sRetry.createWish({ text: 'I will finish soon.', tense: 'will' }), /Anonymous Sign-Ins/i);

  createMode = 'pii';
  await assert.rejects(() => sRetry.createWish({ text: 'I will email test@mail.com.', tense: 'will' }), /tautan, email, atau nomor telepon/i);

  // Genuine network error falls back cleanly with synced: false & savedOffline: true
  createMode = 'network';
  const offlineFallback = await sRetry.createWish({ author_name: 'Nia', text: 'I will stay hopeful offline.', tense: 'will' });
  assert.equal(offlineFallback.savedOffline, true);
  assert.equal(offlineFallback.synced, false);
  assert.equal(sRetry.isLocalUnsyncedWish(offlineFallback), true);
  assert.equal(sRetry.getStorageMode(), 'offline');
});

test('Resilient anonymous auth: single-flight, 10s timeout, 1 transient retry, allowlisted codes, non-blocking init & blocked localStorage', async () => {
  const Core = loadCore();
  assert.equal(Core.AUTH_TIMEOUT_MS, 10000);
  assert.equal(Core.AUTH_RETRY_BACKOFF_MS, 1200);

  // Strict allowlisted diagnostic code classification
  assert.equal(Core.classifyAuthFailure({ message: 'anonymous_provider_disabled' }), 'AUTH_DISABLED');
  assert.equal(Core.classifyAuthFailure({ status: 429, message: 'Too many requests' }), 'RATE_LIMIT');
  assert.equal(Core.classifyAuthFailure({ message: 'over_request_rate_limit' }), 'RATE_LIMIT');
  assert.equal(Core.classifyAuthFailure({ message: 'captcha verification failed' }), 'CAPTCHA_ON');
  assert.equal(Core.classifyAuthFailure(new Error('AUTH_TIMEOUT')), 'TIMEOUT');
  assert.equal(Core.classifyAuthFailure(new TypeError('Failed to fetch')), 'NETWORK_ERR');
  assert.equal(Core.classifyAuthFailure({ message: 'some raw JWT eyJhbGciOi...' }), 'AUTH_ERR');

  // Single-flight deduplication: 3 concurrent ensureAuth() calls fire ONLY 1 signInAnonymously()
  let sfCalls = 0;
  let resolveSf!: (v: any) => void;
  const sfClient = {
    auth: {
      getSession: async () => ({ data: { session: null } }),
      signInAnonymously: () => new Promise(res => { sfCalls++; resolveSf = res; })
    },
    async rpc() { return { data: [], error: null }; }
  };
  const sSf = Core.createStorageAdapter(makeMemStore(), {
    supabaseConfig: { url: 'https://example.supabase.co', publishableKey: 'sb_publishable_test' },
    createClientFactory: async () => sfClient,
    authRetryBackoffMs: 0
  });
  const initRes = await sSf.init({ awaitAuth: false });
  assert.equal(initRes.mode, 'read_only', 'Non-blocking init returns immediately while auth is still in flight');
  assert.equal(sSf.getSyncStatus().authInFlight, true);
  const p1 = sSf.ensureAuth();
  const p2 = sSf.ensureAuth({ forceRetry: true });
  await new Promise(r => setTimeout(r, 0));
  assert.equal(sfCalls, 1, 'Concurrent calls must share one single-flight auth promise');
  resolveSf({ data: { session: { user: { id: 'anon-sf' } } }, error: null });
  const results = await Promise.all([p1, p2]);
  assert.deepEqual(results, [true, true]);
  assert.equal(sSf.getStorageMode(), 'online');
  assert.equal(sSf.getSyncStatus().lastAuthCode, '');

  // Transient NETWORK_ERR retries exactly ONCE and succeeds on attempt 2
  let netAttempts = 0;
  const sNet = Core.createStorageAdapter(makeMemStore(), {
    supabaseConfig: { url: 'https://example.supabase.co', publishableKey: 'sb_publishable_test' },
    authRetryBackoffMs: 5,
    createClientFactory: async () => ({
      auth: {
        getSession: async () => ({ data: { session: null } }),
        signInAnonymously: async () => {
          netAttempts++;
          if (netAttempts === 1) throw new TypeError('Failed to fetch');
          return { data: { session: { user: { id: 'anon-net' } } }, error: null };
        }
      },
      async rpc() { return { data: [], error: null }; }
    })
  });
  await sNet.init();
  assert.equal(netAttempts, 2, 'Transient NETWORK_ERR must auto-retry once');
  assert.equal(sNet.getStorageMode(), 'online');

  // Non-transient codes (AUTH_DISABLED, RATE_LIMIT, CAPTCHA_ON) must NOT auto-retry (1 attempt only)
  for (const [errObj, expectedCode] of [
    [{ message: 'anonymous sign-ins are disabled' }, 'AUTH_DISABLED'],
    [{ status: 429, message: 'rate_limit' }, 'RATE_LIMIT'],
    [{ message: 'captcha required' }, 'CAPTCHA_ON']
  ] as const) {
    let attempts = 0;
    const sFail = Core.createStorageAdapter(makeMemStore(), {
      supabaseConfig: { url: 'https://example.supabase.co', publishableKey: 'sb_publishable_test' },
      authRetryBackoffMs: 5,
      createClientFactory: async () => ({
        auth: {
          getSession: async () => ({ data: { session: null } }),
          signInAnonymously: async () => {
            attempts++;
            return { data: { session: null }, error: errObj };
          }
        },
        async rpc() { return { data: [], error: null }; }
      })
    });
    await sFail.init();
    assert.equal(attempts, 1, `${expectedCode} must not auto-retry`);
    assert.equal(sFail.getSyncStatus().lastAuthCode, expectedCode);
    assert.equal(sFail.getStorageMode(), 'read_only');
  }

  // Blocked localStorage must never crash createStorageAdapter
  const blockedStore = {
    getItem() { throw new Error('SecurityError'); },
    setItem() { throw new Error('SecurityError'); },
    removeItem() { throw new Error('SecurityError'); }
  };
  const sBlocked = Core.createStorageAdapter(blockedStore, {
    supabaseConfig: { url: 'ISI_OFFLINE', publishableKey: 'ISI_OFFLINE' }
  });
  assert.equal((await sBlocked.init()).mode, 'offline');
  assert.ok((await sBlocked.listWishes()).length > 0);
});

test('External same-origin Supabase config sanitization & reconfigureSupabase safety', async () => {
  const Core = loadCore();
  assert.equal(Core.ALLOW_SERVER_OVERRIDE, false);

  // Accepts valid HTTPS + publishable key and localhost HTTP
  const validHttps = Core.sanitizeExternalSupabaseConfig({
    url: 'https://example.supabase.co',
    publishableKey: 'sb_publishable_demo_key'
  });
  assert.deepEqual(Object.assign({}, validHttps), {
    url: 'https://example.supabase.co',
    publishableKey: 'sb_publishable_demo_key'
  });
  assert.ok(Core.sanitizeExternalSupabaseConfig({
    url: 'http://localhost:54321',
    publishableKey: 'sb_publishable_local_key'
  }));

  // Rejects placeholders, non-local HTTP, sb_secret_, and service_role JWTs
  assert.equal(Core.sanitizeExternalSupabaseConfig({ url: 'https://YOUR_PROJECT_ID.supabase.co', publishableKey: 'sb_publishable_x' }), null);
  assert.equal(Core.sanitizeExternalSupabaseConfig({ url: 'ISI_URL', publishableKey: 'sb_publishable_x' }), null);
  assert.equal(Core.sanitizeExternalSupabaseConfig({ url: 'http://example.com', publishableKey: 'sb_publishable_x' }), null);
  assert.equal(Core.sanitizeExternalSupabaseConfig({ url: 'https://example.supabase.co', publishableKey: 'sb_secret_forbidden' }), null);

  // storage.reconfigureSupabase safely switches config, ignores invalid/identical updates
  const usedUrls: string[] = [];
  const sCfg = Core.createStorageAdapter(makeMemStore(), {
    supabaseConfig: { url: 'ISI_OFFLINE', publishableKey: 'ISI_OFFLINE' },
    createClientFactory: async (cfg: any) => {
      usedUrls.push(cfg.url);
      return {
        auth: {
          getSession: async () => ({ data: { session: { user: { id: 'anon-reconf' } } } }),
          signInAnonymously: async () => ({ data: { session: { user: { id: 'anon-reconf' } } }, error: null })
        },
        async rpc() { return { data: [], error: null }; }
      };
    }
  });
  assert.equal((await sCfg.init()).mode, 'offline');
  assert.equal(sCfg.reconfigureSupabase({ url: 'https://example.supabase.co', publishableKey: 'sb_secret_bad' }).updated, false);
  assert.equal(sCfg.reconfigureSupabase({ url: 'https://example.supabase.co', publishableKey: 'sb_publishable_valid' }).updated, true);
  assert.equal(sCfg.reconfigureSupabase({ url: 'https://example.supabase.co', publishableKey: 'sb_publishable_valid' }).updated, false);
  assert.equal((await sCfg.init()).mode, 'online');
  assert.deepEqual(usedUrls, ['https://example.supabase.co']);
});

test('Bench seat anchors derived from geometry with 3 clear slots & nearest-slot selection', () => {
  const Core = loadCore();
  assert.ok(Core.BENCH_DIMS, 'Expected BENCH_DIMS export');
  assert.equal(typeof Core.computeBenchSeatAnchor, 'function');
  assert.equal(typeof Core.pickNearestBenchSlot, 'function');

  const expectedSeatTop = Core.BENCH_DIMS.seatCenterY + Core.BENCH_DIMS.seatThickness * 0.5;
  for (const bs of Core.BENCH_SPOTS) {
    const anchor = Core.computeBenchSeatAnchor(bs, Core.getTerrainHeight);
    assert.equal(anchor.benchId, bs.id);
    assert.ok(Math.abs(anchor.seatTopY - expectedSeatTop) < 1e-6);
    assert.ok(anchor.seatDepthZ > anchor.backFrontZ + 0.35, 'Seat depth must clear backrest');
    assert.ok(anchor.seatDepthZ < anchor.frontEdgeZ, 'Seat depth must stay behind front edge');
    assert.equal(anchor.slots.length, 3);
    assert.deepEqual(Array.from(anchor.slots.map((s: any) => s.id)), ['left', 'center', 'right']);

    const fwdLen = Math.hypot(anchor.forwardDir.x, anchor.forwardDir.z);
    assert.ok(Math.abs(fwdLen - 1) < 1e-6, 'forwardDir must be unit vector');
    assert.ok(Math.abs(anchor.yaw - Math.atan2(anchor.forwardDir.x, anchor.forwardDir.z)) < 1e-6);

    // Stand position must lie cleanly in front of frontEdgeZ along forwardDir
    const dx = anchor.standOffset.x - bs.x;
    const dz = anchor.standOffset.z - bs.z;
    const fwdDist = dx * anchor.forwardDir.x + dz * anchor.forwardDir.z;
    assert.ok(fwdDist > anchor.frontEdgeZ + 0.5, 'standOffset must clear bench front edge');

    // pickNearestBenchSlot returns left/center/right when standing near each
    for (const sl of anchor.slots) {
      const picked = Core.pickNearestBenchSlot(anchor, sl.x + anchor.forwardDir.x * 0.5, sl.z + anchor.forwardDir.z * 0.5);
      assert.equal(picked.id, sl.id);
    }
  }

  const destrMatch = html.match(/<script type="module">[\s\S]*?const\s*\{([\s\S]*?)\}\s*=\s*Core;/);
  assert.ok(destrMatch, 'Expected Core destructuring in module script');
  for (const sym of ['BENCH_DIMS', 'computeBenchSeatAnchor', 'pickNearestBenchSlot']) {
    assert.ok(new RegExp(`\\b${sym}\\b`).test(destrMatch[1]), `${sym} must be destructured from Core in module script`);
  }
});

test('Strict offline ValidatorAdapter 6-tab rules, starter chips & submit-lock guards', () => {
  const { ValidatorAdapter: V, TENSES } = loadCore();
  const cases: Array<[string, string, boolean, string?]> = [
    ['will', 'I will happy tomorrow', false],
    ['will', 'I will to study', false],
    ['will', 'I will be happy tomorrow', true],
    ['will', 'I will open the door', true],
    ['will', 'I will clean my room tomorrow', true],
    ['will', 'I will be studying at 8 pm', false, 'future_continuous'],
    ['going_to', 'I am going to school', false],
    ['going_to', 'I is going to study', false],
    ['going_to', 'I am going to go to school', true],
    ['going_to', 'I am going to visit the beach', true],
    ['going_to', 'I am going to happy', false],
    ['present_continuous', 'I am meeting my friend', false],
    ['present_continuous', 'I am meeting my friend tomorrow', true],
    ['present_continuous', 'I am king tomorrow', false],
    ['present_continuous', 'I am knowing the answer tomorrow', false],
    ['present_continuous', 'I will be morning tomorrow', false],
    ['future_continuous', 'I will studying tomorrow', false],
    ['future_continuous', 'I will be studying at 8 pm', true],
    ['future_continuous', 'I will be happy tomorrow', false, 'will'],
    ['future_perfect', 'She will has finished', false],
    ['future_perfect', 'I will have went home', false],
    ['future_perfect', 'I will finished by Friday', false],
    ['future_perfect', 'I will have finished my project by Friday', true],
    ['future_perfect', 'I will have finished my project', true],
    ['hope_wish', 'I wish I can fly', false],
    ['hope_wish', 'I wish I was taller', false],
    ['hope_wish', 'I wish I were taller', true],
    ['hope_wish', 'I hope I were rich', false],
    ['hope_wish', 'I hope I will pass tomorrow', true],
    ['hope_wish', 'I hope to happy', false],
    ['will', 'In 2030 I will visit Japan at 8:30', true],
    ['will', 'Visit https://example.com tomorrow', false],
    ['will', 'will will will tomorrow', false]
  ];
  for (const [tab, text, expectedValid, expectedSuggested] of cases) {
    const r = V.analyzeWish(text, tab);
    assert.equal(r.valid, expectedValid, `[${tab}] "${text}" expected valid=${expectedValid}, got ${r.valid} (${r.code})`);
    if (expectedSuggested) {
      assert.equal(r.suggestedTab, expectedSuggested, `[${tab}] "${text}" expected suggestedTab=${expectedSuggested}, got ${r.suggestedTab}`);
    }
    if (text === 'I will be morning tomorrow' && tab === 'present_continuous') {
      assert.equal(r.suggestedTab, null, 'Trap word must not suggest future_continuous');
    }
  }
  for (const [k, t] of Object.entries(TENSES) as Array<[string, any]>) {
    const r = V.analyzeWish(t.example, k);
    assert.equal(r.valid, true, `Starter example for ${k} must pass: "${t.example}" (${r.code}: ${r.message})`);
  }
  assert.equal(V.validateNickname('').value, 'Anonim');
  assert.equal(V.validateNickname('https://spam.com').valid, false);
  assert.equal(V.validateNickname('081234567890').valid, false);
  assert.ok(/id="btn-submit-wish"[^>]*disabled[^>]*aria-disabled="true"/.test(html), 'Submit button must default disabled');
});

test('Pola Harapan modal copy, Kyoto duration non-highlight & strict hope_wish validator', async () => {
  const Core = loadCore();
  const { ValidatorAdapter: V, LEARNING_LESSONS, JAPAN_LADDER, TENSES } = Core;
  const hw = LEARNING_LESSONS.hope_wish;

  // 1. Modal formulas, timeSignals, bonusTip & footnote
  assert.equal(hw.formulas.pos, 'I hope + S + V1(s/es) / will + V1  |  I wish + S + V2 / were / could + V1 / would + V1');
  assert.equal(hw.formulas.neg, "I hope + S + don't/doesn't/won't + V1  |  I wish + S + didn't + V1 / weren't / couldn't + V1 / wouldn't + V1");
  assert.equal(hw.timeSignals.includes('for a month'), false, 'for a month must be removed from timeSignals');
  for (const sig of ['soon', 'someday', 'right now', 'tomorrow']) {
    assert.ok(hw.timeSignals.includes(sig), `Expected timeSignal '${sig}'`);
  }
  assert.ok(hw.bonusTip.includes('I wish + S + had + V3'));
  assert.ok(hw.bonusTip.includes("hadn't + V3"));
  assert.ok(hw.footnote && hw.footnote.includes('am/is/are') && hw.footnote.includes('to + V1') && hw.footnote.includes("were/weren't"));

  // 2. JAPAN_LADDER Kyoto sentence preserves 'for a month' WITHOUT marking it as a time highlight
  const kyoto = JAPAN_LADDER.find((x: any) => x.key === 'hope_wish');
  assert.ok(kyoto && kyoto.en.includes('for a month'), 'JAPAN_LADDER Kyoto example must keep for a month');
  const kyotoRes = V.analyzeWish(kyoto.en, 'hope_wish');
  assert.equal(kyotoRes.valid, true, `JAPAN_LADDER hope_wish must pass: ${kyotoRes.code} (${kyotoRes.message})`);
  const monthIdx = kyoto.en.toLowerCase().indexOf('for a month');
  const monthHl = (kyotoRes.highlights || []).some((h: any) => h.kind === 'time' && h.start <= monthIdx && h.end > monthIdx);
  assert.equal(monthHl, false, 'for a month must not be highlighted as a special time marker');

  // 3. Built-in starter example + ALL 8 SAMPLE_WISHES hope_wish items must pass
  assert.equal(V.analyzeWish(TENSES.hope_wish.example, 'hope_wish').valid, true);
  const store = Core.createStorageAdapter(makeMemStore());
  const hwSamples = (await store.listWishes()).filter((w: any) => w.tense === 'hope_wish');
  assert.equal(hwSamples.length, 8);
  for (const sw of hwSamples) {
    const res = V.analyzeWish(sw.message, 'hope_wish');
    assert.equal(res.valid, true, `Sample ${sw.id} must pass: "${sw.message}" (${res.code}: ${res.message})`);
  }

  // 4. Comprehensive hope_wish matrix (trigger, agreement, contractions, V2/V3, polite wish)
  const cases: Array<[string, boolean, string?]> = [
    ['I hope I will visit Japan soon.', true],
    ['I hope I pass the exam.', true],
    ['I hope she passes the exam.', true],
    ['I hope she pass the exam.', false, 'HOPE_SV_AGREE'],
    ['I hope he go tomorrow.', false, 'HOPE_SV_AGREE'],
    ['I hope he goes tomorrow.', true],
    ["I hope he don't forget.", false, 'HOPE_DO_AGREE'],
    ["I hope he doesn't forget.", true],
    ["I hope she doesn't forgets.", false, 'HOPE_NEG_VERB'],
    ["I hope we doesn't miss it.", false, 'HOPE_DO_AGREE'],
    ["I hope we don't miss it.", true],
    ['I hope they goes tomorrow.', false, 'HOPE_SV_AGREE'],
    ['I hope you are happy.', true],
    ['I hope tomorrow is sunny.', true],
    ['I hope to visit Japan.', true],
    ['I hope to happy.', false, 'HOPE_TO_ADJ'],
    ['I hope happy.', false, 'HOPE_BARE_ADJ'],
    ['I hope I were rich.', false, 'HOPE_UNREAL'],
    ['I hope I went there.', false, 'HOPE_UNREAL'],
    ['I hope I can learn to fly.', true],
    ["I hope I can't lose.", true],
    ['I hope I will goes.', false, 'HOPE_AUX_VERB'],
    ['he hope he will win.', false, 'HOPE_TRIGGER_AGREE'],
    ['I hopes I will win.', false, 'HOPE_TRIGGER_AGREE'],
    ['she wish she could fly.', false, 'WISH_TRIGGER_AGREE'],
    ['they wishes they were rich.', false, 'WISH_TRIGGER_AGREE'],
    ['I wish I were taller.', true],
    ["I wish I weren't late.", true],
    ['I wish I was taller.', false, 'WISH_WAS'],
    ["I wish I wasn't late.", false, 'WISH_WASNT'],
    ['I wish I am taller.', false, 'WISH_PRESENT_BE'],
    ['I wish I will pass.', false, 'WISH_WILL'],
    ['I wish I can fly.', false, 'WISH_CAN'],
    ["I wish I can't hear it.", false, 'WISH_CAN'],
    ['I wish I could fly.', true],
    ['I wish I could happy.', false, 'WISH_COULD_VERB'],
    ['I wish I could went.', false, 'WISH_COULD_VERB'],
    ['I wish I could flies.', false, 'WISH_COULD_VERB'],
    ['I wish I could flying.', false, 'WISH_COULD_VERB'],
    ['I wish I could to fly.', false, 'WISH_COULD_VERB'],
    ['I wish it would stop raining.', true],
    ['I wish it would sunny.', false, 'WISH_WOULD_VERB'],
    ['I wish I would speak English.', false, 'WISH_I_WOULD'],
    ["I wish I didn't forget.", true],
    ["I wish I didn't went.", false, 'WISH_DIDNT_VERB'],
    ["I wish she didn't goes.", false, 'WISH_DIDNT_VERB'],
    ['I wish I had studied earlier.', true],
    ["I wish I hadn't missed the train.", true],
    ['I wish I had more time.', true],
    ['I wish I had went earlier.', false, 'WISH_HAD_V2'],
    ["I wish I hadn't went earlier.", false, 'WISH_HADNT_V2'],
    ['I wish you luck.', true],
    ['I wish I rich.', false, 'WISH_NO_VERB']
  ];
  for (const [text, expectedValid, expectedCode] of cases) {
    const r = V.analyzeWish(text, 'hope_wish');
    assert.equal(r.valid, expectedValid, `"${text}" expected valid=${expectedValid}, got ${r.valid} (${r.code}: ${r.message})`);
    if (expectedCode) {
      assert.equal(r.code, expectedCode, `"${text}" expected code=${expectedCode}, got ${r.code}`);
    }
  }
});


