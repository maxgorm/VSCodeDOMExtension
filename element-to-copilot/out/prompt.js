"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.makePrompt = makePrompt;
exports.makeMultiElementPrompt = makeMultiElementPrompt;
/**
 * Generate a user-friendly, concise prompt for a single element
 */
function makePrompt(payload, instruction, settings) {
    const elements = [payload];
    const multiPayload = {
        elements,
        url: payload.url,
        globalInstruction: instruction
    };
    return makeMultiElementPrompt(multiPayload, settings);
}
/**
 * Generate a user-friendly, concise prompt for multiple elements
 */
function makeMultiElementPrompt(payload, settings) {
    const sections = [];
    // Title
    sections.push(`# UI Changes for ${new URL(payload.url).hostname}`);
    sections.push('');
    // Global instruction if provided
    if (payload.globalInstruction) {
        sections.push(`## Overall Goal`);
        sections.push(payload.globalInstruction);
        sections.push('');
    }
    // Elements section
    const hasMultiple = payload.elements.length > 1;
    sections.push(`## Element${hasMultiple ? 's' : ''} to Modify`);
    sections.push('');
    payload.elements.forEach((element, index) => {
        const num = hasMultiple ? `${index + 1}. ` : '';
        // Element identifier (human-readable)
        const label = element.elementLabel || buildElementLabel(element);
        sections.push(`${num}**${label}**`);
        // User's specific instruction for this element
        if (element.userComment) {
            sections.push(`   - Change: "${element.userComment}"`);
        }
        // Selector (for implementation)
        sections.push(`   - Selector: \`${element.cssSelector}\``);
        // Current state (concise)
        const currentState = [];
        if (element.textSample) {
            currentState.push(`text: "${truncate(element.textSample, 40)}"`);
        }
        if (element.id) {
            currentState.push(`id="${element.id}"`);
        }
        if (element.classList.length > 0) {
            currentState.push(`class="${element.classList.slice(0, 3).join(' ')}"`);
        }
        if (currentState.length > 0) {
            sections.push(`   - Current: ${currentState.join(', ')}`);
        }
        // Key styles (only the most relevant)
        const keyStyles = extractKeyStyles(element.styles, settings.includeComputedStyles);
        if (keyStyles.length > 0) {
            sections.push(`   - Styles: ${keyStyles.join(', ')}`);
        }
        // Warnings if any
        if (element.warnings.length > 0) {
            element.warnings.forEach(warning => {
                sections.push(`   - ⚠️ ${warning}`);
            });
        }
        sections.push('');
    });
    // Technical Details (collapsed by default in most editors)
    sections.push('<details>');
    sections.push('<summary>Technical Details (click to expand)</summary>');
    sections.push('');
    sections.push('```json');
    sections.push(JSON.stringify({
        url: payload.url,
        elements: payload.elements.map(e => ({
            selector: e.cssSelector,
            xpath: e.xpath,
            role: e.role,
            ariaLabel: e.ariaLabel,
            id: e.id,
            classList: e.classList,
            attributes: e.attributes,
            uniqueSelector: e.selectorUnique
        }))
    }, null, 2));
    sections.push('```');
    sections.push('</details>');
    sections.push('');
    // Implementation guidance
    sections.push('## Implementation Notes');
    sections.push('');
    sections.push('- Make minimal, maintainable changes');
    sections.push('- Update CSS/styles, HTML structure, or JavaScript as needed');
    sections.push('- If the selector matches multiple elements, refine it with :nth-of-type or unique IDs');
    sections.push('- Test responsiveness if changing layout or sizing');
    return sections.join('\n');
}
/**
 * Build a human-readable label for an element
 */
function buildElementLabel(element) {
    const tag = element.cssSelector.split(/[#.\[\s]/)[0] || 'element';
    // If there's meaningful text, use it
    if (element.textSample && element.textSample.length > 0) {
        return `${tag} "${truncate(element.textSample, 30)}"`;
    }
    // Otherwise use CSS selector breakdown
    if (element.id) {
        return `${tag}#${element.id}`;
    }
    if (element.classList.length > 0) {
        return `${tag}.${element.classList[0]}`;
    }
    if (element.role) {
        return `${tag}[role="${element.role}"]`;
    }
    return tag;
}
/**
 * Extract only the most relevant styles
 */
function extractKeyStyles(styles, priorityKeys) {
    const relevant = [];
    // Visual styles that matter most
    const visualKeys = ['color', 'background-color', 'font-size', 'font-weight', 'display', 'width', 'height', 'padding', 'margin'];
    // Check priority keys first
    for (const key of priorityKeys) {
        if (styles[key] && visualKeys.includes(key)) {
            relevant.push(`${key}: ${styles[key]}`);
            if (relevant.length >= 4)
                break;
        }
    }
    // Fill in with other visual keys if needed
    if (relevant.length < 4) {
        for (const key of visualKeys) {
            if (styles[key] && !relevant.find(s => s.startsWith(key))) {
                relevant.push(`${key}: ${styles[key]}`);
                if (relevant.length >= 4)
                    break;
            }
        }
    }
    return relevant;
}
/**
 * Truncate text to a maximum length
 */
function truncate(text, maxLength) {
    if (text.length <= maxLength)
        return text;
    return text.substring(0, maxLength - 3) + '...';
}
function buildRawPayload(payload) {
    return {
        cssSelector: payload.cssSelector,
        selectorUnique: payload.selectorUnique,
        xpath: payload.xpath,
        role: payload.role,
        ariaLabel: payload.ariaLabel,
        ariaLabelSource: payload.ariaLabelSource ?? null,
        id: payload.id,
        classList: payload.classList,
        textSample: payload.textSample,
        styles: payload.styles,
        url: payload.url,
        warnings: payload.warnings,
        attributes: payload.attributes,
        outerHTML: payload.outerHTML
    };
}
//# sourceMappingURL=prompt.js.map