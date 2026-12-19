import SwiftUI

enum OverviewTab:String,CaseIterable {
    case credits="Credits", compare="Compare"
}

struct UsageSegments<Item:RawRepresentable & Hashable>:View where Item.RawValue==String {
    @Binding var selection:Item
    let items:[Item]
    @Environment(\.codexInk) private var ink
    @Environment(\.codexMuted) private var muted
    @Environment(\.codexHover) private var hover
    @Environment(\.codexScale) private var scale
    @Environment(\.colorScheme) private var scheme
    @State private var over:Item?

    var body:some View {
        HStack(spacing:3) {
            ForEach(items,id:\.self) { item in
                let selected=selection==item
                Button {selection=item} label:{
                    Text(verbatim:item.rawValue)
                        .codexFont(size:13,weight:selected ? .semibold:.medium)
                        .foregroundStyle(selected || over==item ? ink:muted)
                        .lineLimit(1).minimumScaleFactor(0.76)
                        .frame(maxWidth:.infinity).frame(height:30*scale)
                        .background(selected ? Color.white.opacity(scheme == .dark ? 0.1:0.92):.clear,
                                    in:RoundedRectangle(cornerRadius:9,style:.continuous))
                        .contentShape(Rectangle())
                }.buttonStyle(.plain)
                    .accessibilityAddTraits(selected ? .isSelected:[])
                    .accessibilityIdentifier("usage.tab."+item.rawValue.lowercased())
                    .onHover { active in
                        if active {over=item}
                        else if over==item {over=nil}
                    }
            }
        }.padding(3).background(hover,in:RoundedRectangle(cornerRadius:12,style:.continuous))
            .accessibilityElement(children:.contain).accessibilityLabel("Usage views")
    }
}

private func creditCount(_ n:Double) -> String {
    if n>0 && n<0.01 {return "<0.01"}
    return n.formatted(.number.precision(.fractionLength(2)).locale(usageLocale))
}

func apiPriceLabel(_ dollars:Double?) -> String {
    guard let dollars,dollars.isFinite,dollars>=0 else {return "—"}
    if dollars>0 && dollars<0.0001 {return "<$0.0001"}
    let digits=dollars>0 && dollars<0.01 ? 4:2
    let amount=dollars.formatted(.currency(code:"USD").precision(.fractionLength(digits)).locale(usageLocale))
    return "≈ "+amount
}

private struct CreditSummary:View {
    let estimate:CreditEstimate
    let usage:Tokens.Count
    @Environment(\.codexMuted) private var muted
    @Environment(\.codexHover) private var hover
    @Environment(\.codexAccent) private var accent
    @Environment(\.codexScale) private var scale
    @Environment(\.colorScheme) private var scheme
    @State private var expanded=false
    @State private var hovering=false

    private var models:String {
        estimate.models.map {slug in
            "GPT-"+slug.split(separator:"-").dropFirst().map{$0.capitalized}.joined(separator:" ")
        }.joined(separator:", ")
    }

    private struct Part {
        let label,detail:String
        let amount:Double
        let tokens:Int?
        let color:Color
    }
    private var parts:[Part] {
        [
            Part(label:"New context",detail:"Uncached input",amount:estimate.uncached,
                 tokens:usage.cached.map {usage.input-$0},color:accent),
            Part(label:"Reused context",detail:"Cached input",amount:estimate.cached,tokens:usage.cached,
                 color:scheme == .dark ? Color(red:0.70,green:0.77,blue:0.85):Color(red:0.23,green:0.33,blue:0.43)),
            Part(label:"Model replies",detail:"Output",amount:estimate.output,tokens:usage.output,
                 color:scheme == .dark ? Color(red:0.47,green:0.55,blue:0.66):Color(red:0.63,green:0.72,blue:0.81))
        ]
    }

    private var totals:some View {
        HStack(alignment:.top,spacing:10) {
            VStack(alignment:.leading,spacing:2) {
                Text("Estimated credits").codexFont(size:12.5,weight:.medium).foregroundStyle(muted)
                Text(verbatim:creditCount(estimate.total)).codexFont(size:23,weight:.semibold)
            }.accessibilityElement(children:.combine)
                .help("Credits measure Codex usage. Your plan can cover this work.")
            Spacer(minLength:0)
            VStack(alignment:.trailing,spacing:2) {
                Text("API equivalent").codexFont(size:12.5,weight:.medium).foregroundStyle(muted)
                Text(verbatim:apiPriceLabel(estimate.apiUSD)).codexFont(size:23,weight:.semibold)
            }.accessibilityElement(children:.combine)
                .accessibilityIdentifier("usage.apiEquivalent")
                .accessibilityLabel("Estimated API equivalent in US dollars")
                .accessibilityValue(estimate.apiUSD==nil ? "Unavailable":apiPriceLabel(estimate.apiUSD))
                .help(estimate.apiUSD==nil ? "API pricing or cache data is missing for part of this chat." :
                    "Estimated cost of the same tokens at standard API prices in USD. For comparison only.")
        }.lineLimit(1).minimumScaleFactor(0.65)
    }

    private func bar(_ categories:[Part]) -> some View {
        let visible=categories.filter{$0.amount>0}
        return GeometryReader { proxy in
            if estimate.total>0 {
                let width=max(0,proxy.size.width-CGFloat(max(0,visible.count-1))*3)
                HStack(spacing:3) {
                    ForEach(visible,id:\.label) { part in
                        RoundedRectangle(cornerRadius:2)
                            .fill(part.color)
                            .frame(width:width*CGFloat(part.amount/estimate.total))
                    }
                }
            } else { Capsule().fill(hover) }
        }.frame(height:10*scale).clipShape(RoundedRectangle(cornerRadius:4))
            .accessibilityHidden(true)
    }

    private func row(_ part:Part) -> some View {
        let ratio=estimate.total>0 ? part.amount/estimate.total:0
        let percentage=ratio>0 && ratio<0.005 ? "<1%" :
            ratio.formatted(.percent.precision(.fractionLength(0)).locale(usageLocale))
        return HStack(spacing:9) {
            RoundedRectangle(cornerRadius:3).fill(part.color).frame(width:9*scale,height:9*scale)
            Text(verbatim:part.label).codexFont(size:13)
            Spacer(minLength:0)
            Text(verbatim:percentage).foregroundStyle(muted).codexFont(size:12.5)
            Text(verbatim:creditCount(part.amount)).codexFont(size:13,weight:.medium)
                .frame(minWidth:52*scale,alignment:.trailing)
        }.lineLimit(1).minimumScaleFactor(0.78).frame(minHeight:30*scale)
            .accessibilityElement(children:.combine)
            .help("\(part.detail) · \(usageCount(part.tokens)) tokens")
    }

    private func rateDetails(_ categories:[Part]) -> some View {
        VStack(alignment:.leading,spacing:0) {
            HStack {
                Text("Type")
                Spacer()
                Text("Tokens")
                if estimate.rates != nil {
                    Text("Credits / 1M").frame(width:96*scale,alignment:.trailing)
                }
            }.foregroundStyle(muted).frame(height:25*scale)
            ForEach(categories.indices,id:\.self) { i in
                let part=categories[i]
                HStack {
                    Text(verbatim:part.detail)
                    Spacer()
                    Text(verbatim:usageCount(part.tokens))
                    if let rates=estimate.rates,rates.indices.contains(i) {
                        Text(verbatim:rates[i].formatted(.number.locale(usageLocale)))
                            .frame(width:96*scale,alignment:.trailing)
                    }
                }.lineLimit(1).minimumScaleFactor(0.7).frame(height:23*scale)
            }
            Text(estimate.apiUSD==nil ? "API pricing or cache data is missing. The credit estimate is still available." :
                "Credits measure Codex usage. The USD estimate shows what the same tokens would cost via the API.")
                .foregroundStyle(muted).fixedSize(horizontal:false,vertical:true).padding(.top,5*scale)
        }.codexFont(size:12).frame(minHeight:126*scale,alignment:.center)
    }

    var body:some View {
        let categories=parts
        ScrollView {
            VStack(alignment:.leading,spacing:0) {
                totals
                if expanded {
                    rateDetails(categories)
                } else {
                    bar(categories).padding(.top,11*scale).padding(.bottom,8*scale)
                    ForEach(categories,id:\.label) {part in row(part)}
                }
                Button {expanded.toggle()} label:{
                    HStack(spacing:5) {
                        Text(verbatim:models+" · Standard rates")
                            .codexFont(size:12).lineLimit(expanded ? nil:1).truncationMode(.middle)
                        Image(systemName:"chevron.down").font(.system(size:10,weight:.medium))
                            .rotationEffect(.degrees(expanded ? 180:0))
                    }.padding(.vertical,6).contentShape(Rectangle())
                }.buttonStyle(.plain).foregroundStyle(hovering || expanded ? Color.primary:muted)
                    .accessibilityIdentifier("usage.rates")
                    .accessibilityValue(expanded ? "Expanded":"Collapsed")
                    .onHover {hovering=$0}.padding(.top,5*scale)
                    .help(expanded ? "Show credit distribution" : "Show token counts and standard credit rates")
            }.monospacedDigit().padding(.horizontal,20).padding(.vertical,6*scale)
        }.scrollBounceBehavior(.basedOnSize)
    }
}

struct UsageOverview:View {
    @ObservedObject var library:Library
    @Environment(\.codexMuted) private var muted
    @Environment(\.codexRule) private var rule
    @Environment(\.codexHover) private var hover
    @Environment(\.codexScale) private var scale
    @State private var overName=false
    @State private var overAdvanced=false

    private var name:String {
        library.readingCounter ? "Updating…" : library.chat?.name ?? "Select chat"
    }
    private var header:some View {
        HStack(spacing:5) {
            Button(action:library.openChats) {
                HStack(spacing:8) {
                    Image(systemName:"bubble.left.and.bubble.right").font(.system(size:13*scale))
                    Text(verbatim:name).codexFont(size:14,weight:.semibold).lineLimit(1)
                    Image(systemName:"chevron.down").font(.system(size:10,weight:.medium)).foregroundStyle(muted)
                }.padding(.horizontal,8).frame(height:32*scale)
                    .background(overName ? hover:.clear,in:RoundedRectangle(cornerRadius:10))
                    .contentShape(Rectangle())
            }.buttonStyle(.plain).onHover {overName=$0}
                .accessibilityLabel("Select chat, "+name).help(name+" · Select chat")
                .disabled(library.asking)
            Spacer(minLength:0)
            TileIcon(name:"xmark",label:"Close",size:32,action:library.closePanel)
        }.padding(.horizontal,10).padding(.top,9*scale)
    }

    private var summary:some View {
        HStack(spacing:5) {
            if library.overview == .compare,let credits=library.credits {
                let amount=creditCount(credits.total)
                Text(verbatim:(amount.hasPrefix("<") ? "" : "≈ ")+amount+" credits")
            } else {
                Text("\(usageCount(library.usage?.chatTotal)) tokens")
            }
            Spacer(minLength:0)
            if let quota=library.weekly {
                HStack(spacing:4) {
                    Text(verbatim:quota.planLabel+" ·")
                    Text(verbatim:quota.usageShare+" this week").fontWeight(.medium)
                }.help(quota.usageSummary).accessibilityLabel(quota.usageSummary)
            } else {
                Text("Weekly share —").help("Waiting for weekly usage data for this chat.")
            }
        }.codexFont(size:13).foregroundStyle(muted).monospacedDigit().lineLimit(1)
            .minimumScaleFactor(0.73).padding(.horizontal,20).padding(.top,9*scale).padding(.bottom,12*scale)
    }

    private var footer:some View {
        VStack(spacing:8) {
            rule.frame(height:1)
            if let issue=library.askIssue {
                Text(verbatim:issue.rawValue).codexFont(size:12).foregroundStyle(muted)
                    .frame(maxWidth:.infinity,alignment:.leading).fixedSize(horizontal:false,vertical:true)
                    .padding(.horizontal,6)
            }
            HStack(spacing:6) {
                Button(action:library.openAdvanced) {
                    HStack(spacing:6) {
                        Image(systemName:"slider.horizontal.3").font(.system(size:13))
                        Text("Advanced")
                    }.padding(.horizontal,10).frame(height:34*scale)
                        .background(overAdvanced ? hover:.clear,in:Capsule()).contentShape(Capsule())
                }.buttonStyle(.plain).onHover {overAdvanced=$0}.disabled(library.asking)
                    .accessibilityIdentifier("usage.advanced")
                    .help("Inspect input, files, commands and outputs")
                Spacer(minLength:0)
                Button(action:library.askForExplanation) {
                    HStack(spacing:6) {
                        if library.asking {ProgressView().controlSize(.small)}
                        Text(library.asking ? "Asking Codex…" : "Explain usage")
                        Image(systemName:"arrow.up.right").font(.system(size:11,weight:.medium)).foregroundStyle(muted)
                    }.padding(.horizontal,14).frame(height:34*scale)
                        .background(hover,in:Capsule()).contentShape(Capsule())
                }.buttonStyle(.plain).disabled(library.asking || library.question==nil)
                    .help("Send a short question with this chat’s usage numbers to Codex.")
                    .accessibilityHint("Sends a question to the active Codex chat")
                    .accessibilityIdentifier("usage.explain")
            }.codexFont(size:13,weight:.medium).lineLimit(1).minimumScaleFactor(0.75)
        }.padding(.horizontal,12).padding(.bottom,12*scale)
    }

    var body:some View {
        VStack(spacing:0) {
            header
            if library.readingCounter || library.chat==nil {
                Text(library.readingCounter ? "Updating token counts…" : library.error ?? "Open a local Codex chat or select one above.")
                    .foregroundStyle(muted).frame(maxWidth:.infinity,alignment:.leading).padding(20)
                Spacer()
            } else {
                summary
                UsageSegments(selection:$library.overview,items:OverviewTab.allCases)
                    .disabled(library.asking).padding(.horizontal,15).padding(.bottom,10*scale)
                if library.overview == .compare {
                    ComparePlans(library:library)
                } else if let estimate=library.credits,let usage=library.usage {
                    CreditSummary(estimate:estimate,usage:usage.total)
                } else {
                    HStack(spacing:8) {
                        if library.loadingBreakdown {ProgressView().controlSize(.small)}
                        Text(library.loadingBreakdown ? "Calculating credits…" :
                            "Credit estimate unavailable. This chat needs complete token counts and known model rates.")
                            .foregroundStyle(muted).fixedSize(horizontal:false,vertical:true)
                    }.frame(maxWidth:.infinity,alignment:.leading).padding(20)
                    Spacer()
                }
                footer
            }
        }.codexFont(size:13).environment(\.locale,usageLocale)
    }
}
