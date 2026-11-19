import { useEffect, useState } from "react";
import { Code2, Sparkles, Check } from "lucide-react";

interface SvgSketchBlockProps {
  code: string;
  onUpdateCode: (nextCode: string) => void;
  onPromptBlock: (anchorEl: HTMLElement) => void;
}

function sanitizeSvg(raw: string): string {
  // Strip any <script> tags or inline event handlers while keeping clean SVG drawing primitives
  return raw
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, "")
    .replace(/\son[a-z]+\s*=\s*'[^']*'/gi, "")
    .trim();
}

export function SvgSketchBlock({
  code,
  onUpdateCode,
  onPromptBlock,
}: SvgSketchBlockProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(code);

  useEffect(() => {
    setDraft(code);
  }, [code]);

  const cleanSvg = sanitizeSvg(code);

  return (
    <div className="visual-block svg-sketch-block">
      <div className="visual-block-toolbar">
        <span className="visual-block-badge">Konzeptskizze · SVG</span>
        <div className="visual-block-actions">
          <button
            type="button"
            className="ghost-chip"
            onClick={(e) => onPromptBlock(e.currentTarget)}
            title="Diese Skizze per KI-Prompt überarbeiten"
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
            <span>{editing ? "Skizze" : "SVG-Code"}</span>
          </button>
        </div>
      </div>

      {editing ? (
        <div className="visual-code-editor">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={Math.max(6, draft.split("\n").length + 1)}
            spellCheck={false}
          />
          <div className="visual-code-footer">
            <button
              type="button"
              className="primary-small-btn"
              onClick={() => {
                onUpdateCode(draft);
                setEditing(false);
              }}
            >
              <Check size={14} />
              <span>Übernehmen</span>
            </button>
          </div>
        </div>
      ) : (
        <div
          className="svg-sketch-stage"
          dangerouslySetInnerHTML={{ __html: cleanSvg }}
        />
      )}
    </div>
  );
}
