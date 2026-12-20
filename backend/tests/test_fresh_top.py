"""The quiet Home feed ("Top") lets new frikts rise above old ones with many relates.

    pip install pytest httpx mongomock-motor
    cd backend && python -m pytest tests/test_fresh_top.py -q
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
    os.environ.update(MONGO_URL="mongodb://mock", DB_NAME="fresh_top_tests", JWT_SECRET="test-secret",
                      ADMIN_EMAILS="admin-ft@example.com")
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


def test_new_frikts_can_outrank_old_popular_ones(server):
    from datetime import datetime, timedelta

    def problem(title, relates, days_old):
        return {"id": uuid.uuid4().hex, "title": title, "description": "", "category_id": "other", "user_id": "u1",
                "user_name": "Someone", "is_local": False, "is_hidden": False, "status": "active",
                "relates_count": relates, "comments_count": 0, "unique_commenters": 0,
                "created_at": datetime.utcnow() - timedelta(days=days_old)}

    async def go():
        await server.db.problems.delete_many({})
        # Fewer than 5 recent frikts, so the feed falls back to ranking everything
        await server.db.problems.insert_many([problem("old favorite", 19, 200), problem("old second", 17, 270), problem("brand new", 2, 0)])
        got = await server.get_problems(feed="trending", category_id=None, community_id=None, search=None,
                                        limit=10, skip=0, sort_by=None, user=None)
        return [p.title for p in got]
    titles = run(go())
    assert titles[0] == "brand new", titles
    assert titles.index("old favorite") < titles.index("old second")
