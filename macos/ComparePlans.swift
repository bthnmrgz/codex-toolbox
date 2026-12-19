import SwiftUI

struct PlanComparison: Decodable, Equatable {
    struct Row: Decodable, Equatable {
        let plan: String
        let current: Bool
        let percent: Double
    }
    let model: String
    let rows: [Row]

    static func label(_ amount:Double) -> String {
        if amount>0 && amount<0.01 {return "<0.01%"}
        if amount>100 && amount<100.005 {return ">100%"}
        return amount.formatted(.number.precision(.fractionLength(0...2))
            .locale(Locale(identifier:"en_US")))+"%"
    }
}

struct ComparePlans: View {
    @ObservedObject var library: Library
    @Environment(\.codexInk) private var ink
    @Environment(\.codexMuted) private var muted
    @Environment(\.codexHover) private var hover
    @Environment(\.codexAccent) private var accent
    @Environment(\.codexScale) private var scale
    @Environment(\.colorScheme) private var scheme
    @Environment(\.colorSchemeContrast) private var contrast
    @State private var showingInfo=false
    @State private var hoveringInfo=false

    private func planRow(_ row:PlanComparison.Row) -> some View {
        let percent=PlanComparison.label(row.percent)
        let over=row.percent>100
        let currentInk=contrast == .increased ? ink:accent
        let shade=scheme == .light && contrast != .increased ? -0.12:0.0
        return HStack(spacing:10) {
            HStack(spacing:5) {
                Text(verbatim:row.plan).codexFont(size:13,weight:row.current ? .semibold:.regular)
                if row.current {
                    Image(systemName:"checkmark").font(.system(size:10*scale,weight:.semibold))
                        .foregroundStyle(currentInk).brightness(shade)
                }
            }.frame(width:82*scale,alignment:.leading)
            GeometryReader { proxy in
                let width=proxy.size.width * CGFloat(min(row.percent,100)/100)
                Capsule().fill(hover)
                    .overlay(alignment:.leading) {
                        Capsule().fill(over ? Color.orange:row.current ? accent:ink.opacity(0.48))
                            .frame(width:row.percent>0 ? min(proxy.size.width,max(width,2)):0)
                    }
            }.frame(height:6*scale)
            Text(verbatim:percent).codexFont(size:13,weight:row.current ? .semibold:.medium)
                .monospacedDigit().foregroundStyle(row.current ? currentInk:ink)
                .brightness(row.current ? shade:0)
                .frame(width:72*scale,alignment:.trailing)
        }.lineLimit(1).minimumScaleFactor(0.85).frame(minHeight:(showingInfo ? 23:32)*scale)
            .accessibilityElement(children:.ignore)
            .accessibilityLabel(row.plan+(row.current ? ", current plan":""))
            .accessibilityValue(percent+(over ? ", over limit":""))
            .help(over ? "\(percent) of the weekly allowance exceeds this plan’s limit." :
                "\(percent) of the weekly \(row.plan) allowance")
    }

    private func report(_ comparison:PlanComparison,quota:WeeklyQuota) -> some View {
        VStack(alignment:.leading,spacing:0) {
            HStack(spacing:5) {
                Text("Compare plans").codexFont(size:14,weight:.semibold)
                Spacer(minLength:0)
                Button { showingInfo.toggle() } label:{
                    HStack(spacing:5) {
                        Text("Weekly share").codexFont(size:12.5)
                        Image(systemName:showingInfo ? "info.circle.fill":"info.circle")
                            .font(.system(size:12*scale))
                    }.foregroundStyle(showingInfo ? ink:muted)
                        .padding(.horizontal,5).frame(minHeight:28*scale)
                        .background(hoveringInfo || showingInfo ? hover:.clear,in:RoundedRectangle(cornerRadius:9))
                        .contentShape(Rectangle())
                }.buttonStyle(.plain).onHover { hoveringInfo=$0 }
                    .accessibilityLabel("About the weekly estimates")
                    .accessibilityValue(showingInfo ? "Expanded":"Collapsed")
                    .accessibilityIdentifier("usage.compare.info")
            }.lineLimit(1).minimumScaleFactor(0.8).padding(.bottom,(showingInfo ? 2:6)*scale)
            if showingInfo {
                VStack(alignment:.leading,spacing:5) {
                    Text("These estimates compare the same work on \(comparison.model) using this chat’s share so far.")
                    Text("Unofficial estimates · ModelDial, Dec 2026")
                }.codexFont(size:12).foregroundStyle(muted).fixedSize(horizontal:false,vertical:true)
                    .padding(.bottom,5*scale)
            }
            ForEach(comparison.rows,id:\.plan) {row in planRow(row)}
            HStack(spacing:5) {
                Image(systemName:"clock").font(.system(size:11*scale))
                Text("Estimates · Resets \(quota.usageTime(quota.resetsAt,day:true))")
                    .codexFont(size:12)
            }.foregroundStyle(muted).padding(.top,(showingInfo ? 4:10)*scale).help(quota.usageSummary)
        }
    }

    var body:some View {
        ScrollView {
            Group {
                if library.readingCounter {
                    Text("Updating weekly share…").foregroundStyle(muted)
                } else if library.chat==nil {
                    Text("Open a local Codex chat to compare plans.").foregroundStyle(muted)
                } else if let quota=library.weekly,let comparison=quota.comparison {
                    report(comparison,quota:quota)
                } else if let quota=library.weekly {
                    Text("This chat’s estimated weekly share is \(quota.usageShare). Comparison data is unavailable for this plan or model.").foregroundStyle(muted)
                } else {
                    Text("Estimates will appear once Codex records a change in weekly usage.").foregroundStyle(muted)
                }
            }.frame(maxWidth:.infinity,alignment:.leading)
                .padding(.horizontal,20).padding(.vertical,8*scale)
        }.scrollBounceBehavior(.basedOnSize).codexFont(size:13)
    }
}
