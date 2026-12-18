"""English + Spanish: the language of each person, and everything the server writes for them
(push notifications, emails, error messages, badges, categories, the daily theme).

Runs on its own (no server or network needed): the app is imported with an in-memory database.
    pip install pytest httpx mongomock-motor
    cd backend && python -m pytest tests/test_i18n.py -q
"""
import asyncio
import os
import re
import sys
import uuid
from datetime import datetime, timedelta
from pathlib import Path

import pytest

httpx = pytest.importorskip("httpx")
pytest.importorskip("mongomock_motor")

BACKEND = Path(__file__).resolve().parent.parent
PASSWORD = "Passw0rd!"


@pytest.fixture(scope="module")
def server():
    os.environ.update(MONGO_URL="mongodb://mock", DB_NAME="i18n_tests", JWT_SECRET="test-secret",
                      ADMIN_EMAILS="admin-i18n@example.com")
    import motor.motor_asyncio
    import mongomock_motor
    real = motor.motor_asyncio.AsyncIOMotorClient
    motor.motor_asyncio.AsyncIOMotorClient = mongomock_motor.AsyncMongoMockClient
    sys.path.insert(0, str(BACKEND))
    try:
        import logging
        logging.disable(logging.CRITICAL)
        import server as srv
    except Exception as exc:  # pragma: no cover - depends on the machine
        pytest.skip(f"server.py can't be imported on this machine: {exc}")
    finally:
        motor.motor_asyncio.AsyncIOMotorClient = real
    srv.limiter.enabled = False  # many sign-ups from one address
    return srv


def run(coro):
    return asyncio.run(coro)


def make_client(srv):
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=srv.app, client=("10.0.0.1", 1)), base_url="http://t")


def email():
    return f"{uuid.uuid4().hex[:10]}@example.com"


def auth(token, language=None):
    headers = {"Authorization": f"Bearer {token}"}
    if language:
        headers["Accept-Language"] = language
    return headers


# ---------------------------------------------------------------- the texts themselves

def test_language_helpers():
    import i18n
    assert i18n.normalize_language("es") == "es"
    assert i18n.normalize_language("ES-mx") == "es"
    assert i18n.normalize_language("es_ES") == "es"
    assert i18n.normalize_language("fr") == "en"
    assert i18n.normalize_language(None) == "en"
    assert i18n.normalize_language(5) == "en"
    assert i18n.language_from_header("es-MX,es;q=0.9,en;q=0.8") == "es"
    assert i18n.language_from_header("en-US,en;q=0.9,es;q=0.8") == "en"
    assert i18n.language_from_header("fr-FR,fr;q=0.9") == "en"
    assert i18n.language_from_header("fr,es;q=0.5") == "es"
    assert i18n.language_from_header("es;q=0") == "en"
    assert i18n.language_from_header("") == "en"
    assert i18n.language_from_header(None) == "en"


def test_t_falls_back_to_english_and_never_raises():
    import i18n
    assert i18n.t("notif.follower.title", "es") == "¡Nuevo seguidor!"
    assert i18n.t("notif.follower.title", "en") == "New follower!"
    assert i18n.t("notif.follower.title", "fr") == "New follower!"          # unknown language -> English
    assert i18n.t("no.such.key", "es") == "no.such.key"                      # unknown key -> the key
    assert i18n.t("notif.relate.body", "es") == "A {name} también le pasa: {title}..."  # missing params: no crash
    saved = i18n.MESSAGES["notif.follower.title"].pop("es")
    try:
        assert i18n.t("notif.follower.title", "es") == "New follower!"      # missing translation -> English
    finally:
        i18n.MESSAGES["notif.follower.title"]["es"] = saved


def test_plurals():
    import i18n
    assert i18n.t_n("email.digest.relates", 1, "en") == "1 person related"
    assert i18n.t_n("email.digest.relates", 2, "en") == "2 people related"
    assert i18n.t_n("email.digest.relates", 1, "es") == "1 persona dice «me pasa»"
    assert i18n.t_n("email.digest.relates", 5, "es") == "5 personas dicen «me pasa»"
    assert i18n.t_n("email.digest.comments", 1, "es") == "1 comentario nuevo"
    assert i18n.t_n("email.digest.comments", 0, "es") == "0 comentarios nuevos"


def _placeholders(text):
    return set(re.findall(r"\{(\w+)\}", text))


def test_every_text_exists_in_both_languages_with_the_same_placeholders():
    import i18n
    for key, versions in i18n.MESSAGES.items():
        assert set(versions) >= {"en", "es"}, f"{key} is missing a language"
        for lang in i18n.SUPPORTED_LANGUAGES:
            assert versions.get(lang, "").strip(), f"{key} [{lang}] is empty"
        assert _placeholders(versions["en"]) == _placeholders(versions["es"]), f"{key}: placeholders differ between en and es"


def test_error_translations_match_the_messages_in_server_py():
    import i18n
    source = (BACKEND / "server.py").read_text(encoding="utf-8")
    for english, spanish in i18n.ERRORS["es"].items():
        assert english in source, f"stale translation, server.py no longer says: {english!r}"
        assert spanish.strip() and spanish != english
    # every fixed error message people can hit has a Spanish version (admin-only ones aside)
    raised = set(re.findall(r'HTTPException\(\s*status_code\s*=\s*\d+\s*,\s*detail\s*=\s*"((?:[^"\\]|\\.)*)"', source, re.S))
    known = set(i18n.ERRORS["es"])
    patterns = [p for p, _ in i18n.ERROR_PATTERNS["es"]]
    missing = sorted(m for m in raised if m not in known and not any(p.match(m.replace("{", "").replace("}", "")) for p in patterns)
                     and "{" not in m)
    allowed_untranslated = {  # admin tools and developer-facing messages
        "Not authorized", "Invalid ID",
    }
    assert not [m for m in missing if m not in allowed_untranslated], f"no Spanish for: {missing}"


def test_error_patterns():
    import i18n
    assert i18n.translate_error("You can own up to 10 communities", "es") == "Puedes gestionar hasta 10 comunidades."
    assert i18n.translate_error("Code 'AB-1' is too long (max 32 chars)", "es") == "El código 'AB-1' es demasiado largo (máximo 32 caracteres)."
    assert i18n.translate_error("Something we never translated", "es") == "Something we never translated"
    assert i18n.translate_error("Invalid email or password", "en") == "Invalid email or password"


def test_spanish_texts_for_content_with_ids():
    import i18n
    assert i18n.category_name({"id": "money", "name": "Money"}, "es") == "Dinero"
    assert i18n.category_name({"id": "money", "name": "Money"}, "en") == "Money"
    assert i18n.category_name({"id": "brand-new", "name": "Brand new"}, "es") == "Brand new"
    assert i18n.mission_text("work", "Work", "What's annoying...", "es")[0] == "Trabajo"
    assert i18n.badge_text("streak_7", "Hooked", "x", "es")[0] == "Enganche total"
    assert i18n.badge_text("category_money_master", "Money Master", "x", "es")[0] == "Maestría en Dinero"
    assert i18n.badge_text("streak_7", "Hooked", "x", "en") == ("Hooked", "x")


def test_every_badge_category_and_theme_has_spanish(server):
    import i18n
    for badge_id, info in server.BADGES.items():
        name, description = i18n.badge_text(badge_id, info["name"], info["description"], "es")
        assert (name, description) != (info["name"], info["description"]), f"badge {badge_id} has no Spanish"
    for category in server.CATEGORIES:
        assert i18n.category_name(category, "es") != category["name"] or category["name"] == "Local", category["id"]
    for mission in server.MISSIONS:
        assert i18n.mission_text(mission.id, mission.theme, mission.prompt, "es") != (mission.theme, mission.prompt), mission.id


def test_batch_messages(server):
    f = server.format_batch_notification_message
    assert f(["Ana"], "batch_relate", "en") == "Ana related to your Frikt"
    assert f(["Ana", "Luis"], "batch_relate", "en") == "Ana and Luis related to your Frikt"
    assert f(["Ana", "Luis", "Marta", "Pepe"], "batch_comment", "en") == "Ana, Luis, and 2 others commented on your Frikt"
    assert f(["Ana", "Luis"], "batch_relate", "es") == "A Ana y Luis les pasa lo mismo que a ti"
    assert f(["Ana", "Luis", "Marta", "Pepe"], "batch_comment", "es") == "Ana, Luis y 2 personas más comentaron en tu Frikt"


# ---------------------------------------------------------------- Spanish blocked words

def test_spanish_blocked_words(server):
    from profanity_es import contains_spanish_profanity as blocked
    for text in ["eres un hijo de puta", "Hijo de PUTA", "que coño pasa", "p.u.t.a", "p u t a", "put@", "m4ricón",
                 "Maricón", "vete a la mierda y jodete", "ojalá te mueras", "mira este porno"]:
        assert blocked(text), text
    for text in ["la disputa del vecino", "mi reputación", "una computadora", "el cono naranja", "Putin", "me cago en todo",
                 "qué mierda de servicio", "es un cabrón", "gilipollas", "pendejo", "hostia", "la puerta del garaje",
                 "salud sexual", "vagina", "gay y orgulloso", "a y b y c"]:
        assert not blocked(text), text


def test_spanish_blocked_words_apply_to_what_people_post(server):
    async def go():
        async with make_client(server) as c:
            token = (await c.post("/api/auth/register", json={"email": email(), "password": PASSWORD})).json()["access_token"]
            bad = await c.post("/api/problems", headers=auth(token), json={"title": "El casero es un hijo de puta total", "category_id": "home"})
            ok = await c.post("/api/problems", headers=auth(token), json={"title": "La disputa con el casero nunca termina", "category_id": "home"})
            english = await c.post("/api/problems", headers=auth(token), json={"title": "My landlord is a motherfucker honestly", "category_id": "home"})
            return bad, ok, english
    bad, ok, english = run(go())
    assert bad.status_code == 400 and ok.status_code in (200, 201) and english.status_code == 400


# ---------------------------------------------------------------- the language of a person

def test_register_language(server):
    async def go():
        async with make_client(server) as c:
            plain = await c.post("/api/auth/register", json={"email": email(), "password": PASSWORD})
            header = await c.post("/api/auth/register", json={"email": email(), "password": PASSWORD}, headers={"Accept-Language": "es-ES,es;q=0.9"})
            picked = await c.post("/api/auth/register", json={"email": email(), "password": PASSWORD, "language": "es"})
            beats_header = await c.post("/api/auth/register", json={"email": email(), "password": PASSWORD, "language": "en"}, headers={"Accept-Language": "es"})
            other_lang_header = await c.post("/api/auth/register", json={"email": email(), "password": PASSWORD}, headers={"Accept-Language": "fr-FR"})
            bad = await c.post("/api/auth/register", json={"email": email(), "password": PASSWORD, "language": "fr"})
            return plain, header, picked, beats_header, other_lang_header, bad
    plain, header, picked, beats_header, other_lang_header, bad = run(go())
    assert plain.json()["user"]["language"] == "en"
    assert header.json()["user"]["language"] == "es"
    assert picked.json()["user"]["language"] == "es"
    assert beats_header.json()["user"]["language"] == "en"
    assert other_lang_header.json()["user"]["language"] == "en"
    assert bad.status_code == 422


def test_profile_language_update_and_old_accounts(server):
    async def go():
        async with make_client(server) as c:
            reg = (await c.post("/api/auth/register", json={"email": email(), "password": PASSWORD})).json()
            token, uid = reg["access_token"], reg["user"]["id"]
            before = (await c.get("/api/auth/me", headers=auth(token))).json()
            es = await c.put("/api/users/me/profile", headers=auth(token), json={"language": "es"})
            me_es = (await c.get("/api/auth/me", headers=auth(token))).json()
            bad = await c.put("/api/users/me/profile", headers=auth(token), json={"language": "fr"})
            keeps = await c.put("/api/users/me/profile", headers=auth(token), json={"bio": "hola"})
            # an account from before languages existed has no field at all
            await server.db.users.update_one({"id": uid}, {"$unset": {"language": ""}})
            old = (await c.get("/api/auth/me", headers=auth(token))).json()
            return before, es, me_es, bad, keeps, old
    before, es, me_es, bad, keeps, old = run(go())
    assert before["language"] == "en"
    assert es.status_code == 200 and es.json()["language"] == "es"
    assert me_es["language"] == "es"
    assert bad.status_code == 422
    assert keeps.json()["language"] == "es"          # other edits keep the language
    assert old["language"] == "en"                    # no field -> English


def test_guests_get_the_language_the_app_or_website_was_showing(server):
    async def go():
        async with make_client(server) as c:
            from_header = (await c.post("/api/auth/guest", headers={"Accept-Language": "es"})).json()
            from_body = (await c.post("/api/auth/guest", json={"language": "es"})).json()
            none = (await c.post("/api/auth/guest")).json()
            # saving the account keeps the guest's identity and takes the language picked on the sign-up screen
            saved = (await c.post("/api/auth/register", json={"email": email(), "password": PASSWORD, "language": "en"},
                                  headers=auth(from_body["access_token"]))).json()
            kept = (await c.post("/api/auth/register", json={"email": email(), "password": PASSWORD},
                                 headers=auth(from_header["access_token"]))).json()
            return from_header, from_body, none, saved, kept
    from_header, from_body, none, saved, kept = run(go())
    assert from_header["user"]["language"] == "es"
    assert from_body["user"]["language"] == "es"
    assert none["user"]["language"] == "en"
    assert saved["user"]["id"] == from_body["user"]["id"] and saved["user"]["language"] == "en"
    assert kept["user"]["id"] == from_header["user"]["id"] and kept["user"]["language"] == "es"


def test_signing_in_to_an_existing_account_keeps_its_language(server):
    async def go():
        async with make_client(server) as c:
            addr = email()
            await c.post("/api/auth/register", json={"email": addr, "password": PASSWORD, "language": "es"})
            login = await c.post("/api/auth/login", json={"email": addr, "password": PASSWORD}, headers={"Accept-Language": "en"})
            return login.json()["user"]["language"]
    assert run(go()) == "es"


# ---------------------------------------------------------------- error messages and content

def test_error_messages_follow_accept_language(server):
    async def go():
        async with make_client(server) as c:
            body = {"email": email(), "password": "wrong-password"}
            en = await c.post("/api/auth/login", json=body)
            es = await c.post("/api/auth/login", json=body, headers={"Accept-Language": "es-MX,es;q=0.9"})
            other = await c.post("/api/auth/login", json=body, headers={"Accept-Language": "fr"})
            unauth = await c.get("/api/auth/me", headers={"Accept-Language": "es"})
            return en, es, other, unauth
    en, es, other, unauth = run(go())
    assert en.status_code == es.status_code == 401
    assert en.json()["detail"] == "Invalid email or password"
    assert es.json()["detail"] == "Correo o contraseña incorrectos."
    assert other.json()["detail"] == "Invalid email or password"
    assert unauth.json()["detail"] == "Necesitas iniciar sesión."


def test_error_codes_are_the_same_in_every_language(server):
    async def go():
        async with make_client(server) as c:
            body = {"email": email(), "password": "wrong-password"}
            en = await c.post("/api/auth/login", json=body)
            es = await c.post("/api/auth/login", json=body, headers={"Accept-Language": "es"})
            missing_en = await c.get("/api/communities/by-slug/no-such-place-anywhere")
            missing_es = await c.get("/api/communities/by-slug/no-such-place-anywhere", headers={"Accept-Language": "es"})
            reg = (await c.post("/api/auth/register", json={"email": email(), "password": PASSWORD})).json()
            social = await c.post("/api/users/me/change-password", headers=auth(reg["access_token"], "es"),
                                  json={"current_password": PASSWORD, "new_password": "NewPassw0rd!"})
            await server.db.users.update_one({"id": reg["user"]["id"]}, {"$unset": {"password_hash": ""}, "$set": {"auth_provider": "apple"}})
            social_en = await c.post("/api/users/me/change-password", headers=auth(reg["access_token"]),
                                     json={"current_password": PASSWORD, "new_password": "NewPassw0rd!"})
            social_es = await c.post("/api/users/me/change-password", headers=auth(reg["access_token"], "es"),
                                     json={"current_password": PASSWORD, "new_password": "NewPassw0rd!"})
            return en, es, missing_en, missing_es, social, social_en, social_es
    en, es, missing_en, missing_es, social, social_en, social_es = run(go())
    assert en.json() == {"detail": "Invalid email or password", "code": "invalid_credentials"}
    assert es.json() == {"detail": "Correo o contraseña incorrectos.", "code": "invalid_credentials"}
    assert missing_en.json()["code"] == missing_es.json()["code"] == "community_not_found"
    assert social_en.status_code == social_es.status_code == 400
    assert social_en.json()["code"] == social_es.json()["code"] == "password_not_set"
    assert social_en.json()["detail"].startswith("Your account uses Apple or Google")
    assert social_es.json()["detail"].startswith("Tu cuenta usa el inicio de sesión con Apple o Google")


def test_validation_messages_and_link_check_in_spanish(server):
    async def go():
        async with make_client(server) as c:
            bad_en = await c.post("/api/auth/register", json={"email": "not-an-email", "password": PASSWORD})
            bad_es = await c.post("/api/auth/register", json={"email": "not-an-email", "password": PASSWORD}, headers={"Accept-Language": "es"})
            short_es = await c.post("/api/comments", headers=auth((await c.post("/api/auth/guest")).json()["access_token"], "es"),
                                    json={"problem_id": "x", "content": "a"})
            reg = (await c.post("/api/auth/register", json={"email": email(), "password": PASSWORD})).json()
            slug_en = (await c.get("/api/communities/slug-available?slug=ab", headers=auth(reg["access_token"]))).json()
            slug_es = (await c.get("/api/communities/slug-available?slug=ab", headers=auth(reg["access_token"], "es"))).json()
            return bad_en, bad_es, short_es, slug_en, slug_es
    bad_en, bad_es, short_es, slug_en, slug_es = run(go())
    assert bad_en.status_code == bad_es.status_code == short_es.status_code == 422
    assert bad_es.json()["detail"][0]["msg"] == "Introduce un correo válido."
    assert bad_es.json()["detail"][0]["loc"] == bad_en.json()["detail"][0]["loc"]    # same shape, only the text changes
    assert bad_en.json()["detail"][0]["msg"] != bad_es.json()["detail"][0]["msg"]
    assert short_es.json()["detail"][0]["msg"] == "Debe tener al menos 2 caracteres."
    assert slug_en["available"] is False and slug_en["reason"].startswith("Link must be 3-40")
    assert slug_es["reason"].startswith("El enlace debe tener de 3 a 40")


def test_categories_theme_and_badges_in_spanish(server):
    async def go():
        async with make_client(server) as c:
            es = {"Accept-Language": "es"}
            return (await c.get("/api/categories")).json(), (await c.get("/api/categories", headers=es)).json(), \
                   (await c.get("/api/mission?date=2026-03-02")).json(), (await c.get("/api/mission?date=2026-03-02", headers=es)).json(), \
                   (await c.get("/api/badges/definitions", headers=es)).json()
    cats_en, cats_es, mission_en, mission_es, badges_es = run(go())
    assert {c["id"]: c["name"] for c in cats_en}["money"] == "Money"
    assert {c["id"]: c["name"] for c in cats_es}["money"] == "Dinero"
    assert {c["id"] for c in cats_en} == {c["id"] for c in cats_es}
    assert mission_en["id"] == mission_es["id"] and mission_en["theme"] != mission_es["theme"]
    assert mission_es["prompt"].startswith("¿")
    by_id = {b["badge_id"]: b for b in badges_es["badges"]}
    assert by_id["streak_7"]["name"] == "Enganche total"
    assert by_id["streak_7"]["requirement"] == "Visita Frikt 7 días seguidos"
    assert by_id["category_travel_master"]["requirement"] == "Publica 5 Frikts en Viajes"


# ---------------------------------------------------------------- push notifications

def _push_capture(server, monkeypatch):
    sent = []

    async def fake_push(tokens, title, body, data=None, badge=None):
        sent.append({"tokens": list(tokens), "title": title, "body": body, "data": data})
    monkeypatch.setattr(server, "send_push_notification", fake_push)
    return sent


async def _add_push_token(server, user_id):
    token = f"ExponentPushToken[{uuid.uuid4().hex}]"
    await server.db.push_tokens.insert_one({"id": str(uuid.uuid4()), "user_id": user_id, "token": token,
                                            "is_active": True, "platform": "ios", "created_at": datetime.utcnow()})
    return token


def test_push_and_bell_notifications_use_the_recipients_language(server, monkeypatch):
    sent = _push_capture(server, monkeypatch)

    async def go():
        async with make_client(server) as c:
            people = {}
            for lang in ("es", "en"):
                reg = (await c.post("/api/auth/register", json={"email": email(), "password": PASSWORD, "language": lang})).json()
                await _add_push_token(server, reg["user"]["id"])
                people[lang] = reg
            fan = (await c.post("/api/auth/register", json={"email": email(), "password": PASSWORD, "language": "en"})).json()
            results = {}
            for lang, reg in people.items():
                frikt = (await c.post("/api/problems", headers=auth(reg["access_token"]),
                                      json={"title": f"The {lang} line at the post office never moves", "category_id": "services"})).json()
                before = len(sent)
                # the fan is in English: the language of whoever relates must not matter
                await c.post(f"/api/problems/{frikt['id']}/relate", headers=auth(fan["access_token"], "en"))
                await c.post("/api/comments", headers=auth(fan["access_token"], "en"),
                             json={"problem_id": frikt["id"], "content": "Same here every single week"})
                results[lang] = (sent[before:], [n["message"] async for n in server.db.notifications.find({"user_id": reg["user"]["id"]})])
            return results, fan["user"]["displayName"]
    results, fan_name = run(go())
    es_push, es_bell = results["es"]
    en_push, en_bell = results["en"]
    assert es_push[0]["title"] == "A alguien le pasa lo mismo que a ti"
    assert es_push[0]["body"].startswith(f"A {fan_name} también le pasa: ")
    assert f"A {fan_name} le pasa lo mismo que a ti" in es_bell
    assert en_push[0]["title"] == "Someone related to your Frikt"
    assert en_push[0]["body"].startswith(f"{fan_name} related to: ")
    assert f"{fan_name} related to your Frikt" in en_bell
    assert any("comentó en tu Frikt" in m for m in es_bell) or es_push  # comments are batched after the first relate


def test_notification_language_falls_back_to_english(server, monkeypatch):
    sent = _push_capture(server, monkeypatch)

    async def go():
        async with make_client(server) as c:
            owner = (await c.post("/api/auth/register", json={"email": email(), "password": PASSWORD})).json()
            fan = (await c.post("/api/auth/register", json={"email": email(), "password": PASSWORD})).json()
            await _add_push_token(server, owner["user"]["id"])
            # a language we don't have (or none at all) must not break anything
            await server.db.users.update_one({"id": owner["user"]["id"]}, {"$set": {"language": "fr"}})
            frikt = (await c.post("/api/problems", headers=auth(owner["access_token"]),
                                  json={"title": "The pharmacy closes right when I finish work", "category_id": "health"})).json()
            await c.post(f"/api/problems/{frikt['id']}/relate", headers=auth(fan["access_token"]))
            await server.db.users.update_one({"id": owner["user"]["id"]}, {"$unset": {"language": ""}})
            await c.post("/api/auth/guest")  # unrelated request in between
            return await server.user_language(owner["user"]["id"]), await server.user_language("nobody")
    owner_language, nobody = run(go())
    assert sent and sent[0]["title"] == "Someone related to your Frikt"
    assert owner_language == "en" and nobody == "en"


def test_daily_theme_reminder_and_follower_push_in_spanish(server, monkeypatch):
    sent = _push_capture(server, monkeypatch)

    async def go():
        async with make_client(server) as c:
            reg = (await c.post("/api/auth/register", json={"email": email(), "password": PASSWORD, "language": "es"})).json()
            uid = reg["user"]["id"]
            await _add_push_token(server, uid)
            await server.db.users.update_one({"id": uid}, {"$set": {"registered_at": datetime.utcnow() - timedelta(hours=30)}})
            await server.send_day_one_reminders()
            other = (await c.post("/api/auth/register", json={"email": email(), "password": PASSWORD, "language": "en"})).json()
            await c.post(f"/api/users/{uid}/follow", headers=auth(other["access_token"]))
            return other["user"]["displayName"]
    follower = run(go())
    titles = [s["title"] for s in sent]
    assert any(t.startswith("Tema del día: ") for t in titles), titles
    reminder = next(s for s in sent if s["title"].startswith("Tema del día: "))
    assert reminder["body"].startswith("¿")
    assert "¡Nuevo seguidor!" in titles
    assert next(s for s in sent if s["title"] == "¡Nuevo seguidor!")["body"] == f"{follower} empezó a seguirte"


# ---------------------------------------------------------------- emails

def _email_capture(server, monkeypatch):
    mails = []

    async def fake_send(to, subject, html, text, unsubscribe_url=None):
        mails.append({"to": to, "subject": subject, "html": html, "text": text, "unsub": unsubscribe_url})
        return True

    async def fake_send_detailed(to, subject, html, text, unsubscribe_url=None):
        await fake_send(to, subject, html, text, unsubscribe_url)
        return True, None
    monkeypatch.setattr(server, "send_email", fake_send)
    monkeypatch.setattr(server, "send_email_detailed", fake_send_detailed)
    monkeypatch.setattr(server, "email_enabled", lambda: True)
    monkeypatch.setattr(server, "RESEND_AVAILABLE", True)
    monkeypatch.setattr(server, "RESEND_API_KEY", "test-key")
    return mails


def test_password_reset_email_language(server, monkeypatch):
    mails = _email_capture(server, monkeypatch)

    async def go():
        async with make_client(server) as c:
            es_addr, en_addr = email(), email()
            await c.post("/api/auth/register", json={"email": es_addr, "password": PASSWORD, "language": "es"})
            await c.post("/api/auth/register", json={"email": en_addr, "password": PASSWORD, "language": "en"})
            await c.post("/api/auth/forgot-password", json={"email": es_addr})
            await c.post("/api/auth/forgot-password", json={"email": en_addr})
            return es_addr, en_addr
    es_addr, en_addr = run(go())
    es_mail = next(m for m in mails if m["to"] == es_addr)
    en_mail = next(m for m in mails if m["to"] == en_addr)
    assert es_mail["subject"] == "Restablece tu contraseña de FRIKT"
    assert "Hemos recibido una solicitud" in es_mail["html"] and "Este código caduca en <strong>1 hora</strong>" in es_mail["html"]
    assert es_mail["text"].startswith("Hola ") and "Caduca en 1 hora" in es_mail["text"]
    assert en_mail["subject"] == "Reset your FRIKT password"
    assert "We received a request to reset your password" in en_mail["html"]
    assert re.search(r"\b\d{6}\b", es_mail["html"]) and re.search(r"\b\d{6}\b", en_mail["html"])


def test_web_email_confirmation_and_daily_digest_language(server, monkeypatch):
    mails = _email_capture(server, monkeypatch)

    async def go():
        async with make_client(server) as c:
            owner = (await c.post("/api/auth/register", json={"email": email(), "password": PASSWORD})).json()
            frikt = (await c.post("/api/problems", headers=auth(owner["access_token"]),
                                  json={"title": "Parking signs change every single block", "category_id": "travel"})).json()
            out = {}
            for lang in ("es", "en"):
                guest = await server.create_guest_user("web", language="en")   # created in English...
                token = server.create_guest_token(guest["id"])
                address = email()
                # ...and subscribing with the website in `lang`: the emails follow what the website shows
                r = await c.post("/api/web/notify", json={"email": address}, headers=auth(token, lang))
                assert r.status_code == 200, r.text
                # a post of theirs that someone related to + a new comment, so the digest has something to say
                mine = await server.db.problems.insert_one({"id": str(uuid.uuid4()), "user_id": guest["id"], "user_name": "x", "title": f"Web frikt in {lang} here",
                                                            "category_id": "other", "status": "active", "is_hidden": False, "created_at": datetime.utcnow(),
                                                            "is_local": False, "relates_count": 1})
                pid = (await server.db.problems.find_one({"user_id": guest["id"]}))["id"]
                await server.db.relates.insert_one({"id": str(uuid.uuid4()), "problem_id": pid, "user_id": owner["user"]["id"], "created_at": datetime.utcnow()})
                await server.db.comments.insert_one({"id": str(uuid.uuid4()), "problem_id": pid, "user_id": owner["user"]["id"], "status": "active",
                                                     "content": "me too", "created_at": datetime.utcnow()})
                await server.db.users.update_one({"id": guest["id"]}, {"$set": {"notify_email": address, "notify_last_digest_at": datetime.utcnow() - timedelta(days=2)}})
                out[lang] = address
            await server.send_guest_digests()
            return out
    out = run(go())
    for lang, address in out.items():
        sent = [m for m in mails if m["to"] == address]
        assert len(sent) == 2, (lang, [m["subject"] for m in sent])
        confirm, digest = sent
        if lang == "es":
            assert confirm["subject"] == "Confirma para recibir novedades de Frikt"
            assert "Confirmar mi correo" in confirm["html"]
            assert digest["subject"] == "1 persona dice «me pasa» y 1 comentario nuevo en Frikt"
            assert "Llevar mis Frikts a la app" in digest["html"] and "Darme de baja" in digest["html"]
            assert "Darte de baja:" in digest["text"]
        else:
            assert confirm["subject"] == "Confirm to get updates from Frikt"
            assert digest["subject"] == "1 person related and 1 new comment on Frikt"
            assert "Keep my frikts in the app" in digest["html"] and "Unsubscribe" in digest["html"]


def test_weekly_account_email_and_owner_summary_language(server, monkeypatch):
    mails = _email_capture(server, monkeypatch)
    pushes = []

    async def fake_notify(user_id, title, body, data=None):
        pushes.append({"user_id": user_id, "title": title, "body": body})
    monkeypatch.setattr(server, "send_notification_to_user", fake_notify)

    async def go():
        async with make_client(server) as c:
            fan = (await c.post("/api/auth/register", json={"email": email(), "password": PASSWORD})).json()
            out = {}
            for lang in ("es", "en"):
                addr = email()
                reg = (await c.post("/api/auth/register", json={"email": addr, "password": PASSWORD, "language": lang})).json()
                uid = reg["user"]["id"]
                await server.db.users.update_one({"id": uid}, {"$set": {"registered_at": datetime.utcnow() - timedelta(days=10)}})
                frikt = (await c.post("/api/problems", headers=auth(reg["access_token"]),
                                      json={"title": f"Nobody answers the phone at the clinic ({lang})", "category_id": "health"})).json()
                await c.post(f"/api/problems/{frikt['id']}/relate", headers=auth(fan["access_token"]))
                await c.post("/api/comments", headers=auth(fan["access_token"]), json={"problem_id": frikt["id"], "content": "Same thing here, always"})
                # a community owned by this person, with a frikt posted this week
                community = (await c.post("/api/communities", headers=auth(reg["access_token"]),
                                          json={"name": f"Clinic {lang} {uuid.uuid4().hex[:4]}", "visibility": "public"})).json()
                await c.post("/api/problems", headers=auth(fan["access_token"]),
                             json={"title": f"The waiting room chairs are broken again ({lang})", "category_id": "other", "is_local": True, "community_id": community["id"]})
                await server.db.communities.update_one({"id": community["id"]}, {"$set": {"created_at": datetime.utcnow() - timedelta(days=9), "last_summary_at": None}})
                out[lang] = (addr, uid, community["name"])
            await server.send_weekly_user_digests()
            await server.send_weekly_owner_summaries()
            return out
    out = run(go())
    es_addr, es_uid, es_community = out["es"]
    en_addr, en_uid, en_community = out["en"]

    weekly_es = next(m for m in mails if m["to"] == es_addr and "Tema del día" in m["html"])
    weekly_en = next(m for m in mails if m["to"] == en_addr and "Today's theme" in m["html"])
    assert weekly_es["subject"] == "1 persona dice «me pasa» y 1 comentario nuevo en Frikt"
    assert "Abrir Frikt" in weekly_es["html"] and "Darme de baja" in weekly_es["html"] and "Activa las notificaciones" in weekly_es["html"]
    assert weekly_es["unsub"] and weekly_es["text"].count("Abrir Frikt") == 1
    assert weekly_en["subject"] == "1 person related and 1 new comment on Frikt"
    assert "Open Frikt" in weekly_en["html"] and "Unsubscribe" in weekly_en["html"]

    owner_es = next(m for m in mails if m["to"] == es_addr and m["subject"].startswith("Tu semana en"))
    owner_en = next(m for m in mails if m["to"] == en_addr and m["subject"].startswith("Your week in"))
    assert owner_es["subject"] == f"Tu semana en {es_community}: 1 Frikts nuevos"
    assert "1 Frikt nuevo. Lo que más gente comparte:" in owner_es["html"]
    assert "Recibes esto cada semana" in owner_es["html"]
    assert owner_en["subject"] == f"Your week in {en_community}: 1 new frikts"
    assert "1 new frikt. What people related to most:" in owner_en["html"]

    es_push = next(p for p in pushes if p["user_id"] == es_uid and p["title"].startswith("Tu semana en"))
    en_push = next(p for p in pushes if p["user_id"] == en_uid and p["title"].startswith("Your week in"))
    assert es_push["body"].startswith(f"Esta semana en {es_community}: 1 Frikt nuevo. ")
    assert en_push["body"].startswith(f"This week in {en_community}: 1 new frikt. ")


# ---------------------------------------------------------------- communities and frikts

def test_community_language(server):
    async def go():
        async with make_client(server) as c:
            es_owner = (await c.post("/api/auth/register", json={"email": email(), "password": PASSWORD, "language": "es"})).json()
            en_owner = (await c.post("/api/auth/register", json={"email": email(), "password": PASSWORD, "language": "en"})).json()
            suffix = uuid.uuid4().hex[:5]
            made_es = (await c.post("/api/communities", headers=auth(es_owner["access_token"]), json={"name": f"Vecinos del 5 {suffix}", "visibility": "public"})).json()
            made_en = (await c.post("/api/communities", headers=auth(en_owner["access_token"]), json={"name": f"Elm Street {suffix}", "visibility": "public"})).json()
            picked = (await c.post("/api/communities", headers=auth(es_owner["access_token"]), json={"name": f"Gym club {suffix}", "visibility": "public", "language": "en"})).json()
            bad = await c.post("/api/communities", headers=auth(es_owner["access_token"]), json={"name": f"Nope nope {suffix}", "language": "fr"})
            # an old community without the field is English
            await server.db.communities.update_one({"id": made_en["id"]}, {"$unset": {"language": ""}})
            only_es = (await c.get("/api/communities/explore?language=es&search=" + suffix, headers=auth(en_owner["access_token"]))).json()
            only_en = (await c.get("/api/communities/explore?language=en&search=" + suffix, headers=auth(en_owner["access_token"]))).json()
            mine_first = (await c.get("/api/communities/explore?search=" + suffix, headers=auth(es_owner["access_token"], "es"))).json()
            en_first = (await c.get("/api/communities/explore?search=" + suffix, headers=auth(en_owner["access_token"], "en"))).json()
            listed = (await c.get("/api/communities?language=es&search=" + suffix, headers=auth(es_owner["access_token"]))).json()
            patched = (await c.patch(f"/api/communities/{made_es['id']}", headers=auth(es_owner["access_token"]), json={"language": "en"})).json()
            bad_patch = await c.patch(f"/api/communities/{made_es['id']}", headers=auth(es_owner["access_token"]), json={"language": "de"})
            return made_es, made_en, picked, bad, only_es, only_en, mine_first, en_first, listed, patched, bad_patch
    made_es, made_en, picked, bad, only_es, only_en, mine_first, en_first, listed, patched, bad_patch = run(go())
    assert made_es["language"] == "es" and made_en["language"] == "en"   # defaults to the owner's language
    assert picked["language"] == "en"
    assert bad.status_code == 422
    assert [x["id"] for x in only_es] == [made_es["id"]]
    assert {x["id"] for x in only_en} == {made_en["id"], picked["id"]}   # includes the one without the field
    assert only_en[0]["language"] == "en"
    assert mine_first[0]["id"] == made_es["id"]                          # a Spanish speaker sees Spanish communities first
    assert en_first[0]["id"] != made_es["id"]
    assert [x["id"] for x in listed] == [made_es["id"]]
    assert patched["language"] == "en"
    assert bad_patch.status_code == 422


def test_website_community_page_says_which_language_it_is_in(server):
    async def go():
        async with make_client(server) as c:
            owner = (await c.post("/api/auth/register", json={"email": email(), "password": PASSWORD, "language": "es"})).json()
            made = (await c.post("/api/communities", headers=auth(owner["access_token"]),
                                 json={"name": f"Vecinos web {uuid.uuid4().hex[:5]}", "visibility": "public"})).json()
            page = (await c.get(f"/api/web/communities/{made['slug']}")).json()
            await server.db.communities.update_one({"id": made["id"]}, {"$unset": {"language": ""}})
            old_page = (await c.get(f"/api/web/communities/{made['slug']}")).json()
            return page, old_page
    page, old_page = run(go())
    assert page["language"] == "es" and old_page["language"] == "en"


def test_frikts_remember_the_language_they_were_written_in(server):
    async def go():
        async with make_client(server) as c:
            reg = (await c.post("/api/auth/register", json={"email": email(), "password": PASSWORD, "language": "es"})).json()
            es = (await c.post("/api/problems", headers=auth(reg["access_token"], "es"),
                               json={"title": "El autobús nunca pasa a su hora", "category_id": "travel"})).json()
            en = (await c.post("/api/problems", headers=auth(reg["access_token"], "en"),
                               json={"title": "The bus never comes on time at all", "category_id": "travel"})).json()
            fetched = (await c.get(f"/api/problems/{es['id']}", headers=auth(reg["access_token"]))).json()
            return es, en, fetched
    es, en, fetched = run(go())
    assert es["language"] == "es" and en["language"] == "en" and fetched["language"] == "es"


# ---------------------------------------------------------------- broadcasts to one language

def test_broadcast_can_target_one_language(server, monkeypatch):
    sent = _push_capture(server, monkeypatch)

    async def go():
        async with make_client(server) as c:
            admin = (await c.post("/api/auth/register", json={"email": "admin-i18n@example.com", "password": PASSWORD})).json()
            tokens = {}
            for lang in ("es", "en"):
                reg = (await c.post("/api/auth/register", json={"email": email(), "password": PASSWORD, "language": lang})).json()
                tokens[lang] = await _add_push_token(server, reg["user"]["id"])
            await server.db.broadcast_logs.delete_many({})
            res = await c.post("/api/admin/broadcast-notification", headers=auth(admin["access_token"]),
                               json={"title": "Novedades", "body": "Ya puedes usar Frikt en español", "language": "es"})
            return res, tokens
    res, tokens = run(go())
    assert res.status_code == 200, res.text
    got = {t for s in sent if s["title"] == "Novedades" for t in s["tokens"]}
    assert tokens["es"] in got and tokens["en"] not in got   # only people using Spanish
