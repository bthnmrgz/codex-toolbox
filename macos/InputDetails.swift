import SwiftUI

private let usageLocale=Locale(identifier:"en_US")

enum UsageTab:String,CaseIterable {
    case input="Input", credits="Credits", files="Files", commands="Commands", outputs="Outputs"
}

func usageCount(_ value:Int?) -> String {
    value?.formatted(.number.grouping(.automatic).locale(usageLocale)) ?? "—"
}

private func requests(_ count:Int) -> String {
    "\(usageCount(count)) "+(count==1 ? "request":"requests")
}

private func shareText(_ value:Int,_ total:Int) -> String {
    guard total>0 else {return "—"}
    let share=100*Double(value)/Double(total)
    if share>0 && share<0.1 {return "<0.1%"}
    if share>99.9 && share<100 {return ">99.9%"}
    return share.formatted(.number.precision(.fractionLength(0...1)).locale(usageLocale))+"%"
}

extension WeeklyQuota {
    var usageShare:String {
        let label=PlanComparison.label(chatPercent)
        return label.hasPrefix("<") ? label : "≈"+label
    }
    func usageTime(_ seconds:Int,day:Bool=false) -> String {
        let date=Date(timeIntervalSince1970:TimeInterval(seconds))
        let time=Date.FormatStyle.dateTime.hour().minute().locale(usageLocale)
        return date.formatted(day || !Calendar.current.isDateInToday(date)
            ? time.month(.abbreviated).day():time)
    }
    var usageSummary:String {
        "This chat used an estimated \(usageShare) of your weekly \(planLabel) limit.\nResets \(usageTime(resetsAt,day:true)) · Updated \(usageTime(measuredAt))"
    }
}

enum InputMeasure:String,CaseIterable {
    case all="Total input", fresh="Uncached", cached="Cached"

    func amount(_ input:Int,_ cached:Int?) -> Int? {
        switch self {
        case .all: return input
        case .fresh: return cached.map { input-$0 }
        case .cached: return cached
        }
    }
}

private func activity(_ kind:String) -> String {
    switch kind {
    case "message": return "User message"
    case "command": return "Terminal command"
    case "test": return "Tests and builds"
    case "read": return "File read"
    case "search": return "File search"
    case "edit": return "File edit"
    case "image": return "Image preview"
    case "plugin": return "Plugin call"
    case "web": return "Web search"
    case "agent": return "Subagent activity"
    case "mixed": return "Multiple actions"
    case "tool": return "Other tools"
    case "context": return "Context summary"
    default: return "Other requests"
    }
}

// Activity and turn are two views of the same calls. Show the second
// dimension only for open branches, with each call appearing just once.
struct InputBranch:Identifiable {
    let id,title:String
    let depth,amount,parent,count:Int
    var call:InputCall?
    var expandable:Bool {depth<2 && count>0}
}

extension InputBreakdown {
    private struct Entry {
        let turn,number,value:Int
        let call:InputCall
    }
    func rows(measure:InputMeasure,total:Int,byTurn:Bool,open:Set<String>) -> [InputBranch] {
        var result=[InputBranch]()
        var titles=[String:String]()
        var entries=[Entry]()
        for turn in turns {
            let key="t\(turn.order)"
            titles[key]=turn.label.isEmpty ? "Turn \(turn.order)":"\(turn.order) · \(turn.label)"
            for (index,call) in turn.calls.enumerated() {
                guard let n=measure.amount(call.input,call.cached),n>0 else {continue}
                entries.append(Entry(turn:turn.order,number:index+1,value:n,call:call))
            }
        }
        func appendGroups(_ items:[Entry],_ groupByTurn:Bool,_ prefix:String,_ parent:Int) {
            let depth=prefix.isEmpty ? 0:1
            let groups=Dictionary(grouping:items) { groupByTurn ? "t\($0.turn)":$0.call.kind }
            let sums=groups.mapValues { $0.reduce(0) { $0+$1.value } }
            let keys=groups.keys.sorted { a,b in
                if sums[a] != sums[b] {return sums[a,default:0]>sums[b,default:0]}
                if groupByTurn {return (groups[a]?.first?.turn ?? 0)>(groups[b]?.first?.turn ?? 0)}
                return a<b
            }
            for key in keys {
                guard let children=groups[key],let amount=sums[key] else {continue}
                let id=prefix+key
                result.append(InputBranch(id:id,title:titles[key] ?? activity(key),depth:depth,
                                          amount:amount,parent:parent,count:children.count))
                guard open.contains(id) else {continue}
                if depth==0 {
                    appendGroups(children,!groupByTurn,id+"/",amount)
                } else {
                    for entry in children {
                        result.append(InputBranch(id:id+"/\(entry.number)",title:entry.call.detail.map{"\(entry.number) · "+$0} ?? "Request \(entry.number)",
                            depth:2,amount:entry.value,parent:amount,count:1,call:entry.call))
                    }
                }
            }
        }
        appendGroups(entries,byTurn,"",total)
        let remainder=total-entries.reduce(0) { $0+$1.value }
        if remainder>0 {
            result.append(InputBranch(id:"missing",title:"Unattributed input",depth:0,
                                      amount:remainder,parent:total,count:0))
        }
        return result
    }
}

private struct InputRow:View {
    let row:InputBranch
    let expanded:Bool
    let toggle:()->Void
    @Environment(\.codexMuted) private var muted
    @Environment(\.codexHover) private var hover
    @Environment(\.codexScale) private var scale
    @State private var over=false

    private var label:some View {
        HStack(spacing:7) {
            Image(systemName:row.expandable ? "chevron.right":"circle.fill")
                .font(.system(size:row.expandable ? 10:4,weight:.semibold))
                .rotationEffect(.degrees(expanded ? 90:0))
                .frame(width:10).foregroundStyle(muted)
            VStack(alignment:.leading,spacing:4) {
                HStack(spacing:7) {
                    Text(verbatim:row.title).codexFont(size:13,weight:row.depth==0 ? .medium:.regular)
                        .lineLimit(1).truncationMode(.tail)
                    if let call=row.call,call.at>0 {
                        Text(Date(timeIntervalSince1970:call.at),format:.dateTime.hour().minute().second())
                            .codexFont(size:11.5).foregroundStyle(muted)
                    }
                    Spacer(minLength:0)
                    Text(usageCount(row.amount)).monospacedDigit().fixedSize().codexFont(size:13,weight:.medium)
                    Text(shareText(row.amount,row.parent)).monospacedDigit().codexFont(size:11.5)
                        .foregroundStyle(muted).frame(width:55*scale,alignment:.trailing)
                }
                if let call=row.call {
                    Text("Uncached \(usageCount(call.cached.map {call.input-$0}))  ·  Cached \(usageCount(call.cached))")
                        .codexFont(size:11.5).foregroundStyle(muted).monospacedDigit()
                } else {
                    HStack(spacing:10) {
                        GeometryReader { geo in
                            Capsule().fill(hover)
                            Capsule().fill(Color.accentColor.opacity(row.depth==0 ? 0.78:0.48))
                                .frame(width:max(1,geo.size.width*CGFloat(row.amount)/CGFloat(max(1,row.parent))))
                        }.frame(height:3.5)
                        if row.count>0 {
                            Text(requests(row.count)).codexFont(size:11.5)
                                .foregroundStyle(muted).monospacedDigit()
                        }
                    }
                }
            }
        }.padding(.leading,CGFloat(row.depth)*14*scale+7).padding(.trailing,7).padding(.vertical,7)
        .background(over && row.expandable ? hover:Color.clear,in:RoundedRectangle(cornerRadius:9))
        .contentShape(Rectangle())
    }
    var body:some View {
        if row.expandable {
            Button(action:toggle){label}.buttonStyle(.plain)
                .help(row.title).accessibilityValue(expanded ? "Expanded":"Collapsed")
                .onHover {over=$0}
        } else {label}
    }
}

private func creditCount(_ n:Double) -> String {
    if n>0 && n<0.01 {return "<0.01"}
    return n.formatted(.number.precision(.fractionLength(2)).locale(usageLocale))
}

private struct CreditDetails:View {
    let estimate:CreditEstimate
    let usage:Tokens.Count
    @Environment(\.codexMuted) private var muted
    @Environment(\.codexRule) private var rule
    @Environment(\.codexHover) private var hover
    @Environment(\.codexScale) private var scale

    private var models:String {
        estimate.models.map {slug in
            let parts=slug.split(separator:"-").dropFirst()
            return "GPT-"+parts.map{$0.capitalized}.joined(separator:" ")
        }.joined(separator:", ")
    }

    private func category(_ label:String,_ tokens:Int?,_ amount:Double,_ index:Int) -> some View {
        let share=estimate.total>0 ? min(1,max(0,amount/estimate.total)):0
        return VStack(alignment:.leading,spacing:5) {
            HStack(spacing:5) {
                Text(label).codexFont(size:13,weight:.medium)
                Spacer(minLength:0)
                Text(usageCount(tokens)).monospacedDigit()
                Text(creditCount(amount)).monospacedDigit().codexFont(size:13,weight:.semibold)
                    .frame(width:98*scale,alignment:.trailing)
            }.lineLimit(1).minimumScaleFactor(0.75)
            HStack(spacing:8) {
                GeometryReader { area in
                    Capsule().fill(hover)
                    Capsule().fill(Color.accentColor.opacity(0.78))
                        .frame(width:share>0 ? max(1,area.size.width*CGFloat(share)):0)
                }.frame(height:4)
                Text(share.formatted(.percent.precision(.fractionLength(0...1)).locale(usageLocale)))
                    .monospacedDigit().codexFont(size:12).foregroundStyle(muted)
                    .frame(width:54*scale,alignment:.trailing)
            }
            if let rates=estimate.rates,rates.indices.contains(index) {
                let price=rates[index].formatted(.number.locale(usageLocale))
                Text("\(price) credits per 1M tokens").codexFont(size:12).foregroundStyle(muted)
            }
        }.accessibilityElement(children:.combine)
    }

    var body:some View {
        ScrollView {
            VStack(alignment:.leading,spacing:16) {
                VStack(alignment:.leading,spacing:5) {
                    HStack {
                        Text("Estimated credits").codexFont(size:14,weight:.medium)
                        Spacer()
                        Text(creditCount(estimate.total)).codexFont(size:21,weight:.semibold)
                            .monospacedDigit().lineLimit(1).minimumScaleFactor(0.7)
                    }
                    Text("\(models) · Standard speed").codexFont(size:12).foregroundStyle(muted)
                }
                VStack(spacing:7) {
                    HStack(spacing:5) {
                        Text("Type")
                        Spacer()
                        Text("Tokens")
                        Text("Credits").frame(width:98*scale,alignment:.trailing)
                    }.codexFont(size:12,weight:.medium).foregroundStyle(muted)
                    rule.frame(height:1)
                }
                category("Uncached input",usage.cached.map {usage.input-$0},estimate.uncached,0)
                category("Cached input",usage.cached,estimate.cached,1)
                category("Output",usage.output,estimate.output,2)
                rule.frame(height:1)
                Text("Estimated at standard rates for each model. Your plan may cover this usage. Speed settings and rate changes can affect the actual charge.")
                    .codexFont(size:12).foregroundStyle(muted).fixedSize(horizontal:false,vertical:true)
            }.padding(.horizontal,18).padding(.top,8).padding(.bottom,15)
        }.scrollBounceBehavior(.basedOnSize)
    }
}

struct TokenDetails:View {
    @ObservedObject var library:Library
    @Environment(\.codexInk) private var ink
    @Environment(\.codexMuted) private var muted
    @Environment(\.codexRule) private var rule
    @Environment(\.codexHover) private var hover
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    private var tab:UsageTab {library.tab}
    @State private var hoveredTab:UsageTab?
    @State private var measure=InputMeasure.all
    @State private var byTurn=false
    @State private var open=Set<String>()
    @State private var showLast=false

    private var tabs:some View {
        HStack(spacing:2) {
            ForEach(UsageTab.allCases,id:\.self) { item in
                let selected=tab==item
                Button { library.tab=item } label:{
                    Text(item.rawValue)
                        .codexFont(size:13,weight:selected ? .semibold:.medium)
                        .foregroundStyle(selected || hoveredTab==item ? ink:muted)
                        .lineLimit(1).minimumScaleFactor(0.8)
                        .frame(maxWidth:.infinity).frame(height:30)
                        .background(hover.opacity(selected ? 1:hoveredTab==item ? 0.55:0),
                                    in:RoundedRectangle(cornerRadius:10,style:.continuous))
                        .contentShape(Rectangle())
                }.buttonStyle(.plain)
                    .accessibilityAddTraits(selected ? .isSelected:[])
                    .accessibilityIdentifier("usage.tab."+item.rawValue.lowercased())
                    .onHover { over in
                        if over {hoveredTab=item}
                        else if hoveredTab==item {hoveredTab=nil}
                    }
            }
        }.padding(.horizontal,12).padding(.vertical,6)
            .accessibilityElement(children:.contain).accessibilityLabel("Token views")
    }

    private var chatHeader:some View {
        HStack(spacing:7) {
            Text(verbatim:library.chat?.name ?? "Chat")
                .codexFont(size:14,weight:.medium).lineLimit(1)
            Spacer(minLength:3)
            if let q=library.weekly {
                Text("Weekly share \(q.usageShare)").codexFont(size:12).monospacedDigit()
                    .foregroundStyle(muted).fixedSize().help(q.usageSummary)
                    .accessibilityLabel(q.usageSummary)
            }
        }.padding(.horizontal,18).padding(.top,13).padding(.bottom,5)
    }

    private func metric(_ key:InputMeasure,_ data:Tokens.Count) -> some View {
        let number=key.amount(data.input,data.cached)
        let selected=key==measure
        return Button {
            measure=key
            open.removeAll()
        } label:{
            VStack(alignment:.leading,spacing:4) {
                Text(key.rawValue).codexFont(size:12).lineLimit(1).foregroundStyle(muted)
                Text(usageCount(number)).codexFont(size:15,weight:.semibold)
                    .lineLimit(1).minimumScaleFactor(0.68).monospacedDigit()
            }.frame(maxWidth:.infinity,alignment:.leading)
            .padding(.horizontal,9).padding(.vertical,8)
            .background(selected ? hover:Color.clear,in:RoundedRectangle(cornerRadius:10))
            .contentShape(Rectangle())
        }.buttonStyle(.plain).disabled(number==nil)
            .accessibilityAddTraits(selected ? .isSelected:[])
            .help("Show "+key.rawValue.lowercased()+" tokens")
    }
    private func choice(_ turns:Bool) -> some View {
        Button {
            byTurn=turns
            open.removeAll()
        } label:{
            Text(turns ? "Turns":"Actions").codexFont(size:13,weight:.medium)
                .foregroundStyle(turns==byTurn ? Color.primary:muted)
                .padding(.horizontal,11).frame(height:28)
                .background(turns==byTurn ? hover:Color.clear,in:Capsule())
                .contentShape(Rectangle())
        }.buttonStyle(.plain).accessibilityAddTraits(turns==byTurn ? .isSelected:[])
    }
    private func detail(_ name:String,_ value:Int?) -> some View {
        HStack {
            Text(name).foregroundStyle(muted)
            Spacer(minLength:6)
            Text(usageCount(value)).monospacedDigit().fontWeight(.medium)
        }
    }
    private func header(_ usage:Tokens) -> some View {
        VStack(spacing:10) {
            HStack(spacing:5) {
                Text("Chat total").codexFont(size:13,weight:.medium)
                Text("· Input + output").codexFont(size:12).foregroundStyle(muted)
                Spacer(minLength:4)
                Text(usageCount(usage.chatTotal)).codexFont(size:15,weight:.semibold)
                    .monospacedDigit()
            }.lineLimit(1).minimumScaleFactor(0.75).padding(.horizontal,6)
            HStack(spacing:1) {
                ForEach(InputMeasure.allCases,id:\.self){metric($0,usage.total)}
            }
            Button {
                showLast.toggle()
            } label:{
                HStack(spacing:6) {
                    if let cached=usage.total.cached,usage.total.input>0 {
                        Image(systemName:"arrow.triangle.2.circlepath").font(.system(size:11))
                        Text("Cached \(shareText(cached,usage.total.input))")
                    }
                    Spacer(minLength:0)
                    Text("Last request · \(usageCount(usage.last.input))").monospacedDigit()
                    Image(systemName:"chevron.right").font(.system(size:10,weight:.semibold))
                        .rotationEffect(.degrees(showLast ? 90:0))
                }.codexFont(size:12).foregroundStyle(muted).padding(.horizontal,6).contentShape(Rectangle())
            }.buttonStyle(.plain).help("Last request details")
                .accessibilityValue(showLast ? "Expanded":"Collapsed")
            if showLast {
                VStack(spacing:7) {
                    if let data=library.breakdown,data.unmapped==0,let last=data.turns.last?.calls.last,
                       last.input==usage.last.input {
                        HStack {
                            Text("Previous action").foregroundStyle(muted)
                            Spacer()
                            Text(last.detail ?? activity(last.kind)).lineLimit(1)
                        }
                    }
                    detail("Uncached",usage.last.cached.map {usage.last.input-$0})
                    detail("Cached",usage.last.cached)
                }.padding(.horizontal,6)
            }
        }
    }
    @ViewBuilder private func tree(_ usage:Tokens) -> some View {
        if let data=library.breakdown,let total=measure.amount(usage.total.input,usage.total.cached) {
            HStack(spacing:2) {
                choice(false)
                choice(true)
                Spacer()
                let turnCount=data.turns.count
                let callCount=data.turns.reduce(0){$0+$1.calls.count}
                Text("\(usageCount(turnCount)) \(turnCount==1 ? "turn":"turns") · \(requests(callCount))")
                    .codexFont(size:12).foregroundStyle(muted).padding(.trailing,6)
            }
            Text(byTurn ? "Open a turn to see its actions and individual requests." :
                "Each row shows the full input sent after an action, including chat history.")
                .codexFont(size:12).foregroundStyle(muted).fixedSize(horizontal:false,vertical:true)
                .padding(.horizontal,6)
            if total==0 {
                Text("No input tokens in this category.").foregroundStyle(muted).padding(8)
            } else {
                let rows=data.rows(measure:measure,total:total,byTurn:byTurn,open:open)
                LazyVStack(spacing:0) {
                    ForEach(rows) {row in
                        InputRow(row:row,expanded:open.contains(row.id)) {
                            withAnimation(reduceMotion ? nil:.easeOut(duration:0.1)) {
                                if !open.insert(row.id).inserted {open.remove(row.id)}
                            }
                        }
                    }
                }
            }
        } else if library.loadingBreakdown {
            HStack(spacing:8) {
                ProgressView().controlSize(.small)
                Text("Grouping requests…").foregroundStyle(muted)
            }.padding(8)
        } else {
            Text("Request details are unavailable for this chat.").foregroundStyle(muted).padding(6)
        }
    }
    private func additional(_ usage:Tokens) -> some View {
        VStack(spacing:9) {
            detail("Model output tokens",usage.total.output)
            detail("Context window",usage.window)
            if let q=library.weekly {
                rule.frame(height:1).padding(.vertical,3)
                HStack {
                    Text("Weekly share · \(q.planLabel)")
                    Spacer()
                    Text(q.usageShare).fontWeight(.medium)
                }.help(q.usageSummary)
                HStack {
                    Text("Resets \(q.usageTime(q.resetsAt,day:true))")
                    Spacer(minLength:6)
                    Text("Updated \(q.usageTime(q.measuredAt))")
                }.codexFont(size:12).foregroundStyle(muted)
            } else {
                Text("Not enough data to estimate this chat’s weekly share.").codexFont(size:12).foregroundStyle(muted)
            }
        }.padding(.horizontal,6)
    }
    private var actions:some View {
        VStack(spacing:6) {
            rule.frame(height:1)
            if let issue=library.askIssue {
                Text(issue.rawValue).codexFont(size:12).foregroundStyle(muted)
                    .frame(maxWidth:.infinity,alignment:.leading).fixedSize(horizontal:false,vertical:true)
                    .padding(.horizontal,6)
            }
            HStack(spacing:8) {
                Button(action:library.comparePlans) {
                    HStack(spacing:7) {
                        Image(systemName:"chart.bar").font(.system(size:13,weight:.medium))
                        Text("Compare").codexFont(size:13,weight:.medium)
                    }.frame(maxWidth:.infinity).frame(height:32)
                        .background(hover,in:Capsule()).contentShape(Capsule())
                }.buttonStyle(.plain).disabled(library.asking)
                    .help("Compare this chat’s weekly share across plans")
                    .accessibilityIdentifier("usage.compare")
                if library.question != nil || library.loadingBreakdown || library.asking || library.askIssue != nil {
                    Button(action:library.askForExplanation) {
                        HStack(spacing:7) {
                            if library.asking {ProgressView().controlSize(.small)}
                            else {Image(systemName:"bubble.left").font(.system(size:13,weight:.medium))}
                            Text(library.asking ? "Asking Codex…" : "Explain usage").codexFont(size:13,weight:.medium)
                            Image(systemName:"arrow.up.right").font(.system(size:11,weight:.medium)).foregroundStyle(muted)
                        }.frame(maxWidth:.infinity).frame(height:32)
                            .background(hover,in:Capsule()).contentShape(Capsule())
                    }.buttonStyle(.plain).disabled(library.asking || library.question==nil)
                        .help("Send a short question with this chat’s usage numbers to Codex.")
                        .accessibilityHint("Sends a question to the active Codex chat")
                        .accessibilityIdentifier("usage.explain")
                }
            }
        }.padding(.horizontal,12).padding(.bottom,10)
    }

    private var input:some View {
        ScrollView {
            VStack(alignment:.leading,spacing:11) {
                if let usage=library.usage {
                    header(usage)
                    rule.frame(height:1).padding(.horizontal,6)
                    tree(usage)
                    rule.frame(height:1).padding(.horizontal,6)
                    additional(usage)
                } else {
                    Text("No token usage recorded yet.").foregroundStyle(muted)
                }
            }.frame(maxWidth:.infinity,alignment:.leading)
                .padding(.horizontal,12).padding(.top,8).padding(.bottom,15)
        }.scrollBounceBehavior(.basedOnSize)
    }
    var body:some View {
        VStack(spacing:0) {
            HStack(spacing:8) {
                TileIcon(name:"bubble.left.and.bubble.right",label:"Select chat",action:library.openChats)
                Text("Token usage").codexFont(size:14,weight:.semibold)
                Spacer()
                if tab != .credits,let estimate=library.credits {
                    Button {library.tab = .credits} label:{
                        HStack(spacing:5) {
                            Text("Est. \(creditCount(estimate.total)) credits")
                                .codexFont(size:12,weight:.medium).monospacedDigit()
                            Image(systemName:"chevron.right").font(.system(size:10))
                        }.padding(.horizontal,8).frame(height:25)
                            .background(hover.opacity(0.7),in:Capsule())
                    }.buttonStyle(.plain).help("Estimated credits at standard speed")
                }
                TileIcon(name:"xmark",label:"Close",action:library.closePanel)
            }.padding(.horizontal,10).frame(height:44)
            tabs
            rule.frame(height:1).padding(.horizontal,12)
            if library.readingCounter || library.chat==nil {
                Text(library.readingCounter ? "Updating token counts…" : library.error ?? "Open a local Codex chat or select one above.")
                    .foregroundStyle(muted).frame(maxWidth:.infinity,alignment:.leading).padding(18)
                Spacer()
            } else {
                chatHeader
                if tab == .input {
                    input
                } else if tab == .credits {
                    if let estimate=library.credits,let usage=library.usage {
                        CreditDetails(estimate:estimate,usage:usage.total)
                    } else {
                        HStack(spacing:8) {
                            if library.loadingBreakdown {ProgressView().controlSize(.small)}
                            Text(library.loadingBreakdown ? "Calculating credits…" :
                                "Credit estimate unavailable. Every request needs a known model rate and complete token counts.")
                                .foregroundStyle(muted).fixedSize(horizontal:false,vertical:true)
                        }.frame(maxWidth:.infinity,alignment:.leading).padding(18)
                        Spacer()
                    }
                } else {
                    SourceDetails(library:library,tab:tab).id(tab.rawValue+(library.chat?.id ?? ""))
                }
                actions
            }
        }.codexFont(size:13).environment(\.locale,usageLocale)
    }
}
