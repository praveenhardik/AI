/**
 * Comprehensive Client-Side File Ingestion & Extraction Engine
 * Supports:
 * - Unlimited Images (PNG, JPG, JPEG, WebP, GIF, BMP, SVG) with optional smart optimization
 * - ZIP Archives (recursive directory tree + nested file extraction including nested docs & images)
 * - PDF Documents (page-by-page text via pdf.js + scanned PDF rasterization fallback for Vision AI)
 * - Word Documents (.docx via mammoth.js + OpenXML fallback)
 * - PowerPoint Presentations (.pptx slides in order + speaker notes + tables)
 * - Excel / Spreadsheets (.xlsx, .xls, .csv, .tsv via SheetJS)
 * - All Source Code, JSON, XML, YAML, Markdown, Logs & Plain Text
 */
(function (global) {
  // Configure PDF.js worker if loaded
  if (global.pdfjsLib && global.pdfjsLib.GlobalWorkerOptions) {
    global.pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
  }

  const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif', 'ico', 'tiff']);
  const TEXT_EXTS = new Set([
    'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'jsonl', 'xml', 'yaml', 'yml', 'toml', 'ini',
    'env', 'log', 'sql', 'sh', 'bash', 'ps1', 'bat', 'cmd', 'html', 'htm', 'css', 'scss', 'sass',
    'less', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'py', 'java', 'kt', 'kts', 'gradle', 'groovy',
    'c', 'h', 'cpp', 'hpp', 'cc', 'cs', 'go', 'rs', 'rb', 'php', 'swift', 'dart', 'r', 'lua',
    'pl', 'ex', 'exs', 'erl', 'hs', 'scala', 'clj', 'vue', 'svelte', 'astro', 'dockerfile',
    'gitignore', 'gitattributes', 'properties', 'conf', 'cfg', 'tex', 'bib', 'rtf'
  ]);

  const IGNORED_ZIP_PATTERNS = [
    /^__MACOSX\//i,
    /(^|\/)\.DS_Store$/i,
    /(^|\/)\.git\//i,
    /(^|\/)node_modules\//i,
    /(^|\/)\.venv\//i,
    /(^|\/)__pycache__\//i,
    /(^|\/)build\/intermediates\//i,
    /(^|\/)\.gradle\//i
  ];

  function getExt(filename = '') {
    const base = filename.split('/').pop().split('\\').pop();
    if (!base.includes('.')) return base.toLowerCase();
    return base.split('.').pop().toLowerCase();
  }

  function formatBytes(bytes) {
    if (!bytes && bytes !== 0) return '';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function readAsDataURL(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }

  function readAsArrayBuffer(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(blob);
    });
  }

  function readAsText(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsText(blob);
    });
  }

  async function processImageBlob(blob, name, mimeType, optimize = true) {
    const rawDataUrl = await readAsDataURL(blob);
    const actualMime = mimeType || blob.type || 'image/png';

    // Keep GIF animations and SVGs intact
    if (!optimize || actualMime === 'image/gif' || actualMime === 'image/svg+xml') {
      return {
        dataUrl: rawDataUrl,
        mimeType: actualMime,
        base64: rawDataUrl.split(',')[1],
        width: null,
        height: null
      };
    }

    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const MAX_DIM = 2048;
        let { width, height } = img;
        let needsResize = width > MAX_DIM || height > MAX_DIM;

        if (!needsResize && blob.size < 900 * 1024) {
          resolve({
            dataUrl: rawDataUrl,
            mimeType: actualMime,
            base64: rawDataUrl.split(',')[1],
            width,
            height
          });
          return;
        }

        if (needsResize) {
          const ratio = Math.min(MAX_DIM / width, MAX_DIM / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        const outMime = actualMime === 'image/png' && blob.size < 1.5 * 1024 * 1024 ? 'image/png' : 'image/jpeg';
        const outUrl = canvas.toDataURL(outMime, 0.88);
        resolve({
          dataUrl: outUrl,
          mimeType: outMime,
          base64: outUrl.split(',')[1],
          width,
          height
        });
      };
      img.onerror = () => {
        resolve({
          dataUrl: rawDataUrl,
          mimeType: actualMime,
          base64: rawDataUrl.split(',')[1],
          width: null,
          height: null
        });
      };
      img.src = rawDataUrl;
    });
  }

  async function extractPdf(arrayBuffer, filename) {
    if (!global.pdfjsLib) {
      return {
        text: '[PDF parser library failed to load. Check internet connection or attach via Gemini/Claude native PDF mode.]',
        summary: 'PDF (parser unavailable)',
        pageImages: []
      };
    }

    const pdf = await global.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const numPages = pdf.numPages;
    const pagesText = [];
    let totalChars = 0;

    for (let i = 1; i <= numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      const strings = content.items.map((item) => item.str);
      const pageText = strings.join(' ').replace(/\s+/g, ' ').trim();
      totalChars += pageText.length;
      pagesText.push(`--- Page ${i} / ${numPages} ---\n${pageText || '(No selectable text on this page)'}`);
    }

    // If PDF appears to be scanned (very little selectable text), render up to first 8 pages to PNG for Vision AI!
    const pageImages = [];
    if (totalChars < numPages * 40) {
      const maxRender = Math.min(numPages, 8);
      for (let i = 1; i <= maxRender; i++) {
        const page = await pdf.getPage(i);
        const viewport = page.getViewport({ scale: 1.5 });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        pageImages.push({
          name: `${filename} (Page ${i})`,
          dataUrl,
          base64: dataUrl.split(',')[1],
          mimeType: 'image/jpeg'
        });
      }
    }

    return {
      text: pagesText.join('\n\n'),
      summary: `${numPages} page${numPages === 1 ? '' : 's'}${pageImages.length ? ` • ${pageImages.length} rendered for Vision OCR` : ''}`,
      pageImages
    };
  }

  function extractXmlTextNodes(xmlString) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlString, 'application/xml');
    const paragraphs = [];
    // Support Word <w:p> and PowerPoint <a:p>
    const pNodes = doc.querySelectorAll('p, w\\:p, a\\:p');
    if (pNodes.length > 0) {
      pNodes.forEach((p) => {
        const txt = Array.from(p.querySelectorAll('t, w\\:t, a\\:t'))
          .map((t) => t.textContent)
          .join('');
        if (txt.trim()) paragraphs.push(txt.trim());
      });
    } else {
      const text = doc.documentElement ? doc.documentElement.textContent : '';
      if (text && text.trim()) paragraphs.push(text.trim());
    }
    return paragraphs.join('\n');
  }

  async function extractDocx(arrayBuffer) {
    // Primary: mammoth.js
    if (global.mammoth) {
      try {
        const result = await global.mammoth.extractRawText({ arrayBuffer });
        const text = (result.value || '').trim();
        if (text) {
          const words = text.split(/\s+/).filter(Boolean).length;
          return { text, summary: `${words.toLocaleString()} words` };
        }
      } catch (e) {
        console.warn('Mammoth fallback to JSZip XML:', e);
      }
    }

    // Fallback: JSZip OpenXML extraction
    if (global.JSZip) {
      const zip = await global.JSZip.loadAsync(arrayBuffer);
      const parts = [];
      const docXml = zip.file('word/document.xml');
      if (docXml) {
        parts.push(extractXmlTextNodes(await docXml.async('string')));
      }
      const text = parts.join('\n\n').trim();
      const words = text ? text.split(/\s+/).filter(Boolean).length : 0;
      return { text: text || '(Empty DOCX document)', summary: `${words.toLocaleString()} words` };
    }

    return { text: '[DOCX parser unavailable]', summary: 'DOCX' };
  }

  async function extractPptx(arrayBuffer) {
    if (!global.JSZip) {
      return { text: '[JSZip unavailable for PPTX parsing]', summary: 'PPTX' };
    }

    const zip = await global.JSZip.loadAsync(arrayBuffer);
    const slideFiles = Object.keys(zip.files)
      .filter((p) => /^ppt\/slides\/slide\d+\.xml$/i.test(p))
      .sort((a, b) => {
        const numA = parseInt(a.match(/slide(\d+)\.xml/i)[1], 10);
        const numB = parseInt(b.match(/slide(\d+)\.xml/i)[1], 10);
        return numA - numB;
      });

    const slidesOutput = [];
    for (const slidePath of slideFiles) {
      const slideNum = slidePath.match(/slide(\d+)\.xml/i)[1];
      const slideXml = await zip.file(slidePath).async('string');
      const slideText = extractXmlTextNodes(slideXml);

      // Check speaker notes
      const notesPath = `ppt/notesSlides/notesSlide${slideNum}.xml`;
      let notesText = '';
      if (zip.file(notesPath)) {
        const notesXml = await zip.file(notesPath).async('string');
        notesText = extractXmlTextNodes(notesXml);
      }

      let block = `## Slide ${slideNum}\n${slideText || '(No text on slide)'}`;
      if (notesText) {
        block += `\n\n[Speaker Notes]:\n${notesText}`;
      }
      slidesOutput.push(block);
    }

    return {
      text: slidesOutput.join('\n\n---\n\n') || '(No slides found in PPTX)',
      summary: `${slideFiles.length} slide${slideFiles.length === 1 ? '' : 's'}`
    };
  }

  async function extractSpreadsheet(arrayBuffer, ext) {
    if (!global.XLSX) {
      return { text: '[SheetJS library unavailable]', summary: ext.toUpperCase() };
    }
    const workbook = global.XLSX.read(arrayBuffer, { type: 'array' });
    const sections = [];
    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      const csv = global.XLSX.utils.sheet_to_csv(sheet, { blankrows: false });
      sections.push(`### Sheet: ${sheetName}\n\`\`\`csv\n${csv.trim()}\n\`\`\``);
    }
    return {
      text: sections.join('\n\n') || '(Empty workbook)',
      summary: `${workbook.SheetNames.length} sheet${workbook.SheetNames.length === 1 ? '' : 's'}`
    };
  }

  async function extractZip(arrayBuffer, zipName, optimizeImages) {
    if (!global.JSZip) {
      return { text: '[JSZip unavailable]', summary: 'ZIP', nestedImages: [] };
    }
    const zip = await global.JSZip.loadAsync(arrayBuffer);
    const entries = Object.values(zip.files).filter((entry) => {
      if (entry.dir) return false;
      return !IGNORED_ZIP_PATTERNS.some((re) => re.test(entry.name));
    });

    entries.sort((a, b) => a.name.localeCompare(b.name));

    const treeLines = entries.map((e) => `- ${e.name}`);
    const extractedSections = [];
    const nestedImages = [];
    const MAX_FILES_CONTENT = 80;
    let processedCount = 0;

    for (const entry of entries) {
      if (processedCount >= MAX_FILES_CONTENT) {
        extractedSections.push(`... (${entries.length - MAX_FILES_CONTENT} additional files omitted from full dump; listed in file tree above)`);
        break;
      }

      const ext = getExt(entry.name);
      try {
        if (IMAGE_EXTS.has(ext) && nestedImages.length < 15) {
          const blob = await entry.async('blob');
          const mime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
          const imgInfo = await processImageBlob(blob, entry.name, mime, optimizeImages);
          nestedImages.push({
            name: `${zipName}/${entry.name}`,
            ...imgInfo
          });
          extractedSections.push(`#### ${entry.name}\n[Image attached for visual inspection]`);
          processedCount++;
        } else if (ext === 'pdf') {
          const buf = await entry.async('arraybuffer');
          const res = await extractPdf(buf, entry.name);
          extractedSections.push(`#### ${entry.name} (${res.summary})\n${res.text}`);
          processedCount++;
        } else if (ext === 'docx') {
          const buf = await entry.async('arraybuffer');
          const res = await extractDocx(buf);
          extractedSections.push(`#### ${entry.name} (${res.summary})\n${res.text}`);
          processedCount++;
        } else if (ext === 'pptx') {
          const buf = await entry.async('arraybuffer');
          const res = await extractPptx(buf);
          extractedSections.push(`#### ${entry.name} (${res.summary})\n${res.text}`);
          processedCount++;
        } else if (ext === 'xlsx' || ext === 'xls') {
          const buf = await entry.async('arraybuffer');
          const res = await extractSpreadsheet(buf, ext);
          extractedSections.push(`#### ${entry.name} (${res.summary})\n${res.text}`);
          processedCount++;
        } else if (TEXT_EXTS.has(ext) || entry._data?.uncompressedSize < 250000) {
          const raw = await entry.async('string');
          // Quick binary check (null bytes)
          if (!/\x00/.test(raw.slice(0, 1000))) {
            const lang = ext || 'text';
            extractedSections.push(`#### ${entry.name}\n\`\`\`${lang}\n${raw}\n\`\`\``);
            processedCount++;
          }
        }
      } catch (err) {
        extractedSections.push(`#### ${entry.name}\n[Error reading file: ${err.message}]`);
      }
    }

    const fullText =
      `### Archive File Tree (${entries.length} files)\n${treeLines.join('\n')}\n\n` +
      `### Extracted Contents\n${extractedSections.join('\n\n')}`;

    return {
      text: fullText,
      summary: `${entries.length} file${entries.length === 1 ? '' : 's'}`,
      nestedImages
    };
  }

  /**
   * Parse any File object (with optional webkitRelativePath for folder uploads)
   * Returns an array of Attachment objects (usually 1, or more if a PDF/ZIP yields extra images)
   */
  async function parseFile(file, options = {}) {
    const optimizeImages = options.optimizeImages !== false;
    const displayName = file.webkitRelativePath || file.name;
    const ext = getExt(displayName);
    const id = 'att_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);

    // 1. SVG: treat as both readable XML text AND previewable image!
    if (ext === 'svg' || file.type === 'image/svg+xml') {
      const svgText = await readAsText(file);
      const dataUrl = await readAsDataURL(file);
      return [{
        id,
        name: displayName,
        kind: 'image',
        ext: 'svg',
        size: file.size,
        sizeLabel: formatBytes(file.size),
        mimeType: 'image/svg+xml',
        dataUrl,
        base64: dataUrl.split(',')[1],
        extractedText: svgText,
        summary: `SVG • ${formatBytes(file.size)}`
      }];
    }

    // 2. Standard Images (Unlimited!)
    if ((file.type && file.type.startsWith('image/')) || IMAGE_EXTS.has(ext)) {
      const imgInfo = await processImageBlob(file, displayName, file.type, optimizeImages);
      return [{
        id,
        name: displayName,
        kind: 'image',
        ext: ext || 'img',
        size: file.size,
        sizeLabel: formatBytes(file.size),
        mimeType: imgInfo.mimeType,
        dataUrl: imgInfo.dataUrl,
        base64: imgInfo.base64,
        width: imgInfo.width,
        height: imgInfo.height,
        summary: imgInfo.width ? `${imgInfo.width}×${imgInfo.height} • ${formatBytes(file.size)}` : formatBytes(file.size)
      }];
    }

    // 3. ZIP Archive
    if (ext === 'zip') {
      const buf = await readAsArrayBuffer(file);
      const zipRes = await extractZip(buf, displayName, optimizeImages);
      const results = [{
        id,
        name: displayName,
        kind: 'document',
        ext: 'zip',
        size: file.size,
        sizeLabel: formatBytes(file.size),
        extractedText: zipRes.text,
        summary: `ZIP • ${zipRes.summary}`
      }];
      for (const img of zipRes.nestedImages) {
        results.push({
          id: id + '_img_' + Math.random().toString(36).slice(2, 6),
          name: img.name,
          kind: 'image',
          ext: 'img',
          size: 0,
          sizeLabel: 'From ZIP',
          mimeType: img.mimeType,
          dataUrl: img.dataUrl,
          base64: img.base64,
          summary: 'Extracted from ZIP'
        });
      }
      return results;
    }

    // 4. PDF Document (also keep raw base64 for Gemini/Claude native PDF, plus extracted text & scanned page images)
    if (ext === 'pdf' || file.type === 'application/pdf') {
      const buf = await readAsArrayBuffer(file);
      const dataUrl = await readAsDataURL(file);
      const pdfRes = await extractPdf(buf, displayName);
      const results = [{
        id,
        name: displayName,
        kind: 'document',
        ext: 'pdf',
        size: file.size,
        sizeLabel: formatBytes(file.size),
        mimeType: 'application/pdf',
        base64: file.size <= 15 * 1024 * 1024 ? dataUrl.split(',')[1] : null,
        extractedText: pdfRes.text,
        summary: `PDF • ${pdfRes.summary}`
      }];
      for (const pImg of pdfRes.pageImages) {
        results.push({
          id: id + '_p_' + Math.random().toString(36).slice(2, 6),
          name: pImg.name,
          kind: 'image',
          ext: 'jpg',
          size: 0,
          sizeLabel: 'PDF Page',
          mimeType: pImg.mimeType,
          dataUrl: pImg.dataUrl,
          base64: pImg.base64,
          summary: 'Scanned PDF page'
        });
      }
      return results;
    }

    // 5. Word (.docx / .doc)
    if (ext === 'docx') {
      const buf = await readAsArrayBuffer(file);
      const res = await extractDocx(buf);
      return [{
        id,
        name: displayName,
        kind: 'document',
        ext: 'docx',
        size: file.size,
        sizeLabel: formatBytes(file.size),
        extractedText: res.text,
        summary: `DOCX • ${res.summary}`
      }];
    }

    // 6. PowerPoint (.pptx)
    if (ext === 'pptx') {
      const buf = await readAsArrayBuffer(file);
      const res = await extractPptx(buf);
      return [{
        id,
        name: displayName,
        kind: 'document',
        ext: 'pptx',
        size: file.size,
        sizeLabel: formatBytes(file.size),
        extractedText: res.text,
        summary: `PPTX • ${res.summary}`
      }];
    }

    // 7. Spreadsheets (.xlsx, .xls, .csv, .tsv)
    if (ext === 'xlsx' || ext === 'xls' || ext === 'csv' || ext === 'tsv') {
      if (ext === 'csv' || ext === 'tsv') {
        const text = await readAsText(file);
        return [{
          id,
          name: displayName,
          kind: 'document',
          ext,
          size: file.size,
          sizeLabel: formatBytes(file.size),
          extractedText: text,
          summary: `${ext.toUpperCase()} • ${formatBytes(file.size)}`
        }];
      }
      const buf = await readAsArrayBuffer(file);
      const res = await extractSpreadsheet(buf, ext);
      return [{
        id,
        name: displayName,
        kind: 'document',
        ext,
        size: file.size,
        sizeLabel: formatBytes(file.size),
        extractedText: res.text,
        summary: `${ext.toUpperCase()} • ${res.summary}`
      }];
    }

    // 8. Legacy .doc / .ppt or any text/code/unknown file
    const text = await readAsText(file);
    const hasNull = /\x00/.test(text.slice(0, 1500));
    if (!hasNull || TEXT_EXTS.has(ext)) {
      return [{
        id,
        name: displayName,
        kind: 'document',
        ext: ext || 'txt',
        size: file.size,
        sizeLabel: formatBytes(file.size),
        extractedText: text,
        summary: `${(ext || 'TEXT').toUpperCase()} • ${formatBytes(file.size)}`
      }];
    }

    // Binary fallback (extract printable ASCII strings if legacy .doc/.ppt)
    const printable = text.replace(/[^\x20-\x7E\r\n\t]+/g, ' ').replace(/\s{3,}/g, '\n').trim();
    return [{
      id,
      name: displayName,
      kind: 'document',
      ext: ext || 'bin',
      size: file.size,
      sizeLabel: formatBytes(file.size),
      extractedText: printable
        ? `[Legacy binary file (${ext}) — extracted readable strings]:\n${printable.slice(0, 40000)}`
        : `[Binary file: ${displayName} (${formatBytes(file.size)})]`,
      summary: `${(ext || 'BIN').toUpperCase()} • ${formatBytes(file.size)}`
    }];
  }

  global.NexusFileParser = {
    parseFile,
    formatBytes
  };
})(window);
