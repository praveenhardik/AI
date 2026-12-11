# IPD_AI — Full Multimodal AI Website

A complete, ChatGPT / Gemini / Claude-grade AI web application supporting **unlimited image uploads** and full parsing of **ZIP, PDF, DOCX, PPTX, XLSX, CSV, JSON, and source code files**.

## Features

- **Unlimited Image Uploads**: Drag & drop, paste (`Ctrl+V`), multi-select, or upload entire folders of PNG, JPG, WebP, GIF, BMP, and SVG files. Includes optional **Smart Image Optimization** (auto-resizes ultra-large photos while preserving readability) and a full-resolution Lightbox viewer.
- **Full Document & Archive Intelligence** (`fileParser.js`):
  - **ZIP Archives (`.zip`)**: Builds a clean directory tree and extracts source code, nested documents (`.pdf`, `.docx`, `.pptx`, `.xlsx`), and images automatically while skipping `node_modules/` and `.git/`.
  - **PDF (`.pdf`)**: Extracts text page-by-page via `pdf.js`, passes native PDF bytes to Gemini/Claude when supported, and automatically rasterizes scanned PDF pages to images for Vision OCR.
  - **Word (`.docx`)**: Extracts structured text via `mammoth.js` with an OpenXML fallback.
  - **PowerPoint (`.pptx`)**: Extracts slides in order alongside speaker notes.
  - **Spreadsheets (`.xlsx`, `.xls`, `.csv`, `.tsv`)**: Converts sheets into structured CSV tables via SheetJS.
  - **All Code & Text Files**: Supports Python, JavaScript/TypeScript, Kotlin, Java, C/C++, Go, Rust, SQL, JSON, YAML, XML, HTML, CSS, Markdown, and more.
- **Local Streaming AI (`aiProviders.js`)**:
  - **100% Local AI via Ollama**: Zero API keys required. Auto-discovers installed Ollama models, pre-warms the fastest model (`gemma3:1b`) in RAM for sub-1s first-token start and sub-2s replies, automatically routes image prompts to a local vision model (`gemma3:4b`), and uses temperature 0 plus a fixed seed for more repeatable answers.
  - **Claude-inspired response style**: Defaults to balanced, polished answers with useful structure and nuance.
- **Search back / forward**: the ← → buttons beside the sidebar search step back and forward through your earlier searches. They are greyed out when there is nothing in that direction.
- **Browser-friendly links**: External Markdown links in AI responses open in a new tab.
- **ChatGPT / Claude-Quality Output** (`markdownRenderer.js`):
  - Real-time token streaming with Stop/Regenerate/Edit
  - Syntax-highlighted code blocks with **Copy** and **Live HTML/SVG Artifact Preview**
  - LaTeX Math (`KaTeX`) & collapsible `<think>` reasoning blocks
  - Persistent IndexedDB storage (`db.js`) for unlimited images & chat history + Markdown export

## Claude-style output

Every answer is shown the way Claude presents it, and the local model is prompted to write that way too:

- **Look** (`claude-theme.css`, loaded after `styles.css`): warm Claude palette in light and dark mode (light is the default for new visitors), serif answer text, soft right-aligned user bubbles, rounded tables and code blocks, a quiet collapsible "Thinking" block, and a spark mark that animates while an answer streams.
- **Writing style** (`CLAUDE_STYLE` in `aiProviders.js`): direct answers, no filler openers, prose first, Markdown only when it helps, honest about uncertainty. Edit that block to tune the tone.
- **Answer length**: Balanced mode now allows up to 1024 tokens (was 384) so replies are not cut off mid-sentence.
- To go back to the old look, delete `claude-theme.css` and its `<link>` in `index.html`.

The writing quality still depends on the Ollama model you pick (`gemma3:4b` follows the style better than `gemma3:1b`).

## Quick Start

### Option 1: Zero-Dependency Windows Launcher (Recommended right now)
Double-click **`start.bat`** (or run `powershell -ExecutionPolicy Bypass -File .\start-server.ps1`), then open **http://localhost:8080**.

### Option 2: Node.js Backend (Optional CORS Proxy & `.env` Keys)
```bash
npm install
cp .env.example .env
npm start
```
Then open the URL printed by the server (normally **http://localhost:8080**; it tries the next port automatically if 8080 is already in use) and optionally enable **Route requests through local Node.js backend proxy** in Settings.

### Option 3: Open Directly
You can also open `index.html` directly in Chrome, Edge, or Firefox (note: local `http://localhost:8080` is recommended for full PDF worker and IndexedDB support).
