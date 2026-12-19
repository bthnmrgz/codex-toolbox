# Installing Codex Usage for a user

When asked to install Codex Usage, use the **Mac counter beside Share** by default. The optional Codex plugin only shows an in-app summary. Install it separately only if requested, following the [plugin instructions](README.md#optional-codex-plugin).

1. Check for macOS 14 or later, Codex desktop, Node.js 22.13+ with npm, and Apple Command Line Tools with the macOS 14 SDK or newer. Check `node --version`, `npm --version`, `xcrun --find swiftc` and `xcrun --sdk macosx --show-sdk-version`. If tools are missing, help the user install them through their usual package manager or Apple's `xcode-select --install` prompt. Resume after the tools are ready. Keep Node installed.
2. Check for an existing installation in Applications, ~/Applications and the paths of running CodexUsage or UsageWatcher processes. Quit the existing app through its menu before updating. For an Apple Development build, **skip step 3**. Follow the [signed build instructions](README.md#mac-app) with the original signing identity and app directory. Do not run two copies together.
3. Use a fresh checkout of `https://github.com/bthnmrgz/codex-usage.git` in a new directory. From the repository root run the following as the desktop user.

   ```sh
   npm run install:mac
   ```

   This installs locked dependencies on a fresh checkout, builds locally, verifies the app and helper, checks the reader with an empty profile and opens `~/Applications/Codex Usage.app`. The app runs independently of the checkout. For a build without opening the UI, use `npm run install:mac -- --no-open`.

4. Confirm that the command succeeded and the installed process stays running. Bring Codex to the front and check the counter beside Share if you can see the desktop. Report any step you could not verify. An empty chat may have no token count yet.

The counter can run without Accessibility. Explain that permission is optional for precise placement and required for **Explain usage**. Leave Accessibility and **Codex ile aç** (start with Codex) to the user's choice. Never change macOS security settings, remove a conflicting app or upload chat records to complete an install.
