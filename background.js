const KEY = "focusSession";
const RETURN_ALARM = "return-to-output";
const attempts = new Map();
const pending = new Map();
const oneSwitchPass = new Set();
let openingGate = false;
let hydrated;

function hydrate() {
  if (!hydrated) hydrated = (async () => {
    const data = await chrome.storage.session.get(["attempts", "pending"]);
    for (const [id, times] of data.attempts || []) attempts.set(Number(id), times);
    for (const [id, gate] of data.pending || []) pending.set(Number(id), gate);
  })();
  return hydrated;
}

async function persist() {
  await chrome.storage.session.set({ attempts: [...attempts], pending: [...pending] });
}

async function session() {
  const data = await chrome.storage.local.get(KEY);
  const value = data[KEY];
  if (!value || value.until <= Date.now()) return null;
  return value;
}

async function stop() {
  await hydrate();
  await chrome.alarms.clear(RETURN_ALARM);
  await chrome.storage.local.remove(KEY);
  for (const gate of pending.values()) {
    try { await chrome.tabs.remove(gate.gateTabId); } catch (_) {}
  }
  pending.clear();
  attempts.clear();
  oneSwitchPass.clear();
  await chrome.storage.session.remove(["attempts", "pending"]);
}

async function guard(info) {
  await hydrate();
  if (openingGate) return;
  const current = await session();
  if (!current || current.windowId !== info.windowId) return;
  if (info.tabId === current.workTabId) {
    if (current.supportTabId) {
      delete current.supportTabId;
      delete current.supportUntil;
      await chrome.storage.local.set({ [KEY]: current });
      await chrome.alarms.clear(RETURN_ALARM);
    }
    return;
  }
  if (oneSwitchPass.delete(info.tabId)) return;

  let target;
  try { target = await chrome.tabs.get(info.tabId); } catch (_) { return; }
  if (target.url?.startsWith(chrome.runtime.getURL("gate.html"))) return;

  // onActivated is an observation, not a cancellable browser event. Return
  // immediately to the work tab, then show our own gate tab.
  try { await chrome.tabs.update(current.workTabId, { active: true }); }
  catch (_) { await stop(); return; }

  const existing = pending.get(info.tabId);
  if (existing) {
    try { await chrome.tabs.update(existing.gateTabId, { active: true }); return; }
    catch (_) { pending.delete(info.tabId); await persist(); }
  }

  const now = Date.now();
  const history = attempts.get(info.tabId) || [];
  const recent = history.filter(t => now - t < 10 * 60_000);
  recent.push(now);
  attempts.set(info.tabId, recent);
  await persist();
  const delayMs = recent.length === 1 ? 1000 : recent.length === 2 ? 5000 : 15000;

  openingGate = true;
  try {
    const gate = await chrome.tabs.create({
      windowId: info.windowId,
      url: chrome.runtime.getURL(`gate.html?target=${info.tabId}`),
      active: true
    });
    pending.set(info.tabId, {
      gateTabId: gate.id, targetId: info.tabId, createdAt: Date.now(),
      delayMs, outcome: current.outcome, nextAction: current.nextAction,
      title: target.title || target.url || "Another tab"
    });
    await persist();
  } finally { openingGate = false; }
}

chrome.tabs.onActivated.addListener(info => { guard(info).catch(console.error); });
chrome.tabs.onRemoved.addListener(async tabId => {
  await hydrate();
  const current = await session();
  if (current?.workTabId === tabId) { await stop(); return; }
  for (const [targetId, gate] of pending) {
    if (gate.gateTabId === tabId || targetId === tabId) pending.delete(targetId);
  }
  await persist();
});

chrome.alarms.onAlarm.addListener(async alarm => {
  if (alarm.name !== RETURN_ALARM) return;
  const current = await session();
  if (!current?.supportTabId || Date.now() < current.supportUntil - 1000) return;
  try {
    const active = await chrome.tabs.query({ active: true, windowId: current.windowId });
    if (active[0]?.id === current.supportTabId)
      await chrome.tabs.update(current.workTabId, { active: true });
  } catch (_) {}
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    await hydrate();
    if (message.type === "status") {
      sendResponse({ session: await session() });
    } else if (message.type === "start") {
      const outcome = String(message.outcome || "").trim();
      const nextAction = String(message.nextAction || "").trim();
      const minutes = Number(message.minutes);
      if (outcome.length < 10 || nextAction.length < 5 ||
          !Number.isFinite(minutes) || minutes < 1 || minutes > 240)
        return sendResponse({ error: "Enter a concrete output, next action, and 1 to 240 minutes." });
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab) return sendResponse({ error: "No active tab found." });
      await stop();
      const value = { outcome, nextAction, workTabId: tab.id, windowId: tab.windowId,
        until: Date.now() + minutes * 60_000 };
      await chrome.storage.local.set({ [KEY]: value });
      sendResponse({ session: value });
    } else if (message.type === "stop") {
      await stop();
      sendResponse({ ok: true });
    } else if (message.type === "gate") {
      const gate = pending.get(Number(message.targetId));
      if (!gate || gate.gateTabId !== sender.tab?.id) return sendResponse({ error: "Gate expired." });
      sendResponse({ gate });
    } else if (message.type === "approve") {
      const targetId = Number(message.targetId);
      const gate = pending.get(targetId);
      const current = await session();
      if (!current || !gate || gate.gateTabId !== sender.tab?.id)
        return sendResponse({ error: "Gate expired." });
      const blocker = String(message.blocker || "").trim();
      if (blocker.length < 15) return sendResponse({ error: "Name the specific blocker in at least 15 characters." });
      if (Date.now() - gate.createdAt < gate.delayMs)
        return sendResponse({ error: "Wait for the pause to finish." });
      pending.delete(targetId);
      await persist();
      oneSwitchPass.add(targetId);
      try {
        current.supportTabId = targetId;
        current.supportUntil = Date.now() + 3 * 60_000;
        await chrome.storage.local.set({ [KEY]: current });
        await chrome.alarms.create(RETURN_ALARM, { when: current.supportUntil });
        await chrome.tabs.update(targetId, { active: true });
        await chrome.tabs.remove(gate.gateTabId);
        sendResponse({ ok: true });
      } catch (_) {
        oneSwitchPass.delete(targetId);
        sendResponse({ error: "That tab is no longer available." });
      }
    }
  })().catch(error => sendResponse({ error: String(error) }));
  return true;
});
