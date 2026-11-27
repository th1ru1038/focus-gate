const status = document.querySelector("#status");
const form = document.querySelector("#form");
const stop = document.querySelector("#stop");
async function refresh() {
  const result = await chrome.runtime.sendMessage({ type: "status" });
  const session = result.session;
  form.hidden = !!session;
  stop.hidden = !session;
  status.textContent = session
    ? `Output: ${session.outcome}\nNext action: ${session.nextAction}\nUntil ${new Date(session.until).toLocaleTimeString()}`
    : "Start a session while your work tab is active.";
  status.style.whiteSpace = "pre-line";
}
form.addEventListener("submit", async event => {
  event.preventDefault();
  const result = await chrome.runtime.sendMessage({ type: "start",
    outcome: document.querySelector("#outcome").value,
    nextAction: document.querySelector("#nextAction").value,
    minutes: document.querySelector("#minutes").value });
  if (result.error) status.textContent = result.error;
  else await refresh();
});
stop.addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "stop" });
  await refresh();
});
refresh();
