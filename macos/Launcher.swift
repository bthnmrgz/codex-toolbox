import AppKit
import SwiftUI

// The horizontal offset is relative to the nearest reliable part of the title bar.
// A wide window moving to a laptop display should keep a right-hand shortcut near the right.
struct DockPoint: Equatable, Codable {
    enum Edge: String, Codable { case left, middle, right, share }
    let edge: Edge
    let distance: CGFloat

    static let byShare=DockPoint(edge:.share,distance:138)
    static let center = DockPoint(edge:.middle,distance:0)
    static func snap(_ button: NSRect, to target: NSRect) -> DockPoint? {
        guard abs(target.maxY - button.maxY) <= 46,
              target.minX...target.maxX ~= button.midX else { return nil }
        if abs(button.midX - target.midX) < 22 { return .center }
        if button.midX < target.midX - target.width/4 {
            return DockPoint(edge:.left,distance:button.minX-target.minX)
        }
        if button.midX > target.midX + target.width/4 {
            return DockPoint(edge:.right,distance:target.maxX-button.maxX)
        }
        return DockPoint(edge:.middle,distance:button.midX-target.midX)
    }
    func frame(size:NSSize, in target:NSRect, share:NSRect?=nil, scale:CGFloat=1) -> NSRect {
        let x:CGFloat
        let inset = min(distance,max(0,(target.width-size.width)/2-52))
        switch edge {
        case .share:
            // 2560×1440 reference: Share occupies x=2443...2475, center y=25.
            let trailing=(share?.minX ?? target.maxX-117*scale)-21*scale
            let y=share?.midY ?? target.maxY-25*scale
            return Placement.constrain(NSRect(x:trailing-size.width,y:y-size.height/2,
                                              width:size.width,height:size.height),in:target,padding:4)
        case .left: x = target.minX + inset
        case .middle: x = target.midX - size.width/2 + distance
        case .right: x = target.maxX - size.width - inset
        }
        // Leave the window controls and the two outside corners free.
        let margin:CGFloat = min(84,max(10,(target.width-size.width)/2-10))
        let x0 = min(max(target.minX + margin,x),target.maxX - margin - size.width)
        return Placement.constrain(NSRect(x:x0,y:target.maxY-size.height-7,width:size.width,height:size.height),
                                   in:target,padding:6)
    }
}

enum Placement {
    static let padding: CGFloat = 10
    static let gap: CGFloat = 7
    static func constrain(_ frame:NSRect, in screen:NSRect,padding:CGFloat = padding) -> NSRect {
        let safe = screen.insetBy(dx:padding,dy:padding)
        let width = min(frame.width, safe.width)
        let height = min(frame.height,safe.height)
        return NSRect(x:min(max(frame.minX,safe.minX),safe.maxX-width).rounded(),
                      y:min(max(frame.minY,safe.minY),safe.maxY-height).rounded(),
                      width:width,height:height)
    }
    static func panel(nextTo b:NSRect, in screen:NSRect, attached: NSRect? = nil,
                      idealHeight:CGFloat=574,alignRight:Bool=false,idealWidth:CGFloat=438) -> NSRect {
        // Prefer a dropdown within the selected Codex window. When the window is
        // very small, the overlay may use the surrounding display instead.
        let target = attached?.intersection(screen) ?? screen
        let minimum = min(idealHeight,attached == nil ? 390 : 310)
        let prefer = target.width >= 384 && b.minY-target.minY >= minimum+padding+gap ? target : screen
        let safe = prefer.insetBy(dx:padding,dy:padding)
        let width = min(idealWidth,safe.width)
        let below = b.minY-gap-safe.minY
        let above = safe.maxY-b.maxY-gap
        let proposedX:CGFloat
        if alignRight { proposedX=b.maxX-width }
        else if b.midX < prefer.minX + width/2 + padding { proposedX=b.minX }
        else if b.midX > prefer.maxX - width/2 - padding { proposedX=b.maxX-width }
        else { proposedX=b.midX-width/2 }
        let x = min(max(proposedX,safe.minX),safe.maxX-width)
        if below >= minimum || above >= minimum {
            let down = below >= minimum
            let height = min(idealHeight,down ? below : above)
            let y = down ? b.minY-gap-height : b.maxY+gap
            return NSRect(x:x,y:y,width:width,height:height).integral
        }
        // A detached button near the middle of a short screen can open sideways.
        let left = b.minX-gap-safe.minX, right = safe.maxX-b.maxX-gap
        if max(left,right) >= 318 {
            let onLeft = left >= right
            let w = min(width,max(left,right))
            return constrain(NSRect(x:onLeft ? b.minX-gap-w : b.maxX+gap,y:b.midY-idealHeight/2,
                                    width:w,height:idealHeight),in:prefer)
        }
        let down = below >= above
        let height = min(idealHeight,max(0,down ? below : above))
        return NSRect(x:x,y:down ? b.minY-gap-height : b.maxY+gap,width:width,height:height).integral
    }

    // Core Graphics uses a downward Y axis starting at the primary display's top.
    static func windowRect(_ quartz:NSRect,top:CGFloat) -> NSRect {
        NSRect(x:quartz.minX,y:top-quartz.maxY,width:quartz.width,height:quartz.height)
    }
    // In full screen the menu bar can auto-hide. visibleFrame can still
    // reserve its height even though Codex draws at the top of the display.
    static func titleArea(_ window:NSRect,display:NSRect,visible:NSRect) -> NSRect {
        if window.contains(display) { return display }
        return visible
    }
    static func visibleTarget(_ window:NSRect?, screens:[NSRect]) -> NSRect? {
        guard let window else {return nil}
        let pieces = screens.map { $0.intersection(window) }.filter { !$0.isNull && $0.width >= 310 && $0.height >= 150 }
        return pieces.max { $0.width*$0.height < $1.width*$1.height }
    }
}

// No screen image, window title, document contents or accessibility access.
@MainActor enum CodexFrame {
    static let bundle = AutoStart.codexID
    static func current() -> NSRect? {
        guard let active=NSWorkspace.shared.frontmostApplication, active.bundleIdentifier==bundle else {return nil}
        return window(of:active)
    }
    static func window(of active:NSRunningApplication,visibleOnly:Bool=true) -> NSRect? {
        let options:CGWindowListOption = visibleOnly ? [.optionOnScreenOnly,.excludeDesktopElements] : [.optionAll,.excludeDesktopElements]
        guard active.bundleIdentifier==bundle,let primary=NSScreen.screens.first,
              let windows=CGWindowListCopyWindowInfo(options, kCGNullWindowID) as? [[String:Any]] else {return nil}
        for record in windows {
            guard (record[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value == active.processIdentifier,
                  (record[kCGWindowLayer as String] as? NSNumber)?.intValue == 0,
                  let bounds=record[kCGWindowBounds as String] as? [String:Any],
                  let rect=CGRect(dictionaryRepresentation:bounds as CFDictionary),
                  rect.width >= 350,rect.height >= 220 else {continue}
            let frame=Placement.windowRect(rect,top:primary.frame.maxY)
            let workAreas=NSScreen.screens.map { Placement.titleArea(frame,display:$0.frame,visible:$0.visibleFrame) }
            if let target=Placement.visibleTarget(frame,screens:workAreas) { return target }
        }
        return nil
    }
}

final class Palette: NSPanel {
    let acceptsKeys: Bool
    // AppKit normally pushes even a borderless panel down to visibleFrame.
    // Only the launcher anchored to a full-screen Codex window can occupy
    // the strip left by the auto-hidden menu bar.
    var fullScreenAnchor:NSRect?
    override func constrainFrameRect(_ frameRect:NSRect,to screen:NSScreen?) -> NSRect {
        if !acceptsKeys,let anchor=fullScreenAnchor,anchor.contains(frameRect),
           screen == nil || screen?.frame == anchor {return frameRect}
        return super.constrainFrameRect(frameRect,to:screen)
    }
    init(key:Bool) {
        acceptsKeys = key
        super.init(contentRect:NSRect(x:0,y:0,width:64,height:48),
                   styleMask:[.nonactivatingPanel,.borderless],backing:.buffered,defer:false)
        isFloatingPanel = true
        isReleasedWhenClosed = false
        isOpaque = false
        backgroundColor = .clear
        level = .floating
        hidesOnDeactivate = false
        collectionBehavior = [.canJoinAllSpaces,.fullScreenAuxiliary,.ignoresCycle,.stationary]
        animationBehavior = .none
        // Keep the menu and counter free of WindowServer's dark outer halo.
        hasShadow = false
        isExcludedFromWindowsMenu = true
        isRestorable = false
        title = key ? "Codex Toolbox" : "Codex Toolbox düğmesi"
    }
    override var canBecomeKey: Bool { acceptsKeys }
    override var canBecomeMain: Bool { false }
}

// Only the digits move. An interrupted transition never leaves a snapshot of
// the previous chat, and the library stays a single clickable AX button.
final class CounterDigits: NSView {
    var label=NSAttributedString() { didSet { needsDisplay=true } }
    override func hitTest(_ point:NSPoint) -> NSView? { nil }
    override func draw(_ dirtyRect:NSRect) {
        let size=label.size()
        label.draw(at:NSPoint(x:0,y:round(bounds.midY-size.height/2)))
    }
    func transition(reading:Bool,reduceMotion:Bool) {
        guard let layer else {return}
        layer.removeAnimation(forKey:"counter")
        guard !isHidden, window?.isVisible == true else {return}
        let fade=CABasicAnimation(keyPath:"opacity")
        fade.fromValue=reduceMotion ? 0.7:(reading ? 0.32:0.48)
        fade.toValue=1
        if reading {
            guard !reduceMotion else {return}
            fade.duration=0.48
            fade.autoreverses=true
            fade.repeatCount = .infinity
            layer.add(fade,forKey:"counter")
            return
        }
        let arrival=CAAnimationGroup()
        arrival.duration=reduceMotion ? 0.13:0.245
        arrival.timingFunction=CAMediaTimingFunction(controlPoints:0.28,0.14,0.24,1)
        fade.duration=arrival.duration
        arrival.animations=[fade]
        if !reduceMotion {
            let roll=CABasicAnimation(keyPath:"transform.translation.y")
            roll.fromValue = -2
            roll.toValue = 0
            roll.duration=arrival.duration
            arrival.animations?.append(roll)
        }
        layer.add(arrival,forKey:"counter")
    }
}

final class Launcher: NSView {
    var shortcutHint:String? {didSet {if shortcutHint != oldValue {updateHelp()}}}
    var toggle: () -> Void = {}
    var move: (NSPoint,Bool) -> Void = { _,_ in }
    var options: () -> Void = {}
    var compact = false { didSet { refreshLabel() } }
    var opened = false { didSet { refreshLabel(); updateHelp() } }
    static let regularSize = NSSize(width:128,height:30)
    static let smallSize = NSSize(width:34,height:30)
    var chrome=CodexChrome() { didSet { refreshLabel() } }
    var nearShare=true { didSet { if oldValue != nearShare {needsDisplay=true} } }
    var narrow=false { didSet { if oldValue != narrow {refreshLabel()} } }
    var iconOnly: Bool { compact || narrow }
    var requestedSize: NSSize {
        let base=iconOnly ? Self.smallSize:Self.regularSize
        return NSSize(width:round(base.width*chrome.scale),height:round(base.height*chrome.scale))
    }
    var busy: Bool { pressed || dragged }
    private(set) var counterText = "Kullanım"
    private var counterChatID:String?
    private(set) var weekly:WeeklyQuota?
    private var quotaSlot=false
    private var showsQuota:Bool { !iconOnly && quotaSlot && !digits.isHidden }
    private(set) var compactText:String?
    let digits=CounterDigits(frame:.zero)
    private var counterSummary = "Açık yerel sohbet bekleniyor."
    // Use one decimal below 10 units. Promote before
    // rounding so the fixed-width control never briefly shows "1000K".
    static func compactCount(_ count:Int) -> String {
        guard count>=1_000 else {return String(count)}
        let (unit,divisor):(String,Double)
        switch count {
        case 999_500_000...: (unit,divisor)=("B",1_000_000_000)
        case 999_500...: (unit,divisor)=("M",1_000_000)
        default: (unit,divisor)=("K",1_000)
        }
        let scaled=Double(count)/divisor
        if scaled<10 {
            let tenths=Int((scaled*10).rounded())
            if tenths%10 != 0 {return "\(tenths/10),\(tenths%10)"+unit}
        }
        return String(Int(scaled.rounded()))+unit
    }
    func updateCounter(_ usage:Tokens?, chatName:String?, chatID:String?=nil, reading:Bool=false,
                       weekly:WeeklyQuota?=nil) {
        let total=usage?.chatTotal
        let value = reading ? "…" : total.map { countText($0) }
            ?? (chatName == nil ? nil : "—")
        let text = value.map { $0 + " token" } ?? "Kullanım"
        let status = total == nil ? (chatName == nil ? "Açık yerel sohbet bekleniyor." : "Sohbet toplamı henüz bilinmiyor.")
            : "Sohbet toplamı · " + text
        var details=[chatName,status].compactMap { $0 }
        if let usage {
            details.append("Toplam girdi · "+countText(usage.total.input))
            if let cached=usage.total.cached { details.append("Girdinin önbellekten gelen kısmı · "+countText(cached)) }
            if let output=usage.total.output { details.append("Toplam çıktı · "+countText(output)) }
            details.append("Son isteğin girdisi · "+countText(usage.last.input))
        }
        let current=reading ? nil:weekly
        if let current {details.append(current.summary)}
        let summary = reading ? "Token sayısı güncelleniyor." : details.joined(separator:"\n")
        let switched = chatID != counterChatID
        let wasReading = compactText == "…"
        guard text != counterText || summary != counterSummary || switched || self.weekly != current else { return }
        let countChanged = text != counterText || switched
        self.weekly=current
        if !reading {
            counterChatID=chatID
            quotaSlot=current != nil
        }
        if countChanged {layer?.removeAnimation(forKey:"hover")}
        compactText=reading ? "…":total.map(Self.compactCount) ?? value
        counterSummary = summary
        counterText = text
        updateHelp()
        refreshLabel()
        guard countChanged else {return}
        if reading || (total != nil && (switched || wasReading)) {
            digits.transition(reading:reading,reduceMotion:NSWorkspace.shared.accessibilityDisplayShouldReduceMotion)
        } else {
            digits.layer?.removeAnimation(forKey:"counter")
        }
    }
    private func refreshLabel() {
        digits.isHidden = iconOnly || compactText == nil
        if digits.isHidden { digits.layer?.removeAnimation(forKey:"counter") }
        needsLayout=true
        needsDisplay = true
    }
    override func layout() {
        super.layout()
        guard !digits.isHidden,let compactText else {return}
        let scale=chrome.scale
        let colors=chrome.colors(dark:effectiveAppearance.bestMatch(from:[.aqua,.darkAqua]) == .darkAqua)
        let width = round(38*scale)
        digits.frame=NSRect(x:round(showsQuota ? 30*scale:bounds.midX-6*scale),y:0,width:width,height:bounds.height)
        var style: [NSAttributedString.Key:Any] = [.font:colors.font(13*scale),
            .foregroundColor:colors.ink.withAlphaComponent(opened || hovered ? 1:0.83)]
        let measured=(compactText as NSString).size(withAttributes:style).width
        if measured>width {style[.font]=colors.font(13*scale*width/measured)}
        digits.label=NSAttributedString(string:compactText,attributes:style)
    }
    private func updateHelp() {
        let action = opened ? "Kullanımı kapat" : "Kullanımı aç"
        setAccessibilityLabel(action + ". " + counterSummary)
        let shortcut=shortcutHint.map { "\n"+$0 } ?? ""
        toolTip = "Codex Toolbox · " + counterSummary + shortcut
        setAccessibilityHelp("Paneli açmak için tıkla. Taşımak için sürükle." + shortcut)
    }
    private var hovered = false {
        didSet {
            guard oldValue != hovered,!pressed,!opened else {return}
            if !NSWorkspace.shared.accessibilityDisplayShouldReduceMotion,
               digits.layer?.animation(forKey:"counter")==nil {
                let fade=CATransition()
                fade.type = .fade
                fade.duration=hovered ? 0.085:0.12
                fade.timingFunction=CAMediaTimingFunction(name:.easeOut)
                layer?.add(fade,forKey:"hover")
            }
            refreshLabel()
        }
    }
    private var pressed = false {
        didSet {
            layer?.removeAnimation(forKey:"hover")
            refreshLabel()
        }
    }
    private var start = NSPoint.zero
    private var origin = NSPoint.zero
    private var dragged = false
    private var tracking: NSTrackingArea?

    override init(frame frameRect:NSRect) {
        super.init(frame:frameRect)
        wantsLayer = true
        digits.wantsLayer=true
        digits.setAccessibilityElement(false)
        addSubview(digits)
        refreshLabel()
        setAccessibilityElement(true)
        setAccessibilityRole(.button)
        updateHelp()
    }
    required init?(coder:NSCoder) { fatalError() }
    override func accessibilityPerformPress() -> Bool { toggle(); return true }
    override func acceptsFirstMouse(for event:NSEvent?) -> Bool { true }
    override func resetCursorRects() { addCursorRect(bounds,cursor:.pointingHand) }
    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let tracking { removeTrackingArea(tracking) }
        let area = NSTrackingArea(rect:bounds,options:[.activeAlways,.mouseEnteredAndExited,.inVisibleRect],owner:self,userInfo:nil)
        tracking = area
        addTrackingArea(area)
    }
    override func mouseEntered(with event:NSEvent) { hovered = true }
    override func mouseExited(with event:NSEvent) { hovered = false }
    override func rightMouseDown(with event:NSEvent) { options() }
    override func mouseDown(with event:NSEvent) {
        if event.modifierFlags.contains(.control) { options();return }
        start = NSEvent.mouseLocation
        origin = window?.frame.origin ?? .zero
        dragged = false
        pressed = true
    }
    override func mouseDragged(with event:NSEvent) {
        guard pressed else { return }
        let p = NSEvent.mouseLocation
        if !dragged && hypot(p.x-start.x,p.y-start.y) < 4 { return }
        if !dragged { NSCursor.closedHand.push() }
        dragged = true
        move(NSPoint(x:origin.x+p.x-start.x,y:origin.y+p.y-start.y),false)
    }
    override func mouseUp(with event:NSEvent) {
        guard pressed else { return }
        pressed = false
        if dragged {
            NSCursor.pop()
            dragged = false
            move(window?.frame.origin ?? origin,true)
        } else if bounds.contains(convert(event.locationInWindow,from:nil)) { toggle() }
    }
    override func viewDidChangeEffectiveAppearance() {
        super.viewDidChangeEffectiveAppearance()
        refreshLabel()
    }
    override func draw(_ dirtyRect:NSRect) {
        let dark = effectiveAppearance.bestMatch(from:[.aqua,.darkAqua]) == .darkAqua
        let colors=chrome.colors(dark:dark)
        let ink=colors.ink
        let scale=chrome.scale
        let rect=bounds.insetBy(dx:nearShare ? 0:1,dy:0)
        let radius=rect.height/2
        let ground:NSColor
        if pressed { ground=colors.hover.blended(withFraction:0.07,of:ink) ?? colors.hover }
        else if opened {ground=colors.hover}
        else if hovered { ground=nearShare ? ink.withAlphaComponent(dark ? 0.09:0.055):colors.hover }
        else { ground=nearShare ? ink.withAlphaComponent(0.012):colors.paper }
        ground.setFill()
        NSBezierPath(roundedRect:rect,xRadius:radius,yRadius:radius).fill()

        let x=digits.isHidden ? bounds.midX:round(showsQuota ? 17*scale:bounds.midX-20*scale)
        let y=bounds.midY
        let icon=NSBezierPath()
        icon.lineCapStyle = .round
        icon.lineJoinStyle = .round
        ink.setStroke()
        icon.lineWidth=2.1*scale
        for (index,height) in [4,10,7].enumerated() {
            let column=x+CGFloat(index-1)*4.5*scale
            icon.move(to:NSPoint(x:column,y:y-5*scale))
            icon.line(to:NSPoint(x:column,y:y+CGFloat(height-5)*scale))
        }
        icon.stroke()
        // Keep enough room for the approximation symbol and fractional shares.
        guard showsQuota,let weekly else {return}
        let label=weekly.chatText
        let width=round(46*scale)
        var style:[NSAttributedString.Key:Any]=[.font:colors.font(12*scale),
            .foregroundColor:opened || hovered ? ink:colors.muted]
        let measured=(label as NSString).size(withAttributes:style).width
        if measured>width {style[.font]=colors.font(12*scale*width/measured)}
        let text=NSAttributedString(string:label,attributes:style)
        text.draw(at:NSPoint(x:round(95*scale-text.size().width/2),y:round(y-text.size().height/2)))
    }
}
