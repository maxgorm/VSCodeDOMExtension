"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.ElementToCopilotController = void 0;
const vscode = __importStar(require("vscode"));
const cdp_1 = require("./cdp");
const settings_1 = require("./settings");
const extract_1 = require("./extract");
const prompt_1 = require("./prompt");
const overlay_1 = require("./overlay");
const INSPECT_TIMEOUT_MS = 30000;
class ElementToCopilotController {
    constructor(context) {
        this.context = context;
        this.promptHistory = [];
        this.disposables = [];
        this.isBusy = false;
        this.promptHistory = context.workspaceState.get('elementToCopilot.history', []);
        this.statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
        this.statusBar.text = '$(cursor) Pick DOM Element';
        this.statusBar.command = 'elementToCopilot.pickElement';
        this.statusBar.tooltip = 'Click to capture an element from a remote-debugging Chromium browser.';
        this.statusBar.show();
        this.disposables.push(this.statusBar);
        this.registerCommands();
    }
    dispose() {
        for (const disposable of this.disposables) {
            try {
                disposable.dispose();
            }
            catch (error) {
                console.warn('Failed to dispose resource', error);
            }
        }
        this.disposables = [];
        void this.teardownClient();
    }
    registerCommands() {
        this.disposables.push(vscode.commands.registerCommand('elementToCopilot.pickElement', () => this.guardExecution(() => this.handlePickElement())), vscode.commands.registerCommand('elementToCopilot.copyLastPrompt', () => this.guardExecution(() => this.handleCopyLastPrompt())), vscode.commands.registerCommand('elementToCopilot.openTargetPicker', () => this.guardExecution(() => this.handleOpenTargetPicker())));
    }
    async guardExecution(action) {
        if (this.isBusy) {
            vscode.window.showWarningMessage('Element → Copilot is already running. Please wait for the current operation to finish.');
            return;
        }
        this.isBusy = true;
        try {
            await action();
        }
        finally {
            this.isBusy = false;
        }
    }
    async handlePickElement() {
        const settings = (0, settings_1.getExtensionSettings)();
        const session = await this.ensureClient(settings);
        // Inject overlay UI for multi-element selection with custom DOM selector
        await (0, overlay_1.injectOverlayUI)(session.client);
        this.setStatusBarInspecting(true);
        const selections = [];
        try {
            await vscode.window.withProgress({
                location: vscode.ProgressLocation.Notification,
                cancellable: true,
                title: 'Element → Copilot: Click elements in the browser to select them'
            }, async (_progress, token) => {
                return new Promise((resolve, reject) => {
                    let checkInterval;
                    let checkingStatus = false;
                    let disposed = false;
                    const handleStatus = async () => {
                        if (checkingStatus) {
                            return;
                        }
                        checkingStatus = true;
                        try {
                            // Check if there are elements needing CDP info
                            const needingInfo = await (0, overlay_1.getElementsNeedingInfo)(session.client);
                            for (const index of needingInfo) {
                                try {
                                    // Get objectId for element
                                    const objectId = await (0, overlay_1.getElementObjectId)(session.client, index);
                                    if (!objectId) {
                                        console.warn(`[Commands] Failed to get objectId for element ${index}`);
                                        continue;
                                    }
                                    // Get nodeId and backendNodeId from CDP
                                    const nodeResponse = await session.client.DOM.requestNode({ objectId });
                                    const nodeId = nodeResponse.nodeId;
                                    const { node } = await session.client.DOM.describeNode({ nodeId });
                                    const backendNodeId = node.backendNodeId;
                                    if (!backendNodeId) {
                                        console.warn(`[Commands] Failed to get backendNodeId for element ${index}`);
                                        continue;
                                    }
                                    // Store CDP info back in the element
                                    await (0, overlay_1.setElementInfo)(session.client, index, backendNodeId, nodeId, objectId);
                                    console.log('[Commands] CDP info retrieved for element:', {
                                        index,
                                        backendNodeId,
                                        nodeId,
                                        objectId: objectId.substring(0, 20) + '...'
                                    });
                                }
                                catch (error) {
                                    console.error(`[Commands] Failed to get CDP info for element ${index}:`, error);
                                }
                            }
                            // Check overlay status
                            const status = await (0, overlay_1.checkOverlayStatus)(session.client);
                            if (status.finished) {
                                cleanup();
                                if (status.confirmed && status.selections.length > 0) {
                                    selections.splice(0, selections.length, ...status.selections);
                                }
                                resolve();
                            }
                        }
                        catch (error) {
                            console.error('[Commands] Error checking overlay status:', error);
                        }
                        finally {
                            checkingStatus = false;
                        }
                    };
                    const onDisconnected = () => {
                        cleanup();
                        reject(new Error('Browser disconnected while inspecting.'));
                    };
                    const cleanup = () => {
                        if (disposed) {
                            return;
                        }
                        disposed = true;
                        if (checkInterval) {
                            clearInterval(checkInterval);
                            checkInterval = undefined;
                        }
                        session.client.removeListener('disconnect', onDisconnected);
                        cancelDisposable.dispose();
                    };
                    const cancelDisposable = token.onCancellationRequested(() => {
                        cleanup();
                        resolve();
                    });
                    session.client.on('disconnect', onDisconnected);
                    // Poll overlay status every 250ms
                    checkInterval = setInterval(() => {
                        void handleStatus();
                    }, 250);
                    // Initial status check
                    void handleStatus();
                });
            });
        }
        finally {
            await (0, overlay_1.removeOverlay)(session.client);
            this.setStatusBarInspecting(false);
        }
        // If user cancelled or no selections
        if (selections.length === 0) {
            vscode.window.showInformationMessage('No elements selected.');
            return;
        }
        // Extract payload for each selected element
        const pageUrl = await this.resolvePageUrl(session.client, this.target?.url ?? '');
        const payloads = [];
        for (const selection of selections) {
            try {
                const payload = await this.buildPayload(session.client, settings, {
                    backendNodeId: selection.backendNodeId,
                    nodeId: selection.nodeId,
                    objectId: selection.objectId,
                    pageUrl,
                    settings,
                    mainFrameId: this.mainFrameId
                });
                if (payload) {
                    payload.elementLabel = selection.elementLabel;
                    payload.userComment = selection.comment;
                    payloads.push(payload);
                }
            }
            catch (error) {
                console.error('[Commands] Failed to extract payload for element:', error);
                vscode.window.showWarningMessage(`Failed to extract data for ${selection.elementLabel}`);
            }
        }
        if (payloads.length === 0) {
            vscode.window.showErrorMessage('Failed to extract any element data.');
            return;
        }
        // Show warnings
        for (const payload of payloads) {
            for (const warning of payload.warnings) {
                vscode.window.showWarningMessage(warning);
            }
        }
        // Generate prompt
        const multiPayload = {
            elements: payloads,
            url: pageUrl
        };
        const prompt = (0, prompt_1.makeMultiElementPrompt)(multiPayload, settings);
        await vscode.env.clipboard.writeText(prompt);
        const document = await vscode.workspace.openTextDocument({ content: prompt, language: 'markdown' });
        await vscode.window.showTextDocument(document, { preview: false });
        const elementCount = payloads.length;
        vscode.window.setStatusBarMessage(`${elementCount} element${elementCount > 1 ? 's' : ''} captured → prompt copied.`, 4000);
        this.lastPrompt = prompt;
        this.lastInstruction = payloads.map(p => p.userComment || '').join('; ');
        this.pushPromptHistory(prompt, this.lastInstruction);
    }
    async handleCopyLastPrompt() {
        if (!this.lastPrompt) {
            vscode.window.showInformationMessage('No prompt captured yet. Use "Element → Copilot: Pick DOM Element" first.');
            return;
        }
        await vscode.env.clipboard.writeText(this.lastPrompt);
        vscode.window.setStatusBarMessage('Last prompt copied to clipboard.', 3000);
    }
    async handleOpenTargetPicker() {
        const settings = (0, settings_1.getExtensionSettings)();
        const targets = await (0, cdp_1.listTargets)(settings.debugPort);
        if (!targets.length) {
            vscode.window.showErrorMessage('No remote-debuggable targets found. Launch Chrome/Edge with --remote-debugging-port=9222.');
            return;
        }
        const picked = await vscode.window.showQuickPick(targets.map((target) => ({
            label: target.title || target.url,
            description: target.url,
            detail: target.type,
            target
        })), {
            placeHolder: 'Select the browser tab to connect to',
            matchOnDescription: true
        });
        if (!picked) {
            return;
        }
        this.preferredTargetId = picked.target.id;
        await this.teardownClient();
        vscode.window.showInformationMessage(`Set active target to: ${picked.label}`);
    }
    async ensureClient(settings) {
        if (this.client && this.target) {
            return { client: this.client, target: this.target };
        }
        if (this.client || this.target) {
            await this.teardownClient();
        }
        try {
            const session = await (0, cdp_1.connectToBestTarget)(settings, { targetId: this.preferredTargetId });
            this.client = session.client;
            this.target = session.target;
            await (0, cdp_1.enableDomains)(session.client);
            this.registerDisconnectHandler(session.client);
            this.mainFrameId = await this.resolveMainFrameId(session.client);
            return session;
        }
        catch (error) {
            await this.teardownClient();
            if (error instanceof Error) {
                vscode.window.showErrorMessage(error.message);
            }
            else {
                vscode.window.showErrorMessage('Failed to connect to the browser.');
            }
            throw error;
        }
    }
    registerDisconnectHandler(client) {
        const handler = () => {
            vscode.window.showWarningMessage('Lost connection to the browser target. Re-run the command to reconnect.');
            void this.teardownClient();
        };
        client.on('disconnect', handler);
        this.disposables.push(new vscode.Disposable(() => client.removeListener('disconnect', handler)));
    }
    async stopInspectMode() {
        if (this.inspectHandle) {
            await this.inspectHandle.dispose();
            this.inspectHandle = undefined;
        }
    }
    setStatusBarInspecting(isInspecting) {
        this.statusBar.text = isInspecting ? '$(search) Inspecting… (Esc to cancel)' : '$(cursor) Pick DOM Element';
    }
    async resolvePageUrl(client, fallback) {
        try {
            const history = await client.Page.getNavigationHistory();
            if (history && Array.isArray(history.entries)) {
                const current = history.entries[history.currentIndex];
                if (current?.url) {
                    return current.url;
                }
            }
        }
        catch (error) {
            console.warn('Failed to resolve page URL via navigation history', error);
        }
        return fallback;
    }
    async resolveMainFrameId(client) {
        try {
            const frameTree = await client.Page.getFrameTree();
            return frameTree?.frameTree?.frame?.id;
        }
        catch (error) {
            console.warn('Failed to fetch frame tree', error);
            return undefined;
        }
    }
    async buildPayload(client, settings, options) {
        try {
            return await (0, extract_1.extractElementPayload)(client, options);
        }
        catch (error) {
            if (error instanceof Error) {
                vscode.window.showErrorMessage(`Failed to extract element details: ${error.message}`);
            }
            else {
                vscode.window.showErrorMessage('Failed to extract element details.');
            }
            return null;
        }
    }
    pushPromptHistory(prompt, instruction) {
        this.promptHistory.unshift({ prompt, instruction, timestamp: Date.now() });
        this.promptHistory = this.promptHistory.slice(0, 5);
        this.context.workspaceState.update('elementToCopilot.history', this.promptHistory);
    }
    async teardownClient() {
        if (this.client) {
            try {
                await this.client.close();
            }
            catch (error) {
                console.warn('Error closing CDP client', error);
            }
            this.client = undefined;
        }
        this.target = undefined;
        this.mainFrameId = undefined;
    }
}
exports.ElementToCopilotController = ElementToCopilotController;
//# sourceMappingURL=commands.js.map