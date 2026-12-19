import AppKit

enum AutoStart {
    #if AUTO_START_TEST
    static let codexID = ProcessInfo.processInfo.environment["TEST_CODEX_ID"]!
    static let toolboxID = ProcessInfo.processInfo.environment["TEST_TOOLBOX_ID"]!
    static let pauseFile = URL(fileURLWithPath:ProcessInfo.processInfo.environment["TEST_PAUSE_FILE"]!)
    #else
    static let codexID = "com.openai.codex"
    #if LOCAL_INSTALL
    static let toolboxID = "local.codexusage.agent"
    #else
    static let toolboxID = "local.codextoolbox.promptlarim"
    #endif
    static let pauseFile = URL.applicationSupportDirectory
        .appending(path:toolboxID).appending(path:"quit-session")
    #endif

    // A deliberate Quit applies only to this run of Codex, even if the watcher restarts.
    static var session:String? {
        let instances=NSRunningApplication.runningApplications(withBundleIdentifier:codexID)
            .filter { !$0.isTerminated }
        guard let app=instances.max(by:{ ($0.launchDate ?? .distantPast) < ($1.launchDate ?? .distantPast) })
        else {return nil}
        return "\(app.processIdentifier)-\(Int(app.launchDate?.timeIntervalSince1970 ?? 0))"
    }
    static func markQuit() {
        guard let session else {return}
        do {
            try FileManager.default.createDirectory(at:pauseFile.deletingLastPathComponent(),withIntermediateDirectories:true)
            try session.write(to:pauseFile,atomically:true,encoding:.utf8)
        } catch { NSLog("Codex Usage: çıkış kaydedilemedi.") }
    }
    static func clearQuit() { try? FileManager.default.removeItem(at:pauseFile) }
    static func paused(_ session:String)->Bool {
        (try? String(contentsOf:pauseFile,encoding:.utf8)) == session
    }

    // Track processes, not focus or windows. A manually opened panel can still
    // be used on its own until it has been paired with a running Codex session.
    @MainActor static func observeCodexExit(_ onExit:@escaping @MainActor ()->Void)->NSKeyValueObservation {
        var paired = session != nil || CommandLine.arguments.contains("--launched-with-codex")
        let reconcile: @MainActor ()->Void = {
            if session != nil { paired=true }
            else if paired {
                paired=false
                // Launch Services can briefly report no host during a rapid restart.
                DispatchQueue.main.asyncAfter(deadline:.now()+0.5) {
                    if session != nil {paired=true}
                    else if !paired {onExit()}
                }
            }
        }
        return NSWorkspace.shared.observe(\.runningApplications,options:[.initial,.new]) { _,_ in
            DispatchQueue.main.async { reconcile() }
        }
    }
}
