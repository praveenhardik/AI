/**
 * Node.js + Express Backend for IPD_AI
 * - Serves the static web application
 * - Proxies /api/ollama/* directly to local Ollama (CORS-free, zero API key needed)
 * - Provides a streaming /api/proxy endpoint for Gemini, OpenAI, Claude, or custom endpoints
 */
require('dotenv').config();
const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 8080;
const OLLAMA_HOST = process.env.OLLAMA_HOST || 'http://127.0.0.1:11434';

app.use(express.json({ limit: '150mb' }));
app.use(express.static(path.join(__dirname)));

// Direct CORS-free proxy for local Ollama (no API key required)
app.all('/api/ollama/*', async (req, res) => {
  try {
    const subPath = req.params[0] || '';
    const targetUrl = `${OLLAMA_HOST}/${subPath}`;
    const fetchOpts = {
      method: req.method,
      headers: { 'Content-Type': 'application/json' }
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      fetchOpts.body = JSON.stringify(req.body);
    }

    const upstream = await fetch(targetUrl, fetchOpts);
    res.status(upstream.status);
    const contentType = upstream.headers.get('content-type');
    if (contentType) res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('X-Accel-Buffering', 'no');
    if (res.socket) res.socket.setNoDelay(true);
    res.flushHeaders();

    if (!upstream.body) return res.end();
    const reader = upstream.body.getReader();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      res.write(Buffer.from(value));
    }
    res.end();
  } catch (err) {
    console.error('Ollama proxy error:', err.message);
    if (!res.headersSent) {
      res.status(502).json({
        error: `Could not reach local Ollama at ${OLLAMA_HOST}. Make sure Ollama is running. (${err.message})`
      });
    } else {
      res.end();
    }
  }
});

// General streaming proxy for cloud providers
app.post('/api/proxy', async (req, res) => {
  try {
    const { targetUrl, method = 'POST', headers = {}, body } = req.body;
    if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
      return res.status(400).json({ error: 'Invalid targetUrl' });
    }

    const forwardHeaders = { ...headers };
    delete forwardHeaders['host'];
    delete forwardHeaders['content-length'];

    if (targetUrl.includes('api.openai.com') && !forwardHeaders['Authorization'] && process.env.OPENAI_API_KEY) {
      forwardHeaders['Authorization'] = `Bearer ${process.env.OPENAI_API_KEY}`;
    }
    if (targetUrl.includes('api.anthropic.com') && !forwardHeaders['x-api-key'] && process.env.ANTHROPIC_API_KEY) {
      forwardHeaders['x-api-key'] = process.env.ANTHROPIC_API_KEY;
    }

    let finalUrl = targetUrl;
    if (targetUrl.includes('generativelanguage.googleapis.com') && process.env.GEMINI_API_KEY) {
      const u = new URL(targetUrl);
      if (!u.searchParams.get('key')) {
        u.searchParams.set('key', process.env.GEMINI_API_KEY);
        finalUrl = u.toString();
      }
    }

    const upstream = await fetch(finalUrl, {
      method,
      headers: forwardHeaders,
      body: typeof body === 'string' ? body : JSON.stringify(body)
    });

    res.status(upstream.status);
    const contentType = upstream.headers.get('content-type');
    if (contentType) res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'no-cache');

    if (!upstream.body) return res.end();

    const reader = upstream.body.getReader();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      res.write(Buffer.from(value));
    }
    res.end();
  } catch (err) {
    console.error('Proxy error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: err.message });
    } else {
      res.end();
    }
  }
});

async function prewarmLocalOllama() {
  try {
    const tagsResp = await fetch(`${OLLAMA_HOST}/api/tags`);
    if (!tagsResp.ok) return;
    const data = await tagsResp.json();
    const models = Array.isArray(data.models) ? [...data.models] : [];
    if (!models.length) return;
    models.sort((a, b) => (a.size || 0) - (b.size || 0));
    const fastestModel = models[0].name || models[0].model;
    await fetch(`${OLLAMA_HOST}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: fastestModel,
        keep_alive: -1,
        options: { num_ctx: 4096 }
      })
    });
    console.log(`Pre-warmed local Ollama model: ${fastestModel}`);
  } catch (err) {
    console.warn('Ollama pre-warm skipped:', err.message);
  }
}

// Open the app in the system browser (not VS Code's terminal/Ports preview).
// Set NO_BROWSER=1 in .env to turn this off.
function openInDefaultBrowser(url) {
  if (process.env.NO_BROWSER === '1') return;
  const { spawn } = require('child_process');
  let cmd, args;
  if (process.platform === 'win32') {
    cmd = 'cmd';
    args = ['/c', 'start', '""', url];
  } else if (process.platform === 'darwin') {
    cmd = 'open';
    args = [url];
  } else {
    cmd = 'xdg-open';
    args = [url];
  }
  try {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => {});
    child.unref();
  } catch (err) {
    console.warn('Could not open browser automatically:', err.message);
  }
}

function startServer(port, retriesRemaining = 10) {
  const server = app.listen(port);
  server.once('listening', () => {
    const activePort = server.address().port;
    const url = `http://localhost:${activePort}`;
    console.log(`IPD_AI server running at ${url}`);
    openInDefaultBrowser(url);
    prewarmLocalOllama();
  });
  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE' && retriesRemaining > 0) {
      const nextPort = Number(port) + 1;
      console.warn(`Port ${port} is already in use; trying ${nextPort}.`);
      startServer(nextPort, retriesRemaining - 1);
      return;
    }

    console.error(`Could not start IPD_AI on port ${port}:`, err.message);
    process.exitCode = 1;
  });
}

startServer(PORT);
