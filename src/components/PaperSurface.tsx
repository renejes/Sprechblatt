import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeRaw from "rehype-raw";
import { Pencil, Check, Sparkles, Mic, X } from "lucide-react";
import type { PaperBlock, SelectionState } from "../types";
import {
  parseMarkdownBlocks,
  preprocessCallouts,
  replaceBlockSlice,
} from "../utils/markdownBlocks";
import { MermaidBlock } from "./MermaidBlock";
import { SvgSketchBlock } from "./SvgSketchBlock";
import { ExcalidrawBlock } from "./ExcalidrawBlock";

export interface PaperSurfaceHandle {
  insertDictatedText: (spoken: string, latestContent: string) => string;
  resetDictationAnchor: () => void;
}

interface PaperSurfaceProps {
  noteId: string;
  content: string;
  viewMode: "paper" | "raw";
  isRecording: boolean;
  volatileSpeech: string;
  sttStatusText: string;
  onChangeContent: (nextContent: string) => void;
  onSelectionChange: (selection: SelectionState | null) => void;
}

function spliceAtCaret(
  base: string,
  spoken: string,
  caretOffset: number | null
): { nextText: string; nextCaret: number } {
  const clean = spoken.trim();
  if (!clean) {
    return {
      nextText: base,
      nextCaret: caretOffset ?? base.length,
    };
  }

  if (caretOffset === null || caretOffset < 0 || caretOffset > base.length) {
    if (!base.trim()) {
      const nextText = `${clean} `;
      return { nextText, nextCaret: nextText.length };
    }
    const sep = base.endsWith(" ") || base.endsWith("\n") ? "" : " ";
    const nextText = `${base}${sep}${clean} `;
    return { nextText, nextCaret: nextText.length };
  }

  const before = base.slice(0, caretOffset);
  const after = base.slice(caretOffset);
  const needsLeadSpace = before.length > 0 && !/[\s\n([{"„]$/.test(before);
  const needsTrailSpace =
    after.length === 0 || !/^[\s\n.,!?;:)\]}"“]/.test(after);
  const piece = `${needsLeadSpace ? " " : ""}${clean}${
    needsTrailSpace ? " " : ""
  }`;
  const nextText = `${before}${piece}${after}`;
  return {
    nextText,
    nextCaret: before.length + piece.length,
  };
}

export const PaperSurface = forwardRef<PaperSurfaceHandle, PaperSurfaceProps>(
  function PaperSurface(
    {
      noteId,
      content,
      viewMode,
      isRecording,
      volatileSpeech,
      sttStatusText,
      onChangeContent,
      onSelectionChange,
    },
    ref
  ) {
    const [editingBlockId, setEditingBlockId] = useState<string | null>(null);
    const [editingDraft, setEditingDraft] = useState<string>("");
    // Optional insertion anchor in rendered "Lernblatt" mode (after a specific block)
    const [pinnedBlockId, setPinnedBlockId] = useState<string | null>(null);

    const deskRef = useRef<HTMLDivElement | null>(null);
    const paperRef = useRef<HTMLDivElement | null>(null);
    const rawTextareaRef = useRef<HTMLTextAreaElement | null>(null);
    const inlineTextareaRef = useRef<HTMLTextAreaElement | null>(null);
    const activeDictationAnchorRef = useRef<HTMLDivElement | null>(null);

    const autoResizeTextarea = useCallback(
      (ta: HTMLTextAreaElement | null, minHeightPx: number) => {
        if (!ta) return;
        const desk = deskRef.current;
        const prevScrollTop = desk?.scrollTop ?? 0;
        ta.style.height = "auto";
        const nextHeight = Math.max(minHeightPx, ta.scrollHeight);
        ta.style.height = `${nextHeight}px`;
        if (desk) {
          desk.scrollTop = prevScrollTop;
        }
      },
      []
    );

    const rawCaretRef = useRef<number | null>(null);
    const inlineCaretRef = useRef<number | null>(null);
    const pinnedOffsetRef = useRef<number | null>(null);

    // Keep latest state accessible synchronously in imperative handle
    const editingBlockIdRef = useRef<string | null>(null);
    editingBlockIdRef.current = editingBlockId;
    const editingDraftRef = useRef<string>("");
    editingDraftRef.current = editingDraft;
    const viewModeRef = useRef<"paper" | "raw">(viewMode);
    viewModeRef.current = viewMode;

    const blocks = useMemo(() => parseMarkdownBlocks(content), [content]);
    const blocksRef = useRef<PaperBlock[]>(blocks);
    blocksRef.current = blocks;

    // Reset cursors when switching to another note
    useEffect(() => {
      setEditingBlockId(null);
      setEditingDraft("");
      setPinnedBlockId(null);
      rawCaretRef.current = null;
      inlineCaretRef.current = null;
      pinnedOffsetRef.current = null;
    }, [noteId]);

    // Auto-grow "Rohtext" textarea so the sheet feels like an endless sheet of paper without inner scrollbars
    useLayoutEffect(() => {
      if (viewMode === "raw") {
        autoResizeTextarea(rawTextareaRef.current, 520);
      }
    }, [content, viewMode, noteId, autoResizeTextarea]);

    // Auto-grow inline block editor textarea as text wraps or grows during typing/dictation
    useLayoutEffect(() => {
      if (editingBlockId !== null) {
        autoResizeTextarea(inlineTextareaRef.current, 110);
      }
    }, [editingDraft, editingBlockId, autoResizeTextarea]);

    // Recompute textarea heights whenever the paper width changes (window resize / sidebar toggle)
    useEffect(() => {
      const paperEl = paperRef.current;
      if (!paperEl || typeof ResizeObserver === "undefined") return;
      let prevWidth = paperEl.clientWidth;
      const observer = new ResizeObserver((entries) => {
        const nextWidth = entries[0]?.contentRect.width ?? prevWidth;
        if (Math.abs(nextWidth - prevWidth) < 1) return;
        prevWidth = nextWidth;
        if (viewModeRef.current === "raw") {
          autoResizeTextarea(rawTextareaRef.current, 520);
        }
        if (editingBlockIdRef.current !== null) {
          autoResizeTextarea(inlineTextareaRef.current, 110);
        }
      });
      observer.observe(paperEl);
      return () => observer.disconnect();
    }, [autoResizeTextarea]);

    // Keep the live dictation area gently visible above the bottom microphone dock as the endless sheet grows
    useEffect(() => {
      if (!isRecording) return;
      const anchor = activeDictationAnchorRef.current;
      const desk = deskRef.current;
      if (!anchor || !desk) return;
      const anchorRect = anchor.getBoundingClientRect();
      const deskRect = desk.getBoundingClientRect();
      const safeBottom = deskRect.bottom - 124; // Keep clear of floating .mic-dock
      if (anchorRect.bottom > safeBottom) {
        desk.scrollTo({
          top: desk.scrollTop + (anchorRect.bottom - safeBottom) + 20,
          behavior: "smooth",
        });
      }
    }, [isRecording, volatileSpeech, content, editingDraft]);

    useImperativeHandle(
      ref,
      () => ({
        resetDictationAnchor() {
          setPinnedBlockId(null);
          pinnedOffsetRef.current = null;
        },
        insertDictatedText(spoken: string, latestContent: string): string {
          const clean = spoken.trim();
          if (!clean) return latestContent;

          // Case 1: User has an inline block editor open on the Lernblatt
          if (editingBlockIdRef.current !== null) {
            const targetBlock = blocksRef.current.find(
              (b) => b.id === editingBlockIdRef.current
            );
            if (targetBlock) {
              const currentDraft = editingDraftRef.current;
              const { nextText: nextDraft, nextCaret } = spliceAtCaret(
                currentDraft,
                clean,
                inlineCaretRef.current
              );
              inlineCaretRef.current = nextCaret;
              editingDraftRef.current = nextDraft;
              setEditingDraft(nextDraft);

              window.requestAnimationFrame(() => {
                const ta = inlineTextareaRef.current;
                if (ta) {
                  ta.setSelectionRange(nextCaret, nextCaret);
                }
              });

              return replaceBlockSlice(
                latestContent,
                targetBlock.startOffset,
                targetBlock.endOffset,
                nextDraft
              );
            }
          }

          // Case 2: User is in "Rohtext" view with a text cursor
          if (viewModeRef.current === "raw") {
            const { nextText, nextCaret } = spliceAtCaret(
              latestContent,
              clean,
              rawCaretRef.current
            );
            rawCaretRef.current = nextCaret;

            window.requestAnimationFrame(() => {
              const ta = rawTextareaRef.current;
              if (ta) {
                ta.setSelectionRange(nextCaret, nextCaret);
              }
            });

            return nextText;
          }

          // Case 3: Rendered "Lernblatt" view with a pinned insertion point after a chosen block
          if (
            pinnedOffsetRef.current !== null &&
            pinnedOffsetRef.current >= 0 &&
            pinnedOffsetRef.current <= latestContent.length
          ) {
            const offset = pinnedOffsetRef.current;
            const before = latestContent.slice(0, offset);
            const after = latestContent.slice(offset);
            const prefix = before.endsWith("\n\n")
              ? ""
              : before.endsWith("\n")
              ? "\n"
              : "\n\n";
            const suffix = after.startsWith("\n") ? "" : "\n";
            const inserted = `${prefix}${clean} `;
            const nextContent = `${before}${inserted}${suffix}${after}`;
            // Keep subsequent spoken sentences flowing right after the previous sentence
            pinnedOffsetRef.current = before.length + inserted.length;
            return nextContent;
          }

          // Case 4: Default fallback — append cleanly at the end of the sheet
          const { nextText } = spliceAtCaret(latestContent, clean, null);
          return nextText;
        },
      }),
      []
    );

    const startInlineEdit = (block: PaperBlock) => {
      setEditingBlockId(block.id);
      setEditingDraft(block.raw);
      inlineCaretRef.current = block.raw.length;
      onSelectionChange(null);
    };

    const commitInlineEdit = (block: PaperBlock) => {
      const next = replaceBlockSlice(
        content,
        block.startOffset,
        block.endOffset,
        editingDraft
      );
      onChangeContent(next);
      setEditingBlockId(null);
      inlineCaretRef.current = null;
    };

    const pinDictationAfterBlock = (block: PaperBlock) => {
      if (pinnedBlockId === block.id) {
        setPinnedBlockId(null);
        pinnedOffsetRef.current = null;
      } else {
        setPinnedBlockId(block.id);
        pinnedOffsetRef.current = block.endOffset;
      }
    };

    const handleUpdateSpecialBlock = (
      block: Extract<PaperBlock, { kind: "mermaid" | "svg" | "excalidraw" }>,
      nextInnerCode: string
    ) => {
      const cleanCode = nextInnerCode.replace(/\n+$/, "");
      const nextFence = `\`\`\`${block.kind}\n${cleanCode}\n\`\`\``;
      const next = replaceBlockSlice(
        content,
        block.startOffset,
        block.endOffset,
        nextFence
      );
      onChangeContent(next);
    };

    const triggerPromptForBlock = (block: PaperBlock, anchorEl: HTMLElement) => {
      const rect = anchorEl.getBoundingClientRect();
      onSelectionChange({
        text: block.raw,
        startOffset: block.startOffset,
        endOffset: block.endOffset,
        anchorRect: {
          top: rect.bottom + 18,
          left: Math.max(24, rect.left - 180),
          width: rect.width,
        },
      });
    };

    const handleRenderedMouseUp = () => {
      if (editingBlockId !== null) return;
      const domSel = window.getSelection();
      if (!domSel || domSel.isCollapsed) {
        return;
      }
      const selectedStr = domSel.toString().trim();
      if (selectedStr.length < 3) {
        return;
      }
      if (
        paperRef.current &&
        domSel.anchorNode &&
        !paperRef.current.contains(domSel.anchorNode)
      ) {
        return;
      }

      const range = domSel.getRangeAt(0);
      const rect = range.getBoundingClientRect();

      let startOffset: number | undefined;
      let endOffset: number | undefined;

      const anchorEl =
        domSel.anchorNode instanceof HTMLElement
          ? domSel.anchorNode
          : domSel.anchorNode?.parentElement;
      const blockWrapper = anchorEl?.closest("[data-block-start]");
      if (blockWrapper) {
        const bStart = Number(blockWrapper.getAttribute("data-block-start"));
        const bEnd = Number(blockWrapper.getAttribute("data-block-end"));
        if (!Number.isNaN(bStart) && !Number.isNaN(bEnd)) {
          const blockSlice = content.slice(bStart, bEnd);
          const localIdx = blockSlice.indexOf(selectedStr);
          if (localIdx !== -1) {
            startOffset = bStart + localIdx;
            endOffset = startOffset + selectedStr.length;
          }
        }
      }

      onSelectionChange({
        text: selectedStr,
        startOffset,
        endOffset,
        anchorRect: {
          top: rect.top,
          left: rect.left,
          width: rect.width,
        },
      });
    };

    const syncRawCaretAndSelection = () => {
      const ta = rawTextareaRef.current;
      if (!ta) return;
      const start = ta.selectionStart ?? 0;
      const end = ta.selectionEnd ?? 0;
      rawCaretRef.current = end;

      if (end - start < 3) {
        return;
      }
      const selectedText = content.slice(start, end);
      if (!selectedText.trim()) return;

      const rect = ta.getBoundingClientRect();
      onSelectionChange({
        text: selectedText,
        startOffset: start,
        endOffset: end,
        anchorRect: {
          top: Math.max(88, rect.top + 36),
          left: rect.left + 40,
          width: 240,
        },
      });
    };

    const renderLiveDictationStrip = (contextLabel?: string) => {
      if (!isRecording && !volatileSpeech) return null;
      return (
        <div className="live-dictation-strip" ref={activeDictationAnchorRef}>
          <div className="live-dictation-indicator">
            <span className="pulse-dot" />
            <Mic size={14} />
            <span>
              {contextLabel
                ? `${contextLabel} · ${sttStatusText || "Hört zu…"}`
                : sttStatusText || "Spricht aufs Blatt…"}
            </span>
          </div>
          {volatileSpeech ? (
            <p className="volatile-words">{volatileSpeech}</p>
          ) : (
            <p className="volatile-placeholder">
              Ich höre zu – sprich einfach frei drauflos…
            </p>
          )}
        </div>
      );
    };

    const renderPinnedMarker = (block: PaperBlock) => {
      if (pinnedBlockId !== block.id || editingBlockId !== null) return null;
      return (
        <div className="dictation-pin-banner">
          <div className="dictation-pin-title">
            <Mic size={13} />
            <span>Einfügemarke fürs Mikrofon – neue Sätze erscheinen hier</span>
            <button
              type="button"
              className="pin-clear-btn"
              onClick={() => {
                setPinnedBlockId(null);
                pinnedOffsetRef.current = null;
              }}
              title="Wieder normal am Blattende einfügen"
            >
              <X size={12} />
              <span>Ans Blattende zurücksetzen</span>
            </button>
          </div>
          {renderLiveDictationStrip("An Einfügemarke")}
        </div>
      );
    };

    const renderBlock = (block: PaperBlock) => {
      switch (block.kind) {
        case "prose": {
          const isEditingThis = editingBlockId === block.id;
          if (isEditingThis) {
            return (
              <div key={block.id} className="inline-prose-editor">
                <textarea
                  ref={inlineTextareaRef}
                  value={editingDraft}
                  onChange={(e) => {
                    setEditingDraft(e.target.value);
                    inlineCaretRef.current = e.target.selectionEnd;
                  }}
                  onClick={(e) => {
                    inlineCaretRef.current = e.currentTarget.selectionEnd;
                  }}
                  onKeyUp={(e) => {
                    inlineCaretRef.current = e.currentTarget.selectionEnd;
                  }}
                  onSelect={(e) => {
                    inlineCaretRef.current = e.currentTarget.selectionEnd;
                  }}
                  rows={1}
                  autoFocus
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                      e.preventDefault();
                      commitInlineEdit(block);
                    } else if (e.key === "Escape") {
                      setEditingBlockId(null);
                      inlineCaretRef.current = null;
                    }
                  }}
                />
                {renderLiveDictationStrip("Fügt direkt an deiner Cursor-Position ein")}
                <div className="inline-prose-actions">
                  <span className="inline-hint">
                    🎤 Mikrofon fügt direkt am blinkenden Cursor ein · ⌘ + Enter
                    zum Übernehmen
                  </span>
                  <button
                    type="button"
                    className="primary-small-btn"
                    onClick={() => commitInlineEdit(block)}
                  >
                    <Check size={13} />
                    <span>Fertig</span>
                  </button>
                </div>
              </div>
            );
          }

          if (!block.raw.trim()) {
            if (blocks.length === 1) {
              return (
                <div
                  key={block.id}
                  className="empty-paper-placeholder"
                  onClick={() => startInlineEdit(block)}
                >
                  <p>
                    Dieses Blatt ist bereit. Klicke unten auf das{" "}
                    <strong>Mikrofon</strong> und sprich frei drauflos – oder
                    klicke hier, um direkt zu tippen.
                  </p>
                </div>
              );
            }
            return null;
          }

          const htmlReady = preprocessCallouts(block.raw);
          return (
            <div key={block.id}>
              <div
                className="prose-section-wrap"
                data-block-start={block.startOffset}
                data-block-end={block.endOffset}
                onDoubleClick={() => startInlineEdit(block)}
              >
                <div className="prose-hover-controls">
                  <button
                    type="button"
                    className={`prose-mini-btn ${
                      pinnedBlockId === block.id ? "active-pin" : ""
                    }`}
                    onClick={() => pinDictationAfterBlock(block)}
                    title="Unter diesem Abschnitt per Mikrofon weiterdiktieren"
                  >
                    <Mic size={12} />
                  </button>
                  <button
                    type="button"
                    className="prose-mini-btn"
                    onClick={(e) => triggerPromptForBlock(block, e.currentTarget)}
                    title="Diesen Abschnitt per KI-Prompt aufbereiten"
                  >
                    <Sparkles size={12} />
                  </button>
                  <button
                    type="button"
                    className="prose-mini-btn"
                    onClick={() => startInlineEdit(block)}
                    title="Abschnitt direkt bearbeiten & am Cursor diktieren (oder Doppelklick)"
                  >
                    <Pencil size={12} />
                  </button>
                </div>
                <div className="paper-markdown">
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm, remarkMath]}
                    rehypePlugins={[rehypeRaw, rehypeKatex]}
                    components={{
                      code({ className, children, ...props }) {
                        const rawText = String(children ?? "");
                        const trimmed = rawText.trim();
                        const isBlock =
                          Boolean(className?.startsWith("language-")) ||
                          rawText.includes("\n");
                        if (!isBlock && trimmed.startsWith("[") && trimmed.endsWith("]")) {
                          const inner = trimmed.slice(1, -1).trim();
                          if (/^(Quelle|PDF|Kapitel|Skript|Studienbrief|LE\b)/i.test(inner)) {
                            return (
                              <span
                                className="source-cite-badge cite-script"
                                title="Belegt aus deinen hinterlegten Lernquellen"
                              >
                                {inner}
                              </span>
                            );
                          }
                          if (/^(Ergänzung|Web-Recherche|Transfer)/i.test(inner)) {
                            return (
                              <span
                                className="source-cite-badge cite-external"
                                title="Ergänzendes Modell- oder Web-Wissen"
                              >
                                {inner}
                              </span>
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
                </div>
              </div>
              {renderPinnedMarker(block)}
            </div>
          );
        }

        case "mermaid":
          return (
            <div
              key={block.id}
              data-block-start={block.startOffset}
              data-block-end={block.endOffset}
            >
              <MermaidBlock
                code={block.code}
                onUpdateCode={(next) => handleUpdateSpecialBlock(block, next)}
                onPromptBlock={(el) => triggerPromptForBlock(block, el)}
              />
              {renderPinnedMarker(block)}
            </div>
          );

        case "svg":
          return (
            <div
              key={block.id}
              data-block-start={block.startOffset}
              data-block-end={block.endOffset}
            >
              <SvgSketchBlock
                code={block.code}
                onUpdateCode={(next) => handleUpdateSpecialBlock(block, next)}
                onPromptBlock={(el) => triggerPromptForBlock(block, el)}
              />
              {renderPinnedMarker(block)}
            </div>
          );

        case "excalidraw":
          return (
            <div
              key={block.id}
              data-block-start={block.startOffset}
              data-block-end={block.endOffset}
            >
              <ExcalidrawBlock
                code={block.code}
                onUpdateCode={(next) => handleUpdateSpecialBlock(block, next)}
                onPromptBlock={(el) => triggerPromptForBlock(block, el)}
              />
              {renderPinnedMarker(block)}
            </div>
          );

        default: {
          const _exhaustive: never = block;
          return _exhaustive;
        }
      }
    };

    const showBottomDictationStrip =
      viewMode === "raw" ||
      (editingBlockId === null && pinnedBlockId === null);

    return (
      <div
        ref={deskRef}
        className="desk-scroll-area"
        onClick={() => onSelectionChange(null)}
      >
        <article
          ref={paperRef}
          className="paper-sheet"
          onMouseUp={viewMode === "paper" ? handleRenderedMouseUp : undefined}
          onClick={(e) => e.stopPropagation()}
        >
          {viewMode === "raw" ? (
            <textarea
              ref={rawTextareaRef}
              className="raw-paper-textarea"
              rows={1}
              value={content}
              onChange={(e) => {
                rawCaretRef.current = e.target.selectionEnd;
                onChangeContent(e.target.value);
              }}
              onClick={syncRawCaretAndSelection}
              onMouseUp={syncRawCaretAndSelection}
              onKeyUp={syncRawCaretAndSelection}
              onSelect={syncRawCaretAndSelection}
              placeholder="Sprich über das Mikrofon ein (fügt direkt am Cursor ein) oder schreibe frei aufs Blatt…"
            />
          ) : (
            <div className="paper-blocks-flow">
              {blocks.map((b) => renderBlock(b))}
            </div>
          )}

          {showBottomDictationStrip &&
            renderLiveDictationStrip(
              viewMode === "raw" && rawCaretRef.current !== null
                ? "Fügt direkt an deiner Cursor-Position ein"
                : undefined
            )}
        </article>
      </div>
    );
  }
);
