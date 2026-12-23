import WidgetKit
import SwiftUI

// Shared pieces of the FRIKT widgets. They read the same public lists the website uses,
// so no sign-in is needed. The app tells the widget which communities you are in through
// the App Group below.

let appGroup = "group.com.frikt.app"
let api = "https://frikt-backend-production.up.railway.app/api"
let coral = Color(red: 1.0, green: 0.478, blue: 0.349)
let spanish = Locale.preferredLanguages.first?.hasPrefix("es") ?? false

struct Frikt: Decodable, Identifiable {
    let id: String
    let title: String
    let relates_count: Int
}

struct Joined: Decodable {
    let id: String
    let slug: String
    let name: String
    let locked: Bool
    let token: String?   // read-only key for private communities (made by the app)
}

/// The communities the app saved for the widget (empty until the app has opened once).
func joinedCommunities() -> [Joined] {
    guard let raw = UserDefaults(suiteName: appGroup)?.string(forKey: "communities"),
          let data = raw.data(using: .utf8),
          let list = try? JSONDecoder().decode([Joined].self, from: data) else { return [] }
    return list
}

func relateText(_ n: Int) -> String {
    spanish ? (n == 1 ? "1 persona más" : "\(n) personas más") : (n == 1 ? "1 person relates" : "\(n) people relate")
}

func fetchFrikts(_ path: String, token: String? = nil, completion: @escaping ([Frikt]?, Int) -> Void) {
    guard let url = URL(string: api + path) else { completion(nil, 0); return }
    var request = URLRequest(url: url)
    request.timeoutInterval = 15
    if let token = token, !token.isEmpty { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
    URLSession.shared.dataTask(with: request) { data, response, _ in
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        completion(data.flatMap { try? JSONDecoder().decode([Frikt].self, from: $0) }, status)
    }.resume()
}

func nextRefresh() -> Date {
    Calendar.current.date(byAdding: .minute, value: 30, to: Date()) ?? Date().addingTimeInterval(1800)
}

struct FriktRow: View {
    let frikt: Frikt
    let lines: Int
    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(frikt.title)
                .font(.system(size: 14, weight: .semibold))
                .lineLimit(lines)
                .foregroundColor(.primary)
            HStack(spacing: 4) {
                Image(systemName: "heart.fill").font(.system(size: 10)).foregroundColor(coral)
                Text(relateText(frikt.relates_count))
                    .font(.system(size: 11, weight: .medium))
                    .foregroundColor(.secondary)
            }
        }
    }
}

struct WidgetHeader: View {
    let text: String
    var body: some View {
        HStack(spacing: 5) {
            Circle().fill(coral).frame(width: 8, height: 8)
            Text(text)
                .font(.system(size: 11, weight: .bold))
                .textCase(.uppercase)
                .lineLimit(1)
                .foregroundColor(coral)
        }
    }
}

/// One layout for both widgets: a header, then the frikts that fit (or a message).
struct FriktList: View {
    @Environment(\.widgetFamily) var family
    let header: String
    let frikts: [Frikt]
    let message: String
    let url: String

    var body: some View {
        content
            .frame(maxWidth: .infinity, alignment: .leading)
            .widgetURL(URL(string: frikts.first.map { "frikt://problem/\($0.id)" } ?? url))
            .containerBackground(for: .widget) { Color(UIColor.systemBackground) }
    }

    @ViewBuilder var content: some View {
        if frikts.isEmpty {
            VStack(alignment: .leading, spacing: 6) {
                WidgetHeader(text: header)
                Text(message).font(.system(size: 14, weight: .semibold))
                Spacer(minLength: 0)
            }
        } else if family == .systemSmall {
            VStack(alignment: .leading, spacing: 8) {
                WidgetHeader(text: header)
                FriktRow(frikt: frikts[0], lines: 4)
                Spacer(minLength: 0)
            }
        } else {
            VStack(alignment: .leading, spacing: 10) {
                WidgetHeader(text: header)
                ForEach(Array(frikts.prefix(family == .systemMedium ? 2 : 3))) { f in
                    Link(destination: URL(string: "frikt://problem/\(f.id)")!) { FriktRow(frikt: f, lines: 2) }
                }
                Spacer(minLength: 0)
            }
        }
    }
}
