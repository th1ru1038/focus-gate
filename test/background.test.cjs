const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function makeHarness() {
  let now = 1_000_000;
  let nextTabId = 3;
  const local = new Map();
  const session = new Map();
  const tabs = new Map([
    [1, { id: 1, windowId: 7, active: true, title: 'Work', url: 'https://example.org/work' }],
    [2, { id: 2, windowId: 7, active: false, title: 'Reference', url: 'https://example.org/reference' }]
  ]);
  const listeners = {};
  const alarms = new Map();
  const store = map => ({
    async get(keys) {
      const result = {};
      for (const key of Array.isArray(keys) ? keys : [keys]) result[key] = map.get(key);
      return result;
    },
    async set(values) { for (const [key, value] of Object.entries(values)) map.set(key, value); },
    async remove(keys) { for (const key of Array.isArray(keys) ? keys : [keys]) map.delete(key); }
  });
  const chrome = {
    storage: { local: store(local), session: store(session) },
    runtime: {
      getURL: name => `chrome-extension://test/${name}`,
      onMessage: { addListener: fn => { listeners.message = fn; } }
    },
    alarms: {
      async create(name, spec) { alarms.set(name, spec); },
      async clear(name) { alarms.delete(name); },
      onAlarm: { addListener: fn => { listeners.alarm = fn; } }
    },
    tabs: {
      async query(query) {
        return [...tabs.values()].filter(tab => tab.active &&
          (query.windowId === undefined || tab.windowId === query.windowId));
      },
      async get(id) {
        if (!tabs.has(id)) throw new Error('Missing tab');
        return tabs.get(id);
      },
      async update(id, changes) {
        const tab = tabs.get(id);
        if (!tab) throw new Error('Missing tab');
        if (changes.active) {
          for (const other of tabs.values()) if (other.windowId === tab.windowId) other.active = false;
          tab.active = true;
          queueMicrotask(() => listeners.activated({ tabId: id, windowId: tab.windowId }));
        }
        return tab;
      },
      async create(spec) {
        const tab = { id: nextTabId++, windowId: spec.windowId,
          title: 'Gate', url: spec.url, active: false };
        tabs.set(tab.id, tab);
        if (spec.active) await chrome.tabs.update(tab.id, { active: true });
        return tab;
      },
      async remove(id) { tabs.delete(id); },
      onActivated: { addListener: fn => { listeners.activated = fn; } },
      onRemoved: { addListener: fn => { listeners.removed = fn; } }
    }
  };
  const FakeDate = class extends Date { static now() { return now; } };
  const source = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
  vm.runInNewContext(source, { chrome, Date: FakeDate, console, Map, Set, String, Number });
  async function message(data, sender = {}) {
    return new Promise(resolve => listeners.message(data, sender, resolve));
  }
  async function flush() {
    for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve));
  }
  return { chrome, tabs, session, alarms, listeners, message, flush,
    advance: ms => { now += ms; } };
}

test('a tab detour needs a blocker and returns to the output', async () => {
  const h = makeHarness();
  const started = await h.message({ type: 'start', outcome: 'Solve five indexing problems',
    nextAction: 'Attempt problem one', minutes: 25 });
  assert.equal(started.session.workTabId, 1);

  await h.chrome.tabs.update(2, { active: true });
  await h.flush();
  const [targetId, gate] = h.session.get('pending')[0];
  assert.equal(targetId, 2);
  assert.equal(h.tabs.get(gate.gateTabId).active, true);
  assert.equal((await h.message({ type: 'gate', targetId },
    { tab: { id: gate.gateTabId } })).gate.outcome, 'Solve five indexing problems');

  const request = { type: 'approve', targetId,
    blocker: 'I need the exact split rule for problem one' };
  assert.match((await h.message(request, { tab: { id: gate.gateTabId } })).error, /Wait/);
  h.advance(1001);
  assert.equal((await h.message(request, { tab: { id: gate.gateTabId } })).ok, true);
  await h.flush();
  assert.equal(h.tabs.get(2).active, true);

  h.advance(180_001);
  await h.listeners.alarm({ name: 'return-to-output' });
  await h.flush();
  assert.equal(h.tabs.get(1).active, true);
});
