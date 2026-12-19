import AppKit

// Per-user service. No document, clipboard, Accessibility or conversation access.
@main final class Watcher {
    #if AUTO_START_TEST
    private let appURL=URL(fileURLWithPath:ProcessInfo.processInfo.environment["TEST_TOOLBOX_PATH"]!)
    #else
    private let appURL=(Bundle.main.executableURL ?? URL(fileURLWithPath:CommandLine.arguments[0])).resolvingSymlinksInPath()
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    #endif
    private var observation:NSKeyValueObservation?
    private var reconcile:Timer?
    private var opening=false
    private var session:String?
    private var retry:Timer?
    private var nextAttempt:TimeInterval=0
    private var delay:TimeInterval=1

    static func main() {
        let watcher=Watcher()
        watcher.observation=NSWorkspace.shared.observe(\.runningApplications,options:[.new]) { _,_ in
            DispatchQueue.main.async { watcher.check() }
        }
        watcher.check()
        RunLoop.main.run()
    }

    private func check() {
        let current=AutoStart.session
        if session != current {
            session=current
            nextAttempt=0
            delay=1
            retry?.invalidate()
            retry=nil
            // No periodic work while Codex is closed. Its next launch wakes the observer.
            reconcile?.invalidate()
            reconcile=nil
            if current != nil {
                reconcile=Timer.scheduledTimer(withTimeInterval:12,repeats:true) { [weak self] _ in self?.check() }
                reconcile?.tolerance=2
            }
        }
        guard let current,!opening else {return}
        let running=NSRunningApplication.runningApplications(withBundleIdentifier:AutoStart.toolboxID)
        guard !running.contains(where: { !$0.isTerminated && $0.processIdentifier != getpid() }),
              !AutoStart.paused(current) else {return}
        let now=ProcessInfo.processInfo.systemUptime
        if nextAttempt>now {
            if retry == nil {
                retry=Timer.scheduledTimer(withTimeInterval:nextAttempt-now,repeats:false) { [weak self] _ in
                    self?.retry=nil
                    self?.check()
                }
            }
            return
        }
        // Back off on repeated crashes. An update may briefly leave the bundle absent.
        if now-nextAttempt>30 {delay=1}
        nextAttempt=now+delay
        delay=min(delay*2,60)
        guard Bundle(url:appURL)?.bundleIdentifier==AutoStart.toolboxID else {return}
        opening=true
        let config=NSWorkspace.OpenConfiguration()
        config.arguments=["--launched-with-codex"]
        config.activates=false
        config.addsToRecentItems=false
        config.promptsUserIfNeeded=false
        config.createsNewApplicationInstance=false
        NSWorkspace.shared.openApplication(at:appURL,configuration:config) { [weak self] _,error in
            DispatchQueue.main.async {
                guard let self else {return}
                self.opening=false
                if error != nil {NSLog("Codex Toolbox açılamadı. Yeniden denenecek.")}
                self.check()
            }
        }
    }
}
