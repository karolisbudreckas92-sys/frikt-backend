import WidgetKit
import SwiftUI
import AppIntents

// Widget 2: one of YOUR communities. Long-press the widget > Edit Widget to pick which one.

struct CommunityEntity: AppEntity {
    static var typeDisplayRepresentation = TypeDisplayRepresentation(name: "Community")
    static var defaultQuery = CommunityQuery()

    let id: String        // community id
    let slug: String
    let name: String
    let locked: Bool

    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }

    init(_ j: Joined) { id = j.id; slug = j.slug; name = j.name; locked = j.locked }
}

struct CommunityQuery: EntityQuery {
    func entities(for identifiers: [String]) async throws -> [CommunityEntity] {
        joinedCommunities().filter { identifiers.contains($0.id) }.map(CommunityEntity.init)
    }
    func suggestedEntities() async throws -> [CommunityEntity] {
        joinedCommunities().map(CommunityEntity.init)
    }
    func defaultResult() async -> CommunityEntity? {
        joinedCommunities().first.map(CommunityEntity.init)
    }
}

struct SelectCommunityIntent: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "Community"
    static var description = IntentDescription("Choose which of your communities to show.")

    @Parameter(title: "Community")
    var community: CommunityEntity?
}

struct CommunityEntry: TimelineEntry {
    let date: Date
    let name: String
    let id: String
    let frikts: [Frikt]
    let message: String
}

struct CommunityProvider: AppIntentTimelineProvider {
    private func entry(_ community: CommunityEntity?, frikts: [Frikt] = [], message: String? = nil) -> CommunityEntry {
        CommunityEntry(date: Date(), name: community?.name ?? "FRIKT", id: community?.id ?? "", frikts: frikts,
                       message: message ?? (spanish ? "Elige una comunidad: mantén pulsado el widget y toca Editar widget" : "Pick a community: press and hold the widget, then Edit Widget"))
    }

    func placeholder(in context: Context) -> CommunityEntry {
        CommunityEntry(date: Date(), name: "Gym Bros", id: "", frikts: [
            Frikt(id: "1", title: spanish ? "Alguien que deja las mancuernas sin recoger." : "Someone who leaves the dumbbells lying around.", relates_count: 47),
            Frikt(id: "2", title: spanish ? "Las clases llenas siempre a mi hora." : "Classes always full at my time.", relates_count: 22),
            Frikt(id: "3", title: spanish ? "La música a todo volumen." : "The music at full volume.", relates_count: 19),
        ], message: "")
    }

    func snapshot(for configuration: SelectCommunityIntent, in context: Context) async -> CommunityEntry {
        placeholder(in: context)
    }

    func timeline(for configuration: SelectCommunityIntent, in context: Context) async -> Timeline<CommunityEntry> {
        let chosen = configuration.community ?? joinedCommunities().first.map(CommunityEntity.init)
        guard let community = chosen else { return Timeline(entries: [entry(nil)], policy: .after(nextRefresh())) }
        if community.locked {
            let msg = spanish ? "Comunidad privada: ábrela en FRIKT" : "Private community: open it in FRIKT"
            return Timeline(entries: [entry(community, message: msg)], policy: .after(nextRefresh()))
        }
        let slug = community.slug.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? community.slug
        let result: ([Frikt]?, Int) = await withCheckedContinuation { cont in
            fetchFrikts("/web/communities/\(slug)/frikts?sort=top&limit=3") { list, status in cont.resume(returning: (list, status)) }
        }
        let empty = spanish ? "Aún no hay frikts. ¡Sé el primero!" : "No frikts yet. Be the first!"
        return Timeline(entries: [entry(community, frikts: result.0 ?? [], message: empty)], policy: .after(nextRefresh()))
    }
}

struct CommunityWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "FriktCommunityWidget", intent: SelectCommunityIntent.self, provider: CommunityProvider()) { entry in
            FriktList(header: entry.name, frikts: entry.frikts, message: entry.message,
                      url: entry.id.isEmpty ? "frikt://" : "frikt://community/\(entry.id)")
        }
        .configurationDisplayName(spanish ? "Mi comunidad" : "My community")
        .description(spanish ? "Lo más comentado de una de tus comunidades. Puedes añadir uno por cada comunidad." : "The top frikts of one of your communities. Add one per community.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

@main
struct FriktWidgetBundle: WidgetBundle {
    var body: some Widget {
        GlobalWidget()
        CommunityWidget()
    }
}
