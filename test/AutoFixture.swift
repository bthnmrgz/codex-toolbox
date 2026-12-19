import AppKit

// A windowless test app. All communication stays in this run's temporary directory.
@main struct AutoFixture {
    @MainActor static func main() {
        guard let env=Bundle.main.object(forInfoDictionaryKey:"FixtureEnvironment") as? [String:String],
              let role=Bundle.main.object(forInfoDictionaryKey:"FixtureRole") as? String else { exit(1) }
        // AppKit launches the toolbox independently of the watcher's environment.
        for (key,value) in env { setenv(key,value,1) }
        let root=Bundle.main.bundleURL.deletingLastPathComponent()
        let pid=ProcessInfo.processInfo.processIdentifier
        let app=NSApplication.shared
        app.setActivationPolicy(.accessory)
        var observation:NSKeyValueObservation?
        if role=="toolbox" {
            AutoStart.clearQuit()
            observation=AutoStart.observeCodexExit {
                try! Data().write(to:root.appendingPathComponent("\(pid).host-exit"))
                NSApp.terminate(nil)
            }
        }
        let started=root.appendingPathComponent("\(role).\(pid)")
        try! Data().write(to:started)
        let timeout=Date().addingTimeInterval(100)
        Timer.scheduledTimer(withTimeInterval:0.1,repeats:true) { _ in
            let files=FileManager.default
            if !files.fileExists(atPath:root.path) || files.fileExists(atPath:root.path+"/stop") ||
               Date()>timeout { exit(0) }
            if files.fileExists(atPath:root.path+"/\(pid).unexpected") { raise(SIGTERM) }
            if files.fileExists(atPath:root.path+"/\(pid).quit") {
                if role=="toolbox" { AutoStart.markQuit() }
                exit(0)
            }
        }
        withExtendedLifetime(observation) { app.run() }
    }
}
