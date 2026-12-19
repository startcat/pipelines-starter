# app-checks

Every weekday morning, an agent goes through **your list of checks in a mobile app**, on a phone, emulator or simulator connected to your machine. You get a report with a screenshot for each verdict, and a notification only when something failed or needs a person.

The agent controls the device through [agent-device](https://github.com/callstack/agent-device), an open-source tool with its own MCP server.

## Install

You need [agent-device](https://github.com/callstack/agent-device) (`npm i -g agent-device`), what it asks for on your platform (`adb` for Android, Xcode for iOS), and your app already installed on the device.

Write your list of checks. Start from [`example-checklist.md`](example-checklist.md): one `## ` heading per check, with the steps and what you expect to see.

```bash
cd pipelines-starter
mkdir -p checklists && cp pipelines/app-checks/example-checklist.md checklists/my-app.md
pipelines doctor app-checks
pipelines install app-checks --set app=com.example.app --set platform=android \
  --set device=emulator-5554 --set checklist=checklists/my-app.md
```

That's it: it runs Monday to Friday at 07:00, as long as the device is connected and unlocked. To try it right now, use the same options with `run`:

```bash
pipelines run app-checks --set app=com.example.app --set platform=android \
  --set device=emulator-5554 --set checklist=checklists/my-app.md
```

## Configure

| Param | Default | What it does |
|---|---|---|
| `app` | (required) | The app to test: its package on Android, its bundle id on iOS. |
| `platform` | (required) | `android` or `ios`. |
| `device` | (required) | The only device it may use: the serial from `adb devices`, or the UDID from `xcrun simctl list devices`. |
| `checklist` | (required) | Your Markdown file, relative to the repo root or absolute. |

It never picks a device for you, so it can't end up on a phone somebody is using. To change the spending cap or the time limit, edit `max_cost_usd` and `timeout` in [`pipeline.yaml`](pipeline.yaml).

## What you get

A report at `reports/app-checks/latest.md`, with the folder of each run and its screenshots next to it. Every check ends in one of three ways:

| Result | When |
|---|---|
| `pass` | It went as your list says, and there is a screenshot. |
| `fail` | It didn't, there is a screenshot, and the notes say how to repeat it. |
| `not checked` | The agent wasn't sure, didn't get there, or gave a verdict without a screenshot. Look at it yourself. |

When a check fails or needs a person, the run ends as `failed` on purpose and you get a notification. When everything passes, it stays quiet. If it goes more than three days without a good run, you get a notification too (`stale_after: 80h`).

## Writing checks that last

- **The app keeps its data between runs.** A welcome screen that shows up only the first time is there on Monday and gone on Tuesday, and its check becomes `not checked` every day. Write checks that start from how the app was left the day before, or clear the app's data before the run (on Android, `adb -s <serial> shell pm clear <package>`, which also signs you out).
- **One check per one-time screen.** Before it reports a `fail`, the agent starts the app again to repeat the check, and a welcome screen may not come back. Put everything you want to know about it in the same check.
- **Say what you expect, not just where to look.** "The days left match the date" finds a wrong number. "The screen looks fine" doesn't.
- **Five or ten short checks work better than one long one.** Each gets its own verdict and its own screenshot.

For reference, five checks in a real Android app took about a minute and a quarter and cost $0.25. So far it has been tried on an Android emulator, not on iOS.

## Safety

- **A script checks the agent's word.** A `pass` needs a screenshot of that check, and a `fail` needs one from that run. Without it, the check becomes `not checked`.
- **One device, one app, one folder.** [`scripts/device-mcp.mjs`](../../scripts/device-mcp.mjs) stands between the agent and agent-device: it fixes the device, the app it opens and the folder for screenshots, and hides every other tool (installing apps, changing settings, reading the clipboard...).
- **The agent has no shell** and can only write in the folder of its run.
- It is told not to buy, delete or change anything that can't be undone. That is an instruction, not a lock, and a tap can still lead out of your app (a link, or going back past its first screen): **use a test account and a test device.**
- What the app shows on screen is sent to Claude. Don't point it at screens with real people's data.
- Each run stops at $2 or 30 minutes.
