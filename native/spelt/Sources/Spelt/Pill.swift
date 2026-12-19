import AppKit
import SpeltCore
import SwiftUI

final class PillModel: ObservableObject {
    enum Mode: Equatable {
        case hidden
        case recording(locked: Bool)
        case transcribing
        case message(String)
    }

    static let barCount = 14

    @Published var mode: Mode = .hidden
    @Published var levels: [CGFloat] = Array(repeating: 0, count: PillModel.barCount)

    func push(level: Float) {
        levels.removeFirst()
        levels.append(CGFloat(level))
    }

    func resetLevels() {
        levels = Array(repeating: 0, count: Self.barCount)
    }
}

struct PillView: View {
    @ObservedObject var model: PillModel

    var body: some View {
        content
            .padding(.horizontal, 14)
            .frame(height: 34)
            .background(Capsule().fill(Color.black.opacity(0.86)))
            .overlay(Capsule().strokeBorder(Color.white.opacity(0.14), lineWidth: 1))
            .shadow(color: .black.opacity(0.25), radius: 8, y: 3)
            .fixedSize()
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .animation(.spring(response: 0.28, dampingFraction: 0.85), value: model.mode)
    }

    @ViewBuilder
    private var content: some View {
        switch model.mode {
        case .recording(let locked):
            HStack(spacing: 9) {
                Circle().fill(Color.red).frame(width: 7, height: 7)
                HStack(alignment: .center, spacing: 2.5) {
                    ForEach(model.levels.indices, id: \.self) { i in
                        Capsule()
                            .fill(Color.white.opacity(0.92))
                            .frame(width: 3, height: 3 + model.levels[i] * 19)
                    }
                }
                .frame(height: 22)
                .animation(.easeOut(duration: 0.09), value: model.levels)
                if locked {
                    Image(systemName: "lock.fill")
                        .font(.system(size: 9, weight: .semibold))
                        .foregroundStyle(Color.white.opacity(0.7))
                }
            }
        case .transcribing:
            HStack(spacing: 8) {
                ProgressView().controlSize(.small).tint(.white)
                Text("Распознаю…")
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(.white)
            }
        case .message(let text):
            Text(text)
                .font(.system(size: 12, weight: .medium))
                .foregroundStyle(.white)
        case .hidden:
            EmptyView()
        }
    }
}

/// A small floating panel at the bottom of the screen that never takes focus.
final class PillController {
    let model = PillModel()
    private let panel: NSPanel
    private var hideWork: DispatchWorkItem?

    init() {
        panel = NSPanel(
            contentRect: NSRect(x: 0, y: 0, width: 320, height: 56),
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: true)
        panel.isFloatingPanel = true
        panel.level = .statusBar
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        panel.backgroundColor = .clear
        panel.isOpaque = false
        panel.hasShadow = false
        panel.ignoresMouseEvents = true
        panel.hidesOnDeactivate = false
        let host = NSHostingView(rootView: PillView(model: model))
        host.frame = panel.contentView?.bounds ?? .zero
        host.autoresizingMask = [.width, .height]
        panel.contentView = host
    }

    func show(_ mode: PillModel.Mode) {
        hideWork?.cancel()
        let wasRecording: Bool
        if case .recording = model.mode { wasRecording = true } else { wasRecording = false }
        if case .recording = mode, !wasRecording { model.resetLevels() }
        model.mode = mode
        position()
        panel.orderFrontRegardless()
    }

    func flash(_ text: String, seconds: Double = 2.2) {
        show(.message(text))
        hide(after: seconds)
    }

    func hide(after delay: Double = 0) {
        hideWork?.cancel()
        let work = DispatchWorkItem { [weak self] in
            self?.model.mode = .hidden
            self?.panel.orderOut(nil)
        }
        hideWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + delay, execute: work)
    }

    /// Bottom centre of the screen that holds the mouse pointer.
    private func position() {
        let mouse = NSEvent.mouseLocation
        let screen = NSScreen.screens.first { NSMouseInRect(mouse, $0.frame, false) } ?? NSScreen.main
        guard let visible = screen?.visibleFrame else { return }
        let size = panel.frame.size
        panel.setFrameOrigin(NSPoint(x: visible.midX - size.width / 2, y: visible.minY + 18))
    }
}

/// SpeltCore drives the pill through DictationUI.
extension PillController: DictationUI {
    func showRecording(locked: Bool) { show(.recording(locked: locked)) }
    func showTranscribing() { show(.transcribing) }
    func hide() { hide(after: 0) }
    func level(_ value: Float) { model.push(level: value) }
}
