export interface ElementPayload {
  cssSelector: string;
  selectorUnique: boolean;
  xpath: string;
  role: string | null;
  ariaLabel: string | null;
  ariaLabelSource?: 'aria-label' | 'aria-labelledby' | null;
  id: string | null;
  classList: string[];
  textSample: string;
  styles: Record<string, string>;
  url: string;
  attributes: Record<string, string>;
  outerHTML: string;
  warnings: string[];
  elementLabel?: string; // e.g., "button.submit"
  userComment?: string; // User's instruction for this specific element
}

export interface MultiElementPayload {
  elements: ElementPayload[];
  url: string;
  globalInstruction?: string; // Optional global instruction across all elements
}

export interface TargetPick {
  id: string;
  title: string;
  url: string;
  type?: string;
  description?: string;
}
