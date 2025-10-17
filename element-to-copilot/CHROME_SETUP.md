# Chrome Setup Guide for Element → Copilot

## 🎯 Quick Answer

**No, you MUST use Chrome with remote debugging enabled.** The extension requires Chrome DevTools Protocol (CDP) access, which is only available when Chrome is launched with the `--remote-debugging-port` flag.

## Why Remote Debugging is Required

This extension uses the **Chrome DevTools Protocol (CDP)** to:
- Inspect DOM elements in the browser
- Retrieve computed styles, accessibility info, and element data
- Inject the overlay UI into the page
- Extract HTML structure and CSS

CDP is a powerful debugging interface that's intentionally **not enabled by default** for security reasons. Regular Chrome browsing doesn't expose this API.

## 🚀 How to Launch Chrome with CDP

### Windows (PowerShell)

```powershell
# Close all Chrome instances first!
Get-Process chrome -ErrorAction SilentlyContinue | Stop-Process -Force

# Launch Chrome with CDP enabled (separate profile to avoid conflicts)
Start-Process "C:\Program Files\Google\Chrome\Application\chrome.exe" -ArgumentList '--remote-debugging-port=9222','--user-data-dir=C:\Temp\chrome-cdp-profile'
```

### macOS

```bash
# Close all Chrome instances first
pkill -9 "Google Chrome"

# Launch Chrome with CDP enabled
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome \
  --remote-debugging-port=9222 \
  --user-data-dir=/tmp/chrome-cdp-profile
```

### Linux

```bash
# Close all Chrome instances first
pkill -9 chrome

# Launch Chrome with CDP enabled
google-chrome \
  --remote-debugging-port=9222 \
  --user-data-dir=/tmp/chrome-cdp-profile
```

## 🔧 Understanding the Flags

### `--remote-debugging-port=9222`
- Enables CDP on port 9222 (default port for Chrome DevTools)
- The extension connects to this port to communicate with Chrome
- You can change the port in VS Code settings if needed

### `--user-data-dir=<path>`
- Uses a separate Chrome profile to avoid conflicts
- Keeps your regular Chrome browsing separate from debugging sessions
- Prevents issues with existing Chrome instances

## ⚙️ Making It Easier

### Option 1: PowerShell Script (Windows)

Create `start-chrome-debug.ps1`:

```powershell
# Close existing Chrome instances
Get-Process chrome -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 1

# Launch Chrome with CDP
$chromePath = "C:\Program Files\Google\Chrome\Application\chrome.exe"
$userDataDir = "$env:TEMP\chrome-cdp-profile"
$port = 9222

Start-Process $chromePath -ArgumentList `
  "--remote-debugging-port=$port",`
  "--user-data-dir=$userDataDir"

Write-Host "✓ Chrome started with remote debugging on port $port" -ForegroundColor Green
```

Run it: `.\start-chrome-debug.ps1`

### Option 2: Bash Script (macOS/Linux)

Create `start-chrome-debug.sh`:

```bash
#!/bin/bash

# Close existing Chrome instances
pkill -9 "Google Chrome" 2>/dev/null || pkill -9 chrome 2>/dev/null
sleep 1

# Launch Chrome with CDP
if [[ "$OSTYPE" == "darwin"* ]]; then
  # macOS
  /Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome \
    --remote-debugging-port=9222 \
    --user-data-dir=/tmp/chrome-cdp-profile &
else
  # Linux
  google-chrome \
    --remote-debugging-port=9222 \
    --user-data-dir=/tmp/chrome-cdp-profile &
fi

echo "✓ Chrome started with remote debugging on port 9222"
```

Make it executable: `chmod +x start-chrome-debug.sh`  
Run it: `./start-chrome-debug.sh`

### Option 3: Desktop Shortcut (Windows)

1. Right-click on Desktop → New → Shortcut
2. Target:
   ```
   "C:\Program Files\Google\Chrome\Application\chrome.exe" --remote-debugging-port=9222 --user-data-dir=C:\Temp\chrome-cdp-profile
   ```
3. Name it "Chrome (Debug Mode)"
4. Double-click to launch

### Option 4: Application Alias (macOS)

1. Open Automator
2. Create new "Application"
3. Add "Run Shell Script" action:
   ```bash
   /Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome \
     --remote-debugging-port=9222 \
     --user-data-dir=/tmp/chrome-cdp-profile
   ```
4. Save as "Chrome Debug" in Applications folder

## 🔍 Verifying CDP is Active

After launching Chrome with the debug flags, verify CDP is working:

1. Open Chrome and navigate to: `http://localhost:9222/json/version`
2. You should see JSON output like:
   ```json
   {
     "Browser": "Chrome/130.0.6723.117",
     "Protocol-Version": "1.3",
     "User-Agent": "Mozilla/5.0...",
     "WebKit-Version": "537.36"
   }
   ```

If you see this, CDP is working! ✅

## 🚨 Common Issues

### "No remote-debuggable targets found"

**Problem**: Chrome isn't running with CDP enabled, or wrong port.

**Solutions**:
1. Make sure you closed ALL Chrome instances before launching
2. Check Windows Task Manager / Activity Monitor - kill any lingering Chrome processes
3. Verify you're using the correct port (default: 9222)
4. Check VS Code settings: `elementToCopilot.debugPort`

### "Lost connection to browser target"

**Problem**: Chrome tab was closed or navigated while inspecting.

**Solution**: Keep the tab open, re-run the extension command.

### "Browser disconnected while inspecting"

**Problem**: Chrome crashed or was force-closed during inspection.

**Solution**: Restart Chrome with debug flags, try again.

### Can't login to websites

**Problem**: Using separate user data directory means you're not logged in.

**Solution**: 
- Login again in debug Chrome (sessions are saved in the temp profile)
- OR copy cookies from regular Chrome profile (advanced)
- OR use `--user-data-dir=%LOCALAPPDATA%\Google\Chrome\User Data` (risky - may conflict)

## 🔐 Security Considerations

### Why use a separate profile?

1. **Isolation**: Debug sessions don't interfere with regular browsing
2. **Safety**: Keeps your logged-in sessions separate
3. **Stability**: Prevents Chrome from refusing the connection due to existing instances

### Is it safe?

Yes, when using `--user-data-dir` with a temp directory:
- ✅ Separate from your main browsing profile
- ✅ Only accessible while Chrome is running
- ✅ Extension only reads page content, doesn't modify or steal data

### Should I use my regular profile?

**Not recommended!** Using your main Chrome profile (`--user-data-dir=%LOCALAPPDATA%\Google\Chrome\User Data`) can cause:
- Chrome to refuse the connection if already running
- Data corruption if both regular and debug Chrome access same profile
- Security risks if malicious extensions access CDP

## 🎨 Alternative Browsers

### Microsoft Edge

Edge is Chromium-based and supports CDP:

```powershell
# Windows
Start-Process "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" -ArgumentList '--remote-debugging-port=9222','--user-data-dir=C:\Temp\edge-cdp-profile'
```

### Chromium

```bash
# Any platform
chromium --remote-debugging-port=9222 --user-data-dir=/tmp/chromium-cdp-profile
```

### Brave Browser

```bash
# macOS
/Applications/Brave\ Browser.app/Contents/MacOS/Brave\ Browser \
  --remote-debugging-port=9222 \
  --user-data-dir=/tmp/brave-cdp-profile
```

### ❌ Firefox / Safari

**Not supported**. Firefox uses a different debugging protocol (RDP), and Safari uses WebKit Remote Debugging. This extension is built specifically for Chrome DevTools Protocol.

## 📚 Additional Resources

- [Chrome DevTools Protocol Documentation](https://chromedevtools.github.io/devtools-protocol/)
- [Remote Debugging Chrome](https://developer.chrome.com/docs/devtools/remote-debugging/)
- [Headless Chrome Guide](https://developers.google.com/web/updates/2017/04/headless-chrome)

## 💡 Pro Tips

1. **Create a dedicated shortcut** so you don't have to remember the command
2. **Use a consistent port** (9222 is standard, but you can change it)
3. **Bookmark development sites** in the debug profile to avoid re-entering URLs
4. **Close debug Chrome when done** to free up the port for next use

---

**TL;DR**: You need Chrome with `--remote-debugging-port=9222 --user-data-dir=<temp-folder>`. Regular Chrome won't work. Create a shortcut to make launching easier!
