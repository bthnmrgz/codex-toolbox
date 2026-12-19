import AppKit
import ApplicationServices

// The thread toolbar is an overlay. Hit-testing its coordinates can return
// the transcript below it, so find the real toolbar button by accessibility.
// Keep the cache and all synchronous cross-process calls off the UI thread.
actor ShareAnchor {
    private var cached: (window:AXUIElement, button:AXUIElement)?
    private var retryAfter:TimeInterval = 0

    // The split view can move before the new chat reaches the settings file.
    // In between full checks, read only the origin of the known Share button.
    func moved(from rect:NSRect,top:CGFloat) -> Bool {
        guard ProcessInfo.processInfo.systemUptime >= retryAfter else {return false}
        guard let cached,let point=position(cached.button) else {return true}
        return abs(point.x-rect.minX)>0.5 || abs(top-point.y-rect.maxY)>0.5
    }

    func current(in window:NSRect, pid:pid_t, top:CGFloat) -> NSRect? {
        guard ProcessInfo.processInfo.systemUptime >= retryAfter, AXIsProcessTrusted() else {return nil}
        let app=AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(app,0.05)
        guard let value=read(app,"AXFocusedWindow"), CFGetTypeID(value)==AXUIElementGetTypeID() else {return nil}
        let focused=value as! AXUIElement
        // Share can sit left of the window midpoint with a wide browser pane.
        let left=window.minX+min(235,window.width/2)
        func shareFrame(_ button:AXUIElement) -> NSRect? {
            guard let frame=frame(button,top:top), (16...64).contains(frame.height),
                  (16...200).contains(frame.width), abs(frame.midY-window.maxY) <= 55,
                  frame.midX > left, frame.maxX <= window.maxX+1,
                  let label=read(button,"AXDescription") as? String else {return nil}
            return label.hasPrefix("Share") || label.hasPrefix("Paylaş") ? frame : nil
        }
        if let cached,cached.window==focused,let frame=shareFrame(cached.button) {return frame}
        let replacing = cached != nil
        cached=nil
        // Limit cold searches to the header. Only toolbar buttons have their
        // label checked. Do not ask for titles, values or conversation text.
        let now=ProcessInfo.processInfo.systemUptime
        var pending=[(focused,false)]
        for _ in 0..<96 {
            guard let (node,toolbar)=pending.popLast(),
                  ProcessInfo.processInfo.systemUptime-now < 0.06 else {break}
            guard let role=read(node,"AXRole") as? String else {continue}
            if toolbar && role=="AXButton",let rect=shareFrame(node) {
                cached=(focused,node)
                return rect
            }
            guard ["AXWindow","AXGroup","AXSplitGroup","AXScrollArea","AXWebArea","AXToolbar"].contains(role)
                else {continue}
            if let rect=frame(node,top:top), !rect.isEmpty,
               rect.maxY < window.maxY-64 || rect.maxX < left {continue}
            if role=="AXGroup",let classes=read(node,"AXDOMClassList") as? [String],
               classes.contains("thread-scroll-container") {continue}
            guard let children=read(node,"AXChildren") as? [AXUIElement] else {continue}
            for child in children.prefix(40).reversed() {pending.append((child,toolbar || role=="AXToolbar"))}
        }
        retryAfter=now+(replacing ? 0.14:0.75)
        return nil
    }

    private func read(_ node:AXUIElement,_ key:String) -> CFTypeRef? {
        var value:CFTypeRef?
        return AXUIElementCopyAttributeValue(node,key as CFString,&value) == .success ? value : nil
    }
    private func position(_ node:AXUIElement) -> CGPoint? {
        var p=CGPoint.zero
        guard let origin=read(node,"AXPosition"),CFGetTypeID(origin)==AXValueGetTypeID(),
              AXValueGetValue(origin as! AXValue,.cgPoint,&p) else {return nil}
        return p
    }
    private func frame(_ node:AXUIElement,top:CGFloat) -> NSRect? {
        var size=CGSize.zero
        guard let p=position(node),let extent=read(node,"AXSize"),CFGetTypeID(extent)==AXValueGetTypeID(),
              AXValueGetValue(extent as! AXValue,.cgSize,&size) else {return nil}
        return Placement.windowRect(NSRect(origin:p,size:size),top:top)
    }
}
