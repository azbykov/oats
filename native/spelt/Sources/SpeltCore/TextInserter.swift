import AppKit
import ApplicationServices

/// Puts text into whatever field has focus: through the pasteboard and a
/// synthetic ⌘V, then gives the user's clipboard back.
public enum TextInserter {
    public static func insert(_ text: String) {
        let pasteboard = NSPasteboard.general
        let saved = snapshot(pasteboard)

        pasteboard.clearContents()
        pasteboard.setString(text, forType: .string)
        // Ask clipboard managers not to record this entry.
        pasteboard.setData(Data(), forType: NSPasteboard.PasteboardType("org.nspasteboard.TransientType"))
        let ours = pasteboard.changeCount

        postCommandV()
        log.notice("paste: \(text.count) chars, changeCount \(ours)")

        DispatchQueue.main.asyncAfter(deadline: .now() + 0.7) {
            // Leave the clipboard alone if something else changed it meanwhile.
            guard pasteboard.changeCount == ours else {
                log.notice("paste: clipboard changed meanwhile, not restored")
                return
            }
            pasteboard.clearContents()
            if !saved.isEmpty { pasteboard.writeObjects(saved) }
        }
    }

    private static func snapshot(_ pasteboard: NSPasteboard) -> [NSPasteboardItem] {
        (pasteboard.pasteboardItems ?? []).map { item in
            let copy = NSPasteboardItem()
            for type in item.types {
                if let data = item.data(forType: type) { copy.setData(data, forType: type) }
            }
            return copy
        }
    }

    private static func postCommandV() {
        let source = CGEventSource(stateID: .combinedSessionState)
        let vKey: CGKeyCode = 9
        let down = CGEvent(keyboardEventSource: source, virtualKey: vKey, keyDown: true)
        let up = CGEvent(keyboardEventSource: source, virtualKey: vKey, keyDown: false)
        down?.flags = .maskCommand
        up?.flags = .maskCommand
        down?.post(tap: .cghidEventTap)
        up?.post(tap: .cghidEventTap)
    }

    /// The character just before the caret in the focused field, if the app
    /// exposes it through Accessibility. Used only to decide on a leading space.
    public static func characterBeforeCaret() -> Character? {
        let system = AXUIElementCreateSystemWide()
        var focused: CFTypeRef?
        guard AXUIElementCopyAttributeValue(system, kAXFocusedUIElementAttribute as CFString, &focused) == .success,
              let focused, CFGetTypeID(focused) == AXUIElementGetTypeID()
        else { return nil }
        let element = focused as! AXUIElement

        var rangeValue: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, kAXSelectedTextRangeAttribute as CFString, &rangeValue) == .success,
              let rangeValue, CFGetTypeID(rangeValue) == AXValueGetTypeID()
        else { return nil }
        var range = CFRange()
        guard AXValueGetValue(rangeValue as! AXValue, .cfRange, &range), range.location > 0 else { return nil }

        var previous = CFRange(location: range.location - 1, length: 1)
        if let axRange = AXValueCreate(.cfRange, &previous) {
            var result: CFTypeRef?
            if AXUIElementCopyParameterizedAttributeValue(
                element, kAXStringForRangeParameterizedAttribute as CFString, axRange, &result) == .success,
               let string = result as? String, let last = string.last {
                return last
            }
        }

        var value: CFTypeRef?
        guard AXUIElementCopyAttributeValue(element, kAXValueAttribute as CFString, &value) == .success,
              let string = value as? String
        else { return nil }
        let ns = string as NSString
        guard range.location <= ns.length else { return nil }
        return ns.substring(with: NSRange(location: range.location - 1, length: 1)).first
    }
}
