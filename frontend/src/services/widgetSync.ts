import { Platform } from 'react-native';

// Tells the iPhone home screen widget which communities this person is in, so the widget
// can offer them in "Edit Widget". Shared through the App Group (iOS only, never throws).
export const WIDGET_APP_GROUP = 'group.com.frikt.app';

export function syncWidgetCommunities(communities: any[] | null): void {
  if (Platform.OS !== 'ios') return;
  try {
    const { ExtensionStorage } = require('@bacons/apple-targets');
    const list = (communities || [])
      .filter((c) => c && c.id && c.slug && c.name)
      .map((c) => ({
        id: String(c.id),
        slug: String(c.slug),
        name: String(c.name),
        // Private communities need an access code, so the widget can't read them
        locked: c.visibility === 'private' || !!c.requires_code,
      }));
    new ExtensionStorage(WIDGET_APP_GROUP).set('communities', JSON.stringify(list));
    ExtensionStorage.reloadWidget();
  } catch (e) {
    // The widget is optional: a missing native module (Expo Go, web) must never break the app
  }
}
