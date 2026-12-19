import AppKit
import ApplicationServices

enum UsageChatIssue:String,Error {
    case permission="Allow Codex Toolbox in System Settings → Privacy & Security → Accessibility to ask in chat."
    case wrongChat="Open this chat in Codex or choose Follow the active chat."
    case multiple="Keep one Codex window open before asking."
    case draft="Finish your draft or remove attachments first. Nothing sent."
    case busy="Wait for Codex to finish, then try again."
    case missing="Couldn’t identify the message field. Open a regular Codex chat."
    case changed="The chat or focus changed. Check your draft before trying again."
    case unsent="Couldn’t send automatically. Check the message field in Codex."
    case unconfirmed="Check the chat to confirm delivery. The question won’t be retried."
}

private extension AXUIElement {
    func attribute(_ key:String) -> CFTypeRef? {
        var result: CFTypeRef?
        guard AXUIElementCopyAttributeValue(self,key as CFString,&result) == .success else {return nil}
        return result
    }
    func element(_ key:String) -> AXUIElement? {
        guard let value=attribute(key),CFGetTypeID(value)==AXUIElementGetTypeID() else {return nil}
        return (value as! AXUIElement)
    }
    var children:[AXUIElement] { attribute("AXChildren") as? [AXUIElement] ?? [] }
    var classes:[String] { attribute("AXDOMClassList") as? [String] ?? [] }
    var role:String? { attribute("AXRole") as? String }
    var selection:CFRange? {
        guard let value=attribute("AXSelectedTextRange"),CFGetTypeID(value)==AXValueGetTypeID() else {return nil}
        var range=CFRange()
        guard AXValueGetValue(value as! AXValue,.cfRange,&range),range.location>=0,range.length>=0 else {return nil}
        return range
    }
    var length:Int? { attribute("AXNumberOfCharacters") as? Int }
}

@MainActor struct UsageChat {
    private let pid:pid_t
    private let app,window,field,body:AXUIElement

    static func isComposer(role:String?,classes:[String],parent:[String]) -> Bool {
        role=="AXTextArea" && classes.contains("ProseMirror") &&
            parent.contains { $0=="ComposerLayoutBody" || $0.hasPrefix("ComposerLayoutBody-") }
    }

    // Electron reports an empty contenteditable as a single line break.
    // Never trim whitespace or accept a partial match with the prepared text.
    static func matches(_ value:String?, _ expected:String) -> Bool {
        value==expected || value==expected+"\n"
    }
    static func isSend(_ label:String) -> Bool {
        ["send","send message","send prompt","submit","gönder","mesaj gönder","mesajı gönder"].contains(label.lowercased())
    }

    private static func findField(in window:AXUIElement) -> AXUIElement? {
        var pending=[window], candidates=[AXUIElement]()
        // Stop at the first web area on each branch. Ask the renderer for its
        // visible inputs instead of walking the (potentially huge) transcript.
        for _ in 0..<100 {
            guard let node=pending.popLast() else {break}
            if node.role != "AXWebArea" {
                pending.append(contentsOf:node.children)
                continue
            }
            guard let url=node.attribute("AXURL") as? URL,url.scheme=="app",url.host=="-" else {continue}
            let query=["AXSearchKey":"AXTextFieldSearchKey","AXDirection":"AXDirectionNext",
                       "AXResultsLimit":100,"AXVisibleOnly":true] as [String:Any]
            var result:CFTypeRef?
            guard AXUIElementCopyParameterizedAttributeValue(node,"AXUIElementsForSearchPredicate" as CFString,
                    query as CFDictionary,&result) == .success,
                  let fields=result as? [AXUIElement],fields.count<100 else {return nil}
            for field in fields where field.role=="AXTextArea" {
                guard let parent=field.element("AXParent"),
                      isComposer(role:field.role,classes:field.classes,parent:parent.classes),
                      field.attribute("AXEnabled") as? Bool==true,field.element("AXWindow")==window else {continue}
                var ancestor:AXUIElement?=parent
                for _ in 0..<64 {
                    guard let current=ancestor else {break}
                    if current.role=="AXWebArea" {
                        if current==node {candidates.append(field)}
                        break
                    }
                    ancestor=current.element("AXParent")
                }
            }
        }
        return pending.isEmpty && candidates.count==1 ? candidates.first : nil
    }

    private static func singleWindow(_ pid:pid_t)->Bool {
        guard let windows=CGWindowListCopyWindowInfo([.optionAll,.excludeDesktopElements],kCGNullWindowID)
                as? [[String:Any]] else {return false}
        let candidates=windows.filter { info in
            guard (info[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value==pid,
                  (info[kCGWindowLayer as String] as? NSNumber)?.intValue==0,
                  let bounds=info[kCGWindowBounds as String] as? [String:Any],
                  let frame=CGRect(dictionaryRepresentation:bounds as CFDictionary) else {return false}
            return frame.width>=350 && frame.height>=220
        }
        return candidates.count==1
    }

    init() throws {
        guard AXIsProcessTrusted() else {throw UsageChatIssue.permission}
        guard let front=NSWorkspace.shared.frontmostApplication,
              front.bundleIdentifier==CodexFrame.bundle else {throw UsageChatIssue.wrongChat}
        pid=front.processIdentifier
        guard Self.singleWindow(pid) else {throw UsageChatIssue.multiple}
        app=AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(app,0.2)
        guard let window=app.element("AXFocusedWindow"),window.attribute("AXMinimized") as? Bool==false,
              let field=Self.findField(in:window),let body=field.element("AXParent") else {throw UsageChatIssue.missing}
        self.window=window
        self.field=field
        self.body=body
    }

    private var current:Bool {
        !Task.isCancelled && NSWorkspace.shared.frontmostApplication?.processIdentifier==pid &&
            app.element("AXFocusedWindow")==window && field.element("AXWindow")==window &&
            field.element("AXParent")==body
    }
    private var focused:Bool {
        current && app.element("AXFocusedUIElement")==field && field.attribute("AXFocused") as? Bool==true
    }

    // Restrict the action to the real button adjacent to this ProseMirror.
    // Reject attachment controls, additional editors and in-progress turns.
    private func sendControl() throws -> AXUIElement? {
        let controls=body.children
        guard controls.contains(field),controls.count<32 else {throw UsageChatIssue.changed}
        var send:AXUIElement?
        for item in controls where item != field {
            if item.role=="AXGroup" {try checkGroup(item,depth:0)}
            let labels=["AXDescription","AXTitle","AXHelp"].compactMap {item.attribute($0) as? String}
            if item.role=="AXTextArea" || item.classes.contains(where:{$0.lowercased().contains("attachment")}) ||
                labels.contains(where:{label in
                    ["remove","kaldır","sil ","clear attachment"].contains(where:label.lowercased().hasPrefix)
                }) {throw UsageChatIssue.draft}
            guard item.role=="AXButton" else {continue}
            if labels.contains(where:{["stop","stop generating","queue","steer","durdur","sıraya ekle"].contains($0.lowercased())}) {
                throw UsageChatIssue.busy
            }
            if labels.contains(where:Self.isSend) {
                guard send==nil,item.element("AXWindow")==window else {throw UsageChatIssue.missing}
                send=item
            }
        }
        return send
    }

    // Attachment chips can be grouped separately from the text itself.
    private func checkGroup(_ group:AXUIElement,depth:Int) throws {
        let children=group.children
        guard depth<4,children.count<24 else {throw UsageChatIssue.draft}
        for child in children {
            if child.role=="AXGroup" {try checkGroup(child,depth:depth+1)}
            if ["AXImage","AXButton","AXTextArea","AXLink"].contains(child.role) {throw UsageChatIssue.draft}
        }
    }

    private func verifyEmpty() throws {
        guard let n=field.length,n<=1,Self.matches(field.attribute("AXValue") as? String,"") else {
            throw UsageChatIssue.draft
        }
        // A sendable empty message may already contain an image or a file.
        if let send=try sendControl(),send.attribute("AXEnabled") as? Bool != false {throw UsageChatIssue.draft}
    }

    func ask(_ text:String,checkRoute:() async throws -> Void) async throws {
        guard current,!text.isEmpty else {throw UsageChatIssue.changed}
        try verifyEmpty()
        if !focused {
            guard AXUIElementSetAttributeValue(field,"AXFocused" as CFString,kCFBooleanTrue) == .success
                  else {throw UsageChatIssue.missing}
            for _ in 0..<12 {
                if focused {break}
                try await Task.sleep(for:.milliseconds(20))
            }
        }
        try await checkRoute()
        try verifyEmpty()
        guard focused,field.selection?.length==0 else {throw UsageChatIssue.changed}

        // Chromium can acknowledge AXSelectedText while leaving ProseMirror
        // empty. Only set the value of a verified blank editor, then require
        // the complete question and an enabled Send button before pressing.
        guard Self.matches(field.attribute("AXValue") as? String,""),
              AXUIElementSetAttributeValue(field,"AXValue" as CFString,text as CFString) == .success
              else {throw UsageChatIssue.unsent}
        for _ in 0..<36 {
            try await Task.sleep(for:.milliseconds(25))
            guard focused else {throw UsageChatIssue.changed}
            guard Self.matches(field.attribute("AXValue") as? String,text),
                  let button=try sendControl(),button.attribute("AXEnabled") as? Bool==true else {continue}
            guard Self.singleWindow(pid),Self.findField(in:window)==field else {throw UsageChatIssue.changed}
            try await checkRoute()
            guard try sendControl()==button,button.attribute("AXEnabled") as? Bool==true,
                  focused,Self.matches(field.attribute("AXValue") as? String,text) else {throw UsageChatIssue.changed}
            guard AXUIElementPerformAction(button,kAXPressAction as CFString) == .success
                  else {throw UsageChatIssue.unconfirmed}
            for _ in 0..<24 {
                try await Task.sleep(for:.milliseconds(35))
                if current, Self.matches(field.attribute("AXValue") as? String,"") {return}
            }
            throw UsageChatIssue.unconfirmed
        }
        throw UsageChatIssue.unsent
    }
}
