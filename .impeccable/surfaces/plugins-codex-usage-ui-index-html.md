---
version: 1
slug: "plugins-codex-usage-ui-index-html"
primary_target: "plugins/codex-usage/ui/index.html"
related_targets: ["plugins/codex-usage/ui/panel.css","plugins/codex-usage/ui/panel.js"]
---

# Codex Usage

Show a single chat’s cumulative usage in the Codex side panel. Use the host theme, right-aligned tabular numbers and a visible keyboard focus ring.

The summary separates input, model output, estimated weekly share and standard credits. Explain unavailable estimates and withhold old metrics on errors or missing chat identity. Allow refreshing, expanding credit details and comparing weekly shares by plan. Label the current plan and identify unofficial estimates. Show Explain usage only when a valid question exists and the host can send text. Recheck the thread before sending.

Keep the column readable at small widths. Verify both themes, keyboard access, loading, missing records, a measured zero and changing counts in the isolated browser tests.
