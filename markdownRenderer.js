/**
 * Rich Markdown, Code Highlighting, LaTeX Math & Reasoning Renderer
 * Produces ChatGPT / Claude / Gemini quality formatting during live streaming.
 */
(function (global) {

  // Opens generated HTML/SVG in its own browser tab (not inside the app or VS Code)
  function openInBrowserTab(code, lang) {
    const isSvg = lang === 'svg';
    const html = isSvg
      ? '<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head><body style="margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#fff;">' + code + '</body></html>'
      : code;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const win = window.open(url, '_blank');
    if (win) {
      try { win.opener = null; } catch (e) { /* ignore */ }
    } else {
      alert('Your browser blocked the new tab. Allow pop-ups for this page and try again.');
    }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function splitThinking(rawText) {
    const text = rawText || '';
    const thinkMatch = text.match(/^<think>([\s\S]*?)(<\/think>|$)/i);
    if (!thinkMatch) {
      return { thinking: '', answer: text, isThinkingOpen: false };
    }
    const thinking = thinkMatch[1].trim();
    const isThinkingOpen = !thinkMatch[2];
    const answer = isThinkingOpen ? '' : text.slice(thinkMatch[0].length).trimStart();
    return { thinking, answer, isThinkingOpen };
  }

  function renderMarkdownToElement(container, rawText, options = {}) {
    const { streaming = false, onPreviewCode = null, explicitThinking = '' } = options;
    const parsed = splitThinking(rawText);
    const thinkingText = explicitThinking
      ? (parsed.thinking ? explicitThinking + '\n' + parsed.thinking : explicitThinking)
      : parsed.thinking;
    const answerText = parsed.answer;

    let html = '';

    if (thinkingText) {
      const openAttr = parsed.isThinkingOpen || (streaming && !answerText) ? 'open' : '';
      html += `
        <details class="thinking-block" ${openAttr}>
          <summary>${parsed.isThinkingOpen || (streaming && !answerText) ? 'Thinking…' : 'Thought process'}</summary>
          <div class="thinking-content">${escapeHtml(thinkingText)}</div>
        </details>
      `;
    }

    let renderedAnswer = '';
    if (global.marked && global.marked.parse) {
      global.marked.setOptions({
        gfm: true,
        breaks: true
      });
      const rawHtml = global.marked.parse(answerText || (streaming && !thinkingText ? '' : ''));
      renderedAnswer = global.DOMPurify ? global.DOMPurify.sanitize(rawHtml) : rawHtml;
    } else {
      renderedAnswer = `<p>${escapeHtml(answerText).replace(/\n/g, '<br>')}</p>`;
    }

    html += `<div class="markdown-body">${renderedAnswer}${streaming ? '<span class="typing-cursor"></span>' : ''}</div>`;
    container.innerHTML = html;

    // Enhance code blocks with header, syntax highlighting, Copy, and Preview
    const bodyEl = container.querySelector('.markdown-body');
    if (!bodyEl) return;

    bodyEl.querySelectorAll('a[href]').forEach((link) => {
      if (/^https?:\/\//i.test(link.getAttribute('href') || '')) {
        link.setAttribute('target', '_blank');
        link.setAttribute('rel', 'noopener noreferrer');
      }
    });

    // Wrap tables so they get a rounded frame and scroll sideways on small screens
    bodyEl.querySelectorAll('table').forEach((table) => {
      if (table.parentElement && table.parentElement.classList.contains('table-wrap')) return;
      const wrap = document.createElement('div');
      wrap.className = 'table-wrap';
      table.parentNode.insertBefore(wrap, table);
      wrap.appendChild(table);
    });

    const preBlocks = bodyEl.querySelectorAll('pre');
    preBlocks.forEach((pre) => {
      const codeEl = pre.querySelector('code');
      if (!codeEl) return;

      const className = codeEl.className || '';
      const langMatch = className.match(/language-([a-zA-Z0-9_+-]+)/);
      const lang = langMatch ? langMatch[1].toLowerCase() : 'text';
      const rawCode = codeEl.textContent || '';

      if (global.hljs && lang !== 'text') {
        try {
          if (global.hljs.getLanguage(lang)) {
            codeEl.innerHTML = global.hljs.highlight(rawCode, { language: lang }).value;
          } else {
            codeEl.innerHTML = global.hljs.highlightAuto(rawCode).value;
          }
        } catch (_) {}
      }

      const wrapper = document.createElement('div');
      wrapper.className = 'code-block-wrapper';

      const header = document.createElement('div');
      header.className = 'code-block-header';

      const langSpan = document.createElement('span');
      langSpan.className = 'code-block-lang';
      langSpan.textContent = lang;

      const actions = document.createElement('div');
      actions.className = 'code-block-actions';

      if ((lang === 'html' || lang === 'htm' || lang === 'svg') && typeof onPreviewCode === 'function') {
        const previewBtn = document.createElement('button');
        previewBtn.className = 'code-action-btn';
        previewBtn.textContent = 'Preview';
        previewBtn.title = 'Click to preview here. Ctrl+click (Cmd+click on Mac) to open in a browser tab.';
        previewBtn.addEventListener('click', (e) => {
          if (e.ctrlKey || e.metaKey) {
            openInBrowserTab(rawCode, lang);
          } else {
            onPreviewCode(rawCode, lang);
          }
        });
        actions.appendChild(previewBtn);
      }

      const copyBtn = document.createElement('button');
      copyBtn.className = 'code-action-btn';
      copyBtn.textContent = 'Copy';
      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(rawCode);
          copyBtn.textContent = 'Copied!';
          setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1600);
        } catch (_) {}
      });
      actions.appendChild(copyBtn);

      header.appendChild(langSpan);
      header.appendChild(actions);

      pre.parentNode.insertBefore(wrapper, pre);
      wrapper.appendChild(header);
      wrapper.appendChild(pre);
    });

    // Render KaTeX Math expressions once streaming completes
    if (!streaming && global.renderMathInElement) {
      try {
        global.renderMathInElement(bodyEl, {
          delimiters: [
            { left: '$$', right: '$$', display: true },
            { left: '\\[', right: '\\]', display: true },
            { left: '$', right: '$', display: false },
            { left: '\\(', right: '\\)', display: false }
          ],
          throwOnError: false,
          ignoredTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code']
        });
      } catch (_) {}
    }
  }

  global.NexusMarkdown = {
    renderMarkdownToElement
  };
})(window);
