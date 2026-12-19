# Codex Usage

See how many tokens your current Codex chat has used, what those tokens would cost through the API, and how much of your weekly allowance the chat accounts for.

[Install](#install) · [Use the counter](#use-the-counter) · [How the numbers work](#how-the-numbers-work) · [Compare plans](#compare-plans) · [Advanced](#advanced) · [Privacy](#local-data) · [Türkçe](README.tr.md)

The Mac app follows the active local chat. Click the counter beside **Share** to open **Credits**. Switch to **Compare** to see how the same work would fit on other plans.

**Ask your coding agent to install the Mac counter**

```text
Install the floating Codex Usage counter from https://github.com/bthnmrgz/codex-usage on this Mac. Follow AGENTS.md, open the app and verify that it works.
```

<p>
  <img src="docs/mac-credits.png" width="365" alt="Credits for a sample chat. 101,163 tokens, 5.13 estimated credits and a $0.21 API equivalent.">
  <img src="docs/mac-compare.png" width="365" alt="The same chat would use about 147.65% of a Plus weekly allowance and 5.68% on Pro 500.">
</p>

This example chat used an estimated **5.13 credits**. The same tokens would cost about **$0.21** at standard API rates. The app calculates that comparison locally, without an API key or an extra charge.

<details>
<summary>See a second example in dark mode</summary>

<p>
  <img src="docs/mac-credits-dark.png" width="365" alt="A smaller chat in dark mode with a sub-cent API estimate of $0.0072.">
  <img src="docs/mac-compare-dark.png" width="365" alt="The smaller chat’s estimated weekly share on four plans in dark mode.">
</p>

</details>

All screenshots use sample data. Codex Usage is an independent project unaffiliated with OpenAI.

## Install

The **Mac app (0.21.1)** and **Codex plugin (0.7.0)** work independently. Choose the Mac app for the floating counter and detailed activity views, or the [plugin](docs/plugin-credits.png) for a summary inside Codex.

[Download the source](https://github.com/bthnmrgz/codex-usage/archive/refs/heads/main.zip) or clone the repository. Run the commands below from the folder containing `package.json`.

### Mac app

Use macOS 14 or later, Codex desktop, Node.js 22.13 or later with npm, and Apple Command Line Tools with the macOS 14 SDK or newer. Keep Node installed. No Apple developer account or certificate is required for a local install.

```sh
npm run install:mac
```

From a fresh checkout, the [agent installer](AGENTS.md) installs the locked dependencies, builds the app on your Mac, checks the app and its reader, then opens `~/Applications/Codex Usage.app`. To update, quit Codex Usage and run the same command from a fresh copy of the latest source. macOS may ask for Accessibility again after a local rebuild.

**Existing Apple Development builds only.** Quit the app and keep its current signing identity. In a fresh checkout run `npm ci --ignore-scripts`, then `npm run build:mac -- --out "/path/to/parent"`. Replace the example path with the folder containing the existing `Codex Usage.app` and reopen it there. Skip the local installer.

Keep the app at a stable path. With Accessibility access, the app locates the Share button precisely. Without it, usage tracking still works, the position is estimated from window bounds and sending a question is unavailable. You can drag the counter to adjust its position.

Right-click the counter and enable **Codex ile aç** for automatic startup and recovery after an unexpected exit. The app quits when Codex quits. Choosing Quit manually pauses recovery for that Codex session. Disable automatic startup before removing the app.

### Optional Codex plugin

The bundled plugin requires Node.js 22.13 or later and a Codex installation that supports local plugins.

```sh
codex plugin marketplace add "$PWD"
codex plugin add codex-usage@codex-usage-local
```

Reopen Codex to refresh loaded tools. Where supported, open **Codex Usage** in the side panel or open [Usage.codexusage](Usage.codexusage). The [plugin panel](docs/plugin-credits.png) shows input and output tokens, credits, the API equivalent and weekly plan comparisons.

## Use the counter

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/mac-counter-dark.png">
  <img src="docs/dugme.png" width="128" alt="The counter shows the chat’s token total and estimated share of the weekly allowance.">
</picture>

- Click the counter or press **⌥⌘P** with Codex in front. Hover over it for exact counts and the weekly reset time.
- In **Credits**, click [**Standard rates**](docs/mac-rates.png) beside the model name to see token counts and rates. Open **Advanced** for input, files, commands and outputs.
- Click the chat title to track a specific chat. Choose **Follow the active chat** to resume automatic tracking. Restarting also restores automatic tracking.
- Switch visible tabs with **←** and **→**. Press **Esc** to return from Advanced or the chat picker. On the main panel, press **Esc** or click outside to close it.
- Right-click the counter for positioning, appearance and startup options. Native settings are in Turkish. Usage views are in English.

## How the numbers work

| Reading | What it tells you |
| --- | --- |
| **Chat total** | Input plus output since the start of the chat. Cached tokens count once. Summarizing older messages can shrink the next request while the chat total keeps growing. |
| **Estimated credits** | [Codex credits](https://learn.chatgpt.com/docs/pricing#token-rates) measure usage. The three rows split the estimate between new input, cached input and replies. The price of purchased credits depends on your plan. |
| **API equivalent** | What those same tokens would cost at [standard API prices](https://developers.openai.com/api/docs/pricing) in USD. It is a comparison, separate from your subscription bill. |
| **Weekly share** | The selected chat’s estimated share of your weekly allowance during the current quota period. |

<details>
<summary>How the API estimate is calculated</summary>

The [sample breakdown](docs/mac-rates.png) contains 21,050 new input tokens, 79,990 cached input tokens and 123 output tokens. Together they add up to 101,163 tokens. Cached input costs less than new input, so a token count alone cannot tell you the price.

Each request uses its own model rates. Above 272,000 input tokens including cache hits, long rates apply to the whole request. Reported [cache writes](https://developers.openai.com/api/docs/guides/prompt-caching) use the default 30-minute rate. Tool fees and speed premiums are excluded. Missing prices or incomplete records leave the dollar estimate unavailable. The app uses local rates from December 19, 2026 and makes no API call for this calculation.

</details>

### Compare plans

Open **Compare** beside **Credits** on the Mac, or below the weekly estimate in the plugin. The checkmark identifies your plan on the Mac. In the example above, the chat would exceed the Plus weekly allowance by **47.65%**.

The app measures the change in reported weekly usage, then estimates this chat’s share using local activity from the same account, weighted by model and token type. If usage rises by six percentage points and the chat accounts for half the activity, its estimated share is **3%**. Missing records from other devices can affect this estimate.

Compare uses the chat’s recorded model and relative plan capacities from [ModelDial](https://modeldial.com/en/subscriptions/codex?currency=USD&period=month&provider=OpenAI&view=catalog) (December 2026). These are unofficial estimates. A plan with twice the capacity would show half the share. When data is missing or the model or plan is unsupported, the panel leaves the comparison unavailable.

## Advanced

Open **Advanced** for a closer look at a chat. Select a view below to see its screenshot.

| View | What to look for |
| --- | --- |
| [Input](docs/mac-haftalik.png) | Expand an [action](docs/mac-girdi.png) or [turn](docs/mac-turlar.png) to inspect the input sent on each request, including prior context. |
| [Files](docs/mac-files.png) | See how often each file was read and the estimated tokens in the recorded text. [Dark mode](docs/mac-files-dark.png) |
| [Commands](docs/mac-commands.png) | Check how many tokens the commands themselves used. Arguments stay hidden. |
| [Outputs](docs/mac-outputs.png) | Match run numbers to see how much text a command returned. A shared result counts once here. |

For example, command **#5** (`cat`) uses 10 tokens for the command and returns about 1,170 tokens. Those results already include the file contents. Adding file and output totals would count the same text twice.

## Ask about this chat

Click **Explain usage ↗** at the bottom of the panel to send one question directly to the active Codex chat. Codex is asked to explain the biggest contributor in two plain sentences and suggest one way to save tokens. This uses a normal chat turn.

The question includes cumulative token counts and, when available, the largest identified activity category by input. It excludes file names, commands, results and conversation text. The Mac app needs Accessibility permission, one Codex window and an empty, idle editor. If you pinned another chat, open it in Codex first. Check the draft if delivery can’t be confirmed. The app never automatically resends.

The optional plugin shows the same button when the host supports chat messages. The standalone browser preview only displays usage.

## Local data

- The app reads Codex settings, the active chat and local usage records from `$CODEX_HOME` (default `~/.codex`). Weekly estimates use records from other chats on the same account. With multiple windows, tracking follows the last local route recorded by Codex.
- The Mac panel can show chat titles, short turn labels and file names. Opening **Files**, **Commands** or **Outputs** loads recorded command data on demand. It never reruns commands or reopens project files to measure them.
- The plugin returns usage metrics for the thread supplied by Codex. Only clicking **Explain usage** asks Codex a question. Upgrading leaves saved data from older versions untouched.
- Review screenshots for personal information before sharing. Keep local profiles, session logs, signing credentials and built applications out of contributions.

## Development

After installing dependencies, run `npm run build` to rebuild the plugin and `npm test` for the automated checks. Use `npm run test:codex` for an isolated plugin install and `npm run test:ui` for the browser panel. On macOS, `npm run test:mac` and `npm run test:auto-start` cover the native panel and startup behavior.

[Dependency notices](plugins/codex-usage/dist/THIRD-PARTY-NOTICES.txt)
