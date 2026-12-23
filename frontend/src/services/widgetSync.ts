import { Platform } from 'react-native';
import { api } from './api';

// Tells the iPhone home screen widget which communities this person is in, so the widget
// can offer them in "Edit Widget". Shared through the App Group (iOS only, never throws).
export const WIDGET_APP_GROUP = 'group.com.frikt.app';

export async function syncWidgetCommunities(communities: any[] | null): Promise<void> {
  if (Platform.OS !== 'ios') return;
  try {
    const { ExtensionStorage } = require('@bacons/apple-targets');
    const clean = (communities || []).filter((c) => c && c.id && c.slug && c.name);
    const list = await Promise.all(
      clean.map(async (c) => {
        // Private communities need a code, so the widget gets its own read-only key for each one
        const locked = c.visibility === 'private' || !!c.requires_code;
        let token: string | null = null;
        if (locked) {
          try {
            token = await api.getWidgetToken(String(c.id));
          } catch (e) {
            token = null;
          }
        }
        return { id: String(c.id), slug: String(c.slug), name: String(c.name), locked, token: token || '' };
      })
    );
    new ExtensionStorage(WIDGET_APP_GROUP).set('communities', JSON.stringify(list));
    ExtensionStorage.reloadWidget();
  } catch (e) {
    // The widget is optional: a missing native module (Expo Go, web) must never break the app
  }
}
