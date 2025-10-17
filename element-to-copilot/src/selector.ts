import type { Client } from 'chrome-remote-interface';
import { ExtensionSettings } from './settings';

interface NodeDetail {
  nodeId: number;
  tagName: string;
  id: string | null;
  classes: string[];
  nthOfType: number | null;
  sameTagCount: number;
  testAttribute?: { name: string; value: string };
}

interface SegmentInfo {
  candidates: string[];
  anchor: boolean;
}

const TEST_ID_ATTRIBUTES = ['data-testid', 'data-test', 'data-cy', 'data-qa'];
const UTILITY_CLASS_PATTERNS = [
  /^w[-:]/,
  /^h[-:]/,
  /^m[trblxy]?[-:]/,
  /^p[trblxy]?[-:]/,
  /^flex$/, /^grid$/, /^inline$/, /^block$/, /^hidden$/,
  /^col-\d+$/,
  /^row-\d+$/
];

export async function buildRobustSelector(
  client: Client,
  nodeId: number,
  objectId: string,
  settings: ExtensionSettings
): Promise<{ selector: string; unique: boolean }> {
  // Get fresh nodeId from the objectId to ensure it's valid
  let freshNodeId: number;
  try {
    const { nodeId: newNodeId } = await client.DOM.requestNode({ objectId });
    freshNodeId = newNodeId;
  } catch {
    // Fallback to the provided nodeId if requestNode fails
    freshNodeId = nodeId;
  }

  const attributes = await client.DOM.getAttributes({ nodeId: freshNodeId });
  const attrMap = toAttributeMap(attributes.attributes ?? []);

  const stableId = attrMap.id && isStableId(attrMap.id) ? `#${escapeCssIdentifier(attrMap.id)}` : null;
  if (stableId && (await isSelectorUnique(client, stableId))) {
    return { selector: stableId, unique: true };
  }

  if (settings.selector.useDataAttributes) {
    const attrSelector = findTestIdSelector(attrMap);
    if (attrSelector && (await isSelectorUnique(client, attrSelector))) {
      return { selector: attrSelector, unique: true };
    }
  }

  const chain = await buildNodeChain(client, freshNodeId, objectId, settings.selector.maxDepth);
  if (!chain.length) {
    return { selector: 'body', unique: false };
  }

  const segmentInfos = chain.map((detail) => buildSegmentInfo(detail, settings.selector.useDataAttributes));
  const tested = new Set<string>();
  let bestCandidate: string | null = null;
  let bestUnique = false;
  let bestCount = Number.MAX_SAFE_INTEGER;

  const targetSegments = segmentInfos[0]?.candidates ?? [];
  for (const candidate of targetSegments) {
    const uniqueness = await evaluateSelector(client, candidate, tested);
    if (uniqueness.unique) {
      return { selector: candidate, unique: true };
    }
    ({ bestCandidate, bestCount, bestUnique } = updateBest(candidate, uniqueness.count, bestCandidate, bestCount, bestUnique));
  }

  let currentOptions = targetSegments.slice(0, 6);

  for (let depth = 1; depth < segmentInfos.length && depth < settings.selector.maxDepth; depth++) {
    const info = segmentInfos[depth];
    const combined: string[] = [];
    for (const parentCandidate of info.candidates) {
      for (const child of currentOptions) {
        combined.push(`${parentCandidate} > ${child}`);
      }
    }

    currentOptions = dedupeSelectors(combined, 12);

    for (const candidate of currentOptions) {
      const uniqueness = await evaluateSelector(client, candidate, tested);
      if (uniqueness.unique) {
        return { selector: candidate, unique: true };
      }
      ({ bestCandidate, bestCount, bestUnique } = updateBest(candidate, uniqueness.count, bestCandidate, bestCount, bestUnique));
    }

    if (info.anchor) {
      break;
    }
  }

  return { selector: bestCandidate ?? targetSegments[0] ?? 'body', unique: bestUnique };
}

export async function computeXPath(client: Client, objectId: string): Promise<string> {
  try {
    const { result } = await client.Runtime.callFunctionOn({
      objectId,
      functionDeclaration: `function() {
        const getXPath = (node) => {
          if (!node) {
            return '';
          }
          if (node.nodeType !== Node.ELEMENT_NODE) {
            return getXPath(node.parentElement);
          }
          const parts = [];
          let current = node;
          while (current && current.nodeType === Node.ELEMENT_NODE) {
            let index = 1;
            let sibling = current.previousElementSibling;
            while (sibling) {
              if (sibling.nodeName === current.nodeName) {
                index++;
              }
              sibling = sibling.previousElementSibling;
            }
            const tag = current.nodeName.toLowerCase();
            const part = index > 1 ? tag + '[' + index + ']' : tag;
            parts.unshift(part);
            current = current.parentElement;
          }
          return '/' + parts.join('/');
        };
        return getXPath(this);
      }`,
      returnByValue: true
    });

    return typeof result.value === 'string' && result.value ? result.value : '';
  } catch (error) {
    console.warn('Failed to compute XPath', error);
    return '';
  }
}

async function buildNodeChain(
  client: Client,
  nodeId: number,
  objectId: string,
  maxDepth: number
): Promise<NodeDetail[]> {
  const chain: NodeDetail[] = [];
  let currentNodeId: number | undefined = nodeId;
  let currentObjectId: string | undefined = objectId;
  let depth = 0;

  while (currentNodeId && depth < maxDepth) {
    const describeResult = await client.DOM.describeNode({ nodeId: currentNodeId, depth: 0 });
    const node: any = describeResult.node;
    if (!node || node.nodeType !== 1) {
      break;
    }

    const detail = await buildNodeDetail(client, node, currentObjectId)
      .catch(() => null);

    if (!detail) {
      break;
    }

    chain.push(detail);

    if (detail.id && isStableId(detail.id)) {
      break;
    }

    if (node.parentId) {
      const { object } = await client.DOM.resolveNode({ nodeId: node.parentId });
      currentObjectId = object?.objectId;
      currentNodeId = node.parentId;
    } else {
      currentNodeId = undefined;
    }

    depth += 1;
  }

  return chain;
}

async function buildNodeDetail(client: Client, node: any, objectId?: string): Promise<NodeDetail> {
  const tagName = node.localName || node.nodeName?.toLowerCase() || 'div';
  const attrMap = toAttributeMap(node.attributes ?? []);

  let runtimeInfo: { classes: string[]; nth: number | null; sameTagCount: number } = {
    classes: attrMap.class ? attrMap.class.split(/\s+/).filter(Boolean) : [],
    nth: null,
    sameTagCount: 1
  };

  if (objectId) {
    const runtime = await client.Runtime.callFunctionOn({
      objectId,
      functionDeclaration: `function() {
        const tag = (this.tagName || '').toLowerCase();
        const classes = this.classList ? Array.from(this.classList) : [];
        const parent = this.parentElement;
        if (!parent || !tag) {
          return { classes, nth: null, sameTagCount: 1 };
        }
        const siblings = Array.from(parent.children).filter(child => child.tagName === this.tagName);
        const index = siblings.indexOf(this);
        return {
          classes,
          nth: index >= 0 ? index + 1 : null,
          sameTagCount: siblings.length || 1
        };
      }`,
      returnByValue: true
    });

    const value = runtime.result?.value;
    if (value && typeof value === 'object') {
      runtimeInfo = {
        classes: Array.isArray(value.classes) ? value.classes : [],
        nth: typeof value.nth === 'number' ? value.nth : null,
        sameTagCount: typeof value.sameTagCount === 'number' ? value.sameTagCount : 1
      };
    }
  }

  return {
    nodeId: node.nodeId,
    tagName,
    id: attrMap.id ?? null,
    classes: filterClasses(runtimeInfo.classes),
    nthOfType: runtimeInfo.nth,
    sameTagCount: runtimeInfo.sameTagCount,
    testAttribute: pickTestAttribute(attrMap)
  };
}

function buildSegmentInfo(detail: NodeDetail, useDataAttributes: boolean): SegmentInfo {
  const candidates = new Set<string>();
  let anchor = false;

  if (detail.id && isStableId(detail.id)) {
    candidates.add(`#${escapeCssIdentifier(detail.id)}`);
    anchor = true;
  }

  if (useDataAttributes && detail.testAttribute) {
    candidates.add(buildAttributeSelector(detail.testAttribute));
    anchor = true;
  }

  const base = detail.tagName || 'div';
  candidates.add(base);

  if (detail.classes.length) {
    candidates.add(`${base}.${detail.classes[0]}`);
    if (detail.classes.length > 1) {
      candidates.add(`${base}.${detail.classes.slice(0, 2).join('.')}`);
    }
  }

  if (detail.sameTagCount > 1 && detail.nthOfType) {
    candidates.add(`${base}:nth-of-type(${detail.nthOfType})`);
    if (detail.classes.length) {
      candidates.add(`${base}.${detail.classes[0]}:nth-of-type(${detail.nthOfType})`);
    }
  }

  return {
    candidates: Array.from(candidates).filter(Boolean),
    anchor
  };
}

function dedupeSelectors(selectors: string[], limit: number): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const selector of selectors) {
    if (!seen.has(selector)) {
      seen.add(selector);
      unique.push(selector);
    }
    if (unique.length >= limit) {
      break;
    }
  }
  return unique.sort((a, b) => a.length - b.length);
}

async function evaluateSelector(
  client: Client,
  selector: string,
  tested: Set<string>
): Promise<{ unique: boolean; count: number }> {
  if (tested.has(selector)) {
    return { unique: false, count: Number.POSITIVE_INFINITY };
  }
  tested.add(selector);

  const count = await querySelectorCount(client, selector);
  return { unique: count === 1, count };
}

async function isSelectorUnique(client: Client, selector: string): Promise<boolean> {
  const count = await querySelectorCount(client, selector);
  return count === 1;
}

async function querySelectorCount(client: Client, selector: string): Promise<number> {
  const expression = `(() => {
    try {
      return document.querySelectorAll(${JSON.stringify(selector)}).length;
    } catch (error) {
      return -1;
    }
  })()`;

  const { result } = await client.Runtime.evaluate({ expression, returnByValue: true });
  const count = typeof result?.value === 'number' ? result.value : -1;
  return count < 0 ? Number.POSITIVE_INFINITY : count;
}

function updateBest(
  candidate: string,
  count: number,
  bestCandidate: string | null,
  bestCount: number,
  bestUnique: boolean
): { bestCandidate: string | null; bestCount: number; bestUnique: boolean } {
  if (!bestCandidate) {
    return { bestCandidate: candidate, bestCount: count, bestUnique: count === 1 };
  }

  if (count < bestCount) {
    return { bestCandidate: candidate, bestCount: count, bestUnique: count === 1 };
  }

  return { bestCandidate, bestCount, bestUnique };
}

function toAttributeMap(attributes: string[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (let i = 0; i < attributes.length; i += 2) {
    const name = attributes[i];
    const value = attributes[i + 1] ?? '';
    map[name] = value;
  }
  return map;
}

function filterClasses(classes: string[]): string[] {
  const meaningful = classes.filter((className) => {
    if (!className || className.length < 2) {
      return false;
    }
    if (/^[-_a-z0-9]+$/.test(className) === false && /[A-Z]/.test(className)) {
      return true;
    }
    if (/^(ant|Mui|chakra|btn|card|menu|nav|header|footer|content|title|container)/i.test(className)) {
      return true;
    }
    if (/^[a-zA-Z]+[-_][a-zA-Z0-9]+$/.test(className) && !/\d{4,}/.test(className)) {
      return true;
    }
    if (UTILITY_CLASS_PATTERNS.some((pattern) => pattern.test(className))) {
      return false;
    }
    return !/^[0-9_-]+$/.test(className) && !/^[a-z]{2}\d{4,}$/i.test(className);
  });

  return meaningful.slice(0, 3);
}

function pickTestAttribute(attrMap: Record<string, string>): { name: string; value: string } | undefined {
  for (const key of TEST_ID_ATTRIBUTES) {
    if (attrMap[key]) {
      return { name: key, value: attrMap[key] };
    }
  }
  return undefined;
}

function findTestIdSelector(attrMap: Record<string, string>): string | null {
  const match = pickTestAttribute(attrMap);
  return match ? buildAttributeSelector(match) : null;
}

function buildAttributeSelector(attr: { name: string; value: string }): string {
  return `[${attr.name}="${escapeAttributeValue(attr.value)}"]`;
}

function isStableId(id: string): boolean {
  if (!id) {
    return false;
  }
  if (/^(ember|ember\d+|react-select|aria-id|generated)/i.test(id)) {
    return false;
  }
  if (/^\d+$/.test(id)) {
    return false;
  }
  if (id.length <= 2) {
    return false;
  }
  return true;
}

function escapeCssIdentifier(value: string): string {
  const cssEscape = (globalThis as unknown as { CSS?: { escape?: (input: string) => string } }).CSS?.escape;
  if (typeof cssEscape === 'function') {
    return cssEscape(value);
  }
  return value
    .replace(/^[0-9]/, (match) => `\\3${match} `)
    .replace(/([\0-\x1f\x7f-\x9f!"#$%&'()*+,./:;<=>?@\[\]^`{|}~])/g, '\\$1');
}

function escapeAttributeValue(value: string): string {
  return value.replace(/"/g, '\\"');
}
