import { useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Plus,
  Trash2,
  Mic,
  Square,
  Sparkles,
  History,
  Settings as SettingsIcon,
  FileText,
  Eye,
  AlignLeft,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  CheckCircle2,
  AlertCircle,
  ChevronLeft,
  Layers,
  Paperclip,
  FileDown,
  BookCopy,
  ExternalLink,
} from "lucide-react";
import type {
  AppSettings,
  CursorAuthStatus,
  EnabledElements,
  EnrichmentMode,
  GroundingMode,
  NoteDocument,
  NoteHistory,
  NoteSnapshot,
  NoteSourcesBundle,
  NoteSummary,
  NotebookSummary,
  SelectionState,
  SttEngine,
  SystemCapabilities,
} from "./types";
import {
  appendRawTranscript,
  createNote,
  createNotebook,
  deleteNote,
  deleteNotebook,
  enrichNote,
  exportHtmlToPdf,
  getCursorAuthStatus,
  getNoteHistory,
  getNoteSources,
  getSettings,
  getSystemCapabilities,
  listNotebooks,
  listNotes,
  onAgentProgress,
  onSttLevel,
  onSttStatus,
  onSttTranscript,
  openExportedPdf,
  pickPdfSavePath,
  readNote,
  readNotebookNotes,
  restoreSnapshot,
  saveNote,
  startRecording,
  stopRecording,
  transformSelection,
  updateSettings,
} from "./api";
import {
  buildNotebookPdfHtml,
  buildWorksheetPdfHtml,
  sanitizePdfFilename,
} from "./utils/pdfExport";
import {
  PaperSurface,
  type PaperSurfaceHandle,
} from "./components/PaperSurface";
import { SelectionPromptPopover } from "./components/SelectionPromptPopover";
import { HistoryDrawer } from "./components/HistoryDrawer";
import { SourcesDrawer } from "./components/SourcesDrawer";
import { SettingsModal } from "./components/SettingsModal";
import { NotebookHome } from "./components/NotebookHome";

const DEFAULT_ENABLED_ELEMENTS: EnabledElements = {
  tables: true,
  mermaid: true,
  svgSketches: true,
  excalidraw: false,
  mathFormulas: true,
  callouts: true,
  activeRecallQuiz: true,
};

const QUICK_TOGGLE_ITEMS: Array<{
  key: keyof EnabledElements;
  label: string;
}> = [
  { key: "tables", label: "Markdown-Tabellen" },
  { key: "mermaid", label: "Mermaid-Diagramme" },
  { key: "svgSketches", label: "SVG-Konzeptskizzen" },
  { key: "excalidraw", label: "Excalidraw-Handskizzen" },
  { key: "callouts", label: "Merksatz-Boxen" },
  { key: "mathFormulas", label: "LaTeX-Formeln" },
  { key: "activeRecallQuiz", label: "Selbsttest-Fragen" },
];

function formatGroundingButtonLabel(bundle: NoteSourcesBundle | null): string {
  const activeCount = bundle
    ? bundle.sources.filter((s) => s.enabled).length
    : 0;
  const mode: GroundingMode = bundle?.effectiveMode ?? "open_web";

  switch (mode) {
    case "strict_sources":
      return `Quellen (${activeCount}) · Strikt`;
    case "sources_plus_model":
      return `Quellen (${activeCount}) · +Beispiele`;
    case "open_web":
      return activeCount > 0
        ? `Quellen (${activeCount}) · Offen`
        : "Quellen · Offen (Web)";
    default: {
      const _exhaustive: never = mode;
      return _exhaustive;
    }
  }
}

function appendSpokenSentence(existing: string, spoken: string): string {
  const clean = spoken.trim();
  if (!clean) return existing;
  if (!existing.trim()) {
    return `${clean}\n`;
  }
  if (existing.endsWith("\n\n") || existing.endsWith("\n") || existing.endsWith(" ")) {
    return `${existing}${clean} `;
  }
  return `${existing} ${clean} `;
}

export function App() {
  const [screen, setScreen] = useState<"home" | "workspace">("home");
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [capabilities, setCapabilities] = useState<SystemCapabilities | null>(
    null
  );
  const [authStatus, setAuthStatus] = useState<CursorAuthStatus | null>(null);
  const [loginUrlHint, setLoginUrlHint] = useState<string | null>(null);

  const [notebooks, setNotebooks] = useState<NotebookSummary[]>([]);
  const [activeNotebookId, setActiveNotebookId] = useState<string | null>(null);
  const [notes, setNotes] = useState<NoteSummary[]>([]);
  const [activeNote, setActiveNote] = useState<NoteDocument | null>(null);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [elementsPopoverOpen, setElementsPopoverOpen] = useState(false);
  const [exportPopoverOpen, setExportPopoverOpen] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingNotebookId, setExportingNotebookId] = useState<string | null>(
    null
  );
  const [exportStatusMessage, setExportStatusMessage] = useState("");

  const [viewMode, setViewMode] = useState<"paper" | "raw">("paper");
  const [saveState, setSaveState] = useState<"saved" | "saving">("saved");

  // Microphone & STT state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [volatileSpeech, setVolatileSpeech] = useState("");
  const [sttStatusText, setSttStatusText] = useState("");

  // Cursor KI Agent state
  const [agentBusy, setAgentBusy] = useState(false);
  const [agentStatusMessage, setAgentStatusMessage] = useState("");
  const [selection, setSelection] = useState<SelectionState | null>(null);

  // Drawers & Modals & Banner
  const [historyOpen, setHistoryOpen] = useState(false);
  const [noteHistory, setNoteHistory] = useState<NoteHistory | null>(null);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [noteSources, setNoteSources] = useState<NoteSourcesBundle | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [banner, setBanner] = useState<{
    tone: "info" | "error" | "success";
    text: string;
    action?: {
      label: string;
      onClick: () => void;
    };
  } | null>(null);

  // Refs for stable event listener access
  const activeNoteRef = useRef<NoteDocument | null>(null);
  activeNoteRef.current = activeNote;
  const paperSurfaceRef = useRef<PaperSurfaceHandle | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  const showBanner = useCallback(
    (
      tone: "info" | "error" | "success",
      text: string,
      action?: { label: string; onClick: () => void }
    ) => {
      setBanner({ tone, text, action });
      window.setTimeout(
        () => {
          setBanner((prev) => (prev?.text === text ? null : prev));
        },
        action ? 9000 : 5200
      );
    },
    []
  );

  const refreshAuth = useCallback(async () => {
    try {
      const st = await getCursorAuthStatus();
      setAuthStatus(st);
    } catch {
      setAuthStatus({
        loggedIn: false,
        source: "none",
        email: null,
        expiresAtMs: null,
        error: null,
      });
    }
  }, []);

  const refreshCapabilities = useCallback(async () => {
    try {
      const caps = await getSystemCapabilities();
      setCapabilities(caps);
    } catch {
      // Ignore capability lookup error
    }
  }, []);

  const loadNotesForNotebook = useCallback(
    async (notebookId: string, preferredNoteId?: string) => {
      const list = await listNotes(notebookId);
      setNotes(list);
      const targetId = preferredNoteId ?? list[0]?.id ?? null;
      if (targetId) {
        const doc = await readNote(notebookId, targetId);
        setActiveNote(doc);
      } else {
        setActiveNote(null);
      }
    },
    []
  );

  const reloadVault = useCallback(
    async (preferredNotebookId?: string) => {
      const nbs = await listNotebooks();
      setNotebooks(nbs);
      const chosenNb = preferredNotebookId ?? nbs[0]?.id ?? null;
      setActiveNotebookId(chosenNb);
      if (chosenNb) {
        await loadNotesForNotebook(chosenNb);
      } else {
        setNotes([]);
        setActiveNote(null);
      }
    },
    [loadNotesForNotebook]
  );

  // Initial bootstrap (starts on NotebookHome!)
  useEffect(() => {
    async function init() {
      try {
        const cfg = await getSettings();
        setSettings(cfg);
        await Promise.all([
          reloadVault(),
          refreshCapabilities(),
          refreshAuth(),
        ]);
      } catch (err) {
        showBanner(
          "error",
          err instanceof Error ? err.message : "Initialisierungsfehler"
        );
      }
    }
    init();
  }, [reloadVault, refreshCapabilities, refreshAuth, showBanner]);

  // Keep NoteSourcesBundle synchronized whenever activeNote changes
  useEffect(() => {
    const nbId = activeNote?.notebookId;
    const nId = activeNote?.id;
    if (!nbId || !nId) {
      setNoteSources(null);
      return;
    }
    let cancelled = false;
    getNoteSources(nbId, nId)
      .then((bundle) => {
        if (!cancelled) {
          setNoteSources(bundle);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setNoteSources(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeNote?.notebookId, activeNote?.id]);

  // Recording timer
  useEffect(() => {
    if (!isRecording) {
      setRecordingSeconds(0);
      setAudioLevel(0);
      return;
    }
    const id = window.setInterval(() => {
      setRecordingSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isRecording]);

  // Persist content helper
  const updateNoteContent = useCallback(
    (nextContent: string, immediate = false) => {
      setActiveNote((prev) => {
        if (!prev) return null;
        return { ...prev, content: nextContent };
      });
      setSaveState("saving");

      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }

      const persist = async () => {
        const current = activeNoteRef.current;
        if (!current) return;
        try {
          const saved = await saveNote(
            current.notebookId,
            current.id,
            nextContent
          );
          setActiveNote((prev) =>
            prev && prev.id === saved.id
              ? { ...prev, title: saved.title, updatedAtMs: saved.updatedAtMs }
              : prev
          );
          const refreshedNotes = await listNotes(current.notebookId);
          setNotes(refreshedNotes);
          setSaveState("saved");
        } catch (err) {
          showBanner(
            "error",
            err instanceof Error ? err.message : "Speicherfehler"
          );
        }
      };

      if (immediate) {
        persist();
      } else {
        saveTimerRef.current = window.setTimeout(persist, 420);
      }
    },
    [showBanner]
  );

  // Subscribe to backend Tauri events (STT & Agent)
  useEffect(() => {
    const unlisteners: Array<Promise<() => void>> = [];

    unlisteners.push(
      onSttTranscript((payload) => {
        if (!payload.isFinal) {
          setVolatileSpeech(payload.text);
          return;
        }
        setVolatileSpeech("");
        const current = activeNoteRef.current;
        if (!current) return;
        const nextText = paperSurfaceRef.current
          ? paperSurfaceRef.current.insertDictatedText(
              payload.text,
              current.content
            )
          : appendSpokenSentence(current.content, payload.text);
        updateNoteContent(nextText, true);
        appendRawTranscript(current.notebookId, current.id, payload.text).catch(
          () => {}
        );
      })
    );

    unlisteners.push(
      onSttLevel((payload) => {
        setAudioLevel(Math.min(1, payload.rms * 7.5));
      })
    );

    unlisteners.push(
      onSttStatus((payload) => {
        if (payload.status === "error") {
          setIsRecording(false);
          setVolatileSpeech("");
          setSttStatusText("");
          showBanner("error", payload.message);
        } else if (payload.status === "stopped") {
          setIsRecording(false);
          setVolatileSpeech("");
          setSttStatusText("");
        } else {
          setSttStatusText(payload.message);
        }
      })
    );

    unlisteners.push(
      onAgentProgress((payload) => {
        if (payload.loginUrl) {
          setLoginUrlHint(payload.loginUrl);
        }
        if (payload.message) {
          setAgentStatusMessage(payload.message);
        }
      })
    );

    return () => {
      for (const p of unlisteners) {
        p.then((fn) => fn());
      }
    };
  }, [showBanner, updateNoteContent]);

  const toggleRecording = useCallback(async () => {
    if (screen !== "workspace" || !activeNoteRef.current) {
      showBanner("info", "Bitte öffne zuerst ein Notizbuch und eine Notiz.");
      return;
    }
    if (isRecording) {
      try {
        await stopRecording();
        setIsRecording(false);
        setVolatileSpeech("");
      } catch (err) {
        showBanner("error", err instanceof Error ? err.message : String(err));
      }
    } else {
      try {
        setVolatileSpeech("");
        setIsRecording(true);
        await startRecording();
      } catch (err) {
        setIsRecording(false);
        const msg = err instanceof Error ? err.message : String(err);
        showBanner("error", msg);
        if (msg.includes("Einstellungen")) {
          setSettingsOpen(true);
        }
      }
    }
  }, [isRecording, screen, showBanner]);

  const handleSaveSettings = useCallback(
    async (next: AppSettings) => {
      const prevVault = settings?.vaultPath;
      const saved = await updateSettings(next);
      setSettings(saved);
      if (prevVault && prevVault !== saved.vaultPath) {
        await reloadVault();
        setScreen("home");
      }
    },
    [reloadVault, settings?.vaultPath]
  );

  const handleSwitchMode = async (mode: EnrichmentMode) => {
    if (!settings) return;
    await handleSaveSettings({ ...settings, enrichmentMode: mode });
  };

  const handleToggleElement = async (key: keyof EnabledElements) => {
    if (!settings) return;
    const currentElements = settings.enabledElements ?? DEFAULT_ENABLED_ELEMENTS;
    await handleSaveSettings({
      ...settings,
      enabledElements: {
        ...currentElements,
        [key]: !currentElements[key],
      },
    });
  };

  const handleQuickEngineToggle = async () => {
    if (!settings || isRecording) return;
    const nextEngine: SttEngine =
      settings.sttEngine === "apple_live" ? "whisper_metal" : "apple_live";
    await handleSaveSettings({ ...settings, sttEngine: nextEngine });
    showBanner(
      "info",
      nextEngine === "apple_live"
        ? "Gewechselt auf Apple SpeechAnalyzer Live"
        : "Gewechselt auf Whisper Metal GPU"
    );
  };

  const ensureCursorReady = (): boolean => {
    const hasKey = Boolean(settings?.cursorApiKey.trim());
    if (authStatus?.loggedIn || hasKey) {
      return true;
    }
    showBanner(
      "info",
      "Bitte verbinde einmalig dein Cursor-Abo in den Einstellungen."
    );
    setSettingsOpen(true);
    return false;
  };

  const handleEnrichFullNote = useCallback(async () => {
    const current = activeNoteRef.current;
    if (screen !== "workspace" || !current || !settings || agentBusy) return;
    if (!current.content.trim()) {
      showBanner("info", "Das Blatt ist noch leer – sprich erst etwas ein.");
      return;
    }
    if (!ensureCursorReady()) return;

    if (isRecording) {
      await stopRecording();
      setIsRecording(false);
    }

    setAgentBusy(true);
    setSelection(null);
    setElementsPopoverOpen(false);
    setAgentStatusMessage(
      "Cursor KI Agent strukturiert und ergänzt dein Lernblatt…"
    );

    try {
      const res = await enrichNote({
        notebookId: current.notebookId,
        noteId: current.id,
        currentContent: current.content,
        mode: settings.enrichmentMode,
      });
      setActiveNote(res.note);
      setViewMode("paper");
      const refreshedNotes = await listNotes(current.notebookId);
      setNotes(refreshedNotes);
      showBanner("success", res.summary);
    } catch (err) {
      showBanner(
        "error",
        err instanceof Error ? err.message : "KI-Aufbereitung fehlgeschlagen"
      );
    } finally {
      setAgentBusy(false);
      setAgentStatusMessage("");
    }
  }, [agentBusy, authStatus?.loggedIn, isRecording, screen, settings, showBanner]);

  const handleSelectionPromptSubmit = async (userPrompt: string) => {
    const current = activeNoteRef.current;
    if (!current || !selection || !settings || agentBusy) return;
    if (!ensureCursorReady()) return;

    setAgentBusy(true);
    setAgentStatusMessage("Markierter Bereich wird mit KI aufbereitet…");

    try {
      const res = await transformSelection({
        notebookId: current.notebookId,
        noteId: current.id,
        fullContent: current.content,
        selectedText: selection.text,
        selectionStart: selection.startOffset,
        selectionEnd: selection.endOffset,
        userPrompt,
        mode: settings.enrichmentMode,
      });
      setActiveNote(res.note);
      setSelection(null);
      window.getSelection()?.removeAllRanges();
      const refreshedNotes = await listNotes(current.notebookId);
      setNotes(refreshedNotes);
      showBanner("success", "Markierter Bereich wurde aktualisiert.");
    } catch (err) {
      showBanner(
        "error",
        err instanceof Error ? err.message : "Bereichs-Prompt fehlgeschlagen"
      );
    } finally {
      setAgentBusy(false);
      setAgentStatusMessage("");
    }
  };

  // Global keyboard shortcuts (Button & Shortcut only — NO voice trigger!)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.code === "Space") {
        e.preventDefault();
        toggleRecording();
      } else if (
        (e.metaKey || e.ctrlKey) &&
        e.shiftKey &&
        e.key.toLowerCase() === "f"
      ) {
        e.preventDefault();
        handleEnrichFullNote();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleEnrichFullNote, toggleRecording]);

  const handleOpenNotebookFromHome = async (notebookId: string) => {
    setActiveNotebookId(notebookId);
    await loadNotesForNotebook(notebookId);
    setScreen("workspace");
  };

  const handleReturnToHome = async () => {
    if (isRecording) {
      await stopRecording();
      setIsRecording(false);
      setVolatileSpeech("");
    }
    setSelection(null);
    setElementsPopoverOpen(false);
    setExportPopoverOpen(false);
    setSourcesOpen(false);
    const nbs = await listNotebooks();
    setNotebooks(nbs);
    setScreen("home");
  };

  const handleCreateNotebookByTitle = async (title: string) => {
    try {
      const created = await createNotebook(title);
      const firstNote = await createNote(created.id, "Erste Lerneinheit");
      const nbs = await listNotebooks();
      setNotebooks(nbs);
      setActiveNotebookId(created.id);
      await loadNotesForNotebook(created.id, firstNote.id);
      setScreen("workspace");
    } catch (err) {
      showBanner("error", err instanceof Error ? err.message : String(err));
    }
  };

  const handleCreateNote = async () => {
    if (!activeNotebookId) return;
    try {
      const created = await createNote(activeNotebookId, "");
      const list = await listNotes(activeNotebookId);
      setNotes(list);
      setActiveNote(created);
      const nbs = await listNotebooks();
      setNotebooks(nbs);
    } catch (err) {
      showBanner("error", err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteNote = async (noteId: string) => {
    if (!activeNotebookId) return;
    await deleteNote(activeNotebookId, noteId);
    await loadNotesForNotebook(activeNotebookId);
    const nbs = await listNotebooks();
    setNotebooks(nbs);
  };

  const handleDeleteNotebook = async (notebookId: string) => {
    await deleteNotebook(notebookId);
    await reloadVault();
  };

  const openHistoryDrawer = async () => {
    if (!activeNote) return;
    try {
      const hist = await getNoteHistory(activeNote.notebookId, activeNote.id);
      setNoteHistory(hist);
      setHistoryOpen(true);
    } catch (err) {
      showBanner("error", err instanceof Error ? err.message : String(err));
    }
  };

  const handleRestoreSnapshot = async (snap: NoteSnapshot) => {
    if (!activeNote) return;
    try {
      const restored = await restoreSnapshot(
        activeNote.notebookId,
        activeNote.id,
        snap.id
      );
      setActiveNote(restored);
      setHistoryOpen(false);
      showBanner("success", `Stand „${snap.label}“ wiederhergestellt.`);
    } catch (err) {
      showBanner("error", err instanceof Error ? err.message : String(err));
    }
  };

  const handleExportCurrentNotePdf = async () => {
    const current = activeNoteRef.current;
    if (!current || exportingPdf) return;
    setExportPopoverOpen(false);

    try {
      const notebookTitle = currentNotebook?.title ?? "Sprechblatt";
      const outputPath = await pickPdfSavePath(
        sanitizePdfFilename(current.title),
        "Arbeitsblatt als PDF speichern"
      );
      if (!outputPath) return;

      setExportingPdf(true);
      setExportStatusMessage(
        `Arbeitsblatt „${current.title}“ wird als PDF erstellt…`
      );

      const built = await buildWorksheetPdfHtml({
        notebookTitle,
        note: current,
      });
      const result = await exportHtmlToPdf({
        html: built.html,
        outputPath,
        footerTitle: built.footerTitle,
        skipFirstFooter: built.skipFirstFooter,
      });

      const pagesLabel =
        result.pageCount === 1 ? "1 Seite" : `${result.pageCount} Seiten`;
      showBanner(
        "success",
        `Arbeitsblatt als PDF gespeichert (${pagesLabel}).`,
        {
          label: "PDF öffnen",
          onClick: () => {
            openExportedPdf(result.outputPath).catch((err) =>
              showBanner(
                "error",
                err instanceof Error ? err.message : String(err)
              )
            );
          },
        }
      );
    } catch (err) {
      showBanner(
        "error",
        err instanceof Error ? err.message : "PDF-Export fehlgeschlagen"
      );
    } finally {
      setExportingPdf(false);
      setExportStatusMessage("");
    }
  };

  const handleExportNotebookPdf = async (targetNotebook?: NotebookSummary) => {
    const nb = targetNotebook ?? currentNotebook;
    if (!nb || exportingPdf) return;
    setExportPopoverOpen(false);

    try {
      const loadedNotes = await readNotebookNotes(nb.id);
      if (loadedNotes.length === 0) {
        showBanner(
          "info",
          `Das Notizbuch „${nb.title}“ enthält noch keine Arbeitsblätter.`
        );
        return;
      }

      const outputPath = await pickPdfSavePath(
        sanitizePdfFilename(nb.title),
        "Notizbuch als PDF speichern"
      );
      if (!outputPath) return;

      setExportingPdf(true);
      setExportingNotebookId(nb.id);
      setExportStatusMessage(
        `Notizbuch „${nb.title}“ (${loadedNotes.length} ${
          loadedNotes.length === 1 ? "Blatt" : "Blätter"
        }) wird als PDF erstellt…`
      );

      // Include latest in-memory edits if the currently active note belongs to this notebook
      const liveNote = activeNoteRef.current;
      const mergedNotes = loadedNotes.map((doc) =>
        liveNote && liveNote.notebookId === nb.id && liveNote.id === doc.id
          ? liveNote
          : doc
      );

      const built = await buildNotebookPdfHtml({
        notebookTitle: nb.title,
        notes: mergedNotes,
      });
      const result = await exportHtmlToPdf({
        html: built.html,
        outputPath,
        footerTitle: built.footerTitle,
        skipFirstFooter: built.skipFirstFooter,
      });

      const sheetsLabel =
        mergedNotes.length === 1
          ? "1 Blatt"
          : `${mergedNotes.length} Blätter`;
      const pagesLabel =
        result.pageCount === 1 ? "1 Seite" : `${result.pageCount} Seiten`;
      showBanner(
        "success",
        `Notizbuch „${nb.title}“ als PDF gespeichert (${sheetsLabel} · ${pagesLabel}).`,
        {
          label: "PDF öffnen",
          onClick: () => {
            openExportedPdf(result.outputPath).catch((err) =>
              showBanner(
                "error",
                err instanceof Error ? err.message : String(err)
              )
            );
          },
        }
      );
    } catch (err) {
      showBanner(
        "error",
        err instanceof Error
          ? err.message
          : "Notizbuch-PDF-Export fehlgeschlagen"
      );
    } finally {
      setExportingPdf(false);
      setExportingNotebookId(null);
      setExportStatusMessage("");
    }
  };

  const formatTimer = (secs: number): string => {
    const mins = Math.floor(secs / 60)
      .toString()
      .padStart(2, "0");
    const rem = (secs % 60).toString().padStart(2, "0");
    return `${mins}:${rem}`;
  };

  const currentMode: EnrichmentMode =
    settings?.enrichmentMode ?? "enrich_and_correct";
  const enabledElements: EnabledElements =
    settings?.enabledElements ?? DEFAULT_ENABLED_ELEMENTS;
  const activeElementCount = Object.values(enabledElements).filter(Boolean).length;
  const currentNotebook = notebooks.find((n) => n.id === activeNotebookId);

  return (
    <div className="app-shell">
      {screen === "home" ? (
        <>
          {banner && (
            <div className={`toast-banner toast-${banner.tone}`}>
              {banner.tone === "error" ? (
                <AlertCircle size={15} />
              ) : (
                <CheckCircle2 size={15} />
              )}
              <span>{banner.text}</span>
              {banner.action && (
                <button
                  type="button"
                  className="toast-action-btn"
                  onClick={banner.action.onClick}
                >
                  <ExternalLink size={12} />
                  <span>{banner.action.label}</span>
                </button>
              )}
            </div>
          )}

          {exportingPdf && (
            <div className="toast-banner toast-info">
              <Loader2 size={15} className="spin" />
              <span>{exportStatusMessage || "PDF wird erstellt…"}</span>
            </div>
          )}

          <NotebookHome
            notebooks={notebooks}
            vaultPath={settings?.vaultPath ?? ""}
            authStatus={authStatus}
            hasApiKey={Boolean(settings?.cursorApiKey.trim())}
            exportingNotebookId={exportingNotebookId}
            onSelectNotebook={handleOpenNotebookFromHome}
            onCreateNotebook={handleCreateNotebookByTitle}
            onDeleteNotebook={handleDeleteNotebook}
            onExportNotebookPdf={handleExportNotebookPdf}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        </>
      ) : (
        <>
          {/* Left Sidebar inside open Notebook */}
          {sidebarOpen && (
            <aside className="sidebar">
              <div className="sidebar-drag-header" data-tauri-drag-region>
                <button
                  type="button"
                  className="back-books-btn"
                  onClick={handleReturnToHome}
                  title="Zurück zur Notizbuch-Übersicht"
                >
                  <ChevronLeft size={15} />
                  <span>Notizbücher</span>
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setSidebarOpen(false)}
                  title="Seitenleiste einklappen"
                >
                  <PanelLeftClose size={16} />
                </button>
              </div>

              <div className="active-book-banner">
                <span className="book-badge-icon">
                  <BookOpen size={15} />
                </span>
                <div className="active-book-meta">
                  <span className="active-book-caption">Aktuelles Notizbuch</span>
                  <strong className="truncate">
                    {currentNotebook?.title ?? "Notizbuch"}
                  </strong>
                </div>
                <div className="active-book-actions">
                  {currentNotebook && (
                    <button
                      type="button"
                      className="book-sources-icon-btn"
                      onClick={() => handleExportNotebookPdf(currentNotebook)}
                      disabled={exportingPdf || notes.length === 0}
                      title="Ganzes Notizbuch als PDF exportieren (mit Deckblatt & Inhaltsverzeichnis)"
                    >
                      {exportingPdf &&
                      exportingNotebookId === currentNotebook.id ? (
                        <Loader2 size={14} className="spin" />
                      ) : (
                        <FileDown size={14} />
                      )}
                    </button>
                  )}
                  {activeNote && (
                    <button
                      type="button"
                      className="book-sources-icon-btn"
                      onClick={() => setSourcesOpen(true)}
                      title="Modul- & Blatt-Quellen verwalten (PDFs, SRH-Kapitel, Links)"
                    >
                      <Paperclip size={14} />
                    </button>
                  )}
                </div>
              </div>

              {/* Notes Section */}
              <div className="sidebar-section notes-section">
                <div className="sidebar-section-header">
                  <span>Notizblätter</span>
                  <button
                    type="button"
                    className="new-note-pill"
                    onClick={handleCreateNote}
                    disabled={!activeNotebookId}
                  >
                    <Plus size={13} />
                    <span>Neues Blatt</span>
                  </button>
                </div>

                <div className="notes-list">
                  {notes.map((n) => (
                    <div
                      key={n.id}
                      className={`note-card ${
                        activeNote?.id === n.id ? "active" : ""
                      }`}
                    >
                      <button
                        type="button"
                        className="note-select-btn"
                        onClick={async () => {
                          const doc = await readNote(n.notebookId, n.id);
                          setActiveNote(doc);
                          setSelection(null);
                        }}
                      >
                        <div className="note-card-title">
                          <FileText size={13} />
                          <span className="truncate">{n.title}</span>
                        </div>
                        {n.preview && (
                          <p className="note-card-preview">{n.preview}</p>
                        )}
                      </button>
                      <button
                        type="button"
                        className="row-delete-btn"
                        onClick={() => handleDeleteNote(n.id)}
                        title="Notiz löschen"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="sidebar-footer">
                <button
                  type="button"
                  className="settings-footer-btn"
                  onClick={() => setSettingsOpen(true)}
                >
                  <SettingsIcon size={15} />
                  <span>Einstellungen &amp; Modelle</span>
                  <span
                    className={`auth-dot ${
                      authStatus?.loggedIn || settings?.cursorApiKey.trim()
                        ? "online"
                        : "offline"
                    }`}
                    title={
                      authStatus?.loggedIn
                        ? "Cursor-Abo verbunden"
                        : "Cursor noch nicht angemeldet"
                    }
                  />
                </button>
              </div>
            </aside>
          )}

          {/* Main Workspace */}
          <main
            className="workspace-main"
            onClick={() => {
              setElementsPopoverOpen(false);
              setExportPopoverOpen(false);
            }}
          >
            {/* Top Action Bar */}
            <header
              className="top-bar"
              data-tauri-drag-region
              onClick={(e) => e.stopPropagation()}
            >
              <div className="top-bar-left" data-tauri-drag-region>
                {!sidebarOpen && (
                  <div className="collapsed-nav-group">
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => setSidebarOpen(true)}
                      title="Seitenleiste öffnen"
                    >
                      <PanelLeftOpen size={16} />
                    </button>
                    <button
                      type="button"
                      className="back-books-btn compact"
                      onClick={handleReturnToHome}
                    >
                      <ChevronLeft size={14} />
                      <span>Notizbücher</span>
                    </button>
                  </div>
                )}

                <div className="view-segmented">
                  <button
                    type="button"
                    className={viewMode === "paper" ? "active" : ""}
                    onClick={() => setViewMode("paper")}
                  >
                    <Eye size={14} />
                    <span>Lernblatt</span>
                  </button>
                  <button
                    type="button"
                    className={viewMode === "raw" ? "active" : ""}
                    onClick={() => setViewMode("raw")}
                  >
                    <AlignLeft size={14} />
                    <span>Rohtext</span>
                  </button>
                </div>

                <span className="save-indicator" data-tauri-drag-region>
                  {saveState === "saving" ? "Speichert…" : "Gespeichert"}
                </span>
              </div>

              <div className="top-bar-right" data-tauri-drag-region>
                {/* Sources & Grounding Button */}
                <button
                  type="button"
                  className={`ghost-btn grounding-top-btn ${
                    (noteSources?.sources.filter((s) => s.enabled).length ?? 0) >
                      0 && noteSources?.effectiveMode !== "open_web"
                      ? "grounded-active"
                      : ""
                  }`}
                  onClick={() => {
                    setElementsPopoverOpen(false);
                    setExportPopoverOpen(false);
                    setSourcesOpen(true);
                  }}
                  disabled={!activeNote}
                  title="Quellen (SRH-Kapitel, PDFs, Weblinks) & Grounding-Modus für dieses Blatt verwalten"
                >
                  <Paperclip size={14} />
                  <span>{formatGroundingButtonLabel(noteSources)}</span>
                </button>

                {/* Quick Feature Toggles Popover */}
                <div className="elements-dropdown-anchor">
                  <button
                    type="button"
                    className={`ghost-btn ${elementsPopoverOpen ? "active-ghost" : ""}`}
                    onClick={() => {
                      setExportPopoverOpen(false);
                      setElementsPopoverOpen((v) => !v);
                    }}
                    title="Einzelne KI-Funktionen (Mermaid, Excalidraw, SVG, Tabellen …) an- und ausschalten"
                  >
                    <Layers size={14} />
                    <span>Bausteine ({activeElementCount}/7)</span>
                  </button>

                  {elementsPopoverOpen && (
                    <div className="elements-quick-popover">
                      <div className="elements-popover-title">
                        Aktive KI-Funktionen beim Aufbereiten
                      </div>
                      {QUICK_TOGGLE_ITEMS.map((item) => (
                        <label key={item.key} className="elements-quick-row">
                          <input
                            type="checkbox"
                            checked={enabledElements[item.key]}
                            onChange={() => handleToggleElement(item.key)}
                          />
                          <span>{item.label}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>

                {/* Selectable Enrichment Mode */}
                <div
                  className="mode-selector"
                  title="Steuert, wie stark der Cursor KI Agent inhaltlich eingreift"
                >
                  <button
                    type="button"
                    className={
                      currentMode === "structure_only" ? "active" : ""
                    }
                    onClick={() => handleSwitchMode("structure_only")}
                  >
                    Nur strukturieren
                  </button>
                  <button
                    type="button"
                    className={
                      currentMode === "enrich_and_correct" ? "active" : ""
                    }
                    onClick={() => handleSwitchMode("enrich_and_correct")}
                  >
                    Strukturieren &amp; ergänzen
                  </button>
                </div>

                <button
                  type="button"
                  className="enrich-cta-btn"
                  onClick={handleEnrichFullNote}
                  disabled={!activeNote || agentBusy}
                  title="Formatieren und Ergänzen über Cursor KI Agent (⌘ + Shift + F)"
                >
                  {agentBusy ? (
                    <Loader2 size={15} className="spin" />
                  ) : (
                    <Sparkles size={15} />
                  )}
                  <span>
                    {agentBusy
                      ? "Aufbereitung läuft…"
                      : "Formatieren & Ergänzen"}
                  </span>
                </button>

                <button
                  type="button"
                  className="ghost-btn"
                  onClick={openHistoryDrawer}
                  disabled={!activeNote}
                  title="Unformatierte Original-Einsprache & Versionsverlauf anzeigen"
                >
                  <History size={15} />
                  <span>Original &amp; Verlauf</span>
                </button>

                {/* PDF Export Dropdown (Single Worksheet & Full Notebook) */}
                <div className="elements-dropdown-anchor">
                  <button
                    type="button"
                    className={`ghost-btn ${
                      exportPopoverOpen ? "active-ghost" : ""
                    }`}
                    onClick={() => {
                      setElementsPopoverOpen(false);
                      setExportPopoverOpen((v) => !v);
                    }}
                    disabled={(!activeNote && notes.length === 0) || exportingPdf}
                    title="Aktuelles Arbeitsblatt oder ganzes Notizbuch als PDF exportieren"
                  >
                    {exportingPdf ? (
                      <Loader2 size={14} className="spin" />
                    ) : (
                      <FileDown size={14} />
                    )}
                    <span>{exportingPdf ? "Exportiert…" : "PDF"}</span>
                  </button>

                  {exportPopoverOpen && (
                    <div className="elements-quick-popover export-quick-popover">
                      <div className="elements-popover-title">
                        Als PDF exportieren (DIN A4)
                      </div>

                      <button
                        type="button"
                        className="export-menu-item"
                        onClick={handleExportCurrentNotePdf}
                        disabled={!activeNote || exportingPdf}
                      >
                        <span className="export-menu-icon">
                          <FileText size={15} />
                        </span>
                        <span className="export-menu-text">
                          <strong>Dieses Arbeitsblatt</strong>
                          <span className="truncate">
                            {activeNote?.title ?? "Aktuelles Blatt"}
                          </span>
                        </span>
                      </button>

                      <button
                        type="button"
                        className="export-menu-item"
                        onClick={() => handleExportNotebookPdf(currentNotebook)}
                        disabled={!currentNotebook || notes.length === 0 || exportingPdf}
                      >
                        <span className="export-menu-icon">
                          <BookCopy size={15} />
                        </span>
                        <span className="export-menu-text">
                          <strong>Ganzes Notizbuch</strong>
                          <span className="truncate">
                            Deckblatt, Inhalt &amp;{" "}
                            {notes.length === 1
                              ? "1 Blatt"
                              : `${notes.length} Blätter`}
                          </span>
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </header>

            {/* Agent / PDF Export Live Progress Banner */}
            {(agentBusy || exportingPdf) && (
              <div className="agent-progress-bar">
                <Loader2 size={14} className="spin" />
                <span>
                  {exportingPdf
                    ? exportStatusMessage || "PDF wird erstellt…"
                    : agentStatusMessage ||
                      "Cursor KI Agent arbeitet an deinem Blatt…"}
                </span>
              </div>
            )}

            {/* Notification Toast */}
            {banner && (
              <div className={`toast-banner toast-${banner.tone}`}>
                {banner.tone === "error" ? (
                  <AlertCircle size={15} />
                ) : (
                  <CheckCircle2 size={15} />
                )}
                <span>{banner.text}</span>
                {banner.action && (
                  <button
                    type="button"
                    className="toast-action-btn"
                    onClick={banner.action.onClick}
                  >
                    <ExternalLink size={12} />
                    <span>{banner.action.label}</span>
                  </button>
                )}
              </div>
            )}

            {/* The Sheet of Paper */}
            {activeNote ? (
              <PaperSurface
                ref={paperSurfaceRef}
                noteId={activeNote.id}
                content={activeNote.content}
                viewMode={viewMode}
                isRecording={isRecording}
                volatileSpeech={volatileSpeech}
                sttStatusText={sttStatusText}
                onChangeContent={(next) => updateNoteContent(next)}
                onSelectionChange={setSelection}
              />
            ) : (
              <div className="empty-workspace">
                <p>Wähle links eine Notiz aus oder lege ein neues Blatt an.</p>
              </div>
            )}

            {/* Floating Selection Prompt Popover */}
            {selection && (
              <SelectionPromptPopover
                selection={selection}
                mode={currentMode}
                enabledElements={enabledElements}
                busy={agentBusy}
                onSubmit={handleSelectionPromptSubmit}
                onClose={() => setSelection(null)}
              />
            )}

            {/* Bottom Microphone Dock */}
            <div className="mic-dock">
              <button
                type="button"
                className="stt-engine-chip"
                onClick={handleQuickEngineToggle}
                disabled={isRecording}
                title="Zwischen Apple SpeechAnalyzer Live und Whisper Metal GPU wechseln"
              >
                <span className="engine-dot" />
                <span>
                  {settings?.sttEngine === "whisper_metal"
                    ? "Whisper Metal"
                    : "Apple Live"}
                </span>
              </button>

              <div className="mic-btn-wrapper">
                {isRecording && (
                  <span
                    className="mic-halo"
                    style={{
                      transform: `scale(${1.08 + audioLevel * 0.55})`,
                      opacity: 0.35 + audioLevel * 0.5,
                    }}
                  />
                )}
                <button
                  type="button"
                  className={`mic-main-btn ${isRecording ? "recording" : ""}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={toggleRecording}
                  disabled={!activeNote || agentBusy}
                  title={
                    isRecording
                      ? "Aufnahme beenden (⌘ + Shift + Leertaste)"
                      : "Aufs Blatt sprechen (⌘ + Shift + Leertaste)"
                  }
                >
                  {isRecording ? <Square size={20} /> : <Mic size={22} />}
                </button>
              </div>

              <div className="mic-dock-label">
                {isRecording ? (
                  <span className="rec-timer">
                    Aufnahme · {formatTimer(recordingSeconds)}
                  </span>
                ) : (
                  <span className="rec-hint">Einsprechen · ⌘⇧Space</span>
                )}
              </div>
            </div>
          </main>

          {/* Original Transcript & Version History Drawer */}
          <HistoryDrawer
            open={historyOpen}
            history={noteHistory}
            onClose={() => setHistoryOpen(false)}
            onRestoreSnapshot={handleRestoreSnapshot}
          />

          {/* Sources & Grounding Drawer */}
          {activeNote && (
            <SourcesDrawer
              open={sourcesOpen}
              notebookId={activeNote.notebookId}
              notebookTitle={currentNotebook?.title ?? "Notizbuch"}
              noteId={activeNote.id}
              noteTitle={activeNote.title}
              bundle={noteSources}
              onClose={() => setSourcesOpen(false)}
              onBundleChange={setNoteSources}
              onNotify={showBanner}
            />
          )}
        </>
      )}

      {/* Settings Modal (available on both Home and Workspace) */}
      {settings && (
        <SettingsModal
          open={settingsOpen}
          settings={settings}
          capabilities={capabilities}
          authStatus={authStatus}
          loginUrlHint={loginUrlHint}
          onClose={() => setSettingsOpen(false)}
          onSaveSettings={handleSaveSettings}
          onRefreshAuth={refreshAuth}
          onRefreshCapabilities={refreshCapabilities}
        />
      )}
    </div>
  );
}
