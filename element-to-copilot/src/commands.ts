import * as vscode from 'vscode';
import type { Client } from 'chrome-remote-interface';
import { connectToBestTarget, enableDomains, listTargets, startInspect, InspectHandle, CDPSession } from './cdp';
import { getExtensionSettings, ExtensionSettings } from './settings';
import { extractElementPayload, ExtractOptions } from './extract';
import { makeMultiElementPrompt } from './prompt';
import { ElementPayload, TargetPick, MultiElementPayload } from './types';
import { injectOverlayUI, checkOverlayStatus, removeOverlay, getElementsNeedingInfo, getElementObjectId, setElementInfo, ElementSelection, OverlayStatus } from './overlay';

const INSPECT_TIMEOUT_MS = 30_000;

interface PromptHistoryEntry {
  prompt: string;
  instruction: string;
  timestamp: number;
}

export class ElementToCopilotController implements vscode.Disposable {
  private client: Client | undefined;
  private target: TargetPick | undefined;
  private inspectHandle: InspectHandle | undefined;
  private statusBar: vscode.StatusBarItem;
  private lastPrompt: string | undefined;
  private lastInstruction: string | undefined;
  private promptHistory: PromptHistoryEntry[] = [];
  private preferredTargetId: string | undefined;
  private mainFrameId: string | undefined;
  private disposables: vscode.Disposable[] = [];
  private isBusy = false;

  constructor(private readonly context: vscode.ExtensionContext) {
    this.promptHistory = context.workspaceState.get<PromptHistoryEntry[]>('elementToCopilot.history', []);
    this.statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    this.statusBar.text = '$(cursor) Pick DOM Element';
    this.statusBar.command = 'elementToCopilot.pickElement';
    this.statusBar.tooltip = 'Click to capture an element from a remote-debugging Chromium browser.';
    this.statusBar.show();
    this.disposables.push(this.statusBar);

    this.registerCommands();
  }

  dispose(): void {
    for (const disposable of this.disposables) {
      try {
        disposable.dispose();
      } catch (error) {
        console.warn('Failed to dispose resource', error);
      }
    }
    this.disposables = [];
    void this.teardownClient();
  }

  private registerCommands(): void {
    this.disposables.push(
      vscode.commands.registerCommand('elementToCopilot.pickElement', () => this.guardExecution(() => this.handlePickElement())),
      vscode.commands.registerCommand('elementToCopilot.copyLastPrompt', () => this.guardExecution(() => this.handleCopyLastPrompt())),
      vscode.commands.registerCommand('elementToCopilot.openTargetPicker', () => this.guardExecution(() => this.handleOpenTargetPicker()))
    );
  }

  private async guardExecution(action: () => Promise<void>): Promise<void> {
    if (this.isBusy) {
      vscode.window.showWarningMessage('Element → Copilot is already running. Please wait for the current operation to finish.');
      return;
    }
    this.isBusy = true;
    try {
      await action();
    } finally {
      this.isBusy = false;
    }
  }

  private async handlePickElement(): Promise<void> {
    const settings = getExtensionSettings();
    const session = await this.ensureClient(settings);

    // Inject overlay UI for multi-element selection with custom DOM selector
    await injectOverlayUI(session.client);
    this.setStatusBarInspecting(true);

    const selections: ElementSelection[] = [];

    try {
      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          cancellable: true,
          title: 'Element → Copilot: Click elements in the browser to select them'
        },
        async (
          _progress: vscode.Progress<{ message?: string; increment?: number }>,
          token: vscode.CancellationToken
        ) => {
          return new Promise<void>((resolve, reject) => {
            let checkInterval: NodeJS.Timeout | undefined;
            let checkingStatus = false;
            let disposed = false;

            const handleStatus = async () => {
              if (checkingStatus) {
                return;
              }
              checkingStatus = true;
              try {
                // Check if there are elements needing CDP info
                const needingInfo = await getElementsNeedingInfo(session.client);
                
                for (const index of needingInfo) {
                  try {
                    // Get objectId for element
                    const objectId = await getElementObjectId(session.client, index);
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
                    await setElementInfo(session.client, index, backendNodeId, nodeId, objectId);

                    console.log('[Commands] CDP info retrieved for element:', {
                      index,
                      backendNodeId,
                      nodeId,
                      objectId: objectId.substring(0, 20) + '...'
                    });
                  } catch (error) {
                    console.error(`[Commands] Failed to get CDP info for element ${index}:`, error);
                  }
                }

                // Check overlay status
                const status: OverlayStatus = await checkOverlayStatus(session.client);

                if (status.finished) {
                  cleanup();
                  if (status.confirmed && status.selections.length > 0) {
                    selections.splice(0, selections.length, ...status.selections);
                  }
                  resolve();
                }
              } catch (error) {
                console.error('[Commands] Error checking overlay status:', error);
              } finally {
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
        }
      );
    } finally {
      await removeOverlay(session.client);
      this.setStatusBarInspecting(false);
    }

    // If user cancelled or no selections
    if (selections.length === 0) {
      vscode.window.showInformationMessage('No elements selected.');
      return;
    }

    // Extract payload for each selected element
    const pageUrl = await this.resolvePageUrl(session.client, this.target?.url ?? '');
    const payloads: ElementPayload[] = [];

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
      } catch (error) {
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
    const multiPayload: MultiElementPayload = {
      elements: payloads,
      url: pageUrl
    };

    const prompt = makeMultiElementPrompt(multiPayload, settings);
    await vscode.env.clipboard.writeText(prompt);

    const document = await vscode.workspace.openTextDocument({ content: prompt, language: 'markdown' });
    await vscode.window.showTextDocument(document, { preview: false });

    const elementCount = payloads.length;
    vscode.window.setStatusBarMessage(
      `${elementCount} element${elementCount > 1 ? 's' : ''} captured → prompt copied.`,
      4000
    );

    this.lastPrompt = prompt;
    this.lastInstruction = payloads.map(p => p.userComment || '').join('; ');
    this.pushPromptHistory(prompt, this.lastInstruction);
  }

  private async handleCopyLastPrompt(): Promise<void> {
    if (!this.lastPrompt) {
      vscode.window.showInformationMessage('No prompt captured yet. Use "Element → Copilot: Pick DOM Element" first.');
      return;
    }
    await vscode.env.clipboard.writeText(this.lastPrompt);
    vscode.window.setStatusBarMessage('Last prompt copied to clipboard.', 3000);
  }

  private async handleOpenTargetPicker(): Promise<void> {
    const settings = getExtensionSettings();
    const targets = await listTargets(settings.debugPort);
    if (!targets.length) {
      vscode.window.showErrorMessage('No remote-debuggable targets found. Launch Chrome/Edge with --remote-debugging-port=9222.');
      return;
    }

    const picked = await vscode.window.showQuickPick(
      targets.map((target) => ({
        label: target.title || target.url,
        description: target.url,
        detail: target.type,
        target
      })),
      {
        placeHolder: 'Select the browser tab to connect to',
        matchOnDescription: true
      }
    );

    if (!picked) {
      return;
    }

    this.preferredTargetId = picked.target.id;
    await this.teardownClient();
    vscode.window.showInformationMessage(`Set active target to: ${picked.label}`);
  }

  private async ensureClient(settings: ExtensionSettings): Promise<CDPSession> {
    if (this.client && this.target) {
      return { client: this.client, target: this.target };
    }

    if (this.client || this.target) {
      await this.teardownClient();
    }

    try {
      const session = await connectToBestTarget(settings, { targetId: this.preferredTargetId });
      this.client = session.client;
      this.target = session.target;
      await enableDomains(session.client);
      this.registerDisconnectHandler(session.client);
      this.mainFrameId = await this.resolveMainFrameId(session.client);
      return session;
    } catch (error) {
      await this.teardownClient();
      if (error instanceof Error) {
        vscode.window.showErrorMessage(error.message);
      } else {
        vscode.window.showErrorMessage('Failed to connect to the browser.');
      }
      throw error;
    }
  }

  private registerDisconnectHandler(client: Client): void {
    const handler = () => {
      vscode.window.showWarningMessage('Lost connection to the browser target. Re-run the command to reconnect.');
      void this.teardownClient();
    };
    client.on('disconnect', handler);
    this.disposables.push(new vscode.Disposable(() => client.removeListener('disconnect', handler)));
  }

  private async stopInspectMode(): Promise<void> {
    if (this.inspectHandle) {
      await this.inspectHandle.dispose();
      this.inspectHandle = undefined;
    }
  }

  private setStatusBarInspecting(isInspecting: boolean): void {
    this.statusBar.text = isInspecting ? '$(search) Inspecting… (Esc to cancel)' : '$(cursor) Pick DOM Element';
  }

  private async resolvePageUrl(client: Client, fallback: string): Promise<string> {
    try {
      const history = await client.Page.getNavigationHistory();
      if (history && Array.isArray(history.entries)) {
        const current = history.entries[history.currentIndex];
        if (current?.url) {
          return current.url;
        }
      }
    } catch (error) {
      console.warn('Failed to resolve page URL via navigation history', error);
    }
    return fallback;
  }

  private async resolveMainFrameId(client: Client): Promise<string | undefined> {
    try {
      const frameTree = await client.Page.getFrameTree();
      return frameTree?.frameTree?.frame?.id;
    } catch (error) {
      console.warn('Failed to fetch frame tree', error);
      return undefined;
    }
  }

  private async buildPayload(
  client: Client,
    settings: ExtensionSettings,
    options: ExtractOptions
  ): Promise<ElementPayload | null> {
    try {
      return await extractElementPayload(client, options);
    } catch (error) {
      if (error instanceof Error) {
        vscode.window.showErrorMessage(`Failed to extract element details: ${error.message}`);
      } else {
        vscode.window.showErrorMessage('Failed to extract element details.');
      }
      return null;
    }
  }

  private pushPromptHistory(prompt: string, instruction: string): void {
    this.promptHistory.unshift({ prompt, instruction, timestamp: Date.now() });
    this.promptHistory = this.promptHistory.slice(0, 5);
    this.context.workspaceState.update('elementToCopilot.history', this.promptHistory);
  }

  private async teardownClient(): Promise<void> {
    if (this.client) {
      try {
        await this.client.close();
      } catch (error) {
        console.warn('Error closing CDP client', error);
      }
      this.client = undefined;
    }
    this.target = undefined;
    this.mainFrameId = undefined;
  }
}
