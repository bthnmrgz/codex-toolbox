# Codex Toolbox

See how many tokens a Codex chat has used, how much of your weekly quota it may account for, and which files and commands contributed to that usage.

The Mac app puts a counter beside **Share**. It follows the active local chat and opens directly to **Token usage**. The optional Codex plugin shows a compact summary for the current chat.

[Install](#install) · [How the numbers work](#how-the-numbers-work) · [Local data](#local-data) · [Türkçe](README.tr.md)

<p>
  <img src="docs/mac-haftalik.png" width="365" alt="Chat total, weekly share and a breakdown of input by activity">
  <img src="docs/mac-files-dark.png" width="365" alt="Files read in another chat with read counts and estimated tokens in dark mode">
</p>

Screenshots use sample data. Codex Toolbox is an independent project unaffiliated with OpenAI.

## Use the counter

- Click the counter or press **⌥⌘P** with Codex in front. Hover over it for exact counts and the weekly reset time.
- Switch views with **←** and **→**. Use **Esc** to go back or close the panel. Clicking outside also closes it.
- To track a specific chat, use the chat icon at the top left. Choose **Follow the active chat** to resume automatic tracking. Restarting also restores automatic tracking.
- Right-click the counter for positioning, appearance and startup options. Native settings are in Turkish. Usage views are in English.

## Ask about this chat

Click **Explain usage ↗** at the bottom of the panel to send one question directly to the active Codex chat. Codex is asked to explain the biggest contributor in two plain sentences and suggest one way to save tokens. This uses a normal chat turn.

The question includes cumulative token counts and, when available, the largest identified activity category by input. It excludes file names, commands, results and conversation text. The Mac app needs Accessibility permission, one Codex window and an empty, idle editor. If you pinned another chat, open it in Codex first. Check the draft if delivery can’t be confirmed. The app never automatically resends.

The optional plugin shows the same button when the host supports chat messages. The standalone browser preview only displays usage.

## How the numbers work

**Chat total** adds cumulative input and model output. Context compaction can shrink the latest request while the chat total stays intact. Cached tokens are part of input and count once.

**Weekly share** estimates how much of your weekly allowance this chat used. The app compares local usage records from the same account and quota period, weighting activity by model and token type. For example, if recorded usage increases by 6 percentage points and this chat accounts for half the weighted activity, its estimated share is 3%. Missing activity on other devices can affect the estimate. The percentage stays unavailable until there is enough evidence.

| View | What to look for |
| --- | --- |
| [Input](docs/mac-girdi.png) | See cached and uncached tokens. Expand an activity or [turn](docs/mac-turlar.png) to inspect the full requests that followed it, including prior context. |
| [Credits](docs/mac-credits.png) | Compare the estimated cost of uncached input, cached input and model output at the standard rates bundled with the app. Plan coverage, speed and pricing changes can affect actual charges. |
| [Files](docs/mac-files.png) | Check read counts and estimated tokens for recorded file text. Shared reads appear in each file’s count and contribute tokens only once under Outputs. |
| [Commands](docs/mac-commands.png) | Review estimated tokens in commands, grouped by program. Arguments stay hidden. |
| [Outputs](docs/mac-outputs.png) | Match results to commands by run number. Results already include file text. |

File, command and result estimates describe recorded text. A model request can include that text many times. Adding these views together would double-count some content.

## Install

The Mac app and plugin work independently. Download the source or clone the repository, then open a terminal in the folder containing `package.json`.

### Mac app

Use macOS 14 or later, Codex desktop, Node.js 22.13 or later, a recent Xcode toolchain and an Apple Development signing identity in Keychain. Keep Node installed after building.

```sh
npm ci --ignore-scripts
npm run build:mac
open "macos/build/Codex Toolbox.app"
```

Keep the app at a stable path. With Accessibility access, the app locates the Share button precisely. Without it, usage tracking still works, the position is estimated from window bounds and sending a question is unavailable. You can drag the counter to adjust its position.

Right-click the counter and enable **Codex ile aç** for automatic startup and recovery after an unexpected exit. The app quits when Codex quits. Choosing Quit manually pauses recovery for that Codex session. Disable automatic startup before removing the app.

### Optional Codex plugin

The bundled plugin requires Node.js 22.13 or later and a Codex installation that supports local plugins.

```sh
codex plugin marketplace add "$PWD"
codex plugin add codex-toolbox@codex-toolbox-local
```

Reopen Codex to refresh loaded tools. Where supported, open **Codex Toolbox** in the side panel or open [Usage.codextoolbox](Usage.codextoolbox). The plugin shows token totals, estimated credits and weekly share. The floating counter and detailed activity views are in the Mac app.

## Local data

- The app reads Codex settings, the active chat and local usage records from `$CODEX_HOME` (default `~/.codex`). Weekly estimates use records from other chats on the same account. With multiple windows, tracking follows the last local route recorded by Codex.
- The Mac panel can show chat titles, short turn labels and file names. Opening **Files**, **Commands** or **Outputs** loads recorded command data on demand. It never reruns commands or reopens project files to measure them.
- The plugin returns usage metrics for the thread supplied by Codex. Only clicking **Explain usage** asks Codex a question. Upgrading leaves saved data from older versions untouched.
- Review screenshots for personal information before sharing. Keep local profiles, session logs, signing credentials and built applications out of contributions.

## Development

After installing dependencies, run `npm run build` to rebuild the plugin and `npm test` for the automated checks. See [additional tests](README.tr.md#testler) and [dependency notices](plugins/codex-toolbox/dist/THIRD-PARTY-NOTICES.txt).
