import { useEffect, useRef, useState } from "react";
import {
  Sparkles,
  Table2,
  GitBranch,
  PenTool,
  Shapes,
  Lightbulb,
  HelpCircle,
  Send,
  X,
  Loader2,
} from "lucide-react";
import type {
  EnabledElements,
  EnrichmentMode,
  SelectionState,
} from "../types";

interface SelectionPromptPopoverProps {
  selection: SelectionState;
  mode: EnrichmentMode;
  enabledElements: EnabledElements;
  busy: boolean;
  onSubmit: (prompt: string) => void;
  onClose: () => void;
}

const QUICK_PROMPTS: Array<{
  key: keyof EnabledElements;
  label: string;
  icon: typeof Table2;
  prompt: string;
}> = [
  {
    key: "tables",
    label: "Als Tabelle",
    icon: Table2,
    prompt:
      "Bereite diesen Abschnitt als übersichtliche Markdown-Vergleichstabelle auf.",
  },
  {
    key: "mermaid",
    label: "Flowdiagramm",
    icon: GitBranch,
    prompt:
      "Behalte die Kernaussage und ergänze direkt darunter ein klares Mermaid-Flowchart zu diesem Ablauf.",
  },
  {
    key: "svgSketches",
    label: "SVG-Skizze",
    icon: Shapes,
    prompt:
      "Ergänze zu diesem Abschnitt eine anschauliche, beschriftete SVG-Konzeptskizze.",
  },
  {
    key: "excalidraw",
    label: "Excalidraw-Skizze",
    icon: PenTool,
    prompt:
      "Erstelle zu diesem Abschnitt eine handgezeichnete Excalidraw-Skizze mit den wichtigsten Begriffen und Pfeilen.",
  },
  {
    key: "callouts",
    label: "Merksatz & Formel",
    icon: Lightbulb,
    prompt:
      "Fasse die Kernaussage in einer prägnanten [!merksatz]-Box zusammen und stelle relevante Formeln sauber in LaTeX dar.",
  },
  {
    key: "activeRecallQuiz",
    label: "Selbsttest-Fragen",
    icon: HelpCircle,
    prompt:
      "Ergänze zu diesem Abschnitt 2 aufklappbare Active-Recall-Prüfungsfragen (<details>).",
  },
];

export function SelectionPromptPopover({
  selection,
  mode,
  enabledElements,
  busy,
  onSubmit,
  onClose,
}: SelectionPromptPopoverProps) {
  const [customPrompt, setCustomPrompt] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 40);
    return () => window.clearTimeout(timer);
  }, [selection.text]);

  const clampedLeft = Math.max(
    18,
    Math.min(window.innerWidth - 520, selection.anchorRect.left)
  );
  const clampedTop = Math.max(16, selection.anchorRect.top - 12);

  const previewSnippet =
    selection.text.length > 90
      ? `${selection.text.slice(0, 90).trim()}…`
      : selection.text.trim();

  const visiblePrompts = QUICK_PROMPTS.filter(
    (item) => enabledElements[item.key]
  );

  return (
    <div
      className="selection-popover"
      style={{
        top: clampedTop,
        left: clampedLeft,
      }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="selection-popover-header">
        <div className="selection-popover-title">
          <Sparkles size={14} className="accent-icon" />
          <span>Markierten Bereich aufbereiten</span>
          <span className="selection-mode-tag">
            {mode === "structure_only"
              ? "Nur eigene Worte"
              : "Strukturieren & ergänzen"}
          </span>
        </div>
        <button
          type="button"
          className="icon-close-btn"
          onClick={onClose}
          disabled={busy}
          aria-label="Schließen"
        >
          <X size={14} />
        </button>
      </div>

      <div className="selection-snippet">„{previewSnippet}“</div>

      {visiblePrompts.length > 0 && (
        <div className="selection-quick-chips">
          {visiblePrompts.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                type="button"
                className="quick-prompt-chip"
                disabled={busy}
                onClick={() => onSubmit(item.prompt)}
              >
                <Icon size={12} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      )}

      <form
        className="selection-prompt-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!customPrompt.trim() || busy) return;
          onSubmit(customPrompt.trim());
        }}
      >
        <input
          ref={inputRef}
          type="text"
          value={customPrompt}
          onChange={(e) => setCustomPrompt(e.target.value)}
          placeholder="Eigener Prompt für diesen Bereich (z. B. „Erkläre einfacher mit Beispiel“)…"
          disabled={busy}
        />
        <button
          type="submit"
          className="selection-send-btn"
          disabled={!customPrompt.trim() || busy}
        >
          {busy ? <Loader2 size={14} className="spin" /> : <Send size={14} />}
        </button>
      </form>
    </div>
  );
}
