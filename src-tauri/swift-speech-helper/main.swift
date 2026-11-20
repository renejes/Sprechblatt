import AVFoundation
import CoreMedia
import Foundation
import PDFKit
import Speech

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

@main
struct SpeechHelperApp {
    static func main() async {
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

        let localeId = args.count > 2 ? args[2] : "de-DE"

        if #available(macOS 26.0, *) {
            if mode == "check" {
                await checkAvailability(preferredLocaleIdentifier: localeId)
            } else {
                await runLiveTranscription(preferredLocaleIdentifier: localeId)
            }
        } else {
            emitter.emit(OutEvent(
                type: "availability",
                message: "macOS 26 oder neuer erforderlich.",
                available: false
            ))
        }
    }
}
