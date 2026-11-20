<div align="center">
  <img src="public/app-icon.svg" width="92" height="92" alt="Sprechblatt App Icon" />

  # Sprechblatt

  **Sprich frei auf ein digitales Blatt Papier – statt beim Lernen zu tippen.**  
  Lokale Echtzeit-Spracherkennung auf macOS + skripttreue KI-Strukturierung & Visualisierung über dein bestehendes Cursor-Abo.

  [![Platform](https://img.shields.io/badge/macOS-Apple_Silicon-7F1D3A?style=flat-square&logo=apple&logoColor=white)](#voraussetzungen)
  [![Tauri v2](https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square&logo=tauri&logoColor=white)](https://v2.tauri.app/)
  [![Rust](https://img.shields.io/badge/Backend-Rust-000000?style=flat-square&logo=rust&logoColor=white)](#architektur-im-überblick)
  [![React 19](https://img.shields.io/badge/Frontend-React_19_%2B_TS-2563EB?style=flat-square&logo=react&logoColor=white)](#architektur-im-überblick)
  [![Local STT](https://img.shields.io/badge/STT-100%25_On--Device-059669?style=flat-square)](#1-frei-einsprechen-100--lokal--kostenlos)
  [![Cursor SDK](https://img.shields.io/badge/AI_Agent-%40cursor%2Fsdk-18181B?style=flat-square)](#3-ki-aufbereitung-über-dein-cursor-abo)
</div>

---

## Warum Sprechblatt?

Nach der **Feynman-Methode** lernt man am tiefsten, wenn man ein Thema frei in eigenen Worten laut erklärt. Dabei merkt man sofort, wo echte Verständnislücken stecken.

**Sprechblatt** verbindet dieses freie Sprechen mit einem strukturierten Lernblatt und optionalem **Quellen-Grounding** (ideal für Fernstudium, Vorlesungen, Studienbriefe und Online-Lerneinheiten):

1. **Einsprechen statt Abtippen:** Du erklärst den Stoff frei per Mikrofon – deine Sätze erscheinen live auf dem Blatt (oder genau dort, wo dein Schreibcursor steht).
2. **Gegen deine echten Lernquellen abgleichen (Grounding):** Hänge PDF-Studienbriefe, kopierte Online-Kapitel oder Weblinks ans Notizbuch bzw. Notizblatt – oder nutze offenes Modellwissen + Web-Recherche.
3. **Aufbereiten & Visualisieren:** Auf Knopfdruck strukturiert der **Cursor KI Agent** deine Gedanken, ergänzt fehlende Prüfungsdefinitionen aus deinen Quellen (mit Seitenzahl/Kapitel-Badge) und erzeugt passende Tabellen, Diagramme, Formeln und Selbsttest-Fragen.

---

## Kernfunktionen

### 1. Frei einsprechen (100 % lokal & kostenlos)
* **Apple `SpeechAnalyzer` Live (`macOS 26+`):** Natives Wort-für-Wort-Echtzeit-Streaming auf dem Gerät ohne separaten Modell-Download.
* **Whisper Metal GPU (`whisper-rs`):** Direkt in Rust eingebettetes `whisper.cpp` mit Apple-Silicon-Metal-Beschleunigung und integriertem Modell-Downloader (`Whisper Large v3 Turbo`) – ideal bei deutschen Sätzen mit vielen englischen Fachbegriffen.
* **Cursor-genaues Diktieren:** Sprich ans Blattende, direkt an deine aktuelle Cursor-Position im `Rohtext`- bzw. Inline-Editor oder an eine frei setzbare Mikrofon-Einfügemarke (`🎤`) zwischen zwei Abschnitten auf dem gerenderten Lernblatt.

### 2. Quellen & Grounding (Studienbriefe, Online-Kapitel & Web)
Über **`📎 Quellen & Grounding`** steuerst du pro Notizblatt präzise, worauf sich fachliche Ergänzungen stützen:
* **Zwei Ebenen (Notizbuch & Blatt):** Hinterlege große **PDF-Studienbriefe** einmal für das gesamte Modul-Notizbuch (pro Blatt per Checkbox an-/abwählbar) und ergänze einzelne **Online-Kapitel als Rohtext** (inkl. *„Speichern & nächstes Kapitel“*-Schnellimport für 3–6 Kapitel pro Lerneinheit) oder **öffentliche Weblinks** direkt am jeweiligen Notizblatt.
* **Lokale PDF-Seitenindexierung (`Apple PDFKit`):** PDFs werden beim Hinzufügen komplett offline in seitenweise Abschnitte (`## Seite 1`, `## Seite 2`, …) extrahiert, sodass der Agent selbst 100-seitige Skripte in Millisekunden per `grep` durchsucht und Seitenzahlen zitiert.
* **Drei umschaltbare Grounding-Modi:**
  * **Strikt nur Quellen *(Klausur-Modus)*:** `webSearch` ist technisch gesperrt – Definitionen, Formeln und Korrekturen stammen ausschließlich aus deinen aktiven Quellen.
  * **Quellen + Modell/Web:** Dein Skript hat Vorrang für den Prüfungsstoff; zusätzlich darf die KI anschauliche Beispiele und Eselsbrücken ergänzen.
  * **Offen (Modell + Web-Recherche):** Automatisch aktiv, wenn keine Quelle hinterlegt ist – nutzt Modellwissen plus aktive Internet-Recherche (`webSearch` & `webFetch`).
* **Dezente Herkunfts-Badges:** Ergänzungen zeigen unaufdringlich ihre Herkunft direkt auf dem Lernblatt (z. B. `[Quelle: Kapitel 3]` oder `[Quelle: Studienbrief, S. 18]` in Weinrot vs. `[Ergänzung · Transfer]` in Schiefergrau).

### 3. KI-Aufbereitung über dein Cursor-Abo
* **1-Klick-Anmeldung (`Cursor.auth.login`):** Nutzt direkt den Inklusiv-Pool deines persönlichen Cursor-Abos (alternativ `CURSOR_API_KEY`).
* **Freie Modellwahl:** Abo-Pool-Modelle (`composer-2.5`, `grok-4.7`, `grok-4.6`, `grok-4.5`, `auto`), Drittanbieter-Modelle (`claude-sonnet-4.5`, `claude-opus-4.6`, `gpt-5.4`, `gemini-2.5-pro`), Live-Modellabruf sowie eigene Modell-IDs.
* **Gezielte Maus-Markierungs-Prompts:** Markiere beliebige Textstellen auf dem Blatt, um nur diesen Ausschnitt umzuwandeln (z. B. *„Mach daraus eine Vergleichstabelle“* oder *„Prüfe diesen Absatz gegen Kapitel 2“*).
* **An-/Ausschaltbare KI-Bausteine & eigener Design-Prompt:** Schalte einzelne Elemente jederzeit oben über **`Bausteine (x/7)`** oder in den Einstellungen an/aus und lege mit Vorlagen (*Cornell*, *Visuell*, *Klausurfokus*, *Feynman*) deinen eigenen Stil fest.

### 4. Reiches Lernblatt auf reiner Markdown-Basis (Dropbox-ready)
* **Markdown-Tabellen** & **LaTeX/KaTeX-Formeln** (`$...$` & `$$...$$`)
* **Mermaid-Diagramme** (Flowcharts, Sequenzdiagramme, Mindmaps inkl. Code-Editor)
* **KI-generierte SVG-Konzeptskizzen** & **interaktive Excalidraw-Handskizzen**
* **Merksatz-, Hinweis- & Korrektur-Boxen** (`[!merksatz]`, `[!hinweis]`, `[!achtung]`) sowie aufklappbare **Active-Recall-Prüfungsfragen** (`<details>`)
* **Verlustfreie Historie:** Notizbuch-Startbildschirm, offene `.md`-Ordnerstruktur (perfekt für Dropbox, iCloud Drive oder Git), separates **Original-Einsprache-Protokoll** (`raw-transcript.md`) und automatische Snapshots vor jedem KI-Lauf.

---

## Architektur im Überblick

```mermaid
flowchart LR
    Mic["Mikrofon"] --> STT["Lokales STT<br/>(Apple SpeechAnalyzer / Whisper Metal)"]
    STT -->|"Live-Text am Cursor"| Paper["Blatt-Papier-Editor<br/>(React 19 + TypeScript)"]
    Sources["Quellen: PDF / Kapitel / URL"] -->|"Apple PDFKit + Cache"| Vault[("Lokaler Markdown-Vault<br/>(.md, _sources, _history)")]
    Paper <-->|"Echtzeit-Speicherung"| Vault
    Paper -->|"Formatieren & Ergänzen<br/>oder Bereichs-Prompt"| Tauri["Tauri v2 Rust Core"]
    Tauri <-->|"@cursor/sdk + Grounding-Regeln"| Agent["Cursor KI Agent"]
    Agent <-->|"grep / read (_sources)<br/>& edit (.md)"| Vault
```

Detaillierte technische Dokumentation zur gesamten Architektur und Roadmap:
* [`documentation/01-project-status.md`](documentation/01-project-status.md) – Vollständiger technischer Projektstatus & Subsystem-Referenz
* [`documentation/02-future-learning-ideas.md`](documentation/02-future-learning-ideas.md) – Geplante Lern-Features (Mündlicher Prüfer, Multimodale Folien, Lernampel, Anki/PDF-Export)

---

## Voraussetzungen

* **macOS 26+** auf Apple Silicon *(empfohlen für Apple `SpeechAnalyzer` Live & Metal-GPU; Basis-Build ab macOS 15+)*
* **Xcode Command Line Tools** (`swiftc` & `clang`) sowie **CMake** (`brew install cmake`, für `whisper-rs`)
* **Rust Toolchain** (`rustup` / `cargo`)
* **Node.js >= 22.13** (für Vite & `@cursor/sdk`)
* Aktives **Cursor-Abo** (Anmeldung direkt in den App-Einstellungen per Browser-Login)

---

## Schnellstart & Build

```bash
# 1. Abhängigkeiten installieren
npm install

# 2. macOS-App im Entwicklungsmodus starten
npm run dev:app

# Optional: Fertiges macOS App-Bundle (.app / .dmg) bauen
npm run build:app
```

---

## Tastenkürzel

| Aktion | Tastenkürzel |
| :--- | :--- |
| Mikrofon starten / stoppen | `⌘ + Shift + Leertaste` |
| Ganzes Blatt „Formatieren & Ergänzen“ | `⌘ + Shift + F` |
| Inline-Abschnitt übernehmen | `⌘ + Enter` |
| Inline-Bearbeitung abbrechen | `Esc` |

---

## Themen & Tags

`#sprechblatt` `#feynman-technique` `#voice-learning` `#active-recall` `#fernstudium` `#macos` `#apple-silicon` `#tauri-v2` `#rust` `#react` `#typescript` `#speech-to-text` `#whisper-cpp` `#speech-analyzer` `#cursor-sdk` `#ai-tutor` `#grounded-ai` `#markdown-notes`
