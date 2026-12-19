# Codex Usage

See how many credits a Codex chat may have used and compare its share of the weekly allowance across plans.

The Mac app puts a token counter beside **Share**. It follows the active local chat and opens to **Credits**, with **Compare** one tab away. The optional Codex plugin shows a compact summary for the current chat.

[Install](#install) · [Compare plans](#compare-plans) · [How the numbers work](#how-the-numbers-work) · [Local data](#local-data) · [Türkçe](README.tr.md)

<p>
  <img src="docs/mac-credits.png" width="365" alt="Estimated credits for new context, reused context and model replies">
  <img src="docs/mac-compare.png" width="365" alt="The same sample chat on Plus, Pro 100, Pro 200 and Pro 500, with the current plan marked">
</p>

Screenshots use sample data. Codex Usage is an independent project unaffiliated with OpenAI.

## Use the counter

- Click the counter or press **⌥⌘P** with Codex in front. Hover over it for exact counts and the weekly reset time.
- In **Credits**, click **Standard rates** beside the model name to see token counts and rates. Open **Advanced** for input, files, commands and outputs.
- Click the chat title to track a specific chat. Choose **Follow the active chat** to resume automatic tracking. Restarting also restores automatic tracking.
- Switch visible tabs with **←** and **→**. Press **Esc** to return from Advanced or the chat picker. On the main panel, press **Esc** or click outside to close it.
- Right-click the counter for positioning, appearance and startup options. Native settings are in Turkish. Usage views are in English.

## Compare plans

Select **Compare** next to **Credits** on the Mac or under the weekly estimate in the plugin. Each row estimates how much of that plan’s weekly allowance the selected chat would use. Your plan is marked, and the Mac panel keeps the credit estimate visible at the top. A result of **125%** means this work would exceed one weekly allowance by a quarter. Opening Compare sends nothing to the chat.

The calculation starts with this chat’s estimated share in the current quota period. It multiplies that share by the ratio of the current plan’s capacity to the target plan’s capacity for the same model. If the target plan has twice the capacity, a 6% share becomes 3%.

[OpenAI’s plan comparison](https://help.openai.com/en/articles/9793128-about-chatgpt-pro-tiers) gives no exact weekly conversion ratios. We use a bundled [ModelDial snapshot](https://modeldial.com/en/subscriptions/codex?currency=USD&period=month&provider=OpenAI&view=catalog) from December 2026, which includes measured and extrapolated values. These are unofficial estimates. The projection uses the model recorded for this chat, even if earlier turns used other models. Changes in rates, limits or speed can affect results. Compare stays unavailable when local evidence or a comparable plan or model is missing.

## Ask about this chat

Click **Explain usage ↗** at the bottom of the panel to send one question directly to the active Codex chat. Codex is asked to explain the biggest contributor in two plain sentences and suggest one way to save tokens. This uses a normal chat turn.

The question includes cumulative token counts and, when available, the largest identified activity category by input. It excludes file names, commands, results and conversation text. The Mac app needs Accessibility permission, one Codex window and an empty, idle editor. If you pinned another chat, open it in Codex first. Check the draft if delivery can’t be confirmed. The app never automatically resends.

The optional plugin shows the same button when the host supports chat messages. The standalone browser preview only displays usage.

## How the numbers work

**Estimated credits** measures this chat’s [Codex usage](https://learn.chatgpt.com/docs/pricing#token-rates) in credits. Purchase prices vary by plan. The three rows show how new context, reused context and model replies contribute to that total.

**API equivalent** estimates what the same tokens would cost at [standard API prices](https://developers.openai.com/api/docs/pricing) in USD. The comparison adds no charge. For example, a single GPT-6.3 Astra request with 20,000 fresh input tokens, 100,000 cache hits and 1,000 output tokens comes to 6 credits or about $0.24 via the API.

Each request uses its own model rates. Above 272,000 input tokens including cache hits, long rates apply to the whole request. Reported [cache writes](https://developers.openai.com/api/docs/guides/prompt-caching) use the default 30-minute rate. Tool fees and speed premiums are excluded. Missing prices or incomplete records leave the dollar estimate unavailable. The app uses local rates from December 19, 2026 and makes no API call for this calculation.

**Chat total** adds cumulative input and model output. Context compaction can shrink the latest request while the chat total stays intact. Cached tokens are part of input and count once.

**Weekly share** estimates how much of your weekly allowance this chat used. The app compares local usage records from the same account and quota period, weighting activity by model and token type. For example, if recorded usage increases by 6 percentage points and this chat accounts for half the weighted activity, its estimated share is 3%. Missing activity on other devices can affect the estimate. The percentage stays unavailable until there is enough evidence.

| Advanced tab | What to look for |
| --- | --- |
| [Input](docs/mac-girdi.png) | See cached and uncached tokens. Expand an activity or [turn](docs/mac-turlar.png) to inspect the full requests that followed it, including prior context. |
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
open "macos/build/Codex Usage.app"
```

Keep the app at a stable path. With Accessibility access, the app locates the Share button precisely. Without it, usage tracking still works, the position is estimated from window bounds and sending a question is unavailable. You can drag the counter to adjust its position.

Right-click the counter and enable **Codex ile aç** for automatic startup and recovery after an unexpected exit. The app quits when Codex quits. Choosing Quit manually pauses recovery for that Codex session. Disable automatic startup before removing the app.

### Optional Codex plugin

The bundled plugin requires Node.js 22.13 or later and a Codex installation that supports local plugins.

```sh
codex plugin marketplace add "$PWD"
codex plugin add codex-usage@codex-usage-local
```

Reopen Codex to refresh loaded tools. Where supported, open **Codex Usage** in the side panel or open [Usage.codexusage](Usage.codexusage). The plugin shows token totals, estimated credits, weekly share and plan comparisons. The floating counter and detailed activity views are in the Mac app.

## Local data

- The app reads Codex settings, the active chat and local usage records from `$CODEX_HOME` (default `~/.codex`). Weekly estimates use records from other chats on the same account. With multiple windows, tracking follows the last local route recorded by Codex.
- The Mac panel can show chat titles, short turn labels and file names. Opening **Files**, **Commands** or **Outputs** loads recorded command data on demand. It never reruns commands or reopens project files to measure them.
- The plugin returns usage metrics for the thread supplied by Codex. Only clicking **Explain usage** asks Codex a question. Upgrading leaves saved data from older versions untouched.
- Review screenshots for personal information before sharing. Keep local profiles, session logs, signing credentials and built applications out of contributions.

## Development

After installing dependencies, run `npm run build` to rebuild the plugin and `npm test` for the automated checks. See [additional tests](README.tr.md#testler) and [dependency notices](plugins/codex-usage/dist/THIRD-PARTY-NOTICES.txt).
