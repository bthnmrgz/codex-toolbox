import AppKit
import Foundation
import SwiftUI

struct Chat: Decodable, Identifiable, Equatable {
    let id, name: String
    let updated: Double
}

struct Tokens: Decodable, Equatable {
    struct Count: Decodable, Equatable { let input: Int; let cached, output: Int? }
    let last, total: Count
    // Use one cumulative snapshot. Cached input is already included in input,
    // and a context compaction may reset the last request alone to zero.
    var chatTotal:Int? {
        guard let output=total.output else {return nil}
        return total.input+output
    }
    let window: Int?
    let at: String?
}

struct InputCall: Decodable, Equatable {
    let input: Int
    let cached: Int?
    let kind: String
    let detail: String?
    let at: Double
}

struct InputTurn: Decodable, Equatable {
    let order: Int
    let label: String
    let calls: [InputCall]
}

struct CreditEstimate:Decodable,Equatable {
    let uncached,cached,output,total:Double
    let apiUSD:Double?
    let models:[String]
    let rates:[Double]?
}

struct InputBreakdown: Decodable, Equatable {
    let credits:CreditEstimate?
    let turns: [InputTurn]
    let unmapped: Int
}

struct WeeklyQuota: Decodable, Equatable {
    let chatPercent:Double
    let resetsAt, measuredAt:Int
    let plan:String?
    let comparison:PlanComparison?
}

struct Reply: Decodable {
    let chrome: CodexChrome?
    let error: String?
    let unchanged: Bool?
    let retryRoute: Bool?
    let routeID: String?
    let chat: Chat?
    let usage: Tokens?
    let breakdown: InputBreakdown?
    let sources: SourceReport?
    let question: String?
    let weekly: WeeklyQuota?
    let chats: [Chat]?
}

enum HelperError: Error { case unavailable, closed, delayed, invalid }

// Requests and responses travel over a private pipe. Serialize jobs to avoid mismatched replies.
final class Helper {
    private let queue = DispatchQueue(label: "codex.toolbox.usage", qos: .userInitiated)
    private var process: Process?
    private var input: FileHandle?
    private var output: FileHandle?

    #if LOCAL_INSTALL
    // Probe the bundled reader before installing, without starting the UI.
    static func checkInstallation() throws {
        let helper = Helper()
        defer { helper.disconnect() }
        let reply = try helper.exchange(["op":"state","follow":true])
        guard reply.chrome != nil, reply.error == nil else { throw HelperError.invalid }
    }
    #endif

    func request(_ object: [String: Any], completion: @escaping (Result<Reply, Error>) -> Void) {
        queue.async { [self] in
            let result = Result { try exchange(object) }
            if case .failure = result { disconnect() }
            DispatchQueue.main.async { completion(result) }
        }
    }

    private func connect() throws {
        guard process?.isRunning != true else { return }
        let builtNode = Bundle.main.object(forInfoDictionaryKey: "ToolboxNode") as? String ?? ""
        guard let node = [builtNode, "/opt/homebrew/bin/node", "/usr/local/bin/node"].first(where: {
            $0.hasPrefix("/") && FileManager.default.isExecutableFile(atPath: $0)
        }), let script = Bundle.main.url(forResource: "library", withExtension: "mjs") else {
            throw HelperError.unavailable
        }
        let task = Process()
        task.executableURL = URL(fileURLWithPath: node)
        task.arguments = ["--no-warnings", script.path]
        let home = NSHomeDirectory()
        let codex = ProcessInfo.processInfo.environment["CODEX_HOME"] ?? home + "/.codex"
        task.environment = ["HOME": home, "CODEX_HOME": codex]
        let childIn = Pipe(), childOut = Pipe()
        task.standardInput = childIn
        task.standardOutput = childOut
        task.standardError = FileHandle.nullDevice
        try task.run()
        process = task
        input = childIn.fileHandleForWriting
        output = childOut.fileHandleForReading
    }

    private func exchange(_ object: [String: Any]) throws -> Reply {
        try connect()
        guard let input, let output else { throw HelperError.closed }
        var line = try JSONSerialization.data(withJSONObject: object)
        line.append(10)
        try input.write(contentsOf: line)
        var response = Data()
        var channel = pollfd(fd: output.fileDescriptor, events: Int16(POLLIN), revents: 0)
        while response.last != 10 {
            let timeout:Int32 = (object["op"] as? String) == "sourceUsage" ? 90000 : 6000
            guard poll(&channel, 1, timeout) > 0 else { throw HelperError.delayed }
            let next = output.availableData
            guard !next.isEmpty else { throw HelperError.closed }
            response.append(next)
            guard response.count < 32*1024*1024 else { throw HelperError.invalid }
        }
        return try JSONDecoder().decode(Reply.self, from: response)
    }

    private func disconnect() {
        try? input?.close()
        try? output?.close()
        if process?.isRunning == true { process?.terminate() }
        input = nil
        output = nil
        process = nil
    }

    func shutdown() { queue.async { self.disconnect() } }
}

enum Screen { case usage, chats, advanced }

// Subscribe only to the desktop settings file and its optional SQLite write log.
// A replacement changes the inode, so reattach after the old file goes away.
@MainActor private final class RouteObserver {
    private let path = (ProcessInfo.processInfo.environment["CODEX_HOME"] ?? NSHomeDirectory()+"/.codex")
        + "/.codex-global-state.sqlite"
    private var sources = [String:DispatchSourceFileSystemObject]()
    private var pending: DispatchWorkItem?
    private let changed: () -> Void
    init(changed:@escaping () -> Void) {
        self.changed=changed
        attach()
    }
    func attach() {
        for file in [path,path+"-wal"] where sources[file] == nil {
            let fd = open(file,O_EVTONLY | O_CLOEXEC | O_NOFOLLOW)
            guard fd >= 0 else {continue}
            let source = DispatchSource.makeFileSystemObjectSource(fileDescriptor:fd,
                eventMask:[.write,.rename,.delete,.revoke],queue:.main)
            source.setCancelHandler { close(fd) }
            source.setEventHandler { [weak self] in
                guard let self,let current=self.sources[file] else {return}
                if !current.data.intersection([.rename,.delete,.revoke]).isEmpty {
                    self.sources.removeValue(forKey:file)?.cancel()
                }
                self.schedule()
            }
            sources[file]=source
            source.resume()
        }
    }
    private func schedule() {
        // Coalesce writes in the same transaction without postponing the first check.
        guard pending == nil else {return}
        let job=DispatchWorkItem { [weak self] in
            guard let self else {return}
            self.pending=nil
            self.attach()
            self.changed()
        }
        pending=job
        DispatchQueue.main.asyncAfter(deadline:.now()+0.018,execute:job)
    }
    deinit {
        pending?.cancel()
        for source in sources.values {source.cancel()}
    }
}

@MainActor final class Library: ObservableObject {
    @Published private(set) var chrome = CodexChrome() {
        didSet { chromeChanged() }
    }
    var chromeChanged: () -> Void = {}
    @Published var chats = [Chat]()
    @Published private(set) var weekly:WeeklyQuota?
    @Published private(set) var breakdown:InputBreakdown?
    @Published private(set) var loadingBreakdown=false
    var credits:CreditEstimate? {
        guard !readingCounter,!loadingBreakdown,chat?.id==breakdownThread,usage != nil else {return nil}
        return breakdown?.credits
    }
    @Published private(set) var sources:SourceReport?
    @Published private(set) var loadingSources=false
    @Published private(set) var asking = false
    @Published private(set) var askIssue: UsageChatIssue?
    @Published private(set) var question: String?
    var sendQuestion: ((String,String) async throws -> Void)?
    private var askJob: Task<Void,Never>?
    private var askVersion = 0
    @Published var usage: Tokens? {
        didSet {
            counterChanged()
            if detailsVisible, usage != oldValue || chat?.id != breakdownThread { loadBreakdown() }
        }
    }
    @Published private(set) var readingCounter = false
    @Published var chat: Chat?
    @Published var chatSearch = ""
    @Published var overview = OverviewTab.credits
    @Published var tab = UsageTab.input {
        didSet { if oldValue != tab { loadSourcesIfNeeded() } }
    }
    @Published private(set) var screen = Screen.usage {
        didSet { if screen != oldValue { screenChanged() } }
    }
    @Published private(set) var loaded = false
    @Published private(set) var error: String?
    @Published private(set) var chatError: String?
    @Published private(set) var loadingChats = false

    var counterChanged: () -> Void = {}
    var screenChanged: () -> Void = {}
    var firstLoad: () -> Void = {}
    var closePanel: () -> Void = {}
    private let helper = Helper()
    private let breakdownHelper = Helper()
    private var breakdownThread:String?
    private var breakdownVersion=0
    // The launcher keeps tracking the counter after the panel has closed.
    private var detailsVisible = false
    private var chatBeforePicker: String?
    private var searchVersion = 0
    private var reading = false
    @Published private(set) var fixedThread: String?
    var followsCodex: Bool { fixedThread == nil }
    private(set) var routeID: String?
    private var generation = 0
    private var ticks = 0
    private var searchJob: DispatchWorkItem?
    private var timer: Timer?
    private var routeObserver: RouteObserver?
    private var routePending = false
    private var delayedCounter: DispatchWorkItem?
    let preview: Bool

    init(thread: String?, preview: Bool = false) {
        self.preview = preview
        // A previous manual choice must never override Codex on a normal launch.
        fixedThread = thread
    }

    // File events handle switches. The timer also covers missing or replaced files.
    var observing: Bool { timer != nil }
    private func watchRoute() {
        routeObserver=nil
        routePending=false
        finishReadingCounter()
        if observing && followsCodex {
            routeObserver=RouteObserver { [weak self] in self?.checkRoute() }
        }
    }
    private func checkRoute() {
        guard observing,followsCodex else {return}
        guard !reading else {routePending=true;return}
        routePending=false
        reading=true
        let expected=generation
        helper.request(["op":"route"]) { [weak self] result in
            guard let self else {return}
            self.reading=false
            guard self.generation==expected else {
                if self.observing {self.refresh()}
                return
            }
            guard case .success(let reply)=result,reply.error == nil else {self.refresh();return}
            if !self.loaded { self.refresh() }
            else if reply.routeID != self.routeID {
                self.fetch(probe:true)
            } else if self.routePending { self.checkRoute() }
        }
    }
    private func finishReadingCounter() {
        delayedCounter?.cancel()
        delayedCounter=nil
        if readingCounter {
            readingCounter=false
            counterChanged()
        }
    }
    func observe() {
        guard !observing else { return }
        let source = Timer(timeInterval:0.6,repeats:true) { [weak self] _ in
            Task { @MainActor [weak self] in
                guard let self,self.observing else {return}
                self.ticks += 1
                if self.ticks >= 10 {
                    self.routeObserver?.attach()
                    self.refresh()
                } else if self.followsCodex && self.loaded { self.checkRoute() }
            }
        }
        source.tolerance = 0.09
        timer = source
        watchRoute()
        RunLoop.main.add(source,forMode:.common)
        refresh()
    }
    func pause() {
        timer?.invalidate()
        timer = nil
        watchRoute()
        generation += 1
        hideDetails()
        if followsCodex { clearCounter() }
    }
    func shutdown() {
        pause()
        helper.shutdown()
    }

    private func clearCounter() {
        routeID=nil
        chat=nil
        weekly=nil
        usage=nil
    }

    // Use a second pipe for detailed reads so the launcher remains responsive.
    private func stopBreakdown() {
        guard breakdownThread != nil else {return}
        breakdownVersion &+= 1
        cancelQuestion()
        question=nil
        breakdownThread=nil
        breakdown=nil
        loadingBreakdown=false
        sources=nil
        loadingSources=false
        breakdownHelper.shutdown()
    }
    private func loadBreakdown() {
        guard detailsVisible, let id = chat?.id else { stopBreakdown(); return }
        breakdownVersion &+= 1
        let expected = breakdownVersion
        if breakdownThread != id { cancelQuestion() }
        question=nil
        breakdownThread = id
        sources = nil
        loadingSources = false
        breakdown = nil
        loadingBreakdown = usage != nil
        if let usage { loadInput(id,usage:usage,version:expected) }
        loadSourcesIfNeeded()
    }
    // The tokenizer and command outputs are only needed by the three source tabs.
    private func loadSourcesIfNeeded() {
        guard detailsVisible,screen == .advanced,tab != .input,let id=breakdownThread,
              id==chat?.id,sources==nil,!loadingSources else {return}
        let expected=breakdownVersion
        loadingSources=true
        breakdownHelper.request(["op":"sourceUsage","thread":id,"follow":followsCodex]) { [weak self] result in
            guard let self, self.breakdownVersion == expected, self.detailsVisible, self.chat?.id == id else { return }
            if self.screen == .advanced, case .success(let reply) = result, reply.error == nil { self.sources = reply.sources }
            self.loadingSources = false
        }
    }
    private func loadInput(_ id: String, usage: Tokens, version: Int) {
        breakdownHelper.request(["op":"inputBreakdown","thread":id,"follow":followsCodex,
                                 "expectedInput":usage.total.input]) { [weak self] result in
            guard let self, self.breakdownVersion == version, self.detailsVisible,
                  self.chat?.id == id, self.usage == usage else { return }
            if case .success(let reply) = result, reply.error == nil {
                self.breakdown = reply.breakdown
                self.question = reply.question
            } else { self.breakdown = nil }
            self.loadingBreakdown = false
        }
    }

    func askForExplanation() {
        guard detailsVisible, !asking, !readingCounter, !loadingBreakdown,
              let id=chat?.id, id==breakdownThread, let question, let sendQuestion else {return}
        let version=askVersion
        asking=true
        askIssue=nil
        askJob=Task { @MainActor [weak self] in
            guard let self else {return}
            defer {
                if self.askVersion==version {self.asking=false; self.askJob=nil}
            }
            do {
                try await self.checkDestination(id,question)
                try await sendQuestion(id,question)
                if self.askVersion==version {self.closePanel()}
            } catch {
                if self.askVersion==version {self.askIssue=error as? UsageChatIssue ?? .changed}
            }
        }
    }

    private func cancelQuestion() {
        askVersion &+= 1
        askJob?.cancel()
        askJob=nil
        asking=false
        askIssue=nil
    }

    // A pinned counter is for inspection. It never redirects the message.
    func checkDestination(_ id:String,_ text:String) async throws {
        let current:String? = await withCheckedContinuation { continuation in
            helper.request(["op":"route"]) { result in
                if case .success(let reply)=result,reply.error==nil {continuation.resume(returning:reply.routeID)}
                else {continuation.resume(returning:nil)}
            }
        }
        guard !Task.isCancelled, asking, detailsVisible, !readingCounter,
              id==chat?.id, question==text else {throw UsageChatIssue.changed}
        guard current==id else {throw UsageChatIssue.wrongChat}
    }

    func refresh() { fetch(probe:false) }
    private func fetch(probe:Bool) {
        guard !reading else { return }
        reading = true
        routePending=false
        if probe && delayedCounter == nil {
            // Fast reads paint the final number directly. Slow reads must not
            // leave a different chat's count on the toolbar or in its details.
            let job=DispatchWorkItem { [weak self] in
                guard let self else {return}
                self.readingCounter=true
                self.counterChanged()
            }
            delayedCounter=job
            DispatchQueue.main.asyncAfter(deadline:.now()+0.08,execute:job)
        }
        if !probe { ticks=0 }
        let expected = generation
        var request: [String:Any] = ["op":"state"]
        if let fixedThread { request["thread"]=fixedThread }
        else {
            request["follow"]=true
            request["probe"]=probe
            if let routeID { request["knownThread"]=routeID }
        }
        helper.request(request) { [weak self] result in
            guard let self else { return }
            self.reading = false
            guard expected == self.generation else {
                if self.observing { self.refresh() }
                return
            }
            // A newer route won while the helper was reading. Keep any visible
            // placeholder in place until the new route has been checked.
            if case .success(let response)=result,response.retryRoute==true {
                self.fetch(probe:probe)
                return
            }
            defer {
                self.finishReadingCounter()
                if self.routePending {self.checkRoute()}
            }
            switch result {
            case .success(let response):
                guard response.unchanged != true else { return }
                self.apply(response)
            case .failure:
                self.clearCounter()
                self.error = "Couldn’t load usage. Try refreshing."
            }
        }
    }
    private func apply(_ reply: Reply) {
        if let problem = reply.error { clearCounter(); error = problem; return }
        let initial = !loaded
        if initial { loaded = true }
        if let fresh=reply.chrome,chrome != fresh { chrome=fresh }
        routeID = reply.routeID
        let expected = fixedThread ?? routeID
        let nextChat = reply.chat?.id == expected ? reply.chat : nil
        let nextUsage = nextChat == nil ? nil : reply.usage
        let nextWeekly = nextChat == nil ? nil : reply.weekly
        if chat?.id != nextChat?.id || chat?.name != nextChat?.name ||
           usage != nextUsage || weekly != nextWeekly {
            chat = nextChat
            weekly = nextWeekly
            usage = nextUsage
        }
        if error != nil { error = nil }
        if initial { firstLoad() }
    }

    func openUsage() {
        guard !detailsVisible else { return }
        cancelSearch()
        if chatBeforePicker == nil || chatBeforePicker != chat?.id { overview = .credits }
        chatBeforePicker = nil
        detailsVisible = true
        screen = .usage
        loadBreakdown()
    }

    func hideDetails() {
        detailsVisible = false
        chatBeforePicker = nil
        stopBreakdown()
        cancelSearch()
    }

    func openAdvanced() {
        guard detailsVisible,screen == .usage,!asking else {return}
        tab = .input
        screen = .advanced
    }

    func stepTab(_ step:Int) {
        switch screen {
        case .usage: overview = overview == .credits ? .compare : .credits
        case .advanced:
            let tabs=UsageTab.allCases
            if let index=tabs.firstIndex(of:tab) {
                tab=tabs[(index + step + tabs.count) % tabs.count]
            }
        case .chats: break
        }
    }

    func back() {
        switch screen {
        case .advanced:
            sources=nil
            screen = .usage
        case .chats: openUsage()
        case .usage: closePanel()
        }
    }

    func openChats() {
        let previous = detailsVisible ? chat?.id : nil
        hideDetails()
        chatBeforePicker = previous
        chatSearch = ""
        chats = []
        screen = .chats
        findChats()
    }

    private func cancelSearch() {
        searchVersion &+= 1
        searchJob?.cancel()
        searchJob = nil
        if loadingChats { loadingChats = false }
    }

    func findChats() {
        guard screen == .chats else { return }
        cancelSearch()
        let expected = searchVersion
        let query = chatSearch
        loadingChats = true
        chatError = nil
        let job = DispatchWorkItem { [weak self] in
            guard let self, self.searchVersion == expected else { return }
            self.helper.request(["op":"chats","query":query]) { [weak self] result in
                guard let self, self.searchVersion == expected, self.chatSearch == query else { return }
                self.loadingChats = false
                if case .success(let response) = result, let chats = response.chats {
                    self.chats = chats
                } else {
                    self.chats = []
                    self.chatError = "Couldn’t load chats. Try refreshing."
                }
            }
        }
        searchJob = job
        DispatchQueue.main.asyncAfter(deadline:.now() + (query.isEmpty ? 0.0 : 0.15),execute:job)
    }

    func choose(_ item: Chat) { setThread(item.id) }
    func followCodex() { setThread(nil) }
    private func setThread(_ id: String?) {
        generation += 1
        fixedThread = id
        watchRoute()
        if id != chat?.id { clearCounter() }
        else { routeID = nil }
        openUsage()
        refresh()
    }
}
