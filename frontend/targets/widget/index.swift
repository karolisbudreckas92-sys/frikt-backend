import WidgetKit
import SwiftUI

// "What's bugging people today": the most related global frikt of the moment.
// It reads the same public list the website uses, so it needs no sign-in.

private let endpoint = URL(string: "https://frikt-backend-production.up.railway.app/api/web/trending?limit=3")!
private let coral = Color(red: 1.0, green: 0.478, blue: 0.349)

struct Frikt: Decodable, Identifiable {
    let id: String
    let title: String
    let relates_count: Int
}

struct Entry: TimelineEntry {
    let date: Date
    let frikts: [Frikt]
}

private let spanish = Locale.preferredLanguages.first?.hasPrefix("es") ?? false
private let strings = (
    header: spanish ? "Lo que molesta hoy" : "Bugging people today",
    relate: { (n: Int) in spanish ? (n == 1 ? "1 persona más" : "\(n) personas más") : (n == 1 ? "1 person relates" : "\(n) people relate") },
    empty: spanish ? "Abre FRIKT para ver qué molesta hoy" : "Open FRIKT to see what's bugging people"
)

struct Provider: TimelineProvider {
    private static let sample = [
        Frikt(id: "1", title: spanish ? "El dispensador de papel que da media toalla por tirón." : "The paper towel dispenser that gives you exactly half a paper towel per pull.", relates_count: 14),
        Frikt(id: "2", title: spanish ? "Cada web quiere mandarme notificaciones antes de leer la portada." : "Every website wants to send me notifications before I've read the homepage.", relates_count: 12),
        Frikt(id: "3", title: spanish ? "Los niños llaman a todos los timbres y salen corriendo." : "Kids ring all the doorbells of the building and run.", relates_count: 9),
    ]

    func placeholder(in context: Context) -> Entry { Entry(date: Date(), frikts: Self.sample) }

    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        completion(Entry(date: Date(), frikts: Self.sample))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        var request = URLRequest(url: endpoint)
        request.timeoutInterval = 15
        URLSession.shared.dataTask(with: request) { data, _, _ in
            let list = data.flatMap { try? JSONDecoder().decode([Frikt].self, from: $0) } ?? []
            let next = Calendar.current.date(byAdding: .minute, value: 30, to: Date()) ?? Date().addingTimeInterval(1800)
            completion(Timeline(entries: [Entry(date: Date(), frikts: list)], policy: .after(next)))
        }.resume()
    }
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
                Text(strings.relate(frikt.relates_count))
                    .font(.system(size: 11, weight: .medium))
                    .foregroundColor(.secondary)
            }
        }
    }
}

struct FriktWidgetView: View {
    @Environment(\.widgetFamily) var family
    let entry: Entry

    var body: some View {
        content
            .widgetURL(URL(string: entry.frikts.first.map { "frikt://problem/\($0.id)" } ?? "frikt://"))
            .containerBackground(for: .widget) { Color(UIColor.systemBackground) }
    }

    @ViewBuilder var content: some View {
        if entry.frikts.isEmpty {
            VStack(alignment: .leading, spacing: 6) {
                header
                Text(strings.empty).font(.system(size: 14, weight: .semibold))
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        } else if family == .systemSmall {
            VStack(alignment: .leading, spacing: 8) {
                header
                FriktRow(frikt: entry.frikts[0], lines: 4)
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            VStack(alignment: .leading, spacing: 10) {
                header
                ForEach(Array(entry.frikts.prefix(family == .systemMedium ? 2 : 3))) { f in
                    Link(destination: URL(string: "frikt://problem/\(f.id)")!) { FriktRow(frikt: f, lines: 2) }
                }
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    var header: some View {
        HStack(spacing: 5) {
            Circle().fill(coral).frame(width: 8, height: 8)
            Text(strings.header)
                .font(.system(size: 11, weight: .bold))
                .textCase(.uppercase)
                .foregroundColor(coral)
        }
    }
}

struct FriktWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "FriktWidget", provider: Provider()) { entry in
            FriktWidgetView(entry: entry)
        }
        .configurationDisplayName("FRIKT")
        .description(strings.header)
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

@main
struct FriktWidgetBundle: WidgetBundle {
    var body: some Widget { FriktWidget() }
}
