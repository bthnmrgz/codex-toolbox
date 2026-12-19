import SwiftUI
import AppKit

private let turkish = Locale(identifier:"tr_TR")
func countText(_ value: Int?) -> String {
    guard let value else { return "—" }
    return value.formatted(.number.grouping(.automatic).locale(turkish))
}

struct TileIcon: View {
    @Environment(\.codexHover) private var tint
    @Environment(\.codexInk) private var ink
    let name: String
    let label: String
    var selected = false
    var size:CGFloat = 30
    let action: () -> Void
    @State private var hover = false
    var body: some View {
        Button(action: action) {
            Image(systemName: name).font(.system(size:13,weight:.medium))
                .frame(width:size,height:size).contentShape(Rectangle())
                .background(hover ? ink.opacity(0.09):selected ? tint:.clear,in:Circle())
        }.buttonStyle(.plain).foregroundStyle(ink.opacity(selected ? 1:0.84)).help(label).accessibilityLabel(label)
            .accessibilityAddTraits(selected ? .isSelected : [])
            .onHover { hover = $0 }
    }
}

extension WeeklyQuota {
    var chatText:String {
        if chatPercent>0 && chatPercent<0.1 {return "<%0,1"}
        let percentage=chatPercent.formatted(.number.precision(.fractionLength(0...1)).locale(turkish))
        return "≈%"+percentage
    }
    var planLabel:String {
        if let label=comparison?.rows.first(where:{$0.current})?.plan {return label}
        switch plan?.lowercased() {
        case "promax","pro_max","pro-max","pro max": return "Pro Max"
        case "free","go","plus","pro","team","business","enterprise","edu": return plan?.capitalized ?? "Codex"
        default: return "Codex"
        }
    }
    private func localTime(_ seconds:Int,includeDay:Bool) -> String {
        let date=Date(timeIntervalSince1970:TimeInterval(seconds))
        let style=Date.FormatStyle.dateTime.hour().minute().locale(turkish)
        return date.formatted(includeDay || !Calendar.current.isDateInToday(date)
            ? style.day().month(.abbreviated) : style)
    }
    var resetText:String { localTime(resetsAt,includeDay:true) }
    var measuredText:String { localTime(measuredAt,includeDay:false) }
    var summary:String {
        "Bu sohbetin haftalık kotadaki tahmini payı · \(chatText)\n\(planLabel) · Yenilenme \(resetText) · Son ölçüm \(measuredText)"
    }
}

private struct ChatRow: View {
    @Environment(\.codexMuted) private var muted
    @Environment(\.codexHover) private var hover
    @State private var hovered = false
    let chat: Chat
    let selected: Bool
    let action: () -> Void

    var body: some View {
        Button(action:action) {
            HStack {
                VStack(alignment:.leading,spacing:4) {
                    Text(verbatim:chat.name).codexFont(size:13,weight:.medium)
                        .lineLimit(2).multilineTextAlignment(.leading)
                    if chat.updated > 0 {
                        Text(Date(timeIntervalSince1970:chat.updated / 1000),format:.dateTime.month().day().year().hour().minute())
                            .codexFont(size:11).foregroundStyle(muted)
                    }
                }
                Spacer()
                if selected { Image(systemName:"checkmark").foregroundStyle(Color.accentColor) }
            }
            .padding(.horizontal,10).padding(.vertical,8)
            .background(hovered || selected ? hover : .clear,in:RoundedRectangle(cornerRadius:10))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
        .onHover { hovered = $0 }
    }
}

struct ChatOptions: View {
    @ObservedObject var library: Library
    @Environment(\.codexMuted) private var muted
    @Environment(\.codexHover) private var hover
    @FocusState private var searching: Bool

    private var search: some View {
        HStack(spacing:7) {
            Image(systemName:"magnifyingglass").foregroundStyle(muted)
            TextField("Search chats",text:$library.chatSearch)
                .textFieldStyle(.plain).focused($searching)
                .onChange(of:library.chatSearch) { _,_ in library.findChats() }
            if !library.chatSearch.isEmpty {
                Button {
                    library.chatSearch = ""
                    searching = true
                } label: {
                    Image(systemName:"xmark.circle.fill").foregroundStyle(muted)
                }.buttonStyle(.plain).accessibilityLabel("Clear search")
            }
        }
        .padding(.horizontal,10).frame(height:34)
        .background(hover.opacity(0.6),in:RoundedRectangle(cornerRadius:10))
        .overlay {
            if searching { RoundedRectangle(cornerRadius:10).stroke(Color.accentColor) }
        }
    }

    var body: some View {
        VStack(alignment:.leading,spacing:10) {
            HStack(spacing:8) {
                TileIcon(name:"chevron.left",label:"Back",action:library.back)
                Text("Track a chat").codexFont(size:14,weight:.semibold)
                Spacer()
                TileIcon(name:"arrow.clockwise",label:"Refresh chats",action:library.findChats)
                TileIcon(name:"xmark",label:"Close",action:library.closePanel)
            }.frame(height:44)
            Button(action:library.followCodex) {
                HStack(spacing:9) {
                    Image(systemName:"arrow.triangle.2.circlepath")
                    Text("Follow the active chat").fontWeight(.medium)
                    Spacer()
                    if library.followsCodex { Image(systemName:"checkmark") }
                }
                .padding(10).background(hover,in:RoundedRectangle(cornerRadius:10))
                .contentShape(Rectangle())
            }.buttonStyle(.plain).accessibilityAddTraits(library.followsCodex ? .isSelected : [])
            Text("Or pin the counter to a chat until you restart the app.")
                .codexFont(size:12).foregroundStyle(muted).fixedSize(horizontal:false,vertical:true)
            search
            if library.loadingChats {
                HStack(spacing:8) {
                    ProgressView().controlSize(.small)
                    Text("Loading chats…").foregroundStyle(muted)
                }.padding(10)
            } else if library.chats.isEmpty {
                Text(library.chatError ?? "No chats found.").foregroundStyle(muted).padding(10)
            } else {
                ScrollView {
                    LazyVStack(alignment:.leading,spacing:2) {
                        ForEach(library.chats) { chat in
                            ChatRow(chat:chat,selected:library.fixedThread == chat.id) {
                                library.choose(chat)
                            }
                        }
                    }
                }.scrollBounceBehavior(.basedOnSize)
            }
        }.codexFont(size:13).padding(.horizontal,12).padding(.bottom,12)
    }
}

struct Content: View {
    @Environment(\.codexPaper) private var paper
    @Environment(\.codexInk) private var ink
    @Environment(\.colorSchemeContrast) private var contrast
    @ObservedObject var library: Library

    var body: some View {
        let shape = RoundedRectangle(cornerRadius:22,style:.continuous)
        Group {
            switch library.screen {
            case .usage: UsageOverview(library:library).id(library.chat?.id)
            case .chats: ChatOptions(library:library)
            case .advanced: TokenDetails(library:library).id(library.chat?.id)
            }
        }
        .frame(maxWidth:.infinity,maxHeight:.infinity,alignment:.topLeading)
        .foregroundStyle(ink)
        .background(paper)
        .clipShape(shape)
        .overlay {
            if contrast == .increased {
                shape.strokeBorder(ink.opacity(0.4),lineWidth:1).allowsHitTesting(false)
            }
        }
        .environment(\.locale,Locale(identifier:"en_US"))
    }
}
