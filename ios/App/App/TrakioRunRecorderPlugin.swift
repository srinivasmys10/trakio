import Foundation
import Capacitor
import CoreLocation
import CoreMotion
import UIKit

/// Milestone M12 (PLAN §3.7): the iOS run recorder. Same JS interface as the
/// Android `TrakioRunRecorder` (src/lib/native/runRecorder.ts), so the shared JS
/// recorder (lib/running/recorder.ts) drives both platforms.
///
/// - "When In Use" location only, with the `location` background mode: while
///   recording, `allowsBackgroundLocationUpdates` keeps fixes coming with the
///   screen locked and iOS shows the blue location indicator. No "Always".
/// - Precise location is required; reduced accuracy asks for temporary full
///   accuracy (Info.plist purpose key `RunRecording`).
/// - Fixes are appended to Application Support/recordings/<id>.jsonl (excluded
///   from backup) so a run survives the app being killed; `CMAltimeter`
///   pressure goes to <id>.baro.jsonl for barometric elevation.
/// - Session time (`tMs`) is the fix timestamp minus the wall-clock start. iOS
///   has no elapsed-realtime clock on CLLocation; a manual clock change mid-run
///   is the known limitation (the JS engine drops non-increasing times).
@objc(TrakioRunRecorderPlugin)
public class TrakioRunRecorderPlugin: CAPPlugin, CAPBridgedPlugin, CLLocationManagerDelegate {
    public let identifier = "TrakioRunRecorderPlugin"
    public let jsName = "TrakioRunRecorder"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestLocation", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestNotifications", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startPreview", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopPreview", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startRecording", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readSamples", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopRecording", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearSession", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openAppSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openBatterySettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getDiagnostics", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setDiagnostics", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "exportDiagnostics", returnType: CAPPluginReturnPromise),
    ]

    private enum Mode: String { case idle, preview, recording }

    private var manager: CLLocationManager!
    private let altimeter = CMAltimeter()
    private let lock = NSLock()
    private var mode: Mode = .idle
    private var sessionId: String?
    private var startedAtWall: Double = 0
    private var fixes: [[String: Any]] = []
    private var preview: [[String: Any]] = []
    private var previewSeq = 0
    private var baro: [[String: Double]] = []
    private var lastBaroMs: Double = -1
    private var fixHandle: FileHandle?
    private var baroHandle: FileHandle?
    private var pendingAuthCalls: [CAPPluginCall] = []
    private var lastError: String?
    private var altimeterToken = 0

    override public func load() {
        DispatchQueue.main.async {
            self.manager = CLLocationManager()
            self.manager.delegate = self
            self.manager.desiredAccuracy = kCLLocationAccuracyBest
            self.manager.distanceFilter = kCLDistanceFilterNone
            self.manager.activityType = .fitness
            self.manager.pausesLocationUpdatesAutomatically = false
        }
    }

    // MARK: - Files

    private static let idPattern = try! NSRegularExpression(pattern: "^[0-9a-fA-F-]{8,64}$")

    private func isSafeId(_ id: String?) -> Bool {
        guard let id = id else { return false }
        return Self.idPattern.firstMatch(in: id, range: NSRange(id.startIndex..., in: id)) != nil
    }

    private func recordingsDir() -> URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        var dir = base.appendingPathComponent("recordings", isDirectory: true)
        if !FileManager.default.fileExists(atPath: dir.path) {
            try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try? dir.setResourceValues(values)
        }
        return dir
    }

    private func fixesURL(_ id: String) -> URL { recordingsDir().appendingPathComponent("\(id).jsonl") }
    private func baroURL(_ id: String) -> URL { recordingsDir().appendingPathComponent("\(id).baro.jsonl") }
    private func metaURL() -> URL { recordingsDir().appendingPathComponent("active.json") }

    private func openAppend(_ url: URL) throws -> FileHandle {
        let fm = FileManager.default
        if !fm.fileExists(atPath: url.path) {
            let created = fm.createFile(atPath: url.path, contents: nil, attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
            if !created { throw NSError(domain: "TrakioRunRecorder", code: 1, userInfo: [NSLocalizedDescriptionKey: "Could not create recording file."]) }
        }
        let handle = try FileHandle(forWritingTo: url)
        handle.seekToEndOfFile()
        return handle
    }

    private func appendLine(_ object: [String: Any], to handle: FileHandle?) throws {
        guard let handle = handle else {
            throw NSError(domain: "TrakioRunRecorder", code: 2, userInfo: [NSLocalizedDescriptionKey: "Recording file is not open."])
        }
        let data = try JSONSerialization.data(withJSONObject: object)
        var line = data
        line.append(0x0A)
        try handle.write(contentsOf: line)
    }

    private func readLines(_ url: URL) -> [[String: Any]] {
        guard let text = try? String(contentsOf: url, encoding: .utf8) else { return [] }
        return text.split(separator: "\n").compactMap { line in
            guard let data = line.data(using: .utf8) else { return nil }
            return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        }
    }

    private func readMeta() -> (String, Double)? {
        guard let data = try? Data(contentsOf: metaURL()),
              let o = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let id = o["sessionId"] as? String, isSafeId(id),
              let started = o["startedAtWall"] as? Double else { return nil }
        return (id, started)
    }

    private func deleteSession(_ id: String) {
        try? FileManager.default.removeItem(at: fixesURL(id))
        try? FileManager.default.removeItem(at: baroURL(id))
        if let meta = readMeta(), meta.0 == id { try? FileManager.default.removeItem(at: metaURL()) }
    }

    // MARK: - Status

    private func authState() -> String {
        switch manager?.authorizationStatus ?? .notDetermined {
        case .authorizedWhenInUse, .authorizedAlways: return "granted"
        case .denied, .restricted: return "denied"
        default: return "prompt"
        }
    }

    private func status() -> [String: Any] {
        var s: [String: Any] = [
            "location": authState(),
            "precise": manager?.accuracyAuthorization == .fullAccuracy,
            "notifications": "granted",
            "ignoringBatteryOptimizations": true,
            "playServices": true,
            "provider": "corelocation",
            "locationEnabled": CLLocationManager.locationServicesEnabled(),
            "backgroundRestricted": UIApplication.shared.backgroundRefreshStatus == .denied,
            "powerSaveMode": ProcessInfo.processInfo.isLowPowerModeEnabled,
            "manufacturer": "Apple",
            "model": UIDevice.current.model,
            "fieldTestMode": false,
        ]
        lock.lock()
        s["mode"] = mode.rawValue
        if let e = lastError { s["lastError"] = e }
        if mode == .recording, let id = sessionId {
            s["sessionId"] = id
            s["startedAtWall"] = startedAtWall
        }
        lock.unlock()
        if s["sessionId"] == nil, let meta = readMeta() {
            s["recoverable"] = ["sessionId": meta.0, "startedAtWall": meta.1]
        }
        return s
    }

    private func onMain(_ call: CAPPluginCall, _ block: @escaping () -> Void) {
        DispatchQueue.main.async(execute: block)
    }

    @objc func getStatus(_ call: CAPPluginCall) { onMain(call) { call.resolve(self.status()) } }

    @objc func requestLocation(_ call: CAPPluginCall) {
        onMain(call) {
            let auth = self.manager.authorizationStatus
            if auth == .notDetermined {
                self.pendingAuthCalls.append(call)
                self.manager.requestWhenInUseAuthorization()
            } else if (auth == .authorizedWhenInUse || auth == .authorizedAlways) && self.manager.accuracyAuthorization == .reducedAccuracy {
                self.manager.requestTemporaryFullAccuracyAuthorization(withPurposeKey: "RunRecording") { _ in
                    DispatchQueue.main.async { call.resolve(self.status()) }
                }
            } else {
                call.resolve(self.status())
            }
        }
    }

    public func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        DispatchQueue.main.async {
            guard manager.authorizationStatus != .notDetermined else { return }
            let calls = self.pendingAuthCalls
            self.pendingAuthCalls.removeAll()
            calls.forEach { $0.resolve(self.status()) }
        }
    }

    /// iOS shows the location indicator instead of a notification; nothing to ask.
    @objc func requestNotifications(_ call: CAPPluginCall) { onMain(call) { call.resolve(self.status()) } }

    // MARK: - Preview and recording

    @objc func startPreview(_ call: CAPPluginCall) {
        onMain(call) {
            guard self.authState() == "granted" else { call.reject("Location permission is required.", "PERMISSION"); return }
            self.lock.lock()
            let idle = self.mode == .idle
            if idle { self.mode = .preview }
            self.lock.unlock()
            if idle { self.manager.startUpdatingLocation() }
            call.resolve()
        }
    }

    @objc func stopPreview(_ call: CAPPluginCall) {
        onMain(call) {
            self.lock.lock()
            let wasPreview = self.mode == .preview
            if wasPreview { self.mode = .idle; self.preview.removeAll() }
            self.lock.unlock()
            if wasPreview { self.manager.stopUpdatingLocation() }
            call.resolve()
        }
    }

    @objc func startRecording(_ call: CAPPluginCall) {
        onMain(call) {
            guard let id = call.getString("sessionId"), self.isSafeId(id), let started = call.getDouble("startedAtWall") else {
                call.reject("A session id and start time are required.", "INVALID"); return
            }
            guard self.authState() == "granted" else { call.reject("Location permission is required.", "PERMISSION"); return }
            if self.manager.accuracyAuthorization == .reducedAccuracy {
                self.manager.requestTemporaryFullAccuracyAuthorization(withPurposeKey: "RunRecording")
            }
            self.lock.lock()
            if self.mode == .recording {
                if self.sessionId == id {
                    self.lock.unlock()
                    call.resolve(["provider": "corelocation"])
                    return
                }
                self.lock.unlock()
                call.reject("Another recording is already active.", "BUSY")
                return
            }
            let previousMode = self.mode
            var newFixHandle: FileHandle?
            var newBaroHandle: FileHandle?
            var nextFixes = self.readLines(self.fixesURL(id))
            var nextBaro: [[String: Double]] = []
            if let meta = self.readMeta(), meta.0 == id {
                // Resuming after the app was killed: carry on in the same files.
                nextBaro = self.readLines(self.baroURL(id)).compactMap { o in
                    guard let t = o["t_ms"] as? Double, let p = o["hPa"] as? Double else { return nil }
                    return ["tMs": t, "hPa": p]
                }
            } else {
                nextFixes = []
            }
            do {
                newFixHandle = try self.openAppend(self.fixesURL(id))
                newBaroHandle = try self.openAppend(self.baroURL(id))
                let data = try JSONSerialization.data(withJSONObject: ["sessionId": id, "startedAtWall": started])
                try data.write(to: self.metaURL(), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            } catch {
                try? newFixHandle?.close()
                try? newBaroHandle?.close()
                self.mode = previousMode
                self.lock.unlock()
                call.reject("Could not start recording file.", "START_FAILED", error)
                return
            }
            try? self.fixHandle?.close()
            try? self.baroHandle?.close()
            self.fixes = nextFixes
            self.baro = nextBaro
            self.preview.removeAll()
            self.sessionId = id
            self.startedAtWall = started
            self.mode = .recording
            self.lastError = nil
            self.fixHandle = newFixHandle
            self.baroHandle = newBaroHandle
            self.lock.unlock()

            self.manager.allowsBackgroundLocationUpdates = true
            self.manager.showsBackgroundLocationIndicator = true
            self.manager.startUpdatingLocation()
            self.startAltimeter()
            call.resolve(["provider": "corelocation"])
        }
    }

    private func startAltimeter() {
        altimeter.stopRelativeAltitudeUpdates()
        altimeterToken += 1
        let token = altimeterToken
        guard CMAltimeter.isRelativeAltitudeAvailable() else { return }
        lastBaroMs = -1
        altimeter.startRelativeAltitudeUpdates(to: OperationQueue.main) { [weak self] data, _ in
            guard let self = self, let data = data else { return }
            let hPa = data.pressure.doubleValue * 10 // kPa → hPa
            guard hPa > 300, hPa < 1100 else { return }
            self.lock.lock()
            defer { self.lock.unlock() }
            guard token == self.altimeterToken, self.mode == .recording else { return }
            let t = (Date().timeIntervalSince1970 * 1000 - self.startedAtWall).rounded()
            guard t >= 0, t - self.lastBaroMs >= 1000 else { return }
            self.lastBaroMs = t
            self.baro.append(["tMs": t, "hPa": hPa])
            do {
                try self.appendLine(["type": "baro", "t_ms": t, "hPa": (hPa * 100).rounded() / 100], to: self.baroHandle)
            } catch {
                self.lastError = "Could not save barometer sample."
            }
        }
    }

    public func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        lock.lock()
        defer { lock.unlock() }
        for l in locations {
            guard l.horizontalAccuracy >= 0 else { continue }
            var fix: [String: Any] = [
                "wallMs": (l.timestamp.timeIntervalSince1970 * 1000).rounded(),
                "lat": l.coordinate.latitude,
                "lon": l.coordinate.longitude,
                "accM": l.horizontalAccuracy,
            ]
            if l.speed >= 0 { fix["speedMps"] = l.speed }
            if l.course >= 0 { fix["bearingDeg"] = l.course }
            if l.verticalAccuracy >= 0 {
                fix["altMslM"] = l.altitude
                fix["vAccM"] = l.verticalAccuracy
                if #available(iOS 15, *) { fix["altEllipsoidM"] = l.ellipsoidalAltitude }
            }
            if #available(iOS 15, *), let info = l.sourceInformation, info.isSimulatedBySoftware { fix["mock"] = true }
            switch mode {
            case .recording:
                let t = (l.timestamp.timeIntervalSince1970 * 1000 - startedAtWall).rounded()
                if t < 0 { continue }
                if let last = fixes.last?["tMs"] as? Double, t <= last { continue }
                fix["tMs"] = t
                fixes.append(fix)
                do {
                    try appendLine(fix, to: fixHandle)
                } catch {
                    lastError = "Could not save location fix."
                }
            case .preview:
                previewSeq += 1
                fix["seq"] = previewSeq
                preview.append(fix)
                if preview.count > 30 { preview.removeFirst(preview.count - 30) }
            case .idle:
                break
            }
        }
    }

    public func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        lock.lock()
        lastError = (error as NSError).domain == kCLErrorDomain ? "location error \((error as NSError).code)" : error.localizedDescription
        lock.unlock()
    }

    @objc func readSamples(_ call: CAPPluginCall) {
        onMain(call) {
            let afterT = call.getDouble("afterTMs") ?? -1
            let afterSeq = call.getDouble("afterSeq") ?? -1
            let afterBaro = call.getDouble("afterBaroTMs") ?? -1
            let wanted = call.getString("sessionId")
            self.lock.lock()
            var ret: [String: Any] = ["mode": self.mode.rawValue, "provider": "corelocation", "locationEnabled": CLLocationManager.locationServicesEnabled()]
            var out: [[String: Any]] = []
            var outBaro: [[String: Double]] = []
            let same = wanted == nil || wanted == self.sessionId
            var fromFile = false
            if self.mode == .recording && same {
                ret["sessionId"] = self.sessionId
                ret["nowMs"] = (Date().timeIntervalSince1970 * 1000 - self.startedAtWall).rounded()
                out = self.fixes.filter { ($0["tMs"] as? Double ?? -1) > afterT }
                outBaro = self.baro.filter { ($0["tMs"] ?? -1) > afterBaro }
            } else if wanted != nil {
                fromFile = true
            } else if self.mode == .preview {
                out = self.preview.filter { Double($0["seq"] as? Int ?? -1) > afterSeq }
            }
            self.lock.unlock()
            if fromFile, let id = wanted, self.isSafeId(id) {
                ret["sessionId"] = id
                out = self.readLines(self.fixesURL(id)).filter { ($0["tMs"] as? Double ?? -1) > afterT }
                outBaro = self.readLines(self.baroURL(id)).compactMap { o in
                    guard let t = o["t_ms"] as? Double, let p = o["hPa"] as? Double, t > afterBaro else { return nil }
                    return ["tMs": t, "hPa": p]
                }
            }
            ret["fixes"] = out
            ret["baro"] = outBaro
            call.resolve(ret)
        }
    }

    private func stopEverything(clear id: String?) {
        lock.lock()
        let canDelete = id != nil && (mode != .recording || id == sessionId)
        lock.unlock()
        manager.stopUpdatingLocation()
        manager.allowsBackgroundLocationUpdates = false
        altimeterToken += 1
        altimeter.stopRelativeAltitudeUpdates()
        lock.lock()
        try? fixHandle?.close()
        try? baroHandle?.close()
        fixHandle = nil
        baroHandle = nil
        let wasRecording = mode == .recording
        mode = .idle
        sessionId = nil
        fixes.removeAll()
        baro.removeAll()
        preview.removeAll()
        lock.unlock()
        if let id = id, canDelete || !wasRecording { deleteSession(id) }
    }

    @objc func stopRecording(_ call: CAPPluginCall) { onMain(call) { self.stopEverything(clear: nil); call.resolve() } }

    @objc func clearSession(_ call: CAPPluginCall) {
        onMain(call) {
            guard let id = call.getString("sessionId"), self.isSafeId(id) else { call.reject("A session id is required.", "INVALID"); return }
            self.lock.lock()
            let running = self.mode == .preview || (self.mode == .recording && self.sessionId == id)
            self.lock.unlock()
            if running { self.stopEverything(clear: id) } else { self.deleteSession(id) }
            call.resolve()
        }
    }

    @objc func openAppSettings(_ call: CAPPluginCall) {
        onMain(call) {
            if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
            call.resolve()
        }
    }

    /// iOS has no per-app battery optimisation; Low Power Mode is reported in status.
    @objc func openBatterySettings(_ call: CAPPluginCall) { openAppSettings(call) }

    // Field-test diagnostics (M6) are Android-only for now.
    @objc func getDiagnostics(_ call: CAPPluginCall) { call.resolve(["fieldTestMode": false, "batchScreenOff": false, "sessions": []]) }
    @objc func setDiagnostics(_ call: CAPPluginCall) { getDiagnostics(call) }
    @objc func exportDiagnostics(_ call: CAPPluginCall) { call.reject("Diagnostics export is Android-only.", "UNSUPPORTED") }
}
