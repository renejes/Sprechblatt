import { useEffect, useId, useState } from "react";
import mermaid from "mermaid";
import { Code2, Sparkles, Check } from "lucide-react";

let mermaidInitialized = false;

function ensureMermaidInit(): void {
  if (mermaidInitialized) return;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "loose",
    theme: "neutral",
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif",
  });
  mermaidInitialized = true;
}

interface MermaidBlockProps {
  code: string;
  onUpdateCode: (nextCode: string) => void;
  onPromptBlock: (anchorEl: HTMLElement) => void;
}

export function MermaidBlock({
  code,
  onUpdateCode,
  onPromptBlock,
}: MermaidBlockProps) {
  const reactId = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [svgHtml, setSvgHtml] = useState<string>("");
  const [renderError, setRenderError] = useState<string | null>(null);
  const [editing, setEditing] = useState<boolean>(false);
  const [draft, setDraft] = useState<string>(code);

  useEffect(() => {
    setDraft(code);
  }, [code]);

  useEffect(() => {
    let cancelled = false;
    ensureMermaidInit();

    async function renderDiagram() {
      if (!code.trim()) {
        setSvgHtml("");
        setRenderError(null);
        return;
      }
      try {
        const renderId = `mmd-${reactId}-${Date.now()}`;
        const { svg } = await mermaid.render(renderId, code.trim());
        if (!cancelled) {
          setSvgHtml(svg);
          setRenderError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setRenderError(
            err instanceof Error ? err.message : "Diagramm-Syntaxfehler"
          );
        }
      }
    }

    renderDiagram();
    return () => {
      cancelled = true;
    };
  }, [code, reactId]);

  const handleSave = () => {
    onUpdateCode(draft);
    setEditing(false);
  };

  return (
    <div className="visual-block mermaid-block">
      <div className="visual-block-toolbar">
        <span className="visual-block-badge">Ablaufdiagramm · Mermaid</span>
        <div className="visual-block-actions">
          <button
            type="button"
            className="ghost-chip"
            onClick={(e) => onPromptBlock(e.currentTarget)}
            title="Dieses Diagramm per KI-Prompt anpassen"
          >
            <Sparkles size={13} />
            <span>KI-Prompt</span>
          </button>
          <button
            type="button"
            className="ghost-chip"
            onClick={() => setEditing((v) => !v)}
          >
            <Code2 size={13} />
            <span>{editing ? "Vorschau" : "Code"}</span>
          </button>
        </div>
      </div>

      {editing ? (
        <div className="visual-code-editor">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={Math.max(5, draft.split("\n").length + 1)}
            spellCheck={false}
          />
          <div className="visual-code-footer">
            <button
              type="button"
              className="primary-small-btn"
              onClick={handleSave}
            >
              <Check size={14} />
              <span>Übernehmen</span>
            </button>
          </div>
        </div>
      ) : renderError ? (
        <div className="visual-error-box">
          <p>Mermaid-Diagramm konnte nicht gerendert werden: {renderError}</p>
          <pre>{code}</pre>
        </div>
      ) : (
        <div
          className="mermaid-svg-stage"
          dangerouslySetInnerHTML={{ __html: svgHtml }}
        />
      )}
    </div>
  );
}
