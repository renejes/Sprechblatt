import type { PaperBlock } from "../types";

const SPECIAL_FENCE_RE = /^```(mermaid|svg|excalidraw)\s*\n([\s\S]*?)\n```[ \t]*(?=\n|$)/gm;

/**
 * Splits a Markdown document into lossless top-level blocks with exact UTF-16 character offsets.
 * Prose regions are further split at blank-line section boundaries so clicking any paragraph or
 * section on the sheet of paper edits just that section cleanly in place.
 */
export function parseMarkdownBlocks(markdown: string): PaperBlock[] {
  const blocks: PaperBlock[] = [];
  let cursor = 0;
  let blockIdx = 0;

  SPECIAL_FENCE_RE.lastIndex = 0;
  let match: RegExpExecArray | null = SPECIAL_FENCE_RE.exec(markdown);

  while (match !== null) {
    const matchStart = match.index;
    const matchEnd = matchStart + match[0].length;
    const lang = match[1] as "mermaid" | "svg" | "excalidraw";
    const innerCode = match[2] ?? "";

    if (matchStart > cursor) {
      pushProseSlices(markdown, cursor, matchStart, blocks, () => `prose-${blockIdx++}`);
    }

    const id = `${lang}-${blockIdx++}`;
    switch (lang) {
      case "mermaid":
        blocks.push({
          kind: "mermaid",
          id,
          startOffset: matchStart,
          endOffset: matchEnd,
          raw: match[0],
          code: innerCode,
        });
        break;
      case "svg":
        blocks.push({
          kind: "svg",
          id,
          startOffset: matchStart,
          endOffset: matchEnd,
          raw: match[0],
          code: innerCode,
        });
        break;
      case "excalidraw":
        blocks.push({
          kind: "excalidraw",
          id,
          startOffset: matchStart,
          endOffset: matchEnd,
          raw: match[0],
          code: innerCode,
        });
        break;
      default: {
        const _exhaustive: never = lang;
        return _exhaustive;
      }
    }

    cursor = matchEnd;
    match = SPECIAL_FENCE_RE.exec(markdown);
  }

  if (cursor < markdown.length) {
    pushProseSlices(markdown, cursor, markdown.length, blocks, () => `prose-${blockIdx++}`);
  }

  if (blocks.length === 0) {
    blocks.push({
      kind: "prose",
      id: "prose-empty",
      startOffset: 0,
      endOffset: 0,
      raw: "",
    });
  }

  return blocks;
}

/**
 * Splits a prose range into logical sections (at headings or double newlines outside code/details/math blocks)
 * while preserving 100% exact character ranges so `blocks.map(b => b.raw).join("") === markdown`!
 */
function pushProseSlices(
  full: string,
  rangeStart: number,
  rangeEnd: number,
  out: PaperBlock[],
  nextId: () => string
): void {
  const slice = full.slice(rangeStart, rangeEnd);
  if (!slice.trim()) {
    out.push({
      kind: "prose",
      id: nextId(),
      startOffset: rangeStart,
      endOffset: rangeEnd,
      raw: slice,
    });
    return;
  }

  // Keep chunks cohesive around headings (`\n## ` or `\n### `) outside fences/details
  const lines = slice.split("\n");
  let currentStartRel = 0;
  let offsetRel = 0;
  let inCodeFence = false;
  let inDetails = false;
  let inMathBlock = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed.startsWith("```")) {
      inCodeFence = !inCodeFence;
    }
    if (!inCodeFence) {
      if (trimmed.startsWith("<details")) inDetails = true;
      if (trimmed.startsWith("</details>")) inDetails = false;
      if (trimmed.startsWith("$$") && (trimmed === "$$" || !trimmed.slice(2).includes("$$"))) {
        inMathBlock = !inMathBlock;
      }
    }

    const isHeadingBoundary =
      i > 0 &&
      !inCodeFence &&
      !inDetails &&
      !inMathBlock &&
      /^#{1,3}\s+/.test(trimmed) &&
      offsetRel > currentStartRel;

    if (isHeadingBoundary) {
      const part = slice.slice(currentStartRel, offsetRel);
      if (part.trim()) {
        out.push({
          kind: "prose",
          id: nextId(),
          startOffset: rangeStart + currentStartRel,
          endOffset: rangeStart + offsetRel,
          raw: part,
        });
        currentStartRel = offsetRel;
      }
    }

    offsetRel += line.length + (i < lines.length - 1 ? 1 : 0);
  }

  if (currentStartRel < slice.length) {
    const rest = slice.slice(currentStartRel);
    out.push({
      kind: "prose",
      id: nextId(),
      startOffset: rangeStart + currentStartRel,
      endOffset: rangeStart + slice.length,
      raw: rest,
    });
  }
}

/**
 * Converts Obsidian/GitHub-style callouts (`> [!merksatz] Titel`) into semantic HTML callout boxes
 * so `react-markdown` + `rehype-raw` renders them cleanly as tactile learning callouts.
 */
export function preprocessCallouts(markdown: string): string {
  const lines = markdown.split("\n");
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const headerMatch = lines[i].match(
      /^>\s*\[!(merksatz|hinweis|achtung|info|tipp|wichtig)\]\s*(.*)$/i
    );
    if (headerMatch) {
      const rawKind = headerMatch[1].toLowerCase();
      const titleText =
        headerMatch[2].trim() || defaultCalloutTitle(rawKind);
      const bodyLines: string[] = [];
      i++;
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        bodyLines.push(lines[i].replace(/^>\s?/, ""));
        i++;
      }
      const toneClass =
        rawKind === "achtung" || rawKind === "wichtig"
          ? "callout-warning"
          : rawKind === "hinweis" || rawKind === "info" || rawKind === "tipp"
          ? "callout-info"
          : "callout-merksatz";

      out.push(
        `<div class="paper-callout ${toneClass}"><div class="paper-callout-title">${escapeHtml(
          titleText
        )}</div><div class="paper-callout-body">\n\n${bodyLines.join(
          "\n"
        )}\n\n</div></div>`
      );
      continue;
    }

    out.push(lines[i]);
    i++;
  }

  return out.join("\n");
}

function defaultCalloutTitle(kind: string): string {
  switch (kind) {
    case "merksatz":
      return "Merksatz";
    case "achtung":
    case "wichtig":
      return "Wichtiger Hinweis";
    default:
      return "Hintergrund & Tipp";
  }
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function replaceBlockSlice(
  fullMarkdown: string,
  startOffset: number,
  endOffset: number,
  nextRaw: string
): string {
  return (
    fullMarkdown.slice(0, startOffset) +
    nextRaw +
    fullMarkdown.slice(endOffset)
  );
}
