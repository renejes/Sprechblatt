import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  Check,
  Eye,
  FileSpreadsheet,
  FileText,
  Globe,
  Loader2,
  Paperclip,
  Pencil,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type {
  GroundingMode,
  NoteSourcesBundle,
  SourceItem,
  SourceKind,
  SourceScope,
} from "../types";
import {
  addPdfSource,
  addTextSource,
  addUrlSource,
  deleteSource,
  pickPdfFiles,
  readSourceContent,
  setNoteGroundingMode,
  toggleSourceForNote,
  updateTextSource,
} from "../api";

interface SourcesDrawerProps {
  open: boolean;
  notebookId: string;
  notebookTitle: string;
  noteId: string;
  noteTitle: string;
  bundle: NoteSourcesBundle | null;
  onClose: () => void;
  onBundleChange: (next: NoteSourcesBundle) => void;
  onNotify: (tone: "info" | "error" | "success", text: string) => void;
}

type AddTab = "text" | "pdf" | "url";

function formatWordEstimate(charCount: number): string {
  if (charCount <= 0) return "Live-Abruf";
  const words = Math.max(1, Math.round(charCount / 6));
  return `~${words.toLocaleString("de-DE")} Wörter`;
}

function renderKindIcon(kind: SourceKind) {
  switch (kind) {
    case "text":
      return <FileText size={14} />;
    case "pdf":
      return <FileSpreadsheet size={14} />;
    case "url":
      return <Globe size={14} />;
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

function renderKindBadge(item: SourceItem): string {
  switch (item.kind) {
    case "text":
      return `Rohtext · ${formatWordEstimate(item.charCount)}`;
    case "pdf":
      return item.pageCount
        ? `PDF · ${item.pageCount} Seiten`
        : `PDF · ${formatWordEstimate(item.charCount)}`;
    case "url":
      return item.charCount > 0
        ? `Weblink · gecacht (${formatWordEstimate(item.charCount)})`
        : "Weblink · Live-Abruf";
    default: {
      const _exhaustive: never = item.kind;
      return _exhaustive;
    }
  }
}

export function SourcesDrawer({
  open,
  notebookId,
  notebookTitle,
  noteId,
  noteTitle,
  bundle,
  onClose,
  onBundleChange,
  onNotify,
}: SourcesDrawerProps) {
  const [addTab, setAddTab] = useState<AddTab>("text");
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState("");

  // Text / SRH Chapter state
  const [textScope, setTextScope] = useState<SourceScope>("note");
  const [textTitle, setTextTitle] = useState("");
  const [textBody, setTextBody] = useState("");
  const textAreaRef = useRef<HTMLTextAreaElement | null>(null);

  // PDF state
  const [pdfScope, setPdfScope] = useState<SourceScope>("notebook");

  // URL state
  const [urlScope, setUrlScope] = useState<SourceScope>("note");
  const [urlValue, setUrlValue] = useState("");
  const [urlTitle, setUrlTitle] = useState("");

  // Inspect / Edit existing source state
  const [inspectingSource, setInspectingSource] = useState<SourceItem | null>(
    null
  );
  const [inspectContent, setInspectContent] = useState("");
  const [inspectTitle, setInspectTitle] = useState("");
  const [inspectLoading, setInspectLoading] = useState(false);

  const sources = bundle?.sources ?? [];
  const noteSources = useMemo(
    () => sources.filter((s) => s.scope === "note"),
    [sources]
  );
  const notebookSources = useMemo(
    () => sources.filter((s) => s.scope === "notebook"),
    [sources]
  );
  const activeCount = useMemo(
    () => sources.filter((s) => s.enabled).length,
    [sources]
  );

  const suggestedChapterTitle = useMemo(() => {
    const existingTextCount = sources.filter(
      (s) => s.kind === "text" && s.scope === textScope
    ).length;
    return `Kapitel ${existingTextCount + 1}`;
  }, [sources, textScope]);

  useEffect(() => {
    if (!open) {
      setInspectingSource(null);
    }
  }, [open]);

  if (!open) return null;

  const effectiveMode: GroundingMode = bundle?.effectiveMode ?? "open_web";
  const selectedModeCard: GroundingMode =
    bundle?.configuredMode ??
    (activeCount > 0 ? "strict_sources" : "open_web");

  const handleSelectMode = async (mode: GroundingMode) => {
    try {
      const updated = await setNoteGroundingMode({
        notebookId,
        noteId,
        mode,
      });
      onBundleChange(updated);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : String(err));
    }
  };

  const handleSaveTextSource = async (keepAddingNext: boolean) => {
    if (!textBody.trim()) {
      onNotify("info", "Bitte füge zuerst den Kapitel- oder Quelltext ein.");
      return;
    }
    const finalTitle = textTitle.trim() || suggestedChapterTitle;
    setBusy(true);
    setBusyLabel("Speichere Textquelle…");
    try {
      const updated = await addTextSource({
        notebookId,
        noteId,
        scope: textScope,
        title: finalTitle,
        content: textBody,
      });
      onBundleChange(updated);
      setTextBody("");
      if (keepAddingNext) {
        const nextNum =
          updated.sources.filter(
            (s) => s.kind === "text" && s.scope === textScope
          ).length + 1;
        setTextTitle(`Kapitel ${nextNum}: `);
        onNotify(
          "success",
          `„${finalTitle}“ gespeichert – bereit für Kapitel ${nextNum}.`
        );
        window.requestAnimationFrame(() => {
          textAreaRef.current?.focus();
        });
      } else {
        setTextTitle("");
        onNotify("success", `Quelle „${finalTitle}“ hinzugefügt.`);
      }
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setBusyLabel("");
    }
  };

  const handlePickPdfs = async () => {
    try {
      const files = await pickPdfFiles();
      if (files.length === 0) return;

      setBusy(true);
      let latestBundle: NoteSourcesBundle | null = null;
      for (let i = 0; i < files.length; i += 1) {
        const filePath = files[i];
        const shortName = filePath.split(/[\\/]/).pop() ?? "PDF";
        setBusyLabel(
          `Extrahiere PDF (${i + 1}/${files.length}): ${shortName}…`
        );
        latestBundle = await addPdfSource({
          notebookId,
          noteId,
          scope: pdfScope,
          pdfPath: filePath,
        });
      }
      if (latestBundle) {
        onBundleChange(latestBundle);
        onNotify(
          "success",
          files.length === 1
            ? "PDF-Quelle wurde seitenweise indexiert."
            : `${files.length} PDF-Quellen wurden seitenweise indexiert.`
        );
      }
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setBusyLabel("");
    }
  };

  const handleAddUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlValue.trim()) return;
    setBusy(true);
    setBusyLabel("Lade & verknüpfe Webquelle…");
    try {
      const updated = await addUrlSource({
        notebookId,
        noteId,
        scope: urlScope,
        url: urlValue.trim(),
        customTitle: urlTitle.trim() || null,
      });
      onBundleChange(updated);
      setUrlValue("");
      setUrlTitle("");
      onNotify("success", "Weblink als Quelle hinterlegt.");
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setBusyLabel("");
    }
  };

  const handleToggleSource = async (item: SourceItem) => {
    try {
      const updated = await toggleSourceForNote({
        notebookId,
        noteId,
        sourceId: item.id,
        enabled: !item.enabled,
      });
      onBundleChange(updated);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteSource = async (item: SourceItem) => {
    try {
      const updated = await deleteSource({
        notebookId,
        noteId,
        sourceId: item.id,
      });
      if (inspectingSource?.id === item.id) {
        setInspectingSource(null);
      }
      onBundleChange(updated);
      onNotify("info", `Quelle „${item.title}“ entfernt.`);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : String(err));
    }
  };

  const handleOpenInspect = async (item: SourceItem) => {
    setInspectingSource(item);
    setInspectTitle(item.title);
    setInspectLoading(true);
    try {
      const raw = await readSourceContent(notebookId, item.id);
      setInspectContent(raw);
    } catch (err) {
      setInspectContent(
        err instanceof Error ? err.message : "Inhalt konnte nicht geladen werden."
      );
    } finally {
      setInspectLoading(false);
    }
  };

  const handleSaveEditedSource = async () => {
    if (!inspectingSource || inspectingSource.kind !== "text") return;
    setBusy(true);
    setBusyLabel("Aktualisiere Quelle…");
    try {
      const updated = await updateTextSource({
        notebookId,
        noteId,
        sourceId: inspectingSource.id,
        title: inspectTitle,
        content: inspectContent,
      });
      onBundleChange(updated);
      setInspectingSource(null);
      onNotify("success", "Textquelle aktualisiert.");
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setBusyLabel("");
    }
  };

  const renderSourceRow = (item: SourceItem) => (
    <div
      key={item.id}
      className={`source-item-card ${item.enabled ? "enabled" : "muted"}`}
    >
      <label className="source-check-col" title="Für dieses Notizblatt aktivieren/deaktivieren">
        <input
          type="checkbox"
          checked={item.enabled}
          onChange={() => handleToggleSource(item)}
        />
      </label>

      <div className="source-main-col" onClick={() => handleOpenInspect(item)}>
        <div className="source-title-row">
          <span className="source-kind-icon">{renderKindIcon(item.kind)}</span>
          <strong className="truncate">{item.title}</strong>
        </div>
        <div className="source-meta-row">
          <span className="source-meta-pill">{renderKindBadge(item)}</span>
          {item.scope === "notebook" && (
            <span className="source-scope-pill">Modul-weit</span>
          )}
        </div>
        {item.preview && <p className="source-preview-text">{item.preview}</p>}
      </div>

      <div className="source-actions-col">
        <button
          type="button"
          className="icon-btn"
          onClick={() => handleOpenInspect(item)}
          title={
            item.kind === "text"
              ? "Quelltext ansehen oder bearbeiten"
              : "Extrahierten Inhalt ansehen"
          }
        >
          {item.kind === "text" ? <Pencil size={13} /> : <Eye size={13} />}
        </button>
        <button
          type="button"
          className="icon-btn source-del-btn"
          onClick={() => handleDeleteSource(item)}
          title="Quelle löschen"
        >
          <Trash2 size={13} />
        </button>
      </div>
    </div>
  );

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside
        className="sources-drawer"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="drawer-header">
          <div className="drawer-title">
            <Paperclip size={16} className="accent-icon" />
            <div>
              <div>Quellen &amp; Grounding</div>
              <div className="drawer-subtitle">
                Blatt: <strong>{noteTitle}</strong> · Notizbuch:{" "}
                <span>{notebookTitle}</span>
              </div>
            </div>
          </div>
          <button type="button" className="icon-close-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="drawer-body sources-drawer-body">
          {/* Inspector / Editor View if a source is open */}
          {inspectingSource ? (
            <div className="source-inspector-panel">
              <div className="source-inspector-top">
                <button
                  type="button"
                  className="ghost-chip"
                  onClick={() => setInspectingSource(null)}
                >
                  ← Zurück zur Quellenliste
                </button>
                <span className="source-meta-pill">
                  {renderKindBadge(inspectingSource)}
                </span>
              </div>

              {inspectingSource.kind === "text" ? (
                <>
                  <label className="field-label">
                    Titel der Quelle
                    <input
                      type="text"
                      value={inspectTitle}
                      onChange={(e) => setInspectTitle(e.target.value)}
                    />
                  </label>
                  <label className="field-label">
                    Hinterlegter Kapitel- / Rohtext
                    <textarea
                      className="source-paste-textarea tall"
                      value={inspectContent}
                      onChange={(e) => setInspectContent(e.target.value)}
                      disabled={inspectLoading}
                    />
                  </label>
                  <div className="source-form-actions">
                    <button
                      type="button"
                      className="ghost-btn"
                      onClick={() => setInspectingSource(null)}
                    >
                      Abbrechen
                    </button>
                    <button
                      type="button"
                      className="primary-btn"
                      onClick={handleSaveEditedSource}
                      disabled={busy || inspectLoading}
                    >
                      <Check size={14} />
                      <span>Änderungen speichern</span>
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <h4 className="inspector-readonly-title">
                    {inspectingSource.title}
                  </h4>
                  {inspectLoading ? (
                    <div className="empty-drawer-state">
                      <Loader2 size={18} className="spin" />
                    </div>
                  ) : (
                    <pre className="raw-transcript-box inspector-scroll-box">
                      {inspectContent}
                    </pre>
                  )}
                </>
              )}
            </div>
          ) : (
            <>
              {/* 1. Grounding Mode Switcher */}
              <section className="sources-block">
                <div className="sources-block-label">
                  1. Grounding-Verhalten für dieses Blatt
                </div>
                <div className="grounding-mode-grid">
                  <button
                    type="button"
                    className={`grounding-mode-card ${
                      selectedModeCard === "strict_sources" ? "selected" : ""
                    }`}
                    onClick={() => handleSelectMode("strict_sources")}
                  >
                    <div className="g-mode-top">
                      <ShieldCheck size={15} />
                      <strong>Strikt nur Quellen</strong>
                    </div>
                    <p>
                      Klausur-Modus: Definitionen &amp; Korrekturen ausschließlich
                      aus deinen aktiven Quellen. Keine Web-Suche.
                    </p>
                  </button>

                  <button
                    type="button"
                    className={`grounding-mode-card ${
                      selectedModeCard === "sources_plus_model" ? "selected" : ""
                    }`}
                    onClick={() => handleSelectMode("sources_plus_model")}
                  >
                    <div className="g-mode-top">
                      <Sparkles size={15} />
                      <strong>Quellen + Modell/Web</strong>
                    </div>
                    <p>
                      Skript hat Vorrang für Prüfungsstoff; KI darf Beispiele &amp;
                      Eselsbrücken ergänzen (klar markiert).
                    </p>
                  </button>

                  <button
                    type="button"
                    className={`grounding-mode-card ${
                      selectedModeCard === "open_web" ? "selected" : ""
                    }`}
                    onClick={() => handleSelectMode("open_web")}
                  >
                    <div className="g-mode-top">
                      <Globe size={15} />
                      <strong>Offen (Modell + Web)</strong>
                    </div>
                    <p>
                      Kein Quellen-Zwang: Ergänzt frei mit Modellwissen und
                      aktiver Internet-Recherche.
                    </p>
                  </button>
                </div>

                {activeCount === 0 && (
                  <div className="grounding-status-note">
                    Aktuell ist noch keine Quelle angehängt – das Blatt nutzt
                    daher automatisch <strong>Offen (Modell + Web-Recherche)</strong>.
                    Sobald du unten ein SRH-Kapitel, PDF oder einen Link
                    hinzufügst, greift dein Quellen-Grounding.
                  </div>
                )}

                {activeCount > 0 && effectiveMode === "open_web" && (
                  <div className="grounding-status-note">
                    Hinweis: Du hast {activeCount} aktive Quelle
                    {activeCount === 1 ? "" : "n"}, stehst aber auf{" "}
                    <strong>Offen (Modell + Web)</strong>. Wechsle oben auf{" "}
                    <em>Strikt nur Quellen</em> oder <em>Quellen + Modell/Web</em>,
                    um ans Skript zu binden.
                  </div>
                )}
              </section>

              {/* 2. Add New Source */}
              <section className="sources-block add-source-box">
                <div className="sources-block-label">
                  2. Lernquelle hinzufügen
                </div>

                <div className="add-source-tabs">
                  <button
                    type="button"
                    className={addTab === "text" ? "active" : ""}
                    onClick={() => setAddTab("text")}
                  >
                    <FileText size={13} />
                    <span>Kapitel / Rohtext</span>
                  </button>
                  <button
                    type="button"
                    className={addTab === "pdf" ? "active" : ""}
                    onClick={() => setAddTab("pdf")}
                  >
                    <FileSpreadsheet size={13} />
                    <span>PDF-Studienbrief</span>
                  </button>
                  <button
                    type="button"
                    className={addTab === "url" ? "active" : ""}
                    onClick={() => setAddTab("url")}
                  >
                    <Globe size={13} />
                    <span>Weblink</span>
                  </button>
                </div>

                {busy && (
                  <div className="source-busy-strip">
                    <Loader2 size={14} className="spin" />
                    <span>{busyLabel || "Verarbeite Quelle…"}</span>
                  </div>
                )}

                {addTab === "text" && (
                  <div className="add-source-form">
                    <div className="scope-toggle-row">
                      <span>Gilt für:</span>
                      <div className="mini-scope-pills">
                        <button
                          type="button"
                          className={textScope === "note" ? "active" : ""}
                          onClick={() => setTextScope("note")}
                        >
                          Nur dieses Blatt
                        </button>
                        <button
                          type="button"
                          className={textScope === "notebook" ? "active" : ""}
                          onClick={() => setTextScope("notebook")}
                        >
                          Ganzes Notizbuch
                        </button>
                      </div>
                    </div>

                    <input
                      type="text"
                      className="source-input"
                      placeholder={`${suggestedChapterTitle} (z. B. Online-Lerneinheit Kapiteltitel)`}
                      value={textTitle}
                      onChange={(e) => setTextTitle(e.target.value)}
                    />

                    <textarea
                      ref={textAreaRef}
                      className="source-paste-textarea"
                      rows={5}
                      placeholder="Kopiere hier einfach den Rohtext eines Kapitels aus deinem SRH Online-Campus hinein (⌘ + V)…"
                      value={textBody}
                      onChange={(e) => setTextBody(e.target.value)}
                    />

                    <div className="source-form-footer">
                      <span className="char-counter">
                        {textBody.trim()
                          ? `${formatWordEstimate(textBody.trim().length)}`
                          : "Ideal für 3–6 Online-Kapitel nacheinander"}
                      </span>
                      <div className="source-form-actions">
                        <button
                          type="button"
                          className="ghost-btn"
                          disabled={busy || !textBody.trim()}
                          onClick={() => handleSaveTextSource(true)}
                          title="Speichert dieses Kapitel und bereitet sofort das Feld für das nächste Kapitel vor"
                        >
                          <Plus size={13} />
                          <span>Speichern &amp; nächstes Kapitel</span>
                        </button>
                        <button
                          type="button"
                          className="primary-btn"
                          disabled={busy || !textBody.trim()}
                          onClick={() => handleSaveTextSource(false)}
                        >
                          <Check size={14} />
                          <span>Hinzufügen</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {addTab === "pdf" && (
                  <div className="add-source-form">
                    <div className="scope-toggle-row">
                      <span>Gilt für:</span>
                      <div className="mini-scope-pills">
                        <button
                          type="button"
                          className={pdfScope === "notebook" ? "active" : ""}
                          onClick={() => setPdfScope("notebook")}
                        >
                          Ganzes Notizbuch (Empfohlen für Studienbriefe)
                        </button>
                        <button
                          type="button"
                          className={pdfScope === "note" ? "active" : ""}
                          onClick={() => setPdfScope("note")}
                        >
                          Nur dieses Blatt
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="pdf-dropzone-btn"
                      onClick={handlePickPdfs}
                      disabled={busy}
                    >
                      <Upload size={20} className="accent-icon" />
                      <strong>PDF-Studienbrief oder Folien auswählen…</strong>
                      <span>
                        Wird lokal auf deinem Mac seitenweise indexiert – inkl.
                        Seitenzahlen für Quellenangaben (z. B. [Quelle: Skript,
                        S. 18]).
                      </span>
                    </button>
                  </div>
                )}

                {addTab === "url" && (
                  <form className="add-source-form" onSubmit={handleAddUrl}>
                    <div className="scope-toggle-row">
                      <span>Gilt für:</span>
                      <div className="mini-scope-pills">
                        <button
                          type="button"
                          className={urlScope === "note" ? "active" : ""}
                          onClick={() => setUrlScope("note")}
                        >
                          Nur dieses Blatt
                        </button>
                        <button
                          type="button"
                          className={urlScope === "notebook" ? "active" : ""}
                          onClick={() => setUrlScope("notebook")}
                        >
                          Ganzes Notizbuch
                        </button>
                      </div>
                    </div>

                    <input
                      type="url"
                      className="source-input"
                      placeholder="https://… (öffentlich zugänglicher Artikel, Dokumentation, Gesetzestext)"
                      value={urlValue}
                      onChange={(e) => setUrlValue(e.target.value)}
                      required
                    />
                    <input
                      type="text"
                      className="source-input"
                      placeholder="Optionaler Kurztitel (sonst automatisch aus Webseite)"
                      value={urlTitle}
                      onChange={(e) => setUrlTitle(e.target.value)}
                    />
                    <div className="source-form-footer">
                      <span className="char-counter">
                        Hinweis: Für geschützte SRH-Seiten hinter Login nutze
                        „Kapitel / Rohtext“.
                      </span>
                      <button
                        type="submit"
                        className="primary-btn"
                        disabled={busy || !urlValue.trim()}
                      >
                        <Plus size={14} />
                        <span>Link hinzufügen</span>
                      </button>
                    </div>
                  </form>
                )}
              </section>

              {/* 3. Attached Sources List */}
              <section className="sources-block">
                <div className="sources-block-label">
                  3. Hinterlegte Quellen ({activeCount} von {sources.length}{" "}
                  aktiv)
                </div>

                {sources.length === 0 ? (
                  <div className="empty-sources-card">
                    Noch keine Quellen für dieses Blatt oder Notizbuch
                    hinterlegt.
                  </div>
                ) : (
                  <div className="sources-groups">
                    {noteSources.length > 0 && (
                      <div className="sources-group">
                        <div className="sources-group-heading">
                          <FileText size={12} />
                          <span>Blatt-Quellen (nur „{noteTitle}“)</span>
                        </div>
                        <div className="sources-list">
                          {noteSources.map(renderSourceRow)}
                        </div>
                      </div>
                    )}

                    {notebookSources.length > 0 && (
                      <div className="sources-group">
                        <div className="sources-group-heading">
                          <BookOpen size={12} />
                          <span>
                            Notizbuch-Quellen („{notebookTitle}“ – pro Blatt
                            wählbar)
                          </span>
                        </div>
                        <div className="sources-list">
                          {notebookSources.map(renderSourceRow)}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
