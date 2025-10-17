"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.listTargets = listTargets;
exports.connectToBestTarget = connectToBestTarget;
exports.enableDomains = enableDomains;
exports.startInspect = startInspect;
exports.detectBrowser = detectBrowser;
const chrome_remote_interface_1 = __importDefault(require("chrome-remote-interface"));
async function listTargets(port) {
    try {
        const targets = (await chrome_remote_interface_1.default.List({ port }));
        return targets
            .filter((target) => target.type === 'page')
            .map((target) => ({
            id: target.id,
            title: target.title,
            url: target.url,
            type: target.type,
            description: target.description
        }));
    }
    catch (error) {
        throw buildPortError(error, port);
    }
}
async function connectToBestTarget(settings, options = {}) {
    const port = settings.debugPort;
    const targets = await listTargets(port);
    if (!targets.length) {
        throw new Error(`No debuggable browser tabs were found on port ${port}. Make sure Chrome or Edge is running with --remote-debugging-port=${port}.`);
    }
    const selected = selectTarget(targets, settings, options.targetId);
    if (!selected) {
        throw new Error('No matching browser tab found. Adjust elementToCopilot.targetUrlPattern or enable fallbackToAnyTab.');
    }
    try {
        const client = await (0, chrome_remote_interface_1.default)({ port, target: selected.id });
        return { client, target: selected };
    }
    catch (error) {
        throw buildPortError(error, port);
    }
}
async function enableDomains(client) {
    const enableCalls = [];
    if (client.DOM?.enable)
        enableCalls.push(client.DOM.enable());
    if (client.CSS?.enable)
        enableCalls.push(client.CSS.enable());
    if (client.Overlay?.enable)
        enableCalls.push(client.Overlay.enable());
    if (client.Runtime?.enable)
        enableCalls.push(client.Runtime.enable());
    if (client.Page?.enable)
        enableCalls.push(client.Page.enable());
    await Promise.all(enableCalls);
    // CRITICAL: Call getDocument to initialize CDP's DOM tracking.
    // Without this, DOM.requestNode returns nodeId=0 (invalid).
    // See: https://github.com/puppeteer/puppeteer/issues/9077
    if (client.DOM?.getDocument) {
        await client.DOM.getDocument({ depth: 0 });
    }
}
async function startInspect(client) {
    const highlightConfig = {
        showInfo: true,
        borderColor: { r: 59, g: 130, b: 246, a: 0.9 },
        contentColor: { r: 59, g: 130, b: 246, a: 0.1 }
    };
    await client.Overlay.setInspectMode({ mode: 'searchForNode', highlightConfig });
    return {
        async dispose() {
            try {
                await client.Overlay.setInspectMode({ mode: 'none' });
            }
            catch (error) {
                console.warn('Failed to exit inspect mode', error);
            }
        }
    };
}
function detectBrowser(target) {
    const combined = `${target.title} ${target.description ?? ''}`.toLowerCase();
    if (combined.includes('edge')) {
        return 'edge';
    }
    if (combined.includes('chrome')) {
        return 'chrome';
    }
    return 'unknown';
}
function selectTarget(targets, settings, targetId) {
    if (targetId) {
        return targets.find((target) => target.id === targetId);
    }
    const pattern = safeRegExp(settings.targetUrlPattern);
    const scored = targets
        .map((target) => ({ target, score: scoreTarget(target, pattern, settings) }))
        .sort((a, b) => b.score - a.score);
    const best = scored.find((item) => item.score >= 0)?.target;
    if (best) {
        return best;
    }
    return settings.fallbackToAnyTab ? scored[0]?.target : undefined;
}
function scoreTarget(target, pattern, settings) {
    let score = 0;
    if (target.url.startsWith('chrome')) {
        return -Infinity; // skip devtools tabs
    }
    if (pattern && pattern.test(target.url)) {
        score += 10;
    }
    if (/localhost|127\.0\.0\.1/.test(target.url)) {
        score += 5;
    }
    if (settings.preferEdge) {
        score += detectBrowser(target) === 'edge' ? 3 : 0;
    }
    if (!settings.preferEdge) {
        score += detectBrowser(target) === 'chrome' ? 1 : 0;
    }
    if (target.title?.length) {
        score += Math.min(target.title.length / 20, 2);
    }
    return score;
}
function safeRegExp(pattern) {
    try {
        return new RegExp(pattern, 'i');
    }
    catch (error) {
        console.warn('Invalid targetUrlPattern regexp.', error);
        return null;
    }
}
function buildPortError(error, port) {
    const message = `Unable to reach Chrome DevTools Protocol on port ${port}. ` +
        'Make sure Chrome or Edge is launched with --remote-debugging-port=' +
        `${port} and that no firewall is blocking localhost access.`;
    if (error instanceof Error) {
        return new Error(`${message}\nOriginal error: ${error.message}`);
    }
    return new Error(message);
}
//# sourceMappingURL=cdp.js.map