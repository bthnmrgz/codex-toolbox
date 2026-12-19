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
    @Environment(\.codexRule) private var rule

    private func planRow(_ row:PlanComparison.Row) -> some View {
        let percent=PlanComparison.label(row.percent)
        let over=row.percent>100
        return VStack(spacing:10) {
            HStack(spacing:8) {
                Text(verbatim:row.plan).codexFont(size:14,weight:row.current ? .semibold:.medium)
                if row.current {
                    Text("Current").codexFont(size:11.5,weight:.medium)
                        .padding(.horizontal,7).frame(height:21).background(hover,in:Capsule())
                }
                Spacer(minLength:4)
                if over {
                    Text("Over limit").codexFont(size:11.5).foregroundStyle(muted)
                }
                Text(verbatim:percent).codexFont(size:15,weight:.semibold).monospacedDigit()
            }.frame(minHeight:21)
            GeometryReader { proxy in
                let width=proxy.size.width * CGFloat(min(row.percent,100)/100)
                Capsule().fill(hover)
                    .overlay(alignment:.leading) {
                        Capsule().fill(over ? Color.orange:ink.opacity(row.current ? 0.98:0.58))
                            .frame(width:row.percent>0 ? max(width,2):0)
                    }
            }.frame(height:6)
        }.accessibilityElement(children:.combine)
    }

    private func report(_ comparison:PlanComparison,quota:WeeklyQuota) -> some View {
        VStack(alignment:.leading,spacing:0) {
            Text("Weekly share").codexFont(size:19,weight:.semibold)
            Text("How much of each plan’s weekly limit this chat would use.")
                .codexFont(size:13).foregroundStyle(muted).fixedSize(horizontal:false,vertical:true)
                .padding(.top,6)
            VStack(spacing:24) {
                ForEach(comparison.rows,id:\.plan) {row in planRow(row)}
            }.padding(.vertical,26)
            rule.frame(height:1)
            VStack(alignment:.leading,spacing:8) {
                HStack {
                    Text("This week").codexFont(size:13,weight:.medium)
                    Spacer()
                    Text("Resets \(quota.usageTime(quota.resetsAt,day:true))").codexFont(size:12)
                        .foregroundStyle(muted)
                }
                Text("The current plan shows this chat’s estimated share so far. Other plans assume the same work on \(comparison.model).")
                    .fixedSize(horizontal:false,vertical:true)
                Text("ModelDial · Dec 2026 · Unofficial estimates").codexFont(size:11.5)
            }.foregroundStyle(muted).padding(.top,18)
        }
    }

    var body:some View {
        VStack(spacing:0) {
            HStack(spacing:8) {
                TileIcon(name:"chevron.left",label:"Back",action:library.back)
                Text("Compare plans").codexFont(size:14,weight:.semibold)
                Spacer()
                TileIcon(name:"xmark",label:"Close",action:library.closePanel)
            }.padding(.horizontal,10).frame(height:44)
            rule.frame(height:1).padding(.horizontal,12)
            ScrollView {
                VStack(alignment:.leading,spacing:16) {
                    if library.readingCounter {
                        Text("Updating weekly share…").foregroundStyle(muted)
                    } else if let chat=library.chat {
                        Label(chat.name,systemImage:"bubble.left")
                            .codexFont(size:13).lineLimit(1).foregroundStyle(muted)
                        if let quota=library.weekly,let comparison=quota.comparison {
                            report(comparison,quota:quota)
                        } else if let quota=library.weekly {
                            Text("This chat’s estimated weekly share is \(quota.usageShare). We don’t have comparison data for this plan or model.")
                        } else {
                            Text("There isn’t enough usage data for this week yet. Estimates appear once Codex records a change in weekly usage.")
                        }
                    } else {
                        Text("Open a local Codex chat to compare plans.").foregroundStyle(muted)
                    }
                }.frame(maxWidth:.infinity,alignment:.leading).padding(20)
            }.scrollBounceBehavior(.basedOnSize)
        }.codexFont(size:13)
    }
}
