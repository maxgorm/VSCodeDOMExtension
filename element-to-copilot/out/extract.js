"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.extractElementPayload = extractElementPayload;
const selector_1 = require("./selector");
async function extractElementPayload(client, options) {
    const { backendNodeId, nodeId, objectId, settings, pageUrl, mainFrameId } = options;
    console.log('[Extract] Starting extraction with:', { backendNodeId, nodeId, objectId: objectId.substring(0, 20) });
    const [outerHtmlResponse, attributesResponse, textSample, computedStyles, roleInfo, warnings] = await Promise.all([
        safeCall(() => {
            console.log('[Extract] Getting outerHTML with objectId');
            return client.DOM.getOuterHTML({ objectId }).then((res) => {
                console.log('[Extract] Got outerHTML, length:', res?.outerHTML?.length || 0);
                return res.outerHTML ?? '';
            });
        }),
        safeCall(() => {
            console.log('[Extract] Getting attributes via requestNode -> getAttributes');
            return client.DOM.requestNode({ objectId }).then(({ nodeId }) => {
                console.log('[Extract] Got nodeId from requestNode:', nodeId);
                return client.DOM.getAttributes({ nodeId });
            }).then((res) => {
                console.log('[Extract] Got attributes, count:', res?.attributes?.length || 0);
                return res.attributes ?? [];
            });
        }),
        getInnerTextSample(client, objectId, settings.maxInnerTextChars),
        getComputedStyles(client, objectId),
        getRoleInformation(client, objectId),
        detectWarnings(client, objectId, mainFrameId)
    ]);
    console.log('[Extract] All parallel calls completed');
    const attributeList = Array.isArray(attributesResponse) ? attributesResponse : [];
    const attributeMap = toAttributeMap(attributeList);
    const selectorResult = await (0, selector_1.buildRobustSelector)(client, nodeId, objectId, settings);
    const xpath = await (0, selector_1.computeXPath)(client, objectId);
    return {
        cssSelector: selectorResult.selector,
        selectorUnique: selectorResult.unique,
        xpath,
        role: roleInfo.role,
        ariaLabel: roleInfo.ariaLabel,
        ariaLabelSource: roleInfo.ariaLabelSource,
        id: attributeMap.id ?? null,
        classList: attributeMap.class ? attributeMap.class.split(/\s+/).filter(Boolean) : [],
        textSample,
        styles: computedStyles,
        url: pageUrl,
        attributes: attributeMap,
        outerHTML: typeof outerHtmlResponse === 'string' ? outerHtmlResponse : '',
        warnings
    };
}
async function getInnerTextSample(client, objectId, maxChars) {
    try {
        const { result } = await client.Runtime.callFunctionOn({
            objectId,
            functionDeclaration: `function() {
        const text = (this.innerText || '').replace(/\s+/g, ' ').trim();
        return text;
      }`,
            returnByValue: true
        });
        if (typeof result.value === 'string') {
            const trimmed = result.value.trim();
            if (trimmed.length <= maxChars) {
                return trimmed;
            }
            return `${trimmed.slice(0, maxChars)}…`;
        }
    }
    catch (error) {
        console.warn('Failed to retrieve innerText', error);
    }
    return '';
}
async function getComputedStyles(client, objectId) {
    const styles = {};
    try {
        // Get fresh nodeId from objectId for CSS calls which only accept nodeId
        const { nodeId } = await client.DOM.requestNode({ objectId });
        const { computedStyle } = await client.CSS.getComputedStyleForNode({ nodeId });
        // Retrieve the settings to get the list of properties to include
        const properties = [
            'display', 'visibility', 'opacity', 'position', 'top', 'left',
            'width', 'height', 'margin', 'padding', 'border', 'background',
            'color', 'font-size', 'font-family', 'text-align', 'z-index'
        ]; // Default properties
        for (const name of properties) {
            const entry = computedStyle?.find((item) => item.name === name);
            styles[name] = entry?.value ?? 'n/a';
        }
    }
    catch (error) {
        console.warn('Failed to fetch computed styles', error);
    }
    return styles;
}
async function getRoleInformation(client, objectId) {
    try {
        // Get fresh nodeId from objectId
        const { nodeId } = await client.DOM.requestNode({ objectId });
        const { node } = await client.DOM.describeNode({ nodeId, depth: 0 });
        const attrMap = toAttributeMap(node?.attributes ?? []);
        const role = attrMap.role ?? null;
        if (attrMap['aria-label']) {
            return { role, ariaLabel: attrMap['aria-label'], ariaLabelSource: 'aria-label' };
        }
        if (attrMap['aria-labelledby']) {
            const resolved = await resolveAriaLabelledby(client, objectId, attrMap['aria-labelledby']);
            return { role, ariaLabel: resolved, ariaLabelSource: resolved ? 'aria-labelledby' : null };
        }
        return { role, ariaLabel: null, ariaLabelSource: null };
    }
    catch (error) {
        console.warn('Failed to resolve role information', error);
        return { role: null, ariaLabel: null, ariaLabelSource: null };
    }
}
async function resolveAriaLabelledby(client, objectId, ids) {
    try {
        const { result } = await client.Runtime.callFunctionOn({
            objectId,
            functionDeclaration: `function(idList) {
        if (!idList) {
          return null;
        }
        const doc = this.ownerDocument || document;
        return idList
          .split(/\s+/)
          .map((id) => {
            const ref = doc.getElementById(id);
            if (!ref) {
              return '';
            }
            return (ref.innerText || '').replace(/\s+/g, ' ').trim();
          })
          .filter(Boolean)
          .join(' ');
      }`,
            arguments: [{ value: ids }],
            returnByValue: true
        });
        if (typeof result.value === 'string' && result.value.trim().length > 0) {
            return result.value.trim();
        }
    }
    catch (error) {
        console.warn('Failed to resolve aria-labelledby', error);
    }
    return null;
}
async function detectWarnings(client, objectId, mainFrameId) {
    const warnings = [];
    try {
        // Get fresh nodeId from objectId
        const { nodeId } = await client.DOM.requestNode({ objectId });
        const describeResult = await client.DOM.describeNode({ nodeId, depth: 0 });
        const node = describeResult.node;
        if (mainFrameId && node?.frameId && node.frameId !== mainFrameId) {
            warnings.push('Element lives in a different frame; re-run picker targeting that frame.');
        }
    }
    catch (error) {
        console.warn('Failed to check frame context', error);
    }
    try {
        const { result } = await client.Runtime.callFunctionOn({
            objectId,
            functionDeclaration: `function() {
        const root = this.getRootNode?.() || null;
        if (!root) {
          return false;
        }
        return typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot;
      }`,
            returnByValue: true
        });
        if (result.value === true) {
            warnings.push('Element is inside a shadow root. CSS selectors may not pierce the shadow boundary; use XPath as fallback.');
        }
    }
    catch (error) {
        console.warn('Failed to detect shadow root', error);
    }
    return warnings;
}
function toAttributeMap(attributes) {
    const map = {};
    for (let i = 0; i < attributes.length; i += 2) {
        const name = attributes[i];
        const value = attributes[i + 1] ?? '';
        map[name] = value;
    }
    return map;
}
async function safeCall(call) {
    try {
        return await call();
    }
    catch (error) {
        console.error('[Extract] CDP call failed:', error);
        return null;
    }
}
//# sourceMappingURL=extract.js.map