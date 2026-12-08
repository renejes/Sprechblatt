import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeRaw from "rehype-raw";
import mermaid from "mermaid";
import { exportToSvg, restoreElements } from "@excalidraw/excalidraw";
import type { NoteDocument } from "../types";
import { parseMarkdownBlocks, preprocessCallouts } from "./markdownBlocks";

let mermaidReady = false;
let cachedKatexCssPromise: Promise<string> | null = null;

function ensureMermaid(): void {
  if (mermaidReady) return;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "loose",
    theme: "neutral",
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif",
  });
  mermaidReady = true;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function sanitizeSvg(raw: string): string {
  return raw
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, "")
    .replace(/\son[a-z]+\s*=\s*'[^']*'/gi, "")
    .trim();
}

export function sanitizePdfFilename(rawTitle: string): string {
  const cleaned = rawTitle
    .replace(/[/\\:*?"<>|]/g, " - ")
    .replace(/\s+/g, " ")
    .trim();
  const base = cleaned || "Sprechblatt";
  return base.toLowerCase().endsWith(".pdf") ? base : `${base}.pdf`;
}

function formatDateGerman(date = new Date()): string {
  return date.toLocaleDateString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function extractPlainPreview(markdown: string): string {
  const lines = markdown.split("\n");
  let inFence = false;
  const snippets: string[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (
      inFence ||
      !line ||
      line.startsWith("#") ||
      line.startsWith("<") ||
      line.startsWith("|") ||
      line.startsWith("$$")
    ) {
      continue;
    }
    const clean = line
      .replace(/^>\s*\[![^\]]+\]\s*/i, "")
      .replace(/^[-*>]\s+/, "")
      .replace(/^\d+\.\s+/, "")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/\*([^*]+)\*/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .trim();
    if (clean) {
      snippets.push(clean);
      if (snippets.join(" ").length >= 135) break;
    }
  }

  const joined = snippets.join(" ");
  if (joined.length <= 135) return joined;
  return `${joined.slice(0, 132).trimEnd()}…`;
}

async function arrayBufferToBase64(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function getInlineKatexCss(): Promise<string> {
  if (cachedKatexCssPromise) return cachedKatexCssPromise;

  cachedKatexCssPromise = (async () => {
    const ruleTexts: string[] = [];
    const fontFaceRules: Array<{ cssText: string; baseHref: string }> = [];

    for (const sheet of Array.from(document.styleSheets)) {
      let rules: CSSRuleList;
      try {
        rules = sheet.cssRules;
      } catch {
        continue;
      }
      const baseHref = sheet.href || window.location.href;
      for (const rule of Array.from(rules)) {
        const text = rule.cssText;
        if (rule.type === CSSRule.FONT_FACE_RULE && text.includes("KaTeX_")) {
          fontFaceRules.push({ cssText: text, baseHref });
        } else if (text.includes(".katex")) {
          ruleTexts.push(text);
        }
      }
    }

    const inlinedFontFaces = await Promise.all(
      fontFaceRules.map(async ({ cssText, baseHref }) => {
        const woff2Match = cssText.match(
          /url\((["']?)([^)"']+\.woff2(?:\?[^)"']*)?)\1\)/i
        );
        if (!woff2Match) return cssText;
        try {
          const resolvedUrl = new URL(woff2Match[2], baseHref).href;
          const resp = await fetch(resolvedUrl);
          if (!resp.ok) return cssText;
          const b64 = await arrayBufferToBase64(await resp.arrayBuffer());
          return cssText.replace(
            /src\s*:[^;]+;/i,
            `src: url("data:font/woff2;base64,${b64}") format("woff2");`
          );
        } catch {
          return cssText;
        }
      })
    );

    return `${inlinedFontFaces.join("\n")}\n${ruleTexts.join("\n")}`;
  })();

  return cachedKatexCssPromise;
}

function renderProseBlockHtml(rawMarkdown: string): string {
  const htmlReady = preprocessCallouts(rawMarkdown);
  const markup = renderToStaticMarkup(
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkMath]}
      rehypePlugins={[rehypeRaw, rehypeKatex]}
      components={{
        details({ children, ...props }) {
          return (
            <details {...props} open>
              {children}
            </details>
          );
        },
        code({ className, children, ...props }) {
          const rawText = String(children ?? "");
          const trimmed = rawText.trim();
          const isBlock =
            Boolean(className?.startsWith("language-")) ||
            rawText.includes("\n");
          if (!isBlock && trimmed.startsWith("[") && trimmed.endsWith("]")) {
            const inner = trimmed.slice(1, -1).trim();
            if (/^(Quelle|PDF|Kapitel|Skript|Studienbrief|LE\b)/i.test(inner)) {
              return <span className="source-cite-badge cite-script">{inner}</span>;
            }
            if (/^(Ergänzung|Web-Recherche|Transfer)/i.test(inner)) {
              return (
                <span className="source-cite-badge cite-external">{inner}</span>
              );
            }
          }
          return (
            <code className={className} {...props}>
              {children}
            </code>
          );
        },
      }}
    >
      {htmlReady}
    </ReactMarkdown>
  );

  // Ensure every <details> block (including raw HTML) is expanded in the printed PDF
  return markup.replace(/<details(?![^>]*\bopen\b)([^>]*)>/gi, "<details open$1>");
}

async function renderMermaidBlockHtml(
  code: string,
  uniqueSeed: string
): Promise<string> {
  const trimmed = code.trim();
  if (!trimmed) return "";
  ensureMermaid();
  try {
    const renderId = `pdf-mmd-${uniqueSeed}`;
    const { svg } = await mermaid.render(renderId, trimmed);
    return `
      <figure class="pdf-visual-card">
        <div class="pdf-visual-header">Ablaufdiagramm</div>
        <div class="pdf-visual-stage">${svg}</div>
      </figure>
    `;
  } catch {
    return `
      <figure class="pdf-visual-card">
        <div class="pdf-visual-header">Ablaufdiagramm (Quellcode)</div>
        <pre class="pdf-fallback-code"><code>${escapeHtml(trimmed)}</code></pre>
      </figure>
    `;
  }
}

function renderSvgBlockHtml(code: string): string {
  const clean = sanitizeSvg(code);
  if (!clean) return "";
  return `
    <figure class="pdf-visual-card">
      <div class="pdf-visual-header">Konzeptskizze</div>
      <div class="pdf-visual-stage">${clean}</div>
    </figure>
  `;
}

async function renderExcalidrawBlockHtml(code: string): Promise<string> {
  const trimmed = code.trim();
  if (!trimmed) return "";
  try {
    const parsed = JSON.parse(trimmed);
    const rawElements = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.elements)
      ? parsed.elements
      : [];
    const hydrated = restoreElements(rawElements, null).filter(
      (el) => !el.isDeleted
    );
    if (hydrated.length === 0) return "";
    const svgEl = await exportToSvg({
      elements: hydrated,
      appState: {
        exportBackground: true,
        viewBackgroundColor: "#ffffff",
      },
      files: null,
      exportPadding: 16,
    });
    return `
      <figure class="pdf-visual-card">
        <div class="pdf-visual-header">Handskizze</div>
        <div class="pdf-visual-stage">${svgEl.outerHTML}</div>
      </figure>
    `;
  } catch {
    return "";
  }
}

async function renderNoteBodyHtml(
  content: string,
  seedPrefix: string
): Promise<string> {
  const blocks = parseMarkdownBlocks(content);
  const parts: string[] = [];

  for (let idx = 0; idx < blocks.length; idx++) {
    const block = blocks[idx];
    switch (block.kind) {
      case "prose": {
        if (!block.raw.trim()) break;
        parts.push(renderProseBlockHtml(block.raw));
        break;
      }
      case "mermaid": {
        parts.push(
          await renderMermaidBlockHtml(block.code, `${seedPrefix}-${idx}`)
        );
        break;
      }
      case "svg": {
        parts.push(renderSvgBlockHtml(block.code));
        break;
      }
      case "excalidraw": {
        parts.push(await renderExcalidrawBlockHtml(block.code));
        break;
      }
      default: {
        const _exhaustive: never = block;
        return _exhaustive;
      }
    }
  }

  const inner = parts.filter(Boolean).join("\n");
  if (!inner) return "";
  return `<div class="paper-markdown">${inner}</div>`;
}

function buildPrintStylesheet(katexCss: string): string {
  return `
    ${katexCss}

    @page {
      size: A4 portrait;
      margin: 20mm 20mm 24mm 20mm;
    }

    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }

    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      background: #ffffff;
      color: #18181b;
      font-family: "Charter", "Iowan Old Style", "Georgia", serif;
      font-size: 13.5px;
      line-height: 1.68;
      -webkit-font-smoothing: antialiased;
    }

    /* ---------- Cover Page (Notebook PDF) ---------- */
    .pdf-cover-page {
      position: relative;
      min-height: 850px;
      padding: 46px 40px 42px 54px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      border: 1px solid #e7e5ec;
      border-radius: 14px;
      background: linear-gradient(165deg, #ffffff 0%, #fcf9fa 65%, #fdf2f5 100%);
      overflow: hidden;
      page-break-after: always;
      break-after: page;
    }

    .pdf-cover-spine {
      position: absolute;
      top: 0;
      bottom: 0;
      left: 0;
      width: 14px;
      background: linear-gradient(180deg, #8f2243 0%, #65152d 100%);
    }

    .pdf-cover-eyebrow {
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: #7f1d3a;
      margin-bottom: 14px;
    }

    .pdf-cover-title {
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif;
      font-size: 38px;
      font-weight: 750;
      letter-spacing: -0.025em;
      line-height: 1.15;
      color: #141417;
      margin: 0 0 18px;
    }

    .pdf-cover-rule {
      width: 72px;
      height: 4px;
      border-radius: 999px;
      background: #7f1d3a;
      margin-bottom: 24px;
    }

    .pdf-cover-subtitle {
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
      font-size: 14px;
      color: #52525b;
      margin: 0;
      max-width: 480px;
      line-height: 1.55;
    }

    .pdf-cover-meta-grid {
      display: flex;
      gap: 28px;
      margin-top: 32px;
      padding-top: 20px;
      border-top: 1px solid #ecc7d3;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
    }

    .pdf-cover-meta-item span {
      display: block;
      font-size: 10px;
      font-weight: 650;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #71717a;
      margin-bottom: 3px;
    }

    .pdf-cover-meta-item strong {
      font-size: 14px;
      font-weight: 650;
      color: #18181b;
    }

    .pdf-cover-footer {
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
      font-size: 11px;
      color: #71717a;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-top: 1px solid #ececf1;
      padding-top: 14px;
    }

    /* ---------- Table of Contents Page ---------- */
    .pdf-toc-page {
      padding: 6px 0;
      page-break-after: always;
      break-after: page;
    }

    .pdf-toc-header {
      margin-bottom: 22px;
      padding-bottom: 12px;
      border-bottom: 2px solid #7f1d3a;
    }

    .pdf-toc-eyebrow {
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.1em;
      color: #7f1d3a;
      margin-bottom: 4px;
    }

    .pdf-toc-header h2 {
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif;
      font-size: 24px;
      font-weight: 700;
      letter-spacing: -0.02em;
      color: #141417;
      margin: 0;
    }

    .pdf-toc-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .pdf-toc-item {
      display: flex;
      align-items: flex-start;
      gap: 14px;
      padding: 11px 14px;
      border-radius: 10px;
      border: 1px solid #ececf1;
      background: #fafafa;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .pdf-toc-index {
      width: 28px;
      height: 28px;
      border-radius: 7px;
      background: #fdf2f5;
      border: 1px solid #ecc7d3;
      color: #7f1d3a;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
      font-size: 11.5px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      margin-top: 1px;
    }

    .pdf-toc-body {
      min-width: 0;
      flex: 1;
    }

    .pdf-toc-link {
      display: block;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
      font-size: 13.5px;
      font-weight: 650;
      color: #18181b;
      text-decoration: none;
      margin-bottom: 2px;
    }

    .pdf-toc-preview {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
      font-size: 11.5px;
      line-height: 1.45;
      color: #63636c;
    }

    /* ---------- Worksheet Header & Section Break ---------- */
    .pdf-notebook-sheet + .pdf-notebook-sheet {
      page-break-before: always;
      break-before: page;
    }

    .pdf-sheet-meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding-bottom: 9px;
      margin-bottom: 18px;
      border-bottom: 1px solid #e7e7ee;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
      font-size: 10px;
      color: #71717a;
    }

    .pdf-sheet-eyebrow {
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #7f1d3a;
    }

    /* ---------- Paper Markdown Typography ---------- */
    .paper-markdown {
      font-family: "Charter", "Iowan Old Style", "Georgia", serif;
      font-size: 13.5px;
      line-height: 1.65;
      color: #18181b;
    }

    .paper-markdown h1 {
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif;
      font-size: 23px;
      font-weight: 750;
      letter-spacing: -0.02em;
      line-height: 1.24;
      margin: 0 0 14px;
      color: #141417;
      break-after: avoid;
      page-break-after: avoid;
    }

    .paper-markdown h2 {
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif;
      font-size: 16.5px;
      font-weight: 680;
      margin: 22px 0 8px;
      padding-bottom: 5px;
      border-bottom: 1px solid #ececf0;
      color: #18181b;
      break-after: avoid;
      page-break-after: avoid;
    }

    .paper-markdown h3 {
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif;
      font-size: 14px;
      font-weight: 650;
      margin: 16px 0 6px;
      color: #18181b;
      break-after: avoid;
      page-break-after: avoid;
    }

    .paper-markdown h4 {
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
      font-size: 13px;
      font-weight: 650;
      margin: 14px 0 5px;
      break-after: avoid;
      page-break-after: avoid;
    }

    .paper-markdown p {
      margin: 0 0 10px;
      orphans: 3;
      widows: 3;
    }

    .paper-markdown ul,
    .paper-markdown ol {
      margin: 0 0 12px;
      padding-left: 22px;
    }

    .paper-markdown li {
      margin-bottom: 4px;
    }

    .paper-markdown blockquote {
      margin: 12px 0;
      padding: 8px 14px;
      border-left: 3px solid #d4d4dc;
      background: #fafafa;
      color: #3f3f46;
      border-radius: 0 8px 8px 0;
      break-inside: avoid;
    }

    .paper-markdown hr {
      border: none;
      border-top: 1px solid #e4e5eb;
      margin: 18px 0;
    }

    .paper-markdown code {
      font-family: "SF Mono", Menlo, monospace;
      font-size: 0.85em;
      background: #f3f3f6;
      padding: 1.5px 4.5px;
      border-radius: 4px;
    }

    .paper-markdown pre {
      background: #18181b;
      color: #f4f4f5;
      padding: 11px 13px;
      border-radius: 8px;
      overflow-x: hidden;
      white-space: pre-wrap;
      word-break: break-word;
      font-size: 11.5px;
      line-height: 1.5;
      margin: 12px 0;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .paper-markdown pre code {
      background: transparent;
      padding: 0;
      color: inherit;
    }

    /* Tables */
    .paper-markdown table {
      width: 100%;
      border-collapse: collapse;
      margin: 14px 0;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
      font-size: 11.5px;
      line-height: 1.45;
      background: #ffffff;
      border: 1px solid #e4e5eb;
      border-radius: 8px;
      overflow: hidden;
    }

    .paper-markdown thead {
      display: table-header-group;
    }

    .paper-markdown tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .paper-markdown th {
      background: #f7f7fa;
      font-weight: 650;
      text-align: left;
      padding: 7px 10px;
      border-bottom: 1px solid #e4e5eb;
      color: #18181b;
    }

    .paper-markdown td {
      padding: 6.5px 10px;
      border-bottom: 1px solid #f1f1f5;
      vertical-align: top;
    }

    .paper-markdown tr:last-child td {
      border-bottom: none;
    }

    /* Callouts */
    .paper-callout {
      margin: 14px 0;
      padding: 11px 14px;
      border-radius: 9px;
      border-left: 4px solid #7f1d3a;
      background: #fdf2f5;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
      font-size: 12px;
      line-height: 1.55;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .paper-callout.callout-info {
      border-left-color: #2563eb;
      background: #f4f8ff;
    }

    .paper-callout.callout-warning {
      border-left-color: #dc2626;
      background: #fef5f5;
    }

    .paper-callout-title {
      font-weight: 700;
      margin-bottom: 4px;
      color: #18181b;
    }

    .paper-callout-body p:last-child {
      margin-bottom: 0;
    }

    /* Expanded Active Recall Self-Test Cards */
    .paper-markdown details {
      margin: 12px 0;
      padding: 11px 14px;
      border-radius: 9px;
      border: 1px solid #e2e3ea;
      background: #f9f9fb;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
      font-size: 12px;
      line-height: 1.55;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .paper-markdown details summary {
      list-style: none;
      font-weight: 650;
      color: #7f1d3a;
      margin-bottom: 7px;
      padding-bottom: 6px;
      border-bottom: 1px dashed #d9dae3;
    }

    .paper-markdown details summary::-webkit-details-marker {
      display: none;
    }

    .paper-markdown details p:last-child {
      margin-bottom: 0;
    }

    /* Source Citation Badges */
    .source-cite-badge {
      display: inline-block;
      padding: 1px 6px;
      border-radius: 999px;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
      font-size: 10px;
      font-weight: 600;
      vertical-align: baseline;
      margin: 0 2px;
    }

    .source-cite-badge.cite-script {
      background: #fdf2f5;
      color: #7f1d3a;
      border: 1px solid #ecc7d3;
    }

    .source-cite-badge.cite-external {
      background: #f1f2f6;
      color: #52525b;
      border: 1px solid #dcdde5;
    }

    /* Visual Blocks (Mermaid, SVG, Excalidraw) */
    .pdf-visual-card {
      margin: 16px 0;
      border: 1px solid #e4e5eb;
      border-radius: 10px;
      background: #ffffff;
      overflow: hidden;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .pdf-visual-header {
      padding: 5px 11px;
      background: #f8f8fa;
      border-bottom: 1px solid #ececf0;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
      font-size: 10px;
      font-weight: 650;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #71717a;
    }

    .pdf-visual-stage {
      padding: 14px;
      display: flex;
      justify-content: center;
      align-items: center;
    }

    .pdf-visual-stage svg {
      max-width: 100% !important;
      height: auto !important;
      display: block;
    }

    .pdf-fallback-code {
      margin: 0;
      padding: 12px;
      background: #f8f8fa;
      color: #18181b;
      font-family: "SF Mono", Menlo, monospace;
      font-size: 11px;
      white-space: pre-wrap;
    }

    /* KaTeX print adjustments */
    .katex-display {
      margin: 12px 0;
      overflow: visible;
      break-inside: avoid;
      page-break-inside: avoid;
    }
  `;
}

export interface BuiltPdfPayload {
  html: string;
  footerTitle: string;
  skipFirstFooter: boolean;
}

export async function buildWorksheetPdfHtml(params: {
  notebookTitle: string;
  note: NoteDocument;
}): Promise<BuiltPdfPayload> {
  const { notebookTitle, note } = params;
  const bodyHtml = await renderNoteBodyHtml(note.content, `single-${Date.now()}`);
  const hasMath = bodyHtml.includes('class="katex');
  const katexCss = hasMath ? await getInlineKatexCss() : "";
  const exportDate = formatDateGerman();

  const html = `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(note.title)}</title>
  <style>${buildPrintStylesheet(katexCss)}</style>
</head>
<body>
  <article class="pdf-worksheet">
    <div class="pdf-sheet-meta">
      <span class="pdf-sheet-eyebrow">${escapeHtml(notebookTitle)}</span>
      <span>Stand ${escapeHtml(exportDate)}</span>
    </div>
    ${bodyHtml || '<p class="paper-markdown"><em>Dieses Arbeitsblatt enthält noch keinen Text.</em></p>'}
  </article>
</body>
</html>`;

  return {
    html,
    footerTitle: `${notebookTitle} · ${note.title}`,
    skipFirstFooter: false,
  };
}

export async function buildNotebookPdfHtml(params: {
  notebookTitle: string;
  notes: NoteDocument[];
}): Promise<BuiltPdfPayload> {
  const { notebookTitle, notes } = params;
  const exportDate = formatDateGerman();
  const renderedSheets: Array<{
    note: NoteDocument;
    preview: string;
    bodyHtml: string;
  }> = [];

  for (let i = 0; i < notes.length; i++) {
    const note = notes[i];
    const bodyHtml = await renderNoteBodyHtml(
      note.content,
      `nb-${Date.now()}-${i}`
    );
    renderedSheets.push({
      note,
      preview: extractPlainPreview(note.content),
      bodyHtml,
    });
  }

  const hasMath = renderedSheets.some((s) => s.bodyHtml.includes('class="katex'));
  const katexCss = hasMath ? await getInlineKatexCss() : "";

  const tocItemsHtml = renderedSheets
    .map((sheet, idx) => {
      const num = String(idx + 1).padStart(2, "0");
      return `
        <li class="pdf-toc-item">
          <span class="pdf-toc-index">${num}</span>
          <div class="pdf-toc-body">
            <a class="pdf-toc-link" href="#sheet-${idx + 1}">${escapeHtml(
              sheet.note.title
            )}</a>
            ${
              sheet.preview
                ? `<p class="pdf-toc-preview">${escapeHtml(sheet.preview)}</p>`
                : ""
            }
          </div>
        </li>
      `;
    })
    .join("\n");

  const sheetsHtml = renderedSheets
    .map((sheet, idx) => {
      return `
        <section id="sheet-${idx + 1}" class="pdf-worksheet pdf-notebook-sheet">
          <div class="pdf-sheet-meta">
            <span class="pdf-sheet-eyebrow">Blatt ${idx + 1} von ${
              renderedSheets.length
            } · ${escapeHtml(notebookTitle)}</span>
            <span>Stand ${escapeHtml(exportDate)}</span>
          </div>
          ${
            sheet.bodyHtml ||
            '<p class="paper-markdown"><em>Dieses Arbeitsblatt enthält noch keinen Text.</em></p>'
          }
        </section>
      `;
    })
    .join("\n");

  const countLabel =
    notes.length === 1 ? "1 Arbeitsblatt" : `${notes.length} Arbeitsblätter`;

  const html = `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(notebookTitle)}</title>
  <style>${buildPrintStylesheet(katexCss)}</style>
</head>
<body>
  <section class="pdf-cover-page">
    <div class="pdf-cover-spine"></div>
    <div>
      <div class="pdf-cover-eyebrow">Sprechblatt · Notizbuch-Export</div>
      <h1 class="pdf-cover-title">${escapeHtml(notebookTitle)}</h1>
      <div class="pdf-cover-rule"></div>
      <p class="pdf-cover-subtitle">
        Gesammelte Arbeitsblätter, strukturierte Lernnotizen, Schaubilder und Selbsttest-Karten in einer kompakten Druckausgabe.
      </p>
      <div class="pdf-cover-meta-grid">
        <div class="pdf-cover-meta-item">
          <span>Umfang</span>
          <strong>${escapeHtml(countLabel)}</strong>
        </div>
        <div class="pdf-cover-meta-item">
          <span>Exportiert am</span>
          <strong>${escapeHtml(exportDate)}</strong>
        </div>
      </div>
    </div>
    <div class="pdf-cover-footer">
      <span>Erstellt mit Sprechblatt</span>
      <span>DIN A4 · Arbeitsblatt-Ausgabe</span>
    </div>
  </section>

  <section class="pdf-toc-page">
    <div class="pdf-toc-header">
      <div class="pdf-toc-eyebrow">${escapeHtml(notebookTitle)}</div>
      <h2>Inhaltsverzeichnis</h2>
    </div>
    <ol class="pdf-toc-list">
      ${tocItemsHtml}
    </ol>
  </section>

  ${sheetsHtml}
</body>
</html>`;

  return {
    html,
    footerTitle: notebookTitle,
    skipFirstFooter: true,
  };
}
