# Focus Gate prototype

Focus Gate is a local Chrome/Brave extension for one browser window. Start a timed session by naming an observable end-of-block output and the next action that produces it. Switching to another tab sends you back to the work tab and opens a pause page. Name the specific blocker that the other tab resolves. After a 1-second pause, you can visit it for three minutes; then the work tab returns. Repeated attempts at the same tab within 10 minutes increase the pause to 5 and then 15 seconds.

## Install locally

1. Open `chrome://extensions` in Chrome or `brave://extensions` in Brave.
2. Turn on Developer mode and choose **Load unpacked**.
3. Select this `FocusGate` folder.
4. Open the tab you are working in, click the extension icon, enter your output, next action, and session length, and start.

This is a prototype. It watches tab activation within the starting browser window. It does not detect productive procrastination inside the current tab, block navigation inside that tab, new browser windows, other browsers, or other apps. A tab may flash briefly because Chrome reports a tab change after it happens. You can disable the extension or end the session. Keep SelfControl for site blocking. The measurable experiment is whether you produce the named output, not how many minutes the extension was active.

## Design boundary

The core rule is: `tab switched -> return to work tab -> show gate -> wait + named blocker -> allow a three-minute support visit -> return`. Browser events, session storage, and the gate page are the scaffolding around that rule. The blocker prompt is a deliberate pause, not an automatic test of legitimacy.
