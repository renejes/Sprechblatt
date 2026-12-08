import { useState } from "react";
import {
  BookOpen,
  Plus,
  Search,
  Settings as SettingsIcon,
  FolderOpen,
  Trash2,
  ArrowRight,
  FileText,
  FileDown,
  Loader2,
} from "lucide-react";
import type { CursorAuthStatus, NotebookSummary } from "../types";

interface NotebookHomeProps {
  notebooks: NotebookSummary[];
  vaultPath: string;
  authStatus: CursorAuthStatus | null;
  hasApiKey: boolean;
  exportingNotebookId: string | null;
  onSelectNotebook: (notebookId: string) => void;
  onCreateNotebook: (title: string) => Promise<void>;
  onDeleteNotebook: (notebookId: string) => Promise<void>;
  onExportNotebookPdf: (notebook: NotebookSummary) => Promise<void>;
  onOpenSettings: () => void;
}

function formatUpdatedDate(ms: number): string {
  if (!ms) return "Neu";
  const d = new Date(ms);
  return d.toLocaleDateString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

export function NotebookHome({
  notebooks,
  vaultPath,
  authStatus,
  hasApiKey,
  exportingNotebookId,
  onSelectNotebook,
  onCreateNotebook,
  onDeleteNotebook,
  onExportNotebookPdf,
  onOpenSettings,
}: NotebookHomeProps) {
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState("");

  const filtered = notebooks.filter((nb) =>
    nb.title.toLowerCase().includes(query.trim().toLowerCase())
  );

  const isConnected = Boolean(authStatus?.loggedIn || hasApiKey);

  const handleSubmitNew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    await onCreateNotebook(newTitle.trim());
    setNewTitle("");
    setCreating(false);
  };

  return (
    <div className="home-screen">
      <header className="home-topbar" data-tauri-drag-region>
        <div className="home-brand" data-tauri-drag-region>
          <span className="home-brand-badge">
            <BookOpen size={16} />
          </span>
          <span data-tauri-drag-region>Sprechblatt</span>
        </div>

        <div className="home-topbar-actions" data-tauri-drag-region>
          <button
            type="button"
            className="vault-pill-btn"
            onClick={onOpenSettings}
            title="Speicherort deiner Notizbücher ändern (z. B. Dropbox oder iCloud Drive)"
          >
            <FolderOpen size={13} />
            <span className="truncate">{vaultPath}</span>
          </button>

          <button
            type="button"
            className="ghost-btn"
            onClick={onOpenSettings}
          >
            <span
              className={`auth-dot ${isConnected ? "online" : "offline"}`}
            />
            <SettingsIcon size={14} />
            <span>Einstellungen</span>
          </button>
        </div>
      </header>

      <div className="home-content">
        <div className="home-hero">
          <div>
            <h1>Deine Notizbücher</h1>
            <p>
              Wähle ein Notizbuch zum Einsprechen und Lernen aus oder lege ein
              neues Fachgebiet an.
            </p>
          </div>

          <div className="home-controls">
            <div className="home-search">
              <Search size={15} />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Notizbücher durchsuchen…"
              />
            </div>

            <button
              type="button"
              className="enrich-cta-btn"
              onClick={() => setCreating((v) => !v)}
            >
              <Plus size={16} />
              <span>Neues Notizbuch</span>
            </button>
          </div>
        </div>

        {creating && (
          <form className="home-create-card" onSubmit={handleSubmitNew}>
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Name des neuen Notizbuchs (z. B. Anatomie, Verfassungsrecht, Rust)…"
              autoFocus
            />
            <div className="home-create-actions">
              <button
                type="button"
                className="ghost-btn"
                onClick={() => {
                  setCreating(false);
                  setNewTitle("");
                }}
              >
                Abbrechen
              </button>
              <button
                type="submit"
                className="enrich-cta-btn"
                disabled={!newTitle.trim()}
              >
                Anlegen &amp; öffnen
              </button>
            </div>
          </form>
        )}

        <div className="notebook-grid">
          {filtered.map((nb) => (
            <div
              key={nb.id}
              className="notebook-cover-card"
              onClick={() => onSelectNotebook(nb.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectNotebook(nb.id);
                }
              }}
            >
              <div className="notebook-spine" />
              <div className="notebook-cover-body">
                <div className="notebook-cover-top">
                  <span className="notebook-cover-icon">
                    <BookOpen size={18} />
                  </span>
                  <div className="cover-card-actions">
                    <button
                      type="button"
                      className={`cover-export-btn ${
                        exportingNotebookId === nb.id ? "busy" : ""
                      }`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onExportNotebookPdf(nb);
                      }}
                      disabled={exportingNotebookId !== null || nb.noteCount === 0}
                      title={
                        nb.noteCount === 0
                          ? "Noch keine Blätter zum Exportieren vorhanden"
                          : "Ganzes Notizbuch als PDF exportieren"
                      }
                    >
                      {exportingNotebookId === nb.id ? (
                        <Loader2 size={14} className="spin" />
                      ) : (
                        <FileDown size={14} />
                      )}
                    </button>
                    {notebooks.length > 1 && (
                      <button
                        type="button"
                        className="cover-delete-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteNotebook(nb.id);
                        }}
                        title="Notizbuch löschen"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>

                <h3 className="notebook-cover-title">{nb.title}</h3>

                <div className="notebook-cover-meta">
                  <span className="meta-notes">
                    <FileText size={13} />
                    {nb.noteCount === 1
                      ? "1 Notizblatt"
                      : `${nb.noteCount} Notizblätter`}
                  </span>
                  <span className="meta-date">
                    Stand {formatUpdatedDate(nb.updatedAtMs)}
                  </span>
                </div>

                <div className="notebook-cover-cta">
                  <span>Aufschlagen</span>
                  <ArrowRight size={14} />
                </div>
              </div>
            </div>
          ))}

          <button
            type="button"
            className="notebook-new-tile"
            onClick={() => setCreating(true)}
          >
            <Plus size={22} />
            <span>Weiteres Notizbuch anlegen</span>
          </button>
        </div>
      </div>
    </div>
  );
}
