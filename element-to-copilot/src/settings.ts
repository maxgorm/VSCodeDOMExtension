import * as vscode from 'vscode';

export interface SelectorSettings {
  maxDepth: number;
  useDataAttributes: boolean;
}

export interface ExtensionSettings {
  debugPort: number;
  targetUrlPattern: string;
  fallbackToAnyTab: boolean;
  maxInnerTextChars: number;
  includeComputedStyles: string[];
  selector: SelectorSettings;
  preferEdge: boolean;
}

const DEFAULT_SETTINGS: ExtensionSettings = {
  debugPort: 9222,
  targetUrlPattern: '(localhost|127\\.0\\.0\\.1)',
  fallbackToAnyTab: true,
  maxInnerTextChars: 200,
  includeComputedStyles: ['font-size', 'color', 'display', 'font-weight', 'line-height'],
  selector: {
    maxDepth: 6,
    useDataAttributes: true
  },
  preferEdge: false
};

export function getExtensionSettings(): ExtensionSettings {
  const configuration = vscode.workspace.getConfiguration('elementToCopilot');
  return {
    debugPort: configuration.get<number>('debugPort', DEFAULT_SETTINGS.debugPort),
    targetUrlPattern: configuration.get<string>('targetUrlPattern', DEFAULT_SETTINGS.targetUrlPattern),
    fallbackToAnyTab: configuration.get<boolean>('fallbackToAnyTab', DEFAULT_SETTINGS.fallbackToAnyTab),
    maxInnerTextChars: configuration.get<number>('maxInnerTextChars', DEFAULT_SETTINGS.maxInnerTextChars),
    includeComputedStyles: configuration.get<string[]>('includeComputedStyles', DEFAULT_SETTINGS.includeComputedStyles),
    selector: {
      maxDepth: configuration.get<number>('selector.maxDepth', DEFAULT_SETTINGS.selector.maxDepth),
      useDataAttributes: configuration.get<boolean>('selector.useDataAttributes', DEFAULT_SETTINGS.selector.useDataAttributes)
    },
    preferEdge: configuration.get<boolean>('preferEdge', DEFAULT_SETTINGS.preferEdge)
  };
}
