"""frikt.com/start-here: a business creates a suggestion box from a flyer, confirms its email later.

    pip install pytest httpx mongomock-motor
    cd backend && python -m pytest tests/test_flyer_start.py -q
"""
import asyncio
import os
import sys
import uuid
from pathlib import Path

import pytest

httpx = pytest.importorskip("httpx")
pytest.importorskip("mongomock_motor")
BACKEND = Path(__file__).resolve().parent.parent


@pytest.fixture(scope="module")
def server():
    os.environ.update(MONGO_URL="mongodb://mock", DB_NAME="flyer_start_tests", JWT_SECRET="test-secret",
                      ADMIN_EMAILS="admin-fs@example.com")
    import motor.motor_asyncio
    import mongomock_motor
    real = motor.motor_asyncio.AsyncIOMotorClient
    motor.motor_asyncio.AsyncIOMotorClient = mongomock_motor.AsyncMongoMockClient
    sys.path.insert(0, str(BACKEND))
    try:
        import logging
        logging.disable(logging.CRITICAL)
        import server as srv
    except Exception as exc:  # pragma: no cover
        pytest.skip(f"server.py can't be imported on this machine: {exc}")
    finally:
        motor.motor_asyncio.AsyncIOMotorClient = real
    srv.limiter.enabled = False
    return srv


def run(coro):
    return asyncio.run(coro)


def client(srv):
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=srv.app, client=("10.0.0.%d" % (uuid.uuid4().int % 200 + 1), 1)), base_url="http://t")


def form(**over):
    base = {"name": "Cafe " + uuid.uuid4().hex[:6], "business_type": "cafe", "kind": "suggestion_box", "prompt": "",
            "email": f"owner-{uuid.uuid4().hex[:8]}@example.com", "language": "en", "campaign": "dic26", "consent": True}
    base.update(over)
    return base


@pytest.fixture
def outbox(server, monkeypatch):
    sent = []

    async def fake(to, subject, html, text, unsubscribe_url=None):
        sent.append({"to": to, "subject": subject, "text": text, "html": html})
        return True
    monkeypatch.setattr(server, "send_email", fake)
    monkeypatch.setattr(server, "email_enabled", lambda: True)
    return sent


def token_in(text, marker):
    import re
    return re.search(marker + r"/([A-Za-z0-9._-]+)", text).group(1)


def test_creates_at_once_and_hides_the_owner_data(server, outbox):
    async def go():
        async with client(server) as c:
            r = await c.post("/api/web/start-here/communities", json=form(name="Cafe La Esquina"))
            made = r.json()
            full = await server.db.communities.find_one({"id": made["id"]}, {"_id": 0})
            public = (await c.get(f"/api/communities/{made['id']}")).json()
            return r.status_code, made, full, public
    status, made, full, public = run(go())
    assert status == 200 and made["email_sent"] is True and made["setup_token"]
    assert made["url"].endswith("/" + made["slug"])
    assert full["visibility"] == "unlisted" and full["read_mode"] == "owner" and full["listed"] is False
    assert full["owner_user_id"] is None and full["flyer"]["confirmed"] is False
    assert "flyer" not in public and "owner_email" not in public
    assert outbox and "/start-here/confirm/" in outbox[0]["text"]


def test_open_kind_lets_everyone_read(server, outbox):
    async def go():
        async with client(server) as c:
            made = (await c.post("/api/web/start-here/communities", json=form(kind="open"))).json()
            return await server.db.communities.find_one({"id": made["id"]}, {"_id": 0})
    assert run(go())["read_mode"] == "everyone"


def test_confirming_creates_the_account_and_makes_them_owner(server, outbox):
    async def go():
        async with client(server) as c:
            f = form()
            made = (await c.post("/api/web/start-here/communities", json=f)).json()
            tok = token_in(outbox[-1]["text"], "start-here/confirm")
            first = (await c.post("/api/web/start-here/confirm", json={"token": tok})).json()
            second = (await c.post("/api/web/start-here/confirm", json={"token": tok})).json()
            user = await server.db.users.find_one({"email": f["email"]})
            comm = await server.db.communities.find_one({"id": made["id"]}, {"_id": 0})
            # nobody can sign in with a guessed password
            login = await c.post("/api/auth/login", json={"email": f["email"], "password": "password123"})
            return first, second, user, comm, login.status_code
    first, second, user, comm, login = run(go())
    assert first["confirmed"] and first["account_created"] and not first["already"]
    assert second["already"] and not second["account_created"]
    assert user and comm["owner_user_id"] == user["id"] and comm["flyer"]["confirmed"] is True
    assert login == 401


def test_an_existing_account_gets_the_community(server, outbox):
    async def go():
        async with client(server) as c:
            email = f"old-{uuid.uuid4().hex[:6]}@example.com"
            reg = (await c.post("/api/auth/register", json={"email": email, "password": "Passw0rd!"})).json()
            made = (await c.post("/api/web/start-here/communities", json=form(email=email))).json()
            tok = token_in(outbox[-1]["text"], "start-here/confirm")
            res = (await c.post("/api/web/start-here/confirm", json={"token": tok})).json()
            comm = await server.db.communities.find_one({"id": made["id"]}, {"_id": 0})
            return reg["user"]["id"], res, comm
    uid, res, comm = run(go())
    assert res["account_created"] is False and comm["owner_user_id"] == uid


def test_consent_honeypot_and_bad_tokens(server, outbox):
    async def go():
        async with client(server) as c:
            no_consent = await c.post("/api/web/start-here/communities", json=form(consent=False))
            bot = await c.post("/api/web/start-here/communities", json=form(website="http://spam"))
            bad = await c.post("/api/web/start-here/confirm", json={"token": "x" * 30})
            before = await server.db.communities.count_documents({"created_via": "flyer"})
            return no_consent.status_code, bot.status_code, bot.json()["id"], bad.status_code, before
    no_consent, bot, bot_id, bad, _ = run(go())
    assert no_consent == 400 and bot == 200 and bot_id == "" and bad == 400


def test_print_request_and_setup_page(server, outbox, monkeypatch):
    monkeypatch.setattr(server, "ADMIN_ALERT_EMAIL", "alerts@example.com")
    async def go():
        async with client(server) as c:
            made = (await c.post("/api/web/start-here/communities", json=form())).json()
            tok = made["setup_token"]
            setup = (await c.get(f"/api/web/start-here/setup/{tok}")).json()
            missing = await c.post(f"/api/web/start-here/setup/{tok}/print", json={"choice": "print", "name": "Ana"})
            ok = await c.post(f"/api/web/start-here/setup/{tok}/print", json={
                "choice": "print", "name": "Ana", "line1": "1 High St", "city": "Melbourne", "postcode": "3000", "country": "Australia"})
            after = (await c.get(f"/api/web/start-here/setup/{tok}")).json()
            return setup, missing.status_code, ok.status_code, after
    setup, missing, ok, after = run(go())
    assert setup["confirmed"] is False and setup["email"].endswith("@example.com") and "*" in setup["email"]
    assert any("Print request" in m["subject"] for m in outbox) or not server.ADMIN_ALERT_EMAIL
    assert missing == 400 and ok == 200 and after["print"]["status"] == "requested" and after["print"]["city"] == "Melbourne"


def test_weekly_digest_only_for_confirmed_with_news(server, outbox, monkeypatch):
    from datetime import datetime, timedelta
    import zoneinfo

    class Monday(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime(2026, 12, 28, 9, 0, tzinfo=tz)  # a Monday morning in Melbourne
    monkeypatch.setattr(server, "datetime", Monday)

    async def go():
        async with client(server) as c:
            await server.db.communities.delete_many({"created_via": "flyer"})
            confirmed = (await c.post("/api/web/start-here/communities", json=form(name="Confirmed Cafe"))).json()
            tok = token_in(outbox[-1]["text"], "start-here/confirm")
            await c.post("/api/web/start-here/confirm", json={"token": tok})
            quiet = (await c.post("/api/web/start-here/communities", json=form(name="Quiet Cafe"))).json()
            tok2 = token_in(outbox[-1]["text"], "start-here/confirm")
            await c.post("/api/web/start-here/confirm", json={"token": tok2})
            unconfirmed = (await c.post("/api/web/start-here/communities", json=form(name="Unconfirmed Cafe"))).json()
            now = datetime.utcnow() + timedelta(minutes=1)
            for cid, title in ((confirmed["id"], "The music is too loud"), (unconfirmed["id"], "Never read")):
                await server.db.problems.insert_one({"id": uuid.uuid4().hex, "title": title, "community_id": cid, "is_local": True,
                                                     "status": "active", "is_hidden": False, "relates_count": 3, "created_at": now})
            outbox.clear()
            await server.send_weekly_flyer_digests()
            first = [m["subject"] for m in outbox]
            outbox.clear()
            await server.send_weekly_flyer_digests()  # again: nothing new, already sent
            return first, len(outbox)
    first, again = run(go())
    assert len(first) == 1 and "Confirmed Cafe" in first[0] and again == 0


def test_unsubscribe_and_reserved_names(server, outbox):
    async def go():
        async with client(server) as c:
            made = (await c.post("/api/web/start-here/communities", json=form(name="Start Here"))).json()
            utok = server.create_purpose_token(made["id"], "flyer_unsub")
            res = await c.post("/api/web/start-here/unsubscribe", json={"token": utok})
            comm = await server.db.communities.find_one({"id": made["id"]}, {"_id": 0})
            return made["slug"], res.status_code, comm["flyer"]["weekly_email"]
    slug_, status, weekly = run(go())
    assert slug_ != "start-here" and status == 200 and weekly is False


def test_posting_from_a_poster_link_records_where_the_qr_was(server, outbox):
    async def go():
        async with client(server) as c:
            made = (await c.post("/api/web/start-here/communities", json=form())).json()
            r1 = await c.post(f"/api/web/communities/{made['slug']}/frikts", json={"title": "The music is far too loud here", "placement": "bathroom"})
            r2 = await c.post(f"/api/web/communities/{made['slug']}/frikts", json={"title": "Please add oat milk to the menu", "placement": "nonsense"})
            doc = await server.db.problems.find({"community_id": made["id"]}).to_list(10)
            return r1.status_code, r2.status_code, sorted((p["title"], p.get("placement")) for p in doc)
    s1, s2, rows = run(go())
    assert s1 == 200 and s2 == 200
    assert rows == [("Please add oat milk to the menu", None), ("The music is far too loud here", "bathroom")]


def test_owner_opens_the_poster_page_from_the_app(server, outbox):
    async def go():
        async with client(server) as c:
            email = f"own-{uuid.uuid4().hex[:6]}@example.com"
            reg = (await c.post("/api/auth/register", json={"email": email, "password": "Passw0rd!"})).json()
            h = {"Authorization": f"Bearer {reg['access_token']}"}
            other = (await c.post("/api/auth/register", json={"email": f"x-{uuid.uuid4().hex[:6]}@example.com", "password": "Passw0rd!"})).json()
            comm = (await c.post("/api/communities", json={"name": "My Gym", "visibility": "unlisted"}, headers=h)).json()
            ok = await c.post(f"/api/communities/{comm['id']}/poster-link", headers=h)
            nope = await c.post(f"/api/communities/{comm['id']}/poster-link", headers={"Authorization": f"Bearer {other['access_token']}"})
            tok = ok.json()["url"].rsplit("/", 1)[1]
            setup = await c.get(f"/api/web/start-here/setup/{tok}")
            return ok.status_code, nope.status_code, setup.status_code, setup.json()
    ok, nope, st, setup = run(go())
    assert ok == 200 and nope == 403 and st == 200 and setup["confirmed"] is True and setup["name"] == "My Gym"


def test_flyer_owners_do_not_get_the_generic_weekly_emails(server, outbox):
    async def go():
        async with client(server) as c:
            await server.db.communities.delete_many({"created_via": "flyer"})
            made = (await c.post("/api/web/start-here/communities", json=form(name="Dup Cafe"))).json()
            tok = token_in(outbox[-1]["text"], "start-here/confirm")
            await c.post("/api/web/start-here/confirm", json={"token": tok})
            from datetime import datetime, timedelta
            old = datetime.utcnow() - timedelta(days=10)
            await server.db.communities.update_one({"id": made["id"]}, {"$set": {"created_at": old, "last_summary_at": None}})
            await server.db.problems.insert_one({"id": uuid.uuid4().hex, "title": "The music is far too loud", "community_id": made["id"], "is_local": True,
                                                 "status": "active", "is_hidden": False, "relates_count": 2, "created_at": datetime.utcnow()})
            outbox.clear()
            await server.send_weekly_owner_summaries()
            return [m["subject"] for m in outbox]
    assert run(go()) == []


def test_community_owner_summary_has_unsubscribe_and_respects_it(server, outbox):
    async def go():
        from datetime import datetime, timedelta
        async with client(server) as c:
            email = f"own2-{uuid.uuid4().hex[:6]}@example.com"
            reg = (await c.post("/api/auth/register", json={"email": email, "password": "Passw0rd!"})).json()
            h = {"Authorization": f"Bearer {reg['access_token']}"}
            comm = (await c.post("/api/communities", json={"name": "Summary Gym", "visibility": "unlisted"}, headers=h)).json()

            async def run_week():
                await server.db.communities.update_one({"id": comm["id"]}, {"$set": {"created_at": datetime.utcnow() - timedelta(days=10), "last_summary_at": None}})
                await server.db.problems.insert_one({"id": uuid.uuid4().hex, "title": "The showers are cold", "community_id": comm["id"], "is_local": True,
                                                     "status": "active", "is_hidden": False, "relates_count": 1, "created_at": datetime.utcnow()})
                outbox.clear()
                await server.send_weekly_owner_summaries()
                return list(outbox)
            first = await run_week()
            import re
            link = re.search(r"unsubscribe=([A-Za-z0-9._-]+)", first[0]["text"]).group(1) if first else None
            res = await c.post("/api/web/notify/unsubscribe", json={"token": link}) if link else None
            second = await run_week()
            return first, res.status_code if res else None, second
    first, status, second = run(go())
    assert len(first) == 1 and "unsubscribe=" in first[0]["html"] and status == 200 and second == []
