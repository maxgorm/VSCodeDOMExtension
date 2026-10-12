# Element → Copilot

A VS Code extension that turns "point at something in the browser" into a ready-to-paste Copilot prompt.

Click any element on a page you already have open in Chrome, Edge or Brave. The extension reads it through the Chrome DevTools Protocol (CDP), collects its selector, attributes, text and computed styles, asks what you want changed, and builds a structured prompt. The prompt is copied to your clipboard and opened in an editor tab, so you can paste it straight into Copilot Chat.

No browser extension is involved. Everything runs from VS Code against a browser started with remote debugging enabled.

## How it works

1. Start Chrome or Edge with `--remote-debugging-port=9222`.
2. In VS Code, click **Pick DOM Element** in the status bar (or run it from the Command Palette).
3. Click the element you care about in the browser. The extension turns on DevTools inspect mode through CDP.
4. Type a plain-language instruction, for example "make this heading larger and blue".
5. Paste the generated prompt into Copilot Chat.

The prompt includes:

- a CSS selector that is checked for uniqueness, plus an XPath fallback
- the element's attributes, including ARIA roles and test IDs (`data-testid` and similar)
- a sample of its text and selected computed styles
- the page URL and your instruction

## Commands

| Command | What it does |
| --- | --- |
| `Element → Copilot: Pick DOM Element` | Connects to the browser, enters inspect mode, and builds the prompt after you click |
| `Element → Copilot: Copy Last Prompt` | Copies the most recent prompt to the clipboard again |
| `Element → Copilot: Choose Target Tab` | Lets you pick which browser tab to inspect |

By default it auto-selects the best `localhost` tab. The CDP port, tab-matching regex, computed-style list and selector behaviour are configurable under the `elementToCopilot.*` settings.

## Tech

TypeScript, the VS Code extension API, the Chrome DevTools Protocol, and Jest for unit tests.

## Repository layout

| Path | Contents |
| --- | --- |
| [`element-to-copilot/`](element-to-copilot/) | The extension: source in `src/`, with its own [README](element-to-copilot/README.md) covering setup, every setting, and Chrome configuration |
| [`ElementToCopilot_MasterPrompt.md`](ElementToCopilot_MasterPrompt.md) | The original build specification the extension was written from |

## Running it locally

```bash
cd element-to-copilot
npm install
npm run build
```

Then open the `element-to-copilot` folder in VS Code and press <kbd>F5</kbd> to launch an Extension Development Host. The full walkthrough, including how to launch the browser with CDP enabled, is in [`element-to-copilot/README.md`](element-to-copilot/README.md).

## Known limitations

- Elements inside iframes and shadow DOM are harder to target, and the extension warns you when it hits one of those boundaries.
- It needs a Chromium-based browser started with a remote debugging port. It cannot attach to a normal browser session.

## License

MIT. See [`element-to-copilot/LICENSE`](element-to-copilot/LICENSE).
