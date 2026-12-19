import SwiftUI

struct SourceRun:Decodable {
    struct File:Decodable {let key,name:String}
    let at:Double
    let label:String
    let failed,truncated,attributed:Bool
    let files:[File]
    let range:String?
    let commandTokens:Int
    let outputTokens:Int?
}

struct SourceGroup:Identifiable {
    struct Entry:Identifiable {
        let id:Int
        let run:SourceRun
        let count:Int
        let tokens:Int?
        let shared:Bool
    }
    let id:String
    var title:String
    var entries=[Entry]()
    var count=0,shared=0,missing=0
    var tokens:Int?

    mutating func add(_ entry:Entry) {
        entries.append(entry)
        count+=entry.count
        if let n=entry.tokens {tokens=(tokens ?? 0)+n}
        else if entry.shared {shared+=entry.count}
        else {missing+=entry.count}
    }
    var notes:String {
        [shared>0 ? "\(usageCount(shared)) shared":nil,
         missing>0 ? "\(usageCount(missing)) unavailable":nil].compactMap{$0}.joined(separator:" · ")
    }
}

// Group on the helper's decoding queue. A recorded output is counted at most
// once per view, even if a command reads the same file more than once.
struct SourceReport:Decodable {
    let files,commands,outputs:[SourceGroup]
    let skipped:Int
    private enum CodingKeys:CodingKey {case items,skipped}

    init(from decoder:Decoder) throws {
        let data=try decoder.container(keyedBy:CodingKeys.self)
        skipped=try data.decode(Int.self,forKey:.skipped)
        let runs=try data.decode([SourceRun].self,forKey:.items)
        var byFile=[String:SourceGroup](),byCommand=[String:SourceGroup](),byOutput=[String:SourceGroup]()
        for (i,run) in runs.enumerated() {
            let name=run.label
            byCommand[name,default:SourceGroup(id:name,title:name)].add(
                .init(id:i,run:run,count:1,tokens:run.commandTokens,shared:false))
            byOutput[name,default:SourceGroup(id:name,title:name)].add(
                .init(id:i,run:run,count:1,tokens:run.outputTokens,shared:false))
            for (key,reads) in Dictionary(grouping:run.files,by:\.key) {
                guard let first=reads.first else {continue}
                byFile[key,default:SourceGroup(id:key,title:first.name)].add(
                    .init(id:i,run:run,count:reads.count,tokens:run.attributed ? run.outputTokens:nil,
                          shared:!run.attributed && run.outputTokens != nil))
            }
        }
        // Keep distinct files with equal basenames separate without exposing paths.
        var ordered=byFile.values.sorted{$0.entries[0].id<$1.entries[0].id}
        for ids in Dictionary(grouping:ordered.indices,by:{ordered[$0].title}).values where ids.count>1 {
            for (n,index) in ids.enumerated() {ordered[index].title+=" #\(n+1)"}
        }
        files=ordered
        commands=Array(byCommand.values)
        outputs=Array(byOutput.values)
    }
    func groups(_ tab:UsageTab) -> [SourceGroup] {
        switch tab {
        case .files:return files
        case .commands:return commands
        case .outputs:return outputs
        case .input,.credits:return []
        }
    }
}

private struct SourceRow:View {
    let group:SourceGroup
    let tab:UsageTab
    @Environment(\.codexHover) private var hover
    @Environment(\.codexMuted) private var muted
    @Environment(\.codexScale) private var scale
    @State private var over=false
    @State private var limit=0

    private func detail(_ entry:SourceGroup.Entry) -> some View {
        let run=entry.run
        let date=Date(timeIntervalSince1970:run.at)
        let time=Date.FormatStyle.dateTime.hour().minute().second().locale(Locale(identifier:"en_US"))
        let stamp=run.at<=0 ? "Unknown time" : date.formatted(Calendar.current.isDateInToday(date) ? time:time.month(.abbreviated).day())
        let lines=run.range.map{"lines "+$0}
        let source=tab == .files ? run.label : run.files.map(\.name).joined(separator:", ")
        let notes=[source.isEmpty ? nil:source,lines,entry.count>1 ? "\(entry.count) reads":nil,
                   tab == .outputs && !run.attributed && !run.files.isEmpty ? "Shared":nil,
                   run.failed ? "Failed":nil,run.truncated && tab != .commands ? "Truncated":nil]
            .compactMap{$0}.joined(separator:" · ")
        return HStack(spacing:8) {
            VStack(alignment:.leading,spacing:2) {
                Text("#\(usageCount(entry.id+1)) · "+stamp).monospacedDigit()
                if !notes.isEmpty {
                    Text(verbatim:notes).lineLimit(2).truncationMode(.middle).help(notes)
                }
            }
            Spacer(minLength:2)
            Text(entry.shared ? "Shared":entry.tokens==nil ? "Unavailable":usageCount(entry.tokens))
                .monospacedDigit().fixedSize()
        }.codexFont(size:12).foregroundStyle(muted)
            .padding(.leading,26).padding(.trailing,9).padding(.vertical,5)
    }

    var body:some View {
        VStack(spacing:0) {
            Button {limit=limit==0 ? 10:0} label:{
                HStack(spacing:8) {
                    Image(systemName:limit>0 ? "chevron.down":"chevron.right")
                        .font(.system(size:10,weight:.medium)).foregroundStyle(muted).frame(width:10)
                    VStack(alignment:.leading,spacing:2) {
                        Text(verbatim:group.title).lineLimit(1).truncationMode(.middle).help(group.title)
                        if !group.notes.isEmpty {
                            Text(group.notes).codexFont(size:11).foregroundStyle(muted)
                        }
                    }.frame(maxWidth:.infinity,alignment:.leading)
                    Text(usageCount(group.count)).monospacedDigit().foregroundStyle(muted)
                        .frame(width:58*scale,alignment:.trailing)
                    Text(usageCount(group.tokens)).monospacedDigit()
                        .codexFont(size:13,weight:.medium).lineLimit(1).minimumScaleFactor(0.7)
                        .frame(width:98*scale,alignment:.trailing)
                }.padding(.horizontal,9).padding(.vertical,9)
                    .background(hover.opacity(over || limit>0 ? 1:0),in:RoundedRectangle(cornerRadius:9))
                    .contentShape(Rectangle())
            }.buttonStyle(.plain).onHover{over=$0}
                .accessibilityHint(limit==0 ? "Show individual runs":"Hide individual runs")
            if limit>0 {
                ForEach(group.entries.reversed().prefix(limit)) {entry in detail(entry)}
                if group.entries.count>limit {
                    Button("Show more") {limit+=20}.buttonStyle(.plain)
                        .codexFont(size:12,weight:.medium).padding(8)
                }
            }
        }
    }
}

struct SourceDetails:View {
    @ObservedObject var library:Library
    let tab:UsageTab
    @Environment(\.codexMuted) private var muted
    @Environment(\.codexRule) private var rule
    @Environment(\.codexHover) private var hover
    @Environment(\.codexScale) private var scale
    @State private var query=""
    @State private var sortByCount=false

    private func explanation(_ groups:[SourceGroup],skipped:Int) -> String {
        let shared=groups.reduce(0){$0+$1.shared}
        let missing=groups.reduce(0){$0+$1.missing}
        var text:String
        switch tab {
        case .files:
            text="File tokens are included in Outputs."
            if shared>0 {
                text+=" \(usageCount(shared)) shared read\(shared==1 ? "":"s") counted only there."
            }
        case .commands:text="Command text only. Match run numbers with Outputs. Arguments are hidden."
        case .outputs:text="Recorded results include file reads and errors. Match run numbers with Commands."
        case .input,.credits:return ""
        }
        if missing>0 {text+=" Unavailable results are excluded."}
        if skipped>0 {text+=" Skipped records: \(usageCount(skipped))."}
        return text
    }
    private func sortButton(_ label:String,count:Bool) -> some View {
        Button {sortByCount=count} label:{
            HStack(spacing:3) {
                if sortByCount==count {Image(systemName:"arrow.down").font(.system(size:10))}
                Text(label)
            }.frame(width:(count ? 58:98)*scale,alignment:.trailing).contentShape(Rectangle())
        }.buttonStyle(.plain).accessibilityHint("Sort by "+label.lowercased())
    }
    private func table(_ groups:[SourceGroup],skipped:Int) -> some View {
        let reads=groups.reduce(0){$0+$1.count}
        let known=groups.compactMap(\.tokens)
        let total=known.isEmpty ? "—":"≈"+usageCount(known.reduce(0,+))
        let files=tab == .files
        let info=files ? "\(usageCount(groups.count)) file\(groups.count==1 ? "":"s") · \(usageCount(reads)) read\(reads==1 ? "":"s")" :
            "\(usageCount(reads)) run\(reads==1 ? "":"s")"
        let shown=groups.filter{query.isEmpty || $0.title.localizedCaseInsensitiveContains(query)}
            .sorted {a,b in
                if sortByCount && a.count != b.count {return a.count>b.count}
                if a.tokens != b.tokens {return (a.tokens ?? -1)>(b.tokens ?? -1)}
                if a.count != b.count {return a.count>b.count}
                return a.title.localizedStandardCompare(b.title) == .orderedAscending
            }
        return VStack(alignment:.leading,spacing:0) {
            VStack(alignment:.leading,spacing:7) {
                HStack {
                    Text(info).codexFont(size:13)
                    Spacer(minLength:3)
                    Text(total+" tokens").codexFont(size:15,weight:.semibold).monospacedDigit()
                        .help("Estimated from recorded text, not billed input.")
                }.lineLimit(1).minimumScaleFactor(0.75)
                Text(explanation(groups,skipped:skipped)).codexFont(size:12).foregroundStyle(muted)
                    .fixedSize(horizontal:false,vertical:true)
            }.padding(.horizontal,7).padding(.vertical,9)
            if !groups.isEmpty {
                HStack(spacing:7) {
                    Image(systemName:"magnifyingglass").foregroundStyle(muted)
                    TextField(files ? "Find a file":"Find a command",text:$query).textFieldStyle(.plain)
                    if !query.isEmpty {
                        Button {query=""} label:{Image(systemName:"xmark.circle.fill")}
                            .foregroundStyle(muted).buttonStyle(.plain).accessibilityLabel("Clear search")
                    }
                }.padding(.horizontal,10).padding(.vertical,7)
                    .background(hover.opacity(0.65),in:RoundedRectangle(cornerRadius:10))
                HStack(spacing:8) {
                    Text(files ? "File":"Command").frame(maxWidth:.infinity,alignment:.leading)
                    sortButton(files ? "Reads":"Runs",count:true)
                    sortButton("Tokens",count:false)
                }.padding(9).codexFont(size:12,weight:.medium).foregroundStyle(muted)
                rule.frame(height:1)
            }
            ScrollView {
                LazyVStack(spacing:1) {
                    if shown.isEmpty {
                        Text(!groups.isEmpty ? "No matches." : files ? "No file reads recorded in this chat." : "No commands recorded in this chat.")
                            .foregroundStyle(muted).padding(16)
                    }
                    ForEach(shown) {group in SourceRow(group:group,tab:tab)}
                }.padding(.top,4).padding(.bottom,10)
            }.scrollBounceBehavior(.basedOnSize)
        }.padding(.horizontal,12)
    }
    var body:some View {
        if let report=library.sources {
            table(report.groups(tab),skipped:report.skipped)
        } else {
            HStack(spacing:8) {
                if library.loadingSources {ProgressView().controlSize(.small)}
                Text(library.loadingSources ? "Counting recorded text…":"Command records are unavailable for this chat.")
                    .foregroundStyle(muted)
            }.frame(maxWidth:.infinity,alignment:.leading).padding(18)
            Spacer()
        }
    }
}
