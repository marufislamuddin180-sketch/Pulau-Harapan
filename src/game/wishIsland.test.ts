import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function loadShippedCore() {
  const htmlPath = path.resolve(process.cwd(), 'public/wish-island.html');
  const html = fs.readFileSync(htmlPath, 'utf8');

  // Pastikan zero external asset/font/audio URLs di dalam wish-island.html
  assert.equal(/https?:\/\/(?!example)/i.test(html), false, 'wish-island.html must not contain external URLs');
  assert.equal(/backdrop-filter\s*:/i.test(html), false, 'Avoid backdrop-filter over active Canvas2D');

  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'Expected inline script block in wish-island.html');

  const noop = () => {};
  const makeEl = () => ({
    style: {},
    classList: { add: noop, remove: noop, toggle: () => false, contains: () => false },
    dataset: {},
    value: '',
    textContent: '',
    innerHTML: '',
    width: 194,
    height: 146,
    addEventListener: noop,
    setAttribute: noop,
    remove: noop,
    appendChild: noop,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
    getContext: () => new Proxy({}, {
      get: (_target, prop) => {
        if (prop === 'measureText') return () => ({ width: 60 });
        if (prop === 'createRadialGradient' || prop === 'createLinearGradient') {
          return () => ({ addColorStop: noop });
        }
        if (prop === 'createPattern') return () => ({});
        return noop;
      }
    }),
    click: noop,
    focus: noop,
    blur: noop
  });

  const store = new Map<string, string>();
  const localStorage = {
    getItem: (k: string) => store.has(k) ? store.get(k)! : null,
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => { store.clear(); }
  };

  const sandbox: Record<string, any> = {
    console,
    Math,
    Date,
    JSON,
    RegExp,
    Array,
    Object,
    Map,
    Set,
    String,
    Number,
    Boolean,
    Promise,
    Error,
    URLSearchParams,
    URL: { createObjectURL: () => 'blob:mock', revokeObjectURL: noop },
    Blob: class { constructor(public parts: any[]) {} },
    FileReader: class {},
    performance: { now: () => 0 },
    setTimeout: () => 0,
    clearTimeout: noop,
    requestAnimationFrame: () => 0,
    navigator: { maxTouchPoints: 0 },
    localStorage,
    document: {
      body: makeEl(),
      activeElement: makeEl(),
      getElementById: () => makeEl(),
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => makeEl()
    },
    window: {
      innerWidth: 1280,
      innerHeight: 720,
      devicePixelRatio: 1,
      location: { search: '' },
      matchMedia: () => ({ matches: false }),
      addEventListener: noop,
      AudioContext: undefined,
      webkitAudioContext: undefined
    }
  };
  sandbox.window.localStorage = localStorage;
  sandbox.window.document = sandbox.document;
  vm.createContext(sandbox);
  vm.runInContext(scriptMatch[1], sandbox);
  return { core: sandbox.window.WishIslandCore, localStorage };
}

test('all 4 bridges connect seamlessly with zero unwalkable gaps', () => {
  const { core } = loadShippedCore();
  for (const b of core.BRIDGES) {
    if (b.orientation === 'v') {
      const cx = (b.x1 + b.x2) / 2;
      for (let y = b.y1; y <= b.y2; y += 2) {
        assert.equal(core.isWalkable(cx, y), true, `Bridge ${b.id} blocked at (${cx}, ${y})`);
      }
    } else {
      const cy = (b.y1 + b.y2) / 2;
      for (let x = b.x1; x <= b.x2; x += 2) {
        assert.equal(core.isWalkable(x, cy), true, `Bridge ${b.id} blocked at (${x}, ${cy})`);
      }
    }
  }
});

test('all 5 zones have walkable spawns, 12 fireflies, and water edges block walking', () => {
  const { core } = loadShippedCore();
  assert.equal(Object.keys(core.ZONES).length, 5);
  assert.equal(core.FIREFLY_NOTES.length, 12);
  assert.equal(core.MAX_VISIBLE_TAGS_PER_LANDMARK, 40);
  assert.equal(core.SEED_WISHES.length, 8);

  for (const z of Object.values<any>(core.ZONES)) {
    assert.equal(core.isWalkable(z.spawn.x, z.spawn.y), true, `Spawn not walkable in ${z.id}`);
    assert.equal(core.getZoneAt(z.spawn.x, z.spawn.y).id, z.id, `Spawn maps to wrong zone for ${z.id}`);
  }
  // Air laut terbuka harus terblokir
  assert.equal(core.isWalkable(120, 120), false);
  assert.equal(core.isWalkable(3080, 2280), false);
  // Batang pohon utama harus terblokir
  assert.equal(core.isWalkable(1600, 1152), false);
  // Tengah Gerbang Lentera Langit tetap dapat dilalui
  assert.equal(core.isWalkable(1600, 416), true);
});

test('ValidatorAdapter returns exact JSON contract and validates all 5 tenses', () => {
  const { core } = loadShippedCore();
  const requiredKeys = [
    'is_safe', 'detected_tense', 'matches_target_tense',
    'grammar_score', 'correction_if_needed', 'spirit_reply_id', 'zone_id'
  ];

  const cases = [
    { text: 'I will help my friend tonight.', zone: 'harbor', tense: 'will' },
    { text: 'I am going to plant tea tomorrow.', zone: 'bamboo', tense: 'be_going_to' },
    { text: 'We are meeting at the pier at 7 PM.', zone: 'meadow', tense: 'present_continuous' },
    { text: 'This time tomorrow, I will be painting the sky.', zone: 'cliff', tense: 'future_continuous' },
    { text: 'By Friday, I will have finished my English book.', zone: 'cliff', tense: 'future_perfect' }
  ];

  for (const c of cases) {
    const res = core.ValidatorAdapter.validateOffline(c.text, c.zone, c.tense);
    for (const k of requiredKeys) {
      assert.ok(k in res, `Missing key ${k}`);
    }
    assert.equal(res.is_safe, true);
    assert.equal(res.detected_tense, c.tense);
    assert.equal(res.matches_target_tense, true);
    assert.equal(res.zone_id, c.zone);
    assert.ok(res.grammar_score >= 90);
  }
});

test('ValidatorAdapter safety filter blocks empty, spam, profanity, email, and phone numbers', () => {
  const { core } = loadShippedCore();
  const unsafe = [
    '',
    'hi',
    'I will aaaaaaaaaaaa go',
    'Contact me at test@example.com tomorrow',
    'Call me on 0812-3456-7890 tomorrow',
    'I will damn this weather'
  ];
  for (const text of unsafe) {
    const res = core.ValidatorAdapter.validateOffline(text, 'center', 'will');
    assert.equal(res.is_safe, false, `Expected unsafe for: "${text}"`);
  }
});

test('ValidatorAdapter catches missing to-be, will-to, and Present Continuous without time marker', () => {
  const { core } = loadShippedCore();
  const missingBe = core.ValidatorAdapter.validateOffline('I going to visit Kyoto next year.', 'bamboo', 'be_going_to');
  assert.equal(missingBe.is_safe, true);
  assert.equal(missingBe.matches_target_tense, false);
  assert.ok(/am going to/i.test(missingBe.correction_if_needed));

  const willTo = core.ValidatorAdapter.validateOffline('I will to study English tonight.', 'harbor', 'will');
  assert.equal(willTo.matches_target_tense, false);
  assert.ok(/will study/i.test(willTo.correction_if_needed));

  const pcNoTime = core.ValidatorAdapter.validateOffline('We are meeting at the pier.', 'meadow', 'present_continuous');
  assert.ok(/tomorrow/i.test(pcNoTime.correction_if_needed));
  assert.ok(/penanda waktu/i.test(pcNoTime.spirit_reply_id));
});

test('StorageAdapter migrates wish_island_proto_v1 to wish_island_v2 without data loss', () => {
  const { core, localStorage } = loadShippedCore();
  localStorage.clear();
  const v1Payload = {
    wishes: [
      { id: 'old-1', name: 'Naya', message: 'I will keep smiling every morning.', tense: 'will', likes: 9, createdAt: '2026-12-01', isStarter: false }
    ],
    lastName: 'Naya',
    timeOfDay: 'senja',
    muted: true
  };
  localStorage.setItem(core.LEGACY_STORAGE_KEY_V1, JSON.stringify(v1Payload));
  const loaded = core.StorageAdapter.loadAll();
  assert.equal(loaded.version, 2);
  assert.equal(loaded.lastName, 'Naya');
  assert.equal(loaded.timeOfDay, 'senja');
  assert.equal(loaded.muted, true);
  assert.equal(loaded.wishes.length, 1);
  assert.equal(loaded.wishes[0].message, 'I will keep smiling every morning.');
  assert.equal(loaded.wishes[0].zoneId, 'center');
  assert.equal(loaded.wishes[0].likes, 9);
  assert.ok(localStorage.getItem(core.STORAGE_KEY_V2));

  // Round-trip Ekspor / Impor JSON
  const exported = core.StorageAdapter.exportJson(loaded);
  const importedCount = core.StorageAdapter.importJson(exported, loaded);
  assert.equal(importedCount, 1);
  assert.equal(loaded.wishes.length, 2);
});
