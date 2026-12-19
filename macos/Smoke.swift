#if TOOLBOX_TEST
import AppKit
import Carbon.HIToolbox
import SQLite3
import SwiftUI

extension Controller {
    func capture(_ view:NSView, name:String) {
        view.layoutSubtreeIfNeeded()
        guard let bitmap=view.bitmapImageRepForCachingDisplay(in:view.bounds) else { fatalError("bitmap") }
        view.cacheDisplay(in:view.bounds,to:bitmap)
        save(bitmap,name:name)
    }
    private func save(_ bitmap:NSBitmapImageRep,name:String) {
        let directory=URL(fileURLWithPath:ProcessInfo.processInfo.environment["TOOLBOX_TEST_OUTPUT"]!)
        let data=bitmap.representation(using:.png,properties:[:])!
        try! data.write(to:directory.appendingPathComponent(name+".png"))
    }
    // A window shadow is not part of the view bitmap. Check the window too,
    // then render the menu against a solid Codex surface for visual review.
    private func checkMenuSurface(dark:Bool) {
        let view=panel.contentView!
        let mode=dark ? "dark":"light"
        expect(!panel.hasShadow && !button.hasShadow && !panel.isOpaque && panel.backgroundColor.alphaComponent==0,
               "\(mode) menu and counter have no system shadow or opaque window backing")
        let bitmap=view.bitmapImageRepForCachingDisplay(in:view.bounds)!
        view.cacheDisplay(in:view.bounds,to:bitmap)
        let x=bitmap.pixelsWide-1,y=bitmap.pixelsHigh-1
        let corners=[(0,0),(x,0),(0,y),(x,y)]
        expect(corners.allSatisfy { bitmap.colorAt(x:$0.0,y:$0.1)?.alphaComponent==0 },
               "\(mode) menu corners are fully transparent")
        if !NSWorkspace.shared.accessibilityDisplayShouldIncreaseContrast {
            expect(bitmap.colorAt(x:x/2,y:0)==bitmap.colorAt(x:x/2,y:4),
                   "\(mode) outer edge matches the menu paper")
        }
        // Render at the panel's actual display scale, including Retina.
        let pad=28*Int(panel.backingScaleFactor)
        let sample=NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:bitmap.pixelsWide+pad*2,
            pixelsHigh:bitmap.pixelsHigh+pad*2,bitsPerSample:8,samplesPerPixel:4,hasAlpha:true,
            isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
        let context=NSGraphicsContext(bitmapImageRep:sample)!.cgContext
        context.setFillColor(gray:dark ? 32/255:1,alpha:1)
        context.fill(CGRect(x:0,y:0,width:sample.pixelsWide,height:sample.pixelsHigh))
        context.draw(bitmap.cgImage!,in:CGRect(x:pad,y:pad,width:bitmap.pixelsWide,height:bitmap.pixelsHigh))
        save(sample,name:"surface-"+mode)
    }
    func expect(_ ok: Bool,_ step:String) {
        if !ok {
            FileHandle.standardError.write(Data(("FAIL "+step+"\n").utf8))
            exit(2)
        }
        print("PASS  "+step)
    }
    func waitFor(_ check: () -> Bool) async {
        for _ in 0..<171 {
            if check() { return }
            try? await Task.sleep(nanoseconds:50_000_000)
        }
    }
    func settle() async { try? await Task.sleep(nanoseconds:240_000_000) }

    private func captureMotion(_ reduced:Bool) async {
        let directory=URL(fileURLWithPath:ProcessInfo.processInfo.environment["TOOLBOX_TEST_OUTPUT"]!)
        let start=CACurrentMediaTime()
        CATransaction.flush()
        for ms in [0,17,39,67,108,155,226,285] {
            let wait=Double(ms)/1000-(CACurrentMediaTime()-start)
            if wait>0 {try? await Task.sleep(nanoseconds:UInt64(wait*1e9))}
            guard let layer=launcher.layer?.presentation(),let digits=launcher.digits.layer?.presentation(),
                  let bitmap=launcher.bitmapImageRepForCachingDisplay(in:launcher.bounds),
                  let ctx=NSGraphicsContext(bitmapImageRep:bitmap)?.cgContext else {continue}
            ctx.setFillColor(NSColor.white.cgColor)
            ctx.fill(launcher.bounds)
            layer.render(in:ctx)
            let data=bitmap.representation(using:.png,properties:[:])!
            let mode=reduced ? "low":"normal"
            print("Frame",mode,ms,"opacity",digits.opacity,"offset",digits.transform.m42)
            try! data.write(to:directory.appendingPathComponent("counter-\(mode)-\(ms).png"))
        }
    }

    private func sampleUsage(_ input:Int,output:Int?=0,last:Int?=nil) -> Tokens {
        Tokens(last:.init(input:last ?? input,cached:nil,output:0),
               total:.init(input:input,cached:input/2,output:output),window:258400,at:nil)
    }
    private func checkCounterMotion() async {
        let labels:[(Int,String)]=[(0,"0"),(999,"999"),(1010,"1K"),(8420,"8,4K"),(124988,"125K"),(999999,"1M"),(2000000,"2M"),
                                    (259_800_000,"260M"),(999_500_000,"1B"),(1_230_000_000,"1,2B")]
        expect(labels.allSatisfy { Launcher.compactCount($0.0)==$0.1 },"compact Turkish numbers round across unit boundaries")
        let digits=launcher.digits
        let frame=button.frame
        launcher.updateCounter(sampleUsage(8420),chatName:"Örnek",chatID:"a")
        await settle()
        launcher.updateCounter(sampleUsage(8420),chatName:"Örnek",chatID:"b")
        expect(digits.layer?.animation(forKey:"counter") != nil,
               "a different chat with the same name and count still confirms its arrival")
        launcher.updateCounter(sampleUsage(8420),chatName:"Örnek",chatID:"b",reading:true)
        launcher.layoutSubtreeIfNeeded()
        expect(launcher.counterText=="… token" && digits.label.string=="…" &&
               launcher.toolTip?.contains("8.420")==false,"a slow lookup hides the last number and its tooltip")
        capture(launcher,name:"counter-pending")
        launcher.updateCounter(sampleUsage(124562),chatName:"Yeni",chatID:"c")
        launcher.layoutSubtreeIfNeeded()
        expect(digits.label.string=="125K" && launcher.toolTip?.contains("124.562")==true && button.frame==frame &&
               digits.layer?.animationKeys()?.filter{$0=="counter"}.count==1,
               "a fast switch replaces the pending animation without moving the launcher")
        for reduced in [false,true] {
            digits.transition(reading:false,reduceMotion:reduced)
            let animation=digits.layer?.animation(forKey:"counter") as? CAAnimationGroup
            let paths=animation?.animations?.compactMap { ($0 as? CABasicAnimation)?.keyPath }
            expect(paths == (reduced ? ["opacity"]:["opacity","transform.translation.y"]) &&
                   (animation?.duration ?? 1)<=0.25,"short number transition, reduce motion = \(reduced)")
            if !reduced {
                let lift=(animation?.animations?.last as? CABasicAnimation)?.fromValue as? NSNumber
                expect(lift?.doubleValue == -2 && (animation?.duration ?? 0)>0.22,
                       "number settles over a shorter distance without snapping into place")
            }
            await captureMotion(reduced)
            for _ in 0..<12 {
                if digits.layer?.animation(forKey:"counter")==nil {break}
                try? await Task.sleep(nanoseconds:20_000_000)
            }
            expect(digits.layer?.animation(forKey:"counter")==nil,"number transition stops at rest")
        }
        launcher.updateCounter(sampleUsage(124563),chatName:"Yeni",chatID:"c")
        expect(digits.layer?.animation(forKey:"counter")==nil,"same-chat measurements do not replay the switch")
        let now=Int(Date().timeIntervalSince1970)
        let shares:[(Double,String)]=[(0,"≈%0"),(0.002,"<%0,1"),(0.1,"≈%0,1"),(2.38,"≈%2,4"),
                                      (4,"≈%4"),(99.89,"≈%99,9"),(100,"≈%100")]
        for (percent,label) in shares {
            let weekly=WeeklyQuota(chatPercent:percent,resetsAt:now+3600,measuredAt:now,plan:"promax",comparison:nil)
            launcher.updateCounter(sampleUsage(124563),chatName:"Yeni",chatID:"c",weekly:weekly)
            launcher.layoutSubtreeIfNeeded()
            expect(weekly.chatText==label && weekly.planLabel=="Pro Max" &&
                   weekly.summary.contains("tahmini payı · "+label) && !weekly.summary.contains("kaldı") &&
                   launcher.toolTip?.contains(weekly.summary)==true && button.frame==frame &&
                   digits.layer?.animation(forKey:"counter")==nil,
                   "estimated chat share \(label) updates without moving the button or replaying the transition")
        }
        capture(launcher,name:"quota-full")
        launcher.updateCounter(sampleUsage(124563),chatName:"Yeni",chatID:"c",reading:true)
        expect(launcher.weekly==nil && launcher.toolTip?.contains("≈%")==false,
               "a pending switch hides the previous chat's weekly estimate")
        launcher.updateCounter(nil,chatName:nil)
        expect(digits.isHidden && launcher.counterText=="Kullanım" && launcher.weekly==nil &&
               launcher.toolTip?.contains("Pro Max")==false,"no digits or plan linger in a blank chat")
    }

    private func checkRelocation() async {
        let initial=button.frame
        let split=initial.offsetBy(dx:-min(1029,initial.minX-screen!.visibleFrame.minX-10),dy:0)
        let reduced=NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        relocate(to:split)
        if !reduced {
            expect(button.frame==initial && launcher.layer?.animation(forKey:"relocate") != nil,
                   "large split-view move fades at the original location")
            try? await Task.sleep(nanoseconds:25_000_000)
            relocate(to:initial)
            await settle()
            expect(button.frame==initial && launcher.layer?.animation(forKey:"relocate")==nil,
                   "reversing the split cancels the obsolete destination")
            relocate(to:split)
        }
        let start=CACurrentMediaTime()
        CATransaction.flush()
        for ms in [0,34,60,88,126,195,290] {
            let wait=Double(ms)/1000-(CACurrentMediaTime()-start)
            if wait>0 {try? await Task.sleep(nanoseconds:UInt64(wait*1e9))}
            print("Split",ms,"x",button.frame.minX,"opacity",launcher.layer?.presentation()?.opacity ?? 1)
            if button.frame != initial && button.frame != split {expect(false,"launcher crossed browser tabs")}
        }
        expect(button.frame==split && launcher.layer?.opacity==1,
               "split view settles at the new Share button without moving across tabs")
        relocate(to:initial)
        await settle()
        expect(button.frame==initial,"closing the side pane returns to the full-width toolbar")
    }

    private func checkLayout() async {
        var geometries = 0
        let desktop = NSRect(x:0,y:0,width:1440,height:878)
        let leftDisplay = NSRect(x:-1920,y:-215,width:1920,height:1000)
        let upperDisplay = NSRect(x:1280,y:600,width:980,height:610)
        let screens = [desktop,leftDisplay,upperDisplay,NSRect(x:0,y:0,width:640,height:820)]
        for frame in screens {
            for width in [Launcher.regularSize.width,Launcher.smallSize.width] {
                for x in 0...8 {
                    for y in 0...6 {
                        let initial=NSRect(x:frame.minX+frame.width*CGFloat(x)/8-width/2,
                                           y:frame.minY+frame.height*CGFloat(y)/6-16,width:width,height:32)
                        let b=Placement.constrain(initial,in:frame,padding:6)
                        let p=Placement.panel(nextTo:b,in:frame)
                        if !frame.contains(p) || !frame.contains(b) || p.intersects(b) || p.height<panel.contentMinSize.height || p.width<318 {
                            expect(false,"geometry "+NSStringFromRect(b)+" "+NSStringFromRect(p))
                        }
                        geometries+=1
                    }
                }
                let window = frame.insetBy(dx:45,dy:57)
                for dock:DockPoint in [.center,.init(edge:.left,distance:95),.init(edge:.right,distance:95)] {
                    let b=dock.frame(size:NSSize(width:width,height:32),in:window)
                    let p=Placement.panel(nextTo:b,in:frame,attached:window)
                    if !window.contains(p) || !window.contains(b) || p.maxY != b.minY-7 || b.maxY != window.maxY-7 {
                        expect(false,"docked geometry "+NSStringFromRect(p))
                    }
                }
            }
        }
        expect(geometries == 504,"button and panel fit 504 placements and 24 top docks across screens")
        let full=NSRect(x:0,y:0,width:2560,height:1440)
        let share=NSRect(x:2443,y:1399,width:32,height:32)
        let usable=Placement.titleArea(full,display:full,visible:NSRect(x:0,y:0,width:2560,height:1410))
        let dock=DockPoint.byShare
        let exact=dock.frame(size:Launcher.regularSize,in:usable,share:share)
        let fallback=dock.frame(size:Launcher.regularSize,in:usable)
        let dropdown=Placement.panel(nextTo:exact,in:full,attached:full,alignRight:true)
        expect(usable==full && fallback==exact && exact.maxX==2422 && exact.midY==share.midY &&
               dropdown.minX==1984 && dropdown.maxX==exact.maxX && dropdown.maxY==1393,
               "approved full screen layout, including hidden menu bar and no-permission fallback")
        if let display=NSScreen.screens.first {
            let original=button.frame
            let wanted=dock.frame(size:Launcher.regularSize,in:display.frame)
            button.fullScreenAnchor=display.frame
            button.setFrame(wanted,display:true)
            expect(button.frame==wanted,"AppKit leaves the full-screen launcher at the Share button height")
            button.fullScreenAnchor=nil
            button.setFrame(original,display:true)
        }
        let movedShare=share.offsetBy(dx:-220,dy:2)
        let next=dock.frame(size:Launcher.smallSize,in:usable,share:movedShare)
        expect(next.maxX==movedShare.minX-21 && next.midY==movedShare.midY && !next.intersects(movedShare),
               "follows real Share coordinates and never covers its button")
        let right = NSRect(x:desktop.maxX-122-Launcher.regularSize.width,y:839,width:Launcher.regularSize.width,height:32)
        let snapped = DockPoint.snap(right,to:desktop)
        expect(snapped == DockPoint(edge:.right,distance:122) &&
               snapped?.frame(size:right.size,in:leftDisplay).maxX == leftDisplay.maxX-122 &&
               snapped?.frame(size:right.size,in:upperDisplay).maxX == upperDisplay.maxX-122,
               "right-aligned button keeps its offset after moving and resizing")
        expect(DockPoint.snap(right.offsetBy(dx:desktop.midX-right.midX,dy:0),to:desktop) == .center &&
               DockPoint.snap(right.offsetBy(dx:0,dy:-70),to:desktop) == nil,
               "snap at center and detach below the toolbar")
        let upper = Placement.windowRect(NSRect(x:1320,y:-250,width:810,height:500),top:900)
        expect(upper == NSRect(x:1320,y:650,width:810,height:500) &&
               Placement.visibleTarget(upper,screens:screens)==upper &&
               Placement.visibleTarget(nil,screens:screens)==nil,"screen coordinates honor an upper display and missing windows")
        let shortWindow=NSRect(x:100,y:10,width:810,height:380)
        let top=DockPoint.center.frame(size:Launcher.regularSize,in:shortWindow)
        let below=Placement.panel(nextTo:top,in:desktop,attached:shortWindow)
        expect(shortWindow.contains(below) && below.maxY == top.minY-7,"a short Codex window still opens below its toolbar")
        for w:CGFloat in [315,355,420,500,640,780,990,1280] {
            let container=NSRect(x:42,y:30,width:w,height:520)
            let sides:[DockPoint] = [.init(edge:.left,distance:178),.center,.init(edge:.right,distance:178)]
            let x=sides.map { $0.frame(size:Launcher.regularSize,in:container).midX }
            expect(x[0]<x[1] && x[1]<x[2],"left, center and right stay ordered at \(Int(w))pt")
        }
        let tiny=NSRect(x:0,y:0,width:640,height:600)
        let center=NSRect(x:tiny.midX-Launcher.regularSize.width/2,y:284,width:Launcher.regularSize.width,height:32)
        let short=Placement.panel(nextTo:center,in:tiny)
        expect(short.height >= panel.contentMinSize.height && !short.intersects(center) && tiny.contains(short),
               "a detached button on a small display still leaves the panel reachable")
        expect(Self.shouldShow(front:"com.openai.codex",all:false,explicit:false,hidden:false) &&
               !Self.shouldShow(front:"another.app",all:false,explicit:false,hidden:false) &&
               !Self.shouldShow(front:"com.openai.codex",all:true,explicit:true,hidden:true),"Codex-only visibility and menu override")
        if let real=NSRunningApplication.runningApplications(withBundleIdentifier:CodexFrame.bundle).first,
           let window=CodexFrame.window(of:real,visibleOnly:false) {
            let point=DockPoint.byShare.frame(size:launcher.requestedSize,in:window)
            expect(window.contains(point) && abs(window.maxY-point.midY-25)<=1,
                   "Share alignment computed from live Codex window bounds")
        }
    }

    // App-local events use the test window only. They never go to the real composer.
    private func key(_ code:Int,_ type:NSEvent.EventType = .keyDown,
                     flags:NSEvent.ModifierFlags=[],repeating:Bool=false) -> NSEvent {
        NSEvent.keyEvent(with:type,location:.zero,modifierFlags:flags,
            timestamp:ProcessInfo.processInfo.systemUptime,windowNumber:panel.windowNumber,
            context:nil,characters:"",charactersIgnoringModifiers:"",isARepeat:repeating,keyCode:UInt16(code))!
    }

    private func checkLaunch() async {
        panel.appearance=NSAppearance(named:.aqua)
        button.appearance=panel.appearance
        // Render only our own test views, without reading any other app or system clipboard.
        button.orderBack(nil)
        launcher.updateCounter(nil,chatName:nil)
        expect(launcher.counterText=="Kullanım","no thread shows a neutral usage label")
        launcher.updateCounter(nil,chatName:"Sohbet")
        expect(launcher.counterText=="— token","missing usage does not display a stale measurement")
        launcher.updateCounter(sampleUsage(5000,output:nil),chatName:"Sohbet")
        expect(launcher.counterText=="— token" && launcher.toolTip?.contains("Toplam girdi · 5.000")==true,
               "missing output does not mislabel the input count as the chat total")
        launcher.updateCounter(sampleUsage(0),chatName:"Sohbet")
        expect(launcher.counterText=="0 token","a measured zero is valid")
        launcher.updateCounter(sampleUsage(999999),chatName:"Sohbet")
        await settle()
        capture(launcher,name:"large-number")
        launcher.updateCounter(sampleUsage(255_000_000,output:555_000,last:240_000),chatName:"Sohbet")
        let beforeCompaction=launcher.counterText
        launcher.updateCounter(sampleUsage(255_000_000,output:555_000,last:0),chatName:"Sohbet")
        expect(beforeCompaction=="255.555.000 token" && launcher.counterText==beforeCompaction &&
               launcher.compactText=="256M" &&
               launcher.toolTip?.contains("Son isteğin girdisi · 0")==true,
               "chat total stays above the context window when the last request resets")
        await checkCounterMotion()
        library.observe()
        await waitFor { self.library.loaded || self.library.error != nil }
        expect(!panel.isVisible && library.observing && launcher.counterText=="101.163 token",
               "closed launcher displays cumulative input plus output for the selected chat")
        expect(launcher.compactText=="101K" && launcher.toolTip?.contains("Son isteğin girdisi · 8.420")==true &&
               launcher.toolTip?.contains("Sohbet toplamı · 101.163 token")==true &&
               launcher.toolTip?.contains("Toplam girdi · 101.040")==true &&
               launcher.toolTip?.contains("Toplam çıktı · 123")==true,
               "hover separates the chat total, input, output and most recent request")
        await settle()
        let guide=screen!.visibleFrame
        expect(abs(guide.maxX-button.frame.maxX-138)<=1 && abs(guide.maxY-button.frame.midY-25)<=1 &&
               button.frame.size == launcher.requestedSize,"default launcher sits beside Share")
        expect((library.weekly?.chatPercent ?? 0)>0 && launcher.weekly==library.weekly &&
               launcher.toolTip?.contains("Bu sohbetin haftalık kotadaki tahmini payı · ≈%")==true,
               "launcher identifies the current chat's estimated weekly share")
        capture(launcher,name:"launcher")
        await checkRelocation()
        let start=CACurrentMediaTime()
        expect(launcher.accessibilityPerformPress(),"floating button action")
        panel.contentView?.layoutSubtreeIfNeeded()
        CATransaction.flush()
        print("First open through layout and commit (ms):",Int((CACurrentMediaTime()-start)*1000))
        expect(panel.isVisible && launcher.opened,"menu accepts clicks before its entrance ends")
        await waitFor { self.library.loaded || self.library.error != nil }
        await settle()
        expect(panel.isVisible && library.screen == .usage && library.overview == .credits &&
               library.usage?.last.input==8420,"one click opens Credits for the active chat")
        expect(abs(panel.frame.maxX-button.frame.maxX)<=1 && abs(panel.frame.maxY-button.frame.minY+7)<=1,
               "dropdown follows the top launcher")
        expect(panel.frame.size==NSSize(width:392,height:400),"overview fits the compact panel")
        capture(launcher,name:"launcher-open")
        await waitFor { !self.library.loadingBreakdown && !self.library.loadingSources }
        await settle()
        expect(library.breakdown?.turns.count==3 && library.breakdown?.unmapped==0,
               "the default usage view reconciles every synthetic input")
        if let data=library.breakdown, let usage=library.usage {
            let steps=data.rows(measure:.all,total:usage.total.input,byTurn:false,open:[])
            let first=steps.first!.id
            let children=data.rows(measure:.all,total:usage.total.input,byTurn:false,open:[first])
            let both=data.rows(measure:.all,total:usage.total.input,byTurn:false,open:[first,children[1].id])
            expect(steps.reduce(0){$0+$1.amount}==usage.total.input &&
                children.filter{$0.depth==1}.reduce(0){$0+$1.amount}==steps.first!.amount &&
                both.contains{$0.call != nil},"activity, turn and request branches reconcile")
            let cold=usage.total.input-usage.total.cached!
            let rows=data.rows(measure:.fresh,total:cold,byTurn:true,open:[])
            expect(rows.count==3 && rows.reduce(0){$0+$1.amount}==cold,"uncached input can be compared by turn")
        }
        expect(library.sources==nil && !library.loadingSources,"input and credits skip the command output scan")
        library.openAdvanced()
        library.tab = .files
        await waitFor { !self.library.loadingSources }
        expect(library.sources?.files.count==3,"three distinct files observed")
        if let report=library.sources {
            let lib=report.files.first{$0.title=="Library.swift"}
            let app=report.files.first{$0.title=="App.swift"}
            expect(lib?.count==2 && lib?.shared==0 && lib?.tokens==report.outputs.first{$0.title=="sed"}?.tokens,
                   "multiple reads of a single file sum their recorded outputs")
            expect(app?.count==2 && app?.shared==1 && report.files.reduce(0){$0+$1.shared}==2,
                   "two shared reads remain visible without duplicating tokens")
            let theme=report.files.first{$0.title=="Theme.swift"}
            expect(theme?.count==3 && theme?.entries.count==2 && theme?.tokens==theme?.entries.last?.tokens,
                   "a repeated operand counts two reads and one output")
            let commands=report.commands.flatMap(\.entries)
            let outputs=report.outputs.flatMap(\.entries)
            expect(commands.count==6 && outputs.count==6 && commands.allSatisfy{$0.tokens==$0.run.commandTokens}
                && outputs.allSatisfy{$0.tokens==$0.run.outputTokens},"each run has separate command and output tokens")
            let assigned=report.files.compactMap(\.tokens).reduce(0,+)
            expect(assigned==outputs.filter{$0.run.attributed}.compactMap(\.tokens).reduce(0,+),
                   "file totals include attributable outputs exactly once")
        }
        expect(library.credits?.total==5.1329 && library.credits?.uncached==4.21 &&
               library.credits?.cached==0.7999 && library.credits?.output==0.123,
               "credit estimate splits actual chat tokens into three non-overlapping costs")
        expect(library.credits?.apiUSD==0.205316 && apiPriceLabel(library.credits?.apiUSD)=="≈ $0.21",
               "Credits shows the same chat’s estimated standard API cost in dollars")
        expect(apiPriceLabel(nil)=="—" && apiPriceLabel(0)=="≈ $0.00" && apiPriceLabel(0.000001)=="<$0.0001",
               "missing, zero, and sub-cent estimates stay distinct")
        expect(handleMenuKey(key(kVK_RightArrow)) && library.tab == .commands,"arrows switch Advanced tabs")
        expect(handleMenuKey(key(kVK_Escape)) && library.overview == .credits && library.screen == .usage &&
               library.sources==nil,"Escape leaves Advanced and releases file details")
        await settle()
        checkMenuSurface(dark:false)
        capture(panel.contentView!,name:"credits")
        expect(handleMenuKey(key(kVK_RightArrow)) && library.overview == .compare,"Right opens Compare")
        expect(!handleMenuKey(key(kVK_LeftArrow,flags:.command)) && library.overview == .compare,
               "modified keys stay in the responder chain")
        expect(handleMenuKey(key(kVK_LeftArrow)) && library.overview == .credits,"Left returns to Credits")
        await settle()
        // Synthetic mouse events stay inside this fixture window. Never move
        // the system pointer or send a click to the real Codex application.
        // Restore the non-key test window before running unrelated focus tests.
        panel.delegate=nil
        func clickDetail(_ x:CGFloat,_ y:CGFloat) async {
            let point=NSPoint(x:x,y:panel.contentView!.bounds.height-y)
            for kind in [NSEvent.EventType.leftMouseDown,.leftMouseUp] {
                let event=NSEvent.mouseEvent(with:kind,location:point,modifierFlags:[],
                    timestamp:ProcessInfo.processInfo.systemUptime,windowNumber:panel.windowNumber,
                    context:nil,eventNumber:1,clickCount:1,pressure:1)!
                panel.sendEvent(event)
            }
            await settle()
        }
        expect(UsageChat.isComposer(role:"AXTextArea",classes:["ProseMirror"],parent:["ComposerLayoutBody-id"]) &&
               !UsageChat.isComposer(role:"AXTextArea",classes:["ProseMirror"],parent:["browser"]) &&
               !UsageChat.isComposer(role:"AXSearchField",classes:["ProseMirror"],parent:["ComposerLayoutBody"]),
               "only the real Codex chat editor is eligible")
        expect(UsageChat.isSend("Send") && UsageChat.isSend("Gönder") && !UsageChat.isSend("Stop") &&
               !UsageChat.isSend("Queue") && !UsageChat.isSend("Send and delete"),
               "send targets are exact and never include the busy controls")
        expect(UsageChat.matches("\n","") && UsageChat.matches("","") && !UsageChat.matches(" ","") &&
               UsageChat.matches("Question\n","Question") && !UsageChat.matches("My draft Question","Question"),
               "protect existing drafts and reject incomplete or mixed text")
        var attempts=0
        library.sendQuestion={ id,question in
            attempts+=1
            self.expect(id==self.library.chat?.id && question.contains("101040") && question.contains("79990") &&
                        question.contains("Dosya okumaları") && !question.contains(".swift") && !question.contains("Optimize"),
                        "button uses only aggregate counts for the current chat")
            throw UsageChatIssue.draft
        }
        await clickDetail(120,324)
        capture(panel.contentView!,name:"rates")
        await clickDetail(120,324)
        await clickDetail(286,96)
        expect(library.screen == .usage && library.overview == .compare && attempts==0 && panel.isVisible,
               "Compare opens without sending a question")
        let report=library.weekly?.comparison
        expect(report?.model=="GPT-6.3 Astra" && report?.rows.count==4 &&
               report?.rows.filter({$0.current}).count==1 && report?.rows.last?.plan=="Pro 500" &&
               report?.rows.last?.percent==library.weekly?.chatPercent && (report?.rows.first?.percent ?? 0)>100,
               "Compare uses this chat’s weekly share for the detected plan")
        expect(PlanComparison.label(0.001)=="<0.01%" && PlanComparison.label(136.47)=="136.47%",
               "small shares stay visible and over-limit shares are not clipped")
        capture(panel.contentView!,name:"compare")
        await clickDetail(318,143)
        capture(panel.contentView!,name:"compare-info")
        await clickDetail(74,370)
        expect(library.screen == .advanced && library.tab == .input &&
               panel.frame.size==NSSize(width:438,height:574),"Advanced opens the larger input view")
        expect(!library.loadingSources && library.sources==nil,"Advanced starts without loading command outputs")
        expect(handleMenuKey(key(kVK_LeftArrow)) && library.tab == .outputs,"Left wraps within Advanced")
        expect(handleMenuKey(key(kVK_RightArrow)) && library.tab == .input,"Right wraps within Advanced")
        await clickDetail(25,22)
        expect(library.screen == .usage && library.overview == .compare && attempts==0 &&
               panel.frame.size==NSSize(width:392,height:400),"back from Advanced keeps Compare selected")
        await clickDetail(110,96)
        expect(library.overview == .credits && attempts==0,"Credits tab does not send a question")
        await clickDetail(302,370)
        expect(panel.isVisible && attempts==1 && library.askIssue == .draft && !library.asking,
               "Explain usage handles a protected draft inline")
        capture(panel.contentView!,name:"explain-draft")
        library.sendQuestion={ _,_ in
            attempts+=1
            try await Task.sleep(for:.milliseconds(90))
        }
        library.askForExplanation()
        library.askForExplanation()
        await waitFor { !self.library.asking }
        expect(attempts==2 && !panel.isVisible && library.question==nil,"rapid clicks submit once and close on success")
        _=launcher.accessibilityPerformPress()
        await waitFor { self.library.question != nil }
        library.askForExplanation()
        close()
        await settle()
        expect(attempts==2 && library.askIssue==nil,"dismissal cancels before an outgoing action")
        _=launcher.accessibilityPerformPress()
        await waitFor { self.library.question != nil }
        library.sendQuestion=nil
        await settle()
        await clickDetail(74,370)
        await clickDetail(166,65)
        await waitFor { !self.library.loadingSources }
        await settle()
        expect(library.tab == .files,"files tab opens")
        capture(panel.contentView!,name:"source-files")
        await clickDetail(72,279)
        capture(panel.contentView!,name:"source-expanded")
        await clickDetail(269,65)
        expect(library.tab == .commands,"commands tab opens")
        await clickDetail(71,318)
        capture(panel.contentView!,name:"source-commands")
        await clickDetail(384,65)
        expect(library.tab == .outputs,"outputs tab opens")
        await clickDetail(72,279)
        capture(panel.contentView!,name:"source-outputs")
        await clickDetail(53,65)
        expect(library.tab == .input,"input tab opens")
        capture(panel.contentView!,name:"weekly-light")
        await clickDetail(72,356)
        await clickDetail(74,405)
        capture(panel.contentView!,name:"input-expanded")
        await clickDetail(178,183)
        await clickDetail(111,275)
        capture(panel.contentView!,name:"input-turns")
        await clickDetail(25,22)
        expect(library.screen == .usage && library.overview == .credits,"back from Advanced returns to Credits")
        await clickDetail(92,25)
        if panel.isKeyWindow {
            panel.orderOut(nil)
            panel.orderFrontRegardless()
        }
        panel.delegate=self
        expect(library.screen == .chats && library.sources==nil,"chat title opens picker and releases the usage data")
        expect(handleMenuKey(key(kVK_Escape)) && library.screen == .usage && panel.isVisible,
               "escape returns from the chat picker")
        expect(handleMenuKey(key(kVK_Escape)) && !panel.isVisible,"escape closes usage")
        expect(library.credits==nil,"credit estimate is released with usage details")
        expect(library.sources==nil && !library.loadingSources,"closing usage releases source data")
        expect(library.breakdown==nil && !library.loadingBreakdown,"closing input details discards the turn data")
        await settle()
    }

    private func checkTheme() async {
        let home=URL(fileURLWithPath:ProcessInfo.processInfo.environment["CODEX_HOME"]!)
        guard home.lastPathComponent.hasPrefix("toolbox-mac-check-") else {fatalError("test profile required")}
        let file=home.appendingPathComponent("config.toml")
        let light="[desktop]\nappearanceTheme = \"light\"\n[desktop.appearanceLightChromeTheme]\nink = \"#37352f\"\nsurface = \"#ffffff\"\naccent = \"#3183d8\""
        try! light.write(to:file,atomically:true,encoding:.utf8)
        library.refresh()
        await waitFor { self.library.chrome.mode=="light" }
        let chrome=launcher.chrome
        expect(chrome.light.ink=="#37352f" && chrome.light.surface=="#ffffff" &&
               chrome.light.accent=="#3183d8" && chrome.scale==1,
               "Codex UI colors and 110% zoom from an isolated desktop profile")
        try! "[desktop]\nappearanceTheme = \"dark\"".write(to:file,atomically:true,encoding:.utf8)
        library.refresh()
        await waitFor { self.library.chrome.mode=="dark" }
        expect(launcher.chrome.mode=="dark","theme changes reach the same running launcher")
    }

    private func checkRefresh() async {
        let sample=URL(fileURLWithPath:ProcessInfo.processInfo.environment["TOOLBOX_TEST_ROLLOUT"]!)
        let handle=try! FileHandle(forWritingTo:sample)
        try! handle.seekToEnd()
        try! handle.write(contentsOf:Data(ProcessInfo.processInfo.environment["TOOLBOX_TEST_COMPACT"]!.utf8))
        library.refresh()
        await waitFor {self.library.usage?.last.input==0}
        expect(library.usage?.last.input==0 && library.usage?.chatTotal==101163 &&
               launcher.counterText=="101.163 token" && launcher.compactText=="101K",
               "compaction resets only the last request without counting a repeated snapshot twice")
        try! handle.write(contentsOf:Data(ProcessInfo.processInfo.environment["TOOLBOX_TEST_NEXT"]!.utf8))
        try! handle.close()
        await waitFor { self.launcher.counterText=="148.263 token" }
        expect(!panel.isVisible && launcher.counterText=="148.263 token" && library.usage?.total.input==148140,
               "timer refreshes a new usage event even while collapsed")
    }

    private func checkAutoFollow() async {
        let home=URL(fileURLWithPath:ProcessInfo.processInfo.environment["CODEX_HOME"]!)
        guard home.lastPathComponent.hasPrefix("toolbox-mac-check-") else { fatalError("test profile required") }
        let state=home.appendingPathComponent(".codex-global-state.sqlite")
        let initial=try! Data(contentsOf:state)
        let other=try! Data(contentsOf:home.appendingPathComponent("other.sqlite"))
        let empty=try! Data(contentsOf:home.appendingPathComponent("new.sqlite"))
        let original=library.chat?.id
        let firstShare=library.weekly?.chatPercent
        expect(library.followsCodex && original != nil,"default mode follows the desktop's own route")
        close()
        // Time a route change from publication of the new local state to the
        // launcher's value, including the pipe and lookup, without touching Codex.
        var elapsed=[Int]()
        for (i,delay) in [75,420,185,535,110,280,465,320].enumerated() {
            try? await Task.sleep(nanoseconds:UInt64(delay)*1_000_000)
            let toOther = i.isMultiple(of:2)
            let expected = toOther ? "12.243 token" : "148.263 token"
            try! (toOther ? other : initial).write(to:state,options:.atomic)
            let start=ProcessInfo.processInfo.systemUptime
            while launcher.counterText != expected && ProcessInfo.processInfo.systemUptime-start<1.5 {
                try? await Task.sleep(nanoseconds:2_000_000)
            }
            elapsed.append(Int((ProcessInfo.processInfo.systemUptime-start)*1000))
            if launcher.counterText != expected {expect(false,"route did not settle")}
        }
        print("Route to counter (ms):",elapsed)
        expect(elapsed.filter{$0<150}.count>=6,"file changes reach the counter ahead of the fallback timer")
        try! other.write(to:state,options:.atomic)
        try! empty.write(to:state,options:.atomic)
        try! initial.write(to:state,options:.atomic)
        await settle()
        expect(launcher.counterText=="148.263 token" && library.chat?.id==original && !library.readingCounter,
               "back-to-back route changes settle on the last published chat")
        // Also exercise the normal SQLite commit path, without replacing the file.
        var database:OpaquePointer?
        guard sqlite3_open_v2(state.path,&database,SQLITE_OPEN_READWRITE,nil)==SQLITE_OK else {
            fatalError("cannot open fixture")
        }
        // The live reader can briefly hold this fixture during a counter refresh.
        sqlite3_busy_timeout(database,500)
        let update="UPDATE settings SET value='\"/local/01a12345-6789-7abc-9abc-222222222222\"' WHERE key='desktop-last-route-v1'"
        let result=sqlite3_exec(database,update,nil,nil,nil)
        sqlite3_close(database)
        expect(result==SQLITE_OK,"publish an in-place SQLite route update (result \(result))")
        let committed=ProcessInfo.processInfo.systemUptime
        await waitFor { self.launcher.counterText=="12.243 token" }
        print("In-place route to counter (ms, 50 ms sampling):",Int((ProcessInfo.processInfo.systemUptime-committed)*1000))
        expect(!panel.isVisible && library.chat?.id != original && library.usage?.last.input==1010,
               "closed launcher follows a chat switch with no message and no manual choice")
        expect(firstShare != nil && launcher.weekly?.chatPercent != firstShare &&
               library.weekly != nil && launcher.weekly==library.weekly,
               "switching chats replaces the weekly share along with the token count")
        _ = launcher.accessibilityPerformPress()
        await waitFor { self.library.credits?.total==0.1809875 }
        expect(panel.isVisible && library.credits?.total==0.1809875,"opened details follow the new chat")
        library.overview = .compare
        expect(library.weekly?.comparison?.model=="GPT-6.2 Sol","Compare opens on the active chat’s model")
        try! empty.write(to:state,options:.atomic)
        await waitFor { self.library.chat == nil }
        expect(library.usage == nil && launcher.counterText=="Kullanım" && launcher.weekly==nil,
               "new chat without a known owner clears the former token count and quota")
        expect(library.credits==nil && library.sources==nil && library.breakdown==nil,
               "empty route clears earlier chat details")
        try! initial.write(to:state,options:.atomic)
        await waitFor { self.launcher.counterText=="148.263 token" }
        expect(library.screen == .usage && library.overview == .compare && library.weekly?.comparison?.model=="GPT-6.3 Astra",
               "Compare follows a change of chat and model")
        library.overview = .credits
        await settle()
        expect(library.chat?.id == original && library.screen == .usage && panel.isVisible,
               "switching back keeps usage open for the selected chat")
    }

    private func checkDragging() async {
        // Presets use followWindow's fallback display, which can differ from
        // the former launcher display when the main window changes monitors.
        let guide=(NSScreen.main ?? screen!).visibleFrame
        moveLeft()
        expect(abs(button.frame.minX-guide.minX-178)<=1 && !button.frame.intersects(panel.frame),"upper left preset")
        moveRight()
        expect(abs(button.frame.maxX-guide.maxX+178)<=1 && !button.frame.intersects(panel.frame),"upper right preset")
        let first = button.frame
        move(NSPoint(x:guide.minX+14,y:guide.midY),save:true)
        expect(docking==nil && !first.intersects(button.frame) && !button.frame.intersects(panel.frame),"drag from right to left and detach")
        launcher.move(NSPoint(x:guide.midX-launcher.requestedSize.width/2,y:guide.maxY-48),false)
        expect(docking == nil && abs(guide.midX-button.frame.midX)<=1 && abs(guide.maxY-button.frame.maxY-7)<=1,
               "preview snaps to center before release without saving")
        launcher.move(NSPoint(x:guide.midX-launcher.requestedSize.width/2,y:guide.maxY-120),false)
        expect(abs(guide.maxY-button.frame.minY-120)<=1,"drag back down to cancel the preview")
        launcher.move(NSPoint(x:guide.midX-launcher.requestedSize.width/2,y:guide.maxY-48),false)
        launcher.move(button.frame.origin,true)
        expect(docking == .center && abs(guide.midX-button.frame.midX)<=1,"release near title bar restores the center dock")
        toggleCompact()
        expect(launcher.compact && button.frame.width==34 && abs(guide.midX-button.frame.midX)<=1 &&
               abs(panel.frame.midX-button.frame.midX)<=1,"compact mode keeps the dropdown centered")
        toggleCompact()
        panel.setContentSize(NSSize(width:318,height:270))
        await settle()
        capture(panel.contentView!,name:"short")
        positionPanel()
    }

    private func checkChats() async {
        library.openChats()
        await waitFor { self.library.chats.count==2 }
        expect(library.chats.count==2,"show only user chats")
        await settle()
        capture(panel.contentView!,name:"chats")
        guard let other=library.chats.first(where:{$0.id != library.chat?.id}) else {exit(2)}
        library.choose(other)
        await waitFor { self.library.usage?.last.input==1010 }
        expect(library.usage?.last.input==1010 && launcher.counterText=="12.243 token","switch token counts on both surfaces")
        expect(!library.followsCodex && library.fixedThread==other.id,"optional pin is explicit")
        library.followCodex()
        await waitFor { self.library.usage?.last.input==12345 }
        expect(library.followsCodex && launcher.counterText=="148.263 token","resume automatic following from chat settings")
        library.choose(other)
        await waitFor { self.library.usage?.last.input==1010 }
        panel.appearance=NSAppearance(named:.darkAqua)
        button.appearance=panel.appearance
        await waitFor { !self.library.loadingBreakdown && !self.library.loadingSources }
        await settle()
        var redirected=false
        library.sendQuestion={ _,_ in redirected=true }
        library.askForExplanation()
        await waitFor { !self.library.asking }
        expect(!redirected && library.askIssue == .wrongChat && panel.isVisible,
               "a pinned chat cannot send to a different active conversation")
        library.sendQuestion=nil
        library.openChats()
        library.openUsage()
        await waitFor { !self.library.loadingBreakdown }
        expect(library.breakdown?.turns.first?.calls.first?.input==505,"pinned input breakdown belongs to the selected chat")
        library.openAdvanced()
        library.tab = .files
        await waitFor { !self.library.loadingSources }
        expect(library.sources?.files.contains{$0.title=="Launcher.swift"}==true &&
               library.sources?.files.contains{$0.title=="Library.swift"}==false,"pinned file totals follow only the selected chat")
        expect(library.credits?.models==["gpt-6.2-sol"] && library.credits?.total==0.1809875,
               "pinned credit estimate uses the selected chat’s own model and totals")
        expect(library.credits?.apiUSD==0.0072395 && apiPriceLabel(library.credits?.apiUSD)=="≈ $0.0072",
               "the pinned model’s API cost replaces the previous chat without rounding down to zero")
        await settle()
        checkMenuSurface(dark:true)
        capture(panel.contentView!,name:"usage")
        library.back()
        expect(library.screen == .usage && library.sources==nil,"back leaves Advanced and releases the report")
        library.overview = .compare
        expect(handleMenuKey(key(kVK_Escape)) && !panel.isVisible,"Escape closes the Compare tab")
        await settle()
        _ = launcher.accessibilityPerformPress()
        expect(library.screen == .usage && library.overview == .credits,"reopens directly on Credits")
        capture(launcher,name:"launcher-dark")
        toggleCompact()
        await settle()
        capture(panel.contentView!,name:"dark")
        library.overview = .compare
        await settle()
        expect(library.weekly?.comparison?.model=="GPT-6.2 Sol","Compare follows the pinned chat’s model")
        capture(panel.contentView!,name:"compare-dark")
        library.overview = .credits
        await settle()
        expect(library.screen == .usage && library.sources==nil,"hidden commands stay unloaded")
        capture(launcher,name:"compact")
        expect(launcher.iconOnly && launcher.digits.isHidden && library.weekly != nil &&
               launcher.toolTip?.contains(library.weekly?.summary ?? "")==true,
               "compact mode keeps the pinned chat's weekly estimate in the tooltip")
        panel.setContentSize(NSSize(width:318,height:390))
        await settle()
        capture(panel.contentView!,name:"short-dark")
        panel.setContentSize(NSSize(width:318,height:260))
        await settle()
        capture(panel.contentView!,name:"tiny")
        toggleCompact()
        positionPanel()
    }

    private func checkReopen() async {
        _ = launcher.accessibilityPerformPress()
        expect(!panel.isVisible,"repeated click closes the panel")
        _ = launcher.accessibilityPerformPress()
        await settle()
        expect(panel.isVisible && library.usage?.last.input==1010,"reopen and keep the chosen chat")
        // Time both operations from the same action. Window visibility and a
        // submitted layer transaction do not measure the physical display.
        func elapsed(_ start:CFTimeInterval)->Double {
            ((CACurrentMediaTime()-start)*10000).rounded()/10
        }
        var opens=[Double](), settles=[Double](), closes=[Double]()
        for _ in 0..<9 {
            let closing=CACurrentMediaTime()
            _ = launcher.accessibilityPerformPress()
            CATransaction.flush()
            closes.append(elapsed(closing))
            guard !panel.isVisible else {expect(false,"close hides the window");return}
            try? await Task.sleep(for:.milliseconds(60))
            let start=CACurrentMediaTime()
            _ = launcher.accessibilityPerformPress()
            panel.contentView?.layoutSubtreeIfNeeded()
            CATransaction.flush()
            opens.append(elapsed(start))
            // A completed CA animation can remain attached until the next
            // render commit. Time opacity on the presentation layer instead.
            var samples=[String]()
            var started=false
            while elapsed(start)<300 {
                if let layer=panel.contentView?.layer?.presentation() {
                    let opacity=layer.opacity
                    let sample=String(format:"%.1f/%.3f",elapsed(start),opacity)
                    if samples.last?.split(separator:"/").last != sample.split(separator:"/").last {
                        samples.append(sample)
                    }
                    if opacity<0.99 {started=true}
                    if started && opacity>=0.995 {break}
                }
                try? await Task.sleep(for:.milliseconds(2))
            }
            if started { settles.append(elapsed(start)) }
            if opens.count==1 || opens.count==9 {print("Menu presentation time/opacity:",samples)}
            try? await Task.sleep(for:.milliseconds(135))
            CATransaction.flush()
        }
        print("Reopen through layout and commit (ms):",opens)
        print("Reopen to 99.5% opacity (ms):",settles)
        print("Close through order-out and commit (ms):",closes)
        expect(panel.isVisible && panel.contentView?.layer?.opacity==1,
               "repeated opens leave the menu fully visible")
        dismissForOutsideClick()
        expect(!panel.isVisible && library.credits==nil && library.sources==nil,"outside click releases usage")
        shortcutPressed(front:"another.app")
        expect(!panel.isVisible,"shortcut belongs to Codex")
        shortcutPressed(front:CodexFrame.bundle)
        expect(panel.isVisible && library.screen == .usage,"shortcut opens the same usage view")
        shortcutPressed(front:CodexFrame.bundle)
        expect(!panel.isVisible,"shortcut toggles the panel closed")
        chatSettings()
        expect(panel.isVisible && library.screen == .chats,"open chat picker directly from the menu")
        library.choose(Chat(id:"01a12345-6789-7abc-9abc-999999999999",name:"Kayıt bulunamadı",updated:0))
        expect(library.usage==nil && library.weekly==nil,"changing thread clears the previous count immediately")
        await waitFor { self.library.chat == nil }
        expect(library.usage==nil && launcher.counterText=="Kullanım","unknown thread cannot fall back to another chat")
        close()
        library.pause()
        expect(!library.observing,"stop polling when the launcher is hidden")
    }

    func smoke() {
        Task { @MainActor in
            checkShortcutRegistration()
            await checkLayout()
            await checkLaunch()
            await checkRefresh()
            await checkTheme()
            await checkAutoFollow()
            await checkDragging()
            await checkChats()
            await checkReopen()
            library.shutdown()
            print("PASS  Native checks completed")
            NSApp.terminate(nil)
        }
    }
}
#endif
