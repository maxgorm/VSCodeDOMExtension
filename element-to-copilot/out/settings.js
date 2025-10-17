"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.getExtensionSettings = getExtensionSettings;
const vscode = __importStar(require("vscode"));
const DEFAULT_SETTINGS = {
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
function getExtensionSettings() {
    const configuration = vscode.workspace.getConfiguration('elementToCopilot');
    return {
        debugPort: configuration.get('debugPort', DEFAULT_SETTINGS.debugPort),
        targetUrlPattern: configuration.get('targetUrlPattern', DEFAULT_SETTINGS.targetUrlPattern),
        fallbackToAnyTab: configuration.get('fallbackToAnyTab', DEFAULT_SETTINGS.fallbackToAnyTab),
        maxInnerTextChars: configuration.get('maxInnerTextChars', DEFAULT_SETTINGS.maxInnerTextChars),
        includeComputedStyles: configuration.get('includeComputedStyles', DEFAULT_SETTINGS.includeComputedStyles),
        selector: {
            maxDepth: configuration.get('selector.maxDepth', DEFAULT_SETTINGS.selector.maxDepth),
            useDataAttributes: configuration.get('selector.useDataAttributes', DEFAULT_SETTINGS.selector.useDataAttributes)
        },
        preferEdge: configuration.get('preferEdge', DEFAULT_SETTINGS.preferEdge)
    };
}
//# sourceMappingURL=settings.js.map