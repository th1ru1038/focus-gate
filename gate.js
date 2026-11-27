const targetId = Number(new URLSearchParams(location.search).get("target"));
const button = document.querySelector("#continue");
const blocker = document.querySelector("#blocker");
const error = document.querySelector("#error");
async function init() {
  const result = await chrome.runtime.sendMessage({ type: "gate", targetId });
  if (result.error) { error.textContent = result.error; return; }
  const gate = result.gate;
  document.querySelector("#task").textContent = `Output: ${gate.outcome}`;
  document.querySelector("#action").textContent = `Return to: ${gate.nextAction}`;
  document.querySelector("#target").textContent = `Requested tab: ${gate.title}`;
  const tick = () => {
    const seconds = Math.ceil((gate.createdAt + gate.delayMs - Date.now()) / 1000);
    button.disabled = seconds > 0;
    button.textContent = seconds > 0 ? `Wait ${seconds}s` : "Continue to tab";
  };
  tick();
  const timer = setInterval(() => { tick(); if (!button.disabled) clearInterval(timer); }, 200);
}
button.addEventListener("click", async () => {
  error.textContent = "";
  const result = await chrome.runtime.sendMessage({ type: "approve", targetId, blocker: blocker.value });
  if (result.error) error.textContent = result.error;
});
init();
