"""Private communities that appear in Explore (name and description visible, frikts only with the
code or after the owner approves a request) and the "show who created it" switch.

    pip install pytest httpx mongomock-motor
    cd backend && python -m pytest tests/test_private_visible.py -q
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
    os.environ.update(MONGO_URL="mongodb://mock", DB_NAME="private_visible_tests", JWT_SECRET="test-secret",
                      ADMIN_EMAILS="admin-pv@example.com")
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
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=srv.app, client=("10.0.0.1", 1)), base_url="http://t")


async def signup(c, name):
    r = await c.post("/api/auth/register", json={"email": f"{uuid.uuid4().hex[:10]}@example.com", "password": "Passw0rd!", "displayName": name})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def slug():
    return "pv-" + uuid.uuid4().hex[:8]


def test_listed_private_appears_in_explore_without_secrets(server):
    async def go():
        async with client(server) as c:
            owner = await signup(c, "Owner1")
            other = await signup(c, "Visitor1")
            s_listed, s_hidden = slug(), slug()
            a = (await c.post("/api/communities", headers=owner, json={"name": "Listed Club", "slug": s_listed, "visibility": "private",
                  "description": "A club for runners", "listed": True})).json()
            b = (await c.post("/api/communities", headers=owner, json={"name": "Hidden Club", "slug": s_hidden, "visibility": "private",
                  "description": "Secret", "listed": False})).json()
            explore = (await c.get("/api/communities/explore", headers=other)).json()
            slugs = [x["slug"] for x in explore]
            assert s_listed in slugs and s_hidden not in slugs
            item = next(x for x in explore if x["slug"] == s_listed)
            assert item["description"] == "A club for runners" and item["requires_code"] is True and item["has_access"] is False
            assert "access_code" not in item and "active_code" not in item and "owner_email" not in item
            assert item["listed"] is True
            # search finds it too
            found = (await c.get("/api/communities/explore", params={"search": "runners"}, headers=other)).json()
            assert s_listed in [x["slug"] for x in found]
            # the frikts stay closed to someone without the code
            detail = (await c.get(f"/api/communities/{a['id']}", headers=other)).json()
            assert detail["has_access"] is False
    run(go())


def test_listed_is_only_for_private(server):
    async def go():
        async with client(server) as c:
            owner = await signup(c, "Owner2")
            r = (await c.post("/api/communities", headers=owner, json={"name": "Open Club", "slug": slug(), "visibility": "unlisted", "listed": True})).json()
            assert r["listed"] is False
            r2 = (await c.patch(f"/api/communities/{r['id']}", headers=owner, json={"visibility": "private", "listed": True})).json()
            assert r2["listed"] is True
            r3 = (await c.patch(f"/api/communities/{r['id']}", headers=owner, json={"visibility": "public"})).json()
            assert r3["listed"] is True  # public ones always appear
    run(go())


def test_creator_is_hidden_unless_the_owner_chooses_to_show_it(server):
    async def go():
        async with client(server) as c:
            owner = await signup(c, "Maria Gym")
            other = await signup(c, "Visitor2")
            hid = (await c.post("/api/communities", headers=owner, json={"name": "Anon Club", "slug": slug(), "visibility": "public"})).json()
            shown = (await c.post("/api/communities", headers=owner, json={"name": "Named Club", "slug": slug(), "visibility": "public", "show_owner": True, "creator_label": "Cafe Pelota"})).json()
            for community, expect in ((hid, False), (shown, True)):
                d = (await c.get(f"/api/communities/{community['id']}", headers=other)).json()
                assert d["show_owner"] is expect
                assert ("creator_label" in d) is expect
                assert "owner_user_id" not in d and "owner_name" not in d
                if expect:
                    assert d["creator_label"] == "Cafe Pelota"  # free text, not the account
                items = (await c.get("/api/communities/explore", headers=other)).json()
                it = next(x for x in items if x["id"] == community["id"])
                assert ("creator_label" in it) is expect and "owner_user_id" not in it
            # the owner can switch it
            r = (await c.patch(f"/api/communities/{hid['id']}", headers=owner, json={"show_owner": True, "creator_label": "@pelota"})).json()
            assert r["show_owner"] is True and r["creator_label"] == "@pelota" and r["is_owner"] is True
            # showing a name needs a name
            bad = await c.post("/api/communities", headers=owner, json={"name": "No Label", "slug": slug(), "visibility": "public", "show_owner": True})
            assert bad.status_code == 400
    run(go())


def test_access_request_flow(server):
    async def go():
        async with client(server) as c:
            owner = await signup(c, "Owner3")
            asker = await signup(c, "Asker3")
            stranger = await signup(c, "Stranger3")
            com = (await c.post("/api/communities", headers=owner, json={"name": "Door Club", "slug": slug(), "visibility": "private", "listed": True})).json()
            cid = com["id"]
            # a request, once
            r = await c.post(f"/api/communities/{cid}/request-join", headers=asker, json={"message": "Hi, I live in the building"})
            assert r.status_code == 200
            assert (await c.post(f"/api/communities/{cid}/request-join", headers=asker, json={})).status_code == 400
            # the owner is told, in the bell
            notes = (await c.get("/api/notifications", headers=owner)).json()
            notes = notes if isinstance(notes, list) else notes.get("notifications", [])
            assert any("Door Club" in n.get("message", "") and n.get("type") == "access_request" for n in notes)
            # only the owner sees and decides requests
            assert (await c.get(f"/api/communities/{cid}/access-requests", headers=stranger)).status_code == 403
            pending = (await c.get(f"/api/communities/{cid}/access-requests", headers=owner)).json()
            assert len(pending) == 1 and pending[0]["message"] == "Hi, I live in the building" and "email" not in str(pending[0]).lower()
            assert (await c.post(f"/api/communities/{cid}/access-requests/{pending[0]['id']}/approve", headers=stranger)).status_code == 403
            ok = await c.post(f"/api/communities/{cid}/access-requests/{pending[0]['id']}/approve", headers=owner)
            assert ok.status_code == 200 and ok.json()["status"] == "approved"
            assert (await c.get(f"/api/communities/{cid}", headers=asker)).json()["has_access"] is True
            assert (await c.get(f"/api/communities/{cid}/access-requests", headers=owner)).json() == []
            # a declined one does not get in
            r2 = await c.post(f"/api/communities/{cid}/request-join", headers=stranger, json={})
            assert r2.status_code == 200
            pend2 = (await c.get(f"/api/communities/{cid}/access-requests", headers=owner)).json()
            d = await c.post(f"/api/communities/{cid}/access-requests/{pend2[0]['id']}/decline", headers=owner)
            assert d.json()["status"] == "declined"
            assert (await c.get(f"/api/communities/{cid}", headers=stranger)).json()["has_access"] is False
    run(go())


def test_public_communities_need_no_request(server):
    async def go():
        async with client(server) as c:
            owner = await signup(c, "Owner4")
            other = await signup(c, "Other4")
            com = (await c.post("/api/communities", headers=owner, json={"name": "Open Door", "slug": slug(), "visibility": "public"})).json()
            assert (await c.post(f"/api/communities/{com['id']}/request-join", headers=other, json={})).status_code == 400
    run(go())


def test_admin_sees_any_community_as_its_owner(server):
    async def go():
        async with client(server) as c:
            owner = await signup(c, "Some Owner")
            admin = (await c.post("/api/auth/register", json={"email": "admin-pv@example.com", "password": "Passw0rd!"})).json()
            admin_h = {"Authorization": f"Bearer {admin['access_token']}"}
            other = await signup(c, "Visitor3")
            made = (await c.post("/api/communities", headers=owner, json={"name": "Admin View", "slug": slug(), "visibility": "private"})).json()
            as_admin = (await c.get(f"/api/communities/{made['id']}", headers=admin_h)).json()
            as_other = (await c.get(f"/api/communities/{made['id']}", headers=other)).json()
            deleted = await c.delete(f"/api/communities/{made['id']}", headers=admin_h)
            return as_admin, as_other, deleted.status_code
    as_admin, as_other, deleted = run(go())
    assert as_admin["is_owner"] is True and as_admin.get("access_code")
    assert as_other["is_owner"] is False and "access_code" not in as_other
    assert deleted == 200


def test_dashboard_can_sort_by_top(server):
    from datetime import datetime, timedelta

    async def go():
        async with client(server) as c:
            owner = await signup(c, "Sorter")
            made = (await c.post("/api/communities", headers=owner, json={"name": "Sort Club", "slug": slug(), "visibility": "public"})).json()
            now = datetime.utcnow()
            await server.db.problems.insert_many([
                {"id": "a" + uuid.uuid4().hex, "title": "new but quiet", "community_id": made["id"], "is_local": True, "status": "active", "is_hidden": False, "relates_count": 1, "comments_count": 0, "created_at": now},
                {"id": "b" + uuid.uuid4().hex, "title": "older but loved", "community_id": made["id"], "is_local": True, "status": "active", "is_hidden": False, "relates_count": 9, "comments_count": 0, "created_at": now - timedelta(days=3)},
            ])
            new = (await c.get(f"/api/communities/{made['id']}/dashboard", headers=owner)).json()["frikts"]
            top = (await c.get(f"/api/communities/{made['id']}/dashboard?sort=top", headers=owner)).json()["frikts"]
            return [f["title"] for f in new], [f["title"] for f in top]
    new, top = run(go())
    assert new[0] == "new but quiet" and top[0] == "older but loved"


def test_widget_reads_a_private_community_only_with_its_own_key(server):
    from datetime import datetime

    async def go():
        async with client(server) as c:
            owner = await signup(c, "Wowner")
            member = await signup(c, "Wmember")
            stranger = await signup(c, "Wstranger")
            made = (await c.post("/api/communities", headers=owner, json={"name": "Widget Club", "slug": slug(), "visibility": "private"})).json()
            full = (await c.get(f"/api/communities/{made['id']}", headers=owner)).json()
            await c.post("/api/communities/join", headers=member, json={"code": full["access_code"]})
            await server.db.problems.insert_many([
                {"id": "w" + uuid.uuid4().hex, "title": "loved", "community_id": made["id"], "is_local": True, "status": "active", "is_hidden": False, "relates_count": 7, "created_at": datetime.utcnow()},
                {"id": "w" + uuid.uuid4().hex, "title": "quiet", "community_id": made["id"], "is_local": True, "status": "active", "is_hidden": False, "relates_count": 1, "created_at": datetime.utcnow()},
            ])
            ok = await c.post(f"/api/communities/{made['id']}/widget-token", headers=member)
            no = await c.post(f"/api/communities/{made['id']}/widget-token", headers=stranger)
            key = {"Authorization": f"Bearer {ok.json()['token']}"}
            got = await c.get(f"/api/widget/communities/{made['id']}/frikts?sort=top", headers=key)
            # the widget key is not a login: it opens nothing else
            me = await c.get("/api/auth/me", headers=key)
            none = await c.get(f"/api/widget/communities/{made['id']}/frikts")
            return ok.status_code, no.status_code, got.status_code, [f["title"] for f in got.json()], me.status_code, none.status_code
    ok, no, got, titles, me, none = run(go())
    assert (ok, no, got) == (200, 403, 200)
    assert titles == ["loved", "quiet"]
    assert me == 401 and none == 401
