import { Agent, Cursor, CursorAgentError } from "@cursor/sdk";

function emit(payload) {
  process.stdout.write(JSON.stringify(payload) + "\n");
}

function readStdinJson() {
  return new Promise((resolve, reject) => {
    let raw = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      raw += chunk;
    });
    process.stdin.on("end", () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(new Error(`Ungültiges JSON auf stdin: ${err.message}`));
      }
    });
    process.stdin.on("error", reject);
  });
}

function normalizeEnabledElements(raw) {
  return {
    tables: raw?.tables ?? true,
    mermaid: raw?.mermaid ?? true,
    svgSketches: raw?.svgSketches ?? true,
    excalidraw: raw?.excalidraw ?? false,
    mathFormulas: raw?.mathFormulas ?? true,
    callouts: raw?.callouts ?? true,
    activeRecallQuiz: raw?.activeRecallQuiz ?? true,
  };
}

function normalizeGrounding(raw) {
  const activeSources = Array.isArray(raw?.activeSources) ? raw.activeSources : [];
  const rawMode = raw?.effectiveMode || "open_web";
  const effectiveMode =
    activeSources.length === 0
      ? "open_web"
      : rawMode === "strict_sources" ||
          rawMode === "sources_plus_model" ||
          rawMode === "open_web"
        ? rawMode
        : "strict_sources";
  return {
    effectiveMode,
    activeSources,
  };
}

function resolveDisallowedToolsForEnrich(grounding, mode) {
  const base = ["shell", "delete", "task", "askQuestion"];
  if (mode === "structure_only") {
    return [...base, "webSearch", "webFetch"];
  }
  if (grounding.effectiveMode === "strict_sources" && grounding.activeSources.length > 0) {
    const hasUrlSource = grounding.activeSources.some((s) => s.kind === "url");
    if (hasUrlSource) {
      return [...base, "webSearch"];
    }
    return [...base, "webSearch", "webFetch"];
  }
  return base;
}

function resolveAllowedToolsForSelection(grounding, mode) {
  const base = ["read", "glob", "grep", "ls"];
  if (mode === "structure_only") {
    return base;
  }
  if (grounding.effectiveMode === "strict_sources" && grounding.activeSources.length > 0) {
    const hasUrlSource = grounding.activeSources.some((s) => s.kind === "url");
    return hasUrlSource ? [...base, "webFetch"] : base;
  }
  return [...base, "webSearch", "webFetch"];
}

function formatSourceListForPrompt(activeSources) {
  return activeSources
    .map((src, idx) => {
      const scopeLabel =
        src.scope === "notebook" ? "Notizbuch-Quelle" : "Blatt-Quelle";
      if (src.kind === "pdf") {
        const pages = src.pageCount ? `, ${src.pageCount} Seiten` : "";
        const pdfHint = src.originalPdfRelPath
          ? ` (Original-PDF bei Grafiken: \`${src.originalPdfRelPath}\`)`
          : "";
        return `${idx + 1}. **${src.title}** [${scopeLabel} · PDF${pages}] → Durchsuchbarer Seitentext: \`${src.fileRelPath}\`${pdfHint}`;
      }
      if (src.kind === "url") {
        const cacheHint = src.fileRelPath
          ? ` → Gecachter Text: \`${src.fileRelPath}\` | Live-URL: ${src.url}`
          : ` → Live-URL (via webFetch abrufbar): ${src.url}`;
        return `${idx + 1}. **${src.title}** [${scopeLabel} · Weblink]${cacheHint}`;
      }
      return `${idx + 1}. **${src.title}** [${scopeLabel} · Kapitel-/Rohtext] → Datei: \`${src.fileRelPath}\``;
    })
    .join("\n");
}

function buildGroundingGuidance(grounding, mode) {
  const { effectiveMode, activeSources } = grounding;

  if (mode === "structure_only") {
    if (activeSources.length > 0) {
      return `\nHINTERLEGTE FACHQUELLEN (nur zur Rechtschreib-/Fachbegriff-Prüfung, da "Nur strukturieren" aktiv ist):
${formatSourceListForPrompt(activeSources)}
- Übernimm bei Bedarf die exakte Schreibweise von Fachbegriffen oder Namen aus diesen Quellen, aber füge KEINE neuen inhaltlichen Abschnitte hinzu.\n`;
    }
    return "";
  }

  if (effectiveMode === "strict_sources" && activeSources.length > 0) {
    return `\nQUELLEN-GROUNDING: STRIKT NUR HINTERLEGTE QUELLEN (Klausur- & Skript-Modus)
Für dieses Notizblatt hat der Nutzer folgende verbindliche Lernquellen hinterlegt:
${formatSourceListForPrompt(activeSources)}

VERBINDLICHE GROUNDING-REGELN:
1. **Zuerst Quellen auswerten:** Nutze vor dem Schreiben \`grep\` (bei längeren PDFs/Kapiteln zuerst nach Schlüsselbegriffen suchen!) und \`read\`, um die relevanten Stellen in den oben genannten \`_sources/files/...\`-Dateien zu lesen. In extrahierten PDFs findest du exakte Seitenmarkierungen (\`## Seite X\`).
2. **Strikte Quellentreue:** Stütze ALLE fachlichen Ergänzungen, Definitionen, Aufzählungen, Modelle, Formeln und Fehlerkorrekturen **ausschließlich** auf diese hinterlegten Quellen. Erfinde KEINE Fakten aus allgemeinem Modellwissen hinzu, die nicht durch die Quellen gedeckt sind. Falls der Nutzer etwas erwähnt, das in den Quellen nicht vorkommt, strukturiere seine eigene Aussage sprachlich sauber, ohne unbelegtes Wissen hinzuzudichten.
3. **Dezente Herkunftshinweise (Badges):** Kennzeichne aus den Quellen ergänzte Fakten, Definitionen oder Korrekturen dezent am Satz- oder Absatzende als Inline-Code im Format \`\` \`[Quelle: <Kurztitel>]\` \`\` bzw. bei PDFs mit exakter Seitenzahl \`\` \`[Quelle: <Kurztitel>, S. 14]\` \`\`. Setze diese Hinweise gezielt pro Sinnabschnitt (nicht hinter jedes einzelne Wort), damit das Lernblatt ruhig und edel wirkt.\n`;
  }

  if (effectiveMode === "sources_plus_model" && activeSources.length > 0) {
    return `\nQUELLEN-GROUNDING: SKRIPT-QUELLEN PRIMÄR + MODELL/WEB FÜR BEISPIELE & TRANSFER
Für dieses Notizblatt sind folgende primäre Lernquellen hinterlegt:
${formatSourceListForPrompt(activeSources)}

VERBINDLICHE GROUNDING-REGELN:
1. **Skript hat Vorrang:** Durchsuche und lies ZUERST die oben genannten \`_sources/files/...\`-Dateien mit \`grep\` und \`read\`. Alle Definitionen, Fachbegriffe, Systematiken und Klausurinhalte müssen exakt zu diesen Quellen passen.
2. **Erlaubter Transfer & Zusatzwissen:** Wo die Quellen knapp sind oder ein praktisches Beispiel das Verständnis verbessert, darfst du dein Modellwissen sowie \`webSearch\`/\`webFetch\` nutzen, um anschauliche Beispiele, Eselsbrücken oder Hintergrundkontext zu ergänzen.
3. **Klare optische Herkunftshinweise (Badges):**
   - Markiere Ergänzungen/Definitionen aus den hinterlegten Quellen dezent am Absatz-/Satzende mit \`\` \`[Quelle: <Kurztitel>]\` \`\` bzw. \`\` \`[Quelle: <Kurztitel>, S. X]\` \`\`.
   - Markiere zusätzliche Beispiele oder Erklärungen aus Modell-/Web-Wissen klar unterscheidbar mit \`\` \`[Ergänzung · Transfer]\` \`\` bzw. \`\` \`[Web-Recherche]\` \`\`, damit beim Lernen für die Prüfung sofort sichtbar ist, was aus dem Originalskript stammt und was Zusatzwissen ist.\n`;
  }

  return `\nQUELLEN-GROUNDING: OFFEN (Modellwissen + aktive Internet-Recherche)
Für dieses Notizblatt ist kein einschränkendes Skript-Grounding festgelegt.
- Nutze dein fachliches Wissen und setze bei konkreten Fakten, Definitionen, Studien, Normen oder aktuellen Zusammenhängen aktiv \`webSearch\` und \`webFetch\` ein, um präzise und verlässlich zu ergänzen.
- **Dezente Herkunftshinweise:** Wenn du inhaltliche Ergänzungen über das vom Nutzer Gesprochene hinaus einfügst, kennzeichne diese dezent am Absatzende mit \`\` \`[Ergänzung]\` \`\` bzw. bei konkreter Online-Recherche mit \`\` \`[Web-Recherche: <Kurzquelle>]\` \`\`, sodass eigene Gedanken und KI-Ergänzungen transparent unterscheidbar bleiben.\n`;
}

function buildDesignPromptSection(designPrompt) {
  const clean = typeof designPrompt === "string" ? designPrompt.trim() : "";
  if (!clean) {
    return "";
  }
  return `\nPERSÖNLICHER DESIGN- & AUFBEREITUNGS-PROMPT DES NUTZERS (höchste Priorität für Stil, Gliederung, Tonfall & Visualisierungen):
<user_design_prompt>
${clean}
</user_design_prompt>\n`;
}

function buildElementsGuidance(enabled) {
  const allowed = [];
  const forbidden = [];

  if (enabled.tables) {
    allowed.push(
      `- **Markdown-Tabellen** (GitHub-Flavored Markdown) für Vergleiche, Übersichten, Vor-/Nachteile oder Eigenschaften.`
    );
  } else {
    forbidden.push("Markdown-Tabellen");
  }

  if (enabled.mermaid) {
    allowed.push(
      `- **Mermaid-Diagramme** (\`\`\`mermaid ... \`\`\`) für Abläufe, Prozesse, Ursache-Wirkungs-Ketten, Mindmaps oder Zustände. WICHTIG in Mermaid: Setze Knotentexte mit Sonderzeichen/Klammern/Umlauten immer in doppelte Anführungszeichen, z. B. \`A["Schritt 1: Eingabe (Audio)"] --> B["Verarbeitung"]\`.`
    );
  } else {
    forbidden.push("Mermaid-Diagramme (```mermaid)");
  }

  if (enabled.svgSketches) {
    allowed.push(
      `- **SVG-Konzeptskizzen** (\`\`\`svg ... \`\`\`) für anschauliche Architektur-, Geometrie-, Anatomie- oder System-Schaubilder:
  Nutze ein sauberes \`<svg viewBox="0 0 680 300" xmlns="http://www.w3.org/2000/svg">\` mit abgerundeten Formen, klaren Pfeilen, edlen gedämpften Lehrbuch-Farben (\`#7f1d3a\` Burgunder, \`#1e293b\`, \`#2563eb\`, \`#059669\`, \`#f8fafc\`) und gut lesbarer Schrift (\`font-family="system-ui, sans-serif"\`).`
    );
  } else {
    forbidden.push("SVG-Skizzen (```svg)");
  }

  if (enabled.excalidraw) {
    allowed.push(
      `- **Interaktive Excalidraw-Skizzen** (\`\`\`excalidraw ... \`\`\`), die der Nutzer im Handzeichnungs-Look direkt mit der Maus weiterbearbeiten kann:
  Schreibe valides JSON der Form: \`{"type":"excalidraw","version":2,"elements":[{"id":"box1","type":"rectangle","x":60,"y":60,"width":180,"height":70,"strokeColor":"#7f1d3a","backgroundColor":"#fdf2f5","fillStyle":"solid","roughness":1},{"id":"lbl1","type":"text","x":85,"y":83,"width":130,"height":25,"text":"Kernbegriff","fontSize":18,"fontFamily":1},{"id":"arr1","type":"arrow","x":245,"y":95,"width":90,"height":0,"points":[[0,0],[90,0]],"strokeColor":"#18181b"}]}\``
    );
  } else {
    forbidden.push("Excalidraw-Skizzen (```excalidraw)");
  }

  if (enabled.callouts) {
    allowed.push(
      `- **Merksatz- & Hinweis-Boxen** als Blockquotes:
  \`> [!merksatz] Merksatz-Titel\` gefolgt von \`> Text...\`, \`> [!hinweis] Hintergrund / Tipp\` oder \`> [!achtung] Häufiger Denkfehler / Korrektur\`.`
    );
  } else {
    forbidden.push("Callout-Boxen (> [!merksatz] / [!hinweis] / [!achtung])");
  }

  if (enabled.mathFormulas) {
    allowed.push(
      `- **Mathematische / naturwissenschaftliche Formeln** via LaTeX (\`$...$\` inline und \`$$...$$\` als eigener Formelblock).`
    );
  } else {
    forbidden.push("LaTeX-Matheformeln ($...$ / $$...$$)");
  }

  if (enabled.activeRecallQuiz) {
    allowed.push(
      `- **Active-Recall-Klappkarten** via HTML \`<details>\`:
  \`<details><summary>Prüfungsfrage hier...</summary>\\n\\nAntwort hier...\\n</details>\``
    );
  } else {
    forbidden.push("Active-Recall-Klappkarten (<details>)");
  }

  const allowedBlock =
    allowed.length > 0
      ? `AKTIVIERTE BAUSTEINE (nutze NUR passende Elemente aus dieser freigeschalteten Liste):\n${allowed.join(
          "\n"
        )}`
      : `AKTIVIERTE BAUSTEINE: Nur klassischer Markdown-Text (Überschriften, Absätze, Listen, Fettdruck).`;

  const forbiddenBlock =
    forbidden.length > 0
      ? `\nDEAKTIVIERTE BAUSTEINE – STRIKT VERBOTEN (der Nutzer hat diese Funktionen abgeschaltet; erzeuge NIEMALS folgende Elemente: ${forbidden.join(
          ", "
        )}): Halte dich strikt daran!`
      : "";

  return `${allowedBlock}${forbiddenBlock}`;
}

function buildEnrichPrompt({
  noteFileName,
  mode,
  designPrompt,
  enabledElements,
  grounding,
}) {
  const enabled = normalizeEnabledElements(enabledElements);

  const modeGuidance =
    mode === "structure_only"
      ? `MODUS: NUR MEINE WORTE STRUKTURIEREN (Strikte Texttreue)
- Verwende AUSSCHLIESSLICH die Informationen, Gedanken und Aussagen, die bereits im Rohtext stehen.
- Füge KEIN neues Faktenwissen hinzu, das nicht gesprochen wurde.
- Glätte mündliche Füllwörter ("ähm", Wortwiederholungen, Satzabbrüche), korrigiere Grammatik/Rechtschreibung behutsam und bringe den Text in eine klare, gut lernbare Struktur.
- Visualisiere die bereits genannten Zusammenhänge dort, wo es das Verständnis verbessert, ausschließlich mit den unten freigeschalteten Bausteinen.`
      : `MODUS: STRUKTURIEREN & FACHLICH ERGÄNZEN (Aktiver Lern-Tutor)
- Gliedere und veredle den eingesprochenen Rohtext zu einem hochwertigen, ästhetischen Lernblatt auf Deutsch.
- Glätte mündliche Füllwörter und Satzabbrüche, bewahre aber den persönlichen Lernfokus des Nutzers.
- Denke fachlich aktiv mit: Ergänze wichtige fehlende Zusammenhänge, präzise Definitionen oder anschauliche Beispiele dort, wo Lücken im Gesagten sind (gemäß den untenstehenden Grounding-Regeln!).${
          enabled.callouts
            ? "\n- Falls im Gesagten ein fachlicher Irrtum oder eine Abweichung zur Quelle steckt, korrigiere ihn freundlich in einer `> [!achtung]`-Box."
            : ""
        }${
          enabled.activeRecallQuiz
            ? "\n- Erstelle am Ende der Notiz 2–4 aufklappbare Active-Recall-Selbsttestfragen (`<details><summary>...</summary>...</details>`), passend zum Prüfungsstoff."
            : ""
        }`;

  const sourceStepHint =
    grounding.activeSources.length > 0 && mode !== "structure_only"
      ? `2. Durchsuche und lies die oben aufgelisteten hinterlegten Quellen in \`_sources/files/...\` gezielt mit \`grep\` und \`read\` (bzw. \`webFetch\` bei Live-URLs), um das Gesagte gegen den Lehrstoff abzugleichen.\n3. Bearbeite ausschließlich die Datei \`${noteFileName}\` direkt mit dem \`edit\`-Tool (verändere NIEMALS Dateien in \`_sources/\`!) und speichere dort das fertig aufbereitete Markdown-Dokument.`
      : `2. Bearbeite ausschließlich die Datei \`${noteFileName}\` direkt mit dem \`edit\`-Tool und speichere dort das fertig aufbereitete Markdown-Dokument.`;

  return `Du bist der KI-Lernassistent in der macOS-App "Sprechblatt".
Im aktuellen Arbeitsverzeichnis (einem Notizbuch-Ordner) liegt die Notizdatei \`${noteFileName}\`.
Der Nutzer hat seine Gedanken frei per Mikrofon auf dieses "Blatt Papier" eingesprochen.

${modeGuidance}
${buildGroundingGuidance(grounding, mode)}
${buildDesignPromptSection(designPrompt)}
AUFGABE:
1. Lies zuerst \`${noteFileName}\` mit dem \`read\`-Tool.
${sourceStepHint}

${buildElementsGuidance(enabled)}

Antworte zum Schluss nur mit einer kurzen Zusammenfassung auf Deutsch (1–2 Sätze), was du auf dem Blatt strukturiert und ggf. anhand welcher Quellen ergänzt hast.`;
}

function buildSelectionPrompt({
  noteFileName,
  selectedText,
  userPrompt,
  fullNoteContent,
  mode,
  designPrompt,
  enabledElements,
  grounding,
}) {
  const enabled = normalizeEnabledElements(enabledElements);

  return `Du arbeitest in der Lern-App "Sprechblatt" an einem konkret mit der Maus markierten Textbereich aus der Notiz \`${noteFileName}\`.

GESAMTKONTEXT DER NOTIZ (nur zur Orientierung – NICHT komplett zurückgeben!):
<full_note>
${fullNoteContent}
</full_note>

VOM NUTZER MARKIERTER BEREICH (dieser Teil soll ersetzt/aufbereitet werden):
<selected_section>
${selectedText}
</selected_section>

ANWEISUNG DES NUTZERS FÜR DIESEN BEREICH:
"${userPrompt}"
(Grundmodus: ${mode === "structure_only" ? "Strikt bei den vorhandenen Aussagen bleiben" : "Darf fachlich sinnvoll ergänzen & präzisieren"})
${buildGroundingGuidance(grounding, mode)}
${buildDesignPromptSection(designPrompt)}
${buildElementsGuidance(enabled)}
(Ausnahme: Falls der Nutzer in seiner obigen direkten Bereichs-Anweisung explizit nach einem ganz bestimmten Diagrammtyp fragt, hat seine direkte Anweisung Vorrang.)

WICHTIGSTE AUSGABEREGEL:
Gib das fertige Ersatz-Markdown für den markierten Bereich EXAKT eingeschlossen in \`<replacement>\` und \`</replacement>\` Tags aus, ohne einleitende Erklärungen innerhalb der Tags.
Beispiel:
<replacement>
...dein aufbereiteter Bereich...
</replacement>`;
}

function extractReplacement(rawText) {
  const match = rawText.match(/<replacement>\s*([\s\S]*?)\s*<\/replacement>/i);
  if (match && match[1] !== undefined) {
    return match[1];
  }
  return rawText.trim();
}

function describeToolStatus(event) {
  const rawName = String(
    event?.toolName || event?.name || event?.tool?.name || ""
  ).toLowerCase();
  if (rawName.includes("grep") || rawName.includes("glob")) {
    return "Agent durchsucht deine hinterlegten Quellen…";
  }
  if (rawName.includes("read")) {
    return "Agent liest Notiz & Quellen…";
  }
  if (rawName.includes("websearch") || rawName.includes("webfetch")) {
    return "Agent recherchiert ergänzende Fakten im Web…";
  }
  if (rawName.includes("edit")) {
    return "Agent schreibt das aufbereitete Lernblatt…";
  }
  return "Agent bearbeitet das Notizblatt…";
}

async function handleCommand() {
  const cmd = process.argv[2] || "auth-status";
  const input =
    cmd === "enrich-note" || cmd === "transform-selection" || cmd === "models"
      ? await readStdinJson()
      : {};

  const apiKey =
    (typeof input.apiKey === "string" && input.apiKey.trim()
      ? input.apiKey.trim()
      : undefined) ||
    (process.env.CURSOR_API_KEY && process.env.CURSOR_API_KEY.trim()
      ? process.env.CURSOR_API_KEY.trim()
      : undefined);

  if (cmd === "auth-status") {
    const status = await Cursor.auth.status();
    if (status.status === "logged-in") {
      emit({
        type: "auth-status",
        loggedIn: true,
        source: "sdk-login",
        email: status.email || null,
        expiresAtMs: status.apiKeyExpiresAtMs || null,
      });
      return;
    }
    if (apiKey) {
      try {
        const me = await Cursor.me({ apiKey });
        emit({
          type: "auth-status",
          loggedIn: true,
          source: "api-key",
          email: me?.email || null,
          expiresAtMs: null,
        });
        return;
      } catch (err) {
        emit({
          type: "auth-status",
          loggedIn: false,
          error: err instanceof Error ? err.message : String(err),
        });
        return;
      }
    }
    emit({
      type: "auth-status",
      loggedIn: false,
      source: "none",
    });
    return;
  }

  if (cmd === "login") {
    const res = await Cursor.auth.login({
      apiKeyName: "Sprechblatt macOS App",
      openBrowser: true,
      onLoginUrl: (url) => {
        emit({ type: "login-url", url });
      },
    });
    emit({
      type: "login-success",
      email: res.email || null,
      expiresAtMs: res.apiKeyExpiresAtMs,
    });
    return;
  }

  if (cmd === "logout") {
    await Cursor.auth.logout();
    emit({ type: "logout-success" });
    return;
  }

  if (cmd === "models") {
    const list = await Cursor.models.list(apiKey ? { apiKey } : undefined);
    emit({
      type: "models",
      models: list.map((m) => ({
        id: m.id,
        displayName: m.displayName || m.id,
        description: m.description || "",
      })),
    });
    return;
  }

  if (cmd === "enrich-note") {
    const {
      notebookDir,
      noteFileName,
      mode,
      modelId,
      designPrompt,
      enabledElements,
      grounding: rawGrounding,
    } = input;
    if (!notebookDir || !noteFileName) {
      throw new Error("notebookDir und noteFileName sind erforderlich.");
    }

    const resolvedMode = mode || "enrich_and_correct";
    const grounding = normalizeGrounding(rawGrounding);
    const disallowedTools = resolveDisallowedToolsForEnrich(
      grounding,
      resolvedMode
    );

    emit({
      type: "status",
      message:
        grounding.activeSources.length > 0
          ? `Cursor KI Agent startet (${grounding.activeSources.length} Quelle${grounding.activeSources.length === 1 ? "" : "n"} aktiv)…`
          : "Cursor KI Agent startet (Modellwissen + Web-Recherche)…",
    });

    await using agent = await Agent.create({
      ...(apiKey ? { apiKey } : {}),
      model: { id: modelId || "composer-2.5" },
      disallowedTools,
      local: {
        cwd: notebookDir,
      },
    });

    const prompt = buildEnrichPrompt({
      noteFileName,
      mode: resolvedMode,
      designPrompt,
      enabledElements,
      grounding,
    });

    const run = await agent.send(prompt);
    emit({
      type: "run-started",
      agentId: agent.agentId,
      runId: run.id,
    });

    let assistantSummary = "";
    for await (const event of run.stream()) {
      if (event.type === "assistant" && event.message?.content) {
        for (const block of event.message.content) {
          if (block.type === "text" && block.text) {
            assistantSummary += block.text;
            emit({
              type: "assistant-delta",
              text: block.text,
            });
          }
        }
      } else if (event.type === "tool_use" || event.type === "tool_call") {
        emit({
          type: "status",
          message: describeToolStatus(event),
        });
      } else if (event.type === "summary") {
        emit({
          type: "status",
          message: `Kontext-Zusammenfassung (${event.status})…`,
        });
      }
    }

    const result = await run.wait();
    if (result.status === "error") {
      throw new Error(
        result.error?.message || `Agent-Lauf fehlgeschlagen (Run ${result.id}).`
      );
    }

    emit({
      type: "done",
      summary: (
        result.result ||
        assistantSummary ||
        "Notiz wurde aufbereitet."
      ).trim(),
    });
    return;
  }

  if (cmd === "transform-selection") {
    const {
      notebookDir,
      noteFileName,
      selectedText,
      userPrompt,
      fullNoteContent,
      mode,
      modelId,
      designPrompt,
      enabledElements,
      grounding: rawGrounding,
    } = input;

    if (!notebookDir || !selectedText || !userPrompt) {
      throw new Error("notebookDir, selectedText und userPrompt sind erforderlich.");
    }

    const resolvedMode = mode || "enrich_and_correct";
    const grounding = normalizeGrounding(rawGrounding);
    const allowedTools = resolveAllowedToolsForSelection(
      grounding,
      resolvedMode
    );

    emit({
      type: "status",
      message: "Markierter Bereich wird mit Cursor KI Agent aufbereitet…",
    });

    await using agent = await Agent.create({
      ...(apiKey ? { apiKey } : {}),
      model: { id: modelId || "composer-2.5" },
      tools: allowedTools,
      local: {
        cwd: notebookDir,
      },
    });

    const prompt = buildSelectionPrompt({
      noteFileName: noteFileName || "notiz.md",
      selectedText,
      userPrompt,
      fullNoteContent: fullNoteContent || selectedText,
      mode: resolvedMode,
      designPrompt,
      enabledElements,
      grounding,
    });

    const run = await agent.send(prompt);
    let collected = "";

    for await (const event of run.stream()) {
      if (event.type === "assistant" && event.message?.content) {
        for (const block of event.message.content) {
          if (block.type === "text" && block.text) {
            collected += block.text;
            emit({
              type: "assistant-delta",
              text: block.text,
            });
          }
        }
      } else if (event.type === "tool_use" || event.type === "tool_call") {
        emit({
          type: "status",
          message: describeToolStatus(event),
        });
      }
    }

    const result = await run.wait();
    if (result.status === "error") {
      throw new Error(
        result.error?.message ||
          `Bereichs-Aufbereitung fehlgeschlagen (Run ${result.id}).`
      );
    }

    const finalRaw = result.result || collected;
    const replacement = extractReplacement(finalRaw);

    emit({
      type: "selection-done",
      replacement,
    });
    return;
  }

  throw new Error(`Unbekannter Befehl: ${cmd}`);
}

handleCommand().catch((err) => {
  if (err instanceof CursorAgentError) {
    emit({
      type: "error",
      message: err.message,
      isRetryable: Boolean(err.isRetryable),
      code: "CURSOR_AGENT_ERROR",
    });
    process.exit(1);
  }
  emit({
    type: "error",
    message: err instanceof Error ? err.message : String(err),
    code: "RUNTIME_ERROR",
  });
  process.exit(1);
});
