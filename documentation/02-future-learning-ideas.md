# 02 – Ideen & Ausbaustufen für wirksames Lernen (`sprechblatt`)

**Stand:** 20. November 2026  
**Status:** Konzeptsammlung für kommende Entwicklungs-Sessions *(Hinweis: PDF-Studienbriefe, Kapitel-Rohtexte & Weblinks als Grounding-Quellen wurden am 20.11.2026 bereits vollständig umgesetzt – siehe [`01-project-status.md`](01-project-status.md))*.

Dieses Dokument hält weiterführende didaktische Funktionen fest, die perfekt zum Kernprinzip von **Sprechblatt** (*„Sprechen statt Tippen“* + lokales STT + Cursor KI Agent) passen, inklusive konkreter technischer Anknüpfungspunkte an die bestehende Codebasis.

---

## 1. Mündlicher Prüfungs- & Feynman-Check („Abfrage-Modus“)

### Didaktischer Nutzen
Klassische Karteikarten prüfen oft nur Stichworte ab. In einer echten Prüfung oder im Beruf muss man Zusammenhänge jedoch frei in ganzen Sätzen erklären können. Da Mikrofon + STT + Cursor Agent bereits vorhanden sind, lässt sich ein vollwertiger **mündlicher Prüfer / Tutor** realisieren.

### Ablauf in der UI
1. In einem geöffneten Notizbuch (oder einer einzelnen Notiz) gibt es oben den Modus **„Mündlich abfragen“**.
2. Der Cursor KI Agent liest die `.md`-Notizen des Notizbuchs und stellt eine konkrete Verständnisfrage.
3. Der Nutzer klickt auf das **Mikrofon** und beantwortet die Frage frei aus dem Gedächtnis (ohne auf das Notizblatt zu schauen – das Blatt ist währenddessen ausgeblendet).
4. Der Agent vergleicht die gesprochene Antwort mit dem Notizbuch-Inhalt und zeigt eine kompakte Auswertung:
   * **Was richtig & präzise erklärt wurde** (Grün)
   * **Welche Details oder Fachbegriffe gefehlt haben** (Gelb)
   * **Etwaige Missverständnisse** (Burgunder/Rot) inkl. Direktlink zur Stelle im Lernblatt.

### Technische Umsetzung im bestehenden Projekt
* **Neuer Subcommand in `agent-bridge/runner.mjs`:** `oral-quiz-question` & `oral-quiz-evaluate` (mit `tools: ["read", "glob", "grep", "ls"]` im jeweiligen `notebookDir`).
* **Frontend:** Eigenes Komponent-View `src/components/OralExamModal.tsx`, das dieselben `onSttTranscript`-Events wie `PaperSurface` nutzt.

---

## 2. Vorlesungsfolien, Screenshots & PDFs besprechen (Multimodales Lernen)

### Didaktischer Nutzen
Beim Lernen aus Vorlesungsfolien, Buchseiten oder Architekturdiagrammen hilft es enorm, eine Grafik auf das Blatt zu ziehen, sie mit eigenen Worten per Mikrofon zu erklären und anschließend vom KI-Agenten prüfen zu lassen, ob man alle Aspekte der Abbildung richtig erfasst hat.

### Ablauf in der UI
1. Per Drag & Drop oder Zwischenablage (`⌘ + V`) wird ein Bild/Screenshot in die Notiz eingefügt (gespeichert unter `<notizbuch>/_assets/<dateiname>.png` und als `![](_assets/...)` verlinkt).
2. Darunter spricht man seine eigene Erklärung ein.
3. Beim Klick auf **„Formatieren & Ergänzen“** sieht das Vision-fähige Modell im Cursor SDK (`SDKUserMessage.images` bzw. das eingebaute `read`-Tool auf `.png`/`.jpg`/`.webp`!) sowohl das Bild als auch das Gesprochene und ergänzt fehlende Beschriftungen oder Zusammenhänge.

### Technische Umsetzung im bestehenden Projekt
* **`src-tauri/src/vault.rs`:** Command `save_note_asset(notebook_id, filename, bytes)` zum Ablegen von Bildern in `<notebook>/_assets/`.
* **Tauri Asset Protocol / Base64-Auflösung** in `PaperSurface.tsx` für lokale `_assets/`-Bilder.
* **`@cursor/sdk`:** Das eingebaute `read`-Tool des lokalen Agenten kann Bilder im `notebookDir` bereits nativ visuell analysieren.

---

## 3. Globale Volltextsuche (`⌘ + K`) & Lernstatus-Ampel (Spaced Repetition Light)

### Didaktischer Nutzen
Wenn Notizbücher über Wochen wachsen, möchte man einerseits sofort jeden Begriff wiederfinden (`⌘ + K`) und andererseits auf einen Blick sehen, welche Themen schon sicher sitzen und welche vor einer Prüfung wiederholt werden müssen.

### Ablauf in der UI
* **Schnellsuche (`⌘ + K`):** Durchsucht alle Notizbücher, Notiztitel, `.md`-Inhalte und sogar die `raw-transcript.md`-Originalaufnahmen in Echtzeit.
* **Lernstatus pro Notizblatt:** Kleiner Status-Umschalter oben auf dem Blatt & in der Seitenleiste:
  * ⚪ **Neu / Offen**
  * 🟡 **Wiederholen**
  * 🟢 **Sitzt sicher**
* Auf dem **Notizbuch-Startbildschirm (`NotebookHome.tsx`)** zeigt ein kleiner Fortschrittsbalken pro Buch z. B. *„8 von 12 Blättern sitzen sicher“* sowie einen Filter *„Heute wiederholen“*.

### Technische Umsetzung im bestehenden Projekt
* **Speicherung:** Leichtgewichtiges YAML-Frontmatter oben in der `.md`-Datei (oder `_meta.json` im Notizbuch), damit der Status auch über **Dropbox / Git** automatisch mitwandert.
* **Rust-Suche:** Schneller `search_vault(query)`-Command in `src-tauri/src/vault.rs`.

---

## 4. Notizbuch-spezifische Profile (Design-Prompt & Bausteine pro Fach)

### Didaktischer Nutzen
Für *Informatik / Systemarchitektur* braucht man oft Mermaid-Sequenzdiagramme und Codeblöcke; für *Jura / Geisteswissenschaften* eher strukturierte Argumentations-Tabellen und Merksätze ohne Matheformeln; für *Physik / Mathe* vor allem LaTeX-Formeln und SVG-Skizzen.

### Technische Umsetzung im bestehenden Projekt
* Erweiterung von `NotebookMeta` (`_notebook.json` in `src-tauri/src/vault.rs`) um optionale Felder:
  * `designPromptOverride?: Option<String>`
  * `enabledElementsOverride?: Option<EnabledElements>`
* Wenn gesetzt, überschreiben sie die globalen Einstellungen aus `AppSettings` automatisch beim Aufschlagen des jeweiligen Notizbuchs.

---

## 5. Export: Druckfertiges PDF & Anki-Karteikarten

### Didaktischer Nutzen
* **PDF-Export / Druckansicht:** Fertig aufbereitete Lernblätter (inkl. gerenderter Tabellen, Mermaid-Diagramme, SVGs und KaTeX-Formeln) sauber als A4-PDF exportieren oder ausdrucken.
* **Anki-Export (`.tsv` / `.apkg`):** Alle aufklappbaren `<details><summary>Frage</summary>Antwort</details>`-Blöcke eines Notizbuchs mit einem Klick als Karteikarten-Deck für Anki exportieren.

### Technische Umsetzung im bestehenden Projekt
* **PDF:** `@media print`-Stylesheet in `src/styles.css` (blendet Sidebar, Topbar und Mikrofon-Dock aus, klappt optional `<details>` ein oder aus) + macOS WebView Print/PDF-Dialog.
* **Anki:** Parser über alle `.md`-Dateien eines Notizbuchs in `vault.rs`, der `<details>`-Paare sowie `[!merksatz]`-Boxen als CSV/TSV in einen gewählten Zielordner exportiert.

---

## 6. Audio-Zeitanker (Optionales Nachhören der eigenen Einsprache)

### Didaktischer Nutzen
Manchmal möchte man Wochen später noch einmal genau hören, *wie* man einen Gedanken ursprünglich formuliert hat.

### Technische Umsetzung im bestehenden Projekt
* Optionaler Schalter in den Einstellungen (*„Audio-Aufnahmen lokal aufbewahren“*), der den komprimierten Opus/M4A-Mitschnitt unter `_history/<notiz-slug>/audio/` ablegt und in `HistoryDrawer.tsx` neben jedem `[Einsprache · Zeitstempel]`-Block einen kleinen Play-Button anbietet.
