/**
 * Local AI (Ollama) Multimodal & Streaming Client
 * Runs 100% locally with zero API keys required.
 */
(function (global) {
  const DEFAULT_NUM_CTX = 4096;

  const PROVIDERS = {
    ollama: {
      label: 'Local AI',
      models: [
        { id: 'gemma3:1b', name: 'Gemma 3 1B (Ultra Fast)' },
        { id: 'gemma3:4b', name: 'Gemma 3 4B (Vision • Images)' }
      ]
    }
  };

  const PERSONAS = {
    default:
      'You are a thoughtful, knowledgeable and genuinely helpful assistant. Lead with the direct answer, then add the context and nuance that make it useful.',
    coder:
      'You are an expert software engineer. Give correct, working code first, then a short explanation of how it works and anything the user should watch out for.',
    analyst:
      'You are a careful document and data analyst. Summarize the attached files accurately, using short bullets or a table when that makes the findings easier to scan.',
    vision:
      'You are a careful vision and OCR specialist. Describe or transcribe the attached images accurately, and say so when something is unreadable.',
    concise:
      'Answer directly in 1 short sentence.'
  };

  // Response style modelled on how Claude writes: warm, direct, and no unnecessary formatting.
  const CLAUDE_STYLE = [
    'Write the way Claude does: warm, direct, clear and intelligent.',
    '- Start with the answer itself. Never open with filler like "Great question", "Certainly" or "Sure!", and never close with a generic offer like "Let me know if you need anything else".',
    '- Match the length to the question: a sentence or two for simple or casual questions, fuller and well-organized answers for complex ones.',
    '- Prefer natural prose in short paragraphs. Use Markdown only where it helps: numbered or bulleted lists for steps and parallel items, a table for comparisons, headings only in long structured answers. Do not bold random phrases, do not use emojis unless the user does, and do not turn every answer into a list.',
    '- Put all code in fenced code blocks with the language name, with a brief explanation before or after.',
    '- For math and logic, work step by step and write formulas in LaTeX ($...$).',
    '- Be honest. If you are unsure or do not know, say so plainly rather than guessing, and never invent facts, sources, links or quotes.',
    '- Be kind and respectful without being preachy, and reply in the same language the user writes in.'
  ].join('\n');

  let cachedOllamaBase = null;
  let installedModelsCache = [];
  const warmedModels = new Set();

  function formatModelLabel(m) {
    const name = m.name || m.model;
    const isVision =
      (Array.isArray(m.capabilities) && m.capabilities.includes('vision')) ||
      /vision|llava|minicpm|qwen.*vl|gemma3:(4b|12b|27b)/i.test(name);
    const paramSize = m.details?.parameter_size || '';
    const tags = [];
    if (/1b|0\.5b|0\.8b|1\.5b/i.test(name + ' ' + paramSize)) tags.push('Fast');
    if (isVision) tags.push('Vision');
    tags.push('Local');
    return `${name} (${tags.join(' • ')})`;
  }

  function isVisionModel(modelName) {
    const entry = installedModelsCache.find((m) => m.id === modelName);
    if (entry) return entry.isVision;
    return /vision|llava|minicpm|qwen.*vl|gemma3:(4b|12b|27b)/i.test(modelName || '');
  }

  function pickVisionFallback(preferredModel) {
    if (isVisionModel(preferredModel)) return preferredModel;
    const visionEntry = installedModelsCache.find((m) => m.isVision);
    if (visionEntry) return visionEntry.id;
    return 'gemma3:4b';
  }

  async function resolveOllamaBase() {
    if (cachedOllamaBase) return cachedOllamaBase;
    const candidates = ['/api/ollama', 'http://127.0.0.1:11434'];
    for (const base of candidates) {
      try {
        const resp = await fetch(`${base}/api/tags`);
        if (resp.ok) {
          cachedOllamaBase = base;
          return base;
        }
      } catch (_) {}
    }
    return 'http://127.0.0.1:11434';
  }

  async function fetchOllamaModels() {
    const candidates = cachedOllamaBase
      ? [cachedOllamaBase, '/api/ollama', 'http://127.0.0.1:11434']
      : ['/api/ollama', 'http://127.0.0.1:11434'];
    const tried = new Set();

    for (const base of candidates) {
      if (tried.has(base)) continue;
      tried.add(base);
      try {
        const resp = await fetch(`${base}/api/tags`);
        if (resp.ok) {
          cachedOllamaBase = base;
          const data = await resp.json();
          if (Array.isArray(data.models) && data.models.length > 0) {
            const list = data.models.map((m) => {
              const id = m.name || m.model;
              const isVision =
                (Array.isArray(m.capabilities) && m.capabilities.includes('vision')) ||
                /vision|llava|minicpm|qwen.*vl|gemma3:(4b|12b|27b)/i.test(id);
              return {
                id,
                name: formatModelLabel(m),
                size: m.size || 0,
                isVision
              };
            });
            // Put fastest (smallest) model first so default text chat is sub-2s
            list.sort((a, b) => (a.size || 0) - (b.size || 0));
            installedModelsCache = list;
            return list;
          }
        }
      } catch (_) {}
    }
    return null;
  }

  async function warmOllamaModel(model) {
    if (!model || warmedModels.has(model)) return;
    warmedModels.add(model);
    try {
      const base = await resolveOllamaBase();
      await fetch(`${base}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          keep_alive: -1,
          options: { num_ctx: DEFAULT_NUM_CTX }
        })
      });
    } catch (_) {
      warmedModels.delete(model);
    }
  }

  function buildDocumentContextText(attachments, maxChars = 250000) {
    const docs = (attachments || []).filter((a) => a.kind !== 'image' && a.extractedText);
    if (!docs.length) return '';

    let total = 0;
    const parts = [];
    for (const doc of docs) {
      const header = `\n===== ATTACHED FILE: ${doc.name} (${doc.summary || doc.ext}) =====\n`;
      let body = doc.extractedText || '';
      const remaining = maxChars - total;
      if (remaining <= 500) {
        parts.push(`${header}[Omitted due to max character budget (${maxChars.toLocaleString()} chars).]`);
        continue;
      }
      if (body.length > remaining) {
        body = body.slice(0, remaining) + `\n... [Truncated at ${remaining.toLocaleString()} chars]`;
      }
      total += body.length;
      parts.push(header + body);
    }
    return parts.join('\n');
  }

  function buildSystemPrompt(personaKey, customGlobalPrompt, speedMode = 'balanced') {
    const base = PERSONAS[personaKey] || PERSONAS.default;
    const extra = customGlobalPrompt && customGlobalPrompt.trim() ? customGlobalPrompt.trim() : '';
    const accuracyInstruction =
      'Prioritize factual accuracy and state uncertainty when needed. Answer directly without asking unnecessary follow-up questions.';
    const parts = [base, CLAUDE_STYLE];
    if (speedMode === 'detailed') {
      parts.push('Give a thorough, well-structured answer, using Markdown where it genuinely helps.');
    }
    parts.push(extra, accuracyInstruction);
    return parts.filter(Boolean).join('\n\n');
  }

  function trimRecentMessages(messages, hasLatestFiles) {
    // Keep prompt evaluation fast (<1s TTFT) on local CPU by sending recent turns
    const maxHistory = hasLatestFiles ? 4 : 6;
    return messages.slice(-maxHistory);
  }

  async function streamOllama({ messages, model, settings, persona, signal, onChunk }) {
    const speedMode = settings.speedMode || 'balanced';
    const maxChars = Number(settings.maxChars) || 250000;
    const temperature = Number(settings.temperature ?? 0);
    const systemPrompt = buildSystemPrompt(persona, settings.systemPrompt, speedMode);

    const hasImages = messages.some((m) =>
      (m.attachments || []).some((a) => a.kind === 'image' && a.base64 && a.mimeType !== 'image/svg+xml')
    );
    const latestMsg = messages[messages.length - 1];
    const hasLatestDocs = Boolean(
      latestMsg && (latestMsg.attachments || []).some((a) => a.kind !== 'image' && a.extractedText)
    );

    const targetModel = hasImages
      ? pickVisionFallback(model)
      : (model || installedModelsCache[0]?.id || 'gemma3:1b');

    const recentMessages = trimRecentMessages(messages, hasImages || hasLatestDocs);
    const apiMessages = [{ role: 'system', content: systemPrompt }];

    for (const msg of recentMessages) {
      if (msg.role === 'user') {
        const images = (msg.attachments || []).filter(
          (a) => a.kind === 'image' && a.base64 && a.mimeType !== 'image/svg+xml'
        );
        const docText = buildDocumentContextText(msg.attachments, maxChars);
        const combinedText = [msg.content || '', docText].filter(Boolean).join('\n\n');
        const entry = {
          role: 'user',
          content: combinedText || 'Please analyze the attached images/files.'
        };
        if (images.length > 0) {
          entry.images = images.map((img) => img.base64);
        }
        apiMessages.push(entry);
      } else {
        apiMessages.push({ role: 'assistant', content: msg.content || '' });
      }
    }

    const options = {
      temperature,
      seed: 42,
      num_ctx: DEFAULT_NUM_CTX
    };
    if (speedMode === 'fast') {
      options.num_predict = hasImages || hasLatestDocs ? 320 : 55;
    } else if (speedMode === 'balanced') {
      options.num_predict = 1024;
    }

    const bodyJson = JSON.stringify({
      model: targetModel,
      messages: apiMessages,
      stream: true,
      keep_alive: -1,
      options
    });

    const base = await resolveOllamaBase();
    let resp = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: bodyJson,
      signal
    });

    if ((resp.status === 404 || resp.status === 405) && base !== 'http://127.0.0.1:11434') {
      cachedOllamaBase = 'http://127.0.0.1:11434';
      resp = await fetch('http://127.0.0.1:11434/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: bodyJson,
        signal
      });
    }

    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`Local AI error (${resp.status}): ${errText}`);
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let fullText = '';
    let fullThinking = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      let updated = false;
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const json = JSON.parse(trimmed);
          if (json.message?.thinking) {
            fullThinking += json.message.thinking;
            updated = true;
          }
          if (json.message?.content) {
            fullText += json.message.content;
            updated = true;
          }
        } catch (_) {}
      }
      if (updated) {
        onChunk({ text: fullText, thinking: fullThinking, modelUsed: targetModel });
      }
    }

    if (buffer.trim()) {
      try {
        const json = JSON.parse(buffer.trim());
        if (json.message?.thinking) fullThinking += json.message.thinking;
        if (json.message?.content) fullText += json.message.content;
        onChunk({ text: fullText, thinking: fullThinking, modelUsed: targetModel });
      } catch (_) {}
    }

    return { text: fullText, thinking: fullThinking, modelUsed: targetModel };
  }

  async function streamChat({ model, messages, settings, persona, signal, onChunk }) {
    return streamOllama({
      messages,
      model,
      settings,
      persona,
      signal,
      onChunk
    });
  }

  global.NexusAIProviders = {
    PROVIDERS,
    fetchOllamaModels,
    warmOllamaModel,
    streamChat
  };
})(window);
