import { JSDOM } from 'jsdom';
import { buildRobustSelector } from '../src/selector';
import { ExtensionSettings } from '../src/settings';

interface NodeMapping {
  nodeId: number;
  element: Element;
  parentId?: number;
}

function createMockClient(html: string): { client: any; getNodeId(selector: string): number; getObjectId(nodeId: number): string } {
  const dom = new JSDOM(html);
  const { document } = dom.window;

  let nodeCounter = 1;
  const nodeMap = new Map<number, NodeMapping>();
  const objectMap = new Map<string, Element>();

  const assignNodeIds = (element: Element, parentId?: number) => {
    const nodeId = nodeCounter++;
    nodeMap.set(nodeId, { nodeId, element, parentId });
  Array.from(element.children).forEach((child) => assignNodeIds(child, nodeId));
  };

  document.body && Array.from(document.body.children).forEach((child) => assignNodeIds(child, undefined));

  const getAttributesArray = (element: Element): string[] => {
    const result: string[] = [];
    for (const attr of Array.from(element.attributes)) {
      result.push(attr.name, attr.value);
    }
    return result;
  };

  const client = {
    DOM: {
      async getAttributes({ nodeId }: { nodeId: number }) {
        const info = nodeMap.get(nodeId);
        return { attributes: info ? getAttributesArray(info.element) : [] };
      },
      async describeNode({ nodeId }: { nodeId: number }) {
        const info = nodeMap.get(nodeId);
        if (!info) {
          throw new Error(`Unknown nodeId ${nodeId}`);
        }
        const { element, parentId } = info;
        return {
          node: {
            nodeId,
            nodeType: 1,
            localName: element.localName,
            nodeName: element.tagName,
            attributes: getAttributesArray(element),
            parentId
          }
        };
      },
      async resolveNode({ nodeId }: { nodeId: number }) {
        const info = nodeMap.get(nodeId);
        if (!info) {
          throw new Error(`Unknown nodeId ${nodeId}`);
        }
        const objectId = `node-${nodeId}`;
        objectMap.set(objectId, info.element);
        return { object: { objectId } };
      },
      async requestNode({ objectId }: { objectId: string }) {
        const [, id] = objectId.split('-');
        return { nodeId: Number(id) };
      }
    },
    Runtime: {
      async callFunctionOn({ objectId, functionDeclaration, arguments: args }: { objectId: string; functionDeclaration: string; arguments?: Array<{ value: unknown }>; returnByValue?: boolean }) {
        const element = objectMap.get(objectId);
        if (!element) {
          throw new Error(`Unknown object ${objectId}`);
        }
        const fn = eval(`(${functionDeclaration})`) as (...params: unknown[]) => unknown; // eslint-disable-line no-eval
        const argValues = args?.map((arg) => arg.value) ?? [];
        const value = fn.apply(element, argValues);
        return { result: { value } };
      },
      async evaluate({ expression }: { expression: string }) {
        const marker = 'document.querySelectorAll(';
        const start = expression.indexOf(marker);
        if (start === -1) {
          throw new Error(`Unsupported expression: ${expression}`);
        }
        const after = expression.slice(start + marker.length);
        const literal = after.split(')')[0];
        const selector = JSON.parse(literal);
        const count = dom.window.document.querySelectorAll(selector).length;
        return { result: { value: count } };
      }
    }
  } as unknown as any;

  return {
    client,
    getNodeId: (selector: string) => {
      const element = document.querySelector(selector);
      if (!element) {
        throw new Error(`Element not found for selector: ${selector}`);
      }
      for (const [nodeId, info] of nodeMap.entries()) {
        if (info.element === element) {
          return nodeId;
        }
      }
      throw new Error('Element not indexed.');
    },
    getObjectId: (nodeId: number) => {
      const info = nodeMap.get(nodeId);
      if (!info) {
        throw new Error(`Unknown nodeId ${nodeId}`);
      }
      const objectId = `node-${nodeId}`;
      objectMap.set(objectId, info.element);
      return objectId;
    }
  };
}

const defaultSettings: ExtensionSettings = {
  debugPort: 9222,
  targetUrlPattern: '(localhost)',
  fallbackToAnyTab: true,
  maxInnerTextChars: 200,
  includeComputedStyles: ['font-size', 'color'],
  selector: { maxDepth: 6, useDataAttributes: true },
  preferEdge: false
};

describe('buildRobustSelector', () => {
  it('returns stable id selector when available', async () => {
    const { client, getNodeId, getObjectId } = createMockClient(`
      <div id="container">
        <p id="target">Hello</p>
      </div>
    `);

    const nodeId = getNodeId('#target');
    const result = await buildRobustSelector(client, nodeId, getObjectId(nodeId), defaultSettings);

    expect(result.selector).toBe('#target');
    expect(result.unique).toBe(true);
  });

  it('prefers data-testid attribute', async () => {
    const { client, getNodeId, getObjectId } = createMockClient(`
      <section>
        <button data-testid="submit-cta" class="btn primary">Submit</button>
      </section>
    `);

    const nodeId = getNodeId('button');
    const result = await buildRobustSelector(client, nodeId, getObjectId(nodeId), defaultSettings);

    expect(result.selector).toBe('[data-testid="submit-cta"]');
  });

  it('uses ancestry and nth-of-type to ensure uniqueness', async () => {
    const { client, getNodeId, getObjectId } = createMockClient(`
      <ul class="list">
        <li class="item">One</li>
        <li class="item highlight">Two</li>
        <li class="item">Three</li>
      </ul>
    `);

    const nodeId = getNodeId('li.highlight');
    const result = await buildRobustSelector(client, nodeId, getObjectId(nodeId), defaultSettings);
    const evaluation = await client.Runtime.evaluate({
      expression: `(() => document.querySelectorAll(${JSON.stringify(result.selector)}).length)()`
    });
    const count = evaluation.result.value;
    expect(count).toBe(1);
    expect(result.selector).toContain('li');
    expect(result.selector).not.toBe('body');
  });
});
