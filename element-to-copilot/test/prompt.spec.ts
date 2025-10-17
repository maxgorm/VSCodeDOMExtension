import { makePrompt } from '../src/prompt';
import { ElementPayload } from '../src/types';
import { ExtensionSettings } from '../src/settings';

const settings: ExtensionSettings = {
  debugPort: 9222,
  targetUrlPattern: '(localhost)',
  fallbackToAnyTab: true,
  maxInnerTextChars: 200,
  includeComputedStyles: ['font-size', 'color', 'display'],
  selector: { maxDepth: 6, useDataAttributes: true },
  preferEdge: false
};

const basePayload: ElementPayload = {
  cssSelector: '#hero-title',
  selectorUnique: true,
  xpath: '/html/body/div[1]/h1',
  role: 'heading',
  ariaLabel: 'Hero Title',
  ariaLabelSource: 'aria-label',
  id: 'hero-title',
  classList: ['title', 'hero'],
  textSample: 'Welcome to the site',
  styles: {
    'font-size': '32px',
    color: 'rgb(0, 0, 0)',
    display: 'block'
  },
  url: 'http://localhost:3000/',
  warnings: [],
  attributes: {
    id: 'hero-title',
    class: 'title hero',
    'aria-label': 'Hero Title'
  },
  outerHTML: '<h1 id="hero-title" class="title hero">Welcome to the site</h1>'
};

describe('makePrompt', () => {
  it('renders the prompt template with required sections', () => {
    const prompt = makePrompt(basePayload, 'Make it blue.', settings);

    expect(prompt).toContain('## Task');
    expect(prompt).toContain('## Target Element');
    expect(prompt).toContain('- CSS: #hero-title');
    expect(prompt).toContain('- Styles (computed): { font-size: 32px, color: rgb(0, 0, 0), display: block }');
    expect(prompt).toContain('## User Request');
    expect(prompt).toContain('Make it blue.');
    expect(prompt).toContain('## Guidance');

    const jsonMatch = prompt.match(/```json\n([\s\S]+)\n```/);
    expect(jsonMatch).not.toBeNull();
    const raw = JSON.parse(jsonMatch![1]);
    expect(raw.cssSelector).toBe('#hero-title');
    expect(raw.attributes.id).toBe('hero-title');
  });

  it('adds selector note and warnings when selector is not unique', () => {
    const payload: ElementPayload = {
      ...basePayload,
      cssSelector: 'div.title',
      selectorUnique: false,
      warnings: ['Selector is not unique.']
    };

    const prompt = makePrompt(payload, 'Adjust spacing.', settings);
    expect(prompt).toContain('Selector note: CSS selector is not unique');
    expect(prompt).toContain('Warning: Selector is not unique.');
  });

  it('handles empty instruction gracefully', () => {
    const prompt = makePrompt(basePayload, '', settings);
    expect(prompt).toContain('(no instruction provided)');
  });
});
