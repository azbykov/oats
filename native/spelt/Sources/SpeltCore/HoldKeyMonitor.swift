import AppKit
import CoreGraphics

/// Watches the hold key system-wide with a CGEvent tap.
/// Needs the Accessibility permission; `start()` fails without it.
public final class HoldKeyMonitor {
    public var holdKey: HoldKey { didSet { isDown = false } }

    /// Called with the event's own timestamp (seconds since boot), so press
    /// length is measured correctly even if the main thread was busy.
    public var onPress: ((TimeInterval) -> Void)?
    public var onRelease: ((TimeInterval) -> Void)?
    /// Another key was pressed while the hold key is down (a shortcut, not dictation).
    public var onOtherKey: (() -> Void)?
    /// Esc pressed. Return true to swallow the event.
    public var onEscape: (() -> Bool)?

    private var tap: CFMachPort?
    private var source: CFRunLoopSource?
    private var watchdog: Timer?
    private var isDown = false {
        didSet {
            guard isDown != oldValue else { return }
            isDown ? startWatchdog() : stopWatchdog()
        }
    }

    public init(holdKey: HoldKey) {
        self.holdKey = holdKey
    }

    public var isRunning: Bool { tap != nil }

    @discardableResult
    public func start() -> Bool {
        guard tap == nil else { return true }
        let mask = (1 << CGEventType.flagsChanged.rawValue) | (1 << CGEventType.keyDown.rawValue)
        let callback: CGEventTapCallBack = { _, type, event, refcon in
            guard let refcon else { return Unmanaged.passUnretained(event) }
            let monitor = Unmanaged<HoldKeyMonitor>.fromOpaque(refcon).takeUnretainedValue()
            return monitor.handle(type: type, event: event)
        }
        guard let tap = CGEvent.tapCreate(
            tap: .cgSessionEventTap,
            place: .headInsertEventTap,
            options: .defaultTap,
            eventsOfInterest: CGEventMask(mask),
            callback: callback,
            userInfo: Unmanaged.passUnretained(self).toOpaque())
        else { return false }

        let source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0)
        CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
        CGEvent.tapEnable(tap: tap, enable: true)
        self.tap = tap
        self.source = source
        return true
    }

    /// Removes the tap; `start()` can add it again.
    public func stop() {
        isDown = false
        if let tap { CGEvent.tapEnable(tap: tap, enable: false) }
        if let source { CFRunLoopRemoveSource(CFRunLoopGetMain(), source, .commonModes) }
        if let tap { CFMachPortInvalidate(tap) }
        tap = nil
        source = nil
    }

    /// An event tap can miss an event (e.g. while it is briefly disabled).
    /// While the key is held, poll the real keyboard state so a lost release
    /// cannot leave a recording running forever.
    /// Synthetic key events (automated tests) are not reflected in the
    /// hardware state, so the watchdog can be turned off:
    /// `defaults write app.spelt.desktop disableHoldWatchdog -bool YES`.
    private func startWatchdog() {
        watchdog?.invalidate()
        guard !UserDefaults.standard.bool(forKey: "disableHoldWatchdog") else { return }
        var misses = 0
        watchdog = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in
            guard let self, self.isDown else { return }
            if self.holdKey.isDown(CGEventSource.flagsState(.hidSystemState)) {
                misses = 0
                return
            }
            misses += 1
            if misses >= 2 {
                log.notice("hold key release recovered from keyboard state")
                self.isDown = false
                self.onRelease?(ProcessInfo.processInfo.systemUptime)
            }
        }
    }

    private func stopWatchdog() {
        watchdog?.invalidate()
        watchdog = nil
    }

    private func handle(type: CGEventType, event: CGEvent) -> Unmanaged<CGEvent>? {
        switch type {
        case .tapDisabledByTimeout, .tapDisabledByUserInput:
            log.notice("event tap was disabled (\(type.rawValue)); re-enabling")
            if let tap { CGEvent.tapEnable(tap: tap, enable: true) }

        case .flagsChanged:
            let code = event.getIntegerValueField(.keyboardEventKeycode)
            if code == holdKey.keyCode {
                let down = holdKey.isDown(event.flags)
                if down != isDown {
                    isDown = down
                    let time = TimeInterval(event.timestamp) / 1_000_000_000
                    down ? onPress?(time) : onRelease?(time)
                }
            } else if isDown {
                onOtherKey?()
            }

        case .keyDown:
            if event.getIntegerValueField(.keyboardEventKeycode) == 53, onEscape?() == true {
                return nil
            }
            if isDown { onOtherKey?() }

        default:
            break
        }
        return Unmanaged.passUnretained(event)
    }
}
