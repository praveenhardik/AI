/**
 * IPD_AI Main Application Controller
 */
(function () {
  const SETTINGS_KEY = 'nexusai_settings_v4';
  const LEGACY_SETTINGS_KEYS = ['nexusai_settings_v3', 'nexusai_settings_v2'];
  const THEME_KEY = 'nexusai_theme_v1';

  const defaultSettings = {
    provider: 'ollama',
    model: '',
    speedMode: 'balanced',
    temperature: 0,
    maxChars: 250000,
    systemPrompt: ''
  };

  let settings = loadSettings();
  let chats = [];
  let activeChatId = null;
  let queuedAttachments = [];
  let isStreaming = false;
  let abortController = null;
  let searchQuery = '';

  // DOM Elements
  const $ = (id) => document.getElementById(id);
  const sidebar = $('sidebar');
  const sidebarToggleBtn = $('sidebar-toggle-btn');
  const sidebarCloseBtn = $('sidebar-close-btn');
  const newChatBtn = $('new-chat-btn');
  const chatSearchInput = $('chat-search-input');
  const chatHistoryList = $('chat-history-list');
  const themeToggleBtn = $('theme-toggle-btn');
  const themeLabel = $('theme-label');
  const openSettingsBtn = $('open-settings-btn');

  const modelSelect = $('model-select');
  const apiStatusPill = $('api-status-pill');
  const exportChatBtn = $('export-chat-btn');
  const toggleArtifactBtn = $('toggle-artifact-btn');

  const messagesContainer = $('messages-container');
  const welcomeScreen = $('welcome-screen');
  const messagesList = $('messages-list');

  const promptInput = $('prompt-input');
  const sendBtn = $('send-btn');
  const stopBtn = $('stop-btn');
  const contextMeter = $('context-meter');

  const attachFilesBtn = $('attach-files-btn');
  const attachImagesBtn = $('attach-images-btn');
  const attachFolderBtn = $('attach-folder-btn');
  const fileInputAny = $('file-input-any');
  const fileInputImages = $('file-input-images');
  const fileInputFolder = $('file-input-folder');
  const attachmentStrip = $('attachment-strip');
  const attachmentSummary = $('attachment-summary');
  const attachmentList = $('attachment-list');
  const clearAttachmentsBtn = $('clear-attachments-btn');
  const optimizeImagesCheckbox = $('optimize-images-checkbox');

  const dropOverlay = $('drop-overlay');
  const sidePanel = $('side-panel');
  const closeSidePanelBtn = $('close-side-panel-btn');
  const sidePanelArtifact = $('side-panel-artifact');
  const sidePanelInspector = $('side-panel-inspector');
  const artifactIframe = $('artifact-iframe');
  const inspectorContent = $('inspector-content');

  const settingsModal = $('settings-modal');
  const closeSettingsBtn = $('close-settings-btn');
  const saveSettingsBtn = $('save-settings-btn');
  const tempSlider = $('setting-temperature');
  const tempVal = $('temp-val');

  const lightboxModal = $('lightbox-modal');
  const closeLightboxBtn = $('close-lightbox-btn');
  const lightboxImg = $('lightbox-img');
  const lightboxCaption = $('lightbox-caption');

  const toastContainer = $('toast-container');

  // ---------- Utilities ----------
  function loadSettings() {
    try {
      const currentSettings = localStorage.getItem(SETTINGS_KEY);
      const legacySettings = LEGACY_SETTINGS_KEYS.map((key) => localStorage.getItem(key)).find(Boolean);
      const saved = JSON.parse(currentSettings || legacySettings || '{}');
      const merged = { ...defaultSettings, ...saved, provider: 'ollama' };
      if (!currentSettings) {
        if (merged.speedMode === 'fast') merged.speedMode = 'balanced';
        if (merged.temperature === 0.7) merged.temperature = 0;
      }
      if (merged.model === 'combined' || merged.model === 'custom-model') {
        merged.model = '';
      }
      if (!currentSettings) {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged));
      }
      return merged;
    } catch (_) {
      return { ...defaultSettings };
    }
  }

  function persistSettings() {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }

  function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 3600);
  }

  function createChatObject(title = 'New Conversation') {
    return {
      id: 'chat_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      title,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: []
    };
  }

  function getActiveChat() {
    return chats.find((c) => c.id === activeChatId) || null;
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(THEME_KEY, theme);
    themeLabel.textContent = theme === 'dark' ? 'Light Mode' : 'Dark Mode';
    const darkSheet = $('hljs-theme-dark');
    const lightSheet = $('hljs-theme-light');
    if (darkSheet && lightSheet) {
      darkSheet.disabled = theme === 'light';
      lightSheet.disabled = theme !== 'light';
    }
  }

  // ---------- Local AI Model UI ----------
  let ollamaOnline = true;

  async function populateModels() {
    const info = window.NexusAIProviders.PROVIDERS.ollama;
    let models = info.models;
    if (window.NexusAIProviders.fetchOllamaModels) {
      const liveModels = await window.NexusAIProviders.fetchOllamaModels();
      if (liveModels && liveModels.length > 0) {
        models = liveModels;
        ollamaOnline = true;
      } else {
        ollamaOnline = false;
      }
    }

    modelSelect.innerHTML = '';
    models.forEach((m) => {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = m.name;
      modelSelect.appendChild(opt);
    });

    const exists = models.some((m) => m.id === settings.model);
    if (exists) {
      modelSelect.value = settings.model;
    } else {
      settings.model = models[0].id;
      modelSelect.value = settings.model;
      persistSettings();
    }
    modelSelect.disabled = false;
    updateApiStatus();

    if (ollamaOnline && window.NexusAIProviders.warmOllamaModel) {
      window.NexusAIProviders.warmOllamaModel(settings.model);
    }
  }

  function updateApiStatus() {
    apiStatusPill.classList.toggle('status-ready', ollamaOnline);
    apiStatusPill.classList.toggle('status-unconfigured', !ollamaOnline);
    apiStatusPill.querySelector('.status-text').textContent = ollamaOnline
      ? 'Local AI • Ready'
      : 'Start Ollama';
  }

  // ---------- Sidebar & Chat History ----------
  function renderChatHistory() {
    chatHistoryList.innerHTML = '';
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? chats.filter(
          (c) =>
            (c.title || '').toLowerCase().includes(q) ||
            (c.messages || []).some((m) => (m.content || '').toLowerCase().includes(q))
        )
      : chats;

    if (!filtered.length) {
      const empty = document.createElement('div');
      empty.style.cssText = 'padding:12px;font-size:12.5px;color:var(--text-muted);text-align:center;';
      empty.textContent = q ? 'No matching chats' : 'No conversations yet';
      chatHistoryList.appendChild(empty);
      return;
    }

    filtered.forEach((chat) => {
      const item = document.createElement('div');
      item.className = 'chat-history-item' + (chat.id === activeChatId ? ' active' : '');

      const titleSpan = document.createElement('span');
      titleSpan.className = 'chat-history-title';
      titleSpan.textContent = chat.title || 'New Conversation';

      const delBtn = document.createElement('button');
      delBtn.className = 'chat-history-delete';
      delBtn.title = 'Delete conversation';
      delBtn.innerHTML = '&times;';
      delBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await deleteConversation(chat.id);
      });

      item.appendChild(titleSpan);
      item.appendChild(delBtn);
      item.addEventListener('click', () => {
        activeChatId = chat.id;
        renderChatHistory();
        renderMessages();
        if (window.innerWidth <= 820) sidebar.classList.add('collapsed');
      });

      chatHistoryList.appendChild(item);
    });
  }

  async function deleteConversation(chatId) {
    await window.NexusDB.deleteChat(chatId);
    chats = chats.filter((c) => c.id !== chatId);
    if (activeChatId === chatId) {
      activeChatId = chats[0]?.id || null;
    }
    renderChatHistory();
    renderMessages();
  }

  async function startNewChat() {
    const newChat = createChatObject();
    chats.unshift(newChat);
    activeChatId = newChat.id;
    await window.NexusDB.saveChat(newChat);
    renderChatHistory();
    renderMessages();
    promptInput.focus();
  }

  // ---------- Attachment Queue (Unlimited Images + Docs) ----------
  function isImageFile(file) {
    return (file.type || '').startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(file.name || '');
  }

  async function handleFilesAdded(fileList) {
    let files = Array.from(fileList || []);
    if (!files.length) return;

    // Demo sessions can add images only (picker, folder, drag & drop and paste all pass through here)
    if (window.NexusAuth && window.NexusAuth.isDemo()) {
      const skipped = files.filter((f) => !isImageFile(f));
      files = files.filter(isImageFile);
      if (skipped.length) {
        showToast('Demo session: only images can be added. Sign in with an account to add other files.', 'error');
      }
      if (!files.length) return;
    }

    const optimize = optimizeImagesCheckbox.checked;
    showToast(`Processing ${files.length} file${files.length > 1 ? 's' : ''}...`, 'info');

    let addedCount = 0;
    for (const file of files) {
      try {
        const parsedItems = await window.NexusFileParser.parseFile(file, { optimizeImages: optimize });
        queuedAttachments.push(...parsedItems);
        addedCount += parsedItems.length;
      } catch (err) {
        console.error('File parse error:', file.name, err);
        showToast(`Failed to parse ${file.name}: ${err.message}`, 'error');
      }
    }

    renderAttachmentStrip();
    if (addedCount > 0) {
      showToast(`Attached ${addedCount} item${addedCount > 1 ? 's' : ''} ready for AI`, 'success');
    }
  }

  function renderAttachmentStrip() {
    if (queuedAttachments.length === 0) {
      attachmentStrip.classList.add('hidden');
      attachmentList.innerHTML = '';
      contextMeter.textContent = '';
      return;
    }

    attachmentStrip.classList.remove('hidden');
    const imgCount = queuedAttachments.filter((a) => a.kind === 'image').length;
    const docCount = queuedAttachments.length - imgCount;
    const parts = [];
    if (imgCount) parts.push(`${imgCount} image${imgCount > 1 ? 's' : ''}`);
    if (docCount) parts.push(`${docCount} file${docCount > 1 ? 's' : ''}`);
    attachmentSummary.textContent = `Attached: ${parts.join(' • ')}`;

    const totalDocChars = queuedAttachments.reduce((sum, a) => sum + (a.extractedText ? a.extractedText.length : 0), 0);
    contextMeter.textContent = totalDocChars > 0 ? `~${Math.round(totalDocChars / 4).toLocaleString()} doc tokens` : '';

    attachmentList.innerHTML = '';
    queuedAttachments.forEach((att, idx) => {
      const card = document.createElement('div');
      card.className = 'att-card' + (att.kind === 'image' ? ' is-image' : '');

      if (att.kind === 'image') {
        const img = document.createElement('img');
        img.src = att.dataUrl;
        img.alt = att.name;
        img.title = `${att.name} (${att.summary || ''})`;
        img.addEventListener('click', () => openLightbox(att.dataUrl, att.name));
        card.appendChild(img);
      } else {
        const icon = document.createElement('div');
        icon.className = 'att-file-icon';
        icon.textContent = (att.ext || 'FILE').slice(0, 4);

        const meta = document.createElement('div');
        meta.className = 'att-meta';
        meta.title = 'Click to inspect extracted text';
        meta.innerHTML = `<div class="att-name"></div><div class="att-sub"></div>`;
        meta.querySelector('.att-name').textContent = att.name;
        meta.querySelector('.att-sub').textContent = att.summary || att.sizeLabel;
        meta.addEventListener('click', () => openFileInspector(att));

        card.appendChild(icon);
        card.appendChild(meta);
      }

      const removeBtn = document.createElement('button');
      removeBtn.className = 'att-remove';
      removeBtn.innerHTML = '&times;';
      removeBtn.title = 'Remove attachment';
      removeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        queuedAttachments.splice(idx, 1);
        renderAttachmentStrip();
      });

      card.appendChild(removeBtn);
      attachmentList.appendChild(card);
    });
  }

  // ---------- Side Panel: Live Artifact Preview & File Inspector ----------
  function switchSideTab(tabName) {
    sidePanel.classList.remove('hidden');
    document.querySelectorAll('.side-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    sidePanelArtifact.classList.toggle('hidden', tabName !== 'artifact');
    sidePanelInspector.classList.toggle('hidden', tabName !== 'inspector');
  }

  function openArtifactPreview(code, lang) {
    switchSideTab('artifact');
    const empty = sidePanelArtifact.querySelector('.empty-panel-state');
    if (empty) empty.classList.add('hidden');
    artifactIframe.classList.remove('hidden');

    if (lang === 'svg') {
      artifactIframe.srcdoc = `<!DOCTYPE html><html><body style="margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#fff;">${code}</body></html>`;
    } else {
      artifactIframe.srcdoc = code;
    }
  }

  function openFileInspector(att) {
    switchSideTab('inspector');
    inspectorContent.innerHTML = '';

    const metaBox = document.createElement('div');
    metaBox.className = 'inspector-header-meta';
    const charLen = att.extractedText ? att.extractedText.length.toLocaleString() : '0';
    metaBox.innerHTML = `
      <div><strong>${att.name}</strong></div>
      <div style="color:var(--text-secondary);font-size:12px;margin-top:4px;">
        ${att.summary || att.ext} • ${charLen} extracted characters
      </div>
    `;

    const pre = document.createElement('pre');
    pre.className = 'inspector-pre';
    pre.textContent = att.extractedText || '(No text extracted for this file)';

    inspectorContent.appendChild(metaBox);
    inspectorContent.appendChild(pre);
  }

  function openLightbox(src, caption) {
    lightboxImg.src = src;
    lightboxCaption.textContent = caption || '';
    lightboxModal.classList.remove('hidden');
  }

  // ---------- Messages Rendering ----------
  function renderMessages() {
    const chat = getActiveChat();
    const msgs = chat ? chat.messages : [];

    if (!msgs.length) {
      welcomeScreen.classList.remove('hidden');
      messagesList.innerHTML = '';
      return;
    }

    welcomeScreen.classList.add('hidden');
    messagesList.innerHTML = '';
    msgs.forEach((msg, index) => {
      const row = buildMessageRow(msg, index, false);
      messagesList.appendChild(row);
    });
    scrollToBottom();
  }

  // ---------- Claude-style message UI helpers ----------
  const ICONS = {
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="5 12.5 10 17.5 19 7.5"/></svg>',
    retry: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><polyline points="20 4 20 11 13 11"/></svg>',
    edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
    spark: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 2.5v6M12 15.5v6M2.5 12h6M15.5 12h6M5.3 5.3l4.2 4.2M14.5 14.5l4.2 4.2M18.7 5.3l-4.2 4.2M9.5 14.5l-4.2 4.2"/></svg>'
  };

  function makeActionButton(iconSvg, label, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'msg-action-btn';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.innerHTML = iconSvg;
    btn.addEventListener('click', onClick);
    return btn;
  }

  function makeCopyButton(getText) {
    const btn = makeActionButton(ICONS.copy, 'Copy', async () => {
      try {
        await navigator.clipboard.writeText(getText());
        btn.innerHTML = ICONS.check;
        btn.title = 'Copied';
        setTimeout(() => {
          btn.innerHTML = ICONS.copy;
          btn.title = 'Copy';
        }, 1500);
      } catch (_) {
        showToast('Could not copy to clipboard', 'error');
      }
    });
    return btn;
  }

  function buildMessageRow(msg, index, streaming = false) {
    const row = document.createElement('div');
    row.className = `message-row ${msg.role}${streaming ? ' streaming' : ''}`;
    row.dataset.msgId = msg.id;

    const col = document.createElement('div');
    col.className = 'message-col';

    const bubble = document.createElement('div');
    bubble.className = 'message-bubble';

    // Attachments gallery for user messages
    if (msg.attachments && msg.attachments.length > 0) {
      const grid = document.createElement('div');
      grid.className = 'message-attachments-grid';

      msg.attachments.forEach((att) => {
        if (att.kind === 'image' && att.dataUrl) {
          const img = document.createElement('img');
          img.className = 'msg-img-thumb';
          img.src = att.dataUrl;
          img.alt = att.name;
          img.title = att.name;
          img.addEventListener('click', () => openLightbox(att.dataUrl, att.name));
          grid.appendChild(img);
        } else {
          const chip = document.createElement('button');
          chip.className = 'msg-doc-chip';
          chip.type = 'button';
          chip.innerHTML = `<span class="msg-doc-badge"></span><span></span>`;
          chip.querySelector('.msg-doc-badge').textContent = att.ext || 'FILE';
          chip.querySelector('span:last-child').textContent = `${att.name} (${att.summary || att.sizeLabel})`;
          chip.addEventListener('click', () => openFileInspector(att));
          grid.appendChild(chip);
        }
      });

      bubble.appendChild(grid);
    }

    const contentHost = document.createElement('div');
    contentHost.className = 'message-content-host';
    if (msg.role === 'user') {
      const textDiv = document.createElement('div');
      textDiv.style.whiteSpace = 'pre-wrap';
      textDiv.style.lineHeight = '1.55';
      textDiv.textContent = msg.content || '';
      contentHost.appendChild(textDiv);
    } else {
      window.NexusMarkdown.renderMarkdownToElement(contentHost, msg.content || '', {
        streaming,
        explicitThinking: msg.thinking || '',
        onPreviewCode: openArtifactPreview
      });
    }
    bubble.appendChild(contentHost);
    col.appendChild(bubble);

    if (msg.role === 'assistant') {
      // Footer: animated spark (while streaming), model label, icon actions
      const footer = document.createElement('div');
      footer.className = 'message-footer';

      const mark = document.createElement('span');
      mark.className = 'spark-mark';
      mark.innerHTML = ICONS.spark;
      footer.appendChild(mark);

      const meta = document.createElement('span');
      meta.className = 'message-meta';
      meta.textContent = msg.modelLabel || '';
      footer.appendChild(meta);

      if (!streaming) {
        const actions = document.createElement('div');
        actions.className = 'message-actions';
        actions.appendChild(makeCopyButton(() => msg.content || ''));
        actions.appendChild(makeActionButton(ICONS.retry, 'Retry', () => regenerateAt(index)));
        footer.appendChild(actions);
      }
      col.appendChild(footer);
    } else if (!streaming) {
      const actions = document.createElement('div');
      actions.className = 'message-actions';
      actions.appendChild(makeCopyButton(() => msg.content || ''));
      actions.appendChild(makeActionButton(ICONS.edit, 'Edit', () => {
        promptInput.value = msg.content || '';
        autoResizeTextarea();
        if (msg.attachments?.length) {
          queuedAttachments = [...msg.attachments];
          renderAttachmentStrip();
        }
        promptInput.focus();
      }));
      col.appendChild(actions);
    }

    row.appendChild(col);
    return row;
  }

  function scrollToBottom(force = false) {
    const threshold = 140;
    const distanceFromBottom =
      messagesContainer.scrollHeight - messagesContainer.scrollTop - messagesContainer.clientHeight;
    if (force || distanceFromBottom < threshold) {
      messagesContainer.scrollTop = messagesContainer.scrollHeight;
    }
  }

  // ---------- Send & Streaming Generation ----------
  async function sendMessage(overridePrompt = null) {
    if (isStreaming) return;

    const text = overridePrompt !== null ? overridePrompt : promptInput.value.trim();
    if (!text && queuedAttachments.length === 0) return;

    let chat = getActiveChat();
    if (!chat) {
      chat = createChatObject();
      chats.unshift(chat);
      activeChatId = chat.id;
    }

    const userMsg = {
      id: 'm_' + Date.now() + '_u',
      role: 'user',
      content: text || (queuedAttachments.length ? 'Please analyze the attached files/images.' : ''),
      attachments: [...queuedAttachments],
      createdAt: Date.now()
    };

    if (chat.messages.length === 0) {
      const titleBase = text || queuedAttachments[0]?.name || 'New Conversation';
      chat.title = titleBase.slice(0, 48) + (titleBase.length > 48 ? '...' : '');
    }

    chat.messages.push(userMsg);
    chat.updatedAt = Date.now();

    if (overridePrompt === null) {
      promptInput.value = '';
      autoResizeTextarea();
    }
    queuedAttachments = [];
    renderAttachmentStrip();

    await window.NexusDB.saveChat(chat);
    renderChatHistory();
    renderMessages();
    scrollToBottom(true);

    await runAssistantCompletion(chat);
  }

  async function regenerateAt(assistantIndex) {
    if (isStreaming) return;
    const chat = getActiveChat();
    if (!chat) return;

    chat.messages = chat.messages.slice(0, assistantIndex);
    await window.NexusDB.saveChat(chat);
    renderMessages();
    await runAssistantCompletion(chat);
  }

  async function runAssistantCompletion(chat) {
    isStreaming = true;
    sendBtn.classList.add('hidden');
    stopBtn.classList.remove('hidden');
    abortController = new AbortController();

    const modelName = settings.model || 'gemma3:1b';

    const assistantMsg = {
      id: 'm_' + Date.now() + '_a',
      role: 'assistant',
      content: '',
      thinking: '',
      modelLabel: `Local AI • ${modelName}`,
      createdAt: Date.now()
    };

    chat.messages.push(assistantMsg);
    const row = buildMessageRow(assistantMsg, chat.messages.length - 1, true);
    messagesList.appendChild(row);
    scrollToBottom(true);

    const contentHost = row.querySelector('.message-content-host');
    const metaEl = row.querySelector('.message-meta');
    let renderScheduled = false;
    let hasRenderedFirstChunk = false;

    const renderNow = () => {
      window.NexusMarkdown.renderMarkdownToElement(contentHost, assistantMsg.content, {
        streaming: true,
        explicitThinking: assistantMsg.thinking,
        onPreviewCode: openArtifactPreview
      });
      scrollToBottom(false);
    };

    const scheduleRender = () => {
      if (!hasRenderedFirstChunk) {
        hasRenderedFirstChunk = true;
        renderNow();
        return;
      }
      if (renderScheduled) return;
      renderScheduled = true;
      requestAnimationFrame(() => {
        renderScheduled = false;
        renderNow();
      });
    };

    try {
      const historyToSend = chat.messages.slice(0, -1);
      const result = await window.NexusAIProviders.streamChat({
        provider: 'ollama',
        model: settings.model,
        messages: historyToSend,
        settings,
        signal: abortController.signal,
        onChunk: ({ text, thinking, modelUsed }) => {
          assistantMsg.content = text;
          assistantMsg.thinking = thinking || '';
          if (modelUsed) {
            assistantMsg.modelLabel = `Local AI • ${modelUsed}`;
            if (metaEl) metaEl.textContent = assistantMsg.modelLabel;
          }
          scheduleRender();
        }
      });

      assistantMsg.content = result.text || assistantMsg.content || '(Empty response)';
      assistantMsg.thinking = result.thinking || assistantMsg.thinking || '';
      if (result.modelUsed) {
        assistantMsg.modelLabel = `Local AI • ${result.modelUsed}`;
      }
    } catch (err) {
      if (err.name === 'AbortError') {
        assistantMsg.content = (assistantMsg.content || '') + '\n\n*[Generation stopped by user]*';
      } else {
        assistantMsg.content = `**Error:** ${err.message}\n\n> Tip: Make sure **Ollama** is running locally (\`ollama serve\`) and check **Local AI Settings** in the sidebar.`;
        showToast(err.message, 'error');
      }
    } finally {
      isStreaming = false;
      abortController = null;
      sendBtn.classList.remove('hidden');
      stopBtn.classList.add('hidden');
      chat.updatedAt = Date.now();
      await window.NexusDB.saveChat(chat);
      renderMessages();
      scrollToBottom(true);
    }
  }

  // ---------- Settings Modal ----------
  function openSettings() {
    $('setting-speed-mode').value = settings.speedMode || 'balanced';
    tempSlider.value = settings.temperature ?? 0;
    tempVal.textContent = tempSlider.value;
    $('setting-max-chars').value = settings.maxChars || 250000;
    $('setting-system-prompt').value = settings.systemPrompt || '';
    settingsModal.classList.remove('hidden');
  }

  function saveSettingsFromModal() {
    settings.speedMode = $('setting-speed-mode').value || 'fast';
    settings.temperature = parseFloat(tempSlider.value);
    settings.maxChars = parseInt($('setting-max-chars').value, 10) || 250000;
    settings.systemPrompt = $('setting-system-prompt').value;

    persistSettings();
    populateModels();
    settingsModal.classList.add('hidden');
    showToast('Settings saved', 'success');
  }

  // ---------- Export Chat ----------
  function exportActiveChat() {
    const chat = getActiveChat();
    if (!chat || !chat.messages.length) {
      showToast('Nothing to export yet', 'info');
      return;
    }
    const lines = [`# ${chat.title}\n`];
    for (const m of chat.messages) {
      lines.push(`## ${m.role === 'user' ? 'User' : `Assistant (${m.modelLabel || 'AI'})`}\n`);
      if (m.attachments?.length) {
        lines.push(`*Attachments: ${m.attachments.map((a) => a.name).join(', ')}*\n`);
      }
      lines.push(`${m.content}\n\n---\n`);
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(chat.title || 'chat').replace(/[^a-z0-9_-]+/gi, '_')}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function autoResizeTextarea() {
    promptInput.style.height = 'auto';
    promptInput.style.height = Math.min(promptInput.scrollHeight, 220) + 'px';
  }

  // ---------- Event Listeners ----------
  function bindEvents() {
    sidebarToggleBtn.addEventListener('click', () => sidebar.classList.toggle('collapsed'));
    sidebarCloseBtn.addEventListener('click', () => sidebar.classList.add('collapsed'));
    newChatBtn.addEventListener('click', startNewChat);

    chatSearchInput.addEventListener('input', (e) => {
      searchQuery = e.target.value;
      renderChatHistory();
    });

    themeToggleBtn.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme') || 'dark';
      applyTheme(current === 'dark' ? 'light' : 'dark');
    });

    modelSelect.addEventListener('change', (e) => {
      settings.model = e.target.value;
      persistSettings();
      if (window.NexusAIProviders.warmOllamaModel) {
        window.NexusAIProviders.warmOllamaModel(settings.model);
      }
    });

    openSettingsBtn.addEventListener('click', openSettings);
    apiStatusPill.addEventListener('click', openSettings);
    closeSettingsBtn.addEventListener('click', () => settingsModal.classList.add('hidden'));
    settingsModal.querySelector('.modal-backdrop').addEventListener('click', () => settingsModal.classList.add('hidden'));
    saveSettingsBtn.addEventListener('click', saveSettingsFromModal);
    tempSlider.addEventListener('input', () => { tempVal.textContent = tempSlider.value; });

    exportChatBtn.addEventListener('click', exportActiveChat);
    toggleArtifactBtn.addEventListener('click', () => sidePanel.classList.toggle('hidden'));
    closeSidePanelBtn.addEventListener('click', () => sidePanel.classList.add('hidden'));

    document.querySelectorAll('.side-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchSideTab(btn.dataset.tab));
    });

    closeLightboxBtn.addEventListener('click', () => lightboxModal.classList.add('hidden'));
    lightboxModal.querySelector('.modal-backdrop').addEventListener('click', () => lightboxModal.classList.add('hidden'));

    // Quick cards on welcome screen
    document.querySelectorAll('.quick-card').forEach((card) => {
      card.addEventListener('click', () => {
        promptInput.value = card.dataset.prompt || '';
        autoResizeTextarea();
        promptInput.focus();
      });
    });

    // Prompt input & keyboard shortcuts
    promptInput.addEventListener('input', autoResizeTextarea);
    promptInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
      }
    });

    sendBtn.addEventListener('click', () => sendMessage());
    stopBtn.addEventListener('click', () => {
      if (abortController) abortController.abort();
    });

    // File pickers
    attachFilesBtn.addEventListener('click', () => fileInputAny.click());
    attachImagesBtn.addEventListener('click', () => fileInputImages.click());
    attachFolderBtn.addEventListener('click', () => fileInputFolder.click());

    fileInputAny.addEventListener('change', (e) => {
      handleFilesAdded(e.target.files);
      e.target.value = '';
    });
    fileInputImages.addEventListener('change', (e) => {
      handleFilesAdded(e.target.files);
      e.target.value = '';
    });
    fileInputFolder.addEventListener('change', (e) => {
      handleFilesAdded(e.target.files);
      e.target.value = '';
    });

    clearAttachmentsBtn.addEventListener('click', () => {
      queuedAttachments = [];
      renderAttachmentStrip();
    });

    // Clipboard Paste (Unlimited Images & Files!)
    document.addEventListener('paste', (e) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const pastedFiles = [];
      for (const item of items) {
        if (item.kind === 'file') {
          const f = item.getAsFile();
          if (f) pastedFiles.push(f);
        }
      }
      if (pastedFiles.length > 0) {
        e.preventDefault();
        handleFilesAdded(pastedFiles);
      }
    });

    // Full-window Drag & Drop
    let dragCounter = 0;
    window.addEventListener('dragenter', (e) => {
      e.preventDefault();
      dragCounter++;
      dropOverlay.classList.remove('hidden');
    });
    window.addEventListener('dragleave', (e) => {
      e.preventDefault();
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) dropOverlay.classList.add('hidden');
    });
    window.addEventListener('dragover', (e) => {
      e.preventDefault();
    });
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      dragCounter = 0;
      dropOverlay.classList.add('hidden');
      if (e.dataTransfer?.files?.length) {
        handleFilesAdded(e.dataTransfer.files);
      }
    });
  }

  // ---------- Bootstrap ----------
  async function init() {
    applyTheme(localStorage.getItem(THEME_KEY) || 'light');
    bindEvents();
    populateModels();

    try {
      chats = await window.NexusDB.getAllChats();
      if (chats.length > 0) {
        activeChatId = chats[0].id;
      }
    } catch (err) {
      console.error('IndexedDB load error:', err);
    }

    renderChatHistory();
    renderMessages();
  }

  init();
})();
