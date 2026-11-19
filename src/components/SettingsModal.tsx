import { useEffect, useState } from "react";
import {
  X,
  CheckCircle2,
  LogIn,
  LogOut,
  FolderOpen,
  Download,
  Trash2,
  Loader2,
  Cpu,
  Sparkles,
  ExternalLink,
  SlidersHorizontal,
  RotateCcw,
  Check,
  Layers,
} from "lucide-react";
import type {
  AppSettings,
  CursorAuthStatus,
  CursorModelItem,
  DownloadProgressPayload,
  EnabledElements,
  SystemCapabilities,
  WhisperModelInfo,
} from "../types";
import {
  deleteWhisperModel,
  downloadWhisperModel,
  listCursorModels,
  loginCursor,
  logoutCursor,
  onWhisperDownloadProgress,
  openExternalUrl,
  pickVaultFolder,
} from "../api";

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  capabilities: SystemCapabilities | null;
  authStatus: CursorAuthStatus | null;
  loginUrlHint: string | null;
  onClose: () => void;
  onSaveSettings: (next: AppSettings) => Promise<void>;
  onRefreshAuth: () => Promise<void>;
  onRefreshCapabilities: () => Promise<void>;
}

interface BuiltinModelOption extends CursorModelItem {
  group: "cursor_pool" | "other" | "account";
}

const DEFAULT_CURSOR_MODELS: BuiltinModelOption[] = [
  {
    id: "composer-2.5",
    displayName: "Composer 2.5 (Standard · Im Cursor Abo-Pool)",
    description:
      "Schnelles Cursor-Modell, ideal für Strukturierung, Tabellen & Skizzen direkt im Abo-Inklusivpool.",
    group: "cursor_pool",
  },
  {
    id: "grok-4.7",
    displayName: "Grok 4.7 (Im Cursor Abo-Pool enthalten)",
    description:
      "Starkes Reasoning- & Schreibmodell von xAI – zählt direkt zu den im Cursor-Abo enthaltenen Cursor-Modellen.",
    group: "cursor_pool",
  },
  {
    id: "grok-4.6",
    displayName: "Grok 4.6 (Im Cursor Abo-Pool enthalten)",
    description:
      "Schnelles Grok-Modell im Inklusiv-Pool deines Cursor-Abos.",
    group: "cursor_pool",
  },
  {
    id: "grok-4.5",
    displayName: "Grok 4.5 (Im Cursor Abo-Pool enthalten)",
    description:
      "Bewährtes Grok-Modell im Inklusiv-Pool deines Cursor-Abos.",
    group: "cursor_pool",
  },
  {
    id: "auto",
    displayName: "Auto (Automatische Modellwahl durch Cursor)",
    description:
      "Lässt Cursor automatisch das passende Modell innerhalb deines Tarifs wählen.",
    group: "cursor_pool",
  },
  {
    id: "claude-sonnet-4.5",
    displayName: "Claude Sonnet 4.5 (Drittanbieter-Modell)",
    description:
      "Sehr stark bei Didaktik & SVG-Grafiken (nutzt den Other-Models-Pool bzw. Prepaid-Guthaben je nach Cursor-Tarif).",
    group: "other",
  },
  {
    id: "claude-opus-4.6",
    displayName: "Claude Opus 4.6 (Drittanbieter-Modell)",
    description:
      "Maximale Tiefe für komplexe Fachthemen (je nach Cursor-Tarif / Guthaben).",
    group: "other",
  },
  {
    id: "gpt-5.4",
    displayName: "GPT-5.4 (Drittanbieter-Modell)",
    description:
      "OpenAI-Modell über Cursor (je nach Cursor-Tarif / Guthaben).",
    group: "other",
  },
  {
    id: "gemini-2.5-pro",
    displayName: "Gemini 2.5 Pro (Drittanbieter-Modell)",
    description:
      "Google-Modell über Cursor (je nach Cursor-Tarif / Guthaben).",
    group: "other",
  },
];

const ELEMENT_TOGGLE_META: Array<{
  key: keyof EnabledElements;
  title: string;
  desc: string;
}> = [
  {
    key: "tables",
    title: "Markdown-Tabellen",
    desc: "Übersichtliche Vergleichs- und Eigenschaftstabellen",
  },
  {
    key: "mermaid",
    title: "Mermaid-Diagramme",
    desc: "Flowcharts, Prozessketten, Mindmaps & Sequenzdiagramme",
  },
  {
    key: "svgSketches",
    title: "SVG-Konzeptskizzen",
    desc: "Vom Agenten gezeichnete Schaubilder & Architektur-Skizzen",
  },
  {
    key: "excalidraw",
    title: "Excalidraw-Handskizzen",
    desc: "Interaktive Zeichenfläche im Handskizzen-Stil (mit Maus bearbeitbar)",
  },
  {
    key: "callouts",
    title: "Merksatz- & Hinweis-Boxen",
    desc: "Hervorgehobene [!merksatz]-, [!hinweis]- & [!achtung]-Kästen",
  },
  {
    key: "mathFormulas",
    title: "Mathe- & Naturwissenschafts-Formeln",
    desc: "Sauberer LaTeX/KaTeX-Formelsatz ($...$ und $$...$$)",
  },
  {
    key: "activeRecallQuiz",
    title: "Active-Recall-Selbsttestfragen",
    desc: "Aufklappbare Prüfungsfragen (<details>) am Ende der Lerneinheit",
  },
];

const DESIGN_PROMPT_PRESETS: Array<{ label: string; text: string }> = [
  {
    label: "Cornell-Lernblatt",
    text: "Gliedere jede Notiz im Cornell-Stil: Starte mit einer kurzen Kernaussage (TL;DR in 2–3 Sätzen), dann strukturierte Hauptabschnitte mit Leitfragen als Zwischenüberschriften, anschauliche Vergleichstabellen oder Mermaid-Diagramme, und schließe mit einer kompakten Zusammenfassungs-Box ([!merksatz]) sowie 3 Selbsttest-Fragen ab.",
  },
  {
    label: "Visuell & skizzenreich",
    text: "Arbeite stark visuell: Übersetze Zusammenhänge bevorzugt in beschriftete SVG-Konzeptskizzen (warme Lehrbuch-Farben) und handgezeichnete Excalidraw-Schaubilder. Halte Fließtext knapp und nutze Aufzählungen statt langer Textblöcke.",
  },
  {
    label: "Knapp & klausurfokussiert",
    text: "Schreibe extrem präzise und prüfungsorientiert: Keine langen Einleitungen, klare Definitionen in [!merksatz]-Boxen, typische Stolperfallen in [!achtung]-Boxen, Formeln sauber in LaTeX und Fokus auf abfragbare Fakten.",
  },
  {
    label: "Einfach erklärt (Feynman)",
    text: "Behalte einen klaren, anschaulichen Tonfall wie in einem sehr guten Lehrbuch: Erkläre Fachbegriffe sofort mit einer greifbaren Alltags-Analogie und stelle komplexe Prozesse Schritt für Schritt als Mermaid-Flowchart dar.",
  },
];

export function SettingsModal({
  open,
  settings,
  capabilities,
  authStatus,
  loginUrlHint,
  onClose,
  onSaveSettings,
  onRefreshAuth,
  onRefreshCapabilities,
}: SettingsModalProps) {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [models, setModels] =
    useState<BuiltinModelOption[]>(DEFAULT_CURSOR_MODELS);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [customModelMode, setCustomModelMode] = useState(false);
  const [downloadingModelId, setDownloadingModelId] = useState<string | null>(
    null
  );
  const [downloadProgress, setDownloadProgress] =
    useState<DownloadProgressPayload | null>(null);
  const [whisperError, setWhisperError] = useState<string | null>(null);
  const [designPromptSaved, setDesignPromptSaved] = useState(false);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const unlistenPromise = onWhisperDownloadProgress((payload) => {
      if (!active) return;
      setDownloadProgress(payload);
      if (payload.done) {
        setDownloadingModelId(null);
      }
    });

    if (authStatus?.loggedIn || settings.cursorApiKey.trim()) {
      setModelsLoading(true);
      listCursorModels()
        .then((fetched) => {
          if (!active || fetched.length === 0) return;
          const merged: BuiltinModelOption[] = [...DEFAULT_CURSOR_MODELS];
          for (const m of fetched) {
            if (!merged.some((existing) => existing.id === m.id)) {
              const isIncludedPool =
                m.id.startsWith("composer") ||
                m.id.startsWith("grok") ||
                m.id === "auto";
              merged.push({
                ...m,
                group: isIncludedPool ? "cursor_pool" : "account",
              });
            }
          }
          setModels(merged);
        })
        .catch(() => {
          // Keep default models if offline
        })
        .finally(() => {
          if (active) setModelsLoading(false);
        });
    }

    return () => {
      active = false;
      unlistenPromise.then((fn) => fn());
    };
  }, [open, authStatus?.loggedIn, settings.cursorApiKey]);

  if (!open) return null;

  const commitChange = async (patch: Partial<AppSettings>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    await onSaveSettings(next);
  };

  const handleLogin = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await loginCursor();
      await onRefreshAuth();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : String(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await logoutCursor();
      await onRefreshAuth();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : String(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleDownloadModel = async (model: WhisperModelInfo) => {
    setWhisperError(null);
    setDownloadingModelId(model.id);
    setDownloadProgress({
      modelId: model.id,
      downloadedBytes: 0,
      totalBytes: 0,
      percent: 0,
      done: false,
    });
    try {
      await downloadWhisperModel(model.id);
      await onRefreshCapabilities();
      await commitChange({ whisperModel: model.id, sttEngine: "whisper_metal" });
    } catch (err) {
      setWhisperError(err instanceof Error ? err.message : String(err));
      setDownloadingModelId(null);
    }
  };

  const handleDeleteModel = async (modelId: string) => {
    setWhisperError(null);
    try {
      await deleteWhisperModel(modelId);
      await onRefreshCapabilities();
    } catch (err) {
      setWhisperError(err instanceof Error ? err.message : String(err));
    }
  };

  const handlePickVault = async () => {
    const picked = await pickVaultFolder(draft.vaultPath);
    if (picked) {
      await commitChange({ vaultPath: picked });
    }
  };

  const whisperModels = capabilities?.whisperModels ?? [];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="settings-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Einstellungen"
      >
        <div className="modal-header">
          <h2>Einstellungen</h2>
          <button
            type="button"
            className="icon-close-btn"
            onClick={onClose}
            aria-label="Schließen"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {/* 1. Cursor Abo & KI-Agent */}
          <section className="settings-section">
            <div className="section-heading">
              <Sparkles size={16} className="accent-icon" />
              <h3>Cursor KI Agent &amp; Abo-Verbindung</h3>
            </div>
            <p className="section-desc">
              Nutzt das offizielle <code>@cursor/sdk</code> direkt über dein
              persönliches Cursor-Abo (Inklusiv-Pool ohne Zusatzkosten).
            </p>

            <div className="auth-card">
              {authStatus?.loggedIn ? (
                <div className="auth-connected-row">
                  <div className="auth-status-info">
                    <CheckCircle2 size={18} className="ok-icon" />
                    <div>
                      <strong>Mit Cursor verbunden</strong>
                      <span>
                        {authStatus.email
                          ? `${authStatus.email} (${authStatus.source})`
                          : `Quelle: ${authStatus.source}`}
                      </span>
                    </div>
                  </div>
                  {authStatus.source === "sdk-login" && (
                    <button
                      type="button"
                      className="ghost-chip"
                      onClick={handleLogout}
                      disabled={authBusy}
                    >
                      <LogOut size={13} />
                      <span>Abmelden</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="auth-disconnected-row">
                  <div>
                    <strong>Noch nicht mit deinem Cursor-Abo angemeldet</strong>
                    <span>
                      Einmal im Browser bestätigen – danach stehen alle Agent-Funktionen bereit.
                    </span>
                  </div>
                  <button
                    type="button"
                    className="primary-btn"
                    onClick={handleLogin}
                    disabled={authBusy}
                  >
                    {authBusy ? (
                      <Loader2 size={15} className="spin" />
                    ) : (
                      <LogIn size={15} />
                    )}
                    <span>
                      {authBusy
                        ? "Warte auf Browser…"
                        : "Mit Cursor-Abo anmelden"}
                    </span>
                  </button>
                </div>
              )}

              {authBusy && loginUrlHint && (
                <div className="login-url-hint">
                  <span>Browser hat sich nicht geöffnet?</span>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => openExternalUrl(loginUrlHint)}
                  >
                    <span>Anmeldelink öffnen</span>
                    <ExternalLink size={12} />
                  </button>
                </div>
              )}

              {authError && <div className="inline-error">{authError}</div>}
            </div>

            <div className="field-grid">
              <div className="field-label">
                <div className="model-label-header">
                  <span>KI-Modell für die Aufbereitung</span>
                  {(authStatus?.loggedIn || draft.cursorApiKey.trim()) && (
                    <button
                      type="button"
                      className="link-btn"
                      disabled={modelsLoading}
                      onClick={async () => {
                        setModelsLoading(true);
                        try {
                          const fetched = await listCursorModels();
                          const merged: BuiltinModelOption[] = [
                            ...DEFAULT_CURSOR_MODELS,
                          ];
                          for (const m of fetched) {
                            if (!merged.some((ex) => ex.id === m.id)) {
                              const isIncludedPool =
                                m.id.startsWith("composer") ||
                                m.id.startsWith("grok") ||
                                m.id === "auto";
                              merged.push({
                                ...m,
                                group: isIncludedPool
                                  ? "cursor_pool"
                                  : "account",
                              });
                            }
                          }
                          setModels(merged);
                        } finally {
                          setModelsLoading(false);
                        }
                      }}
                    >
                      <RotateCcw
                        size={11}
                        className={modelsLoading ? "spin" : ""}
                      />
                      <span>Account-Modelle aktualisieren</span>
                    </button>
                  )}
                </div>

                <select
                  value={
                    customModelMode ||
                    !models.some((m) => m.id === draft.cursorModel)
                      ? "__custom__"
                      : draft.cursorModel
                  }
                  onChange={(e) => {
                    if (e.target.value === "__custom__") {
                      setCustomModelMode(true);
                    } else {
                      setCustomModelMode(false);
                      commitChange({ cursorModel: e.target.value });
                    }
                  }}
                >
                  <optgroup label="Im Cursor Abo-Pool enthalten (Composer & Grok)">
                    {models
                      .filter((m) => m.group === "cursor_pool")
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.displayName}
                        </option>
                      ))}
                  </optgroup>
                  {models.some((m) => m.group === "account") && (
                    <optgroup label="Weitere Modelle aus deinem Cursor-Account">
                      {models
                        .filter((m) => m.group === "account")
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.displayName} ({m.id})
                          </option>
                        ))}
                    </optgroup>
                  )}
                  <optgroup label="Drittanbieter-Modelle (je nach Cursor-Tarif / Guthaben)">
                    {models
                      .filter((m) => m.group === "other")
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.displayName}
                        </option>
                      ))}
                  </optgroup>
                  <optgroup label="Benutzerdefiniert">
                    <option value="__custom__">
                      Eigenes Modell-Kürzel eingeben…
                    </option>
                  </optgroup>
                </select>

                {(customModelMode ||
                  !models.some((m) => m.id === draft.cursorModel)) && (
                  <input
                    type="text"
                    value={draft.cursorModel}
                    placeholder="z. B. grok-4.7 oder composer-2.5"
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        cursorModel: e.target.value,
                      }))
                    }
                    onBlur={() => {
                      if (draft.cursorModel.trim()) {
                        commitChange({
                          cursorModel: draft.cursorModel.trim(),
                        });
                      }
                    }}
                  />
                )}

                <span className="model-helper-note">
                  {models.find((m) => m.id === draft.cursorModel)
                    ?.description ??
                    `Aktives Modell-Kürzel: ${draft.cursorModel}`}
                </span>
              </div>

              <label className="field-label">
                <span>Optional: Eigener CURSOR_API_KEY (falls kein Browser-Login)</span>
                <input
                  type="password"
                  value={draft.cursorApiKey}
                  placeholder="crsr_... (leer lassen bei Browser-Login)"
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      cursorApiKey: e.target.value,
                    }))
                  }
                  onBlur={() =>
                    commitChange({ cursorApiKey: draft.cursorApiKey }).then(
                      onRefreshAuth
                    )
                  }
                />
              </label>
            </div>
          </section>

          {/* 1b. Aktive KI-Bausteine an-/ausschalten */}
          <section className="settings-section">
            <div className="section-heading">
              <Layers size={16} className="accent-icon" />
              <h3>Aktive KI-Bausteine (An- &amp; Ausschalten)</h3>
            </div>
            <p className="section-desc">
              Der Cursor KI Agent verwendet beim Aufbereiten{" "}
              <strong>nur die hier eingeschalteten Funktionen</strong>. Was du
              ausschaltest (z. B. Excalidraw), wird garantiert nicht generiert.
            </p>

            <div className="element-toggles-grid">
              {ELEMENT_TOGGLE_META.map((item) => {
                const enabled = draft.enabledElements[item.key];
                return (
                  <label
                    key={item.key}
                    className={`element-toggle-card ${enabled ? "on" : "off"}`}
                  >
                    <div className="element-toggle-text">
                      <strong>{item.title}</strong>
                      <span>{item.desc}</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={(e) =>
                        commitChange({
                          enabledElements: {
                            ...draft.enabledElements,
                            [item.key]: e.target.checked,
                          },
                        })
                      }
                    />
                  </label>
                );
              })}
            </div>
          </section>

          {/* 1c. Design- & Aufbereitungs-Prompt */}
          <section className="settings-section">
            <div className="section-heading">
              <SlidersHorizontal size={16} className="accent-icon" />
              <h3>Design-Prompt (Eigene Vorgaben für die Aufbereitung)</h3>
            </div>
            <p className="section-desc">
              Lege fest, in welchem Stil, Detailgrad, Layout oder Farb-/Diagrammschema
              der Cursor KI Agent deine eingesprochenen Transkripte aufbereiten soll.
              Wird sowohl bei <em>„Formatieren &amp; Ergänzen“</em> als auch bei
              markierten Bereichs-Prompts berücksichtigt.
            </p>

            <div className="design-preset-row">
              <span className="preset-caption">Vorlagen:</span>
              {DESIGN_PROMPT_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  className="quick-prompt-chip"
                  onClick={async () => {
                    await commitChange({ designPrompt: preset.text });
                    setDesignPromptSaved(true);
                    window.setTimeout(() => setDesignPromptSaved(false), 1800);
                  }}
                >
                  <span>{preset.label}</span>
                </button>
              ))}
            </div>

            <textarea
              className="design-prompt-textarea"
              rows={5}
              value={draft.designPrompt}
              placeholder="Beispiel: Gliedere meine Notizen immer mit einer kurzen Zusammenfassung ganz oben, nutze für Prozesse bevorzugt Mermaid-Flowcharts, halte Sätze prägnant auf Deutsch, lasse englische Fachbegriffe in Klammern stehen und verwende für SVG-Skizzen einen klaren Lehrbuch-Stil…"
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  designPrompt: e.target.value,
                }))
              }
              onBlur={async () => {
                if (draft.designPrompt !== settings.designPrompt) {
                  await commitChange({ designPrompt: draft.designPrompt });
                  setDesignPromptSaved(true);
                  window.setTimeout(() => setDesignPromptSaved(false), 1800);
                }
              }}
            />

            <div className="design-prompt-actions">
              {draft.designPrompt.trim() ? (
                <button
                  type="button"
                  className="ghost-chip"
                  onClick={async () => {
                    await commitChange({ designPrompt: "" });
                  }}
                >
                  <RotateCcw size={12} />
                  <span>Auf Standard zurücksetzen</span>
                </button>
              ) : (
                <span className="inline-hint">
                  Leer = Standard-Lernblatt-Stil von Sprechblatt aktiv
                </span>
              )}

              <button
                type="button"
                className="primary-small-btn"
                onClick={async () => {
                  await commitChange({ designPrompt: draft.designPrompt });
                  setDesignPromptSaved(true);
                  window.setTimeout(() => setDesignPromptSaved(false), 1800);
                }}
              >
                {designPromptSaved ? <Check size={13} /> : null}
                <span>
                  {designPromptSaved
                    ? "Gespeichert"
                    : "Design-Prompt speichern"}
                </span>
              </button>
            </div>
          </section>

          {/* 2. Hybrid Speech-to-Text */}
          <section className="settings-section">
            <div className="section-heading">
              <Cpu size={16} className="accent-icon" />
              <h3>Lokale Spracherkennung (STT-Engine)</h3>
            </div>
            <p className="section-desc">
              Beide Engines laufen zu 100 % lokal und kostenlos auf deinem Mac.
            </p>

            <div className="engine-cards">
              <button
                type="button"
                className={`engine-card ${
                  draft.sttEngine === "apple_live" ? "selected" : ""
                }`}
                onClick={() => commitChange({ sttEngine: "apple_live" })}
              >
                <div className="engine-card-top">
                  <strong>Apple SpeechAnalyzer Live</strong>
                  <span className="engine-pill">macOS 26 · 0 MB</span>
                </div>
                <p>
                  Wort-für-Wort-Echtzeit direkt beim Sprechen. Ideal für flüssiges
                  Erklären auf Deutsch und später identisch auf dem iPad.
                </p>
                {capabilities && (
                  <span className="engine-avail">
                    {capabilities.appleSpeechAvailable
                      ? `Bereit (${capabilities.appleSpeechLocale ?? "de-DE"})`
                      : "Auf diesem System nicht verfügbar"}
                  </span>
                )}
              </button>

              <button
                type="button"
                className={`engine-card ${
                  draft.sttEngine === "whisper_metal" ? "selected" : ""
                }`}
                onClick={() => commitChange({ sttEngine: "whisper_metal" })}
              >
                <div className="engine-card-top">
                  <strong>Whisper Metal GPU</strong>
                  <span className="engine-pill">Apple Silicon · Fachbegriffe</span>
                </div>
                <p>
                  Höchste Genauigkeit bei Deutsch gemischt mit englischen
                  Tech-/Fachbegriffen. Text erscheint satzweise bei kurzen Pausen.
                </p>
              </button>
            </div>

            <div className="field-grid">
              <label className="field-label">
                <span>Diktiersprache</span>
                <select
                  value={draft.sttLanguage}
                  onChange={(e) => commitChange({ sttLanguage: e.target.value })}
                >
                  <option value="de-DE">Deutsch (Deutschland · de-DE)</option>
                  <option value="de-AT">Deutsch (Österreich · de-AT)</option>
                  <option value="de-CH">Deutsch (Schweiz · de-CH)</option>
                  <option value="en-US">Englisch (en-US)</option>
                  <option value="auto">Automatisch erkennen (nur Whisper)</option>
                </select>
              </label>
            </div>

            <div className="whisper-models-box">
              <h4>Whisper-Modelle verwalten (Metal GPU)</h4>
              {whisperError && <div className="inline-error">{whisperError}</div>}
              {whisperModels.map((wm) => {
                const isDownloading = downloadingModelId === wm.id;
                const isSelected = draft.whisperModel === wm.id;
                return (
                  <div
                    key={wm.id}
                    className={`whisper-model-row ${
                      isSelected ? "active-model" : ""
                    }`}
                  >
                    <div className="whisper-model-info">
                      <div className="whisper-model-title">
                        <strong>{wm.name}</strong>
                        <span className="size-tag">{wm.sizeLabel}</span>
                        {wm.installed && (
                          <span className="installed-tag">Installiert</span>
                        )}
                      </div>
                      <p>{wm.description}</p>
                      {isDownloading && downloadProgress && (
                        <div className="download-bar-wrap">
                          <div className="download-bar-track">
                            <div
                              className="download-bar-fill"
                              style={{
                                width: `${Math.min(
                                  100,
                                  Math.round(downloadProgress.percent)
                                )}%`,
                              }}
                            />
                          </div>
                          <span>
                            {Math.round(downloadProgress.percent)} % geladen…
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="whisper-model-actions">
                      {wm.installed ? (
                        <>
                          {!isSelected && (
                            <button
                              type="button"
                              className="primary-small-btn"
                              onClick={() =>
                                commitChange({
                                  whisperModel: wm.id,
                                  sttEngine: "whisper_metal",
                                })
                              }
                            >
                              Aktivieren
                            </button>
                          )}
                          <button
                            type="button"
                            className="ghost-chip danger-hover"
                            onClick={() => handleDeleteModel(wm.id)}
                            title="Modell löschen"
                          >
                            <Trash2 size={13} />
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="ghost-chip"
                          disabled={downloadingModelId !== null}
                          onClick={() => handleDownloadModel(wm)}
                        >
                          {isDownloading ? (
                            <Loader2 size={13} className="spin" />
                          ) : (
                            <Download size={13} />
                          )}
                          <span>
                            {isDownloading ? "Lädt…" : "Herunterladen"}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 3. Lokaler Notizbuch-Ordner */}
          <section className="settings-section">
            <div className="section-heading">
              <FolderOpen size={16} className="accent-icon" />
              <h3>Notizbuch-Speicherort (Lokale .md-Ordner)</h3>
            </div>
            <p className="section-desc">
              Jedes Notizbuch ist ein normaler Ordner mit Markdown-Dateien – ideal
              für iCloud Drive (späterer iPad-Sync) oder Git.
            </p>
            <div className="vault-picker-row">
              <input type="text" value={draft.vaultPath} readOnly />
              <button
                type="button"
                className="ghost-chip"
                onClick={handlePickVault}
              >
                <FolderOpen size={14} />
                <span>Ordner wählen…</span>
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
