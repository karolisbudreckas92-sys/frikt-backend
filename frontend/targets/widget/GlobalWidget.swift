import WidgetKit
import SwiftUI

// Widget 1: what is bugging people everywhere (the most related frikts of the month).

struct GlobalEntry: TimelineEntry {
    let date: Date
    let frikts: [Frikt]
}

struct GlobalProvider: TimelineProvider {
    private static let sample = [
        Frikt(id: "1", title: spanish ? "El dispensador de papel que da media toalla por tirón." : "The paper towel dispenser that gives you exactly half a paper towel per pull.", relates_count: 14),
        Frikt(id: "2", title: spanish ? "Cada web quiere mandarme notificaciones antes de leer la portada." : "Every website wants to send me notifications before I've read the homepage.", relates_count: 12),
        Frikt(id: "3", title: spanish ? "Los niños llaman a todos los timbres y salen corriendo." : "Kids ring all the doorbells of the building and run.", relates_count: 9),
    ]

    func placeholder(in context: Context) -> GlobalEntry { GlobalEntry(date: Date(), frikts: Self.sample) }
    func getSnapshot(in context: Context, completion: @escaping (GlobalEntry) -> Void) {
        completion(GlobalEntry(date: Date(), frikts: Self.sample))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<GlobalEntry>) -> Void) {
        fetchFrikts("/web/trending?limit=3") { list, _ in
            completion(Timeline(entries: [GlobalEntry(date: Date(), frikts: list ?? [])], policy: .after(nextRefresh())))
        }
    }
}

struct GlobalWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "FriktGlobalWidget", provider: GlobalProvider()) { entry in
            FriktList(header: spanish ? "Lo que molesta hoy" : "Bugging people today",
                      frikts: entry.frikts,
                      message: spanish ? "Abre FRIKT para ver qué molesta hoy" : "Open FRIKT to see what's bugging people",
                      url: "frikt://")
        }
        .configurationDisplayName(spanish ? "Lo que molesta hoy" : "Bugging people today")
        .description(spanish ? "Los frikts que más gente comparte, en todo FRIKT." : "The frikts most people relate to, across FRIKT.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}
