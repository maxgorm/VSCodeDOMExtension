/**
 * Browser overlay UI for multi-element selection with comment boxes
 * Uses CUSTOM DOM selector (not Chrome's built-in inspector)
 */

import type { Client } from 'chrome-remote-interface';

const OVERLAY_NAMESPACE = '__elementToCopilotOverlay__';

export interface ElementSelection {
  backendNodeId: number;
  nodeId: number;
  objectId: string;
  comment: string;
  elementLabel: string;
}

export interface OverlayStatus {
  finished: boolean;
  confirmed: boolean;
  selections: ElementSelection[];
  requestMore: boolean;
}

/**
 * Inject custom DOM selector overlay UI into the page
 */
export async function injectOverlayUI(client: Client): Promise<void> {
  const overlayScript = `
    (function() {
      if (window.${OVERLAY_NAMESPACE}) {
        window.${OVERLAY_NAMESPACE}.overlay.cleanupElements();
        delete window.${OVERLAY_NAMESPACE};
      }

      const overlay = {
        selections: [],
        hoveredElement: null,
        highlightBox: null,
        selectorActive: false,
        finished: false,
        confirmed: false,
        requestMore: false,
        
        init() {
          this.injectStyles();
          this.createHighlightBox();
          this.createControlBar();
          this.activateSelector();
        },
        
        injectStyles() {
          const style = document.createElement('style');
          style.id = '${OVERLAY_NAMESPACE}-styles';
          style.textContent = \`
            .etc-highlight-box {
              position: absolute;
              pointer-events: none;
              border: 2px solid #0066cc;
              background: rgba(0, 102, 204, 0.1);
              z-index: 2147483641;
              transition: none;
              display: none;
            }
            
            .etc-comment-box {
              position: absolute;
              z-index: 2147483645;
              background: white;
              border: 2px solid #0066cc;
              border-radius: 8px;
              padding: 12px;
              box-shadow: 0 4px 16px rgba(0,0,0,0.2);
              min-width: 280px;
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            }
            
            .etc-comment-label {
              font-weight: 600;
              font-size: 12px;
              color: #333;
              margin-bottom: 6px;
              display: block;
            }
            
            .etc-comment-input {
              width: 100%;
              padding: 8px;
              border: 1px solid #ccc;
              border-radius: 4px;
              font-size: 13px;
              font-family: inherit;
              resize: vertical;
              min-height: 60px;
              box-sizing: border-box;
            }
            
            .etc-comment-input:focus {
              outline: none;
              border-color: #0066cc;
              box-shadow: 0 0 0 2px rgba(0,102,204,0.1);
            }
            
            .etc-element-highlight {
              outline: 2px solid #0066cc !important;
              outline-offset: 2px;
              background: rgba(0,102,204,0.05) !important;
            }
            
            .etc-control-bar {
              position: fixed;
              bottom: 24px;
              left: 50%;
              transform: translateX(-50%);
              z-index: 2147483647;
              background: white;
              border: 2px solid #0066cc;
              border-radius: 8px;
              padding: 12px 20px;
              box-shadow: 0 4px 24px rgba(0,0,0,0.25);
              display: flex;
              gap: 12px;
              align-items: center;
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
            }
            
            .etc-control-text {
              font-size: 14px;
              color: #333;
              font-weight: 500;
              user-select: none;
            }
            
            .etc-control-btn {
              padding: 8px 20px;
              border: none;
              border-radius: 6px;
              font-size: 14px;
              font-weight: 600;
              cursor: pointer;
              transition: all 0.2s;
              font-family: inherit;
            }
            
            .etc-control-btn-confirm {
              background: #0066cc;
              color: white;
            }
            
            .etc-control-btn-confirm:hover {
              background: #0052a3;
            }
            
            .etc-control-btn-cancel {
              background: #f5f5f5;
              color: #666;
            }
            
            .etc-control-btn-cancel:hover {
              background: #e5e5e5;
            }
            
            .etc-counter {
              background: #0066cc;
              color: white;
              padding: 4px 10px;
              border-radius: 12px;
              font-size: 12px;
              font-weight: 600;
              user-select: none;
            }
          \`;
          document.head.appendChild(style);
        },
        
        createHighlightBox() {
          this.highlightBox = document.createElement('div');
          this.highlightBox.className = 'etc-highlight-box';
          document.body.appendChild(this.highlightBox);
        },
        
        createControlBar() {
          const bar = document.createElement('div');
          bar.id = '${OVERLAY_NAMESPACE}-control-bar';
          bar.className = 'etc-control-bar';
          bar.innerHTML = \`
            <span class="etc-control-text">Hover and click elements (Esc to cancel)</span>
            <span class="etc-counter">0 selected</span>
            <button class="etc-control-btn etc-control-btn-confirm">✓ Done</button>
            <button class="etc-control-btn etc-control-btn-cancel">✕ Cancel</button>
          \`;
          
          document.body.appendChild(bar);
          
          const confirmBtn = bar.querySelector('.etc-control-btn-confirm');
          const cancelBtn = bar.querySelector('.etc-control-btn-cancel');
          
          confirmBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.finish(true);
          });
          
          cancelBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.finish(false);
          });
        },
        
        isOverlayElement(el) {
          if (!el) return false;
          
          // Check for overlay UI elements (but NOT selected elements with etc-element-highlight)
          if (el.classList) {
            const classes = Array.from(el.classList);
            if (classes.some(cls => cls.startsWith('etc-') && cls !== 'etc-element-highlight')) return true;
          }
          
          if (el.id && (el.id.startsWith('${OVERLAY_NAMESPACE}') || el.id === '${OVERLAY_NAMESPACE}-styles')) {
            return true;
          }
          
          if (el === this.highlightBox) return true;
          
          if (el.parentElement) return this.isOverlayElement(el.parentElement);
          
          return false;
        },
        
        activateSelector() {
          this.selectorActive = true;
          
          const onMouseMove = (e) => {
            if (!this.selectorActive) return;
            
            const target = document.elementFromPoint(e.clientX, e.clientY);
            if (!target || this.isOverlayElement(target)) {
              this.highlightBox.style.display = 'none';
              this.hoveredElement = null;
              return;
            }
            
            this.hoveredElement = target;
            const rect = target.getBoundingClientRect();
            this.highlightBox.style.display = 'block';
            this.highlightBox.style.top = \`\${rect.top + window.scrollY}px\`;
            this.highlightBox.style.left = \`\${rect.left + window.scrollX}px\`;
            this.highlightBox.style.width = \`\${rect.width}px\`;
            this.highlightBox.style.height = \`\${rect.height}px\`;
          };
          
          const onClick = (e) => {
            if (!this.selectorActive) return;
            
            const target = document.elementFromPoint(e.clientX, e.clientY);
            if (!target || this.isOverlayElement(target)) return;
            
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            
            this.selectElement(target);
          };
          
          const onKeyDown = (e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              this.finish(false);
            }
          };
          
          document.addEventListener('mousemove', onMouseMove, true);
          document.addEventListener('click', onClick, true);
          document.addEventListener('keydown', onKeyDown, true);
          
          this.cleanup = () => {
            document.removeEventListener('mousemove', onMouseMove, true);
            document.removeEventListener('click', onClick, true);
            document.removeEventListener('keydown', onKeyDown, true);
          };
        },
        
        deactivateSelector() {
          this.selectorActive = false;
          this.highlightBox.style.display = 'none';
        },
        
        selectElement(element) {
          let label = element.tagName.toLowerCase();
          if (element.id) label += \`#\${element.id}\`;
          if (element.className && typeof element.className === 'string') {
            const classes = element.className.trim().split(/\\s+/).filter(c => !c.startsWith('etc-'));
            if (classes.length > 0) label += \`.\${classes[0]}\`;
          }
          
          element.classList.add('etc-element-highlight');
          
          const commentBox = this.createCommentBox(element, label);
          
          element.__etcSelection__ = {
            label,
            commentBox
          };
          
          this.selections.push(element);
          this.updateCounter();
          
          this.requestMore = true;
        },
        
        createCommentBox(element, label) {
          const box = document.createElement('div');
          box.className = 'etc-comment-box';
          box.innerHTML = \`
            <label class="etc-comment-label">\${label}</label>
            <textarea class="etc-comment-input" placeholder="What should change here?"></textarea>
          \`;
          
          const rect = element.getBoundingClientRect();
          const scrollY = window.scrollY || window.pageYOffset;
          const scrollX = window.scrollX || window.pageXOffset;
          
          let top = rect.bottom + scrollY + 8;
          if (rect.bottom + 120 > window.innerHeight) {
            top = Math.max(0, rect.top + scrollY - 120 - 8);
          }
          
          box.style.position = 'absolute';
          box.style.left = \`\${Math.max(0, rect.left + scrollX)}px\`;
          box.style.top = \`\${top}px\`;
          
          document.body.appendChild(box);
          
          const textarea = box.querySelector('textarea');
          
          // Deactivate selector when user focuses on textarea to type
          textarea.addEventListener('focus', () => {
            this.deactivateSelector();
          });
          
          // Reactivate selector when user finishes typing
          textarea.addEventListener('blur', () => {
            if (!this.finished) {
              this.selectorActive = true;
            }
          });
          
          return box;
        },
        
        updateCounter() {
          const counter = document.querySelector('.etc-counter');
          if (counter) {
            counter.textContent = \`\${this.selections.length} selected\`;
          }
        },
        
        getSelections() {
          return this.selections.map(el => {
            const selection = el.__etcSelection__;
            const comment = selection.commentBox.querySelector('textarea').value || '';
            return {
              element: el,
              label: selection.label,
              comment
            };
          });
        },
        
        finish(confirmed) {
          this.finished = true;
          this.confirmed = confirmed;
          this.requestMore = false;
          this.deactivateSelector();
        },
        
        cleanupElements() {
          this.selections.forEach(el => {
            if (el.classList) {
              el.classList.remove('etc-element-highlight');
            }
            if (el.__etcSelection__) {
              const box = el.__etcSelection__.commentBox;
              if (box && box.parentNode) {
                box.parentNode.removeChild(box);
              }
              delete el.__etcSelection__;
            }
          });
          
          if (this.highlightBox && this.highlightBox.parentNode) {
            this.highlightBox.parentNode.removeChild(this.highlightBox);
          }
          
          const bar = document.getElementById('${OVERLAY_NAMESPACE}-control-bar');
          if (bar && bar.parentNode) {
            bar.parentNode.removeChild(bar);
          }
          
          const style = document.getElementById('${OVERLAY_NAMESPACE}-styles');
          if (style && style.parentNode) {
            style.parentNode.removeChild(style);
          }
          
          if (this.cleanup) {
            this.cleanup();
          }
          
          this.selections = [];
        }
      };
      
      overlay.init();
      window.${OVERLAY_NAMESPACE} = {
        overlay,
        finished: false,
        confirmed: false,
        selections: [],
        requestMore: false
      };
    })();
  `;

  await client.Runtime.evaluate({
    expression: overlayScript,
    returnByValue: false
  });
}

export async function setElementInfo(
  client: Client,
  index: number,
  backendNodeId: number,
  nodeId: number,
  objectId: string
): Promise<void> {
  await client.Runtime.evaluate({
    expression: `
      (function() {
        const overlay = window.${OVERLAY_NAMESPACE};
        if (overlay && overlay.overlay) {
          const element = overlay.overlay.selections[${index}];
          if (element) {
            element.__etcBackendNodeId__ = ${backendNodeId};
            element.__etcNodeId__ = ${nodeId};
            element.__etcObjectId__ = "${objectId}";
          }
        }
      })();
    `,
    returnByValue: false
  });
}

export async function checkOverlayStatus(client: Client): Promise<OverlayStatus> {
  const result = await client.Runtime.evaluate({
    expression: `
      (function() {
        const overlay = window.${OVERLAY_NAMESPACE};
        if (!overlay || !overlay.overlay) {
          return { finished: true, confirmed: false, selections: [], requestMore: false };
        }
        
        const finished = overlay.overlay.finished;
        const confirmed = overlay.overlay.confirmed;
        const requestMore = overlay.overlay.requestMore;
        
        if (requestMore) {
          overlay.overlay.requestMore = false;
        }
        
        let selections = [];
        if (finished && confirmed) {
          selections = overlay.overlay.getSelections().map(s => ({
            backendNodeId: s.element.__etcBackendNodeId__ || 0,
            nodeId: s.element.__etcNodeId__ || 0,
            objectId: s.element.__etcObjectId__ || '',
            comment: s.comment,
            elementLabel: s.label
          }));
        }
        
        return {
          finished,
          confirmed,
          selections,
          requestMore
        };
      })();
    `,
    returnByValue: true
  });

  return result.result.value as OverlayStatus;
}

export async function getElementsNeedingInfo(client: Client): Promise<number[]> {
  const result = await client.Runtime.evaluate({
    expression: `
      (function() {
        const overlay = window.${OVERLAY_NAMESPACE};
        if (!overlay || !overlay.overlay) return [];
        
        return overlay.overlay.selections
          .map((el, idx) => ({ el, idx }))
          .filter(({el}) => !el.__etcBackendNodeId__)
          .map(({idx}) => idx);
      })();
    `,
    returnByValue: true
  });

  return result.result.value as number[];
}

export async function getElementObjectId(client: Client, index: number): Promise<string | null> {
  const result = await client.Runtime.evaluate({
    expression: `
      (function() {
        const overlay = window.${OVERLAY_NAMESPACE};
        if (!overlay || !overlay.overlay) return null;
        
        const element = overlay.overlay.selections[${index}];
        if (!element) return null;
        
        window.__etcTempElement__ = element;
        return true;
      })();
    `,
    returnByValue: true
  });

  if (!result.result.value) return null;

  const objResult = await client.Runtime.evaluate({
    expression: `window.__etcTempElement__`,
    returnByValue: false
  });

  await client.Runtime.evaluate({
    expression: `delete window.__etcTempElement__`,
    returnByValue: false
  });

  return objResult.result.objectId || null;
}

export async function removeOverlay(client: Client): Promise<void> {
  try {
    await client.Runtime.evaluate({
      expression: `
        (function() {
          const overlay = window.${OVERLAY_NAMESPACE};
          if (overlay && overlay.overlay) {
            overlay.overlay.cleanupElements();
          }
          delete window.${OVERLAY_NAMESPACE};
        })();
      `,
      returnByValue: false
    });
  } catch (error) {
    console.warn('Error removing overlay:', error);
  }
}
