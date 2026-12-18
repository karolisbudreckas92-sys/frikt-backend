# Languages: English and Spanish

FRIKT's interface works in **English** (`en`, the default and the fallback) and **Spanish** (`es`).
Only the interface is translated: buttons, menus, titles, errors, notifications, emails.
**What people write (frikts, comments, community names and descriptions) is shown exactly as
written, never translated.**

## Which language a person sees

1. Signed in: the language of the account (`language` in the user, saved on the server).
2. Not signed in: the one picked on this device, else the phone's (Spanish phones get Spanish,
   everything else English).
3. Changing it (Settings → Language, or the picker on the sign-up screen) updates the app at once.

On the website (frikt.com) a visitor sees: the language picked with the `EN` / `ES` button in the
header (saved in the browser), else the language of the community they are looking at, else the
browser's (Spanish browsers get Spanish, everything else English). The website sends the language
it shows in `Accept-Language` too, and a guest created from the website keeps it.

The app sends the language it is showing in the `Accept-Language` header of every request, so the
server answers error messages, badges, categories and the daily theme in that language. Push
notifications and emails are written in the language of **the person who receives them**.

## Where the texts live

| What | Where |
|---|---|
| App screens, buttons, alerts | `frontend/src/i18n/en.json` and `es.json` (bundled in the app) |
| Push notifications, notification list, emails | `backend/i18n.py` (`MESSAGES`, English and Spanish side by side) |
| API errors, badges, categories, daily themes | `backend/i18n_content.py` |
| Spanish blocked words (moderation) | `backend/moderation/blocked_words_es.txt` |
| iOS permission texts (camera, photos) | `frontend/locales/en.json` and `es.json` |
| Website texts (frikt.com) | `src/i18n/en.json` and `es.json` in the website repository (`signal-foundry-landing`); see its `LANGUAGES.md` |

All of them are plain text: to change a Spanish sentence, edit it there.

## Rules

- Never write text for people straight into a screen. Use `t('group.key')` and add the text to
  **both** `en.json` and `es.json`. Numbers go in variables (`{{count}}`), never glued with `+`;
  counts that change the word use `key_one` / `key_other`.
- `npm run check:i18n` (in `frontend/`) fails if a text is missing in one language, if the
  `{{variables}}` differ, if a `t('...')` key does not exist or if English is written in the code.
  Run it before every build. `npm run check:i18n -- --prune` removes texts nobody uses.
- The admin panel and the Privacy Policy / Terms text stay in English on purpose.
- Spanish style: neutral (Spain and Latin America), "tú", sentence case ("Invitar gente"), no
  regional slang. Brand words are never translated: **FRIKT**, **Frikt / Frikts**.

## Glossary (Spanish)

| English | Español |
|---|---|
| I Relate (button) | Me pasa |
| N relate | A N personas les pasa |
| Post a Frikt | Publicar un Frikt |
| Community / Communities | Comunidad / Comunidades |
| Invite People | Invitar gente |
| Joined (state) / Join | Miembro / Unirme |
| Today's theme | Tema del día |
| Saved Frikts | Frikts guardados |
| Report | Reportar |
| Sign In / Sign Out | Iniciar sesión / Cerrar sesión |
| Delete Account | Eliminar cuenta |
| Insights | Estadísticas |

## Adding a language

1. Backend: add the code to `SUPPORTED_LANGUAGES` in `backend/i18n.py`, add its text next to the
   `en`/`es` text of each key (a missing one falls back to English), and add a block in
   `backend/i18n_content.py`. Add its words to a `blocked_words_<code>.txt` if it needs a filter.
2. App: copy `frontend/src/i18n/en.json` to `<code>.json`, translate it, add the code to
   `SUPPORTED_LANGUAGES` / `LANGUAGE_NAMES` and `resources` in `frontend/src/i18n/index.ts`, and to
   `locales` / `supportedLocales` in `frontend/app.json`.
3. Run `npm run check:i18n`.
4. Website: see `LANGUAGES.md` in the website repository (`signal-foundry-landing`).
