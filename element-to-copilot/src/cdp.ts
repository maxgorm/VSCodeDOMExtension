import CDP from 'chrome-remote-interface';
import type { Client } from 'chrome-remote-interface';
import { ExtensionSettings } from './settings';
import { TargetPick } from './types';

export interface CDPSession {
  client: Client;
  target: TargetPick;
}

export interface ConnectOptions {
  targetId?: string;
}

export interface InspectHandle {
  dispose(): Promise<void>;
}

interface RawTargetInfo {
  id: string;
  type: string;
  title: string;
  url: string;
  attached?: boolean;
  description?: string;
}

export async function listTargets(port: number): Promise<TargetPick[]> {
  try {
    const targets = (await CDP.List({ port })) as RawTargetInfo[];
    return targets
      .filter((target: RawTargetInfo) => target.type === 'page')
      .map((target: RawTargetInfo) => ({
        id: target.id,
        title: target.title,
        url: target.url,
        type: target.type,
        description: target.description
      }));
  } catch (error) {
    throw buildPortError(error, port);
  }
}

export async function connectToBestTarget(settings: ExtensionSettings, options: ConnectOptions = {}): Promise<CDPSession> {
  const port = settings.debugPort;
  const targets = await listTargets(port);

  if (!targets.length) {
    throw new Error(
      `No debuggable browser tabs were found on port ${port}. Make sure Chrome or Edge is running with --remote-debugging-port=${port}.`
    );
  }

  const selected = selectTarget(targets, settings, options.targetId);
  if (!selected) {
    throw new Error('No matching browser tab found. Adjust elementToCopilot.targetUrlPattern or enable fallbackToAnyTab.');
  }

  try {
  const client = await CDP({ port, target: selected.id });
    return { client, target: selected };
  } catch (error) {
    throw buildPortError(error, port);
  }
}

export async function enableDomains(client: Client): Promise<void> {
  const enableCalls: Promise<unknown>[] = [];
  if (client.DOM?.enable) enableCalls.push(client.DOM.enable());
  if (client.CSS?.enable) enableCalls.push(client.CSS.enable());
  if (client.Overlay?.enable) enableCalls.push(client.Overlay.enable());
  if (client.Runtime?.enable) enableCalls.push(client.Runtime.enable());
  if (client.Page?.enable) enableCalls.push(client.Page.enable());
  await Promise.all(enableCalls);
  
  // CRITICAL: Call getDocument to initialize CDP's DOM tracking.
  // Without this, DOM.requestNode returns nodeId=0 (invalid).
  // See: https://github.com/puppeteer/puppeteer/issues/9077
  if (client.DOM?.getDocument) {
    await client.DOM.getDocument({ depth: 0 });
  }
}

export async function startInspect(client: Client): Promise<InspectHandle> {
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
      } catch (error) {
        console.warn('Failed to exit inspect mode', error);
      }
    }
  };

}

export function detectBrowser(target: TargetPick): 'edge' | 'chrome' | 'unknown' {
  const combined = `${target.title} ${target.description ?? ''}`.toLowerCase();
  if (combined.includes('edge')) {
    return 'edge';
  }
  if (combined.includes('chrome')) {
    return 'chrome';
  }
  return 'unknown';
}

function selectTarget(targets: TargetPick[], settings: ExtensionSettings, targetId?: string): TargetPick | undefined {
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

function scoreTarget(target: TargetPick, pattern: RegExp | null, settings: ExtensionSettings): number {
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

function safeRegExp(pattern: string): RegExp | null {
  try {
    return new RegExp(pattern, 'i');
  } catch (error) {
    console.warn('Invalid targetUrlPattern regexp.', error);
    return null;
  }
}

function buildPortError(error: unknown, port: number): Error {
  const message =
    `Unable to reach Chrome DevTools Protocol on port ${port}. ` +
    'Make sure Chrome or Edge is launched with --remote-debugging-port=' +
    `${port} and that no firewall is blocking localhost access.`;
  if (error instanceof Error) {
    return new Error(`${message}\nOriginal error: ${error.message}`);
  }
  return new Error(message);
}
