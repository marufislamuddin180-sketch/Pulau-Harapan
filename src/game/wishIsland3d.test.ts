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
  const ctx: Record<string, any> = { console, Math, Date, Set, Map, JSON, Object, Array, Number, String, Boolean, RegExp, Error };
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
  for (const u of urls) assert.equal(u, 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js');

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
