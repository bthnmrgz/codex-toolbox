import AppKit
import Carbon.HIToolbox
import ApplicationServices
import ServiceManagement
import SwiftUI

final class PanelView: NSHostingView<ThemedContent> {
    override func acceptsFirstMouse(for event:NSEvent?) -> Bool { true }

    func reveal() {
        guard let layer else {return}
        layer.removeAnimation(forKey:"menu")
        guard !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion else {return}
        // Only the surface fades. Hit targets and text baselines stay fixed.
        let fade=CABasicAnimation(keyPath:"opacity")
        fade.fromValue=0.58
        fade.toValue=1
        fade.timingFunction=CAMediaTimingFunction(controlPoints:0.15,0.68,0.22,1)
        fade.duration=0.060
        layer.add(fade,forKey:"menu")
    }
}

@MainActor final class Controller: NSObject, NSApplicationDelegate, NSWindowDelegate {
    let button = Palette(key:false)
    let panel = Palette(key:true)
    let launcher = Launcher(frame:NSRect(origin:.zero,size:Launcher.regularSize))
    let library: Library
    var tray: NSStatusItem?
    private var keyboard: Any?
    private lazy var shortcut = MenuShortcut { [weak self] in
        self?.shortcutPressed(front:NSWorkspace.shared.frontmostApplication?.bundleIdentifier)
    }
    private var outsideClickMonitor: Any?
    let prefs = UserDefaults.standard
    var everywhere = false
    var hidden = false
    var forceVisible = false
    let preview: Bool
    var menu: NSMenu?
    var docking: DockPoint? = .byShare
    private let shareAnchor=ShareAnchor()
    private var locatingShare=false
    private var sharePID:pid_t?
    private var shareFrame:NSRect?
    private var missingShareSince:TimeInterval?
    private var moveTarget:NSRect?
    private var moveJob:DispatchWorkItem?
    private var anchorFrame: NSRect?
    private var anchorTimer: Timer?
    private var nextWindowCheck:TimeInterval=0
    private var codexLifetime:NSKeyValueObservation?
    private var moving = false
    private var dragGuide: NSRect?
    private var watchStartup = false
    var screen: NSScreen? {
        if let target = NSScreen.screens.first(where: { $0.frame.contains(NSPoint(x:button.frame.midX,y:button.frame.midY)) }) {
            return target
        }
        return NSScreen.main ?? NSScreen.screens.first
    }

    override init() {
        let arg = CommandLine.arguments
        #if TOOLBOX_TEST
        preview = arg.contains("--test-ui")
        #else
        preview = false
        #endif
        let id = arg.firstIndex(of:"--thread").flatMap { i in i+1 < arg.count ? arg[i+1]:nil }
        library = Library(thread:id.flatMap { UUID(uuidString:$0)?.uuidString.lowercased() }, preview:preview)
        super.init()
    }
    func applicationDidFinishLaunching(_ notification:Notification) {
        if !preview {
            AutoStart.clearQuit()
            codexLifetime=AutoStart.observeCodexExit { [weak self] in self?.closeWithCodex() }
        }
        everywhere = !preview && prefs.bool(forKey:"showEverywhere")
        launcher.compact = !preview && prefs.bool(forKey:"compactButton")
        launcher.toggle = { [weak self] in self?.toggle(fromLauncher:true) }
        launcher.move = { [weak self] point, save in self?.move(point,save:save,dragging:!save) }
        launcher.options = { [weak self] in self?.options() }
        library.counterChanged = { [weak self] in
            guard let self else {return}
            self.launcher.updateCounter(self.library.usage,chatName:self.library.chat?.name,
                                        chatID:self.library.chat?.id,reading:self.library.readingCounter,
                                        weekly:self.library.weekly)
        }
        // Lay out the first menu while the button is idle, without presenting
        // a window or activating either app. Later opens reuse the hosting view.
        library.firstLoad = { [weak self] in
            DispatchQueue.main.async {
                guard let self,!self.panel.isVisible,self.library.screen == .usage else {return}
                self.positionPanel()
                self.panel.contentView?.layoutSubtreeIfNeeded()
            }
        }
        library.screenChanged = { [weak self] in
            guard let self,self.panel.isVisible else {return}
            self.positionPanel()
        }
        library.chromeChanged = { [weak self] in self?.refreshTheme() }
        library.closePanel = { [weak self] in self?.close() }
        if !preview {
            library.sendQuestion = { [weak self] thread,text in
                guard let self, self.panel.isVisible else {throw UsageChatIssue.changed}
                let target = try UsageChat()
                // Give Codex back the keyboard without activating another app.
                if self.panel.isKeyWindow {
                    self.panel.orderOut(nil)
                    self.panel.orderFrontRegardless()
                }
                do {
                    try await target.ask(text) {
                        try await self.library.checkDestination(thread,text)
                    }
                } catch {
                    if self.panel.isVisible,self.library.asking {self.panel.makeKeyAndOrderFront(nil)}
                    throw error
                }
            }
        }
        panel.delegate = self
        button.contentView = launcher
        let host = PanelView(rootView:ThemedContent(library:library))
        host.sizingOptions = []
        host.wantsLayer = true
        panel.contentView = host
        panel.contentMinSize = NSSize(width:288,height:160)
        panel.title = "Codex Usage"
        for window in [button,panel] {
            window.appearance = effectiveTheme()
        }
        if !preview {
            setUpStatus()
            NSWorkspace.shared.notificationCenter.addObserver(self,selector:#selector(foregroundChanged),
                name:NSWorkspace.didActivateApplicationNotification,object:nil)
            NSWorkspace.shared.notificationCenter.addObserver(self,selector:#selector(spaceChanged),
                name:NSWorkspace.activeSpaceDidChangeNotification,object:nil)
            NotificationCenter.default.addObserver(self,selector:#selector(displaysChanged),
                name:NSApplication.didChangeScreenParametersNotification,object:nil)
            setUpEditing()
        }
        // Keep legacy locations untouched. The new toolbar starts next to Share.
        if !preview, let data=prefs.data(forKey:"toolbarDock"),
           let saved=try? JSONDecoder().decode(DockPoint.self,from:data) { docking=saved }
        if !preview, let point=prefs.string(forKey:"toolbarFreeOrigin"),
           NSScreen.screens.contains(where:{$0.frame.contains(NSPointFromString(point))}) {
            docking=nil
            move(NSPointFromString(point),save:false)
        } else { followWindow() }
        watchStartup = !preview && CommandLine.arguments.contains("--check-startup")
        keyboard = NSEvent.addLocalMonitorForEvents(matching:.keyDown) { [weak self] event in
            self?.handleMenuKey(event)==true ? nil : event
        }
        if preview {
            #if TOOLBOX_TEST
            smoke()
            #endif
        } else {
            syncVisibility()
            if CommandLine.arguments.contains("--check-startup") {
                checkStartup()
            }
        }
    }
    func checkStartup() {
        library.refresh()
        Task { @MainActor in
            for _ in 0..<100 {
                if library.loaded || library.error != nil { break }
                try? await Task.sleep(nanoseconds:50_000_000)
            }
            let expected = self.library.fixedThread ?? self.library.routeID
            let status: [String:Any] = [
                "atTop":isAtTop,"nearShare":docking == .byShare,"locatedShare":shareFrame != nil,
                "theme":themeMode,"light":button.effectiveAppearance.bestMatch(from:[.aqua,.darkAqua]) == .aqua,
                "zoom":library.chrome.zoom, "followingWindow":anchorFrame != nil,
                "launcherVisible":button.isVisible, "menuReady":tray?.button?.image != nil,
                "buttonInsideScreen":screen?.visibleFrame.contains(button.frame) == true,
                "codexInFront":NSWorkspace.shared.frontmostApplication?.bundleIdentifier == "com.openai.codex",
                "matchedThread":expected != nil && library.chat?.id == expected,
                "tokenRecord":library.usage != nil, "loaded":library.loaded, "auto":library.followsCodex,
                "hasAccess":AXIsProcessTrusted(),"menuShortcutRegistered":shortcut.isRegistered,
                "counterMatches":library.usage?.chatTotal.map { launcher.counterText == countText($0) + " token" } ?? false,
                "watching":library.observing, "showsNumber":!launcher.iconOnly
            ]
            if var data=try? JSONSerialization.data(withJSONObject:status) {
                data.append(10)
                try? FileHandle.standardOutput.write(contentsOf:data)
            }
        }
    }
    func setUpEditing() {
        let bar = NSMenu()
        let app = NSMenu()
        app.addItem(withTitle:"Codex Usage uygulamasından çık",action:#selector(quit),keyEquivalent:"q").target=self
        let menuRoot = bar.addItem(withTitle:"Codex Usage",action:nil,keyEquivalent:"")
        menuRoot.submenu = app
        let editMenu = NSMenu(title:"Düzen")
        for (label,action,key) in [("Geri Al","undo:","z"),("Yinele","redo:","Z"),("Kes","cut:","x"),
                                    ("Kopyala","copy:","c"),("Yapıştır","paste:","v"),("Tümünü Seç","selectAll:","a")] {
            editMenu.addItem(withTitle:label,action:Selector(action),keyEquivalent:key)
        }
        let editRoot = bar.addItem(withTitle:"Düzen",action:nil,keyEquivalent:"")
        editRoot.submenu = editMenu
        NSApp.mainMenu = bar
    }
    func setUpStatus() {
        let item = NSStatusBar.system.statusItem(withLength:NSStatusItem.squareLength)
        let icon = NSImage(systemSymbolName:"chart.bar",accessibilityDescription:"Codex Usage")
          ?? NSImage(systemSymbolName:"terminal",accessibilityDescription:"Codex Usage")
        icon?.isTemplate = true
        item.button?.image = icon
        item.button?.toolTip = "Codex Usage · Açmak için tıkla, ayarlar için sağ tıkla"
        item.button?.target = self
        item.button?.action = #selector(trayAction)
        item.button?.sendAction(on:[.leftMouseUp,.rightMouseUp])
        tray = item
    }
    @objc func trayAction() {
        if NSApp.currentEvent?.type == .rightMouseUp || NSApp.currentEvent?.modifierFlags.contains(.control) == true {
            options()
        } else {
            hidden = false
            forceVisible = true
            button.orderFrontRegardless()
            toggle()
        }
    }
    func applicationShouldHandleReopen(_ sender:NSApplication,hasVisibleWindows flag:Bool)->Bool {
        hidden = false
        forceVisible = true
        button.orderFrontRegardless()
        if !panel.isVisible { toggle() }
        return false
    }
    @objc func foregroundChanged() {
        if NSWorkspace.shared.frontmostApplication?.bundleIdentifier != Bundle.main.bundleIdentifier {
            forceVisible = false
        }
        syncVisibility()
    }
    @objc func spaceChanged() { syncVisibility() }
    @objc func displaysChanged() {
        if docking != nil { followWindow() }
        else if NSScreen.screens.contains(where:{ $0.frame.contains(button.frame.origin) }) {
            move(button.frame.origin,save:false)
        } else { resetPosition() }
    }
    static func shouldShow(front:String?, all:Bool, explicit:Bool, hidden:Bool) -> Bool {
        !hidden && (all || explicit || front == CodexFrame.bundle || front == Bundle.main.bundleIdentifier)
    }
    private var isAtTop: Bool {
        guard docking != nil, let guide = anchorFrame ?? screen?.visibleFrame else { return false }
        if docking == .byShare {
            return abs(button.frame.midY - (shareFrame?.midY ?? guide.maxY-25*library.chrome.scale))<=1
        }
        return abs(guide.maxY-button.frame.maxY-7) <= 1
    }
    private func watchPosition() {
        let needed = !preview && button.isVisible && docking != nil &&
                      NSWorkspace.shared.frontmostApplication?.bundleIdentifier == CodexFrame.bundle
        if !needed { anchorTimer?.invalidate(); anchorTimer=nil; cancelRelocation(); return }
        let interval = docking == .byShare && shareFrame != nil ? 0.075:0.75
        guard anchorTimer?.timeInterval != interval else { return }
        anchorTimer?.invalidate()
        let timer=Timer(timeInterval:interval,repeats:true) { [weak self] _ in
            Task { @MainActor [weak self] in self?.positionTick() }
        }
        timer.tolerance=interval/8
        RunLoop.main.add(timer,forMode:.common)
        anchorTimer=timer
    }
    private func positionTick() {
        guard anchorTimer != nil,!launcher.busy,!moving,menu==nil,!locatingShare else {return}
        if ProcessInfo.processInfo.systemUptime >= nextWindowCheck || shareFrame == nil {
            followWindow()
            return
        }
        guard let shareFrame,let top=NSScreen.screens.first?.frame.maxY else {return}
        locatingShare=true
        Task { [weak self,shareAnchor] in
            let changed=await shareAnchor.moved(from:shareFrame,top:top)
            guard let self else {return}
            self.locatingShare=false
            if changed,self.anchorTimer != nil,self.shareFrame==shareFrame {self.followWindow()}
        }
    }
    func syncVisibility() {
        let front=NSWorkspace.shared.frontmostApplication?.bundleIdentifier
        if !preview {
            let enabled=front==CodexFrame.bundle
            shortcut.setEnabled(enabled)
            launcher.shortcutHint=enabled ? (shortcut.isRegistered ? "Kullanım · ⌥⌘P":"⌥⌘P kullanılamıyor") : nil
        }
        if Self.shouldShow(front:front, all:everywhere, explicit:forceVisible, hidden:hidden) {
            followWindow()
            button.orderFrontRegardless()
            library.observe()
            if watchStartup && button.isVisible && front==CodexFrame.bundle {
                watchStartup=false
                let line="{\"codexLauncherVisible\":true,\"atTop\":\(isAtTop),\"followingWindow\":\(anchorFrame != nil),\"menuShortcutRegistered\":\(shortcut.isRegistered)}\n"
                try? FileHandle.standardOutput.write(contentsOf:Data(line.utf8))
            }
        } else { close(); button.orderOut(nil); library.pause() }
        watchPosition()
    }
    func followWindow() {
        guard !launcher.busy,!moving,menu==nil,let docking else { return }
        nextWindowCheck=ProcessInfo.processInfo.systemUptime+0.74
        let front = preview ? nil : NSWorkspace.shared.frontmostApplication
        let frame = front.flatMap { CodexFrame.window(of:$0) }
        guard let guide=frame ?? NSScreen.main?.visibleFrame ?? screen?.visibleFrame else { return }
        button.fullScreenAnchor = NSScreen.screens.first { $0.frame == frame }?.frame
        launcher.nearShare = docking == .byShare
        let scale=library.chrome.scale
        launcher.narrow = launcher.nearShare && guide.width<700*scale
        let pid = launcher.nearShare && frame != nil ? front?.processIdentifier : nil
        if pid == nil || sharePID != pid || anchorFrame != frame {
            cancelRelocation()
            shareFrame=nil
            missingShareSince=nil
        }
        sharePID=pid
        let placed=docking.frame(size:launcher.requestedSize,in:guide,share:shareFrame,scale:scale)
        if (button.frame != placed && moveTarget != placed) || anchorFrame != frame {
            anchorFrame=frame
            place(placed)
        }
        guard let pid, let frame, !locatingShare, let top=NSScreen.screens.first?.frame.maxY else {return}
        locatingShare=true
        Task { [weak self, shareAnchor] in
            let rect=await shareAnchor.current(in:frame,pid:pid,top:top)
            guard let self else {return}
            self.locatingShare=false
            guard self.sharePID==pid,self.anchorFrame==frame else {return}
            if rect != nil {self.missingShareSince=nil}
            else if self.shareFrame != nil {
                // One missing AX element is common while the toolbar is rebuilt.
                let now=ProcessInfo.processInfo.systemUptime
                if self.missingShareSince == nil {self.missingShareSince=now}
                if now-(self.missingShareSince ?? now)<0.55 {return}
            }
            // Only recheck the live window when the result could move the button.
            guard rect != self.shareFrame, self.button.isVisible, self.docking == .byShare,
                  !self.launcher.busy, !self.moving, self.menu == nil, self.library.chrome.scale == scale,
                  NSScreen.screens.first?.frame.maxY == top,
                  NSWorkspace.shared.frontmostApplication?.processIdentifier == pid,
                  CodexFrame.current() == frame else {return}
            self.shareFrame=rect
            self.watchPosition()
            let exact=docking.frame(size:self.launcher.requestedSize,in:frame,share:rect,scale:scale)
            self.relocate(to:exact)
        }
    }
    private func cancelRelocation() {
        moveJob?.cancel()
        moveJob=nil
        moveTarget=nil
        launcher.layer?.removeAnimation(forKey:"relocate")
    }
    // Do not fly over the browser tabs when a chat opens or closes its side pane.
    // Fade out at the old anchor, switch frames once, then reveal at the new one.
    func relocate(to target:NSRect) {
        if target==moveTarget {return}
        if target==button.frame {cancelRelocation();return}
        guard abs(target.midX-button.frame.midX)>button.frame.width,button.isVisible,
              !panel.isVisible,!NSWorkspace.shared.accessibilityDisplayShouldReduceMotion,
              let layer=launcher.layer else {place(target);return}
        moveTarget=target
        guard moveJob==nil else {return}
        let fade=CABasicAnimation(keyPath:"opacity")
        fade.fromValue=layer.presentation()?.opacity ?? 1
        fade.toValue=0
        fade.duration=0.065
        fade.fillMode = .forwards
        fade.isRemovedOnCompletion=false
        fade.timingFunction=CAMediaTimingFunction(name:.easeInEaseOut)
        layer.add(fade,forKey:"relocate")
        let job=DispatchWorkItem { [weak self] in
            guard let self,let target=self.moveTarget else {return}
            guard !self.launcher.busy,!self.moving,self.menu==nil,self.docking == .byShare,
                  self.button.isVisible else {self.cancelRelocation();return}
            self.place(target)
            let reveal=CABasicAnimation(keyPath:"opacity")
            reveal.fromValue=0
            reveal.toValue=1
            reveal.duration=0.16
            reveal.timingFunction=CAMediaTimingFunction(name:.easeOut)
            self.launcher.layer?.add(reveal,forKey:"relocate")
        }
        moveJob=job
        DispatchQueue.main.asyncAfter(deadline:.now()+fade.duration,execute:job)
    }
    func shortcutPressed(front:String?) {
        guard front==CodexFrame.bundle,menu==nil,!launcher.busy,!moving else {return}
        toggle()
    }

    func handleMenuKey(_ event:NSEvent) -> Bool {
        guard event.window === panel,panel.isVisible,menu==nil,event.type == .keyDown,
              event.modifierFlags.intersection([.command,.control,.option,.shift]).isEmpty,
              (panel.firstResponder as? NSTextInputClient)?.hasMarkedText() != true else {return false}
        let key=Int(event.keyCode)
        if key==kVK_Escape {
            if !event.isARepeat {library.back()}
            return true
        }
        guard library.screen != .chats, !library.asking, !(panel.firstResponder is NSTextView),
              key==kVK_LeftArrow || key==kVK_RightArrow else {return false}
        library.stepTab(key==kVK_LeftArrow ? -1:1)
        return true
    }
    func toggle(fromLauncher:Bool=false,showChats:Bool=false) {
        if panel.isVisible { close(); return }
        if showChats {library.openChats()} else {library.openUsage()}
        if !fromLauncher { followWindow() }
        positionPanel()
        launcher.opened = true
        (panel.contentView as? PanelView)?.reveal()
        if preview { panel.orderFrontRegardless() }
        else { panel.makeKeyAndOrderFront(nil) }
        // A nonactivating panel can already be non-key. Monitor only clicks
        // delivered to other apps, leaving the launcher and panel to AppKit.
        if !preview, outsideClickMonitor == nil {
            outsideClickMonitor = NSEvent.addGlobalMonitorForEvents(
                matching:[.leftMouseDown,.rightMouseDown,.otherMouseDown]
            ) { [weak self] _ in self?.dismissForOutsideClick() }
        }
        if !hidden {button.orderFrontRegardless()}
        if library.observing { library.refresh() } else { library.observe() }
    }
    func dismissForOutsideClick() {
        guard panel.isVisible, menu == nil, !launcher.busy, !moving else {return}
        close()
    }
    private func stopOutsideClicks() {
        if let outsideClickMonitor {
            NSEvent.removeMonitor(outsideClickMonitor)
            self.outsideClickMonitor=nil
        }
    }
    func windowDidResignKey(_ notification: Notification) {
        guard launcher.opened,menu == nil,!library.asking else {return}
        // Let an adjacent click on the launcher finish before dismissing a popover.
        DispatchQueue.main.async { [weak self] in
            guard let self,!self.panel.isKeyWindow else {return}
            self.dismissForOutsideClick()
        }
    }
    func close() {
        stopOutsideClicks()
        launcher.opened = false
        panel.contentView?.layer?.removeAnimation(forKey:"menu")
        panel.orderOut(nil)
        library.hideDetails()
    }
    func place(_ placed:NSRect) {
        cancelRelocation()
        button.setFrame(placed,display:true)
        launcher.frame = NSRect(origin:.zero,size:placed.size)
        if panel.isVisible { positionPanel() }
    }
    func move(_ origin:NSPoint, save:Bool, dragging:Bool=false) {
        button.fullScreenAnchor=nil
        launcher.nearShare=false
        launcher.narrow=false
        let rect = NSRect(origin:origin,size:launcher.requestedSize)
        let center = NSPoint(x:rect.midX,y:rect.midY)
        guard let target = NSScreen.screens.first(where:{$0.frame.contains(center)}) ?? screen else {return}
        let placed = Placement.constrain(rect,in:target.visibleFrame,padding:6)
        // Sample the title bar once per drag. Preview the exact alignment while the
        // pointer moves, but do not change the saved position until release.
        if dragging && !moving {
            dragGuide = anchorFrame ?? (preview ? nil : CodexFrame.current())
        }
        moving=dragging
        if dragging {
            let guide=dragGuide ?? target.visibleFrame
            if let dock=DockPoint.snap(placed,to:guide) {
                place(dock.frame(size:launcher.requestedSize,in:guide))
                return
            }
        } else { dragGuide=nil }
        if save {
            let window = preview ? nil : CodexFrame.current()
            let guide=window ?? target.visibleFrame
            if let dock=DockPoint.snap(placed,to:guide) {
                attach(dock)
                if panel.isVisible { positionPanel() }
                return
            }
            docking=nil
            anchorFrame=nil
            if !preview {
                prefs.removeObject(forKey:"toolbarDock")
                prefs.set(NSStringFromPoint(placed.origin),forKey:"toolbarFreeOrigin")
            }
            watchPosition()
        }
        place(placed)
    }
    func positionPanel() {
        guard let screen else { return }
        let attached = moving || docking==nil ? nil:anchorFrame
        let width,height:CGFloat
        switch library.screen {
        case .chats: width=390; height=422
        case .usage:
            let scale=max(1,library.chrome.scale)
            width=ceil(392*scale)
            height=ceil(400*scale)
        case .advanced:
            let scale=max(1,library.chrome.scale)
            width=ceil(438*scale)
            height=ceil(574*scale)
        }
        let bounds = attached == screen.frame ? screen.frame:screen.visibleFrame
        let frame=Placement.panel(nextTo:button.frame,in:bounds,attached:attached,idealHeight:height,
                                  alignRight:docking == .byShare,idealWidth:width)
        if panel.frame != frame { panel.setFrame(frame,display:panel.isVisible) }
    }
    func attach(_ dock:DockPoint) {
        docking=dock
        moving=false
        if !preview {
            prefs.removeObject(forKey:"toolbarFreeOrigin")
            prefs.set(try? JSONEncoder().encode(dock),forKey:"toolbarDock")
        }
        // Menu callbacks run before popUp returns.
        if menu == nil { followWindow() }
        else { DispatchQueue.main.async { [weak self] in self?.followWindow() } }
        watchPosition()
    }
    @objc func besideShare() { attach(.byShare) }
    @objc func resetPosition() { attach(.center) }
    @objc func moveLeft() { attach(.init(edge:.left,distance:178)) }
    @objc func moveRight() { attach(.init(edge:.right,distance:178)) }
    private var themeMode:String {
        let choice=preview ? "system":prefs.string(forKey:"toolbarTheme") ?? "codex"
        return choice=="codex" ? library.chrome.mode:choice
    }
    func effectiveTheme()->NSAppearance? {
        switch themeMode {
        case "light": return NSAppearance(named:.aqua)
        case "dark": return NSAppearance(named:.darkAqua)
        default: return nil
        }
    }
    @objc func setTheme(_ item:NSMenuItem) {
        prefs.set(item.representedObject as? String,forKey:"toolbarTheme")
        refreshTheme()
    }
    private func refreshTheme() {
        launcher.chrome=library.chrome
        if !preview { for window in [button,panel] { window.appearance=effectiveTheme() } }
        if docking != nil { followWindow() }
        else { move(button.frame.origin,save:false) }
        if panel.isVisible {positionPanel()}
    }
    @objc func chatSettings() {
        if panel.isVisible {library.openChats(); return}
        hidden=false
        forceVisible=true
        button.orderFrontRegardless()
        toggle(showChats:true)
    }
    func options() {
        let menu = NSMenu()
        func action(_ name:String,_ sel:Selector,_ checked:Bool = false) -> NSMenuItem {
            let row = menu.addItem(withTitle:name,action:sel,keyEquivalent:"")
            row.target = self
            row.state = checked ? .on:.off
            return row
        }
        let showPanel=action(panel.isVisible ? "Paneli kapat":"Kullanımı aç",#selector(openMenuPanel))
        if shortcut.isRegistered {
            showPanel.keyEquivalent="p"
            showPanel.keyEquivalentModifierMask=[.option,.command]
        }
        _ = action("Sohbet seç",#selector(chatSettings))
        let positions=NSMenu()
        let locations:[(String,Selector,DockPoint.Edge)] = [("Paylaş’ın yanı",#selector(besideShare),.share),
            ("Üst sol",#selector(moveLeft),.left),
            ("Üst orta",#selector(resetPosition),.middle),("Üst sağ",#selector(moveRight),.right)]
        for (title,selector,edge) in locations {
            let option = positions.addItem(withTitle:title,action:selector,keyEquivalent:"")
            option.target=self
            option.state = docking?.edge == edge ? .on : .off
        }
        menu.addItem(withTitle:"Konum",action:nil,keyEquivalent:"").submenu = positions
        _ = action("Yalnızca simge",#selector(toggleCompact),launcher.compact)
        _ = action("Her uygulamada göster",#selector(toggleEverywhere),everywhere)
        _ = action(hidden ? "Düğmeyi göster":"Düğmeyi gizle",#selector(toggleHidden))
        menu.addItem(.separator())
        let themes = NSMenu()
        for (key,title) in [("codex","Codex ile aynı"),("system","Mac ile aynı"),("light","Açık"),("dark","Koyu")] {
            let choice = themes.addItem(withTitle:title,action:#selector(setTheme(_:)),keyEquivalent:"")
            choice.target = self
            choice.representedObject = key
            choice.state = (prefs.string(forKey:"toolbarTheme") ?? "codex") == key ? .on : .off
        }
        menu.addItem(withTitle:"Görünüm",action:nil,keyEquivalent:"").submenu = themes
        if !preview {
            let service=StartupService.agent
            let title=service.status == .requiresApproval ? "Codex ile aç · Onay gerekiyor…" : "Codex ile aç"
            _ = action(title,#selector(toggleStartup),service.status == .enabled)
        }
        menu.addItem(.separator())
        _ = action("Codex Usage uygulamasından çık",#selector(quit))
        self.menu = menu
        menu.popUp(positioning:nil,at:NSEvent.mouseLocation,in:nil)
        self.menu=nil
    }
    @objc func openMenuPanel() {
        hidden = false
        forceVisible = true
        button.orderFrontRegardless()
        toggle()
    }
    @objc func toggleCompact() {
        launcher.compact.toggle()
        if !preview { prefs.set(launcher.compact,forKey:"compactButton") }
        if let docking { attach(docking);return }
        let x = button.frame.maxX-launcher.requestedSize.width
        move(NSPoint(x:x,y:button.frame.minY),save:true)
    }
    @objc func toggleEverywhere() {
        everywhere.toggle()
        prefs.set(everywhere,forKey:"showEverywhere")
        hidden = false
        forceVisible = false
        syncVisibility()
    }
    @objc func toggleHidden() { hidden.toggle(); forceVisible = !hidden; syncVisibility() }
    @objc func toggleStartup() {
        let service=StartupService.agent
        do {
            if service.status == .enabled { try service.unregister() }
            else {
                try StartupService.enable()
                if service.status == .requiresApproval { SMAppService.openSystemSettingsLoginItems() }
                else if service.status != .enabled { throw CocoaError(.fileNoSuchFile) }
            }
        } catch {
            let alert=NSAlert(error:error)
            alert.messageText="Otomatik açılış ayarı değiştirilemedi."
            alert.runModal()
        }
    }
    private func closeWithCodex() {
        guard AutoStart.session == nil else {return}
        NSApp.terminate(nil)
    }
    @objc func quit() {
        if !preview {AutoStart.markQuit()}
        NSApp.terminate(nil)
    }
    func applicationWillTerminate(_ notification:Notification) {
        stopOutsideClicks()
        codexLifetime?.invalidate()
        anchorTimer?.invalidate()
        library.shutdown()
        shortcut.setEnabled(false)
        if let keyboard { NSEvent.removeMonitor(keyboard) }
        if let tray { NSStatusBar.system.removeStatusItem(tray) }
    }
}

enum StartupService {
    static let agent=SMAppService.agent(plistName:AutoStart.toolboxID+".watcher.plist")
    static func enable() throws {
        // macOS can report notFound until the first registration creates its record.
        let status=agent.status
        if status == .notRegistered || status == .notFound { try agent.register() }
    }
    // The command is explicit. Running or updating the app never overrides a user's opt-out.
    static func configure(_ command:String) {
        do {
            if command == "--enable-auto-start" {try enable()}
            if command == "--disable-auto-start", agent.status == .enabled || agent.status == .requiresApproval {
                try agent.unregister()
            }
            switch agent.status {
            case .enabled: print("enabled")
            case .notRegistered: print("disabled")
            case .requiresApproval: print("requires approval"); exit(2)
            default: print("unavailable"); exit(1)
            }
        } catch {print(error.localizedDescription); exit(1)}
    }
}

@main struct CodexUsageApp {
    @MainActor static func main() {
        signal(SIGPIPE,SIG_IGN)
        #if LOCAL_INSTALL
        if CommandLine.arguments.dropFirst().elementsEqual(["--check-install"]) {
            guard Bundle.main.bundleIdentifier == AutoStart.toolboxID else { exit(1) }
            do {
                try Helper.checkInstallation()
                print("PASS  Codex Usage and its bundled reader started")
            } catch {
                print("Codex Usage could not start its local Node.js reader.")
                exit(1)
            }
            return
        }
        #endif
        #if !TOOLBOX_TEST
        if CommandLine.arguments.count == 2,
           ["--auto-start-status","--enable-auto-start","--disable-auto-start"].contains(CommandLine.arguments[1]) {
            StartupService.configure(CommandLine.arguments[1])
            return
        }
        #endif
        let app=NSApplication.shared
        app.setActivationPolicy(.accessory)
        let controller=Controller()
        app.delegate=controller
        withExtendedLifetime(controller) { app.run() }
    }
}
