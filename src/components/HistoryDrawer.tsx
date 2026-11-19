import { useState } from "react";
import {
  History,
  Mic,
  RotateCcw,
  Copy,
  Check,
  X,
  Clock,
} from "lucide-react";
import type { NoteHistory, NoteSnapshot } from "../types";

interface HistoryDrawerProps {
  open: boolean;
  history: NoteHistory | null;
  onClose: () => void;
  onRestoreSnapshot: (snapshot: NoteSnapshot) => void;
}

export function HistoryDrawer({
  open,
  history,
  onClose,
  onRestoreSnapshot,
}: HistoryDrawerProps) {
  const [tab, setTab] = useState<"transcript" | "snapshots">("transcript");
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<string | null>(
    null
  );
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const snapshots = history?.snapshots ?? [];
  const activeSnap =
    snapshots.find((s) => s.id === selectedSnapshotId) ?? snapshots[0] ?? null;

  const copyTranscript = async () => {
    if (!history?.rawTranscript) return;
    await navigator.clipboard.writeText(history.rawTranscript);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside
        className="history-drawer"
        onClick={(e) => e.stopPropagation()}
        aria-label="Original-Einsprache und Versionsverlauf"
      >
        <div className="drawer-header">
          <div className="drawer-title">
            <History size={17} />
            <span>Original-Einsprache &amp; Verlauf</span>
          </div>
          <button
            type="button"
            className="icon-close-btn"
            onClick={onClose}
            aria-label="Schließen"
          >
            <X size={16} />
          </button>
        </div>

        <div className="drawer-tabs">
          <button
            type="button"
            className={`drawer-tab ${tab === "transcript" ? "active" : ""}`}
            onClick={() => setTab("transcript")}
          >
            <Mic size={14} />
            <span>Original-Einsprache</span>
          </button>
          <button
            type="button"
            className={`drawer-tab ${tab === "snapshots" ? "active" : ""}`}
            onClick={() => setTab("snapshots")}
          >
            <Clock size={14} />
            <span>Versionen ({snapshots.length})</span>
          </button>
        </div>

        {tab === "transcript" ? (
          <div className="drawer-body">
            <p className="drawer-hint">
              Jeder eingesprochene Satz wird hier unverändert protokolliert –
              selbst wenn der Cursor KI Agent dein Blatt mehrfach umstrukturiert.
            </p>
            {history?.rawTranscript ? (
              <>
                <div className="drawer-actions-row">
                  <button
                    type="button"
                    className="ghost-chip"
                    onClick={copyTranscript}
                  >
                    {copied ? <Check size={13} /> : <Copy size={13} />}
                    <span>{copied ? "Kopiert" : "Alles kopieren"}</span>
                  </button>
                </div>
                <pre className="raw-transcript-box">{history.rawTranscript}</pre>
              </>
            ) : (
              <div className="empty-drawer-state">
                Noch keine Spracheingabe für diese Notiz aufgezeichnet.
              </div>
            )}
          </div>
        ) : (
          <div className="drawer-body snapshots-layout">
            {snapshots.length === 0 ? (
              <div className="empty-drawer-state">
                Vor jeder KI-Aufbereitung legt Sprechblatt hier automatisch
                einen Sicherungspunkt an.
              </div>
            ) : (
              <>
                <div className="snapshot-list">
                  {snapshots.map((snap) => (
                    <button
                      key={snap.id}
                      type="button"
                      className={`snapshot-item ${
                        activeSnap?.id === snap.id ? "active" : ""
                      }`}
                      onClick={() => setSelectedSnapshotId(snap.id)}
                    >
                      <span className="snapshot-label">{snap.label}</span>
                      <span className="snapshot-time">{snap.createdAt}</span>
                    </button>
                  ))}
                </div>
                {activeSnap && (
                  <div className="snapshot-preview-pane">
                    <div className="snapshot-preview-header">
                      <span>Stand vom {activeSnap.createdAt}</span>
                      <button
                        type="button"
                        className="primary-small-btn"
                        onClick={() => onRestoreSnapshot(activeSnap)}
                      >
                        <RotateCcw size={13} />
                        <span>Diesen Stand wiederherstellen</span>
                      </button>
                    </div>
                    <pre className="raw-transcript-box">
                      {activeSnap.content}
                    </pre>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
