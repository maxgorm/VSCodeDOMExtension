# Element → Copilot

Element → Copilot is a VS Code extension that lets you capture any DOM element from an already running Chromium browser (Chrome, Edge, Brave) and instantly generate a Copilot-ready prompt containing selectors, attributes, computed styles, and your own instruction. The prompt is copied to the clipboard and opened in a new editor tab so you can paste it directly into Copilot Chat.

## ✨ Features

- One-click status bar command: “Pick DOM Element” toggles Chrome DevTools inspect mode via the Chrome DevTools Protocol (CDP).
- Auto-selects the best `localhost` tab (configurable) or lets you choose a target tab manually.
- Captures DOM metadata, attributes (including ARIA/test IDs), computed styles, and produces both CSS selector and XPath.
- Robust selector builder verifies uniqueness and falls back gracefully when necessary.
- Prompts you for a free-form instruction, then composes the exact Copilot prompt template and copies it to the clipboard.
- Stores the last prompt for quick re-copying.
- Provides clear warnings for iframe boundary issues and shadow DOM limitations.

## 🚀 Quick Start

1. **Install dependencies**:
	 ```powershell
	 npm install
	 ```
2. **Build the extension**:
	 ```powershell
	 npm run build
	 ```
3. **Launch VS Code in Extension Development Host**: Press <kbd>F5</kbd> (or use the “Run Extension” debug configuration included in `.vscode/launch.json`).
4. **Start Chrome/Edge with CDP enabled** (see instructions below).
5. Use the status bar item **“Pick DOM Element”** or run the command **Element → Copilot: Pick DOM Element** from the Command Palette.

> **Tip:** You can re-run the last generated prompt with **Element → Copilot: Copy Last Prompt**.

## 🧭 Commands

| Command ID | Title | Description |
| --- | --- | --- |
| `elementToCopilot.pickElement` | Element → Copilot: Pick DOM Element | Connects to the selected browser target, enables inspect mode, waits for your click, then builds and copies the prompt. |
| `elementToCopilot.copyLastPrompt` | Element → Copilot: Copy Last Prompt | Copies the most recently generated Copilot prompt back to the clipboard. |
| `elementToCopilot.openTargetPicker` | Element → Copilot: Choose Target Tab | Opens a Quick Pick of all discovered tabs so you can change the active target. |

The extension also shows a status bar button on the right side. While inspect mode is active it changes to **“Inspecting… (Esc to cancel)”**.

## ⚙️ Configuration

All settings live under the `elementToCopilot` namespace. You can adjust them in VS Code Settings UI or `settings.json`.

| Setting | Type / Default | Description |
| --- | --- | --- |
| `elementToCopilot.debugPort` | Number, default `9222` | CDP port exposed by the browser. Must match the `--remote-debugging-port` you launch Chrome/Edge with. |
| `elementToCopilot.targetUrlPattern` | String (regex), default `"(localhost|127\.0\.0\.1)"` | Regex used to auto-select the most relevant tab. |
| `elementToCopilot.fallbackToAnyTab` | Boolean, default `true` | If no tabs match the pattern, allow picking any tab instead. |
| `elementToCopilot.maxInnerTextChars` | Number, default `200` | Maximum characters of inner text to include in the prompt sample. |
| `elementToCopilot.includeComputedStyles` | Array of strings, default `["font-size","color","display","font-weight","line-height"]` | Computed CSS properties to gather. |
| `elementToCopilot.selector.maxDepth` | Number, default `6` | How far up the ancestor chain the selector builder should travel. |
| `elementToCopilot.selector.useDataAttributes` | Boolean, default `true` | Prefer using `data-testid`, `data-test`, `data-cy`, etc. when available. |
| `elementToCopilot.preferEdge` | Boolean, default `false` | When both Chrome and Edge are open, tilt selection toward Edge tabs. |

## 🧪 Testing & Quality

- **Compile**: `npm run build`
- **Unit tests**: `npm test`

These commands must pass prior to packaging or publishing the extension.

## 🧰 Development Scripts

| Script | What it does |
| --- | --- |
| `npm run build` | Compiles TypeScript using the project `tsconfig.json`. |
| `npm run watch` | Runs the TypeScript compiler in watch mode. |
| `npm test` | Executes Jest unit tests (`test/selector.spec.ts`, `test/prompt.spec.ts`). |
| `npm run package` | Packages the extension via `vsce` (install globally or adjust PATH). |

## 🌐 Launching Chromium with CDP

**⚠️ Important**: This extension requires Chrome to be launched with remote debugging enabled. Regular Chrome won't work.

See **[CHROME_SETUP.md](CHROME_SETUP.md)** for detailed instructions, scripts, and troubleshooting.

### Quick Start (Windows)

```powershell
# Close all Chrome instances first
Get-Process chrome -ErrorAction SilentlyContinue | Stop-Process -Force

# Launch Chrome with CDP enabled
Start-Process "C:\Program Files\Google\Chrome\Application\chrome.exe" -ArgumentList '--remote-debugging-port=9222','--user-data-dir=C:\Temp\chrome-cdp-profile'
```

### Quick Start (macOS)

```bash
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome \
  --remote-debugging-port=9222 \
  --user-data-dir=/tmp/chrome-cdp-profile
```

### Quick Start (Linux)

```bash
google-chrome \
  --remote-debugging-port=9222 \
  --user-data-dir=/tmp/chrome-cdp-profile
```

**💡 Tip**: Create a desktop shortcut or script to make launching easier. See [CHROME_SETUP.md](CHROME_SETUP.md) for examples.

## 📋 Manual Test Plan

Use a local app (React/Tailwind or similar) running on `http://localhost:3000` and verify:

1. **Simple element with ID** – ensure selector resolves to the ID and prompt includes the text snippet.
2. **Element with test ID** – verify data attribute is preferred when `selector.useDataAttributes` is `true`.
3. **List item requiring `:nth-of-type`** – confirm selector adds positional context and guidance section warns when not unique.
4. **Shadow DOM element** – observe generated warning and XPath fallback usage.
5. **Iframe element (same origin)** – check that cross-frame warning appears when frame IDs differ.
6. **Cancel inspect** – press <kbd>Esc</kbd> in VS Code to ensure inspect mode stops and status bar resets.

## 🛠 Troubleshooting

| Symptom | Explanation & Fix |
| --- | --- |
| **“Unable to reach Chrome DevTools Protocol…”** | Browser was not launched with `--remote-debugging-port`. Start Chrome/Edge with the flag or adjust `elementToCopilot.debugPort`. |
| **“No matching browser tab found”** | No tab matched `targetUrlPattern`. Either open your `localhost` site or enable `fallbackToAnyTab` and pick manually. |
| **Port already in use** | Another process is using the port. Close the other browser instance or pick a different port in both VS Code settings and launch command. |
| **Inspect timeout** | No click within 30 seconds. Re-run command and try again. |
| **Cross-origin iframe** | CDP cannot pierce into cross-origin frames. Open the frame’s URL in its own tab and reconnect the extension. |
| **Shadow DOM selectors fail** | CSS selectors cannot pierce shadow roots reliably. Use the generated XPath or modify the component. |

## 📦 Packaging & Release

1. `npm run build`
2. Optional: `npm test`
3. `npm run package` (requires `vsce`; install globally with `npm install -g @vscode/vsce` if needed). The output VSIX can be shared or published to the Marketplace.

## 🔐 Privacy

All processing happens locally. The extension does not collect telemetry or send network requests beyond the local CDP connection to your browser.

## 📜 License

Distributed under the [MIT License](LICENSE).
