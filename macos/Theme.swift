import AppKit
import SwiftUI

struct CodexChrome: Decodable, Equatable {
    struct Palette: Decodable, Equatable {
        var surface, ink, accent, font: String?
    }
    var mode="system"
    var zoom:CGFloat=1.1
    var light=Palette()
    var dark=Palette()

    // The approved dimensions were measured at 110% Codex window zoom.
    var scale:CGFloat { min(1.3,max(0.84,zoom/1.1)) }
    func colors(dark isDark:Bool) -> CodexColors {
        CodexColors(palette:isDark ? dark:light,dark:isDark)
    }
}

private extension NSColor {
    static func hex(_ color:String?, fallback:UInt32) -> NSColor {
        let value=color.flatMap { UInt32($0.dropFirst(),radix:16) } ?? fallback
        return NSColor(srgbRed:CGFloat(value>>16)/255,
                       green:CGFloat((value>>8)&255)/255, blue:CGFloat(value&255)/255,alpha:1)
    }
}

struct CodexColors {
    let paper, ink, accent, hover, muted, rule: NSColor
    let fontFamily:String?

    init(palette:CodexChrome.Palette,dark:Bool) {
        let base=NSColor.hex(palette.surface,fallback:dark ? 0x202020:0xffffff)
        let text=NSColor.hex(palette.ink,fallback:dark ? 0xeeedea:0x37352f)
        func mix(_ fraction:CGFloat) -> NSColor {
            NSColor(srgbRed:base.redComponent+(text.redComponent-base.redComponent)*fraction,
                    green:base.greenComponent+(text.greenComponent-base.greenComponent)*fraction,
                    blue:base.blueComponent+(text.blueComponent-base.blueComponent)*fraction,alpha:1)
        }
        // Separate the menu from the matching Codex canvas with tone alone.
        paper=mix(dark ? 0.06:0.034)
        ink=text
        hover=mix(dark ? 0.12:0.085)
        muted=mix(dark ? 0.69:0.72)
        rule=mix(dark ? 0.122:0.09)
        accent = .hex(palette.accent,fallback:dark ? 0x8bbfff:0x3183d8)
        fontFamily=palette.font?.split(separator:",").map {
            String($0).trimmingCharacters(in:.whitespacesAndNewlines)
        }.first(where:{NSFont(name:$0,size:14) != nil})
    }
    func font(_ size:CGFloat) -> NSFont {
        if let fontFamily,let font=NSFont(name:fontFamily,size:size) {return font}
        return NSFont.systemFont(ofSize:size,weight:.regular)
    }
}

// Explicit keys also work with the macOS 14 Command Line Tools SDK.
extension EnvironmentValues {
    private enum PaperKey: EnvironmentKey { static let defaultValue: Color = Color(nsColor:.windowBackgroundColor) }
    private enum InkKey: EnvironmentKey { static let defaultValue: Color = .primary }
    private enum MutedKey: EnvironmentKey { static let defaultValue: Color = .secondary }
    private enum HoverKey: EnvironmentKey { static let defaultValue: Color = .primary.opacity(0.075) }
    private enum AccentKey: EnvironmentKey { static let defaultValue: Color = .accentColor }
    private enum RuleKey: EnvironmentKey { static let defaultValue: Color = .primary.opacity(0.09) }
    private enum FamilyKey: EnvironmentKey { static let defaultValue: String? = nil }
    private enum ScaleKey: EnvironmentKey { static let defaultValue: CGFloat = 1 }

    var codexPaper: Color {
        get { self[PaperKey.self] }
        set { self[PaperKey.self] = newValue }
    }
    var codexInk: Color {
        get { self[InkKey.self] }
        set { self[InkKey.self] = newValue }
    }
    var codexMuted: Color {
        get { self[MutedKey.self] }
        set { self[MutedKey.self] = newValue }
    }
    var codexHover: Color {
        get { self[HoverKey.self] }
        set { self[HoverKey.self] = newValue }
    }
    var codexAccent: Color {
        get { self[AccentKey.self] }
        set { self[AccentKey.self] = newValue }
    }
    var codexRule: Color {
        get { self[RuleKey.self] }
        set { self[RuleKey.self] = newValue }
    }
    var codexFamily: String? {
        get { self[FamilyKey.self] }
        set { self[FamilyKey.self] = newValue }
    }
    var codexScale: CGFloat {
        get { self[ScaleKey.self] }
        set { self[ScaleKey.self] = newValue }
    }
}

private struct CodexFont: ViewModifier {
    @Environment(\.codexFamily) private var family
    @Environment(\.codexScale) private var scale
    let size:CGFloat
    let weight:Font.Weight
    func body(content:CodexFont.Content) -> some View {
        content.font(family.map { Font.custom($0,fixedSize:size*scale).weight(weight) }
                     ?? Font.system(size:size*scale,weight:weight))
    }
}

extension View {
    func codexFont(size:CGFloat,weight:Font.Weight = .regular) -> some View {
        modifier(CodexFont(size:size,weight:weight))
    }
}

struct ThemedContent:View {
    @ObservedObject var library:Library
    @Environment(\.colorScheme) private var scheme
    var body:some View {
        let colors=library.chrome.colors(dark:scheme == .dark)
        Content(library:library)
            .codexFont(size:14)
            .foregroundStyle(Color(nsColor:colors.ink))
            .tint(Color(nsColor:colors.accent))
            .environment(\.codexPaper,Color(nsColor:colors.paper))
            .environment(\.codexInk,Color(nsColor:colors.ink))
            .environment(\.codexMuted,Color(nsColor:colors.muted))
            .environment(\.codexHover,Color(nsColor:colors.hover))
            .environment(\.codexAccent,Color(nsColor:colors.accent))
            .environment(\.codexRule,Color(nsColor:colors.rule))
            .environment(\.codexFamily,colors.fontFamily)
            .environment(\.codexScale,library.chrome.scale)
    }
}
