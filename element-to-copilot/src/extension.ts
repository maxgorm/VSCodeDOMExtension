import * as vscode from 'vscode';
import { ElementToCopilotController } from './commands';

let controller: ElementToCopilotController | undefined;

export function activate(context: vscode.ExtensionContext): void {
  controller = new ElementToCopilotController(context);
  context.subscriptions.push(controller);
}

export function deactivate(): void {
  controller?.dispose();
  controller = undefined;
}
