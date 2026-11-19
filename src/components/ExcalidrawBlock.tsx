import { useEffect, useMemo, useRef, useState } from "react";
import { Excalidraw, restoreElements } from "@excalidraw/excalidraw";
import { Maximize2, Minimize2, Sparkles } from "lucide-react";

interface ExcalidrawBlockProps {
  code: string;
  onUpdateCode: (nextCode: string) => void;
  onPromptBlock: (anchorEl: HTMLElement) => void;
}

interface ParsedScene {
  elements: ReturnType<typeof restoreElements>;
  error: string | null;
}

function parseExcalidrawJson(raw: string): ParsedScene {
  try {
    const parsed = JSON.parse(raw.trim());
    const rawElements = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.elements)
      ? parsed.elements
      : [];
    const hydrated = restoreElements(rawElements, null);
    return { elements: hydrated, error: null };
  } catch (err) {
    return {
      elements: [],
      error: err instanceof Error ? err.message : "Ungültiges Excalidraw-JSON",
    };
  }
}

export function ExcalidrawBlock({
  code,
  onUpdateCode,
  onPromptBlock,
}: ExcalidrawBlockProps) {
  const [expanded, setExpanded] = useState(false);
  const lastSavedRef = useRef<string>(code.trim());
  const debounceTimerRef = useRef<number | null>(null);

  useEffect(() => {
    lastSavedRef.current = code.trim();
  }, [code]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  const scene = useMemo(() => parseExcalidrawJson(code), [code]);

  return (
    <div
      className={`visual-block excalidraw-block ${
        expanded ? "excalidraw-expanded" : ""
      }`}
    >
      <div className="visual-block-toolbar">
        <span className="visual-block-badge">
          Handskizze · Excalidraw (interaktiv mit Maus bearbeitbar)
        </span>
        <div className="visual-block-actions">
          <button
            type="button"
            className="ghost-chip"
            onClick={(e) => onPromptBlock(e.currentTarget)}
            title="Diese Excalidraw-Skizze per KI-Prompt anpassen"
          >
            <Sparkles size={13} />
            <span>KI-Prompt</span>
          </button>
          <button
            type="button"
            className="ghost-chip"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            <span>{expanded ? "Kompakt" : "Vergrößern"}</span>
          </button>
        </div>
      </div>

      {scene.error ? (
        <div className="visual-error-box">
          <p>Excalidraw-Skizze konnte nicht gelesen werden: {scene.error}</p>
          <pre>{code}</pre>
        </div>
      ) : (
        <div
          className="excalidraw-canvas-wrap"
          style={{ height: expanded ? 540 : 320 }}
        >
          <Excalidraw
            initialData={{
              elements: scene.elements,
              appState: {
                viewBackgroundColor: "#ffffff",
                currentItemFontFamily: 1,
              },
              scrollToContent: true,
            }}
            UIOptions={{
              canvasActions: {
                changeViewBackgroundColor: false,
                loadScene: false,
                saveToActiveFile: false,
                export: false,
              },
            }}
            onChange={(elements) => {
              if (debounceTimerRef.current !== null) {
                window.clearTimeout(debounceTimerRef.current);
              }
              debounceTimerRef.current = window.setTimeout(() => {
                const activeElements = elements.filter((el) => !el.isDeleted);
                const nextJson = JSON.stringify({
                  type: "excalidraw",
                  version: 2,
                  elements: activeElements,
                });
                if (nextJson !== lastSavedRef.current) {
                  lastSavedRef.current = nextJson;
                  onUpdateCode(nextJson);
                }
              }, 700);
            }}
          />
        </div>
      )}
    </div>
  );
}
