"""Languages for the texts the server writes: push notifications, emails, API error messages,
badges, categories and the daily theme.

Only the interface is translated. What people write (frikts, comments, community names and
descriptions) is shown exactly as written.

English ("en") is the default and the fallback. To add a third language:
  1. add its code to SUPPORTED_LANGUAGES,
  2. add its text next to the "en"/"es" text of every key in MESSAGES (a missing text falls
     back to English, so it can be filled in gradually),
  3. add a block for it in i18n_content.py (errors, categories, daily themes, badges).
The apps and the website send the language they are showing in the Accept-Language header,
so a new language needs no other change here.
"""
import contextvars
import re
from typing import Literal, Optional

from i18n_content import (
    BADGE_CATEGORY_NAMES, BADGE_TEXT, CATEGORY_NAMES, ERROR_CODES, ERROR_PATTERNS, ERRORS, MISSION_TEXT,
    VALIDATION_MESSAGES,
)

SUPPORTED_LANGUAGES = ("en", "es")
DEFAULT_LANGUAGE = "en"
# Pydantic/FastAPI type for a language field: anything else is rejected with a 422
Language = Literal[SUPPORTED_LANGUAGES]  # type: ignore[valid-type]
# Each language written in its own name (never translated)
LANGUAGE_NAMES = {"en": "English", "es": "Español"}

# How each language chooses between the "one" and "other" form of a text
PLURAL_RULES = {
    "en": lambda n: "one" if n == 1 else "other",
    "es": lambda n: "one" if n == 1 else "other",
}


def normalize_language(value, default: str = DEFAULT_LANGUAGE) -> str:
    """"es", "ES", "es-MX", "es_ES" -> "es". Anything unknown -> the default."""
    if not isinstance(value, str):
        return default
    code = value.strip().lower().replace("_", "-").split("-")[0]
    return code if code in SUPPORTED_LANGUAGES else default


def language_from_header(header: Optional[str]) -> str:
    """The best supported language in an Accept-Language header ("es-MX,es;q=0.9,en;q=0.8").
    Nothing supported (or no header) -> English."""
    if not header:
        return DEFAULT_LANGUAGE
    best, best_q = None, 0.0
    for part in header.split(","):
        tag, _, params = part.strip().partition(";")
        code = tag.strip().lower().replace("_", "-").split("-")[0]
        if code not in SUPPORTED_LANGUAGES:
            continue
        q = 1.0
        for param in params.split(";"):
            param = param.strip()
            if param.startswith("q="):
                try:
                    q = float(param[2:])
                except ValueError:
                    q = 0.0
        if q > best_q:  # on a tie the first one listed wins
            best, best_q = code, q
    return best or DEFAULT_LANGUAGE


# ---------- the language of the request being handled ----------

_request_language = contextvars.ContextVar("frikt_request_language", default=DEFAULT_LANGUAGE)


def current_language() -> str:
    """The language the person making this request is looking at (from Accept-Language)."""
    return _request_language.get()


class LanguageMiddleware:
    """Reads Accept-Language once per request, so anything below (error messages, badge names,
    categories, the daily theme) can answer in that language without passing it around."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] not in ("http", "websocket"):
            await self.app(scope, receive, send)
            return
        header = None
        for key, value in scope.get("headers", []):
            if key == b"accept-language":
                header = value.decode("latin-1")
                break
        token = _request_language.set(language_from_header(header))
        try:
            await self.app(scope, receive, send)
        finally:
            _request_language.reset(token)


# ---------- texts ----------

def t(key: str, lang: Optional[str] = None, **params) -> str:
    """The text for `key` in `lang` (default: the request's language). A missing language falls
    back to English; an unknown key returns the key itself. {placeholders} are filled from params."""
    lang = normalize_language(lang) if lang else current_language()
    entry = MESSAGES.get(key)
    if entry is None:
        return key
    template = entry.get(lang) or entry.get(DEFAULT_LANGUAGE) or key
    if not params:
        return template
    try:
        return template.format(**params)
    except (KeyError, IndexError, ValueError):
        # A text must never break a notification or an email
        return template


def t_n(key: str, count: int, lang: Optional[str] = None, **params) -> str:
    """Like t(), choosing the singular/plural form: key.one or key.other. {n} and {count} are
    both the number."""
    lang = normalize_language(lang) if lang else current_language()
    form = PLURAL_RULES.get(lang, PLURAL_RULES[DEFAULT_LANGUAGE])(count)
    full = f"{key}.{form}" if f"{key}.{form}" in MESSAGES else f"{key}.other"
    return t(full, lang, n=count, count=count, **params)


def cap_first(text: str) -> str:
    """Capitalise the first letter only (str.capitalize() would lowercase the rest)."""
    return text[:1].upper() + text[1:]


def translate_error(detail: str, lang: Optional[str] = None) -> str:
    """An API error message in `lang`. Unknown messages stay as they are (English)."""
    lang = normalize_language(lang) if lang else current_language()
    if lang == DEFAULT_LANGUAGE or not isinstance(detail, str):
        return detail
    known = ERRORS.get(lang, {}).get(detail)
    if known:
        return known
    for pattern, template in ERROR_PATTERNS.get(lang, []):
        match = pattern.match(detail)
        if match:
            try:
                return template.format(**match.groupdict())
            except (KeyError, IndexError, ValueError):
                break
    return detail


def error_code(detail: str) -> Optional[str]:
    """Stable code for an English error message that clients need to recognise, else None."""
    return ERROR_CODES.get(detail) if isinstance(detail, str) else None


# Types of validation error that mean "this is not a valid email"
_EMAIL_ERROR = re.compile(r"email", re.I)


def translate_validation_error(error: dict, lang: Optional[str] = None) -> dict:
    """One item of a FastAPI 422 `detail` list with its `msg` in `lang` (the rest is untouched)."""
    lang = normalize_language(lang) if lang else current_language()
    messages = VALIDATION_MESSAGES.get(lang)
    if not messages:
        return error
    kind = error.get("type")
    ctx = error.get("ctx") or {}
    if kind == "value_error" and (_EMAIL_ERROR.search(str(error.get("msg", ""))) or _EMAIL_ERROR.search(" ".join(map(str, error.get("loc", ()))))):
        template = messages["email"]
    else:
        template = messages.get(kind, messages["default"])
    try:
        text = template.format(min_length=ctx.get("min_length", ""), max_length=ctx.get("max_length", ""))
    except (KeyError, IndexError, ValueError):
        return error
    return {**error, "msg": text}


# ---------- content that has an id (categories, daily themes, badges) ----------

def category_name(category: Optional[dict], lang: Optional[str] = None) -> str:
    """Display name of a category dict ({"id", "name", ...}) in `lang`."""
    if not category:
        return ""
    lang = normalize_language(lang) if lang else current_language()
    return CATEGORY_NAMES.get(lang, {}).get(category.get("id"), category.get("name", ""))


def mission_text(mission_id: str, theme: str, prompt: str, lang: Optional[str] = None) -> tuple:
    """(theme, prompt) of a daily theme in `lang`."""
    lang = normalize_language(lang) if lang else current_language()
    found = MISSION_TEXT.get(lang, {}).get(mission_id)
    return (found["theme"], found["prompt"]) if found else (theme, prompt)


def badge_category_name(category_id: str, english_name: str, lang: Optional[str] = None) -> str:
    """Short category name used inside badge texts ("Travel" -> "Viajes")."""
    lang = normalize_language(lang) if lang else current_language()
    return BADGE_CATEGORY_NAMES.get(lang, {}).get(category_id, english_name)


def badge_text(badge_id: str, name: str, description: str, lang: Optional[str] = None) -> tuple:
    """(name, description) of a badge in `lang`. Category badges are built from templates."""
    lang = normalize_language(lang) if lang else current_language()
    found = BADGE_TEXT.get(lang, {}).get(badge_id)
    if found:
        return found["name"], found["description"]
    return name, description


# ---------- the texts ----------
# Keys are grouped by where they are used. "{name}" style placeholders are filled by t().
# Where a text depends on a number, the key has .one and .other forms (see t_n()).
# Spanish: neutral (Spain + Latin America), "tú", sentence case. "Me pasa" is the Spanish for
# the "I Relate" button; Frikt/Frikts is never translated.

MESSAGES = {
    # ===== Push notifications and the in-app notification list (recipient's language) =====
    "notif.relate.title": {"en": "Someone related to your Frikt", "es": "A alguien le pasa lo mismo que a ti"},
    "notif.relate.body": {"en": "{name} related to: {title}...", "es": "A {name} también le pasa: {title}..."},
    "notif.relate.message": {"en": "{name} related to your Frikt", "es": "A {name} le pasa lo mismo que a ti"},

    "notif.comment.title": {"en": "New comment on your Frikt", "es": "Nuevo comentario en tu Frikt"},
    "notif.comment.body": {"en": "{name}: {text}...", "es": "{name}: {text}..."},
    "notif.comment.message": {"en": "{name} commented on your Frikt", "es": "{name} comentó en tu Frikt"},

    "notif.comment_followed.title": {"en": "New comment on a Frikt you joined", "es": "Nuevo comentario en un Frikt que sigues"},
    "notif.comment_followed.message": {"en": "New comment on a Frikt you joined", "es": "Nuevo comentario en un Frikt que sigues"},

    "notif.reply.title": {"en": "Someone replied to your comment", "es": "Alguien respondió a tu comentario"},
    "notif.reply.message": {"en": "{name} replied to your comment", "es": "{name} respondió a tu comentario"},

    "notif.follower.title": {"en": "New follower!", "es": "¡Nuevo seguidor!"},
    "notif.follower.body": {"en": "{name} started following you", "es": "{name} empezó a seguirte"},

    "notif.local_frikt.title": {"en": "New in {community}", "es": "Novedad en {community}"},
    "notif.local_frikt.body": {"en": "{author}: {title}", "es": "{author}: {title}"},
    "notif.local_frikt.message": {"en": "{author} posted in {community}: {title}", "es": "{author} publicó en {community}: {title}"},
    "notif.local_frikt.default_community": {"en": "your community", "es": "tu comunidad"},

    "notif.access_request.title": {"en": "Access request: {community}", "es": "Solicitud de acceso: {community}"},
    "notif.access_request.message": {"en": "{name} wants to join {community}", "es": "{name} quiere unirse a {community}"},
    "notif.access_approved.title": {"en": "You're in: {community}", "es": "Ya estás dentro: {community}"},
    "notif.access_approved.message": {"en": "The owner of {community} let you in", "es": "Quien gestiona {community} te ha dejado entrar"},

    "notif.removed.title": {"en": "Frikt removed", "es": "Frikt eliminado"},
    "notif.removed.body": {
        "en": "Your frikt \"{title}\" was removed for violating community guidelines.",
        "es": "Tu Frikt \"{title}\" se eliminó por incumplir las normas de la comunidad.",
    },
    "notif.removed.message": {
        "en": "Your frikt \"{title}\" was removed by FRIKT admin for violating community guidelines.",
        "es": "El equipo de FRIKT eliminó tu Frikt \"{title}\" por incumplir las normas de la comunidad.",
    },

    "notif.needs_context.title": {"en": "Your Frikt needs more context", "es": "Tu Frikt necesita más contexto"},
    "notif.needs_context.body": {
        "en": "Add more details so others can engage with it.",
        "es": "Añade más detalles para que otras personas puedan participar.",
    },
    "notif.needs_context.message": {
        "en": "Your problem needs more context. Please add more details.",
        "es": "Tu Frikt necesita más contexto. Añade más detalles.",
    },

    "notif.weekly.title": {"en": "Your week in {community}", "es": "Tu semana en {community}"},
    "notif.weekly.message.one": {
        "en": "This week in {community}: {n} new frikt. Most related: “{title}”",
        "es": "Esta semana en {community}: {n} Frikt nuevo. El que más gente comparte: “{title}”",
    },
    "notif.weekly.message.other": {
        "en": "This week in {community}: {n} new frikts. Most related: “{title}”",
        "es": "Esta semana en {community}: {n} Frikts nuevos. El que más gente comparte: “{title}”",
    },

    "notif.theme.title": {"en": "Today's theme: {theme}", "es": "Tema del día: {theme}"},

    "notif.batch_relate.title": {"en": "New relates!", "es": "¡A más gente le pasa lo mismo!"},
    "notif.batch_relate.one": {"en": "{a} related to your Frikt", "es": "A {a} le pasa lo mismo que a ti"},
    "notif.batch_relate.two": {"en": "{a} and {b} related to your Frikt", "es": "A {a} y {b} les pasa lo mismo que a ti"},
    "notif.batch_relate.many": {
        "en": "{a}, {b}, and {n} others related to your Frikt",
        "es": "A {a}, {b} y {n} personas más les pasa lo mismo que a ti",
    },
    "notif.batch_comment.title": {"en": "New comments!", "es": "¡Comentarios nuevos!"},
    "notif.batch_comment.one": {"en": "{a} commented on your Frikt", "es": "{a} comentó en tu Frikt"},
    "notif.batch_comment.two": {"en": "{a} and {b} commented on your Frikt", "es": "{a} y {b} comentaron en tu Frikt"},
    "notif.batch_comment.many": {
        "en": "{a}, {b}, and {n} others commented on your Frikt",
        "es": "{a}, {b} y {n} personas más comentaron en tu Frikt",
    },

    "notif.test.title": {"en": "Test Notification", "es": "Notificación de prueba"},
    "notif.test.body": {"en": "Push notifications are working! 🎉", "es": "¡Las notificaciones funcionan! 🎉"},

    # Admin-facing notifications (they are written in the admin's own language)
    "notif.report.title": {"en": "New report received", "es": "Nuevo reporte recibido"},
    "notif.report.body": {"en": "{reporter} reported a {target} ({reason})", "es": "{reporter} reportó {target} ({reason})"},
    "report.target.problem": {"en": "problem", "es": "un Frikt"},
    "report.target.comment": {"en": "comment", "es": "un comentario"},
    "report.target.user": {"en": "user", "es": "a un usuario"},
    "report.reason.spam": {"en": "spam", "es": "spam"},
    "report.reason.harassment": {"en": "harassment", "es": "acoso"},
    "report.reason.hate": {"en": "hate", "es": "odio"},
    "report.reason.sexual": {"en": "sexual", "es": "contenido sexual"},
    "report.reason.other": {"en": "other", "es": "otro"},
    "report.reason.abuse": {"en": "abuse", "es": "abuso"},
    "report.reason.off-topic": {"en": "off-topic", "es": "fuera de tema"},
    "report.reason.duplicate": {"en": "duplicate", "es": "duplicado"},
    "notif.feedback.title": {"en": "New Feedback Received", "es": "Nuevo feedback recibido"},
    "notif.feedback.body": {"en": "From {name}: {text}...", "es": "De {name}: {text}..."},
    "notif.feedback.message": {"en": "New feedback from {name}", "es": "Nuevo feedback de {name}"},
    "notif.community_report.message": {
        "en": "Someone reported a frikt in {community}: {title}",
        "es": "Alguien reportó un Frikt en {community}: {title}",
    },

    # ===== Emails =====
    "email.tagline": {"en": "Share frictions. Find patterns.", "es": "Comparte fricciones. Encuentra patrones."},
    "email.unsubscribe": {"en": "Unsubscribe", "es": "Darme de baja"},
    "email.unsubscribe_text": {"en": "Unsubscribe", "es": "Darte de baja"},
    "email.relates.one": {"en": "{n} relate", "es": "a {n} persona le pasa"},
    "email.relates.other": {"en": "{n} relate", "es": "a {n} personas les pasa"},
    "theme.today": {"en": "Today's theme", "es": "Tema del día"},

    # Password reset
    "email.reset.subject": {"en": "Reset your {app} password", "es": "Restablece tu contraseña de {app}"},
    "email.reset.heading": {"en": "Reset Your Password", "es": "Restablece tu contraseña"},
    "email.reset.hi": {"en": "Hi {name},", "es": "Hola {name},"},
    "email.reset.intro": {
        "en": "We received a request to reset your password. Use the code below to reset it:",
        "es": "Hemos recibido una solicitud para restablecer tu contraseña. Usa este código:",
    },
    "email.reset.expires": {
        "en": "This code expires in <strong>1 hour</strong>.",
        "es": "Este código caduca en <strong>1 hora</strong>.",
    },
    "email.reset.ignore": {
        "en": "If you didn't request this reset, you can safely ignore this email.",
        "es": "Si no has pedido este cambio, puedes ignorar este correo sin problema.",
    },
    "email.reset.text": {
        "en": "Hi {name},\n\nYour {app} password reset code is {token}. It expires in 1 hour. If you didn't ask for this, ignore this email.",
        "es": "Hola {name},\n\nTu código para restablecer la contraseña de {app} es {token}. Caduca en 1 hora. Si no lo has pedido, ignora este correo.",
    },

    # Confirm email (people who posted on the web)
    "email.confirm.subject": {"en": "Confirm to get updates from Frikt", "es": "Confirma para recibir novedades de Frikt"},
    "email.confirm.title": {"en": "Confirm your email", "es": "Confirma tu correo"},
    "email.confirm.heading": {"en": "One tap to get updates", "es": "Un toque para recibir novedades"},
    "email.confirm.body": {
        "en": "Confirm and we'll email you when people relate to or comment on what you posted on Frikt, at most once a day.",
        "es": "Confirma y te escribiremos cuando a alguien le pase lo mismo que a ti o comente lo que publicaste en Frikt, como máximo una vez al día.",
    },
    "email.confirm.button": {"en": "Confirm my email", "es": "Confirmar mi correo"},
    "email.confirm.footer": {
        "en": "If you didn't ask for this, ignore this email and nothing will be sent.",
        "es": "Si no lo has pedido, ignora este correo y no se enviará nada.",
    },
    "email.confirm.text": {
        "en": "Confirm to get updates about what you posted on Frikt: {link}",
        "es": "Confirma para recibir novedades sobre lo que publicaste en Frikt: {link}",
    },

    # Daily digest for people who posted on the web
    "email.digest.relates.one": {"en": "{n} person related", "es": "{n} persona dice «me pasa»"},
    "email.digest.relates.other": {"en": "{n} people related", "es": "{n} personas dicen «me pasa»"},
    "email.digest.comments.one": {"en": "{n} new comment", "es": "{n} comentario nuevo"},
    "email.digest.comments.other": {"en": "{n} new comments", "es": "{n} comentarios nuevos"},
    "email.digest.and": {"en": " and ", "es": " y "},
    "email.digest.title": {"en": "Updates on what you posted", "es": "Novedades sobre lo que publicaste"},
    "email.digest.heading": {"en": "{summary} on what you posted", "es": "{summary} en lo que publicaste"},
    "email.digest.subject": {"en": "{summary} on Frikt", "es": "{summary} en Frikt"},
    "email.digest.see": {"en": "See who feels the same:", "es": "Mira a quién más le pasa lo mismo:"},
    "email.digest.pitch": {
        "en": "Get the Frikt app to reply and get told right away. Your frikts come with you:",
        "es": "Descarga la app de Frikt para responder y enterarte al momento. Tus Frikts se vienen contigo:",
    },
    "email.digest.button": {"en": "Keep my frikts in the app", "es": "Llevar mis Frikts a la app"},
    "email.digest.footer": {
        "en": "You get this because you asked for updates on frikt.com.",
        "es": "Recibes esto porque pediste novedades en frikt.com.",
    },
    "email.digest.text": {
        "en": "{summary} on what you posted on Frikt. {url}",
        "es": "{summary} en lo que publicaste en Frikt. {url}",
    },

    # Weekly summary for community owners
    "email.owner.title": {"en": "Your week in {community}", "es": "Tu semana en {community}"},
    "email.owner.subject": {"en": "Your week in {community}: {n} new frikts", "es": "Tu semana en {community}: {n} Frikts nuevos"},
    "email.owner.counts.one": {"en": "{n} new frikt. What people related to most:", "es": "{n} Frikt nuevo. Lo que más gente comparte:"},
    "email.owner.counts.other": {"en": "{n} new frikts. What people related to most:", "es": "{n} Frikts nuevos. Lo que más gente comparte:"},
    "email.owner.insights": {
        "en": "See everything in Insights, in the Frikt app.",
        "es": "Mira todo en Estadísticas, dentro de la app de Frikt.",
    },
    "email.owner.footer": {
        "en": "You get this weekly because you run this community on Frikt.",
        "es": "Recibes esto cada semana porque gestionas esta comunidad en Frikt.",
    },

    # Weekly email for accounts that have notifications off
    "email.weekly.title": {"en": "Your week on Frikt", "es": "Tu semana en Frikt"},
    "email.weekly.heading_top": {"en": "What people related to this week", "es": "Lo que más gente comparte esta semana"},
    "email.weekly.top_label": {"en": "Top frikts this week:", "es": "Los Frikts más destacados de la semana:"},
    "email.weekly.button": {"en": "Open Frikt", "es": "Abrir Frikt"},
    "email.weekly.hint": {
        "en": "Turn on notifications in the app (Settings) to hear about this right away.",
        "es": "Activa las notificaciones en la app (Ajustes) para enterarte al momento.",
    },
    "email.weekly.footer": {
        "en": "You get this about once a week because you have a Frikt account and notifications are off.",
        "es": "Recibes esto más o menos una vez por semana porque tienes una cuenta de Frikt y las notificaciones están desactivadas.",
    },
    "email.weekly.subject_top": {"en": "Top frikts this week on Frikt", "es": "Los Frikts más destacados de la semana en Frikt"},
    "email.weekly.text_top": {"en": "Top frikts this week", "es": "Los Frikts más destacados de la semana"},
    "email.weekly.text": {"en": "{summary}. Open Frikt: {url}", "es": "{summary}. Abrir Frikt: {url}"},

    # ===== frikt.com/start-here: a business creates a suggestion box from a flyer =====
    "email.flyer.confirm.subject": {"en": "Confirm {name} on Frikt", "es": "Confirma {name} en Frikt"},
    "email.flyer.confirm.title": {"en": "Your community is ready", "es": "Tu comunidad está lista"},
    "email.flyer.confirm.heading": {"en": "{name} is ready", "es": "{name} ya está lista"},
    "email.flyer.confirm.body": {
        "en": "Your link and QR already work. Confirm your email so we can send you a weekly summary of what your customers say and create your free Frikt account.",
        "es": "Tu enlace y tu QR ya funcionan. Confirma tu correo para que podamos enviarte cada semana un resumen de lo que dicen tus clientes y crear tu cuenta gratuita de Frikt.",
    },
    "email.flyer.confirm.button": {"en": "Confirm my email", "es": "Confirmar mi correo"},
    "email.flyer.confirm.link": {"en": "Your link:", "es": "Tu enlace:"},
    "email.flyer.confirm.poster": {"en": "Download or reprint your poster", "es": "Descargar o volver a imprimir tu cartel"},
    "email.flyer.confirm.footer": {
        "en": "You get this because {name} was created on frikt.com with this email. If it was not you, you can ignore this message.",
        "es": "Recibes esto porque se creó {name} en frikt.com con este correo. Si no fuiste tú, puedes ignorar este mensaje.",
    },
    "email.flyer.confirm.text": {
        "en": "{name} is ready. Confirm your email: {link}\nYour community: {url}\nYour poster: {poster}",
        "es": "{name} ya está lista. Confirma tu correo: {link}\nTu comunidad: {url}\nTu cartel: {poster}",
    },
    "email.flyer.weekly.title": {"en": "What your customers said", "es": "Lo que dijeron tus clientes"},
    "email.flyer.weekly.subject": {"en": "What your customers said this week at {name}", "es": "Lo que dijeron tus clientes esta semana en {name}"},
    "email.flyer.weekly.heading.one": {"en": "{n} new message this week", "es": "{n} mensaje nuevo esta semana"},
    "email.flyer.weekly.heading.other": {"en": "{n} new messages this week", "es": "{n} mensajes nuevos esta semana"},
    "email.flyer.weekly.intro": {"en": "The ones other people related to most come first:", "es": "Primero, los que más gente comparte:"},
    "email.flyer.weekly.relates.one": {"en": "{n} person relates", "es": "{n} persona dice «me pasa»"},
    "email.flyer.weekly.relates.other": {"en": "{n} people relate", "es": "{n} personas dicen «me pasa»"},
    "email.flyer.weekly.more": {
        "en": "For more features, download the Frikt app and sign in with this email (tap \"Forgot password\" the first time).",
        "es": "Para más funciones, descarga la app de Frikt e inicia sesión con este correo (la primera vez, toca «He olvidado mi contraseña»).",
    },
    "email.flyer.weekly.footer": {
        "en": "You get this weekly because you created {name} on Frikt.",
        "es": "Recibes esto cada semana porque creaste {name} en Frikt.",
    },
    "email.flyer.weekly.text": {"en": "{n} new this week at {name}. {url}", "es": "{n} nuevos esta semana en {name}. {url}"},

    # ===== Badges: how to earn them, and the texts of the badges made per category =====
    "badge.req.streak": {"en": "Maintain a {n}-day visit streak", "es": "Visita Frikt {n} días seguidos"},
    "badge.req.explorer": {"en": "Open {n} Frikts", "es": "Abre {n} Frikts"},
    "badge.req.relater": {"en": "Relate to {n} Frikts", "es": "Di «me pasa» en {n} Frikts"},
    "badge.req.creator": {"en": "Post {n} Frikts", "es": "Publica {n} Frikts"},
    "badge.req.commenter": {"en": "Leave {n} comments", "es": "Deja {n} comentarios"},
    "badge.req.impact": {"en": "Receive {n} total relates on your posts", "es": "Consigue {n} «me pasa» en total en tus Frikts"},
    "badge.req.viral": {"en": "Get {n}+ relates on a single post", "es": "Consigue {n} o más «me pasa» en un solo Frikt"},
    "badge.req.follow": {"en": "Follow {n} users", "es": "Sigue a {n} personas"},
    "badge.req.og": {
        "en": "Be an early adopter (before March 15, 2026)",
        "es": "Sé de los primeros (antes del 15 de marzo de 2026)",
    },
    "badge.req.early": {"en": "Join before June 1, 2026", "es": "Únete antes del 1 de junio de 2026"},
    "badge.req.category": {"en": "Post {n} Frikts in {cat}", "es": "Publica {n} Frikts en {cat}"},
}
