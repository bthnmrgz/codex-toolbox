import Carbon.HIToolbox

@MainActor final class MenuShortcut {
    private let action: () -> Void
    private var shortcut: EventHotKeyRef?
    private var handler: EventHandlerRef?
    fileprivate var identifier=EventHotKeyID(signature:0x55736167,id:0) // Usag
    private var held=false
    var isRegistered:Bool { shortcut != nil }

    init(action:@escaping () -> Void) { self.action=action }

    func setEnabled(_ enabled:Bool) {
        guard enabled != isRegistered else {return}
        held=false
        if !enabled {
            if let shortcut {UnregisterEventHotKey(shortcut)}
            shortcut=nil
            return
        }
        let target=GetApplicationEventTarget()
        if handler == nil {
            let events=[kEventHotKeyPressed,kEventHotKeyReleased].map {
                EventTypeSpec(eventClass:OSType(kEventClassKeyboard),eventKind:UInt32($0))
            }
            let status=InstallEventHandler(target,{ _,event,context in
                guard let event,let context else {return OSStatus(eventNotHandledErr)}
                let owner=Unmanaged<MenuShortcut>.fromOpaque(context).takeUnretainedValue()
                return MainActor.assumeIsolated {owner.handle(event)}
            },events.count,events,Unmanaged.passUnretained(self).toOpaque(),&handler)
            guard status == noErr else {return}
        }
        // Reject an occupied combination. Renew the ID after each app switch
        // so a queued event from an earlier registration cannot open the menu.
        identifier.id &+= 1
        var ref:EventHotKeyRef?
        #if TOOLBOX_TEST
        let code=kVK_F19, modifiers=controlKey | optionKey | shiftKey | cmdKey
        #else
        let code=kVK_ANSI_P, modifiers=optionKey | cmdKey
        #endif
        if RegisterEventHotKey(UInt32(code),UInt32(modifiers),identifier,
                               target,OptionBits(kEventHotKeyExclusive),&ref) == noErr {
            shortcut=ref
        }
    }

    private func handle(_ event:EventRef) -> OSStatus {
        var key=EventHotKeyID()
        guard isRegistered,
              GetEventParameter(event,EventParamName(kEventParamDirectObject),EventParamType(typeEventHotKeyID),
                                nil,MemoryLayout<EventHotKeyID>.size,nil,&key) == noErr,
              key.signature==identifier.signature,key.id==identifier.id else {return OSStatus(eventNotHandledErr)}
        let pressed=GetEventKind(event)==UInt32(kEventHotKeyPressed)
        let trigger=pressed && !held
        held=pressed
        if trigger {action()}
        return noErr
    }

    deinit {
        if let shortcut {UnregisterEventHotKey(shortcut)}
        if let handler {RemoveEventHandler(handler)}
    }
}

#if TOOLBOX_TEST
extension Controller {
    func checkShortcutRegistration() {
        // Dispatch Carbon notifications only to this test app, never keyboard input.
        func send(_ kind:Int,_ key:EventHotKeyID) {
            var event:EventRef?
            guard CreateEvent(nil,OSType(kEventClassKeyboard),UInt32(kind),0,0,&event)==noErr,
                  let event else {fatalError("test hotkey event")}
            defer {ReleaseEvent(event)}
            var id=key
            guard SetEventParameter(event,EventParamName(kEventParamDirectObject),EventParamType(typeEventHotKeyID),
                                    MemoryLayout<EventHotKeyID>.size,&id)==noErr else {fatalError("test hotkey ID")}
            SendEventToEventTarget(event,GetApplicationEventTarget())
        }
        var calls=0
        let probe=MenuShortcut {calls+=1}
        probe.setEnabled(true)
        defer {probe.setEnabled(false)}
        expect(probe.isRegistered,"test app registers a separate Carbon shortcut")
        let original=probe.identifier
        send(kEventHotKeyPressed,original)
        send(kEventHotKeyPressed,original)
        expect(calls==1,"holding the menu shortcut toggles only once")
        send(kEventHotKeyReleased,original)
        send(kEventHotKeyPressed,original)
        expect(calls==2,"release permits another shortcut press")
        probe.setEnabled(false)
        send(kEventHotKeyPressed,original)
        expect(!probe.isRegistered && calls==2,"disabled shortcut ignores pending presses")
        probe.setEnabled(true)
        send(kEventHotKeyPressed,original)
        expect(probe.isRegistered && calls==2,"old shortcut ID cannot toggle after reactivation")
        send(kEventHotKeyPressed,probe.identifier)
        expect(calls==3,"new registration works without a release from the old one")
    }
}
#endif
