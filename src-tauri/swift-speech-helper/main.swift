import AppKit
import AVFoundation
import CoreGraphics
import CoreMedia
import Foundation
import PDFKit
import Speech
import WebKit

struct OutEvent: Encodable {
    let type: String
    var status: String? = nil
    var text: String? = nil
    var isFinal: Bool? = nil
    var rms: Float? = nil
    var progress: Double? = nil
    var message: String? = nil
    var locale: String? = nil
    var available: Bool? = nil
    var pageCount: Int? = nil
}

final class JsonEmitter: @unchecked Sendable {
    private let lock = NSLock()
    private let encoder = JSONEncoder()

    func emit(_ event: OutEvent) {
        lock.lock()
        defer { lock.unlock() }
        guard let data = try? encoder.encode(event),
              let line = String(data: data, encoding: .utf8) else {
            return
        }
        FileHandle.standardOutput.write(Data((line + "\n").utf8))
    }
}

let emitter = JsonEmitter()

func computeRMS(_ buffer: AVAudioPCMBuffer) -> Float {
    guard let channelData = buffer.floatChannelData else { return 0 }
    let frameLength = Int(buffer.frameLength)
    if frameLength == 0 { return 0 }
    let samples = channelData[0]
    var sum: Float = 0
    for i in 0..<frameLength {
        let s = samples[i]
        sum += s * s
    }
    return sqrt(sum / Float(frameLength))
}

func requestMicPermission() async -> Bool {
    switch AVCaptureDevice.authorizationStatus(for: .audio) {
    case .authorized:
        return true
    case .notDetermined:
        return await AVCaptureDevice.requestAccess(for: .audio)
    case .denied, .restricted:
        return false
    @unknown default:
        return false
    }
}

@available(macOS 26.0, *)
func checkAvailability(preferredLocaleIdentifier: String) async {
    let available = SpeechTranscriber.isAvailable
    let targetLocale = Locale(identifier: preferredLocaleIdentifier)
    let resolved = await SpeechTranscriber.supportedLocale(equivalentTo: targetLocale)
    emitter.emit(OutEvent(
        type: "availability",
        locale: resolved?.identifier(.bcp47),
        available: available && resolved != nil
    ))
}

@available(macOS 26.0, *)
func runLiveTranscription(preferredLocaleIdentifier: String) async {
    let micGranted = await requestMicPermission()
    if !micGranted {
        emitter.emit(OutEvent(
            type: "error",
            message: "Mikrofonzugriff wurde verweigert. Bitte erlaube den Zugriff in den macOS-Systemeinstellungen unter Datenschutz & Sicherheit → Mikrofon."
        ))
        return
    }

    guard SpeechTranscriber.isAvailable else {
        emitter.emit(OutEvent(
            type: "error",
            message: "Apple SpeechTranscriber wird auf dieser Hardware nicht unterstützt. Bitte wechsle in den Einstellungen auf Whisper Metal."
        ))
        return
    }

    let requestedLocale = Locale(identifier: preferredLocaleIdentifier)
    guard let resolvedLocale = await SpeechTranscriber.supportedLocale(equivalentTo: requestedLocale) else {
        emitter.emit(OutEvent(
            type: "error",
            message: "Sprache '\(preferredLocaleIdentifier)' wird von Apple SpeechAnalyzer nicht unterstützt."
        ))
        return
    }

    emitter.emit(OutEvent(
        type: "status",
        status: "preparing",
        message: "Apple Sprachmodell (\(resolvedLocale.identifier(.bcp47))) wird vorbereitet…",
        locale: resolvedLocale.identifier(.bcp47)
    ))

    let transcriber = SpeechTranscriber(locale: resolvedLocale, preset: .progressiveTranscription)

    do {
        let currentStatus = await AssetInventory.status(forModules: [transcriber])
        if currentStatus != .installed {
            if let installReq = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
                emitter.emit(OutEvent(
                    type: "status",
                    status: "downloading_model",
                    message: "Apple On-Device-Sprachpaket wird geladen…"
                ))
                try await installReq.downloadAndInstall()
            }
        }
    } catch {
        emitter.emit(OutEvent(
            type: "error",
            message: "Sprachmodell konnte nicht installiert werden: \(error.localizedDescription)"
        ))
        return
    }

    let audioEngine = AVAudioEngine()
    let inputNode = audioEngine.inputNode
    let hwFormat = inputNode.outputFormat(forBus: 0)

    guard hwFormat.sampleRate > 0 && hwFormat.channelCount > 0 else {
        emitter.emit(OutEvent(
            type: "error",
            message: "Kein aktives Mikrofon gefunden (Ungültiges Audioformat)."
        ))
        return
    }

    let analyzerFormat = await SpeechAnalyzer.bestAvailableAudioFormat(
        compatibleWith: [transcriber],
        considering: hwFormat
    ) ?? hwFormat

    let converter = AVAudioConverter(from: hwFormat, to: analyzerFormat)

    var streamContinuation: AsyncStream<AnalyzerInput>.Continuation?
    let inputStream = AsyncStream<AnalyzerInput> { continuation in
        streamContinuation = continuation
    }

    let analyzer = SpeechAnalyzer(modules: [transcriber])

    let resultsTask = Task {
        do {
            for try await result in transcriber.results {
                let plain = String(result.text.characters).trimmingCharacters(in: .whitespacesAndNewlines)
                if !plain.isEmpty {
                    emitter.emit(OutEvent(
                        type: "transcript",
                        text: plain,
                        isFinal: result.isFinal
                    ))
                }
            }
        } catch {
            emitter.emit(OutEvent(
                type: "error",
                message: "Fehler im SpeechAnalyzer-Stream: \(error.localizedDescription)"
            ))
        }
    }

    do {
        try await analyzer.prepareToAnalyze(in: analyzerFormat)
        try await analyzer.start(inputSequence: inputStream)
    } catch {
        emitter.emit(OutEvent(
            type: "error",
            message: "SpeechAnalyzer konnte nicht gestartet werden: \(error.localizedDescription)"
        ))
        resultsTask.cancel()
        return
    }

    var lastMeterSent = Date.distantPast
    let cont = streamContinuation

    inputNode.installTap(onBus: 0, bufferSize: 2048, format: hwFormat) { buffer, _ in
        let now = Date()
        if now.timeIntervalSince(lastMeterSent) >= 0.075 {
            lastMeterSent = now
            let rms = computeRMS(buffer)
            emitter.emit(OutEvent(type: "level", rms: rms))
        }

        if let conv = converter, hwFormat != analyzerFormat {
            let ratio = analyzerFormat.sampleRate / hwFormat.sampleRate
            let outCapacity = AVAudioFrameCount(Double(buffer.frameLength) * ratio + 32)
            guard let converted = AVAudioPCMBuffer(pcmFormat: analyzerFormat, frameCapacity: outCapacity) else {
                return
            }
            var error: NSError?
            var consumed = false
            conv.convert(to: converted, error: &error) { _, outStatus in
                if consumed {
                    outStatus.pointee = .noDataNow
                    return nil
                }
                consumed = true
                outStatus.pointee = .haveData
                return buffer
            }
            if error == nil && converted.frameLength > 0 {
                cont?.yield(AnalyzerInput(buffer: converted))
            }
        } else {
            cont?.yield(AnalyzerInput(buffer: buffer))
        }
    }

    do {
        audioEngine.prepare()
        try audioEngine.start()
        emitter.emit(OutEvent(
            type: "status",
            status: "listening",
            message: "Hört zu (Apple SpeechAnalyzer Live)…",
            locale: resolvedLocale.identifier(.bcp47)
        ))
    } catch {
        inputNode.removeTap(onBus: 0)
        cont?.finish()
        emitter.emit(OutEvent(
            type: "error",
            message: "Mikrofon-Engine konnte nicht starten: \(error.localizedDescription)"
        ))
        return
    }

    // Wait for "stop" line or EOF on stdin without blocking cooperative pool
    await withCheckedContinuation { (stopDone: CheckedContinuation<Void, Never>) in
        DispatchQueue.global(qos: .userInitiated).async {
            while let line = readLine() {
                let cmd = line.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
                if cmd == "stop" || cmd == "quit" {
                    break
                }
            }
            stopDone.resume()
        }
    }

    audioEngine.stop()
    inputNode.removeTap(onBus: 0)
    streamContinuation?.finish()

    do {
        try await analyzer.finalizeAndFinishThroughEndOfInput()
    } catch {
        // Ignore finish errors on teardown
    }

    _ = await resultsTask.result
    emitter.emit(OutEvent(type: "stopped", status: "stopped"))
}

func extractPdfText(atPath pdfPath: String) {
    let url = URL(fileURLWithPath: pdfPath)
    guard let doc = PDFDocument(url: url) else {
        emitter.emit(OutEvent(
            type: "error",
            message: "PDF-Datei konnte nicht geöffnet werden: \(pdfPath)"
        ))
        Foundation.exit(1)
    }

    let totalPages = doc.pageCount
    var sections: [String] = []
    sections.reserveCapacity(totalPages)

    for idx in 0..<totalPages {
        let pageNum = idx + 1
        let rawText = doc.page(at: idx)?.string?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if rawText.isEmpty {
            sections.append("## Seite \(pageNum)\n\n*(Kein direkt extrahierbarer Text auf Seite \(pageNum) – ggf. Abbildung oder Scan)*")
        } else {
            sections.append("## Seite \(pageNum)\n\n\(rawText)")
        }
    }

    let combined = sections.joined(separator: "\n\n---\n\n")
    emitter.emit(OutEvent(
        type: "pdf-extracted",
        text: combined,
        pageCount: totalPages
    ))
}

@MainActor
final class PdfRenderController: NSObject, WKNavigationDelegate {
    nonisolated(unsafe) static var active: PdfRenderController?

    private let webView: WKWebView
    private let window: NSWindow
    private let outputPath: String
    private let tempRawPdfPath: String
    private let footerTitle: String
    private let skipFirstFooter: Bool
    private var finished = false

    init(htmlPath: String, outputPath: String, footerTitle: String, skipFirstFooter: Bool) {
        self.outputPath = outputPath
        let uniqueSuffix = UUID().uuidString
        self.tempRawPdfPath = (NSTemporaryDirectory() as NSString)
            .appendingPathComponent("sprechblatt-raw-\(uniqueSuffix).pdf")
        self.footerTitle = footerTitle
        self.skipFirstFooter = skipFirstFooter

        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.preferences.setValue(true, forKey: "shouldPrintBackgrounds")

        // DIN A4 printable area with 20mm L/R/Top and 24mm Bottom margins (481.9pt x 717.2pt -> 643 x 956 CSS px at 96dpi)
        let contentRect = NSRect(x: 0, y: 0, width: 643, height: 956)
        self.webView = WKWebView(frame: contentRect, configuration: config)
        self.window = NSWindow(
            contentRect: NSRect(x: -20000, y: -20000, width: 643, height: 956),
            styleMask: [.borderless],
            backing: .buffered,
            defer: false
        )
        self.window.alphaValue = 0.0
        self.window.isReleasedWhenClosed = false
        self.window.contentView = self.webView
        self.window.orderBack(nil)
        super.init()
        self.webView.navigationDelegate = self

        let htmlURL = URL(fileURLWithPath: htmlPath)
        self.webView.loadFileURL(htmlURL, allowingReadAccessTo: htmlURL.deletingLastPathComponent())

        DispatchQueue.main.asyncAfter(deadline: .now() + 30.0) { [weak self] in
            guard let self, !self.finished else { return }
            self.failAndExit("Zeitüberschreitung beim Erstellen der PDF-Datei.")
        }
    }

    private func failAndExit(_ message: String) {
        guard !finished else { return }
        finished = true
        try? FileManager.default.removeItem(atPath: tempRawPdfPath)
        emitter.emit(OutEvent(type: "error", message: message))
        Foundation.exit(1)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        // Wait for embedded @font-face (KaTeX) fonts to settle without relying on requestAnimationFrame
        webView.callAsyncJavaScript(
            "if (document.fonts && document.fonts.ready) { try { await document.fonts.ready; } catch (e) {} } return true;",
            arguments: [:],
            in: nil,
            in: .page
        ) { [weak self] _ in
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.18) {
                self?.runPrintOperation()
            }
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        failAndExit("HTML-Vorlage konnte nicht gerendert werden: \(error.localizedDescription)")
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        failAndExit("HTML-Vorlage konnte nicht geladen werden: \(error.localizedDescription)")
    }

    private func runPrintOperation() {
        guard !finished else { return }
        let printInfo = NSPrintInfo()
        printInfo.paperSize = NSSize(width: 595.28, height: 841.89) // DIN A4 (210 × 297 mm)
        printInfo.orientation = .portrait
        printInfo.topMargin = 56.7    // 20 mm
        printInfo.bottomMargin = 68.0 // 24 mm (generous clearance above footer)
        printInfo.leftMargin = 56.7   // 20 mm
        printInfo.rightMargin = 56.7  // 20 mm
        printInfo.isHorizontallyCentered = false
        printInfo.isVerticallyCentered = false
        printInfo.horizontalPagination = .fit
        printInfo.verticalPagination = .automatic
        printInfo.jobDisposition = .save
        printInfo.dictionary()[NSPrintInfo.AttributeKey.jobSavingURL] = URL(fileURLWithPath: tempRawPdfPath)
        printInfo.dictionary()[NSPrintInfo.AttributeKey.headerAndFooter] = false

        let op = webView.printOperation(with: printInfo)
        op.showsPrintPanel = false
        op.showsProgressPanel = false
        op.runModal(
            for: window,
            delegate: self,
            didRun: #selector(printOperationDidRun(_:success:contextInfo:)),
            contextInfo: nil
        )
    }

    @objc private func printOperationDidRun(
        _ printOperation: NSPrintOperation,
        success: Bool,
        contextInfo: UnsafeMutableRawPointer?
    ) {
        guard !finished else { return }
        defer {
            try? FileManager.default.removeItem(atPath: tempRawPdfPath)
        }
        guard success else {
            failAndExit("macOS PDF-Druckvorgang wurde nicht erfolgreich abgeschlossen.")
            return
        }
        do {
            let pageCount = try stampPdfFooters(
                rawPdfPath: tempRawPdfPath,
                outputPdfPath: outputPath,
                footerTitle: footerTitle,
                skipFirstFooter: skipFirstFooter
            )
            finished = true
            emitter.emit(OutEvent(type: "pdf-rendered", pageCount: pageCount))
            Foundation.exit(0)
        } catch {
            failAndExit("PDF-Nachbearbeitung fehlgeschlagen: \(error.localizedDescription)")
        }
    }
}

func stampPdfFooters(
    rawPdfPath: String,
    outputPdfPath: String,
    footerTitle: String,
    skipFirstFooter: Bool
) throws -> Int {
    let rawURL = URL(fileURLWithPath: rawPdfPath)
    let outURL = URL(fileURLWithPath: outputPdfPath)

    guard let srcDoc = CGPDFDocument(rawURL as CFURL) else {
        throw NSError(
            domain: "SprechblattPDF",
            code: 1,
            userInfo: [NSLocalizedDescriptionKey: "Temporäre PDF-Datei konnte nicht gelesen werden."]
        )
    }

    let pageCount = srcDoc.numberOfPages
    guard pageCount > 0 else {
        throw NSError(
            domain: "SprechblattPDF",
            code: 2,
            userInfo: [NSLocalizedDescriptionKey: "Es wurden keine PDF-Seiten erzeugt."]
        )
    }

    let parentDir = outURL.deletingLastPathComponent()
    try FileManager.default.createDirectory(at: parentDir, withIntermediateDirectories: true)

    var defaultBox = CGRect(x: 0, y: 0, width: 595.28, height: 841.89)
    guard let ctx = CGContext(outURL as CFURL, mediaBox: &defaultBox, nil) else {
        throw NSError(
            domain: "SprechblattPDF",
            code: 3,
            userInfo: [NSLocalizedDescriptionKey: "Ziel-PDF-Datei konnte nicht geschrieben werden."]
        )
    }

    let leftMargin: CGFloat = 56.7
    let rightMargin: CGFloat = 56.7
    let footerFont = NSFont.systemFont(ofSize: 8.5, weight: .regular)
    let footerColor = NSColor(calibratedRed: 0.44, green: 0.44, blue: 0.48, alpha: 1.0)
    let lineColor = NSColor(calibratedRed: 0.89, green: 0.89, blue: 0.92, alpha: 1.0)

    let leftStyle = NSMutableParagraphStyle()
    leftStyle.alignment = .left
    leftStyle.lineBreakMode = .byTruncatingTail
    let leftAttrs: [NSAttributedString.Key: Any] = [
        .font: footerFont,
        .foregroundColor: footerColor,
        .paragraphStyle: leftStyle,
    ]

    let rightStyle = NSMutableParagraphStyle()
    rightStyle.alignment = .right
    let rightAttrs: [NSAttributedString.Key: Any] = [
        .font: footerFont,
        .foregroundColor: footerColor,
        .paragraphStyle: rightStyle,
    ]

    for idx in 1...pageCount {
        guard let page = srcDoc.page(at: idx) else { continue }
        var pageBox = page.getBoxRect(.mediaBox)
        ctx.beginPage(mediaBox: &pageBox)
        ctx.drawPDFPage(page)

        let shouldDrawFooter = !(skipFirstFooter && idx == 1)
        if shouldDrawFooter {
            ctx.saveGState()
            let nsCtx = NSGraphicsContext(cgContext: ctx, flipped: false)
            NSGraphicsContext.saveGraphicsState()
            NSGraphicsContext.current = nsCtx

            lineColor.setStroke()
            let divider = NSBezierPath()
            divider.lineWidth = 0.6
            divider.move(to: NSPoint(x: leftMargin, y: 40))
            divider.line(to: NSPoint(x: pageBox.width - rightMargin, y: 40))
            divider.stroke()

            let contentWidth = pageBox.width - leftMargin - rightMargin
            let leftRect = NSRect(x: leftMargin, y: 22, width: contentWidth * 0.74, height: 13)
            let rightRect = NSRect(x: leftMargin + contentWidth * 0.74, y: 22, width: contentWidth * 0.26, height: 13)

            (footerTitle as NSString).draw(in: leftRect, withAttributes: leftAttrs)
            ("Seite \(idx) / \(pageCount)" as NSString).draw(in: rightRect, withAttributes: rightAttrs)

            NSGraphicsContext.restoreGraphicsState()
            ctx.restoreGState()
        }

        ctx.endPage()
    }

    ctx.closePDF()
    return pageCount
}

@MainActor
func runRenderPdf(args: [String]) {
    guard args.count >= 4 else {
        emitter.emit(OutEvent(
            type: "error",
            message: "Aufruf: render-pdf <inputHtmlPath> <outputPdfPath> [--title <Titel>] [--skip-first-footer]"
        ))
        Foundation.exit(1)
    }

    let htmlPath = args[2]
    let outputPath = args[3]
    var footerTitle = "Sprechblatt"
    var skipFirstFooter = false

    var i = 4
    while i < args.count {
        if args[i] == "--title", i + 1 < args.count {
            footerTitle = args[i + 1]
            i += 2
        } else if args[i] == "--skip-first-footer" {
            skipFirstFooter = true
            i += 1
        } else {
            i += 1
        }
    }

    let app = NSApplication.shared
    app.setActivationPolicy(.prohibited)
    let controller = PdfRenderController(
        htmlPath: htmlPath,
        outputPath: outputPath,
        footerTitle: footerTitle,
        skipFirstFooter: skipFirstFooter
    )
    PdfRenderController.active = controller
    app.run()
}

@main
struct SpeechHelperApp {
    @MainActor
    static func main() {
        let args = CommandLine.arguments
        let mode = args.count > 1 ? args[1] : "listen"

        if mode == "extract-pdf" {
            guard args.count > 2 else {
                emitter.emit(OutEvent(
                    type: "error",
                    message: "Pfad zur PDF-Datei fehlt."
                ))
                Foundation.exit(1)
            }
            extractPdfText(atPath: args[2])
            return
        }

        if mode == "render-pdf" {
            runRenderPdf(args: args)
            return
        }

        let localeId = args.count > 2 ? args[2] : "de-DE"

        if #available(macOS 26.0, *) {
            Task.detached {
                if mode == "check" {
                    await checkAvailability(preferredLocaleIdentifier: localeId)
                } else {
                    await runLiveTranscription(preferredLocaleIdentifier: localeId)
                }
                Foundation.exit(0)
            }
            dispatchMain()
        } else {
            emitter.emit(OutEvent(
                type: "availability",
                message: "macOS 26 oder neuer erforderlich.",
                available: false
            ))
        }
    }
}
