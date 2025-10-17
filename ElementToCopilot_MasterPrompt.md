# MASTER BUILD PROMPT — “Element → Copilot” (VS Code Extension via CDP)

## Goal
Create a production-ready **VS Code extension** that lets me click a button in VS Code, then click any element in an already-open **Chrome/Edge** page (likely `http://localhost:*`), and automatically generate a **Copilot-ready prompt** describing the target element (selector, attributes, text, computed styles, page URL) plus my free-form instruction. The extension copies this prompt to the clipboard and opens it in a new editor tab for one-tap paste into **Copilot Chat**.

No Chrome extension. Only a VS Code extension using **Chrome DevTools Protocol** (CDP).

---

## Core flow (must implement)
1. **Connect to an existing Chromium browser** (Chrome/Edge/Brave) exposing CDP via `--remote-debugging-port` (default: `9222`).
2. Enumerate open targets and auto-select the *best* `localhost` tab (or prompt me to choose one if multiple).
3. Enable DevTools **inspect mode** (`Overlay.setInspectMode`). I click an element in the browser.
4. On element pick, fetch **DOM details** (outerHTML, innerText sample), **attributes** (including `id`, `class`, `role`, ARIA), **computed styles** (font-size, color, display, font-weight, line-height), and **page URL** via CDP (`DOM`, `CSS`, `Runtime`, `Page`, `Overlay`).
5. Build a **robust CSS selector** with a repeatable algorithm and verify it’s unique; if not, refine (see “Selector algorithm” below). Also produce an **XPath** fallback.
6. Ask me (in VS Code) for a **free-form instruction** (e.g., “Make this text bigger and blue”).
7. Compose a **structured, concise prompt** (template provided below) and:
   - Copy to clipboard (`vscode.env.clipboard.writeText`)
   - Open a new “Copilot Prompt” editor with the content (Markdown)
   - Show a toast: “Element captured → prompt copied.”
8. Exit inspect mode cleanly even if errors occur.

---

## Project output
Generate a full Node/TypeScript project with this structure:

```
element-to-copilot/
  ├─ .vscode/
  │   └─ launch.json                 # Optional: debug extension
  ├─ src/
  │   ├─ cdp.ts                      # CDP connection & helpers (attach, target selection)
  │   ├─ selector.ts                 # Robust selector builder + uniqueness verifier
  │   ├─ extract.ts                  # Element data extraction via CDP (DOM/CSS/Runtime)
  │   ├─ prompt.ts                   # Prompt template composition
  │   ├─ settings.ts                 # Read settings & defaults
  │   ├─ commands.ts                 # VS Code commands orchestration
  │   └─ extension.ts                # Extension entrypoint (activate/deactivate)
  ├─ test/
  │   ├─ selector.spec.ts            # Unit tests for selector logic (Jest)
  │   └─ prompt.spec.ts              # Unit tests for prompt formatting
  ├─ media/
  │   └─ icon.png                    # Extension icon (placeholder)
  ├─ package.json
  ├─ tsconfig.json
  ├─ jest.config.js
  ├─ README.md
  ├─ CHANGELOG.md
  ├─ LICENSE
  └─ yarn.lock / package-lock.json
```

Use **TypeScript**. Use **ESBuild** or **tsc** for build. Include scripts: `build`, `watch`, `package`, `test`.

---

## Dependencies
- `"vscode"` (dev)
- `"chrome-remote-interface"` (runtime CDP client)
- `"@types/node"`, `"@types/vscode"` (dev)
- `"typescript"`, `"esbuild"` or `tsc` (build)
- `"jest"`, `"ts-jest"`, `"@types/jest"` (tests)

---

## VS Code contributions / commands
In `package.json`:

- Activation events:
  - `"onCommand:elementToCopilot.pickElement"`
  - `"onCommand:elementToCopilot.copyLastPrompt"`
  - `"onCommand:elementToCopilot.openTargetPicker"`
- Commands:
  - **`elementToCopilot.pickElement`**: (primary) Connect → choose target (if needed) → enable inspect → capture → prompt → clipboard + editor.
  - **`elementToCopilot.copyLastPrompt`**: Re-copy the last generated prompt to clipboard.
  - **`elementToCopilot.openTargetPicker`**: Show a quick pick of discovered targets (tab titles + URLs) and set active one.
- Configuration settings under `elementToCopilot.*`:
  - `debugPort` (number, default `9222`) – CDP port
  - `targetUrlPattern` (string regex, default `"(localhost|127\.0\.0\.1)"`)
  - `fallbackToAnyTab` (boolean, default `true`) – if no localhost matches, allow selecting any tab
  - `maxInnerTextChars` (number, default `200`)
  - `includeComputedStyles` (array of strings, default `["font-size","color","display","font-weight","line-height"]`)
  - `selector.maxDepth` (number, default `6`)
  - `selector.useDataAttributes` (boolean, default `true`) – prefer `data-testid`, `data-cy`, etc.
  - `preferEdge` (boolean, default `false`) – if true, prefer Edge targets when both are open
- Status bar item (right side): shows **“Pick DOM Element”**; toggles to **“Inspecting…”** while active.

---

## CDP details (must implement)
- Connect to the chosen target using **chrome-remote-interface** (CRI). Enable domains: `DOM.enable`, `CSS.enable`, `Overlay.enable`, `Runtime.enable`.
- Start **inspect mode**:
  - `Overlay.setInspectMode({ mode: 'searchForNode', highlightConfig: { showInfo: true, borderColor: {r:59,g:130,b:246,a:0.9}, contentColor: {r:59,g:130,b:246,a:0.1} } })`
- Subscribe to `Overlay.inspectNodeRequested({ backendNodeId })`.
- Resolve node:
  - `DOM.resolveNode({ backendNodeId })` → `objectId`
  - `DOM.requestNode({ objectId })` → `nodeId`
- Extract:
  - `DOM.getOuterHTML({ nodeId })` → `outerHTML`
  - `DOM.getAttributes({ nodeId })` → attribute list → convert to map
  - `CSS.getComputedStyleForNode({ nodeId })` → read configured properties
  - **innerText**: via `Runtime.callFunctionOn` on the node to return safe `innerText` (trim and collapse whitespace). Do **not** use `querySelector` tricks with backend IDs; use the resolved `objectId`.
  - **role/ARIA**: from attributes (`role`, `aria-label`, `aria-labelledby` resolve text if feasible)
  - **page URL**: `Page.getNavigationHistory` or simply from target metadata
- Shadow DOM: If the node is inside Shadow DOM, your selector algorithm must handle shadow boundaries gracefully (document in README: selectors may not pierce shadow roots; provide XPath as fallback).
- Iframes: Limit to same target frame. If node is inside a different frame, gracefully show a warning “Element lives in a different frame; re-run picker targeting that frame.”

---

## Selector algorithm (must implement and test)
Create a robust CSS selector. Pseudocode:

1. **Immediate checks**
   - If element has a stable ID (`id` that looks semantic: not empty, not auto-generated patterns like `/^(\d+|react-select-\d+|ember\d+)$/`), return `#id`.
   - If element has a stable, test-id-style attribute (`data-testid`, `data-test`, `data-cy`, `data-qa`), prefer `[data-testid="…"]`.

2. **Build upward path (max depth = `selector.maxDepth`)**
   - For each ancestor up to depth N:
     - Build a segment: `tag` + `.classA.classB` (trim classes to 1–2 meaningful tokens; ignore utility classes like `w-`, `h-`, `mt-`, `flex`, unless Tailwind detection is on and improves uniqueness).
     - If siblings of same tag exist, add `:nth-of-type(k)`.
     - If ancestor has ID or test-id, emit that as an anchor (e.g., `#profile > div.section > h2`).

3. **Uniqueness test**
   - Verify with `Runtime.evaluate`: `document.querySelectorAll('<selector>').length`.
   - If `>1`, refine by:
     - Adding another ancestor segment.
     - Adding another discriminative class (avoid dynamic hashes).
     - Using `:nth-of-type`.
     - If still not unique, try attribute filters like `[aria-label="…"]` (escaped).
   - Hard cap attempts to avoid runaway loops.

4. **Fallback**
   - If uniqueness cannot be reached within constraints, generate **XPath**:
     - Use `/html/body/.../tag[index]` form; include id-shortcut if present: `//*[@id="…"]//child[index]`.
   - Return both CSS selector (best effort) and XPath.

Add unit tests in `selector.spec.ts` that feed synthetic DOM snippets (via JSDOM) and assert:
- Unique selection for various cases
- Refines with nth-of-type correctly
- Uses test-id when present
- Avoids unstable class names and numeric IDs

---

## Prompt template (must match exactly)
When the element is captured and user enters an instruction, compose this **Markdown**:

```
## Task
Apply the user's requested change to the targeted element(s) in this web project.

## Target Element
- CSS: <cssSelector>
- XPath: <xpath>
- Role/ARIA: <role> | aria-label=<ariaLabel or null>
- id/class: <idOrEmpty> <dotSeparatedClassesOrEmpty>
- Text(sample): "<first N chars of innerText>"  <!-- N = maxInnerTextChars -->
- Styles (computed): { font-size: <px>, color: <rgb/hex>, display: <value>, font-weight: <value>, line-height: <value> }
- Page: <pageURL>

## User Request
<freeform instruction from VS Code input>

## Guidance
- Prefer minimal, maintainable changes.
- If multiple matches, narrow the selector (ID, parent context, :nth-of-type).
- Provide CSS and, if obvious, a framework-specific variant (e.g., Tailwind/React).
- Show a short diff (CSS/HTML/JS) if edits span multiple files.
```

Also store the *raw JSON payload* (css, xpath, attrs, styles, text, url) at the bottom of the buffer inside a fenced `json` block for power users.

---

## UX / UI details
- **Status bar** item with command: “Pick DOM Element”. While inspect mode is active, it shows **“Inspecting… (Esc to cancel)”**.
- **Quick pick** UI to choose the target tab if multiple candidates match the pattern; entries display page title and URL.
- **InputBox** to capture the user’s free-form instruction **after** element selection (pre-filled with last instruction as history).
- **Cancellation**:
  - If I press Esc in VS Code while inspecting, send `Overlay.setInspectMode({ mode: 'none' })`, show “Inspect cancelled.”
  - If CDP disconnects, clean up listeners and show actionable error.
- **Telemetry**: none. No network calls. Everything runs locally.

---

## Settings UX (README table)
Document each `elementToCopilot.*` setting with description, default, and example values. Include OS-specific instructions to launch Chrome/Edge with the debugging port:

- **Windows (Chrome):**
  - Create shortcut with Target:  
    `"C:\Program Files\Google\Chrome\Application\chrome.exe" --remote-debugging-port=9222`
- **macOS (Chrome):**
  - `open -a "Google Chrome" --args --remote-debugging-port=9222`
- **Edge:** same flag `--remote-debugging-port=9222`

Also document troubleshooting: “Port in use”, “No targets found”, “Cross-origin iframe”, “Shadow DOM”.

---

## Error handling (must implement)
- No browser found / port closed → error with instructions and quick action to open README section.
- No matching tab → offer target picker across **all** tabs (if `fallbackToAnyTab`).
- `inspectNodeRequested` never fires (user didn’t click) → timeout after 30s with message and auto-cancel inspect.
- Extraction failures → show partial data gracefully; always exit inspect mode.
- Uniqueness check failure → still return best selector + XPath and mark **“not unique”** in the prompt’s Guidance line.

---

## Testing
- **Unit tests (Jest)** for:
  - Selector builder (`selector.spec.ts`): variety of DOM shapes; ensure uniqueness/refinement logic.
  - Prompt formatter (`prompt.spec.ts`): converts payload + instruction into exact Markdown template.
- **Manual test plan** in README:
  - React/Tailwind site on `localhost:3000`
  - Elements with/without ID
  - Lists requiring `:nth-of-type`
  - Elements inside Shadow DOM (document limitation & XPath fallback)
  - Elements in an iframe (document limitation & guidance)

---

## Files — exact content requirements

### `package.json`
- Proper `contributes.commands`, `activationEvents`, `contributes.configuration`.
- Scripts:
  - `"build": "tsc -p ."`, or `"build": "esbuild src/extension.ts --bundle --platform=node --outfile=out/extension.js"`
  - `"watch": "tsc -w"`
  - `"test": "jest"`
  - `"package": "vsce package"` (include `vsce` as dev dep or document globally)
- Engine: `"vscode": "^1.85.0"` or newer.

### `src/extension.ts`
- Registers commands.
- Creates a **singleton** controller that manages target selection, CDP session, and inspect lifecycle.
- Wires status bar, command palette actions, and settings.

### `src/cdp.ts`
- Functions:
  - `connectToBestTarget(settings): Promise<CDPSession>` – finds/attaches to best target (prefers `targetUrlPattern` then `preferEdge`), returns `{ client, domains… }`.
  - `listTargets(port): Promise<TargetInfo[]>`
  - `enableDomains(client): Promise<void>`
  - `startInspect(domains): Promise<Disposable>` – sets inspect mode, returns disposer that turns it off.

### `src/extract.ts`
- `extractElementPayload(domains, backendNodeId, settings): Promise<ElementPayload>`
  - Returns `{ cssSelector, xpath, role, ariaLabel, id, classList, textSample, styles: {…}, url }`
  - Uses `Runtime.callFunctionOn` to get `innerText` safely.
  - Reads computed styles specified by settings.

### `src/selector.ts`
- `buildRobustSelector(domains, nodeId, settings): Promise<{ selector: string, unique: boolean }>`
- `computeXPath(domains, nodeId): Promise<string>`
- Internal helpers for class filtering, nth-of-type, ancestor walking, uniqueness check using `Runtime.evaluate`.

### `src/prompt.ts`
- `makePrompt(payload: ElementPayload, instruction: string, settings): string`
- Appends a fenced `json` block with raw payload.

### `src/settings.ts`
- Reads `workspace.getConfiguration('elementToCopilot')` and provides typed defaults.

### `src/commands.ts`
- `pickElementCommand()` orchestrates:
  - connect → choose target → enable inspect → wait for `inspectNodeRequested` → extract payload → ask instruction → make prompt → clipboard + editor → toast → disable inspect.
- `openTargetPickerCommand()` shows quick pick of tabs.
- `copyLastPromptCommand()` re-copies.

### `README.md`
- What it does, animated GIF (placeholder), setup steps to launch Chrome/Edge with CDP, settings reference, limitations (shadow DOM, iframes), troubleshooting, privacy.

### `jest.config.js`, `tsconfig.json`, `CHANGELOG.md`, `LICENSE`
- Standard templates (MIT license).

---

## Acceptance criteria (must all pass)
1. Running the command **“Element → Copilot: Pick DOM Element”**:
   - If Chrome/Edge is running with `--remote-debugging-port=9222` and a `localhost` tab is open, a status bar indicator flips to **“Inspecting…”** and the browser shows DevTools hover highlight.
   - Clicking on a page element:
     - Disables inspect mode.
     - Prompts me for an instruction.
     - Creates a Markdown doc with the exact **Prompt template** above (filled), including **CSS selector** and **XPath**.
     - Copies the same text to clipboard.
     - Shows “Element captured → prompt copied.”
2. The CSS selector uniquely identifies the element in >80% of typical DOMs (IDs/test-ids, or refined path with `:nth-of-type`). When not unique, the prompt includes a note in **Guidance**.
3. Settings allow me to change CDP port, target URL pattern, and which computed styles are included.
4. Shadow DOM and iframe limitations are documented; XPath still produced.
5. Unit tests for selector & prompt pass (`npm test`).
6. No telemetry, no external network calls, clean error messages, and graceful teardown.

---

## Extras (nice to have but include if time permits)
- **History** of last 5 prompts (QuickPick to re-open).
- **Multiple selection mode**: allow Shift-click to collect multiple elements before prompting (list all in “Target Element” as an array).
- **Tailwind detection**: if classes look Tailwind-ish, include a Tailwind suggestion line in Guidance.

---

**Now generate the complete repository as specified (all files with full code), meeting every acceptance criterion.**
