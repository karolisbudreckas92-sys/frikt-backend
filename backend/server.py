from fastapi import FastAPI, APIRouter, HTTPException, Depends, status, BackgroundTasks, UploadFile, Request
from fastapi import File as FastAPIFile
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.staticfiles import StaticFiles
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from slowapi import Limiter
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
import sentry_sdk
import os
import logging
import asyncio
import hashlib
import time
import re
from better_profanity import profanity
from pathlib import Path
import cloudinary
import i18n
from i18n import Language
from profanity_es import contains_spanish_profanity
from starlette.exceptions import HTTPException as StarletteHTTPException
from fastapi.exception_handlers import http_exception_handler, request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.utils import is_body_allowed_for_status_code
import cloudinary.uploader
from pathlib import Path
from pydantic import BaseModel, Field, EmailStr, field_validator
from typing import List, Optional
import uuid
import secrets
from datetime import datetime, timedelta, date as date_type
import jwt
from passlib.context import CryptContext
import httpx

# Optional import for resend (email service)
try:
    import resend
    RESEND_AVAILABLE = True
except ImportError:
    RESEND_AVAILABLE = False
    logging.warning("resend package not installed - password reset emails will be disabled")

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# Sentry initialization (before app creation)
SENTRY_DSN = os.environ.get("SENTRY_DSN")
if SENTRY_DSN:
    sentry_sdk.init(
        dsn=SENTRY_DSN,
        environment=os.environ.get("ENVIRONMENT", "production"),
        traces_sample_rate=0.1,
        send_default_pii=False,
    )

# Profanity filter initialization.
# Frikt is for venting, so everyday swearing ("damn", "crap", "shit", "hell"...) is allowed.
# Only slurs, explicit sexual content, the strongest swear words and incitement to harm are
# blocked: moderation/blocked_words.txt (curated) plus moderation/blocklist.txt (extra words).
MODERATION_DIR = ROOT_DIR / "moderation"
BLOCKED_WORDS_PATH = MODERATION_DIR / "blocked_words.txt"
BLOCKLIST_PATH = MODERATION_DIR / "blocklist.txt"


def _read_word_file(path) -> list:
    if not path.exists():
        return []
    with open(path) as f:
        return [w.strip().lower() for w in f.readlines() if w.strip() and not w.strip().startswith("#")]


_blocked_words = _read_word_file(BLOCKED_WORDS_PATH) + _read_word_file(BLOCKLIST_PATH)
if _blocked_words:
    profanity.load_censor_words(list(dict.fromkeys(_blocked_words)))
else:
    # Never run without a filter: fall back to the library's default list
    profanity.load_censor_words()

CONTENT_VIOLATION_MSG = "Frikt doesn't allow slurs, hate or explicit language. Please rephrase it."

def check_profanity(*texts: str):
    """Raise 400 if any text contains blocked words, English (better_profanity, above) or
    Spanish (moderation/blocked_words_es.txt). Both are checked on everything people write."""
    for text in texts:
        if text and (profanity.contains_profanity(text) or contains_spanish_profanity(text)):
            raise HTTPException(status_code=400, detail=CONTENT_VIOLATION_MSG)

# Admin report alert throttle (in-memory, per-admin)
_last_admin_alert_time: dict = {}
ADMIN_ALERT_THROTTLE_SECONDS = 300  # 5 minutes

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ.get('DB_NAME', 'pathgro_db')]

# JWT Settings
SECRET_KEY = os.environ.get('JWT_SECRET', 'pathgro-secret-key-change-in-production')
if not os.environ.get('JWT_SECRET'):
    # The fallback above is public (it is in the repository), so anyone could forge tokens.
    logging.critical("SECURITY: JWT_SECRET is not set - using the public default key. Set JWT_SECRET in the environment!")
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_DAYS = 30

# Admin Settings
ADMIN_EMAILS = [e.strip().lower() for e in os.environ.get('ADMIN_EMAILS', '').split(',') if e.strip()]

# Email Settings (Resend)
RESEND_API_KEY = os.environ.get('RESEND_API_KEY', '')
SENDER_EMAIL = os.environ.get('SENDER_EMAIL', 'onboarding@resend.dev')
ADMIN_ALERT_EMAIL = os.environ.get('ADMIN_ALERT_EMAIL', '').strip()
APP_NAME = "FRIKT"
RESET_TOKEN_EXPIRE_HOURS = 1  # Password reset tokens expire after 1 hour

# Initialize Resend if API key is present and package is available
if RESEND_API_KEY and RESEND_AVAILABLE:
    resend.api_key = RESEND_API_KEY

# Password hashing
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

# Security
security = HTTPBearer(auto_error=False)

# Create the main app
app = FastAPI(title="FRIKT API")
api_router = APIRouter(prefix="/api")

# Rate limiter - use X-Forwarded-For behind reverse proxy (Railway)
# SECURITY: the left-most X-Forwarded-For entries are supplied by the client and can be
# forged to dodge rate limits. Only the entries appended by our own proxies can be trusted,
# so we read the entry TRUSTED_PROXY_HOPS positions from the right (1 = Railway's edge).
TRUSTED_PROXY_HOPS = int(os.environ.get("TRUSTED_PROXY_HOPS", "1"))

def get_real_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded and TRUSTED_PROXY_HOPS > 0:
        parts = [p.strip() for p in forwarded.split(",") if p.strip()]
        if parts:
            return parts[-min(TRUSTED_PROXY_HOPS, len(parts))]
    return request.client.host if request.client else "unknown"

limiter = Limiter(key_func=get_real_ip)
app.state.limiter = limiter

# ---------- Rate limits ----------
# Two layers, so a whole room on one Wi-Fi (a gym, a meeting, a class) can sign up and post
# at the same time without being blocked, while one person still can't flood:
#  1. Per network address (slowapi decorators on each route): generous.
#  2. Per person (check_person_limit): tight, counted on the signed-in user or the web guest.
# Wrong passwords and wrong access codes are counted separately, so the people who get it
# right never use up the budget of the ones who don't, and one person's typos on a shared
# network (campus, carrier, venue Wi-Fi) don't lock out everyone else on it:
#  - a wrong password counts against the account from that network (10/h), against the
#    account from anywhere (40/h) and, much higher, against the network as a whole (150/h);
#  - a wrong access code counts against the network (150/h) and against the community (300/h).
# Counters live in memory (like slowapi's own), per server process. Turning slowapi off
# (limiter.enabled = False, used by local test servers) turns all of these off too.
_rate_hits: dict = {}
LOGIN_FAILURES_PER_IP_PER_HOUR = int(os.environ.get("LOGIN_FAILURES_PER_IP_PER_HOUR", "150"))
LOGIN_FAILURES_PER_ACCOUNT_PER_IP_PER_HOUR = int(os.environ.get("LOGIN_FAILURES_PER_ACCOUNT_PER_IP_PER_HOUR", "10"))
LOGIN_FAILURES_PER_ACCOUNT_PER_HOUR = int(os.environ.get("LOGIN_FAILURES_PER_ACCOUNT_PER_HOUR", "40"))
CODE_FAILURES_PER_IP_PER_HOUR = int(os.environ.get("CODE_FAILURES_PER_IP_PER_HOUR", "150"))
CODE_FAILURES_PER_COMMUNITY_PER_HOUR = int(os.environ.get("CODE_FAILURES_PER_COMMUNITY_PER_HOUR", "300"))


def _recent_hits(key: str, window: int, now: float) -> list:
    return [t for t in _rate_hits.get(key, ()) if now - t < window]


def _prune_rate_hits(now: float) -> None:
    for k in [k for k, v in _rate_hits.items() if not v or now - v[-1] > 86400]:
        _rate_hits.pop(k, None)


def check_person_limit(person_id, scope: str, *rules) -> None:
    """429 if this person (user or web guest id) did `scope` too often. rules: (max_hits, seconds)."""
    if not person_id or not limiter.enabled:
        return
    now = time.time()
    if len(_rate_hits) > 50000:
        _prune_rate_hits(now)
    pending = []
    for max_hits, seconds in rules:
        key = f"{scope}:{person_id}:{seconds}"
        recent = _recent_hits(key, seconds, now)
        if len(recent) >= max_hits:
            _rate_hits[key] = recent
            raise HTTPException(status_code=429, detail="Too many requests. Try again later.")
        pending.append((key, recent))
    for key, recent in pending:
        recent.append(now)
        _rate_hits[key] = recent


def too_many_failures(scope: str, who: str, max_failures: int, seconds: int = 3600) -> bool:
    if not limiter.enabled:
        return False
    return len(_recent_hits(f"fail:{scope}:{who}", seconds, time.time())) >= max_failures


def record_failure(scope: str, who: str, seconds: int = 3600) -> None:
    if not limiter.enabled:
        return
    now = time.time()
    if len(_rate_hits) > 50000:
        _prune_rate_hits(now)
    key = f"fail:{scope}:{who}"
    recent = _recent_hits(key, seconds, now)
    recent.append(now)
    _rate_hits[key] = recent


def login_blocked(ip: str, email: str) -> bool:
    """Too many wrong passwords: for this account from this network, for this account from
    anywhere, or from this network across many accounts (the last one is deliberately high)."""
    return (
        too_many_failures("login_acct_ip", f"{ip}|{email}", LOGIN_FAILURES_PER_ACCOUNT_PER_IP_PER_HOUR)
        or too_many_failures("login_acct", email, LOGIN_FAILURES_PER_ACCOUNT_PER_HOUR)
        or too_many_failures("login_ip", ip, LOGIN_FAILURES_PER_IP_PER_HOUR)
    )


def login_failed(ip: str, email: str) -> None:
    record_failure("login_acct_ip", f"{ip}|{email}")
    record_failure("login_acct", email)
    record_failure("login_ip", ip)


def guard_code_attempts(request: Request, community_id: Optional[str] = None) -> None:
    """Stop a network (or an attack on one community) that keeps guessing access codes.
    Only wrong codes count; right ones are free."""
    if (
        too_many_failures("code_ip", get_real_ip(request), CODE_FAILURES_PER_IP_PER_HOUR)
        or (community_id and too_many_failures("code_comm", community_id, CODE_FAILURES_PER_COMMUNITY_PER_HOUR))
    ):
        raise HTTPException(status_code=429, detail="Too many wrong codes. Try again later.")


def code_failed(request: Request, community_id: Optional[str] = None) -> None:
    record_failure("code_ip", get_real_ip(request))
    if community_id:
        record_failure("code_comm", community_id)


@app.exception_handler(RateLimitExceeded)
async def rate_limit_handler(request: Request, exc: RateLimitExceeded):
    from fastapi.responses import JSONResponse
    return JSONResponse(
        status_code=429,
        content={"detail": i18n.translate_error("Too many requests. Try again later.")}
    )


@app.exception_handler(StarletteHTTPException)
async def localized_http_exception_handler(request: Request, exc: StarletteHTTPException):
    """Error messages in the language the app or website is showing (Accept-Language). The
    messages are written in English where they are raised; the ones we have translated are
    swapped here, anything else stays in English. `detail` keeps its name and shape. The few
    errors clients have to recognise also carry a `code` that is the same in every language."""
    code = i18n.error_code(exc.detail)
    if i18n.current_language() != i18n.DEFAULT_LANGUAGE and isinstance(exc.detail, str):
        translated = i18n.translate_error(exc.detail)
        if translated != exc.detail:
            exc = StarletteHTTPException(status_code=exc.status_code, detail=translated,
                                         headers=getattr(exc, "headers", None))
    if code and is_body_allowed_for_status_code(exc.status_code):
        from fastapi.responses import JSONResponse
        return JSONResponse({"detail": exc.detail, "code": code}, status_code=exc.status_code,
                            headers=getattr(exc, "headers", None))
    return await http_exception_handler(request, exc)


@app.exception_handler(RequestValidationError)
async def localized_validation_handler(request: Request, exc: RequestValidationError):
    """422 for a field that fails validation: same body as FastAPI's own, with the `msg` of
    each error in the language the app or website is showing."""
    if i18n.current_language() == i18n.DEFAULT_LANGUAGE:
        return await request_validation_exception_handler(request, exc)
    from fastapi.responses import JSONResponse
    from fastapi.encoders import jsonable_encoder
    return JSONResponse(status_code=422, content={"detail": jsonable_encoder([i18n.translate_validation_error(e) for e in exc.errors()])})


def resolve_language(explicit: Optional[str] = None) -> str:
    """The language for a new person or guest: the one they picked, else the one the app or
    website is showing right now (Accept-Language), else English."""
    return i18n.normalize_language(explicit) if explicit else i18n.current_language()


async def user_language(user_id: str) -> str:
    """The language to write to a person in (push notifications, in-app notifications, emails).
    Unknown people and accounts from before languages existed get English."""
    person = await db.users.find_one({"id": user_id}, {"_id": 0, "language": 1}) if user_id else None
    return i18n.normalize_language((person or {}).get("language"))

# Regex safety helper
def safe_regex(text: str) -> str:
    """Escape user input for safe use in MongoDB $regex, capped at 100 chars."""
    return re.escape(text.strip()[:100])

# Create uploads directory (kept as fallback for old URLs)
UPLOADS_DIR = Path("/app/backend/uploads/avatars")
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)

# Mount static files for serving old uploaded avatars (fallback)
app.mount("/api/uploads", StaticFiles(directory="/app/backend/uploads"), name="uploads")

# Cloudinary configuration
cloudinary.config(
    cloud_name=os.environ.get("CLOUDINARY_CLOUD_NAME"),
    api_key=os.environ.get("CLOUDINARY_API_KEY"),
    api_secret=os.environ.get("CLOUDINARY_API_SECRET"),
    secure=True
)

# Configure logging
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)
# An earlier logging.warning() (e.g. "resend package not installed") configures the root
# logger at WARNING before basicConfig runs, which then does nothing and every INFO log of
# this app is dropped. Set our own level explicitly so INFO logs always reach the output.
logger.setLevel(logging.INFO)

# ===================== MODELS =====================

# Predefined Categories
CATEGORIES = [
    {"id": "money", "name": "Money", "icon": "cash-outline", "color": "#10B981"},
    {"id": "work", "name": "Work", "icon": "briefcase-outline", "color": "#3B82F6"},
    {"id": "health", "name": "Health", "icon": "heart-outline", "color": "#EF4444"},
    {"id": "home", "name": "Home", "icon": "home-outline", "color": "#F59E0B"},
    {"id": "tech", "name": "Tech", "icon": "hardware-chip-outline", "color": "#8B5CF6"},
    {"id": "school", "name": "School", "icon": "school-outline", "color": "#EC4899"},
    {"id": "relationships", "name": "Relationships", "icon": "people-outline", "color": "#F97316"},
    {"id": "travel", "name": "Travel/Transport", "icon": "car-outline", "color": "#06B6D4"},
    {"id": "services", "name": "Services", "icon": "construct-outline", "color": "#84CC16"},
    # Frikts posted without picking a category ("Skip details" in the app, or the web)
    {"id": "other", "name": "Other", "icon": "ellipsis-horizontal-outline", "color": "#9CA3AF"},
    {"id": "local", "name": "Local", "icon": "location-outline", "color": "#E85D3A"},
]

FREQUENCY_OPTIONS = ["daily", "weekly", "monthly", "rare"]
PAIN_LEVELS = [1, 2, 3, 4, 5]
WILLING_TO_PAY = ["$0", "$1-10", "$10-50", "$50+"]

# ===================== GAMIFICATION SYSTEM =====================

# Test accounts to exclude from OG/Early badges
TEST_ACCOUNTS = ["velvetcrumb", "noxloop", "graydrizzle", "toastedblip", "cuatropatas", "eleclerk", "driftmoss"]

# Badge definitions - 45 total (27 core + 18 category)
BADGES = {
    # A. Visit Streaks (5 badges)
    "streak_2": {"name": "Just Browsing", "icon": "👀", "threshold": 2, "category": "streak",
                 "description": "You're starting to like the drama, aren't you?"},
    "streak_7": {"name": "Hooked", "icon": "🍿", "threshold": 7, "category": "streak",
                 "description": "One week of pure friction. Welcome home."},
    "streak_14": {"name": "Regular Visitor", "icon": "☕", "threshold": 14, "category": "streak",
                  "description": "You check Frikt more than your bank account."},
    "streak_30": {"name": "Mayor of Frikt", "icon": "🏛️", "threshold": 30, "category": "streak",
                  "description": "You basically live here now. Want a key?"},
    "streak_100": {"name": "I Love Problems", "icon": "🤯", "threshold": 100, "category": "streak",
                   "description": "100 days of complaining. Seek help. (Just kidding, keep going)."},
    
    # B. Explorer (3 badges)
    "explorer_3": {"name": "Curious Human", "icon": "🧭", "threshold": 3, "category": "explorer",
                   "description": "Just a quick peek at other people's misery."},
    "explorer_25": {"name": "Nosey", "icon": "🕵️", "threshold": 25, "category": "explorer",
                    "description": "Admit it, you love a good gossip session."},
    "explorer_100": {"name": "Rabbit Hole", "icon": "🕳️", "threshold": 100, "category": "explorer",
                     "description": "You've officially scrolled to the bottom of human frustration."},
    
    # C. The Relater (5 badges)
    "relater_1": {"name": "Not Alone", "icon": "🫂", "threshold": 1, "category": "relater",
                  "description": "First time feeling someone else's pain. It bonds us."},
    "relater_10": {"name": "Empathy Expert", "icon": "🤝", "threshold": 10, "category": "relater",
                   "description": "You're the friend everyone needs but nobody deserves."},
    "relater_50": {"name": "Honorary Therapist", "icon": "🛋️", "threshold": 50, "category": "relater",
                   "description": "You've listened to more problems than a professional."},
    "relater_200": {"name": "Community Pillar", "icon": "🧱", "threshold": 200, "category": "relater",
                    "description": "The glue holding this frustrated community together."},
    "relater_500": {"name": "Frikt Saint", "icon": "😇", "threshold": 500, "category": "relater",
                    "description": "You have the patience of a god. Or you're just very bored."},
    
    # D. Friction Creator (5 badges)
    "creator_1": {"name": "First Vent", "icon": "💣", "threshold": 1, "category": "creator",
                  "description": "It feels good to let it out, doesn't it?"},
    "creator_5": {"name": "Professional Hater", "icon": "🎤", "threshold": 5, "category": "creator",
                  "description": "You clearly have a lot to complain about. We love it."},
    "creator_10": {"name": "Certified Complainer", "icon": "📢", "threshold": 10, "category": "creator",
                   "description": "Official Karen status achieved. Management is terrified."},
    "drama_influencer": {"name": "Drama Influencer", "icon": "🤳", "threshold": 20, "category": "viral", "hidden": True,
                         "description": "Your misfortune is officially our entertainment."},
    "universal_problem": {"name": "Universal Problem", "icon": "🌍", "threshold": 50, "category": "viral", "hidden": True,
                          "description": "You've united the world through a shared annoyance."},
    
    # E. The Commenter (3 badges)
    "commenter_1": {"name": "Helpful Stranger", "icon": "💬", "threshold": 1, "category": "commenter",
                    "description": "Giving advice to a stranger. How noble."},
    "commenter_10": {"name": "Conversation Starter", "icon": "🗣️", "threshold": 10, "category": "commenter",
                     "description": "You always have something to say, don't you?"},
    "commenter_25": {"name": "Internet Philosopher", "icon": "🧠", "threshold": 25, "category": "commenter",
                     "description": "Deep thoughts about shallow problems."},
    
    # F. Social Impact (3 badges)
    "impact_5": {"name": "You're Not Crazy", "icon": "😅", "threshold": 5, "category": "impact",
                 "description": "5 people agree: that thing is definitely annoying."},
    "impact_25": {"name": "Relatable Pain", "icon": "🔥", "threshold": 25, "category": "impact",
                  "description": "You've touched a nerve. 25 nerves, to be exact."},
    "impact_100": {"name": "Everyone Feels This", "icon": "🌎", "threshold": 100, "category": "impact",
                   "description": "Congratulations, you've found a glitch in the Matrix."},
    
    # G. Special Milestones (3 badges)
    "follow_5": {"name": "Nosey Neighbor", "icon": "🕵️‍♂️", "threshold": 5, "category": "special",
                 "description": "You want to know what everyone's complaining about, don't you?"},
    "og_member": {"name": "OG Member", "icon": "🛡️", "threshold": None, "category": "special",
                  "description": "You were here before it was cool. A true Frikt-ster.",
                  "date_before": "2026-03-15"},
    "early_frikter": {"name": "Early Frikter", "icon": "🚀", "threshold": None, "category": "special",
                      "description": "You saw the potential in complaining early on.",
                      "date_before": "2026-06-01"},
}

# Category badges - generated dynamically for each category
CATEGORY_IDS = ["money", "work", "health", "home", "tech", "school", "relationships", "travel", "services"]
CATEGORY_NAMES = {
    "money": "Money", "work": "Work", "health": "Health", "home": "Home",
    "tech": "Tech", "school": "School", "relationships": "Relationships",
    "travel": "Travel", "services": "Services"
}

# Add category badges to BADGES dict
for cat_id in CATEGORY_IDS:
    cat_name = CATEGORY_NAMES[cat_id]
    BADGES[f"category_{cat_id}_apprentice"] = {
        "name": f"{cat_name} Apprentice", "icon": "🎓", "threshold": 1,
        "category": "category_specialist", "category_id": cat_id,
        "description": f"New to the {cat_name} drama."
    }
    BADGES[f"category_{cat_id}_master"] = {
        "name": f"{cat_name} Master", "icon": "👑", "threshold": 5,
        "category": "category_specialist", "category_id": cat_id,
        "description": f"You are the final boss of {cat_name} problems."
    }

# User Stats Model
class UserStats(BaseModel):
    user_id: str
    total_posts: int = 0
    total_relates_given: int = 0
    total_relates_received: int = 0
    total_comments: int = 0
    total_frikts_opened: int = 0
    users_followed: int = 0
    current_visit_streak: int = 0
    last_visit_date: Optional[str] = None
    streak_miss_count: int = 0
    posts_per_category: dict = {}
    max_relates_on_single_post: int = 0

# User Achievement Model
class UserAchievement(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    user_id: str
    badge_id: str
    unlocked_at: datetime = Field(default_factory=datetime.utcnow)

# User Models
class UserBase(BaseModel):
    email: EmailStr
    name: str
    # Language of the interface for this person ("en" | "es"): the app, push notifications and
    # emails use it. Accounts created before languages existed count as "en".
    language: Language = i18n.DEFAULT_LANGUAGE

class UserCreate(BaseModel):
    email: EmailStr
    password: str
    name: Optional[str] = None  # optional: everyone gets a public nickname
    # Optional: the language picked at sign-up. Missing: the one the app is showing (Accept-Language)
    language: Optional[Language] = None

class UserLogin(BaseModel):
    email: EmailStr
    password: str

class User(UserBase):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    created_at: datetime = Field(default_factory=datetime.utcnow)
    role: str = "user"  # "user" | "admin"
    status: str = "active"  # "active" | "banned" | "shadowbanned"
    displayName: Optional[str] = None
    avatarUrl: Optional[str] = None
    bio: Optional[str] = None
    city: Optional[str] = None
    showCity: bool = False
    posts_today: int = 0
    last_post_date: Optional[str] = None
    onboarding_completed: bool = False
    followed_categories: List[str] = []
    followed_problems: List[str] = []
    saved_problems: List[str] = []

class UserResponse(BaseModel):
    id: str
    email: str
    name: str
    displayName: Optional[str] = None
    generated_name: Optional[str] = None  # the nickname we generated at sign-up
    avatarUrl: Optional[str] = None
    bio: Optional[str] = None
    city: Optional[str] = None
    showCity: bool = False
    created_at: datetime
    role: str = "user"
    status: str = "active"
    onboarding_completed: bool = False
    followed_categories: List[str]
    # True for someone using the app without an account (nickname only). The app shows
    # "Save your account" instead of the email, which is a placeholder.
    is_guest: bool = False
    language: str = i18n.DEFAULT_LANGUAGE

    @field_validator("language", mode="before")
    @classmethod
    def _known_language(cls, value):
        # People saved before languages existed have none; an unknown value never breaks a response
        return i18n.normalize_language(value)

class ProfileUpdate(BaseModel):
    language: Optional[Language] = None  # "en" | "es"; anything else is a 422
    displayName: Optional[str] = None
    bio: Optional[str] = None
    city: Optional[str] = None
    showCity: Optional[bool] = False
    avatarUrl: Optional[str] = None
    onboarding_completed: Optional[bool] = None

class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse
    # Set when a guest signed in to an existing account and what they had done came along
    merged_from_guest: Optional[dict] = None

# Problem Models
class ProblemCreate(BaseModel):
    title: str = Field(..., min_length=10, max_length=200)
    category_id: str = "other"
    frequency: Optional[str] = None
    pain_level: Optional[int] = Field(None, ge=1, le=5)
    when_happens: Optional[str] = Field(None, max_length=2000)
    who_affected: Optional[str] = Field(None, max_length=2000)
    what_tried: Optional[str] = Field(None, max_length=2000)
    is_problem_not_solution: bool = True
    is_local: bool = False
    community_id: Optional[str] = None
    # Posted from "Post in This Theme": which theme and the poster's local day (YYYY-MM-DD)
    mission_id: Optional[str] = Field(None, max_length=40)
    mission_date: Optional[str] = Field(None, max_length=10)

class Problem(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    user_id: str
    user_name: str
    user_avatar_url: Optional[str] = None
    title: str
    category_id: str
    frequency: Optional[str] = None
    pain_level: Optional[int] = None
    when_happens: Optional[str] = None
    who_affected: Optional[str] = None
    what_tried: Optional[str] = None
    created_at: datetime = Field(default_factory=datetime.utcnow)
    relates_count: int = 0
    comments_count: int = 0
    unique_commenters: int = 0
    signal_score: float = 0.0
    reports_count: int = 0
    is_hidden: bool = False
    # Admin fields
    status: str = "active"  # "active" | "hidden" | "removed"
    is_pinned: bool = False
    needs_context: bool = False
    merged_into: Optional[str] = None  # ID of primary problem if this is a duplicate
    # Local community fields
    is_local: bool = False
    community_id: Optional[str] = None
    source: str = "app"  # "app" | "web" (frikt.com community page)
    # Interface language of the person who posted it ("en" | "es"). Frikts themselves are never translated.
    language: str = i18n.DEFAULT_LANGUAGE

class ProblemResponse(Problem):
    category_name: str = ""
    category_color: str = ""
    user_has_related: bool = False
    user_has_saved: bool = False
    user_is_following: bool = False

# Comment Models
class CommentCreate(BaseModel):
    problem_id: str
    content: str = Field(..., min_length=2, max_length=1000)  # short replies like "Same!" are welcome
    parent_comment_id: Optional[str] = None  # For replies
    reply_to_user_id: Optional[str] = None  # User whose Reply button was tapped

class Comment(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    problem_id: str
    user_id: str
    user_name: str
    content: str
    created_at: datetime = Field(default_factory=datetime.utcnow)
    edited_at: Optional[datetime] = None
    helpful_count: int = 0
    status: str = "active"  # "active" | "hidden" | "removed"
    reports_count: int = 0
    # Reply threading fields
    parent_comment_id: Optional[str] = None  # null for top-level, comment.id for replies
    reply_to_user_id: Optional[str] = None  # user whose Reply button was tapped
    reply_to_user_name: Optional[str] = None  # denormalized for UI display

class CommentResponse(Comment):
    user_marked_helpful: bool = False
    replies: List[dict] = []  # Nested replies for threaded display
    reply_count: int = 0

# Relate Model
class Relate(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    problem_id: str
    user_id: str
    created_at: datetime = Field(default_factory=datetime.utcnow)

# Helpful Model (for comments)
class Helpful(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    comment_id: str
    user_id: str
    created_at: datetime = Field(default_factory=datetime.utcnow)

# Notification Model
class Notification(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    user_id: str
    type: str  # "new_comment", "new_relate", "problem_trending", "new_follower", "badge_earned", "admin_broadcast"
    problem_id: Optional[str] = None
    message: str
    is_read: bool = False
    created_at: datetime = Field(default_factory=datetime.utcnow)

# Mission of the Day
class MissionOfDay(BaseModel):
    theme: str
    prompt: str
    category_id: Optional[str] = None

    @property
    def id(self) -> str:
        return (self.category_id or self.theme).lower()

MISSIONS = [
    MissionOfDay(theme="Money", prompt="What's one friction you hate about managing money?", category_id="money"),
    MissionOfDay(theme="Work", prompt="What's annoying about your daily work routine?", category_id="work"),
    MissionOfDay(theme="Health", prompt="What health-related friction do you face regularly?", category_id="health"),
    MissionOfDay(theme="Tech", prompt="What tech problem keeps bugging you?", category_id="tech"),
    MissionOfDay(theme="Home", prompt="What's frustrating about your home or living situation?", category_id="home"),
    MissionOfDay(theme="Travel", prompt="What travel or transport friction do you encounter?", category_id="travel"),
    MissionOfDay(theme="Relationships", prompt="What communication friction do you face with others?", category_id="relationships"),
]

# Push Token Model
class PushToken(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    user_id: str
    token: str
    platform: Optional[str] = None  # 'ios' | 'android' | 'web' | None (legacy)
    created_at: datetime = Field(default_factory=datetime.utcnow)
    is_active: bool = True
    deactivated_at: Optional[datetime] = None
    deactivation_reason: Optional[str] = None

class PushTokenCreate(BaseModel):
    token: str
    platform: Optional[str] = None  # 'ios' | 'android' | 'web'

# Notification Settings Model
class NotificationSettings(BaseModel):
    user_id: str
    push_notifications: bool = True  # Global toggle
    new_comments: bool = True
    new_relates: bool = True
    comment_replies: bool = True
    follows: bool = True
    trending: bool = True
    local_new_frikts: bool = True  # New frikts in communities I run (owner)
    community_new_frikts: bool = False  # New frikts in communities I joined (opt-in)
    reminders: bool = True  # "Today's theme" nudge the day after signing up (push)
    email_updates: bool = True  # Weekly email for people who didn't turn notifications on

class NotificationSettingsUpdate(BaseModel):
    push_notifications: Optional[bool] = None  # Global toggle
    new_comments: Optional[bool] = None
    new_relates: Optional[bool] = None
    comment_replies: Optional[bool] = None
    follows: Optional[bool] = None
    trending: Optional[bool] = None
    local_new_frikts: Optional[bool] = None
    community_new_frikts: Optional[bool] = None
    reminders: Optional[bool] = None
    email_updates: Optional[bool] = None

# Report Model (for posts and comments)
REPORT_REASONS = ["spam", "harassment", "hate", "sexual", "other", "abuse", "off-topic", "duplicate"]

class Report(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    reporter_id: str
    reporter_name: str
    target_type: str  # "problem" | "comment"
    target_id: str
    reason: str  # spam, abuse, off-topic, duplicate
    details: Optional[str] = None
    created_at: datetime = Field(default_factory=datetime.utcnow)
    status: str = "pending"  # "pending" | "reviewed" | "dismissed"

class ReportCreate(BaseModel):
    target_type: str
    target_id: str
    reason: str
    details: Optional[str] = None

# Blocked User Model
class BlockedUser(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    blocker_user_id: str
    blocked_user_id: str
    created_at: datetime = Field(default_factory=datetime.utcnow)

class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str

# Password Reset Models
class PasswordResetRequest(BaseModel):
    email: EmailStr

class PasswordResetConfirm(BaseModel):
    token: str
    new_password: str = Field(..., min_length=6)
    # Optional for backwards compatibility with app builds that only send the code.
    email: Optional[EmailStr] = None

class PasswordResetToken(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    user_id: str
    token: str
    email: str
    expires_at: datetime
    used: bool = False
    created_at: datetime = Field(default_factory=datetime.utcnow)

# Admin Audit Log Model
class AdminAuditLog(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    admin_id: str
    admin_email: str
    action: str  # "hide_post", "unhide_post", "delete_post", "ban_user", etc.
    target_type: str  # "problem" | "comment" | "user"
    target_id: str
    details: Optional[dict] = None
    created_at: datetime = Field(default_factory=datetime.utcnow)

# Notification Batching Model
class PendingNotificationBatch(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    recipient_user_id: str  # User who will receive the notification
    batch_type: str  # "relate_batch" | "comment_batch"
    target_id: str  # problem_id for relates/comments
    target_title: str  # Frikt title for the notification message
    user_ids: List[str] = []  # List of user IDs who triggered the action
    user_names: List[str] = []  # List of user names for the notification
    first_action_at: datetime = Field(default_factory=datetime.utcnow)
    last_action_at: datetime = Field(default_factory=datetime.utcnow)
    notification_sent: bool = False

# Batching constants
RELATE_BATCH_WINDOW_MINUTES = 5
COMMENT_BATCH_WINDOW_MINUTES = 3

# ===================== COMMUNITY MODELS =====================

# Community Models
# NOTE (FIX 17): Communities with 0 members remain active, joinable, and searchable.
# There is no auto-archive or cleanup for empty communities. They persist until
# manually removed by an admin.
class Community(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    active_code: str
    access_codes: List[str] = Field(default_factory=list)
    moderator_email: str
    avatar_url: Optional[str] = None
    created_at: datetime = Field(default_factory=datetime.utcnow)
    # Communities v2
    slug: Optional[str] = None  # frikt.com/<slug>
    description: Optional[str] = None
    visibility: str = "private"  # "public" | "unlisted" | "private"
    owner_user_id: Optional[str] = None
    owner_email: Optional[str] = None
    # Who can read the frikts: "everyone" in the community, or "owner" only (suggestion box:
    # people post, only the owner reads them)
    read_mode: str = "everyone"
    # Custom question shown on the web page and the invite card ("What's bugging you about X?")
    prompt: Optional[str] = None
    # Language the community mostly uses ("en" | "es"): a small EN/ES label and the order in Explore.
    # It does not limit who can join or what they write.
    language: str = i18n.DEFAULT_LANGUAGE
    # Private communities only: shown in Explore and search (name and description are visible
    # to everyone, the frikts only with the code or after the owner approves a request)
    listed: bool = False
    # Show "created by <name>" on the community. Off: nobody sees who made it.
    show_owner: bool = False
    # The name shown when show_owner is on (a restaurant, a @handle...). Free text, not tied to the account.
    creator_label: Optional[str] = None
    # Made from frikt.com/start-here (a business with a flyer): who, when and the print request.
    # Never sent to the apps (see COMMUNITY_SECRET_FIELDS).
    created_via: Optional[str] = None
    flyer: Optional[dict] = None

class CommunityMember(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    user_id: str
    community_id: str
    joined_at: datetime = Field(default_factory=datetime.utcnow)

class CommunityJoinRequest(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    user_id: str
    user_email: str
    community_id: str
    message: Optional[str] = None
    status: str = "pending"  # "pending" | "sent"
    created_at: datetime = Field(default_factory=datetime.utcnow)
    expires_at: datetime = Field(default_factory=lambda: datetime.utcnow() + timedelta(days=7))

class CommunityRequest(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    email: str
    community_name: str
    description: Optional[str] = None
    created_at: datetime = Field(default_factory=datetime.utcnow)
    expires_at: datetime = Field(default_factory=lambda: datetime.utcnow() + timedelta(days=3))

class CommunityJoinCode(BaseModel):
    code: str

class CommunityRequestCreate(BaseModel):
    email: str
    community_name: str
    description: Optional[str] = None

class CommunityJoinRequestCreate(BaseModel):
    message: Optional[str] = None

class AdminCommunityCreate(BaseModel):
    name: str
    code: str
    moderator_email: str
    slug: Optional[str] = None  # generated from the name when empty
    description: Optional[str] = None

class AdminCodeUpdate(BaseModel):
    new_code: str

class AdminJoinRequestUpdate(BaseModel):
    status: str  # "sent"

# ===================== AUTH HELPERS =====================

def hash_password(password: str) -> str:
    return pwd_context.hash(password)

def verify_password(plain_password: str, hashed_password: str) -> bool:
    return pwd_context.verify(plain_password, hashed_password)

def create_access_token(data: dict, days: Optional[int] = None) -> str:
    to_encode = data.copy()
    expire = datetime.utcnow() + timedelta(days=days or ACCESS_TOKEN_EXPIRE_DAYS)
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)


def access_token_for(user: dict) -> str:
    """The session token for a user. Guests of the app (nickname only, no account yet) get
    a long-lived one marked app_guest, which the app endpoints accept; web guests' tokens
    (marked guest) only work on /api/web/*."""
    if user.get("is_guest"):
        return create_access_token({"sub": user["id"], "app_guest": True}, days=GUEST_TOKEN_EXPIRE_DAYS)
    return create_access_token({"sub": user["id"]})

async def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(security)) -> Optional[dict]:
    if not credentials:
        return None
    try:
        payload = jwt.decode(credentials.credentials, SECRET_KEY, algorithms=[ALGORITHM])
        user_id = payload.get("sub")
        if not user_id:
            return None
        user = await db.users.find_one({"id": user_id})
        if user and user.get("is_guest"):
            # Web guest tokens only work on /api/web/* endpoints. App guests carry app_guest;
            # once merged into an account their old token stops working.
            if not payload.get("app_guest") or user.get("status") == "merged":
                return None
        return user
    except jwt.PyJWTError:
        return None

async def require_auth(credentials: HTTPAuthorizationCredentials = Depends(security)) -> dict:
    user = await get_current_user(credentials)
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated")
    # Check if user is banned
    if user.get("status") == "banned":
        raise HTTPException(status_code=403, detail="Your account has been suspended")
    return user

def public_name(user: dict) -> str:
    """The name other people see: the profile display name (a nickname), never the private
    registration name when a display name exists."""
    return user.get("displayName") or user.get("name") or "Someone"


def is_admin(user: dict) -> bool:
    """Check if user has admin role"""
    return user.get("role") == "admin"

async def require_admin(credentials: HTTPAuthorizationCredentials = Depends(security)) -> dict:
    """Require admin role for route access"""
    user = await get_current_user(credentials)
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated")
    if user.get("status") == "banned":
        raise HTTPException(status_code=403, detail="Account banned")
    if not is_admin(user):
        # Log denied access attempt
        await db.admin_audit_logs.insert_one({
            "id": str(uuid.uuid4()),
            "admin_id": user["id"],
            "admin_email": user.get("email", "unknown"),
            "action": "admin_access_denied",
            "target_type": "admin_panel",
            "target_id": "",
            "details": {"reason": "non-admin user attempted admin access"},
            "created_at": datetime.utcnow()
        })
        raise HTTPException(status_code=403, detail="Admin access required")
    return user

async def log_admin_action(admin: dict, action: str, target_type: str, target_id: str, details: dict = None):
    """Log admin actions for audit trail"""
    log_entry = AdminAuditLog(
        admin_id=admin["id"],
        admin_email=admin["email"],
        action=action,
        target_type=target_type,
        target_id=target_id,
        details=details
    )
    await db.admin_audit_logs.insert_one(log_entry.dict())
    logger.info(f"Admin action: {admin['email']} performed {action} on {target_type}/{target_id}")

# ===================== NOTIFICATION BATCHING HELPERS =====================

async def add_to_notification_batch(
    recipient_user_id: str,
    batch_type: str,  # "relate_batch" or "comment_batch"
    target_id: str,
    target_title: str,
    actor_user_id: str,
    actor_user_name: str
) -> bool:
    """
    Add an action to a notification batch. Returns True if this is the first action
    (immediate notification should be sent), False if batched.
    """
    now = datetime.utcnow()
    
    # Check if there's an existing pending batch for this recipient + target
    existing_batch = await db.pending_notification_batches.find_one({
        "recipient_user_id": recipient_user_id,
        "batch_type": batch_type,
        "target_id": target_id,
        "notification_sent": False
    })
    
    if existing_batch:
        # Add to existing batch
        if actor_user_id not in existing_batch.get("user_ids", []):
            await db.pending_notification_batches.update_one(
                {"id": existing_batch["id"]},
                {
                    "$push": {
                        "user_ids": actor_user_id,
                        "user_names": actor_user_name
                    },
                    "$set": {"last_action_at": now}
                }
            )
        return False  # Batched, don't send immediate notification
    
    # Check if we recently sent a notification for this target
    window_minutes = RELATE_BATCH_WINDOW_MINUTES if batch_type == "relate_batch" else COMMENT_BATCH_WINDOW_MINUTES
    cutoff_time = now - timedelta(minutes=window_minutes)
    
    recent_sent = await db.pending_notification_batches.find_one({
        "recipient_user_id": recipient_user_id,
        "batch_type": batch_type,
        "target_id": target_id,
        "notification_sent": True,
        "last_action_at": {"$gte": cutoff_time}
    })
    
    if recent_sent:
        # Create new pending batch (notification was recently sent)
        batch = PendingNotificationBatch(
            recipient_user_id=recipient_user_id,
            batch_type=batch_type,
            target_id=target_id,
            target_title=target_title,
            user_ids=[actor_user_id],
            user_names=[actor_user_name],
            first_action_at=now,
            last_action_at=now,
            notification_sent=False
        )
        await db.pending_notification_batches.insert_one(batch.dict())
        return False  # Batched, don't send immediate
    
    # No recent notification, this is the first action - send immediately
    # But also create a batch record to track the window
    batch = PendingNotificationBatch(
        recipient_user_id=recipient_user_id,
        batch_type=batch_type,
        target_id=target_id,
        target_title=target_title,
        user_ids=[actor_user_id],
        user_names=[actor_user_name],
        first_action_at=now,
        last_action_at=now,
        notification_sent=True  # Mark as sent since we're sending immediately
    )
    await db.pending_notification_batches.insert_one(batch.dict())
    return True  # Send immediate notification

def format_batch_notification_message(user_names: List[str], kind: str, lang: str = "en") -> str:
    """Format a batched notification message. kind: "batch_relate" | "batch_comment"."""
    if len(user_names) == 0:
        return ""
    elif len(user_names) == 1:
        return i18n.t(f"notif.{kind}.one", lang, a=user_names[0])
    elif len(user_names) == 2:
        return i18n.t(f"notif.{kind}.two", lang, a=user_names[0], b=user_names[1])
    else:
        return i18n.t(f"notif.{kind}.many", lang, a=user_names[0], b=user_names[1], n=len(user_names) - 2)

async def process_pending_notification_batches():
    """Process and send pending notification batches that have expired their window."""
    now = datetime.utcnow()
    
    # Find relate batches older than 5 minutes
    relate_cutoff = now - timedelta(minutes=RELATE_BATCH_WINDOW_MINUTES)
    relate_batches = await db.pending_notification_batches.find({
        "batch_type": "relate_batch",
        "notification_sent": False,
        "last_action_at": {"$lte": relate_cutoff}
    }).to_list(100)
    
    # Find comment batches older than 3 minutes
    comment_cutoff = now - timedelta(minutes=COMMENT_BATCH_WINDOW_MINUTES)
    comment_batches = await db.pending_notification_batches.find({
        "batch_type": "comment_batch",
        "notification_sent": False,
        "last_action_at": {"$lte": comment_cutoff}
    }).to_list(100)
    
    all_batches = relate_batches + comment_batches
    
    for batch in all_batches:
        try:
            user_names = batch.get("user_names", [])
            target_title = batch.get("target_title", "your Frikt")[:40]
            target_id = batch.get("target_id")
            recipient_id = batch.get("recipient_user_id")
            
            lang = await user_language(recipient_id)
            kind = "batch_relate" if batch["batch_type"] == "relate_batch" else "batch_comment"
            title = i18n.t(f"notif.{kind}.title", lang)
            
            message = format_batch_notification_message(user_names, kind, lang)
            
            if message:
                # Create in-app notification
                notification = Notification(
                    user_id=recipient_id,
                    type="batched_" + batch["batch_type"],
                    problem_id=target_id,
                    message=message
                )
                await db.notifications.insert_one(notification.dict())
                
                # Send push notification
                await send_notification_to_user(
                    recipient_id,
                    title,
                    message,
                    {"type": batch["batch_type"], "problemId": target_id}
                )
            
            # Mark batch as sent
            await db.pending_notification_batches.update_one(
                {"id": batch["id"]},
                {"$set": {"notification_sent": True}}
            )
            
        except Exception as e:
            logger.error(f"Error processing notification batch {batch.get('id')}: {e}")
    
    # Cleanup old batches (older than 24 hours)
    cleanup_cutoff = now - timedelta(hours=24)
    await db.pending_notification_batches.delete_many({
        "notification_sent": True,
        "last_action_at": {"$lte": cleanup_cutoff}
    })

# Background task to process batches
notification_batch_task_running = False

async def notification_batch_processor():
    """Background task that runs every minute to process pending batches."""
    global notification_batch_task_running
    if notification_batch_task_running:
        return
    
    notification_batch_task_running = True
    try:
        while True:
            await asyncio.sleep(60)  # Check every minute
            try:
                await process_pending_notification_batches()
            except Exception as e:
                logger.error(f"Error in notification batch processor: {e}")
    finally:
        notification_batch_task_running = False

# ===================== GAMIFICATION HELPERS =====================

async def get_or_create_user_stats(user_id: str) -> dict:
    """Get user stats, creating default if not exists"""
    stats = await db.user_stats.find_one({"user_id": user_id}, {"_id": 0})
    if not stats:
        stats = UserStats(user_id=user_id).dict()
        await db.user_stats.insert_one(stats)
        # Re-fetch without _id to ensure clean dict
        stats = await db.user_stats.find_one({"user_id": user_id}, {"_id": 0})
    return stats

async def update_user_stats(user_id: str, updates: dict) -> dict:
    """Update user stats and return the updated document"""
    await db.user_stats.update_one(
        {"user_id": user_id},
        {"$set": updates},
        upsert=True
    )
    return await db.user_stats.find_one({"user_id": user_id}, {"_id": 0})

async def increment_user_stat(user_id: str, field: str, amount: int = 1) -> dict:
    """Increment a numeric stat field"""
    await get_or_create_user_stats(user_id)  # Ensure stats exist
    await db.user_stats.update_one(
        {"user_id": user_id},
        {"$inc": {field: amount}}
    )
    return await db.user_stats.find_one({"user_id": user_id}, {"_id": 0})

async def sync_user_stats_from_db(user_id: str) -> dict:
    """
    Sync user stats from actual database counts.
    This fixes any desynchronization between user_stats and actual data.
    """
    # Count actual data from database
    total_posts = await db.problems.count_documents({"user_id": user_id, "status": "active"})
    total_comments = await db.comments.count_documents({"user_id": user_id})
    total_relates_given = await db.relates.count_documents({"user_id": user_id})
    
    # Count relates received (on user's posts)
    user_posts = await db.problems.find({"user_id": user_id}, {"id": 1}).to_list(1000)
    user_post_ids = [p["id"] for p in user_posts]
    total_relates_received = await db.relates.count_documents({"problem_id": {"$in": user_post_ids}}) if user_post_ids else 0
    
    # Count posts per category
    posts_per_category = {}
    pipeline = [
        {"$match": {"user_id": user_id, "status": "active"}},
        {"$group": {"_id": "$category_id", "count": {"$sum": 1}}}
    ]
    category_counts = await db.problems.aggregate(pipeline).to_list(100)
    for cat in category_counts:
        if cat["_id"]:
            posts_per_category[cat["_id"]] = cat["count"]
    
    # Count frikts opened (views) - this might not be tracked per user, keep existing
    existing_stats = await get_or_create_user_stats(user_id)
    total_frikts_opened = existing_stats.get("total_frikts_opened", 0)
    current_visit_streak = existing_stats.get("current_visit_streak", 0)
    users_followed = existing_stats.get("users_followed", 0)
    
    # Update user_stats with correct values
    updated_stats = {
        "total_posts": total_posts,
        "total_comments": total_comments,
        "total_relates_given": total_relates_given,
        "total_relates_received": total_relates_received,
        "posts_per_category": posts_per_category,
        "total_frikts_opened": total_frikts_opened,
        "current_visit_streak": current_visit_streak,
        "users_followed": users_followed,
    }
    
    await db.user_stats.update_one(
        {"user_id": user_id},
        {"$set": updated_stats},
        upsert=True
    )
    
    logger.info(f"Synced stats for user {user_id}: posts={total_posts}, comments={total_comments}, relates_given={total_relates_given}")
    
    return await db.user_stats.find_one({"user_id": user_id}, {"_id": 0})

async def increment_category_posts(user_id: str, category_id: str) -> dict:
    """Increment posts count for a specific category"""
    await get_or_create_user_stats(user_id)
    await db.user_stats.update_one(
        {"user_id": user_id},
        {"$inc": {f"posts_per_category.{category_id}": 1}}
    )
    return await db.user_stats.find_one({"user_id": user_id}, {"_id": 0})

async def has_badge(user_id: str, badge_id: str) -> bool:
    """Check if user already has a badge"""
    existing = await db.user_achievements.find_one({"user_id": user_id, "badge_id": badge_id})
    return existing is not None

def badge_texts(badge_id: str, badge_info: dict) -> tuple:
    """(name, description) of a badge in the language the app is showing."""
    return i18n.badge_text(badge_id, badge_info["name"], badge_info.get("description", ""))


async def award_badge(user_id: str, badge_id: str) -> Optional[dict]:
    """Award a badge to user if not already earned. Returns badge info if newly awarded."""
    if await has_badge(user_id, badge_id):
        return None
    
    badge_info = BADGES.get(badge_id)
    if not badge_info:
        return None
    
    achievement = UserAchievement(user_id=user_id, badge_id=badge_id)
    await db.user_achievements.insert_one(achievement.dict())
    
    logger.info(f"Badge awarded: {badge_id} to user {user_id}")
    name, description = badge_texts(badge_id, badge_info)
    return {
        "badge_id": badge_id,
        "name": name,
        "icon": badge_info["icon"],
        "description": description,
        "unlocked_at": achievement.unlocked_at.isoformat()
    }

async def check_and_award_badges(user_id: str, user: dict, stats: dict, trigger: str) -> List[dict]:
    """
    Check and award badges based on trigger event.
    Returns list of newly awarded badges.
    """
    newly_awarded = []
    
    # Streak badges
    if trigger in ["visit", "all"]:
        streak = stats.get("current_visit_streak", 0)
        streak_thresholds = [
            ("streak_2", 2), ("streak_7", 7), ("streak_14", 14),
            ("streak_30", 30), ("streak_100", 100)
        ]
        for badge_id, threshold in streak_thresholds:
            if streak >= threshold:
                badge = await award_badge(user_id, badge_id)
                if badge:
                    newly_awarded.append(badge)
    
    # Explorer badges
    if trigger in ["explore", "all"]:
        opened = stats.get("total_frikts_opened", 0)
        explorer_thresholds = [("explorer_3", 3), ("explorer_25", 25), ("explorer_100", 100)]
        for badge_id, threshold in explorer_thresholds:
            if opened >= threshold:
                badge = await award_badge(user_id, badge_id)
                if badge:
                    newly_awarded.append(badge)
    
    # Relater badges (giving relates)
    if trigger in ["relate", "all"]:
        relates_given = stats.get("total_relates_given", 0)
        relater_thresholds = [
            ("relater_1", 1), ("relater_10", 10), ("relater_50", 50),
            ("relater_200", 200), ("relater_500", 500)
        ]
        for badge_id, threshold in relater_thresholds:
            if relates_given >= threshold:
                badge = await award_badge(user_id, badge_id)
                if badge:
                    newly_awarded.append(badge)
    
    # Creator badges
    if trigger in ["create", "all"]:
        total_posts = stats.get("total_posts", 0)
        creator_thresholds = [("creator_1", 1), ("creator_5", 5), ("creator_10", 10)]
        for badge_id, threshold in creator_thresholds:
            if total_posts >= threshold:
                badge = await award_badge(user_id, badge_id)
                if badge:
                    newly_awarded.append(badge)
    
    # Commenter badges
    if trigger in ["comment", "all"]:
        total_comments = stats.get("total_comments", 0)
        commenter_thresholds = [("commenter_1", 1), ("commenter_10", 10), ("commenter_25", 25)]
        for badge_id, threshold in commenter_thresholds:
            if total_comments >= threshold:
                badge = await award_badge(user_id, badge_id)
                if badge:
                    newly_awarded.append(badge)
    
    # Social Impact badges (relates received)
    if trigger in ["impact", "all"]:
        relates_received = stats.get("total_relates_received", 0)
        impact_thresholds = [("impact_5", 5), ("impact_25", 25), ("impact_100", 100)]
        for badge_id, threshold in impact_thresholds:
            if relates_received >= threshold:
                badge = await award_badge(user_id, badge_id)
                if badge:
                    newly_awarded.append(badge)
    
    # Viral badges (Drama Influencer, Universal Problem)
    if trigger in ["viral", "all"]:
        max_relates = stats.get("max_relates_on_single_post", 0)
        if max_relates >= 20:
            badge = await award_badge(user_id, "drama_influencer")
            if badge:
                newly_awarded.append(badge)
        if max_relates >= 50:
            badge = await award_badge(user_id, "universal_problem")
            if badge:
                newly_awarded.append(badge)
    
    # Follow badge
    if trigger in ["follow", "all"]:
        users_followed = stats.get("users_followed", 0)
        if users_followed >= 5:
            badge = await award_badge(user_id, "follow_5")
            if badge:
                newly_awarded.append(badge)
    
    # Category badges
    if trigger in ["create", "category", "all"]:
        posts_per_cat = stats.get("posts_per_category", {})
        for cat_id in CATEGORY_IDS:
            cat_posts = posts_per_cat.get(cat_id, 0)
            if cat_posts >= 1:
                badge = await award_badge(user_id, f"category_{cat_id}_apprentice")
                if badge:
                    newly_awarded.append(badge)
            if cat_posts >= 5:
                badge = await award_badge(user_id, f"category_{cat_id}_master")
                if badge:
                    newly_awarded.append(badge)
    
    # Special date-based badges (check user creation date)
    if trigger in ["special", "all"]:
        # Check if user is a test account
        username = user.get("name", "").lower()
        if username not in TEST_ACCOUNTS:
            created_at = user.get("created_at")
            if created_at:
                if isinstance(created_at, str):
                    created_at = datetime.fromisoformat(created_at.replace("Z", "+00:00"))
                
                # OG Member - before March 15, 2026
                og_date = datetime(2026, 3, 15)
                if created_at < og_date:
                    badge = await award_badge(user_id, "og_member")
                    if badge:
                        newly_awarded.append(badge)
                
                # Early Frikter - before June 1, 2026
                early_date = datetime(2026, 6, 1)
                if created_at < early_date:
                    badge = await award_badge(user_id, "early_frikter")
                    if badge:
                        newly_awarded.append(badge)
    
    return newly_awarded

async def update_visit_streak(user_id: str) -> tuple[dict, bool]:
    """
    Update visit streak logic with grace window.
    Returns (updated_stats, is_qualifying_visit)
    """
    stats = await get_or_create_user_stats(user_id)
    today = datetime.utcnow().strftime("%Y-%m-%d")
    last_visit = stats.get("last_visit_date")
    current_streak = stats.get("current_visit_streak", 0)
    streak_miss_count = stats.get("streak_miss_count", 0)
    
    # If already visited today, no change
    if last_visit == today:
        return stats, False
    
    is_qualifying = True
    
    if last_visit:
        last_date = datetime.strptime(last_visit, "%Y-%m-%d")
        today_date = datetime.strptime(today, "%Y-%m-%d")
        days_diff = (today_date - last_date).days
        
        if days_diff == 1:
            # Consecutive day - reset miss count, increment streak
            current_streak += 1
            streak_miss_count = 0
        elif days_diff <= 2:
            # 1 day missed - grace window, increment miss count
            streak_miss_count += 1
            if streak_miss_count <= 2:
                current_streak += 1
            else:
                # Too many misses, reset streak
                current_streak = 1
                streak_miss_count = 0
        else:
            # More than 2 days missed - reset streak
            current_streak = 1
            streak_miss_count = 0
    else:
        # First ever visit
        current_streak = 1
        streak_miss_count = 0
    
    # Update stats
    updated_stats = await update_user_stats(user_id, {
        "last_visit_date": today,
        "current_visit_streak": current_streak,
        "streak_miss_count": streak_miss_count
    })
    
    return updated_stats, is_qualifying

async def get_user_badges_status(user_id: str, user: dict) -> dict:
    """Get complete badge status for a user"""
    stats = await get_or_create_user_stats(user_id)
    achievements = await db.user_achievements.find(
        {"user_id": user_id}, {"_id": 0}
    ).to_list(100)
    
    unlocked_badge_ids = {a["badge_id"] for a in achievements}
    unlocked_badges = []
    locked_badges = []
    
    for badge_id, badge_info in BADGES.items():
        name, description = badge_texts(badge_id, badge_info)
        badge_data = {
            "badge_id": badge_id,
            "name": name,
            "icon": badge_info["icon"],
            "category": badge_info["category"],
            "threshold": badge_info.get("threshold"),
            "description": description,
        }
        
        if badge_id in unlocked_badge_ids:
            # Find unlock date
            achievement = next((a for a in achievements if a["badge_id"] == badge_id), None)
            badge_data["unlocked"] = True
            badge_data["unlocked_at"] = achievement["unlocked_at"].isoformat() if achievement and isinstance(achievement.get("unlocked_at"), datetime) else achievement.get("unlocked_at") if achievement else None
            unlocked_badges.append(badge_data)
        else:
            # Show ALL badges as locked (including hidden and category badges)
            badge_data["unlocked"] = False
            badge_data["progress"] = get_badge_progress(badge_id, stats)
            badge_data["requirement"] = get_badge_requirement(badge_id)
            locked_badges.append(badge_data)
    
    return {
        "unlocked": unlocked_badges,
        "locked": locked_badges,
        "total_unlocked": len(unlocked_badges),
        "total_possible": len(BADGES),
        "stats": stats
    }

def get_badge_progress(badge_id: str, stats: dict) -> Optional[dict]:
    """Get progress towards a badge. Returns None for badges user can't control."""
    badge_info = BADGES.get(badge_id)
    if not badge_info:
        return None
    
    category = badge_info.get("category")
    threshold = badge_info.get("threshold")
    
    if not threshold:
        return None  # Date-based badges
    
    # Badges that depend on others' actions - no progress shown
    if badge_id in ["drama_influencer", "universal_problem"]:
        return None
    if category == "impact":
        return None  # Social impact depends on others relating
    
    current = 0
    if category == "streak":
        current = stats.get("current_visit_streak", 0)
    elif category == "explorer":
        current = stats.get("total_frikts_opened", 0)
    elif category == "relater":
        current = stats.get("total_relates_given", 0)
    elif category == "creator":
        current = stats.get("total_posts", 0)
    elif category == "commenter":
        current = stats.get("total_comments", 0)
    elif category == "special" and badge_id == "follow_5":
        current = stats.get("users_followed", 0)
    elif category == "category_specialist":
        cat_id = badge_info.get("category_id")
        current = stats.get("posts_per_category", {}).get(cat_id, 0)
    
    return {"current": current, "target": threshold}

def get_badge_requirement(badge_id: str) -> str:
    """Get human-readable requirement text for a badge"""
    badge_info = BADGES.get(badge_id)
    if not badge_info:
        return ""
    
    category = badge_info.get("category")
    threshold = badge_info.get("threshold")
    
    if category in ("streak", "explorer", "relater", "creator", "commenter", "impact", "viral"):
        return i18n.t(f"badge.req.{category}", n=threshold)
    elif category == "special":
        if badge_id == "follow_5":
            return i18n.t("badge.req.follow", n=threshold)
        elif "og_member" in badge_id:
            return i18n.t("badge.req.og")
        elif "early_frikter" in badge_id:
            return i18n.t("badge.req.early")
    elif category == "category_specialist":
        cat_id = badge_info.get("category_id", "")
        cat_name = i18n.badge_category_name(cat_id, CATEGORY_NAMES.get(cat_id, cat_id.title()))
        return i18n.t("badge.req.category", n=threshold, cat=cat_name)
    
    return ""

# ===================== SIGNAL SCORE =====================

# Signal Score Weights (transparent and configurable)
SIGNAL_WEIGHTS = {
    "relate": 3.0,      # 1 relate = 3 points (most valuable - shows resonance)
    "comment": 2.0,     # 1 comment = 2 points (engagement but easier to game)
    "unique_commenter": 1.0,  # Bonus per unique person commenting
    "follow": 1.0,      # 1 follow = 1 point
    "pain_base": 0.5,   # Pain level multiplier (1-5 scale)
    "frequency_daily": 1.0,    # Daily friction bonus
    "frequency_weekly": 0.5,   # Weekly friction bonus
    "frequency_monthly": 0.25, # Monthly friction bonus
    "recency_max_boost": 2.0,  # Max recency boost for brand new posts
    "recency_decay_hours": 72, # Hours until recency boost = 0
}

def calculate_signal_score(problem: dict, include_breakdown: bool = False) -> float | dict:
    """
    Calculate SignalScore based on engagement metrics.
    
    Formula: 
    base_score = (relates × 3) + (comments × 2) + (unique_commenters × 1) + (pain × freq_modifier)
    recency_boost = linear decay from 2.0 to 0 over 72 hours
    final_score = base_score + recency_boost
    
    Key principle: Posts with interaction ALWAYS beat posts without (except for very new posts)
    """
    relates = problem.get("relates_count", 0)
    comments = problem.get("comments_count", 0)
    unique_commenters = problem.get("unique_commenters", 0)
    pain = problem.get("pain_level") or 0  # Can be None
    frequency = problem.get("frequency")
    
    # Calculate base engagement score
    relate_score = relates * SIGNAL_WEIGHTS["relate"]
    comment_score = comments * SIGNAL_WEIGHTS["comment"]
    commenter_score = unique_commenters * SIGNAL_WEIGHTS["unique_commenter"]
    
    # Pain/frequency bonus (small, doesn't dominate)
    freq_bonus = 0
    if frequency == "daily":
        freq_bonus = SIGNAL_WEIGHTS["frequency_daily"]
    elif frequency == "weekly":
        freq_bonus = SIGNAL_WEIGHTS["frequency_weekly"]
    elif frequency == "monthly":
        freq_bonus = SIGNAL_WEIGHTS["frequency_monthly"]
    
    pain_score = (pain * SIGNAL_WEIGHTS["pain_base"] * (1 + freq_bonus)) if pain else 0
    
    # Base score (engagement-driven)
    base_score = relate_score + comment_score + commenter_score + pain_score
    
    # Recency boost (linear decay, small so it doesn't dominate engagement)
    created_at = problem.get("created_at", datetime.utcnow())
    if isinstance(created_at, str):
        try:
            created_at = datetime.fromisoformat(created_at.replace('Z', '+00:00'))
        except:
            created_at = datetime.utcnow()
    
    hours_old = (datetime.utcnow() - created_at.replace(tzinfo=None)).total_seconds() / 3600
    recency_boost = max(0, SIGNAL_WEIGHTS["recency_max_boost"] * (1 - hours_old / SIGNAL_WEIGHTS["recency_decay_hours"]))
    
    final_score = round(base_score + recency_boost, 2)
    
    if include_breakdown:
        return {
            "total": final_score,
            "breakdown": {
                "relates": {"count": relates, "weight": SIGNAL_WEIGHTS["relate"], "score": round(relate_score, 2)},
                "comments": {"count": comments, "weight": SIGNAL_WEIGHTS["comment"], "score": round(comment_score, 2)},
                "unique_commenters": {"count": unique_commenters, "weight": SIGNAL_WEIGHTS["unique_commenter"], "score": round(commenter_score, 2)},
                "pain_frequency": {"pain": pain or 0, "frequency": frequency or "none", "score": round(pain_score, 2)},
                "recency": {"hours_old": round(hours_old, 1), "boost": round(recency_boost, 2)},
            },
            "formula": "Signal = (relates×3) + (comments×2) + (unique_commenters×1) + pain_bonus + recency_boost"
        }
    
    return final_score

# ===================== AUTH ROUTES =====================

async def app_guest_from_credentials(credentials: Optional[HTTPAuthorizationCredentials]) -> Optional[dict]:
    """The guest behind an app-guest token (someone using the app without an account), or
    None. Sign-up and sign-in endpoints look at this to turn the guest into an account (or
    fold it into an existing one) instead of leaving what they did behind."""
    if not credentials:
        return None
    try:
        payload = jwt.decode(credentials.credentials, SECRET_KEY, algorithms=[ALGORITHM])
    except jwt.PyJWTError:
        return None
    if not payload.get("app_guest") or not payload.get("sub"):
        return None
    guest = await db.users.find_one({"id": payload["sub"], "is_guest": True})
    if not guest or guest.get("status") in ("merged", "banned"):
        return None
    return guest


def _token_response(user: dict, merged: Optional[dict] = None) -> TokenResponse:
    user = {k: v for k, v in user.items() if k != "_id"}
    return TokenResponse(access_token=access_token_for(user), user=UserResponse(**user), merged_from_guest=merged)


class GuestStartRequest(BaseModel):
    language: Optional[Language] = None  # the language the app is showing; else Accept-Language


@api_router.post("/auth/guest", response_model=TokenResponse)
@limiter.limit("30/minute;300/hour")
async def create_app_guest(request: Request, data: Optional[GuestStartRequest] = None):
    """Start using the app without an account: a guest with a generated nickname ("Willow482")
    and a long-lived session. The app asks for this the first time someone relates, posts or
    comments, so people who only look around never get one. Signing up or in later keeps what
    they did (see /auth/register and /auth/login)."""
    if not allow_new_guest(get_real_ip(request)):
        raise HTTPException(status_code=429, detail="Too many new visitors from this network. Try again later.")
    guest = await create_guest_user(source="app", language=data.language if data else None)
    return _token_response(guest)


# Email validation regex pattern
EMAIL_REGEX = re.compile(r'^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$')

def is_valid_email_format(email: str) -> bool:
    """Validate email format using regex"""
    return bool(EMAIL_REGEX.match(email))

@api_router.post("/auth/register", response_model=TokenResponse)
@limiter.limit("30/minute;300/hour")
async def register(request: Request, user_data: UserCreate,
                   credentials: HTTPAuthorizationCredentials = Depends(security)):
    # Normalize email to lowercase for consistent storage and lookup
    email_lower = user_data.email.lower().strip()
    if len(user_data.password or "") < 6:
        raise HTTPException(status_code=400, detail="Use at least 6 characters for your password")
    
    # Validate email format
    if not is_valid_email_format(email_lower):
        raise HTTPException(status_code=400, detail="Invalid email format")
    
    # Check if email exists (case-insensitive)
    existing = await db.users.find_one({"email": email_lower})
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")
    
    # Determine role based on admin email list
    role = "admin" if email_lower in ADMIN_EMAILS else "user"

    # Someone using the app as a guest saves their account: the guest simply becomes the
    # account (same nickname, nothing to move)
    guest = await app_guest_from_credentials(credentials)
    if guest:
        updates = {
            "email": email_lower,
            "name": (user_data.name or "").strip() or guest.get("displayName") or guest["name"],
            "password_hash": hash_password(user_data.password),
            "language": i18n.normalize_language(user_data.language or guest.get("language") or i18n.current_language()),
            "role": role,
            "is_guest": False,
            "generated_name": guest.get("generated_name") or guest.get("displayName"),
            "registered_at": datetime.utcnow(),
            "upgraded_from_guest": True,
        }
        await db.users.update_one({"id": guest["id"]}, {"$set": updates})
        logger.info(f"Guest {guest['id']} saved as an account")
        return _token_response({**guest, **updates})

    # Create user with normalized email
    # Public name starts as a generated nickname (e.g. "Willow482"); a name typed at
    # sign-up (optional now) stays private. Users can change the nickname in their profile.
    nickname = await generate_guest_name()
    user = User(
        email=email_lower,
        name=(user_data.name or "").strip() or nickname,
        role=role,
        language=resolve_language(user_data.language),
    )
    user_dict = user.dict()
    user_dict["password_hash"] = hash_password(user_data.password)
    user_dict["displayName"] = nickname
    user_dict["normalizedDisplayName"] = nickname.lower()
    user_dict["generated_name"] = nickname
    user_dict["registered_at"] = user_dict["created_at"]
    
    await db.users.insert_one(dict(user_dict))
    
    # Log if admin user created
    if role == "admin":
        logger.info(f"Admin user registered: {user_data.email}")
    
    return _token_response(user_dict)

@api_router.post("/auth/login", response_model=TokenResponse)
@limiter.limit("60/minute;600/hour")
async def login(request: Request, credentials: UserLogin,
                bearer: HTTPAuthorizationCredentials = Depends(security)):
    ip = get_real_ip(request)
    # Normalize email to lowercase for case-insensitive lookup
    email_lower = credentials.email.lower().strip()
    if login_blocked(ip, email_lower):
        raise HTTPException(status_code=429, detail="Too many sign-in attempts. Try again later.")
    user = await db.users.find_one({"email": email_lower})
    if user and not user.get("password_hash"):
        provider = {"apple": "Apple", "google": "Google"}.get(user.get("auth_provider"), "Apple or Google")
        raise HTTPException(status_code=401, detail=f"This account uses {provider} sign-in. Use the {provider} button.")
    if not user or not verify_password(credentials.password, user.get("password_hash", "")):
        login_failed(ip, email_lower)
        raise HTTPException(status_code=401, detail="Invalid email or password")
    
    # Check if user is banned
    if user.get("status") == "banned":
        raise HTTPException(status_code=403, detail="Your account has been suspended")
    
    # Update role if email is in admin list (in case list was updated)
    if email_lower in ADMIN_EMAILS and user.get("role") != "admin":
        await db.users.update_one({"id": user["id"]}, {"$set": {"role": "admin"}})
        user["role"] = "admin"
        logger.info(f"User promoted to admin on login: {credentials.email}")
    
    # Signing in from a guest session (someone who used the app first): what they did as a
    # guest comes along to this account
    merged = None
    guest = await app_guest_from_credentials(bearer)
    if guest and guest["id"] != user["id"]:
        try:
            merged = await merge_guest_into_user(guest, user, rename=True)
        except Exception as e:
            logger.error(f"Could not merge guest {guest['id']} into {user['id']}: {e}")
    return _token_response(user, merged)

@api_router.get("/auth/me", response_model=UserResponse)
async def get_me(user: dict = Depends(require_auth)):
    return UserResponse(**user)


@api_router.post("/auth/refresh")
@limiter.limit("300/hour")
async def refresh_token(request: Request, user: dict = Depends(require_auth)):
    """A fresh 30-day session token, so people who keep using the app stay signed in.
    Only works with a still-valid token (an expired one has to sign in again)."""
    check_person_limit(user["id"], "refresh", (20, 3600))
    return {"access_token": access_token_for(user)}

# ===================== SIGN IN WITH APPLE / GOOGLE =====================
#
# The app gets an ID token from Apple or Google and sends it here. We verify its signature
# against the provider's public keys (JWKS), its issuer, audience (our app ids) and expiry,
# then sign the user in: by the provider's user id, else by the verified email (linking it
# to an existing account), else by creating a new account with a generated nickname.

APPLE_ISSUER = "https://appleid.apple.com"
APPLE_JWKS_URL = "https://appleid.apple.com/auth/keys"
GOOGLE_ISSUERS = ("https://accounts.google.com", "accounts.google.com")
GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs"
# Comma-separated audiences our app uses. Apple: the iOS bundle id. Google: the OAuth client
# ids (iOS, Android and web) created in Google Cloud.
APPLE_AUDIENCES = [a.strip() for a in os.environ.get("APPLE_AUDIENCES", "com.frikt.app").split(",") if a.strip()]
GOOGLE_AUDIENCES = [a.strip() for a in os.environ.get("GOOGLE_CLIENT_IDS", "").split(",") if a.strip()]
JWKS_CACHE_SECONDS = 3600
_jwks_cache: dict = {}


async def fetch_jwks(url: str) -> dict:
    """Provider public keys, cached for an hour."""
    cached = _jwks_cache.get(url)
    if cached and (datetime.utcnow() - cached[0]).total_seconds() < JWKS_CACHE_SECONDS:
        return cached[1]
    async with httpx.AsyncClient(timeout=10) as http:
        resp = await http.get(url)
        resp.raise_for_status()
        keys = resp.json()
    _jwks_cache[url] = (datetime.utcnow(), keys)
    return keys


async def verify_provider_token(token: str, jwks_url: str, issuers, audiences: List[str]) -> dict:
    """Verify an Apple/Google ID token and return its claims, or raise 401."""
    if not audiences:
        raise HTTPException(status_code=503, detail="This sign-in method is not configured yet")
    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid sign-in token")
    if header.get("alg") != "RS256":
        raise HTTPException(status_code=401, detail="Invalid sign-in token")
    try:
        jwks = await fetch_jwks(jwks_url)
    except Exception as e:
        logger.error(f"Could not fetch sign-in keys from {jwks_url}: {e}")
        raise HTTPException(status_code=503, detail="Sign-in is temporarily unavailable. Please try again.")
    key_data = next((k for k in jwks.get("keys", []) if k.get("kid") == header.get("kid")), None)
    if not key_data:
        # Keys rotate: refresh once before giving up
        _jwks_cache.pop(jwks_url, None)
        try:
            jwks = await fetch_jwks(jwks_url)
        except Exception:
            jwks = {"keys": []}
        key_data = next((k for k in jwks.get("keys", []) if k.get("kid") == header.get("kid")), None)
    if not key_data:
        raise HTTPException(status_code=401, detail="Invalid sign-in token")
    try:
        public_key = jwt.PyJWK(key_data).key
        claims = jwt.decode(
            token, public_key, algorithms=["RS256"], audience=audiences,
            options={"require": ["exp", "iat", "iss", "sub", "aud"]}, leeway=60,
        )
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid sign-in token")
    if claims.get("iss") not in issuers:
        raise HTTPException(status_code=401, detail="Invalid sign-in token")
    return claims


def _claim_true(value) -> bool:
    # Apple sends booleans as strings ("true"), Google as real booleans
    return value is True or str(value).lower() == "true"


async def sign_in_with_provider(provider: str, subject: str, email: Optional[str], email_verified: bool,
                                guest: Optional[dict] = None, language: Optional[str] = None) -> tuple:
    """Find or create the user for a verified provider identity. Returns (user document,
    what a guest brought along or None). A guest of the app who signs in with an identity that
    is new becomes that account; if the identity already has an account, the guest's frikts
    and relates move into it."""
    field = f"{provider}_sub"
    user = await db.users.find_one({field: subject})
    email_lower = (email or "").lower().strip() or None
    merged = None

    if not user and email_lower and email_verified:
        # Same verified email as an existing account: link it (no duplicate accounts)
        user = await db.users.find_one({"email": email_lower})
        if user:
            if user.get("is_guest"):
                user = None
            else:
                await db.users.update_one({"id": user["id"]}, {"$set": {field: subject}})
                user[field] = subject
                logger.info(f"Linked {provider} sign-in to existing user {user['id']}")

    if not user:
        if not email_lower or not email_verified:
            raise HTTPException(status_code=400, detail="We couldn't get a verified email from your account. Please use email sign-up.")
        role = "admin" if email_lower in ADMIN_EMAILS else "user"
        if guest:
            # The guest becomes this account: same nickname, nothing to move
            updates = {
                "email": email_lower,
                "role": role,
                "language": i18n.normalize_language(language or guest.get("language") or i18n.current_language()),
                "is_guest": False,
                "generated_name": guest.get("generated_name") or guest.get("displayName"),
                field: subject,
                "auth_provider": provider,
                "registered_at": datetime.utcnow(),
                "upgraded_from_guest": True,
            }
            await db.users.update_one({"id": guest["id"]}, {"$set": updates})
            user = {**guest, **updates}
            logger.info(f"Guest {guest['id']} saved as an account with {provider}")
            return user, None
        nickname = await generate_guest_name()
        new_user = User(email=email_lower, name=nickname, role=role, language=resolve_language(language))
        doc = new_user.dict()
        doc.update({
            "displayName": nickname,
            "normalizedDisplayName": nickname.lower(),
            "generated_name": nickname,
            field: subject,
            "auth_provider": provider,
            "registered_at": doc["created_at"],
        })
        await db.users.insert_one(dict(doc))
        user = doc
        logger.info(f"New user {user['id']} signed up with {provider}")

    if user.get("status") == "banned":
        raise HTTPException(status_code=403, detail="Your account has been suspended")
    if email_lower in ADMIN_EMAILS and user.get("role") != "admin" and email_verified:
        await db.users.update_one({"id": user["id"]}, {"$set": {"role": "admin"}})
        user["role"] = "admin"
    if guest and guest["id"] != user["id"]:
        try:
            merged = await merge_guest_into_user(guest, user, rename=True)
        except Exception as e:
            logger.error(f"Could not merge guest {guest['id']} into {user['id']}: {e}")
    return user, merged


class AppleSignInRequest(BaseModel):
    identity_token: str = Field(..., min_length=20, max_length=5000)
    language: Optional[Language] = None  # only used when this creates a new account


class GoogleSignInRequest(BaseModel):
    id_token: str = Field(..., min_length=20, max_length=5000)
    language: Optional[Language] = None  # only used when this creates a new account


@api_router.post("/auth/apple", response_model=TokenResponse)
@limiter.limit("30/minute;300/hour")
async def sign_in_with_apple(request: Request, data: AppleSignInRequest,
                             credentials: HTTPAuthorizationCredentials = Depends(security)):
    """Sign in or sign up with Apple (identityToken from expo-apple-authentication)."""
    claims = await verify_provider_token(data.identity_token, APPLE_JWKS_URL, (APPLE_ISSUER,), APPLE_AUDIENCES)
    guest = await app_guest_from_credentials(credentials)
    user, merged = await sign_in_with_provider("apple", claims["sub"], claims.get("email"), _claim_true(claims.get("email_verified")), guest, data.language)
    return _token_response(user, merged)


@api_router.post("/auth/google", response_model=TokenResponse)
@limiter.limit("30/minute;300/hour")
async def sign_in_with_google(request: Request, data: GoogleSignInRequest,
                              credentials: HTTPAuthorizationCredentials = Depends(security)):
    """Sign in or sign up with Google (idToken from Google Sign-In)."""
    claims = await verify_provider_token(data.id_token, GOOGLE_JWKS_URL, GOOGLE_ISSUERS, GOOGLE_AUDIENCES)
    guest = await app_guest_from_credentials(credentials)
    user, merged = await sign_in_with_provider("google", claims["sub"], claims.get("email"), _claim_true(claims.get("email_verified")), guest, data.language)
    return _token_response(user, merged)


# ===================== PASSWORD RESET ROUTES =====================

async def send_password_reset_email(email: str, token: str, user_name: str, lang: str = "en"):
    """Send password reset email using Resend, in the language of the account"""
    if not RESEND_AVAILABLE:
        logger.warning("resend package not installed - cannot send password reset email")
        return False
        
    if not RESEND_API_KEY:
        logger.warning("RESEND_API_KEY not configured - cannot send password reset email")
        return False
    
    # Generate reset link - this would be a deep link or web page in production
    reset_link = f"frikt://reset-password?token={token}"
    
    t = lambda key, **params: i18n.t(key, lang, **params)
    html_content = f"""
    <!DOCTYPE html>
    <html>
    <head>
        <meta charset="utf-8">
        <title>{t("email.reset.heading")}</title>
    </head>
    <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #F6F3EE;">
        <div style="background-color: #2B2F36; padding: 20px; text-align: center; border-radius: 8px 8px 0 0;">
            <h1 style="color: #E4572E; margin: 0; font-size: 28px;">FRIKT</h1>
        </div>
        <div style="background-color: white; padding: 30px; border-radius: 0 0 8px 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
            <h2 style="color: #2B2F36; margin-top: 0;">{t("email.reset.heading")}</h2>
            <p style="color: #666; line-height: 1.6;">{html_escape(t("email.reset.hi", name=user_name))}</p>
            <p style="color: #666; line-height: 1.6;">{t("email.reset.intro")}</p>
            <div style="background-color: #F6F3EE; padding: 20px; text-align: center; border-radius: 8px; margin: 20px 0;">
                <span style="font-size: 32px; font-weight: bold; color: #E4572E; letter-spacing: 4px;">{token}</span>
            </div>
            <p style="color: #666; line-height: 1.6;">{t("email.reset.expires")}</p>
            <p style="color: #666; line-height: 1.6;">{t("email.reset.ignore")}</p>
            <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;">
            <p style="color: #999; font-size: 12px;">{t("email.tagline")}</p>
        </div>
    </body>
    </html>
    """
    
    text_content = t("email.reset.text", name=user_name, app=APP_NAME, token=token)
    sent, error = await send_email_detailed(email, t("email.reset.subject", app=APP_NAME), html_content, text_content)
    if sent:
        logger.info("Password reset email sent")
    else:
        logger.error(f"Failed to send password reset email: {error}")
    return sent

@api_router.post("/auth/forgot-password")
@limiter.limit("15/hour")
async def forgot_password(request: Request, reset_request: PasswordResetRequest, background_tasks: BackgroundTasks):
    """Request a password reset email"""
    email_lower = reset_request.email.lower().strip()

    def forgot_password_reply():
        # Same answer whether or not the account exists. email_available only says whether this
        # server can send email at all, so the app can say so instead of promising a code.
        return {"success": True, "message": "If an account exists with this email, you will receive a reset code.",
                "email_available": email_enabled()}
    
    # Rate limit: max 3 reset requests per email per hour
    one_hour_ago = datetime.utcnow() - timedelta(hours=1)
    recent_requests = await db.password_reset_tokens.count_documents({
        "email": email_lower,
        "created_at": {"$gte": one_hour_ago}
    })
    if recent_requests >= 3:
        return forgot_password_reply()
    
    # Find user by email
    user = await db.users.find_one({"email": email_lower})
    
    # Always return success even if user doesn't exist (security best practice)
    if not user:
        logger.info(f"Password reset requested for non-existent email: {email_lower}")
        return forgot_password_reply()
    
    # Check if user is banned
    if user.get("status") == "banned":
        return forgot_password_reply()
    
    # Generate a simple 6-digit code (easier for users to type on mobile)
    reset_code = ''.join([str(secrets.randbelow(10)) for _ in range(6)])
    
    # Invalidate any existing reset tokens for this user
    await db.password_reset_tokens.update_many(
        {"user_id": user["id"], "used": False},
        {"$set": {"used": True}}
    )
    
    # Create new reset token with attempts counter
    reset_token = {
        "id": str(uuid.uuid4()),
        "user_id": user["id"],
        "token": reset_code,
        "email": email_lower,
        "expires_at": datetime.utcnow() + timedelta(hours=RESET_TOKEN_EXPIRE_HOURS),
        "used": False,
        "created_at": datetime.utcnow(),
        "attempts": 0
    }
    await db.password_reset_tokens.insert_one(reset_token)
    
    # Send email in background
    user_name = user.get("displayName") or user.get("name", "User")
    background_tasks.add_task(send_password_reset_email, email_lower, reset_code, user_name,
                              i18n.normalize_language(user.get("language")))
    
    logger.info(f"Password reset token created for user: {user['id']}")
    return forgot_password_reply()

MAX_RESET_ATTEMPTS = 5
RESET_INVALID_MSG = "Invalid or expired code"

async def _find_active_reset_token(code: str, email: Optional[str]) -> Optional[dict]:
    """Look up an unused reset code, scoped to the email when the client sends it."""
    query = {"token": code, "used": False}
    if email:
        query["email"] = email.lower().strip()
    return await db.password_reset_tokens.find_one(query, {"_id": 0})

async def _register_failed_reset_attempt(email: Optional[str]):
    """Count a wrong guess so reset codes can't be brute-forced.

    With an email, only that account's active code is charged. Older app builds don't send
    the email, so in that case every active code is charged: a guessing attacker burns
    through them after MAX_RESET_ATTEMPTS wrong tries instead of getting unlimited guesses.
    """
    query = {"used": False}
    if email:
        query["email"] = email.lower().strip()
    await db.password_reset_tokens.update_many(query, {"$inc": {"attempts": 1}})
    await db.password_reset_tokens.update_many(
        {**query, "attempts": {"$gte": MAX_RESET_ATTEMPTS}},
        {"$set": {"used": True}}
    )

def _reset_token_expired(token_doc: dict) -> bool:
    expires_at = token_doc.get("expires_at")
    if isinstance(expires_at, str):
        expires_at = datetime.fromisoformat(expires_at.replace("Z", "+00:00")).replace(tzinfo=None)
    return expires_at is None or datetime.utcnow() > expires_at

async def _get_usable_reset_token(code: str, email: Optional[str]) -> Optional[dict]:
    """Return the reset token if the code is valid right now; otherwise record the failure."""
    token_doc = await _find_active_reset_token(code, email)
    if not token_doc:
        await _register_failed_reset_attempt(email)
        return None
    if token_doc.get("attempts", 0) >= MAX_RESET_ATTEMPTS or _reset_token_expired(token_doc):
        await db.password_reset_tokens.update_one({"id": token_doc["id"]}, {"$set": {"used": True}})
        return None
    return token_doc

@api_router.post("/auth/reset-password")
@limiter.limit("20/minute;100/hour")
async def reset_password(request: Request, reset_data: PasswordResetConfirm):
    """Reset password using the reset token/code"""
    token_doc = await _get_usable_reset_token(reset_data.token, reset_data.email)
    if not token_doc:
        raise HTTPException(status_code=400, detail=RESET_INVALID_MSG)
    
    # Find the user
    user = await db.users.find_one({"id": token_doc["user_id"]})
    if not user:
        raise HTTPException(status_code=400, detail="User not found")
    
    # Validate new password
    if len(reset_data.new_password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    
    # Mark token as used first so the same code can't be replayed concurrently
    result = await db.password_reset_tokens.update_one(
        {"id": token_doc["id"], "used": False},
        {"$set": {"used": True}}
    )
    if result.modified_count == 0:
        raise HTTPException(status_code=400, detail=RESET_INVALID_MSG)
    
    # Update password
    hashed_password = hash_password(reset_data.new_password)
    await db.users.update_one(
        {"id": user["id"]},
        {"$set": {"password_hash": hashed_password}}
    )
    
    logger.info(f"Password reset successful for user: {user['id']}")
    return {"success": True, "message": "Password has been reset successfully. You can now log in with your new password."}

@api_router.post("/auth/verify-reset-code")
@limiter.limit("30/minute;150/hour")
async def verify_reset_code(request: Request, token: str, email: Optional[str] = None):
    """Verify if a reset code is valid (without using it)"""
    token_doc = await _get_usable_reset_token(token, email)
    if not token_doc:
        return {"valid": False, "message": RESET_INVALID_MSG}
    # Don't echo the account email back: the caller must already know it.
    return {"valid": True}

# ===================== CATEGORIES ROUTES =====================

_category_counts_cache = {"at": 0.0, "data": {}}

@api_router.get("/categories")
async def get_categories(counts: bool = False):
    """The category list. With ?counts=1 (Categories tab) each category also carries how
    many public frikts it has: the same frikts its category feed shows to everyone."""
    if not counts:
        return [{**c, "name": i18n.category_name(c)} for c in CATEGORIES]
    now = time.time()
    if now - _category_counts_cache["at"] > 60:
        match = {"is_hidden": False, "status": "active", "is_local": {"$ne": True}}
        restricted = await get_restricted_community_ids(None)
        if restricted:
            match["community_id"] = {"$nin": restricted}
        shadowbanned = await get_shadowbanned_user_ids()
        if shadowbanned:
            match["user_id"] = {"$nin": shadowbanned}
        rows = await db.problems.aggregate([
            {"$match": match},
            {"$group": {"_id": "$category_id", "n": {"$sum": 1}}},
        ]).to_list(100)
        _category_counts_cache["data"] = {r["_id"]: r["n"] for r in rows}
        _category_counts_cache["at"] = now
    data = _category_counts_cache["data"]
    return [{**c, "name": i18n.category_name(c), "count": data.get(c["id"], 0)} for c in CATEGORIES]

# ===================== PROBLEMS ROUTES =====================

@api_router.post("/problems")
async def create_problem(problem_data: ProblemCreate, user: dict = Depends(require_auth)):
    if user.get("is_guest"):
        check_person_limit(user["id"], "guest_post", (5, 60), (30, 3600))
    # Validate title - must not be empty or whitespace only
    title_stripped = problem_data.title.strip() if problem_data.title else ""
    if len(title_stripped) < 10:
        raise HTTPException(status_code=400, detail="Title must have at least 10 non-whitespace characters")
    
    # Profanity check
    check_profanity(
        title_stripped,
        problem_data.when_happens,
        problem_data.who_affected,
        problem_data.what_tried
    )
    
    await reject_duplicate_post(user["id"], title_stripped)
    
    # Check rate limit (max 10 posts/day - generous for MVP)
    today = datetime.utcnow().strftime("%Y-%m-%d")
    if user.get("last_post_date") == today and user.get("posts_today", 0) >= 10:
        raise HTTPException(status_code=429, detail="Maximum 10 Frikts per day allowed")
    
    # Validate category (default to "other" if not provided)
    category_id = problem_data.category_id or "other"
    
    # Handle local community posting
    is_local = problem_data.is_local
    local_community_id = None
    if is_local:
        if problem_data.community_id:
            target = await db.communities.find_one({"id": problem_data.community_id}, {"_id": 0})
            if not target:
                raise HTTPException(status_code=404, detail="Community not found")
            if not await user_has_community_access(user, target):
                raise HTTPException(status_code=403, detail="Enter this community's access code first")
            local_community_id = target["id"]
            # Posting in a public/unlisted community adds it to the user's list
            await add_community_access(user["id"], local_community_id)
        else:
            # Older app builds don't send community_id: use the most recent community
            membership = await db.community_members.find_one(
                {"user_id": user["id"]}, {"_id": 0}, sort=[("joined_at", -1)]
            )
            if not membership:
                raise HTTPException(status_code=403, detail="You must join a community to post locally")
            local_community_id = membership["community_id"]
        # Community frikts keep their category (it feeds the owner's insights); without a
        # real one (older apps) they're simply "local"
        if category_id not in CATEGORY_IDS:
            category_id = "local"
    
    category = next((c for c in CATEGORIES if c["id"] == category_id), CATEGORIES[-1])
    
    # Frequency and pain are optional now - no validation needed for null values
    frequency = problem_data.frequency if problem_data.frequency in FREQUENCY_OPTIONS else None
    pain_level = problem_data.pain_level if problem_data.pain_level and 1 <= problem_data.pain_level <= 5 else None
    
    # Create problem with trimmed title
    problem = Problem(
        user_id=user["id"],
        user_name=user.get("displayName") or user["name"],
        user_avatar_url=user.get("avatarUrl"),
        title=title_stripped,
        category_id=category_id,
        frequency=frequency,
        pain_level=pain_level,
        when_happens=problem_data.when_happens,
        who_affected=problem_data.who_affected,
        what_tried=problem_data.what_tried,
        is_local=is_local,
        community_id=local_community_id,
        language=resolve_language(),  # the language the app was showing when it was written
    )
    
    problem_dict = problem.dict()
    problem_dict["signal_score"] = calculate_signal_score(problem_dict)
    if problem_data.mission_id in MISSION_IDS and not is_local:
        # Counts toward "N posted today" on that day's theme card
        d = parse_local_date(problem_data.mission_date)
        if mission_for(d).id == problem_data.mission_id:
            problem_dict["mission_id"] = problem_data.mission_id
            problem_dict["mission_date"] = d.isoformat()
    
    await db.problems.insert_one(problem_dict)
    
    # If this is a local frikt, notify all members of the community (except author)
    # who have local_new_frikts enabled.
    if is_local and local_community_id:
        asyncio.create_task(
            notify_local_members_of_new_frikt(
                community_id=local_community_id,
                problem_id=problem.id,
                problem_title=problem.title,
                author_id=user["id"],
                author_name=public_name(user),
            )
        )
    
    # Update user post count
    if user.get("last_post_date") == today:
        await db.users.update_one({"id": user["id"]}, {"$inc": {"posts_today": 1}})
    else:
        await db.users.update_one({"id": user["id"]}, {"$set": {"posts_today": 1, "last_post_date": today}})
    
    # GAMIFICATION: Update stats and check badges
    stats = await increment_user_stat(user["id"], "total_posts")
    stats = await increment_category_posts(user["id"], category_id)
    newly_awarded = await check_and_award_badges(user["id"], user, stats, "create")
    
    response = ProblemResponse(
        **problem_dict,
        category_name=i18n.category_name(category),
        category_color=category["color"]
    )
    
    # Return with newly awarded badges
    return {
        **response.dict(),
        "newly_awarded_badges": newly_awarded
    }

class ProblemUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=10)
    category_id: Optional[str] = None
    frequency: Optional[str] = None
    pain_level: Optional[int] = Field(None, ge=1, le=5)
    when_happens: Optional[str] = None
    who_affected: Optional[str] = None
    what_tried: Optional[str] = None
    is_local: Optional[bool] = None
    community_id: Optional[str] = None

@api_router.patch("/problems/{problem_id}")
async def update_problem(problem_id: str, update: ProblemUpdate, user: dict = Depends(require_auth)):
    """Update a problem (owner or admin)"""
    problem = await db.problems.find_one({"id": problem_id})
    if not problem:
        raise HTTPException(status_code=404, detail="Problem not found")
    
    is_admin = user.get("role") == "admin"
    if problem["user_id"] != user["id"] and not is_admin:
        raise HTTPException(status_code=403, detail="Not authorized to edit this problem")
    
    # Same content rules as when posting
    check_profanity(update.title, update.when_happens, update.who_affected, update.what_tried)
    
    # A frikt can only be moved into a community the editor belongs to (admins exempt)
    if update.is_local and update.community_id and not is_admin:
        membership = await db.community_members.find_one(
            {"user_id": user["id"], "community_id": update.community_id}, {"_id": 0}
        )
        target = await db.communities.find_one({"id": update.community_id}, {"_id": 0})
        if not membership and not (target and is_community_owner(user, target)):
            raise HTTPException(status_code=403, detail="You can only post to your own community")
    
    # Build update dict with only provided fields
    update_data = {}
    if update.title is not None:
        update_data["title"] = update.title.strip()
    if update.category_id is not None:
        update_data["category_id"] = update.category_id
    if update.frequency is not None:
        update_data["frequency"] = update.frequency
    if update.pain_level is not None:
        update_data["pain_level"] = update.pain_level
    if update.when_happens is not None:
        update_data["when_happens"] = update.when_happens.strip() if update.when_happens else None
    if update.who_affected is not None:
        update_data["who_affected"] = update.who_affected.strip() if update.who_affected else None
    if update.what_tried is not None:
        update_data["what_tried"] = update.what_tried.strip() if update.what_tried else None
    if update.is_local is not None:
        update_data["is_local"] = update.is_local
        if update.is_local:
            # Use provided community_id, or look up the creator's community
            if update.community_id:
                update_data["community_id"] = update.community_id
            else:
                creator_membership = await db.community_members.find_one(
                    {"user_id": problem["user_id"]}, {"_id": 0}, sort=[("joined_at", -1)]
                )
                if creator_membership:
                    update_data["community_id"] = creator_membership["community_id"]
        elif not update.is_local:
            update_data["community_id"] = None
    
    if update_data:
        await db.problems.update_one({"id": problem_id}, {"$set": update_data})
    
    # Return updated problem
    updated = await db.problems.find_one({"id": problem_id})
    category = next((c for c in CATEGORIES if c["id"] == updated["category_id"]), CATEGORIES[-1])
    
    return ProblemResponse(
        **updated,
        category_name=i18n.category_name(category),
        category_color=category["color"]
    )

@api_router.delete("/problems/{problem_id}")
async def delete_problem(problem_id: str, user: dict = Depends(require_auth)):
    """Delete a problem (owner or admin only)"""
    problem = await db.problems.find_one({"id": problem_id})
    if not problem:
        raise HTTPException(status_code=404, detail="Problem not found")
    
    # Check ownership or admin
    is_admin = user.get("role") == "admin"
    if problem["user_id"] != user["id"] and not is_admin:
        raise HTTPException(status_code=403, detail="Not authorized to delete this problem")
    
    # Delete problem
    await db.problems.delete_one({"id": problem_id})
    
    # Also delete associated comments and relates
    await db.comments.delete_many({"problem_id": problem_id})
    await db.relates.delete_many({"problem_id": problem_id})
    
    return {"message": "Problem deleted successfully"}

@api_router.get("/problems", response_model=List[ProblemResponse])
async def get_problems(
    feed: str = "new",  # "new", "trending", "foryou", "local"
    category_id: Optional[str] = None,
    community_id: Optional[str] = None,
    search: Optional[str] = None,
    limit: int = 50,
    skip: int = 0,
    sort_by: Optional[str] = None,  # For local feed: "trending", "new", "top"
    user: Optional[dict] = Depends(get_current_user)
):
    # Without an account (looking around, or opening a community link) the global feeds,
    # category feeds, search and the feeds of communities anyone can open (public or
    # unlisted) are readable: they're public on frikt.com anyway. Private communities check
    # access below.
    # Handle empty search - return empty results instead of 404
    if search is not None:
        search = search.strip()
        if not search:  # Empty or whitespace-only search
            return []  # Return empty array with 200 status
    
    query = {"is_hidden": False, "status": "active"}
    
    # Exclude local frikts from global feeds (but include in text search)
    if feed in ("new", "trending", "foryou") and not search:
        query["is_local"] = {"$ne": True}
    
    # Frikts of unlisted/private communities never leak into search, categories etc.
    if feed != "local":
        restricted_ids = await get_restricted_community_ids(user)
        if restricted_ids:
            query["community_id"] = {"$nin": restricted_ids}
    
    # Filter out blocked users' content
    if user:
        blocked_ids = await get_blocked_user_ids(user["id"])
        if blocked_ids:
            query["user_id"] = {"$nin": blocked_ids}
    
    # Filter out shadowbanned users' content (except the user's own)
    shadowbanned_ids = await get_shadowbanned_user_ids()
    if shadowbanned_ids:
        # Remove current user from shadowban list (they should see their own content)
        visible_shadowbanned = [uid for uid in shadowbanned_ids if not user or uid != user["id"]]
        if visible_shadowbanned:
            if "$nin" in query.get("user_id", {}):
                # Merge with blocked IDs
                query["user_id"]["$nin"] = list(set(query["user_id"]["$nin"] + visible_shadowbanned))
            else:
                query["user_id"] = {"$nin": visible_shadowbanned}
    
    if category_id:
        query["category_id"] = category_id
    
    if search:
        query["title"] = {"$regex": safe_regex(search), "$options": "i"}
    
    # NEW feed: simply sort by created_at desc (latest first)
    if feed == "new":
        sort = [("created_at", -1)]
        problems = await db.problems.find(query).sort(sort).skip(skip).limit(limit).to_list(limit)
    
    # TRENDING feed: hot score over last 7 days
    # hotScore = (relates * 3) + (comments * 2) + (follows * 1)
    elif feed == "trending":
        # Only include posts from last 7 days
        week_ago = datetime.utcnow() - timedelta(days=7)
        query["created_at"] = {"$gte": week_ago}
        
        # Use aggregation to calculate hot_score on the fly
        pipeline = [
            {"$match": query},
            {"$addFields": {
                "hot_score": {
                    "$add": [
                        {"$multiply": [{"$ifNull": ["$relates_count", 0]}, 3]},
                        {"$multiply": [{"$ifNull": ["$comments_count", 0]}, 2]},
                        {"$ifNull": ["$unique_commenters", 0]}
                    ]
                }
            }},
            {"$sort": {"hot_score": -1, "created_at": -1}},
            {"$skip": skip},
            {"$limit": limit}
        ]
        problems = await db.problems.aggregate(pipeline).to_list(limit)
        
        # Fallback: if fewer than 5 results from last 7 days, show all frikts by hot_score
        if len(problems) < 5:
            base_query = {k: v for k, v in query.items() if k != "created_at"}
            fallback_pipeline = [
                {"$match": base_query},
                {"$addFields": {
                    "hot_score": {
                        "$add": [
                            {"$multiply": [{"$ifNull": ["$relates_count", 0]}, 3]},
                            {"$multiply": [{"$ifNull": ["$comments_count", 0]}, 2]},
                            {"$ifNull": ["$unique_commenters", 0]}
                        ]
                    }
                }},
                # Quiet feed: the score fades with age, so a new frikt with a few relates rises
                # above old ones with many (otherwise the same old favorites stay on top forever).
                {"$addFields": {
                    "fresh_score": {"$divide": [
                        {"$add": ["$hot_score", 1]},
                        {"$pow": [{"$add": [
                            {"$divide": [{"$max": [0, {"$subtract": [datetime.utcnow(), "$created_at"]}]}, 86400000]},
                            2,
                        ]}, 1.2]},
                    ]}
                }},
                {"$sort": {"fresh_score": -1, "created_at": -1}},
                {"$skip": skip},
                {"$limit": limit}
            ]
            problems = await db.problems.aggregate(fallback_pipeline).to_list(limit)
    
    # FOR YOU feed: personalized based on followed categories
    elif feed == "foryou":
        if user:
            followed_cats = user.get("followed_categories", [])
            followed_problems = user.get("followed_problems", [])
            
            if followed_cats or followed_problems:
                # Mix: prioritize followed categories + some new for freshness
                # First get from followed categories
                followed_query = {**query}
                if followed_cats:
                    followed_query["category_id"] = {"$in": followed_cats}
                
                # Sort by engagement + recency
                pipeline = [
                    {"$match": followed_query},
                    {"$addFields": {
                        "engagement_score": {
                            "$add": [
                                {"$multiply": [{"$ifNull": ["$relates_count", 0]}, 2]},
                                {"$multiply": [{"$ifNull": ["$comments_count", 0]}, 1.5]}
                            ]
                        }
                    }},
                    {"$sort": {"engagement_score": -1, "created_at": -1}},
                    {"$skip": skip},
                    {"$limit": limit}
                ]
                problems = await db.problems.aggregate(pipeline).to_list(limit)
            else:
                # No followed categories: show balanced mix across categories
                sort = [("created_at", -1)]
                problems = await db.problems.find(query).sort(sort).skip(skip).limit(limit).to_list(limit)
        else:
            # No user: just show by recency
            sort = [("created_at", -1)]
            problems = await db.problems.find(query).sort(sort).skip(skip).limit(limit).to_list(limit)
    elif feed == "local":
        # LOCAL feed: community-specific frikts
        if not community_id:
            raise HTTPException(status_code=400, detail="community_id is required for local feed")
        feed_community = await db.communities.find_one({"id": community_id}, {"_id": 0})
        if not await user_has_community_access(user, feed_community):
            raise HTTPException(status_code=403, detail="Enter this community's access code first")
        if is_owner_only(feed_community):
            if not user:
                return []  # a visitor has nothing of their own in a suggestion box
            if not (is_community_owner(user, feed_community) or user.get("role") == "admin"):
                # Suggestion box: members only see what they posted themselves
                query["user_id"] = user["id"]
        query["is_local"] = True
        query["community_id"] = community_id
        # Remove the global exclusion filter for local feed
        query.pop("is_local", None)
        query["is_local"] = True
        query["community_id"] = community_id
        
        local_sort = sort_by or "trending"
        if local_sort == "new":
            problems = await db.problems.find(query).sort("created_at", -1).skip(skip).limit(limit).to_list(limit)
        elif local_sort == "top":
            problems = await db.problems.find(query).sort("relates_count", -1).skip(skip).limit(limit).to_list(limit)
        else:  # trending
            week_ago = datetime.utcnow() - timedelta(days=7)
            trending_query = {**query, "created_at": {"$gte": week_ago}}
            pipeline = [
                {"$match": trending_query},
                {"$addFields": {
                    "hot_score": {
                        "$add": [
                            {"$multiply": [{"$ifNull": ["$relates_count", 0]}, 3]},
                            {"$multiply": [{"$ifNull": ["$comments_count", 0]}, 2]},
                            {"$ifNull": ["$unique_commenters", 0]}
                        ]
                    }
                }},
                {"$sort": {"hot_score": -1, "created_at": -1}},
                {"$skip": skip},
                {"$limit": limit}
            ]
            problems = await db.problems.aggregate(pipeline).to_list(limit)
            
            # Fallback: if fewer than 5 results, show all local frikts by hot_score
            if len(problems) < 5:
                fallback_pipeline = [
                    {"$match": query},
                    {"$addFields": {
                        "hot_score": {
                            "$add": [
                                {"$multiply": [{"$ifNull": ["$relates_count", 0]}, 3]},
                                {"$multiply": [{"$ifNull": ["$comments_count", 0]}, 2]},
                                {"$ifNull": ["$unique_commenters", 0]}
                            ]
                        }
                    }},
                    {"$sort": {"hot_score": -1, "created_at": -1}},
                    {"$skip": skip},
                    {"$limit": limit}
                ]
                problems = await db.problems.aggregate(fallback_pipeline).to_list(limit)
    else:
        # Fallback
        sort = [("created_at", -1)]
        problems = await db.problems.find(query).sort(sort).skip(skip).limit(limit).to_list(limit)
    
    # Get user's relates and saves if authenticated
    user_relates = set()
    user_saves = set()
    user_follows = set()
    if user:
        relates = await db.relates.find({"user_id": user["id"]}, {"problem_id": 1}).to_list(1000)
        user_relates = {r["problem_id"] for r in relates}
        user_saves = set(user.get("saved_problems", []))
        user_follows = set(user.get("followed_problems", []))
    
    results = []
    
    # Fetch fresh usernames from user records
    user_ids = list(set(p["user_id"] for p in problems))
    users = await db.users.find({"id": {"$in": user_ids}}, {"id": 1, "name": 1, "displayName": 1, "avatarUrl": 1}).to_list(len(user_ids))
    user_map = {u["id"]: {"name": u.get("displayName") or u.get("name", "Unknown"), "avatar": u.get("avatarUrl")} for u in users}
    
    for p in problems:
        category = next((c for c in CATEGORIES if c["id"] == p["category_id"]), None)
        # Update with fresh username from user record
        fresh_user = user_map.get(p["user_id"], {})
        p["user_name"] = fresh_user.get("name", p.get("user_name", "Unknown"))
        if fresh_user.get("avatar"):
            p["user_avatar_url"] = fresh_user.get("avatar")
        
        results.append(ProblemResponse(
            **p,
            category_name=i18n.category_name(category),
            category_color=category["color"] if category else "#666",
            user_has_related=p["id"] in user_relates,
            user_has_saved=p["id"] in user_saves,
            user_is_following=p["id"] in user_follows
        ))
    
    return results

# Home feed: while the global feed is quiet (fewer than FEED_QUIET_BELOW new frikts in the
# last 7 days) the app shows one list, "Top" (most related of all time), instead of three
# tabs that would all show the same few old frikts. The tabs come back on their own.
FEED_QUIET_BELOW = int(os.environ.get("FEED_QUIET_BELOW", "5"))
_feed_activity_cache = {"at": 0.0, "count": 0}


async def recent_global_frikts_count() -> int:
    now = time.time()
    if now - _feed_activity_cache["at"] > 60:
        query = {"is_hidden": False, "status": "active", "is_local": {"$ne": True},
                 "created_at": {"$gte": datetime.utcnow() - timedelta(days=7)}}
        shadowbanned = await get_shadowbanned_user_ids()
        if shadowbanned:
            query["user_id"] = {"$nin": shadowbanned}
        _feed_activity_cache["count"] = await db.problems.count_documents(query)
        _feed_activity_cache["at"] = now
    return _feed_activity_cache["count"]


@api_router.get("/feed/home")
async def get_home_feed(limit: int = 50, skip: int = 0, user: Optional[dict] = Depends(get_current_user)):
    """First load of the Home feed. {"mode": "top" | "new", "problems": [...]}: "top" while the
    feed is quiet (a single list of the most related frikts), "new" otherwise (the app then
    shows the For You / Trending / New tabs)."""
    limit = max(1, min(limit, 50))
    skip = max(0, min(skip, 5000))
    quiet = await recent_global_frikts_count() < FEED_QUIET_BELOW
    problems = await get_problems(
        feed="trending" if quiet else "new", category_id=None, community_id=None, search=None,
        limit=limit, skip=skip, sort_by=None, user=user,
    )
    return {"mode": "top" if quiet else "new", "problems": problems}


@api_router.get("/problems/similar")
async def get_similar_problems(title: str, limit: int = 3, is_local: bool = False, community_id: Optional[str] = None,
                               user: dict = Depends(get_current_user)):
    """Find similar problems based on title for duplicate detection"""
    if len(title) < 5:
        return []
    limit = max(1, min(limit, 10))
    if is_local and community_id:
        target = await db.communities.find_one({"id": community_id}, {"_id": 0})
        # Never reveal frikts of communities the viewer can't read (private, suggestion boxes)
        if not target or not await user_has_community_access(user, target) or (
            is_owner_only(target) and not is_community_owner(user, target)
        ):
            return []
    
    # Simple keyword-based search
    words = title.lower().split()
    keywords = [w for w in words if len(w) > 3]
    
    if not keywords:
        return []
    
    query = {
        "is_hidden": False,
        "status": "active",
        "$or": [{"title": {"$regex": safe_regex(kw), "$options": "i"}} for kw in keywords[:3]]
    }
    
    # Context-aware: local vs global
    if is_local and community_id:
        query["is_local"] = True
        query["community_id"] = community_id
    else:
        query["is_local"] = {"$ne": True}
    
    problems = await db.problems.find(query).sort("signal_score", -1).limit(limit).to_list(limit)
    
    results = []
    for p in problems:
        category = next((c for c in CATEGORIES if c["id"] == p["category_id"]), None)
        results.append({
            "id": p["id"],
            "title": p["title"],
            "relates_count": p["relates_count"],
            "comments_count": p["comments_count"],
            "category_name": i18n.category_name(category),
            "category_color": category["color"] if category else "#666",
        })
    
    return results

@api_router.get("/problems/{problem_id}")
async def get_problem(problem_id: str, user: dict = Depends(get_current_user)):
    problem = await db.problems.find_one({"id": problem_id})
    if not problem:
        raise HTTPException(status_code=404, detail="Problem not found")
    
    # Hidden/removed frikts are only visible to their author and admins
    if problem.get("is_hidden") or problem.get("status") in ("hidden", "removed"):
        can_see = user and (user["id"] == problem["user_id"] or user.get("role") == "admin")
        if not can_see:
            raise HTTPException(status_code=404, detail="Problem not found")
    
    # Frikts of private communities and suggestion boxes: only for people allowed to see them
    if not await can_view_problem(user, problem):
        raise HTTPException(status_code=404, detail="Problem not found")
    
    category = next((c for c in CATEGORIES if c["id"] == problem["category_id"]), None)
    
    user_has_related = False
    user_has_saved = False
    user_is_following = False
    newly_awarded = []
    
    if user:
        relate = await db.relates.find_one({"problem_id": problem_id, "user_id": user["id"]})
        user_has_related = relate is not None
        user_has_saved = problem_id in user.get("saved_problems", [])
        user_is_following = problem_id in user.get("followed_problems", [])
        
        # GAMIFICATION: Track frikt opened (for explorer badges)
        # Only count if viewing someone else's post
        if problem["user_id"] != user["id"]:
            stats = await increment_user_stat(user["id"], "total_frikts_opened")
            newly_awarded = await check_and_award_badges(user["id"], user, stats, "explore")
    
    response = ProblemResponse(
        **problem,
        category_name=i18n.category_name(category),
        category_color=category["color"] if category else "#666",
        user_has_related=user_has_related,
        user_has_saved=user_has_saved,
        user_is_following=user_is_following
    )
    
    result = {**response.dict(), "newly_awarded_badges": newly_awarded}
    
    # For local frikts, include community info and membership status
    if problem.get("is_local") and problem.get("community_id"):
        community = await db.communities.find_one({"id": problem["community_id"]}, {"_id": 0, "name": 1, "id": 1, "owner_user_id": 1, "slug": 1, "read_mode": 1})
        result["community_name"] = community["name"] if community else None
        # For share links (frikt.com/<slug>); suggestion boxes are never shared
        result["community_slug"] = community.get("slug") if community and not is_owner_only(community) else None
        # Lets the app show "Remove from community" to the community's owner
        result["viewer_is_community_owner"] = bool(community) and is_community_owner(user, community)
        if result["viewer_is_community_owner"] and is_owner_only(community) and not problem.get("owner_seen_at"):
            # Suggestion box: the sender can see on the web that the owner read it
            await db.problems.update_one({"id": problem_id}, {"$set": {"owner_seen_at": datetime.utcnow()}})
        if user:
            membership = await db.community_members.find_one({"user_id": user["id"], "community_id": problem["community_id"]})
            result["viewer_is_community_member"] = membership is not None
        else:
            result["viewer_is_community_member"] = False
    
    return result

@api_router.get("/problems/{problem_id}/related")
async def get_related_problems(problem_id: str, limit: int = 5, user: dict = Depends(get_current_user)):
    """Get related problems in same category"""
    problem = await db.problems.find_one({"id": problem_id})
    if not problem or not await can_view_problem(user, problem):
        raise HTTPException(status_code=404, detail="Problem not found")
    limit = max(1, min(limit, 20))
    query = {
        "category_id": problem["category_id"],
        "id": {"$ne": problem_id},
        "is_hidden": False,
        "status": "active",
    }
    if problem.get("is_local") and problem.get("community_id"):
        community = await db.communities.find_one({"id": problem["community_id"]}, {"_id": 0})
        if is_owner_only(community) and not is_community_owner(user, community) and not (user and user.get("role") == "admin"):
            return []
        # Community frikts are only related to frikts of the same community
        query["community_id"] = problem["community_id"]
    else:
        query["is_local"] = {"$ne": True}
    related = await db.problems.find(query).sort("signal_score", -1).limit(limit).to_list(limit)
    
    results = []
    for p in related:
        category = next((c for c in CATEGORIES if c["id"] == p["category_id"]), None)
        results.append({
            "id": p["id"],
            "title": p["title"],
            "relates_count": p["relates_count"],
            "category_color": category["color"] if category else "#666",
        })
    
    return results

# ===================== RELATE ROUTES =====================

@api_router.post("/problems/{problem_id}/relate")
async def relate_to_problem(problem_id: str, user: dict = Depends(require_auth)):
    if user.get("is_guest"):
        check_person_limit(user["id"], "guest_relate", (30, 60), (300, 3600))
    problem = await db.problems.find_one({"id": problem_id})
    if not problem:
        raise HTTPException(status_code=404, detail="Problem not found")
    
    # Block check: prevent interaction between blocked users
    if problem["user_id"] and problem["user_id"] != "deleted_user":
        blocked_ids = await get_blocked_user_ids(user["id"])
        if problem["user_id"] in blocked_ids:
            raise HTTPException(status_code=403, detail="Cannot interact with this user")
    
    # Prevent self-relates
    if problem["user_id"] == user["id"]:
        raise HTTPException(status_code=400, detail="Cannot relate to your own post")
    
    # Private community / suggestion box frikts: only people who can see them can relate
    if not await can_view_problem(user, problem):
        raise HTTPException(status_code=403, detail="Only community members can relate to local frikts")
    
    # Check if already related
    existing = await db.relates.find_one({"problem_id": problem_id, "user_id": user["id"]})
    if existing:
        raise HTTPException(status_code=400, detail="Already related to this problem")
    
    return await record_relate(problem, user)


DUPLICATE_POST_WINDOW_DAYS = 30


def _normalize_post_text(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").strip().lower())


async def reject_duplicate_post(user_id: str, title: str):
    """Raise 409 if this user already posted the same text recently (any category/community)."""
    since = datetime.utcnow() - timedelta(days=DUPLICATE_POST_WINDOW_DAYS)
    normalized = _normalize_post_text(title)
    async for p in db.problems.find(
        {"user_id": user_id, "created_at": {"$gte": since}}, {"_id": 0, "title": 1}
    ):
        if _normalize_post_text(p.get("title", "")) == normalized:
            raise HTTPException(status_code=409, detail="You already posted this Frikt.")


async def record_relate(problem: dict, user: dict) -> dict:
    """Store a relate and run its side effects (counts, badges, author notification).
    Shared by the app and the web. Callers check permissions and duplicates first."""
    problem_id = problem["id"]
    # Check if problem owner is banned (don't send notifications to banned users)
    problem_owner = await db.users.find_one({"id": problem["user_id"]})
    owner_is_banned = problem_owner and problem_owner.get("status") in ["banned", "shadowbanned"]
    
    # Create relate
    relate = Relate(problem_id=problem_id, user_id=user["id"])
    await db.relates.insert_one(relate.dict())
    
    # Update problem count (atomically) and signal score
    await db.problems.update_one({"id": problem_id}, {"$inc": {"relates_count": 1}})
    fresh = await db.problems.find_one({"id": problem_id}, {"_id": 0})
    new_count = fresh.get("relates_count", 0)
    new_score = calculate_signal_score(fresh)
    await db.problems.update_one({"id": problem_id}, {"$set": {"signal_score": new_score}})
    
    # GAMIFICATION: Update stats for the relater (guests don't collect badges)
    relater_badges = []
    if not user.get("is_guest"):
        relater_stats = await increment_user_stat(user["id"], "total_relates_given")
        relater_badges = await check_and_award_badges(user["id"], user, relater_stats, "relate")
    
    # GAMIFICATION: Update stats for the post author (receiving the relate)
    post_author_id = problem["user_id"]
    await increment_user_stat(post_author_id, "total_relates_received")
    
    # Check if this post now has the most relates for the author
    author_stats = await get_or_create_user_stats(post_author_id)
    current_max = author_stats.get("max_relates_on_single_post", 0)
    if new_count > current_max:
        await update_user_stats(post_author_id, {"max_relates_on_single_post": new_count})
        author_stats["max_relates_on_single_post"] = new_count
    
    # Check badges for the post author (impact + viral badges)
    post_author = await db.users.find_one({"id": post_author_id})
    if post_author:
        author_badges = await check_and_award_badges(post_author_id, post_author, author_stats, "impact")
        author_viral_badges = await check_and_award_badges(post_author_id, post_author, author_stats, "viral")
        
        # Store pending badges for author to see on next app open
        all_author_badges = author_badges + author_viral_badges
        if all_author_badges:
            for badge in all_author_badges:
                await db.pending_badge_notifications.insert_one({
                    "user_id": post_author_id,
                    "badge": badge,
                    "created_at": datetime.utcnow()
                })
    
    # Create notification for problem owner (if not self and not banned)
    # Also skip if actor (current user) is shadowbanned — they should be invisible
    actor_is_shadowbanned = user.get("status") == "shadowbanned"
    if problem["user_id"] != user["id"] and not owner_is_banned and not actor_is_shadowbanned:
        # Check global push toggle first
        settings = await db.notification_settings.find_one({"user_id": problem["user_id"]})
        global_push_enabled = not settings or settings.get("push_notifications", True)
        relates_enabled = not settings or settings.get("new_relates", True)
        
        if global_push_enabled and relates_enabled:
            # Use notification batching
            should_send_immediate = await add_to_notification_batch(
                recipient_user_id=problem["user_id"],
                batch_type="relate_batch",
                target_id=problem_id,
                target_title=problem.get("title", "your Frikt"),
                actor_user_id=user["id"],
                actor_user_name=public_name(user)
            )
            
            if should_send_immediate:
                # First relate - send immediate notification (in the owner's language)
                lang = await user_language(problem["user_id"])
                notification = Notification(
                    user_id=problem["user_id"],
                    type="new_relate",
                    problem_id=problem_id,
                    message=i18n.t("notif.relate.message", lang, name=public_name(user))
                )
                await db.notifications.insert_one(notification.dict())
                
                await send_notification_to_user(
                    problem["user_id"],
                    i18n.t("notif.relate.title", lang),
                    i18n.t("notif.relate.body", lang, name=public_name(user), title=problem['title'][:50]),
                    {"type": "new_relate", "problemId": problem_id}
                )
            # If not immediate, the batch processor will send later
    
    return {
        "relates_count": new_count,
        "signal_score": new_score,
        "newly_awarded_badges": relater_badges
    }

@api_router.delete("/problems/{problem_id}/relate")
async def unrelate_to_problem(problem_id: str, user: dict = Depends(require_auth)):
    return await remove_relate(problem_id, user)


async def remove_relate(problem_id: str, user: dict) -> dict:
    """Remove a user's relate and update the counts. Shared by the app and the web."""
    result = await db.relates.delete_one({"problem_id": problem_id, "user_id": user["id"]})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Not related to this problem")
    
    problem = await db.problems.find_one({"id": problem_id})
    if problem:
        new_count = max(0, problem["relates_count"] - 1)
        problem["relates_count"] = new_count
        new_score = calculate_signal_score(problem)
        
        await db.problems.update_one(
            {"id": problem_id},
            {"$set": {"relates_count": new_count, "signal_score": new_score}}
        )
        return {"relates_count": new_count, "signal_score": new_score}
    
    return {"relates_count": 0}

# ===================== SAVE/FOLLOW ROUTES =====================

@api_router.post("/problems/{problem_id}/save")
async def save_problem(problem_id: str, user: dict = Depends(require_auth)):
    await db.users.update_one(
        {"id": user["id"]},
        {"$addToSet": {"saved_problems": problem_id}}
    )
    return {"saved": True}

@api_router.delete("/problems/{problem_id}/save")
async def unsave_problem(problem_id: str, user: dict = Depends(require_auth)):
    await db.users.update_one(
        {"id": user["id"]},
        {"$pull": {"saved_problems": problem_id}}
    )
    return {"saved": False}

@api_router.post("/problems/{problem_id}/follow")
async def follow_problem(problem_id: str, user: dict = Depends(require_auth)):
    await db.users.update_one(
        {"id": user["id"]},
        {"$addToSet": {"followed_problems": problem_id}}
    )
    return {"following": True}

@api_router.delete("/problems/{problem_id}/follow")
async def unfollow_problem(problem_id: str, user: dict = Depends(require_auth)):
    await db.users.update_one(
        {"id": user["id"]},
        {"$pull": {"followed_problems": problem_id}}
    )
    return {"following": False}

@api_router.post("/categories/{category_id}/follow")
async def follow_category(category_id: str, user: dict = Depends(require_auth)):
    await db.users.update_one(
        {"id": user["id"]},
        {"$addToSet": {"followed_categories": category_id}}
    )
    return {"following": True}

@api_router.delete("/categories/{category_id}/follow")
async def unfollow_category(category_id: str, user: dict = Depends(require_auth)):
    await db.users.update_one(
        {"id": user["id"]},
        {"$pull": {"followed_categories": category_id}}
    )
    return {"following": False}

# ===================== COMMENTS ROUTES =====================

@api_router.post("/comments")
async def create_comment(comment_data: CommentCreate, user: dict = Depends(require_auth)):
    if user.get("is_guest"):
        check_person_limit(user["id"], "guest_comment", (10, 60), (60, 3600))
    comment_data.content = comment_data.content.strip()
    if len(comment_data.content) < 2:
        raise HTTPException(status_code=400, detail="Write at least 2 characters")
    # Profanity check
    check_profanity(comment_data.content)
    
    problem = await db.problems.find_one({"id": comment_data.problem_id})
    if not problem or not await can_view_problem(user, problem):
        raise HTTPException(status_code=404, detail="Problem not found")
    
    # Block check: prevent commenting on blocked user's post
    if problem.get("user_id") and problem["user_id"] != "deleted_user":
        blocked_ids = await get_blocked_user_ids(user["id"])
        if problem["user_id"] in blocked_ids:
            raise HTTPException(status_code=403, detail="Cannot interact with this user")
    
    # Handle reply threading
    parent_comment_id = comment_data.parent_comment_id
    reply_to_user_id = comment_data.reply_to_user_id
    reply_to_user_name = None
    
    if parent_comment_id:
        # Validate parent comment exists
        parent_comment = await db.comments.find_one({"id": parent_comment_id})
        if not parent_comment:
            raise HTTPException(status_code=400, detail="Parent comment not found")
        # Block replies only to admin-hidden comments; allow replies under soft-deleted (removed) comments
        if parent_comment.get("status") == "hidden":
            raise HTTPException(status_code=400, detail="This comment is no longer available")
        if parent_comment["problem_id"] != comment_data.problem_id:
            raise HTTPException(status_code=400, detail="Parent comment belongs to a different Frikt")
        
        # FLATTEN: If parent is itself a reply, redirect to the top-level comment
        if parent_comment.get("parent_comment_id"):
            parent_comment_id = parent_comment["parent_comment_id"]
            # Re-validate the root parent: only block if admin-hidden
            root_comment = await db.comments.find_one({"id": parent_comment_id})
            if root_comment and root_comment.get("status") == "hidden":
                raise HTTPException(status_code=400, detail="This comment is no longer available")
    
    # Get reply_to_user_name if replying
    if reply_to_user_id:
        reply_to_user = await db.users.find_one({"id": reply_to_user_id}, {"name": 1, "displayName": 1})
        if reply_to_user:
            reply_to_user_name = reply_to_user.get("displayName") or reply_to_user.get("name")
    
    comment = Comment(
        problem_id=comment_data.problem_id,
        user_id=user["id"],
        user_name=user.get("displayName") or user["name"],
        content=comment_data.content,
        parent_comment_id=parent_comment_id,
        reply_to_user_id=reply_to_user_id,
        reply_to_user_name=reply_to_user_name
    )
    
    await db.comments.insert_one(comment.dict())
    
    # Update problem stats (replies count toward comments_count)
    comments_count = problem["comments_count"] + 1
    
    # Check if user is a unique commenter (replies also count for uniqueness)
    existing_comment = await db.comments.find_one({
        "problem_id": comment_data.problem_id,
        "user_id": user["id"],
        "id": {"$ne": comment.id}
    })
    unique_commenters = problem["unique_commenters"]
    if not existing_comment:
        unique_commenters += 1
    
    problem["comments_count"] = comments_count
    problem["unique_commenters"] = unique_commenters
    new_score = calculate_signal_score(problem)
    
    await db.problems.update_one(
        {"id": comment_data.problem_id},
        {"$set": {
            "comments_count": comments_count,
            "unique_commenters": unique_commenters,
            "signal_score": new_score
        }}
    )
    
    # GAMIFICATION: Update stats and check badges (same for replies)
    stats = await increment_user_stat(user["id"], "total_comments")
    newly_awarded = await check_and_award_badges(user["id"], user, stats, "comment")
    
    # Check if problem owner is banned
    problem_owner = await db.users.find_one({"id": problem["user_id"]})
    owner_is_banned = problem_owner and problem_owner.get("status") in ["banned", "shadowbanned"]
    
    # Check if actor (commenter) is shadowbanned — they should be invisible to others
    actor_is_shadowbanned = user.get("status") == "shadowbanned"
    
    # Create notification for problem owner (with batching)
    if problem["user_id"] != user["id"] and not owner_is_banned and not actor_is_shadowbanned:
        settings = await db.notification_settings.find_one({"user_id": problem["user_id"]})
        global_push_enabled = not settings or settings.get("push_notifications", True)
        comments_enabled = not settings or settings.get("new_comments", True)
        
        if global_push_enabled and comments_enabled:
            # Use notification batching for comments (3 min window)
            should_send_immediate = await add_to_notification_batch(
                recipient_user_id=problem["user_id"],
                batch_type="comment_batch",
                target_id=comment_data.problem_id,
                target_title=problem.get("title", "your Frikt"),
                actor_user_id=user["id"],
                actor_user_name=public_name(user)
            )
            
            if should_send_immediate:
                # First comment - send immediate notification (in the owner's language)
                lang = await user_language(problem["user_id"])
                notification = Notification(
                    user_id=problem["user_id"],
                    type="new_comment",
                    problem_id=comment_data.problem_id,
                    message=i18n.t("notif.comment.message", lang, name=public_name(user))
                )
                await db.notifications.insert_one(notification.dict())
                
                await send_notification_to_user(
                    problem["user_id"],
                    i18n.t("notif.comment.title", lang),
                    i18n.t("notif.comment.body", lang, name=public_name(user), text=comment_data.content[:50]),
                    {"type": "new_comment", "problemId": comment_data.problem_id}
                )
            # If not immediate, the batch processor will send later
    
    # Notify followers - optimized with projections and batch query
    # Skip entirely if actor is shadowbanned — they should be invisible
    if not actor_is_shadowbanned:
        followers = await db.users.find(
            {"followed_problems": comment_data.problem_id},
            {"id": 1}
        ).to_list(100)
        
        # Get all follower IDs to exclude current user and problem owner
        follower_ids = set(
            f["id"] for f in followers
            if f["id"] != user["id"] and f["id"] != problem["user_id"]
        )

        # NEW: Also notify everyone who has previously commented on this Frikt
        # (excluding the current commenter and the problem owner — they're already handled).
        # This gives engaged users notifications even if they didn't explicitly follow.
        prev_commenter_ids = await db.comments.distinct(
            "user_id",
            {
                "problem_id": comment_data.problem_id,
                "status": "active",
                "user_id": {"$nin": [user["id"], problem["user_id"]]},
            }
        )
        for cid in prev_commenter_ids:
            if cid:
                follower_ids.add(cid)

        follower_ids = list(follower_ids)
    else:
        follower_ids = []
    
    if follower_ids:
        # Batch query notification settings to avoid N+1
        follower_settings_list = await db.notification_settings.find(
            {"user_id": {"$in": follower_ids}},
            {"user_id": 1, "new_comments": 1, "push_notifications": 1}
        ).to_list(100)
        follower_settings_map = {s["user_id"]: s for s in follower_settings_list}
        
        for follower_id in follower_ids:
            follower_settings = follower_settings_map.get(follower_id)
            global_push = not follower_settings or follower_settings.get("push_notifications", True)
            comments_on = not follower_settings or follower_settings.get("new_comments", True)
            
            if global_push and comments_on:
                # Also use batching for followers
                should_send = await add_to_notification_batch(
                    recipient_user_id=follower_id,
                    batch_type="comment_batch",
                    target_id=comment_data.problem_id,
                    target_title=problem.get("title", "a followed Frikt"),
                    actor_user_id=user["id"],
                    actor_user_name=public_name(user)
                )
                
                if should_send:
                    lang = await user_language(follower_id)
                    notification = Notification(
                        user_id=follower_id,
                        type="new_comment",
                        problem_id=comment_data.problem_id,
                        message=i18n.t("notif.comment_followed.message", lang)
                    )
                    await db.notifications.insert_one(notification.dict())
                    
                    await send_notification_to_user(
                        follower_id,
                        i18n.t("notif.comment_followed.title", lang),
                        i18n.t("notif.comment.body", lang, name=public_name(user), text=comment_data.content[:50]),
                        {"type": "new_comment", "problemId": comment_data.problem_id}
                    )
    
    # NEW: Notify the person whose Reply button was tapped (comment_reply notification)
    # Skip if actor is shadowbanned
    if reply_to_user_id and reply_to_user_id != user["id"] and reply_to_user_id != problem["user_id"] and not actor_is_shadowbanned:
        # Check if target user has comment_replies notifications enabled
        reply_target_settings = await db.notification_settings.find_one({"user_id": reply_to_user_id})
        reply_target_push_enabled = not reply_target_settings or reply_target_settings.get("push_notifications", True)
        reply_target_replies_enabled = not reply_target_settings or reply_target_settings.get("comment_replies", True)
        
        if reply_target_push_enabled and reply_target_replies_enabled:
            # Use batching for replies too
            should_send_reply_notif = await add_to_notification_batch(
                recipient_user_id=reply_to_user_id,
                batch_type="comment_batch",
                target_id=comment_data.problem_id,
                target_title=f"your comment",
                actor_user_id=user["id"],
                actor_user_name=public_name(user)
            )
            
            if should_send_reply_notif:
                lang = await user_language(reply_to_user_id)
                reply_notification = Notification(
                    user_id=reply_to_user_id,
                    type="comment_reply",
                    problem_id=comment_data.problem_id,
                    message=i18n.t("notif.reply.message", lang, name=public_name(user))
                )
                await db.notifications.insert_one(reply_notification.dict())
                
                await send_notification_to_user(
                    reply_to_user_id,
                    i18n.t("notif.reply.title", lang),
                    i18n.t("notif.comment.body", lang, name=public_name(user), text=comment_data.content[:50]),
                    {"type": "comment_reply", "problemId": comment_data.problem_id}
                )
    
    response = CommentResponse(**comment.dict())
    return {**response.dict(), "newly_awarded_badges": newly_awarded}

@api_router.get("/problems/{problem_id}/comments")
async def get_comments(problem_id: str, user: dict = Depends(get_current_user)):
    problem = await db.problems.find_one({"id": problem_id}, {"_id": 0})
    if problem and not await can_view_problem(user, problem):
        raise HTTPException(status_code=404, detail="Problem not found")
    query = {"problem_id": problem_id}
    
    # Filter out blocked users' comments
    if user:
        blocked_ids = await get_blocked_user_ids(user["id"])
        if blocked_ids:
            query["user_id"] = {"$nin": blocked_ids}
    
    # Filter out shadowbanned users' comments (except the user's own)
    shadowbanned_ids = await get_shadowbanned_user_ids()
    if shadowbanned_ids:
        visible_shadowbanned = [uid for uid in shadowbanned_ids if not user or uid != user["id"]]
        if visible_shadowbanned:
            if "$nin" in query.get("user_id", {}):
                query["user_id"]["$nin"] = list(set(query["user_id"]["$nin"] + visible_shadowbanned))
            else:
                query["user_id"] = {"$nin": visible_shadowbanned}
    
    # Get all comments for this problem
    all_comments = await db.comments.find(query).to_list(500)
    
    # Check if this is a local frikt (for community member tagging)
    problem = await db.problems.find_one({"id": problem_id}, {"is_local": 1, "community_id": 1})
    is_local_frikt = problem and problem.get("is_local") and problem.get("community_id")
    community_member_ids = set()
    if is_local_frikt:
        members = await db.community_members.find({"community_id": problem["community_id"]}, {"user_id": 1}).to_list(500)
        community_member_ids = {m["user_id"] for m in members}
    
    # Get user's helpful marks
    user_helpfuls = set()
    if user:
        helpfuls = await db.helpfuls.find({"user_id": user["id"]}, {"comment_id": 1}).to_list(1000)
        user_helpfuls = {h["comment_id"] for h in helpfuls}
    
    # Fetch fresh usernames from user records
    user_ids = list(set(c["user_id"] for c in all_comments))
    users = await db.users.find({"id": {"$in": user_ids}}, {"id": 1, "name": 1, "displayName": 1}).to_list(len(user_ids))
    user_map = {u["id"]: u.get("displayName") or u.get("name", "Unknown") for u in users}
    
    # Build comment map for threading
    comment_map = {}
    top_level_comments = []
    replies_by_parent = {}
    
    for c in all_comments:
        # For soft-deleted comments, preserve "[deleted]" user_name
        if c.get("status") == "removed":
            fresh_username = "[deleted]"
        else:
            fresh_username = user_map.get(c["user_id"], c.get("user_name", "Unknown"))
        comment_data = {
            **c,
            "user_name": fresh_username,
            "user_marked_helpful": c["id"] in user_helpfuls,
            "is_community_member": c["user_id"] in community_member_ids if is_local_frikt else True,
            "replies": [],
            "reply_count": 0
        }
        comment_data.pop("_id", None)
        comment_map[c["id"]] = comment_data
        
        parent_id = c.get("parent_comment_id")
        if parent_id:
            # This is a reply
            if parent_id not in replies_by_parent:
                replies_by_parent[parent_id] = []
            replies_by_parent[parent_id].append(comment_data)
        else:
            # Top-level comment
            top_level_comments.append(comment_data)
    
    # Attach replies to their parent comments
    for parent_id, replies in replies_by_parent.items():
        if parent_id in comment_map:
            # Sort replies by created_at (oldest first for chronological order)
            replies.sort(key=lambda x: x["created_at"])
            comment_map[parent_id]["replies"] = replies
            comment_map[parent_id]["reply_count"] = len(replies)
    
    # Sort top-level comments by helpful_count (descending)
    top_level_comments.sort(key=lambda x: x["helpful_count"], reverse=True)
    
    return top_level_comments

@api_router.post("/comments/{comment_id}/helpful")
async def mark_helpful(comment_id: str, user: dict = Depends(require_auth)):
    comment = await db.comments.find_one({"id": comment_id})
    if not comment:
        raise HTTPException(status_code=404, detail="Comment not found")
    
    existing = await db.helpfuls.find_one({"comment_id": comment_id, "user_id": user["id"]})
    if existing:
        raise HTTPException(status_code=400, detail="Already marked as helpful")
    
    helpful = Helpful(comment_id=comment_id, user_id=user["id"])
    await db.helpfuls.insert_one(helpful.dict())
    
    new_count = comment["helpful_count"] + 1
    await db.comments.update_one({"id": comment_id}, {"$set": {"helpful_count": new_count}})
    
    return {"helpful_count": new_count}

@api_router.delete("/comments/{comment_id}/helpful")
async def unmark_helpful(comment_id: str, user: dict = Depends(require_auth)):
    result = await db.helpfuls.delete_one({"comment_id": comment_id, "user_id": user["id"]})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Not marked as helpful")
    
    comment = await db.comments.find_one({"id": comment_id})
    if comment:
        new_count = max(0, comment["helpful_count"] - 1)
        await db.comments.update_one({"id": comment_id}, {"$set": {"helpful_count": new_count}})
        return {"helpful_count": new_count}
    
    return {"helpful_count": 0}

# ===================== COMMENT EDIT/DELETE =====================

class CommentEditRequest(BaseModel):
    content: str

@api_router.put("/comments/{comment_id}")
async def edit_comment(comment_id: str, request: CommentEditRequest, user: dict = Depends(require_auth)):
    """Edit a comment. Only the comment author can edit."""
    # Profanity check
    check_profanity(request.content)
    
    comment = await db.comments.find_one({"id": comment_id})
    if not comment:
        raise HTTPException(status_code=404, detail="Comment not found")
    
    # Only comment author can edit
    if comment["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="You can only edit your own comments")
    
    if len(request.content.strip()) < 2:
        raise HTTPException(status_code=400, detail="Write at least 2 characters")
    
    await db.comments.update_one(
        {"id": comment_id},
        {"$set": {
            "content": request.content.strip(),
            "edited_at": datetime.utcnow()
        }}
    )
    
    updated_comment = await db.comments.find_one({"id": comment_id}, {"_id": 0})
    return updated_comment

@api_router.delete("/comments/{comment_id}")
async def delete_comment(comment_id: str, user: dict = Depends(require_auth)):
    """Delete a comment. Only the comment author can delete.
    If the comment has replies, soft-delete by setting content to [deleted].
    If deleting a reply, also update parent's reply_count.
    """
    comment = await db.comments.find_one({"id": comment_id})
    if not comment:
        raise HTTPException(status_code=404, detail="Comment not found")
    
    problem_id = comment["problem_id"]
    # The author can delete their comment; a community owner can remove any comment in
    # their community (and admins anywhere)
    if comment["user_id"] != user["id"]:
        allowed = user.get("role") == "admin"
        if not allowed:
            parent_problem = await db.problems.find_one({"id": problem_id}, {"_id": 0, "community_id": 1, "is_local": 1})
            if parent_problem and parent_problem.get("is_local") and parent_problem.get("community_id"):
                comm = await db.communities.find_one({"id": parent_problem["community_id"]}, {"_id": 0, "owner_user_id": 1})
                allowed = bool(comm) and is_community_owner(user, comm)
        if not allowed:
            raise HTTPException(status_code=403, detail="You can only delete your own comments")
        logger.info(f"Comment {comment_id} removed by {user['id']} (moderation)")

    parent_comment_id = comment.get("parent_comment_id")
    
    # Check if this comment has replies
    has_replies = await db.comments.count_documents({"parent_comment_id": comment_id}) > 0
    
    if has_replies:
        # SOFT DELETE: Replace content with [deleted], keep structure for replies
        await db.comments.update_one(
            {"id": comment_id},
            {"$set": {
                "content": "[deleted]",
                "user_name": "[deleted]",
                "status": "removed"
            }}
        )
        # Note: Don't decrement comment count since the "slot" still exists
        return {"success": True, "message": "Comment removed", "soft_deleted": True}
    else:
        # HARD DELETE: Actually remove the comment
        await db.comments.delete_one({"id": comment_id})
        
        # Update problem's comment count
        problem = await db.problems.find_one({"id": problem_id})
        if problem:
            new_count = max(0, problem["comments_count"] - 1)
            await db.problems.update_one(
                {"id": problem_id},
                {"$set": {"comments_count": new_count}}
            )
        
        # Decrement user's comment count in gamification stats (but don't revoke badges)
        await db.user_stats.update_one(
            {"user_id": comment["user_id"]},
            {"$inc": {"total_comments": -1}}
        )
        
        # Also delete any helpfuls on this comment
        await db.helpfuls.delete_many({"comment_id": comment_id})
        
        return {"success": True, "message": "Comment deleted", "soft_deleted": False}

# ===================== NOTIFICATIONS ROUTES =====================

@api_router.get("/notifications")
async def get_notifications(user: dict = Depends(require_auth), limit: int = 50):
    notifications = await db.notifications.find(
        {"user_id": user["id"]}, {"_id": 0}
    ).sort("created_at", -1).limit(limit).to_list(limit)
    
    unread_count = await db.notifications.count_documents({"user_id": user["id"], "is_read": False})
    
    return {"notifications": notifications, "unread_count": unread_count}

@api_router.post("/notifications/read")
async def mark_notifications_read(user: dict = Depends(require_auth)):
    await db.notifications.update_many(
        {"user_id": user["id"], "is_read": False},
        {"$set": {"is_read": True}}
    )
    return {"success": True}

@api_router.post("/notifications/{notification_id}/read")
async def mark_notification_read(notification_id: str, user: dict = Depends(require_auth)):
    await db.notifications.update_one(
        {"id": notification_id, "user_id": user["id"]},
        {"$set": {"is_read": True}}
    )
    return {"success": True}

# ===================== MISSION OF THE DAY =====================

MISSION_IDS = {m.id for m in MISSIONS}


def parse_local_date(value: Optional[str]) -> date_type:
    """The person's local date (YYYY-MM-DD, sent by the app) so the theme changes at their
    midnight. Falls back to UTC; anything more than a day away from UTC is ignored."""
    today_utc = datetime.utcnow().date()
    try:
        d = datetime.strptime((value or "").strip(), "%Y-%m-%d").date()
        if abs((d - today_utc).days) <= 1:
            return d
    except ValueError:
        pass
    return today_utc


def mission_for(d: date_type) -> MissionOfDay:
    return MISSIONS[d.toordinal() % len(MISSIONS)]


@api_router.get("/mission")
async def get_mission_of_day(date: Optional[str] = None):
    """Today's theme. It changes every day at the person's own midnight (pass their local
    date). posted_today is the real number of frikts posted from this theme that day."""
    d = parse_local_date(date)
    mission = mission_for(d)
    day = d.isoformat()
    posted = await db.problems.count_documents(
        {"mission_id": mission.id, "mission_date": day, "status": "active", "is_hidden": {"$ne": True}})
    theme, prompt = i18n.mission_text(mission.id, mission.theme, mission.prompt)
    return {**mission.dict(), "theme": theme, "prompt": prompt, "id": mission.id, "date": day, "posted_today": posted}

# ===================== USER STATS =====================

@api_router.get("/users/search")
async def search_users(
    q: str = "",
    limit: int = 20,
    skip: int = 0,
    user: dict = Depends(get_current_user)
):
    """Search users by display name"""
    if not q or len(q.strip()) < 2:
        return []
    
    search_term = q.strip().lower()
    
    # Search by normalized display name or email prefix
    query = {
        "$or": [
            {"normalizedDisplayName": {"$regex": safe_regex(search_term), "$options": "i"}},
            # Registration names are private: only match them for users without a nickname
            {"name": {"$regex": safe_regex(search_term), "$options": "i"},
             "$or": [{"displayName": None}, {"displayName": ""}, {"displayName": {"$exists": False}}]},
        ],
        "status": "active",
        "is_guest": {"$ne": True},
    }
    
    # Filter out blocked users
    if user:
        blocked_ids = await get_blocked_user_ids(user["id"])
        if blocked_ids:
            query["id"] = {"$nin": blocked_ids}
    
    users = await db.users.find(query).skip(skip).limit(limit).to_list(limit)
    
    results = []
    for u in users:
        posts_count = await db.problems.count_documents({"user_id": u["id"], "is_hidden": False})
        results.append({
            "id": u["id"],
            "displayName": u.get("displayName") or u.get("name"),
            "avatarUrl": u.get("avatarUrl"),
            "bio": u.get("bio"),
            "posts_count": posts_count,
        })
    
    return results

# --- User "me" routes (must be before {user_id} routes to avoid conflict) ---

@api_router.get("/users/me/saved")
async def get_saved_problems(user: dict = Depends(require_auth)):
    saved_ids = user.get("saved_problems", [])
    if not saved_ids:
        return []
    
    problems = await db.problems.find({"id": {"$in": saved_ids}}).to_list(100)
    
    results = []
    for p in problems:
        category = next((c for c in CATEGORIES if c["id"] == p["category_id"]), None)
        results.append(ProblemResponse(
            **p,
            category_name=i18n.category_name(category),
            category_color=category["color"] if category else "#666",
            user_has_saved=True
        ))
    
    return results

@api_router.get("/users/me/posts")
async def get_my_posts(user: dict = Depends(require_auth)):
    problems = await db.problems.find({"user_id": user["id"]}).sort("created_at", -1).to_list(100)
    
    results = []
    for p in problems:
        category = next((c for c in CATEGORIES if c["id"] == p["category_id"]), None)
        results.append(ProblemResponse(
            **p,
            category_name=i18n.category_name(category),
            category_color=category["color"] if category else "#666"
        ))
    
    return results

# --- User public profile routes ---

@api_router.get("/users/{user_id}/profile")
async def get_user_profile(user_id: str):
    """Get public user profile"""
    user = await db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    posts_count = await db.problems.count_documents({"user_id": user_id, "is_hidden": False})
    comments_count = await db.comments.count_documents({"user_id": user_id})
    relates_count = await db.relates.count_documents({"user_id": user_id})
    
    # Get community info for the user
    membership = await db.community_members.find_one({"user_id": user_id}, {"_id": 0})
    community_name = None
    if membership:
        community = await db.communities.find_one({"id": membership["community_id"]}, {"_id": 0, "name": 1})
        community_name = community["name"] if community else None
    
    return {
        "id": user["id"],
        "displayName": user.get("displayName") or user.get("name"),
        "avatarUrl": user.get("avatarUrl"),
        "bio": user.get("bio"),
        "created_at": user.get("created_at"),
        "posts_count": posts_count,
        "comments_count": comments_count,
        "relates_count": relates_count,
        "community_name": community_name,
    }

@api_router.get("/users/{user_id}/posts")
async def get_user_posts(
    user_id: str, 
    sort: str = "newest",  # "newest" or "top"
    limit: int = 50,
    skip: int = 0,
    viewer: dict = Depends(get_current_user)
):
    """Get a user's public posts"""
    user = await db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    query = {"user_id": user_id, "is_hidden": False, "status": "active"}
    if not (viewer and viewer["id"] == user_id):
        restricted_ids = await get_restricted_community_ids(viewer)
        if restricted_ids:
            query["community_id"] = {"$nin": restricted_ids}
    
    if sort == "top":
        sort_order = [("signal_score", -1), ("created_at", -1)]
    else:
        sort_order = [("created_at", -1)]
    
    problems = await db.problems.find(query).sort(sort_order).skip(skip).limit(limit).to_list(limit)
    
    results = []
    for p in problems:
        category = next((c for c in CATEGORIES if c["id"] == p["category_id"]), None)
        results.append({
            "id": p["id"],
            "title": p["title"],
            "category_id": p.get("category_id"),
            "category_name": i18n.category_name(category),
            "category_color": category["color"] if category else "#666",
            "relates_count": p.get("relates_count", 0),
            "comments_count": p.get("comments_count", 0),
            "created_at": p.get("created_at"),
            "signal_score": p.get("signal_score", 0),
            "is_local": p.get("is_local", False),
        })
    
    return results

# ===================== GAMIFICATION ROUTES =====================

@api_router.get("/users/me/badges")
async def get_my_badges(user: dict = Depends(require_auth)):
    """Get current user's badge status"""
    return await get_user_badges_status(user["id"], user)

@api_router.get("/users/{user_id}/badges")
async def get_user_badges(user_id: str):
    """Get another user's badge status (public view)"""
    user = await db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return await get_user_badges_status(user_id, user)

@api_router.get("/users/me/gamification-stats")
async def get_my_gamification_stats(user: dict = Depends(require_auth)):
    """Get detailed gamification stats for current user"""
    stats = await get_or_create_user_stats(user["id"])
    return stats

@api_router.post("/users/me/visit")
async def track_visit(user: dict = Depends(require_auth)):
    """Track app visit for streak calculation"""
    updated_stats, is_qualifying = await update_visit_streak(user["id"])
    newly_awarded = []
    
    if is_qualifying:
        newly_awarded = await check_and_award_badges(user["id"], user, updated_stats, "visit")
    
    # Also check for pending badge notifications from other users' actions
    pending_badges = await db.pending_badge_notifications.find(
        {"user_id": user["id"]},
        {"_id": 0}
    ).to_list(50)
    
    # Delete pending notifications after retrieval
    if pending_badges:
        await db.pending_badge_notifications.delete_many({"user_id": user["id"]})
        for pb in pending_badges:
            if pb.get("badge"):
                newly_awarded.append(pb["badge"])
    
    # Check special badges (OG Member, Early Frikter) on visit
    special_badges = await check_and_award_badges(user["id"], user, updated_stats, "special")
    newly_awarded.extend(special_badges)
    
    return {
        "stats": updated_stats,
        "is_qualifying_visit": is_qualifying,
        "newly_awarded_badges": newly_awarded
    }

@api_router.post("/users/{user_id}/follow")
async def follow_user(user_id: str, user: dict = Depends(require_auth)):
    """Follow another user"""
    if user_id == user["id"]:
        raise HTTPException(status_code=400, detail="Cannot follow yourself")
    
    target_user = await db.users.find_one({"id": user_id})
    if not target_user:
        raise HTTPException(status_code=404, detail="User not found")
    
    # Block check: prevent following blocked users
    blocked_ids = await get_blocked_user_ids(user["id"])
    if user_id in blocked_ids:
        raise HTTPException(status_code=403, detail="Cannot interact with this user")
    
    # Check if already following (using a user_follows collection)
    existing = await db.user_follows.find_one({
        "follower_id": user["id"],
        "following_id": user_id
    })
    
    if existing:
        raise HTTPException(status_code=400, detail="Already following this user")
    
    # Create follow relationship
    await db.user_follows.insert_one({
        "id": str(uuid.uuid4()),
        "follower_id": user["id"],
        "following_id": user_id,
        "created_at": datetime.utcnow()
    })
    
    # GAMIFICATION: Update stats and check badges
    stats = await increment_user_stat(user["id"], "users_followed")
    newly_awarded = await check_and_award_badges(user["id"], user, stats, "follow")
    
    # Send notification to the user being followed (if not banned and actor not shadowbanned)
    target_is_banned = target_user.get("status") in ["banned", "shadowbanned"]
    actor_is_shadowbanned = user.get("status") == "shadowbanned"
    if not target_is_banned and not actor_is_shadowbanned:
        # Create in-app notification
        notification = Notification(
            user_id=user_id,
            type="new_follower",
            problem_id="",  # No problem associated
            message=f"{public_name(user)} started following you"
        )
        await db.notifications.insert_one(notification.dict())
        
        # Check settings and send push
        settings = await db.notification_settings.find_one({"user_id": user_id})
        global_push = not settings or settings.get("push_notifications", True)
        follows_enabled = not settings or settings.get("follows", True)
        if global_push and follows_enabled:
            lang = await user_language(user_id)
            await send_notification_to_user(
                user_id,
                i18n.t("notif.follower.title", lang),
                i18n.t("notif.follower.body", lang, name=public_name(user)),
                {"type": "new_follower", "userId": user["id"]}
            )
    
    return {"following": True, "newly_awarded_badges": newly_awarded}

@api_router.delete("/users/{user_id}/follow")
async def unfollow_user(user_id: str, user: dict = Depends(require_auth)):
    """Unfollow a user"""
    result = await db.user_follows.delete_one({
        "follower_id": user["id"],
        "following_id": user_id
    })
    
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Not following this user")
    
    return {"following": False}

@api_router.get("/users/{user_id}/is-following")
async def check_if_following(user_id: str, user: dict = Depends(require_auth)):
    """Check if current user is following another user"""
    existing = await db.user_follows.find_one({
        "follower_id": user["id"],
        "following_id": user_id
    })
    return {"is_following": existing is not None}

@api_router.get("/badges/definitions")
async def get_badge_definitions():
    """Get all badge definitions for frontend"""
    definitions = []
    for badge_id, badge_info in BADGES.items():
        definitions.append({
            "badge_id": badge_id,
            "name": badge_texts(badge_id, badge_info)[0],
            "icon": badge_info["icon"],
            "category": badge_info["category"],
            "threshold": badge_info.get("threshold"),
            "hidden": badge_info.get("hidden", False),
            "requirement": get_badge_requirement(badge_id)
        })
    return {"badges": definitions}

@api_router.get("/users/{user_id}/stats")
async def get_user_stats_endpoint(user_id: str):
    user = await db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    posts_count = await db.problems.count_documents({"user_id": user_id})
    comments_count = await db.comments.count_documents({"user_id": user_id})
    relates_count = await db.relates.count_documents({"user_id": user_id})
    
    # FIX 14: Get streak_days from user_stats collection (not embedded in user doc)
    stats = await get_or_create_user_stats(user_id)
    return {
        "posts_count": posts_count,
        "comments_count": comments_count,
        "relates_count": relates_count,
        "streak_days": stats.get("current_visit_streak", 0) if stats else 0,
    }

@api_router.put("/users/me/profile")
async def update_profile(profile: ProfileUpdate, user: dict = Depends(require_auth)):
    """Update user profile"""
    import re
    
    update_data = {}
    
    # Handle onboarding_completed flag (can be set independently)
    if profile.onboarding_completed is not None:
        update_data["onboarding_completed"] = profile.onboarding_completed

    # Interface language: the app, push notifications and emails follow it
    if profile.language is not None:
        update_data["language"] = profile.language
    
    # Handle displayName update (with validation)
    if profile.displayName is not None:
        display_name = profile.displayName.strip()
        if len(display_name) < 2 or len(display_name) > 20:
            raise HTTPException(status_code=400, detail="Name must be 2-20 characters")
        
        if not re.search(r'[a-zA-Z0-9]', display_name):
            raise HTTPException(status_code=400, detail="Name must contain at least one letter or number")
        
        # Profanity check on display name
        check_profanity(display_name)
        
        normalized_name = display_name.lower().strip()
        
        existing_user = await db.users.find_one({
            "normalizedDisplayName": normalized_name,
            "id": {"$ne": user["id"]}
        })
        if existing_user:
            raise HTTPException(status_code=409, detail="Name already taken")
        
        update_data["displayName"] = display_name
        update_data["normalizedDisplayName"] = normalized_name
    
    # Handle other profile fields
    if profile.bio is not None:
        bio_clean = profile.bio.strip()[:80]
        if bio_clean:
            check_profanity(bio_clean)
        update_data["bio"] = bio_clean
    if profile.city is not None:
        update_data["city"] = profile.city.strip()[:50]
    if profile.showCity is not None:
        update_data["showCity"] = profile.showCity
    if profile.avatarUrl is not None:
        # Only accept images we host (uploaded via /users/me/avatar*), the user's current
        # avatar, or an empty value to remove it. Arbitrary URLs would bypass moderation.
        new_avatar = profile.avatarUrl.strip()
        if (
            new_avatar
            and new_avatar != user.get("avatarUrl")
            and not new_avatar.startswith("https://res.cloudinary.com/")
        ):
            raise HTTPException(status_code=400, detail="Invalid avatar URL. Please upload a photo instead.")
        update_data["avatarUrl"] = profile.avatarUrl
    
    await db.users.update_one(
        {"id": user["id"]},
        {"$set": update_data}
    )
    
    # Propagate displayName/avatar changes to denormalized collections
    if "displayName" in update_data or "avatarUrl" in update_data:
        new_display_name = update_data.get("displayName", user.get("displayName") or user["name"])
        propagation_set = {"user_name": new_display_name}
        if "avatarUrl" in update_data:
            propagation_set["user_avatar_url"] = update_data["avatarUrl"]
    
        await db.problems.update_many(
            {"user_id": user["id"]},
            {"$set": propagation_set}
        )
        comment_propagation = {"user_name": new_display_name}
        if "avatarUrl" in update_data:
            comment_propagation["user_avatar_url"] = update_data["avatarUrl"]
        await db.comments.update_many(
            {"user_id": user["id"]},
            {"$set": comment_propagation}
        )
        await db.comments.update_many(
            {"reply_to_user_id": user["id"]},
            {"$set": {"reply_to_user_name": new_display_name}}
        )
        await db.feedback.update_many(
            {"user_id": user["id"]},
            {"$set": {"user_name": new_display_name}}
        )
    
    # Return updated user
    updated_user = await db.users.find_one({"id": user["id"]})
    return UserResponse(
        id=updated_user["id"],
        email=updated_user["email"],
        name=updated_user["name"],
        displayName=updated_user.get("displayName"),
        generated_name=updated_user.get("generated_name"),
        avatarUrl=updated_user.get("avatarUrl"),
        bio=updated_user.get("bio"),
        city=updated_user.get("city"),
        showCity=updated_user.get("showCity", False),
        created_at=updated_user["created_at"],
        role=updated_user.get("role", "user"),
        status=updated_user.get("status", "active"),
        onboarding_completed=updated_user.get("onboarding_completed", False),
        followed_categories=updated_user.get("followed_categories", []),
        is_guest=bool(updated_user.get("is_guest")),
        language=updated_user.get("language"),
    )

@api_router.post("/users/me/avatar")
async def upload_avatar(file: UploadFile = FastAPIFile(...), user: dict = Depends(require_auth)):
    """Upload avatar image to Cloudinary"""
    if not file.content_type or not file.content_type.startswith('image/'):
        raise HTTPException(status_code=400, detail="File must be an image")
    
    content = await file.read()
    
    if len(content) > 2 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File too large (max 2MB)")
    
    try:
        result = cloudinary.uploader.upload(
            content,
            folder="frikt/avatars",
            public_id=user["id"],
            overwrite=True,
            resource_type="image",
            transformation=[
                {"width": 400, "height": 400, "crop": "fill", "gravity": "face", "quality": "auto", "fetch_format": "auto"}
            ],
            eager=[
                {"width": 400, "height": 400, "crop": "fill", "gravity": "face", "quality": "auto", "fetch_format": "auto"}
            ]
        )
        avatar_url = result.get("eager", [{}])[0].get("secure_url") or result["secure_url"]
    except Exception as e:
        logger.error(f"Cloudinary upload error: {e}")
        raise HTTPException(status_code=500, detail="Failed to upload image")
    
    await db.users.update_one(
        {"id": user["id"]},
        {"$set": {"avatarUrl": avatar_url}}
    )
    
    await db.problems.update_many(
        {"user_id": user["id"]},
        {"$set": {"user_avatar_url": avatar_url}}
    )
    await db.comments.update_many(
        {"user_id": user["id"]},
        {"$set": {"user_avatar_url": avatar_url}}
    )
    
    return {"url": avatar_url, "message": "Avatar uploaded successfully"}

class AvatarBase64Upload(BaseModel):
    image: str
    mimeType: str = "image/jpeg"

@api_router.post("/users/me/avatar-base64")
async def upload_avatar_base64(data: AvatarBase64Upload, user: dict = Depends(require_auth)):
    """Upload avatar image as base64 to Cloudinary"""
    import base64
    
    try:
        image_data = base64.b64decode(data.image)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid base64 image")
    
    if len(image_data) > 2 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File too large (max 2MB)")
    
    try:
        data_uri = f"data:{data.mimeType};base64,{data.image}"
        result = cloudinary.uploader.upload(
            data_uri,
            folder="frikt/avatars",
            public_id=user["id"],
            overwrite=True,
            resource_type="image",
            transformation=[
                {"width": 400, "height": 400, "crop": "fill", "gravity": "face", "quality": "auto", "fetch_format": "auto"}
            ],
            eager=[
                {"width": 400, "height": 400, "crop": "fill", "gravity": "face", "quality": "auto", "fetch_format": "auto"}
            ]
        )
        avatar_url = result.get("eager", [{}])[0].get("secure_url") or result["secure_url"]
    except Exception as e:
        logger.error(f"Cloudinary upload error: {e}")
        raise HTTPException(status_code=500, detail="Failed to upload image")
    
    await db.users.update_one(
        {"id": user["id"]},
        {"$set": {"avatarUrl": avatar_url}}
    )
    
    await db.problems.update_many(
        {"user_id": user["id"]},
        {"$set": {"user_avatar_url": avatar_url}}
    )
    await db.comments.update_many(
        {"user_id": user["id"]},
        {"$set": {"user_avatar_url": avatar_url}}
    )
    
    return {"url": avatar_url, "message": "Avatar uploaded successfully"}

# ===================== DELETE ACCOUNT =====================

@api_router.delete("/users/me")
async def delete_account(user: dict = Depends(require_auth)):
    """Delete user account while preserving community content"""
    user_id = user["id"]
    
    logger.info(f"Deleting account for user: {user_id}")
    
    # 1. Anonymize user's problems (don't hard-delete)
    await db.problems.update_many(
        {"user_id": user_id},
        {"$set": {"user_name": "[deleted user]", "user_avatar_url": None, "user_id": "deleted_user"}}
    )
    
    # 2. Anonymize user's comments
    # For comments WITH replies (soft-delete style)
    user_comments = await db.comments.find({"user_id": user_id}).to_list(5000)
    for comment in user_comments:
        has_replies = await db.comments.count_documents({"parent_comment_id": comment["id"]})
        if has_replies > 0:
            # Soft delete: preserve structure, anonymize content
            await db.comments.update_one(
                {"id": comment["id"]},
                {"$set": {"status": "removed", "content": "[deleted]", "user_name": "[deleted]", "user_id": "deleted_user"}}
            )
        else:
            # No replies: anonymize but keep content for context
            await db.comments.update_one(
                {"id": comment["id"]},
                {"$set": {"user_name": "[deleted user]", "user_id": "deleted_user"}}
            )
    
    # 3. Update reply_to references pointing to this user
    await db.comments.update_many(
        {"reply_to_user_id": user_id},
        {"$set": {"reply_to_user_name": "[deleted user]", "reply_to_user_id": "deleted_user"}}
    )
    
    # 4. Clean up community data
    await db.community_members.delete_many({"user_id": user_id})
    await db.community_join_requests.delete_many({"user_id": user_id})
    await db.community_requests.delete_many({"email": user.get("email", "")})
    
    # 5. Remove user_id from other users' saved_problems and followed_problems
    # Get all problem IDs that were authored by this user
    user_problem_ids = [p["id"] for p in await db.problems.find({"user_id": "deleted_user"}, {"id": 1}).to_list(5000)]
    if user_problem_ids:
        # Pull deleted user's problem IDs from other users' saved/followed arrays
        await db.users.update_many(
            {"saved_problems": {"$in": user_problem_ids}},
            {"$pull": {"saved_problems": {"$in": user_problem_ids}}}
        )
        await db.users.update_many(
            {"followed_problems": {"$in": user_problem_ids}},
            {"$pull": {"followed_problems": {"$in": user_problem_ids}}}
        )
    
    # 6. Recalculate relates_count and comments_count on affected problems
    affected_problem_ids = list(set(
        [c["problem_id"] for c in user_comments]
    ))
    for pid in affected_problem_ids:
        relates_count = await db.relates.count_documents({"problem_id": pid})
        comments_count = await db.comments.count_documents({"problem_id": pid, "status": {"$ne": "removed"}})
        unique_commenters = len(set([
            c["user_id"] async for c in db.comments.find({"problem_id": pid, "status": {"$ne": "removed"}}, {"user_id": 1})
        ]))
        await db.problems.update_one(
            {"id": pid},
            {"$set": {"relates_count": relates_count, "comments_count": comments_count, "unique_commenters": unique_commenters}}
        )
    
    # 7. Delete user's relates
    await db.relates.delete_many({"user_id": user_id})
    
    # Recalculate relates_count on problems the user had related to
    related_problems = await db.relates.find({"user_id": user_id}).to_list(5000)
    # (Already deleted above, but let's recalculate for problems where the user's relate was removed)
    
    # 8. Delete user's helpfuls
    await db.helpfuls.delete_many({"user_id": user_id})
    
    # 9. Delete auth and notification data
    await db.notifications.delete_many({"user_id": user_id})
    await db.push_tokens.delete_many({"user_id": user_id})
    await db.notification_settings.delete_many({"user_id": user_id})
    await db.password_reset_tokens.delete_many({"user_id": user_id})
    await db.pending_badge_notifications.delete_many({"user_id": user_id})
    await db.pending_notification_batches.delete_many({"recipient_user_id": user_id})
    await db.user_stats.delete_many({"user_id": user_id})
    await db.user_achievements.delete_many({"user_id": user_id})
    await db.feedback.delete_many({"user_id": user_id})
    
    # 10. Clean up blocked users (both directions)
    await db.blocked_users.delete_many({"blocker_user_id": user_id})
    await db.blocked_users.delete_many({"blocked_user_id": user_id})
    
    # 11. Clean up follows
    await db.user_follows.delete_many({"follower_id": user_id})
    await db.user_follows.delete_many({"following_id": user_id})
    
    # 12. Clean up reports
    await db.reports.delete_many({"reporter_id": user_id})
    
    # 13. Finally, delete the user document
    result = await db.users.delete_one({"id": user_id})
    
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="User not found")
    
    logger.info(f"Successfully deleted account for user: {user_id} (content preserved)")
    
    return {"success": True, "message": "Account deleted successfully"}

# ===================== CHANGE PASSWORD =====================

@api_router.post("/users/me/change-password")
async def change_password(request: ChangePasswordRequest, user: dict = Depends(require_auth)):
    """Change user password"""
    # Verify current password
    db_user = await db.users.find_one({"id": user["id"]})
    if not db_user:
        raise HTTPException(status_code=404, detail="User not found")
    
    if not db_user.get("password_hash"):
        raise HTTPException(status_code=400, detail="Your account uses Apple or Google sign-in, so it has no password to change.")
    if not verify_password(request.current_password, db_user["password_hash"]):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    
    # Validate new password
    if len(request.new_password) < 6:
        raise HTTPException(status_code=400, detail="New password must be at least 6 characters")
    
    # Hash and save new password
    new_hash = hash_password(request.new_password)
    await db.users.update_one(
        {"id": user["id"]},
        {"$set": {"password_hash": new_hash}}
    )
    
    return {"success": True, "message": "Password changed successfully"}

# ===================== BLOCKED USERS =====================

@api_router.get("/users/me/blocked")
async def get_blocked_users(user: dict = Depends(require_auth)):
    """Get list of users blocked by current user"""
    blocked = await db.blocked_users.find(
        {"blocker_user_id": user["id"]}
    ).sort("created_at", -1).to_list(100)
    
    # Enrich with user info
    results = []
    for b in blocked:
        blocked_user = await db.users.find_one({"id": b["blocked_user_id"]})
        results.append({
            "id": b["id"],
            "blocked_user_id": b["blocked_user_id"],
            "blocked_user_name": blocked_user.get("displayName") or blocked_user.get("name") if blocked_user else "Unknown",
            "blocked_user_avatar": blocked_user.get("avatarUrl") if blocked_user else None,
            "created_at": b["created_at"].isoformat() if isinstance(b["created_at"], datetime) else b["created_at"],
        })
    
    return results

@api_router.post("/users/{user_id}/block")
async def block_user(user_id: str, user: dict = Depends(require_auth)):
    """Block another user"""
    if user_id == user["id"]:
        raise HTTPException(status_code=400, detail="Cannot block yourself")
    
    # Check if target user exists
    target_user = await db.users.find_one({"id": user_id})
    if not target_user:
        raise HTTPException(status_code=404, detail="User not found")
    
    # Check if already blocked
    existing = await db.blocked_users.find_one({
        "blocker_user_id": user["id"],
        "blocked_user_id": user_id
    })
    if existing:
        return {"success": True, "message": "User already blocked"}
    
    # Create block record
    block_record = BlockedUser(
        blocker_user_id=user["id"],
        blocked_user_id=user_id
    )
    await db.blocked_users.insert_one(block_record.dict())
    
    return {"success": True, "message": "User blocked"}

@api_router.delete("/users/{user_id}/block")
async def unblock_user(user_id: str, user: dict = Depends(require_auth)):
    """Unblock a user"""
    result = await db.blocked_users.delete_one({
        "blocker_user_id": user["id"],
        "blocked_user_id": user_id
    })
    
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Block not found")
    
    return {"success": True, "message": "User unblocked"}

# Helper function to get blocked user IDs for filtering
async def get_blocked_user_ids(user_id: str) -> List[str]:
    """Get list of user IDs that the given user has blocked or is blocked by"""
    # Users I blocked
    blocked_by_me = await db.blocked_users.find(
        {"blocker_user_id": user_id}
    ).to_list(1000)
    
    # Users who blocked me (mutual invisibility)
    blocked_me = await db.blocked_users.find(
        {"blocked_user_id": user_id}
    ).to_list(1000)
    
    blocked_ids = set()
    for b in blocked_by_me:
        blocked_ids.add(b["blocked_user_id"])
    for b in blocked_me:
        blocked_ids.add(b["blocker_user_id"])
    
    return list(blocked_ids)

# Helper function to get shadowbanned user IDs with 60s cache
_shadowban_cache = {"ids": [], "expires": 0}

async def get_shadowbanned_user_ids() -> List[str]:
    """Get list of shadowbanned user IDs, cached for 60 seconds"""
    import time
    now = time.time()
    if now < _shadowban_cache["expires"]:
        return _shadowban_cache["ids"]
    
    shadowbanned = await db.users.find(
        {"status": "shadowbanned"},
        {"id": 1}
    ).to_list(5000)
    ids = [u["id"] for u in shadowbanned]
    _shadowban_cache["ids"] = ids
    _shadowban_cache["expires"] = now + 60
    return ids

def invalidate_shadowban_cache():
    """Call this when admin changes a user's status"""
    _shadowban_cache["expires"] = 0

# ===================== REPORT =====================

@api_router.post("/problems/{problem_id}/report")
async def report_problem(problem_id: str, user: dict = Depends(require_auth)):
    problem = await db.problems.find_one({"id": problem_id})
    if not problem:
        raise HTTPException(status_code=404, detail="Problem not found")
    
    new_count = problem.get("reports_count", 0) + 1
    is_hidden = new_count >= 3
    status = "hidden" if is_hidden else problem.get("status", "active")
    
    await db.problems.update_one(
        {"id": problem_id},
        {"$set": {"reports_count": new_count, "is_hidden": is_hidden, "status": status}}
    )
    
    return {"reported": True, "is_hidden": is_hidden}

# Enhanced Report endpoint with reason
class ReportRequest(BaseModel):
    reason: str = "spam"
    details: Optional[str] = None

@api_router.post("/report/problem/{problem_id}")
async def create_problem_report(problem_id: str, report_data: ReportRequest, user: dict = Depends(require_auth)):
    problem = await db.problems.find_one({"id": problem_id})
    if not problem:
        raise HTTPException(status_code=404, detail="Problem not found")
    
    if report_data.reason not in REPORT_REASONS:
        raise HTTPException(status_code=400, detail="Invalid report reason")
    
    # Check if user already reported this
    existing = await db.reports.find_one({
        "reporter_id": user["id"],
        "target_type": "problem",
        "target_id": problem_id
    })
    if existing:
        raise HTTPException(status_code=400, detail="You already reported this")
    
    # Create report
    report = Report(
        reporter_id=user["id"],
        reporter_name=user["name"],
        target_type="problem",
        target_id=problem_id,
        reason=report_data.reason,
        details=report_data.details
    )
    await db.reports.insert_one(report.dict())
    
    # Update problem report count
    new_count = problem.get("reports_count", 0) + 1
    is_hidden = new_count >= 3
    status = "hidden" if is_hidden else problem.get("status", "active")
    
    await db.problems.update_one(
        {"id": problem_id},
        {"$set": {"reports_count": new_count, "is_hidden": is_hidden, "status": status}}
    )
    
    # Fire-and-forget admin alert (push + email)
    asyncio.create_task(notify_admins_of_report(
        target_type="problem",
        target_id=problem_id,
        reporter_name=user["name"],
        reason=report_data.reason
    ))
    
    return {"reported": True, "is_hidden": is_hidden, "report_count": new_count}

@api_router.post("/report/comment/{comment_id}")
async def create_comment_report(comment_id: str, report_data: ReportRequest, user: dict = Depends(require_auth)):
    comment = await db.comments.find_one({"id": comment_id})
    if not comment:
        raise HTTPException(status_code=404, detail="Comment not found")
    
    if report_data.reason not in REPORT_REASONS:
        raise HTTPException(status_code=400, detail="Invalid report reason")
    
    # Check if user already reported this
    existing = await db.reports.find_one({
        "reporter_id": user["id"],
        "target_type": "comment",
        "target_id": comment_id
    })
    if existing:
        raise HTTPException(status_code=400, detail="You already reported this")
    
    # Create report
    report = Report(
        reporter_id=user["id"],
        reporter_name=user["name"],
        target_type="comment",
        target_id=comment_id,
        reason=report_data.reason,
        details=report_data.details
    )
    await db.reports.insert_one(report.dict())
    
    # Update comment report count
    new_count = comment.get("reports_count", 0) + 1
    is_hidden = new_count >= 3
    status = "hidden" if is_hidden else comment.get("status", "active")
    
    await db.comments.update_one(
        {"id": comment_id},
        {"$set": {"reports_count": new_count, "status": status}}
    )
    
    # Fire-and-forget admin alert (push + email)
    asyncio.create_task(notify_admins_of_report(
        target_type="comment",
        target_id=comment_id,
        reporter_name=user["name"],
        reason=report_data.reason
    ))
    
    return {"reported": True, "is_hidden": is_hidden, "report_count": new_count}

@api_router.post("/report/user/{user_id}")
async def create_user_report(user_id: str, report_data: ReportRequest, user: dict = Depends(require_auth)):
    """Report a user"""
    target_user = await db.users.find_one({"id": user_id})
    if not target_user:
        raise HTTPException(status_code=404, detail="User not found")
    
    if user_id == user["id"]:
        raise HTTPException(status_code=400, detail="Cannot report yourself")
    
    if report_data.reason not in REPORT_REASONS:
        raise HTTPException(status_code=400, detail="Invalid report reason")
    
    # Check if user already reported this user
    existing = await db.reports.find_one({
        "reporter_id": user["id"],
        "target_type": "user",
        "target_id": user_id
    })
    if existing:
        raise HTTPException(status_code=400, detail="You already reported this user")
    
    # Create report
    report = Report(
        reporter_id=user["id"],
        reporter_name=user["name"],
        target_type="user",
        target_id=user_id,
        reason=report_data.reason,
        details=report_data.details
    )
    await db.reports.insert_one(report.dict())
    
    # Fire-and-forget admin alert (push + email)
    asyncio.create_task(notify_admins_of_report(
        target_type="user",
        target_id=user_id,
        reporter_name=user["name"],
        reason=report_data.reason
    ))
    
    return {"reported": True, "message": "Report submitted"}

# ===================== ADMIN ROUTES =====================

# --- Admin: Moderation ---

@api_router.get("/admin/reports/pending-count")
async def get_pending_reports_count(admin: dict = Depends(require_admin)):
    """Lightweight count of pending reports for admin badge"""
    count = await db.reports.count_documents({"status": "pending"})
    return {"count": count}

@api_router.get("/admin/activity")
async def get_admin_activity(admin: dict = Depends(require_admin)):
    """Real-time feed of recent app activity (last 100 actions).
    Aggregates from users (signups), problems (posts), comments, and relates.
    """
    LIMIT = 100
    activities: List[dict] = []

    # 1) Recent signups
    seen_signups = set()
    for sort_field in ("created_at", "registered_at"):  # accounts that were guests first sign up later than they were created
        users_cursor = db.users.find(
            {"status": {"$nin": ["deleted", "merged"]}, "is_guest": {"$ne": True}, sort_field: {"$exists": True}},
            {"_id": 0, "id": 1, "name": 1, "displayName": 1, "created_at": 1, "registered_at": 1}
        ).sort(sort_field, -1).limit(LIMIT)
        async for u in users_cursor:
            ts = u.get("registered_at") or u.get("created_at")
            if not ts or u.get("id") in seen_signups:
                continue
            seen_signups.add(u.get("id"))
            activities.append({
                "type": "user_joined",
                "user_id": u.get("id"),
                "username": u.get("displayName") or u.get("name", "Unknown"),
                "target_id": None,
                "target_title": None,
                "created_at": ts,
            })

    # 2) Recent problems
    problems_cursor = db.problems.find(
        {"status": "active"},
        {"_id": 0, "id": 1, "user_id": 1, "title": 1, "created_at": 1}
    ).sort("created_at", -1).limit(LIMIT)
    problem_user_ids = set()
    pending_problems = []
    async for p in problems_cursor:
        problem_user_ids.add(p.get("user_id"))
        pending_problems.append(p)

    # 3) Recent comments
    comments_cursor = db.comments.find(
        {"status": "active"},
        {"_id": 0, "id": 1, "user_id": 1, "problem_id": 1, "content": 1, "created_at": 1}
    ).sort("created_at", -1).limit(LIMIT)
    pending_comments = []
    comment_user_ids = set()
    comment_problem_ids = set()
    async for c in comments_cursor:
        comment_user_ids.add(c.get("user_id"))
        comment_problem_ids.add(c.get("problem_id"))
        pending_comments.append(c)

    # 4) Recent relates
    relates_cursor = db.relates.find(
        {},
        {"_id": 0, "user_id": 1, "problem_id": 1, "created_at": 1}
    ).sort("created_at", -1).limit(LIMIT)
    pending_relates = []
    relate_user_ids = set()
    relate_problem_ids = set()
    async for r in relates_cursor:
        relate_user_ids.add(r.get("user_id"))
        relate_problem_ids.add(r.get("problem_id"))
        pending_relates.append(r)

    # Bulk fetch user names for problems/comments/relates
    all_user_ids = problem_user_ids | comment_user_ids | relate_user_ids
    user_name_map: Dict[str, str] = {}
    if all_user_ids:
        users_lookup = db.users.find(
            {"id": {"$in": list(all_user_ids)}},
            {"_id": 0, "id": 1, "name": 1, "displayName": 1, "is_guest": 1}
        )
        async for u in users_lookup:
            label = u.get("displayName") or u.get("name", "Unknown")
            user_name_map[u["id"]] = f"{label} (guest)" if u.get("is_guest") else label

    # Bulk fetch problem titles for comments/relates
    all_problem_ids = comment_problem_ids | relate_problem_ids
    problem_title_map: Dict[str, str] = {}
    if all_problem_ids:
        problems_lookup = db.problems.find(
            {"id": {"$in": list(all_problem_ids)}},
            {"_id": 0, "id": 1, "title": 1}
        )
        async for p in problems_lookup:
            problem_title_map[p["id"]] = p.get("title", "")

    # Build problem activity entries
    for p in pending_problems:
        ts = p.get("created_at")
        if not ts:
            continue
        activities.append({
            "type": "problem_posted",
            "user_id": p.get("user_id"),
            "username": user_name_map.get(p.get("user_id"), "Unknown"),
            "target_id": p.get("id"),
            "target_title": p.get("title", ""),
            "created_at": ts,
        })

    # Build comment activity entries
    for c in pending_comments:
        ts = c.get("created_at")
        if not ts:
            continue
        activities.append({
            "type": "comment_posted",
            "user_id": c.get("user_id"),
            "username": user_name_map.get(c.get("user_id"), "Unknown"),
            "target_id": c.get("problem_id"),
            "target_title": problem_title_map.get(c.get("problem_id"), ""),
            "created_at": ts,
        })

    # Build relate activity entries
    for r in pending_relates:
        ts = r.get("created_at")
        if not ts:
            continue
        activities.append({
            "type": "relate_added",
            "user_id": r.get("user_id"),
            "username": user_name_map.get(r.get("user_id"), "Unknown"),
            "target_id": r.get("problem_id"),
            "target_title": problem_title_map.get(r.get("problem_id"), ""),
            "created_at": ts,
        })

    # Sort by created_at desc and keep top 100
    activities.sort(key=lambda a: a["created_at"], reverse=True)
    activities = activities[:LIMIT]

    # Serialize datetimes
    for a in activities:
        if isinstance(a["created_at"], datetime):
            a["created_at"] = a["created_at"].isoformat()

    return {"activities": activities}

@api_router.get("/admin/reports")
async def get_reports(
    status: str = "pending",
    target_type: Optional[str] = None,
    limit: int = 50,
    skip: int = 0,
    admin: dict = Depends(require_admin)
):
    """Get list of reports for moderation"""
    query = {}
    if status:
        query["status"] = status
    if target_type:
        query["target_type"] = target_type
    
    reports = await db.reports.find(query, {"_id": 0}).sort("created_at", -1).skip(skip).limit(limit).to_list(limit)
    total = await db.reports.count_documents(query)
    
    # Batch fetch target data to avoid N+1 queries
    problem_ids = [r["target_id"] for r in reports if r["target_type"] == "problem"]
    comment_ids = [r["target_id"] for r in reports if r["target_type"] == "comment"]
    user_ids = [r["target_id"] for r in reports if r["target_type"] == "user"]
    
    problems_map = {}
    if problem_ids:
        problems = await db.problems.find(
            {"id": {"$in": problem_ids}}, 
            {"_id": 0, "id": 1, "title": 1, "status": 1, "user_name": 1}
        ).to_list(len(problem_ids))
        problems_map = {p["id"]: p for p in problems}
    
    comments_map = {}
    if comment_ids:
        comments = await db.comments.find(
            {"id": {"$in": comment_ids}}, 
            {"_id": 0, "id": 1, "content": 1, "status": 1, "user_name": 1}
        ).to_list(len(comment_ids))
        comments_map = {c["id"]: c for c in comments}
    
    users_map = {}
    if user_ids:
        users = await db.users.find(
            {"id": {"$in": user_ids}},
            {"_id": 0, "id": 1, "displayName": 1, "name": 1, "email": 1}
        ).to_list(len(user_ids))
        users_map = {u["id"]: u for u in users}
    
    # Enrich reports with target data
    for report in reports:
        if report["target_type"] == "problem":
            report["target_data"] = problems_map.get(report["target_id"])
        elif report["target_type"] == "comment":
            report["target_data"] = comments_map.get(report["target_id"])
        elif report["target_type"] == "user":
            report["target_data"] = users_map.get(report["target_id"])
        
        # Convert datetime to ISO string for JSON serialization
        if "created_at" in report and hasattr(report["created_at"], "isoformat"):
            report["created_at"] = report["created_at"].isoformat()
    
    return {"reports": reports, "total": total}

@api_router.get("/admin/reported-problems")
async def get_reported_problems(limit: int = 50, skip: int = 0, admin: dict = Depends(require_admin)):
    """Get problems sorted by report count"""
    problems = await db.problems.find({"reports_count": {"$gt": 0}}).sort("reports_count", -1).skip(skip).limit(limit).to_list(limit)
    return problems

@api_router.get("/admin/reported-comments")
async def get_reported_comments(limit: int = 50, skip: int = 0, admin: dict = Depends(require_admin)):
    """Get comments sorted by report count"""
    comments = await db.comments.find({"reports_count": {"$gt": 0}}).sort("reports_count", -1).skip(skip).limit(limit).to_list(limit)
    return comments

@api_router.post("/admin/reports/{report_id}/dismiss")
async def dismiss_report(report_id: str, admin: dict = Depends(require_admin)):
    """Dismiss a report (idempotent)"""
    result = await db.reports.update_one(
        {"id": report_id},
        {"$set": {"status": "dismissed"}}
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Report not found")
    
    await log_admin_action(admin, "dismiss_report", "report", report_id)
    return {"success": True}

@api_router.post("/admin/reports/{report_id}/reviewed")
async def mark_report_reviewed(report_id: str, admin: dict = Depends(require_admin)):
    """Mark a report as reviewed (idempotent)"""
    result = await db.reports.update_one(
        {"id": report_id},
        {"$set": {"status": "reviewed"}}
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Report not found")
    
    await log_admin_action(admin, "review_report", "report", report_id)
    return {"success": True}

# --- Admin: Problem Management ---

@api_router.post("/admin/problems/{problem_id}/hide")
async def hide_problem(problem_id: str, admin: dict = Depends(require_admin)):
    """Hide a problem (soft delete)"""
    problem = await db.problems.find_one({"id": problem_id})
    if not problem:
        raise HTTPException(status_code=404, detail="Problem not found")
    
    await db.problems.update_one(
        {"id": problem_id},
        {"$set": {"status": "hidden", "is_hidden": True}}
    )
    
    await log_admin_action(admin, "hide_problem", "problem", problem_id, {"title": problem["title"]})
    return {"success": True, "status": "hidden"}

@api_router.post("/admin/problems/{problem_id}/unhide")
async def unhide_problem(problem_id: str, admin: dict = Depends(require_admin)):
    """Unhide a problem"""
    problem = await db.problems.find_one({"id": problem_id})
    if not problem:
        raise HTTPException(status_code=404, detail="Problem not found")
    
    await db.problems.update_one(
        {"id": problem_id},
        {"$set": {"status": "active", "is_hidden": False}}
    )
    
    await log_admin_action(admin, "unhide_problem", "problem", problem_id, {"title": problem["title"]})
    return {"success": True, "status": "active"}

@api_router.delete("/admin/problems/{problem_id}")
async def delete_problem(problem_id: str, admin: dict = Depends(require_admin)):
    """Permanently delete a problem"""
    problem = await db.problems.find_one({"id": problem_id})
    if not problem:
        raise HTTPException(status_code=404, detail="Problem not found")
    
    # Delete related data
    await db.comments.delete_many({"problem_id": problem_id})
    await db.relates.delete_many({"problem_id": problem_id})
    await db.reports.delete_many({"target_type": "problem", "target_id": problem_id})
    await db.problems.delete_one({"id": problem_id})
    
    await log_admin_action(admin, "delete_problem", "problem", problem_id, {"title": problem["title"]})
    
    # Notify the frikt creator
    if problem.get("user_id") and problem["user_id"] != admin["id"]:
        lang = await user_language(problem["user_id"])
        notification = {
            "id": str(uuid.uuid4()),
            "user_id": problem["user_id"],
            "type": "content_removed",
            "title": i18n.t("notif.removed.title", lang),
            "message": i18n.t("notif.removed.message", lang, title=problem["title"][:50]),
            "data": {},
            "is_read": False,
            "created_at": datetime.utcnow(),
        }
        await db.notifications.insert_one(notification)
        await send_notification_to_user(
            problem["user_id"],
            i18n.t("notif.removed.title", lang),
            i18n.t("notif.removed.body", lang, title=problem["title"][:50])
        )
    
    return {"success": True, "deleted": True}

@api_router.post("/admin/problems/{problem_id}/pin")
async def pin_problem(problem_id: str, admin: dict = Depends(require_admin)):
    """Pin a problem (featured)"""
    problem = await db.problems.find_one({"id": problem_id})
    if not problem:
        raise HTTPException(status_code=404, detail="Problem not found")
    
    await db.problems.update_one({"id": problem_id}, {"$set": {"is_pinned": True}})
    
    await log_admin_action(admin, "pin_problem", "problem", problem_id, {"title": problem["title"]})
    return {"success": True, "is_pinned": True}

@api_router.post("/admin/problems/{problem_id}/unpin")
async def unpin_problem(problem_id: str, admin: dict = Depends(require_admin)):
    """Unpin a problem"""
    problem = await db.problems.find_one({"id": problem_id})
    if not problem:
        raise HTTPException(status_code=404, detail="Problem not found")
    
    await db.problems.update_one({"id": problem_id}, {"$set": {"is_pinned": False}})
    
    await log_admin_action(admin, "unpin_problem", "problem", problem_id, {"title": problem["title"]})
    return {"success": True, "is_pinned": False}

@api_router.post("/admin/problems/{problem_id}/needs-context")
async def mark_needs_context(problem_id: str, admin: dict = Depends(require_admin)):
    """Mark a problem as needing more context"""
    problem = await db.problems.find_one({"id": problem_id})
    if not problem:
        raise HTTPException(status_code=404, detail="Problem not found")
    
    await db.problems.update_one({"id": problem_id}, {"$set": {"needs_context": True}})
    
    # Notify the author
    lang = await user_language(problem["user_id"])
    notification = Notification(
        user_id=problem["user_id"],
        type="needs_context",
        problem_id=problem_id,
        message=i18n.t("notif.needs_context.message", lang)
    )
    await db.notifications.insert_one(notification.dict())
    # Also send a push so the user knows immediately
    try:
        await send_notification_to_user(
            problem["user_id"],
            i18n.t("notif.needs_context.title", lang),
            i18n.t("notif.needs_context.body", lang),
            {"type": "needs_context", "problemId": problem_id}
        )
    except Exception as e:
        logger.error(f"needs_context push failed: {e}")
    
    await log_admin_action(admin, "mark_needs_context", "problem", problem_id, {"title": problem["title"]})
    return {"success": True, "needs_context": True}

@api_router.post("/admin/problems/{problem_id}/clear-needs-context")
async def clear_needs_context(problem_id: str, admin: dict = Depends(require_admin)):
    """Clear needs context flag"""
    problem = await db.problems.find_one({"id": problem_id})
    if not problem:
        raise HTTPException(status_code=404, detail="Problem not found")
    
    await db.problems.update_one({"id": problem_id}, {"$set": {"needs_context": False}})
    
    await log_admin_action(admin, "clear_needs_context", "problem", problem_id)
    return {"success": True, "needs_context": False}

# ===================== BROADCAST NOTIFICATIONS =====================

class BroadcastNotificationRequest(BaseModel):
    title: str
    body: str
    # Only people using this language (the text is written in one language); empty: everyone
    language: Optional[Language] = None

@api_router.post("/admin/broadcast-notification")
async def broadcast_notification(request: BroadcastNotificationRequest, admin: dict = Depends(require_admin)):
    """Send a push notification to all users with notifications enabled"""
    
    # Validate input
    if len(request.title) > 50:
        raise HTTPException(status_code=400, detail="Title must be 50 characters or less")
    if len(request.body) > 150:
        raise HTTPException(status_code=400, detail="Body must be 150 characters or less")
    if not request.title.strip() or not request.body.strip():
        raise HTTPException(status_code=400, detail="Title and body are required")
    
    # Rate limit: max 3 broadcasts per day
    today = datetime.utcnow().strftime("%Y-%m-%d")
    today_start = datetime.strptime(today, "%Y-%m-%d")
    today_end = today_start + timedelta(days=1)
    
    broadcasts_today = await db.broadcast_logs.count_documents({
        "sent_at": {"$gte": today_start, "$lt": today_end}
    })
    
    if broadcasts_today >= 3:
        raise HTTPException(
            status_code=429, 
            detail=f"Rate limit exceeded. Max 3 broadcasts per day. You have sent {broadcasts_today} today."
        )
    
    # Get all users with notifications enabled
    # First get users who have NOT disabled notifications (default is enabled)
    users_with_disabled = await db.notification_settings.find(
        {"push_notifications": False},
        {"user_id": 1}
    ).to_list(10000)
    disabled_user_ids = {u["user_id"] for u in users_with_disabled}
    
    # Get all active push tokens for users who haven't disabled notifications
    all_tokens = await db.push_tokens.find(
        {"is_active": True},
        {"token": 1, "user_id": 1}
    ).to_list(50000)
    
    # Filter out tokens for users who disabled notifications
    active_tokens = [t for t in all_tokens if t["user_id"] not in disabled_user_ids]

    if request.language:
        # Only people whose language matches (accounts from before languages count as English)
        in_language = {u["id"] async for u in db.users.find(
            {"id": {"$in": list({t["user_id"] for t in active_tokens})}, **community_language_clause(request.language)},
            {"_id": 0, "id": 1})}
        active_tokens = [t for t in active_tokens if t["user_id"] in in_language]
    
    if not active_tokens:
        raise HTTPException(status_code=400, detail="No users with push notifications enabled")
    
    # Send notifications in batches
    tokens_list = [t["token"] for t in active_tokens]
    recipient_count = len(set(t["user_id"] for t in active_tokens))  # Unique users
    recipient_user_ids = list(set(t["user_id"] for t in active_tokens))
    
    # Store broadcast in each recipient's notifications collection FIRST so the
    # unread count is correct when send_notification_to_user computes the badge.
    broadcast_notifications = [
        {
            "id": str(uuid.uuid4()),
            "user_id": user_id,
            "type": "broadcast",
            "problem_id": "",  # No problem associated
            "message": f"{request.title.strip()}: {request.body.strip()[:80]}...",
            "is_read": False,
            "created_at": datetime.utcnow()
        }
        for user_id in recipient_user_ids
    ]
    if broadcast_notifications:
        await db.notifications.insert_many(broadcast_notifications)
    
    # Send push per-user so each gets the right iOS badge count
    for user_id in recipient_user_ids:
        try:
            await send_notification_to_user(
                user_id,
                request.title.strip(),
                request.body.strip(),
                {"type": "broadcast"}
            )
        except Exception as e:
            logger.error(f"Broadcast push failed for user {user_id}: {e}")
    
    # Log the broadcast
    broadcast_log = {
        "id": str(uuid.uuid4()),
        "admin_id": admin["id"],
        "admin_email": admin["email"],
        "title": request.title.strip(),
        "body": request.body.strip(),
        "sent_at": datetime.utcnow(),
        "recipient_count": recipient_count,
        "tokens_count": len(tokens_list),
        "language": request.language,
    }
    await db.broadcast_logs.insert_one(broadcast_log)
    
    # Also log as admin action
    await log_admin_action(admin, "broadcast_notification", "broadcast", broadcast_log["id"], {
        "title": request.title,
        "recipient_count": recipient_count
    })
    
    return {
        "success": True,
        "message": f"Notification sent to {recipient_count} users",
        "recipient_count": recipient_count
    }

@api_router.get("/admin/broadcast-history")
async def get_broadcast_history(admin: dict = Depends(require_admin)):
    """Get recent broadcast notification history"""
    broadcasts = await db.broadcast_logs.find(
        {},
        {"_id": 0}
    ).sort("sent_at", -1).limit(10).to_list(10)
    
    return {"broadcasts": broadcasts}

@api_router.get("/admin/broadcast-stats")
async def get_broadcast_stats(admin: dict = Depends(require_admin)):
    """Get broadcast stats including rate limit info"""
    # Get today's broadcast count
    today = datetime.utcnow().strftime("%Y-%m-%d")
    today_start = datetime.strptime(today, "%Y-%m-%d")
    today_end = today_start + timedelta(days=1)
    
    broadcasts_today = await db.broadcast_logs.count_documents({
        "sent_at": {"$gte": today_start, "$lt": today_end}
    })
    
    # Get total users with active push tokens
    total_tokens = await db.push_tokens.count_documents({"is_active": True})
    inactive_tokens = await db.push_tokens.count_documents({"is_active": False})
    ios_tokens = await db.push_tokens.count_documents({"is_active": True, "platform": "ios"})
    android_tokens = await db.push_tokens.count_documents({"is_active": True, "platform": "android"})
    unknown_platform_tokens = await db.push_tokens.count_documents({
        "is_active": True,
        "$or": [{"platform": None}, {"platform": {"$exists": False}}]
    })
    
    # Get users who disabled push notifications
    disabled_count = await db.notification_settings.count_documents({"push_notifications": False})
    # One person can have several devices: the broadcast goes to every active device
    people_with_push = len(await db.push_tokens.distinct("user_id", {"is_active": True}))
    
    return {
        "broadcasts_today": broadcasts_today,
        "max_broadcasts_per_day": 3,
        "remaining_broadcasts": max(0, 3 - broadcasts_today),
        "people_with_push": people_with_push,
        "total_push_tokens": total_tokens,
        "inactive_push_tokens": inactive_tokens,
        "tokens_by_platform": {
            "ios": ios_tokens,
            "android": android_tokens,
            "unknown": unknown_platform_tokens,
        },
        "users_with_disabled_notifications": disabled_count
    }

@api_router.get("/admin/debug-push-tokens")
async def debug_push_tokens(admin: dict = Depends(require_admin)):
    """Debug endpoint to check push token formats"""
    tokens = await db.push_tokens.find({"is_active": True}, {"_id": 0}).to_list(100)
    
    valid_expo_tokens = []
    invalid_tokens = []
    
    for t in tokens:
        token = t.get("token", "")
        user_id = t.get("user_id", "")
        
        if token.startswith("ExponentPushToken[") or token.startswith("ExpoPushToken["):
            valid_expo_tokens.append({
                "user_id": user_id[:8] + "...",
                "token_prefix": token[:30] + "...",
                "platform": t.get("platform", "unknown")
            })
        elif token.startswith("simulator-") or token.startswith("web-"):
            invalid_tokens.append({
                "user_id": user_id[:8] + "...",
                "reason": "simulator/web token",
                "token_prefix": token[:20]
            })
        else:
            invalid_tokens.append({
                "user_id": user_id[:8] + "...",
                "reason": "unknown format",
                "token_prefix": token[:30] if token else "empty"
            })
    
    return {
        "total_tokens": len(tokens),
        "valid_expo_tokens": len(valid_expo_tokens),
        "invalid_tokens": len(invalid_tokens),
        "valid_tokens_sample": valid_expo_tokens[:5],
        "invalid_tokens_sample": invalid_tokens[:5]
    }

@api_router.post("/admin/test-push")
async def test_push_notification(admin: dict = Depends(require_admin)):
    """Send a test push notification to the admin's devices"""
    # Get admin's push tokens
    admin_tokens = await db.push_tokens.find(
        {"user_id": admin["id"], "is_active": True},
        {"token": 1}
    ).to_list(10)
    
    if not admin_tokens:
        return {
            "success": False,
            "error": "No push tokens registered for your account",
            "hint": "Open the app on your physical device to register a push token"
        }
    
    tokens = [t["token"] for t in admin_tokens]
    
    # Filter valid tokens
    valid_tokens = [t for t in tokens if t.startswith("ExponentPushToken[") or t.startswith("ExpoPushToken[")]
    invalid_count = len(tokens) - len(valid_tokens)
    
    if not valid_tokens:
        return {
            "success": False,
            "error": f"All {len(tokens)} tokens are invalid format",
            "tokens_preview": [t[:30] for t in tokens[:3]]
        }
    
    # Send test notification with badge for testing badge functionality
    try:
        unread_count = await db.notifications.count_documents({
            "user_id": admin["id"],
            "is_read": False,
        })
    except Exception:
        unread_count = 1
    # Always pass at least 1 so admin can verify the iOS badge UI
    badge_value = max(unread_count, 1)

    await send_push_notification(
        tokens=valid_tokens,
        title="Test Notification",
        body=f"This is a test push notification from FRIKT admin panel. (badge: {badge_value})",
        data={"type": "test", "timestamp": datetime.utcnow().isoformat()},
        badge=badge_value,
    )
    
    return {
        "success": True,
        "message": f"Test notification sent to {len(valid_tokens)} valid tokens",
        "invalid_tokens_skipped": invalid_count
    }

class MergeDuplicatesRequest(BaseModel):
    duplicate_ids: List[str]

@api_router.post("/admin/problems/{problem_id}/merge")
async def merge_duplicates(problem_id: str, merge_data: MergeDuplicatesRequest, admin: dict = Depends(require_admin)):
    """Merge duplicate problems into a primary one"""
    primary = await db.problems.find_one({"id": problem_id})
    if not primary:
        raise HTTPException(status_code=404, detail="Primary problem not found")
    
    merged_count = 0
    for dup_id in merge_data.duplicate_ids:
        if dup_id == problem_id:
            continue
        
        dup = await db.problems.find_one({"id": dup_id})
        if dup:
            # Mark as merged and hidden
            await db.problems.update_one(
                {"id": dup_id},
                {"$set": {
                    "merged_into": problem_id,
                    "status": "hidden",
                    "is_hidden": True
                }}
            )
            
            # Add relates from duplicate to primary
            primary_relates = primary.get("relates_count", 0) + dup.get("relates_count", 0)
            await db.problems.update_one(
                {"id": problem_id},
                {"$set": {"relates_count": primary_relates}}
            )
            
            merged_count += 1
    
    await log_admin_action(admin, "merge_duplicates", "problem", problem_id, {
        "duplicates": merge_data.duplicate_ids,
        "merged_count": merged_count
    })
    
    return {"success": True, "merged_count": merged_count}

# --- Admin: Comment Management ---

@api_router.post("/admin/comments/{comment_id}/hide")
async def hide_comment(comment_id: str, admin: dict = Depends(require_admin)):
    """Hide a comment"""
    comment = await db.comments.find_one({"id": comment_id})
    if not comment:
        raise HTTPException(status_code=404, detail="Comment not found")
    
    await db.comments.update_one({"id": comment_id}, {"$set": {"status": "hidden"}})
    
    await log_admin_action(admin, "hide_comment", "comment", comment_id)
    return {"success": True, "status": "hidden"}

@api_router.post("/admin/comments/{comment_id}/unhide")
async def unhide_comment(comment_id: str, admin: dict = Depends(require_admin)):
    """Unhide a comment"""
    comment = await db.comments.find_one({"id": comment_id})
    if not comment:
        raise HTTPException(status_code=404, detail="Comment not found")
    
    await db.comments.update_one({"id": comment_id}, {"$set": {"status": "active"}})
    
    await log_admin_action(admin, "unhide_comment", "comment", comment_id)
    return {"success": True, "status": "active"}

@api_router.delete("/admin/comments/{comment_id}")
async def delete_comment(comment_id: str, admin: dict = Depends(require_admin)):
    """Permanently delete a comment"""
    comment = await db.comments.find_one({"id": comment_id})
    if not comment:
        raise HTTPException(status_code=404, detail="Comment not found")
    
    # Update problem comment count
    await db.problems.update_one(
        {"id": comment["problem_id"]},
        {"$inc": {"comments_count": -1}}
    )
    
    await db.helpfuls.delete_many({"comment_id": comment_id})
    await db.reports.delete_many({"target_type": "comment", "target_id": comment_id})
    await db.comments.delete_one({"id": comment_id})
    
    await log_admin_action(admin, "delete_comment", "comment", comment_id)
    return {"success": True, "deleted": True}

# --- Admin: User Management ---

@api_router.get("/admin/users")
async def get_users(
    status: Optional[str] = None,
    role: Optional[str] = None,
    limit: int = 50,
    skip: int = 0,
    kind: str = "accounts",  # "accounts" (default) | "guests" | "all"
    admin: dict = Depends(require_admin)
):
    """Get list of users. Guests (people using the app or the website without an account) are
    kept apart from accounts so they don't bury the real sign-ups; guests that were folded
    into an account are never listed."""
    query = {"status": {"$ne": "merged"}}
    if status:
        query["status"] = status
    if role:
        query["role"] = role
    if kind == "guests":
        query["is_guest"] = True
    elif kind != "all":
        query["is_guest"] = {"$ne": True}
    limit = max(1, min(limit, 200))
    
    users = await db.users.find(query, {"password_hash": 0, "_id": 0}).sort("created_at", -1).skip(skip).limit(limit).to_list(limit)
    total = await db.users.count_documents(query)
    
    return {"users": users, "total": total}

@api_router.get("/admin/users/{user_id}")
async def get_user_detail(user_id: str, admin: dict = Depends(require_admin)):
    """Get detailed user info"""
    user = await db.users.find_one({"id": user_id}, {"password_hash": 0})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    # Get user stats
    posts_count = await db.problems.count_documents({"user_id": user_id})
    comments_count = await db.comments.count_documents({"user_id": user_id})
    
    # Get problem IDs for reports calculation
    user_problems = await db.problems.find({"user_id": user_id}, {"id": 1}).to_list(1000)
    problem_ids = [p["id"] for p in user_problems]
    reports_received = await db.reports.count_documents({"target_id": {"$in": problem_ids}}) if problem_ids else 0
    reports_made = await db.reports.count_documents({"reporter_id": user_id})
    
    user["stats"] = {
        "posts_count": posts_count,
        "comments_count": comments_count,
        "reports_received": reports_received,
        "reports_made": reports_made
    }
    
    return user

@api_router.post("/admin/users/{user_id}/ban")
async def ban_user(user_id: str, admin: dict = Depends(require_admin)):
    """Ban a user"""
    user = await db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    if user.get("role") == "admin":
        raise HTTPException(status_code=400, detail="Cannot ban an admin user")
    
    await db.users.update_one({"id": user_id}, {"$set": {"status": "banned"}})
    
    await log_admin_action(admin, "ban_user", "user", user_id, {"email": user["email"]})
    return {"success": True, "status": "banned"}

@api_router.post("/admin/users/{user_id}/shadowban")
async def shadowban_user(user_id: str, admin: dict = Depends(require_admin)):
    """Shadowban a user (their content is hidden from others)"""
    user = await db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    if user.get("role") == "admin":
        raise HTTPException(status_code=400, detail="Cannot shadowban an admin user")
    
    await db.users.update_one({"id": user_id}, {"$set": {"status": "shadowbanned"}})
    invalidate_shadowban_cache()
    
    await log_admin_action(admin, "shadowban_user", "user", user_id, {"email": user["email"]})
    return {"success": True, "status": "shadowbanned"}

@api_router.post("/admin/users/{user_id}/unban")
async def unban_user(user_id: str, admin: dict = Depends(require_admin)):
    """Unban a user"""
    user = await db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    await db.users.update_one({"id": user_id}, {"$set": {"status": "active"}})
    invalidate_shadowban_cache()
    
    await log_admin_action(admin, "unban_user", "user", user_id, {"email": user["email"]})
    return {"success": True, "status": "active"}

# --- Admin: Analytics ---

@api_router.get("/admin/analytics")
async def get_analytics(admin: dict = Depends(require_admin)):
    """Get basic analytics with proper DAU/WAU and signal breakdown"""
    now = datetime.utcnow()
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    week_start = today_start - timedelta(days=7)
    
    # User counts: accounts and guests are counted apart (guests that were folded into an
    # account aren't people any more)
    accounts_only = {"is_guest": {"$ne": True}}
    total_users = await db.users.count_documents(accounts_only)
    guest_users = await db.users.count_documents({"is_guest": True, "status": {"$ne": "merged"}})
    active_users = await db.users.count_documents({**accounts_only, "status": "active"})
    banned_users = await db.users.count_documents({**accounts_only, "status": {"$in": ["banned", "shadowbanned"]}})
    
    # DAU - unique users who performed an ACTION today (post / relate / comment / follow)
    # "Active" = at least one action, not just app open
    dau_posted = await db.problems.distinct("user_id", {"created_at": {"$gte": today_start}})
    dau_commented = await db.comments.distinct("user_id", {"created_at": {"$gte": today_start}})
    dau_related = await db.relates.distinct("user_id", {"created_at": {"$gte": today_start}})
    # Note: follows don't have timestamps, so we skip them for now
    dau = len(set(dau_posted + dau_commented + dau_related))
    
    # WAU - unique users who performed an ACTION in last 7 days
    wau_posted = await db.problems.distinct("user_id", {"created_at": {"$gte": week_start}})
    wau_commented = await db.comments.distinct("user_id", {"created_at": {"$gte": week_start}})
    wau_related = await db.relates.distinct("user_id", {"created_at": {"$gte": week_start}})
    wau = len(set(wau_posted + wau_commented + wau_related))
    
    # Content counts
    total_problems = await db.problems.count_documents({})
    problems_today = await db.problems.count_documents({"created_at": {"$gte": today_start}})
    problems_week = await db.problems.count_documents({"created_at": {"$gte": week_start}})
    
    total_comments = await db.comments.count_documents({})
    comments_today = await db.comments.count_documents({"created_at": {"$gte": today_start}})
    comments_week = await db.comments.count_documents({"created_at": {"$gte": week_start}})
    
    # Top problems by SignalScore WITH BREAKDOWN
    top_problems_cursor = await db.problems.find(
        {"status": "active"},
        {"_id": 0}
    ).sort("signal_score", -1).limit(10).to_list(10)
    
    # Build top problems with signal breakdown
    top_problems = []
    for p in top_problems_cursor:
        # Recalculate with breakdown for transparency
        signal_data = calculate_signal_score(p, include_breakdown=True)
        top_problems.append({
            "id": p.get("id", ""),
            "title": p.get("title", ""),
            "signal_score": signal_data["total"],
            "signal_breakdown": signal_data["breakdown"],
            "relates_count": p.get("relates_count", 0),
            "comments_count": p.get("comments_count", 0),
            "unique_commenters": p.get("unique_commenters", 0),
        })
    
    # Pending reports
    pending_reports = await db.reports.count_documents({"status": "pending"})
    
    return {
        "users": {
            "total": total_users,
            "guests": guest_users,
            "active": active_users,
            "banned": banned_users,
            "dau": dau,
            "wau": wau,
            "dau_definition": "People (with or without an account) who posted, related, or commented today",
            "wau_definition": "People (with or without an account) who posted, related, or commented in last 7 days"
        },
        "problems": {
            "total": total_problems,
            "today": problems_today,
            "week": problems_week
        },
        "comments": {
            "total": total_comments,
            "today": comments_today,
            "week": comments_week
        },
        "top_problems": top_problems,
        "signal_formula": {
            "description": "Signal = (relates×3) + (comments×2) + (unique_commenters×1) + pain_bonus + recency_boost",
            "weights": SIGNAL_WEIGHTS,
            "notes": "Recency boost decays to 0 over 72h. Posts with engagement always beat posts without (except very new)."
        },
        "pending_reports": pending_reports,
        "local": {
            "total_communities": await db.communities.count_documents({}),
            "total_members": await db.community_members.count_documents({}),
            "local_frikts_total": await db.problems.count_documents({"is_local": True, "status": "active"}),
            "local_frikts_today": await db.problems.count_documents({"is_local": True, "created_at": {"$gte": today_start}}),
            "local_frikts_week": await db.problems.count_documents({"is_local": True, "created_at": {"$gte": week_start}}),
            "pending_community_requests": await db.community_requests.count_documents({}),
            "pending_join_requests": await db.community_join_requests.count_documents({"status": "pending"}),
        }
    }

# --- Admin: growth funnel (who arrives, who signs up, who posts, who comes back) ---

_funnel_cache: dict = {}


def _utc_day(dt: datetime) -> str:
    return dt.date().isoformat()


@api_router.get("/admin/funnel")
async def get_funnel(days: int = 14, admin: dict = Depends(require_admin)):
    """Per-day growth numbers for the last `days` days (UTC), to see whether a launch works:
      guests        new people using the app or website without an account
      signups       accounts created (including guests who saved their account)
      first_posts   people whose first frikt was posted that day
      active        people who posted, related or commented that day
      returning     of those, the ones whose first activity was on an earlier day
    plus three headline conversions over the whole period."""
    days = max(1, min(days, 90))
    cached = _funnel_cache.get(days)
    if cached and time.time() - cached[0] < 120:
        return cached[1]
    now = datetime.utcnow()
    start_day = now.date() - timedelta(days=days - 1)
    start = datetime(start_day.year, start_day.month, start_day.day)
    rows = {}
    for i in range(days):
        d = (start_day + timedelta(days=i)).isoformat()
        rows[d] = {"date": d, "guests": 0, "signups": 0, "first_posts": 0, "active": 0, "returning": 0}

    # Guests and signups
    guests_in_window, signups_in_window = [], []
    async for u in db.users.find(
        {"$or": [{"created_at": {"$gte": start}}, {"registered_at": {"$gte": start}}], "status": {"$ne": "deleted"}},
        {"_id": 0, "id": 1, "created_at": 1, "registered_at": 1, "is_guest": 1, "upgraded_from_guest": 1, "status": 1},
    ):
        created = u.get("created_at")
        was_guest = bool(u.get("is_guest")) or bool(u.get("upgraded_from_guest"))
        if was_guest and created and created >= start and _utc_day(created) in rows:
            rows[_utc_day(created)]["guests"] += 1
            guests_in_window.append(u)
        if not u.get("is_guest"):
            registered = u.get("registered_at") or created
            if registered and registered >= start and _utc_day(registered) in rows:
                rows[_utc_day(registered)]["signups"] += 1
                signups_in_window.append(u["id"])

    # First frikt of each person (all time), and every action in the window
    first_post = {}
    async for g in db.problems.aggregate([
        {"$match": {"user_id": {"$ne": "deleted_user"}}},
        {"$group": {"_id": "$user_id", "first": {"$min": "$created_at"}}},
    ]):
        if g["_id"] and g.get("first"):
            first_post[g["_id"]] = g["first"]
    for uid, first in first_post.items():
        if first >= start and _utc_day(first) in rows:
            rows[_utc_day(first)]["first_posts"] += 1

    first_activity = dict(first_post)
    for coll in (db.relates, db.comments):
        async for g in coll.aggregate([
            {"$match": {"user_id": {"$ne": "deleted_user"}}},
            {"$group": {"_id": "$user_id", "first": {"$min": "$created_at"}}},
        ]):
            if g["_id"] and g.get("first") and (g["_id"] not in first_activity or g["first"] < first_activity[g["_id"]]):
                first_activity[g["_id"]] = g["first"]

    active_by_day = {d: set() for d in rows}
    for coll in (db.problems, db.relates, db.comments):
        async for e in coll.find({"created_at": {"$gte": start}}, {"_id": 0, "user_id": 1, "created_at": 1}):
            uid, at = e.get("user_id"), e.get("created_at")
            if uid and uid != "deleted_user" and at and _utc_day(at) in active_by_day:
                active_by_day[_utc_day(at)].add(uid)
    days_active = {}
    for d, people in active_by_day.items():
        rows[d]["active"] = len(people)
        rows[d]["returning"] = sum(1 for uid in people if first_activity.get(uid) and _utc_day(first_activity[uid]) < d)
        for uid in people:
            days_active.setdefault(uid, set()).add(d)

    # Headline conversions
    def pct(a: int, b: int) -> Optional[int]:
        return round(100 * a / b) if b else None
    posted = sum(1 for uid in signups_in_window if uid in first_post)
    saved = sum(1 for g in guests_in_window if g.get("upgraded_from_guest") or g.get("status") == "merged")
    newcomers = [uid for uid, first in first_activity.items() if first >= start and _utc_day(first) in rows and _utc_day(first) < _utc_day(now)]
    came_back = sum(1 for uid in newcomers if len(days_active.get(uid, ())) >= 2)
    result = {
        "days": days,
        "rows": [rows[d] for d in sorted(rows)],
        "totals": {
            "guests": sum(r["guests"] for r in rows.values()),
            "signups": sum(r["signups"] for r in rows.values()),
            "first_posts": sum(r["first_posts"] for r in rows.values()),
            "active_people": len(days_active),
        },
        "conversions": {
            "signup_to_first_post_pct": pct(posted, len(signups_in_window)),
            "guest_to_account_pct": pct(saved, len(guests_in_window)),
            "new_people_who_came_back_pct": pct(came_back, len(newcomers)),
        },
        "definitions": {
            "guests": "People who started using the app or website without an account.",
            "signups": "Accounts created in the period, including guests who saved their account.",
            "first_posts": "People whose very first frikt was posted that day.",
            "active": "People who posted, related or commented that day.",
            "returning": "Active that day, and first seen on an earlier day.",
            "signup_to_first_post_pct": "Of the accounts created in the period, how many have posted a frikt.",
            "guest_to_account_pct": "Of the guests who arrived in the period, how many later saved their account.",
            "new_people_who_came_back_pct": "Of the people first seen in the period (before today), how many were active on more than one day.",
        },
    }
    _funnel_cache[days] = (time.time(), result)
    return result


# --- Admin: is email working? ---

@api_router.get("/admin/email/status")
async def get_email_status(admin: dict = Depends(require_admin)):
    """What the server knows about email: configuration, the last results, and plain-language
    problems to fix (the usual ones: no API key, or Resend's test sender)."""
    now = datetime.utcnow()
    day_ago = now - timedelta(days=1)
    sandbox = "resend.dev" in (SENDER_EMAIL or "").lower()
    problems = []
    if not RESEND_AVAILABLE:
        problems.append("The email package (resend) is not installed on the server.")
    if not RESEND_API_KEY:
        problems.append("RESEND_API_KEY is not set in Railway, so no email is sent at all (password resets, confirmations and the weekly email).")
    if RESEND_API_KEY and sandbox:
        problems.append("SENDER_EMAIL is Resend's test address (onboarding@resend.dev). It only delivers to the email of your own Resend account. "
                        "Verify frikt.com in Resend and set SENDER_EMAIL in Railway, for example: Frikt <hello@frikt.com>")
    last_ok = await db.email_log.find_one({"ok": True}, {"_id": 0, "at": 1}, sort=[("at", -1)])
    last_error = await db.email_log.find_one({"ok": False}, {"_id": 0, "at": 1, "error": 1, "subject": 1}, sort=[("at", -1)])
    sent_24h = await db.email_log.count_documents({"ok": True, "at": {"$gte": day_ago}})
    failed_24h = await db.email_log.count_documents({"ok": False, "at": {"$gte": day_ago}})
    if failed_24h and not problems:
        problems.append(f"{failed_24h} email(s) failed in the last 24 hours. See the last error below.")
    return {
        "configured": email_enabled(),
        "api_key_set": bool(RESEND_API_KEY),
        "sender": SENDER_EMAIL,
        "sender_is_test_address": sandbox,
        "sent_24h": sent_24h,
        "failed_24h": failed_24h,
        "last_ok_at": last_ok["at"].isoformat() if last_ok else None,
        "last_error": ({"at": last_error["at"].isoformat(), "error": last_error.get("error"), "subject": last_error.get("subject")} if last_error else None),
        "problems": problems,
        "weekly_email_batch": WEEKLY_EMAIL_BATCH,
    }


@api_router.post("/admin/email/test")
@limiter.limit("10/hour")
async def send_test_email(request: Request, admin: dict = Depends(require_admin)):
    """Send a test email to the admin's own address and report exactly what the email
    provider answered (for example "domain not verified")."""
    to = admin.get("email") or ""
    if not to or to.endswith(".invalid"):
        raise HTTPException(status_code=400, detail="Your account has no email address")
    unsub = f"{WEB_BASE_URL}/notify"
    html = email_layout("Frikt email test", f"""
<h1 style="font-size:22px;margin:0 0 10px">Email is working</h1>
<p style="line-height:1.6;color:#5F5A55;margin:0">This is a test from the Frikt admin panel. If you can read it, password resets, confirmations and the weekly email can reach people too.</p>""",
        "Sent from the Frikt admin panel.")
    sent, error = await send_email_detailed(to, "Frikt email test", html, "This is a test from the Frikt admin panel. Email is working.")
    await log_admin_action(admin, "email_test", "email", admin["id"], {"sent": sent})
    return {"sent": sent, "to": mask_email(to), "sender": SENDER_EMAIL, "error": error}


# --- Admin: Audit Log ---

@api_router.get("/admin/audit-log")
async def get_audit_log(
    admin_id: Optional[str] = None,
    action: Optional[str] = None,
    limit: int = 100,
    skip: int = 0,
    admin: dict = Depends(require_admin)
):
    """Get admin audit log"""
    query = {}
    if admin_id:
        query["admin_id"] = admin_id
    if action:
        query["action"] = action
    
    logs = await db.admin_audit_logs.find(query, {"_id": 0}).sort("created_at", -1).skip(skip).limit(limit).to_list(limit)
    total = await db.admin_audit_logs.count_documents(query)
    
    return {"logs": logs, "total": total}

# --- Admin: Sync User Stats ---

@api_router.post("/admin/sync-all-user-stats")
async def admin_sync_all_user_stats(admin: dict = Depends(require_admin)):
    """
    Sync stats for ALL users from actual database counts.
    This fixes badge progress desynchronization for existing users.
    """
    # Get all users
    users = await db.users.find({}, {"id": 1}).to_list(10000)
    
    synced_count = 0
    badges_awarded = 0
    
    for user_doc in users:
        user_id = user_doc["id"]
        try:
            # Sync stats from actual database
            stats = await sync_user_stats_from_db(user_id)
            
            # Get user data for badge check
            user = await db.users.find_one({"id": user_id})
            if user:
                # Check and award any badges they should have earned
                new_badges = await check_and_award_badges(user_id, user, stats, "all")
                badges_awarded += len(new_badges)
            
            synced_count += 1
        except Exception as e:
            logger.error(f"Error syncing stats for user {user_id}: {e}")
    
    logger.info(f"Admin sync completed: {synced_count} users synced, {badges_awarded} badges awarded")
    
    return {
        "success": True,
        "users_synced": synced_count,
        "badges_awarded": badges_awarded
    }

@api_router.post("/admin/sync-user-stats/{user_id}")
async def admin_sync_user_stats(user_id: str, admin: dict = Depends(require_admin)):
    """Sync stats for a specific user from actual database counts."""
    user = await db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    # Sync stats from actual database
    stats = await sync_user_stats_from_db(user_id)
    
    # Check and award any badges they should have earned
    new_badges = await check_and_award_badges(user_id, user, stats, "all")
    
    return {
        "success": True,
        "stats": stats,
        "new_badges_awarded": len(new_badges),
        "new_badges": new_badges
    }

# ===================== PUSH NOTIFICATIONS =====================

EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"

async def send_push_notification(tokens: List[str], title: str, body: str, data: dict = None, badge: int = None):
    """Send push notification via Expo's push notification service.
    
    If `badge` is provided, iOS will set the app icon badge to that number.
    """
    if not tokens:
        logger.warning("send_push_notification called with empty tokens list")
        return
    
    messages = []
    skipped_tokens = []
    for token in tokens:
        # Skip invalid tokens
        if not token:
            skipped_tokens.append("empty")
            continue
        if token.startswith('simulator-') or token.startswith('web-'):
            skipped_tokens.append(f"invalid:{token[:20]}")
            continue
        
        # Validate Expo token format
        if not (token.startswith('ExponentPushToken[') or token.startswith('ExpoPushToken[')):
            skipped_tokens.append(f"wrong_format:{token[:30]}")
            continue
            
        message = {
            "to": token,
            "sound": "default",
            "title": title,
            "body": body,
            "data": data or {},
            "priority": "high",  # Ensure high priority for immediate delivery
            "channelId": "default",  # Android notification channel
        }
        if badge is not None:
            message["badge"] = badge
        messages.append(message)
    
    if skipped_tokens:
        logger.warning(f"Skipped {len(skipped_tokens)} invalid tokens: {skipped_tokens[:5]}")
    
    if not messages:
        logger.warning("No valid messages to send after filtering tokens")
        return
    
    logger.info(f"Sending {len(messages)} push notifications with title: {title}")
    
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            response = await client.post(
                EXPO_PUSH_URL,
                json=messages,
                headers={
                    "Accept": "application/json",
                    "Accept-Encoding": "gzip, deflate",
                    "Content-Type": "application/json",
                }
            )
            result = response.json()
            logger.info(f"Expo Push API response status: {response.status_code}")
            logger.info(f"Expo Push API result: {result}")
            
            # Handle failed tokens (remove them from database)
            if "data" in result:
                success_count = 0
                error_count = 0
                for i, ticket in enumerate(result["data"]):
                    if ticket.get("status") == "ok":
                        success_count += 1
                    elif ticket.get("status") == "error":
                        error_count += 1
                        error_type = ticket.get("details", {}).get("error")
                        error_message = ticket.get("message", "")
                        logger.error(f"Push ticket error: {error_type} - {error_message} for token: {messages[i]['to'][:30]}...")
                        
                        if error_type in ["DeviceNotRegistered", "InvalidCredentials"]:
                            # Mark invalid token as inactive (keep historical record)
                            await db.push_tokens.update_one(
                                {"token": messages[i]["to"]},
                                {"$set": {
                                    "is_active": False,
                                    "deactivated_at": datetime.utcnow(),
                                    "deactivation_reason": error_type,
                                }}
                            )
                            logger.info(f"Deactivated invalid push token ({error_type}): {messages[i]['to'][:30]}...")
                
                logger.info(f"Push notification results: {success_count} success, {error_count} errors")
            else:
                logger.warning(f"Unexpected Expo response format: {result}")
                
    except httpx.TimeoutException:
        logger.error("Timeout sending push notification to Expo API")
    except Exception as e:
        logger.error(f"Failed to send push notification: {e}")

async def send_notification_to_user(user_id: str, title: str, body: str, data: dict = None):
    """Send push notification to a specific user.
    
    Computes the user's unread notification count and sends it as the iOS
    badge value so the app icon shows a red bubble with the number.
    """
    # Get user's notification settings
    settings = await db.notification_settings.find_one({"user_id": user_id})
    
    # Get user's push tokens
    tokens_cursor = db.push_tokens.find({"user_id": user_id, "is_active": True})
    tokens = [t["token"] async for t in tokens_cursor]
    
    if not tokens:
        return

    # Compute unread notification count for the badge
    try:
        unread_count = await db.notifications.count_documents({
            "user_id": user_id,
            "is_read": False,
        })
        # Ensure at least 1 if there's no record yet but we're sending a push
        if unread_count == 0:
            unread_count = 1
    except Exception:
        unread_count = 1
    
    await send_push_notification(tokens, title, body, data, badge=unread_count)

async def notify_local_members_of_new_frikt(community_id: str, problem_id: str, problem_title: str, author_id: str, author_name: str):
    """Tell people about a new frikt in a community. The owner is told by default
    (setting local_new_frikts, "communities I run"). Members are only told if they turned
    on community_new_frikts ("communities I joined"): in a big community a push for every
    frikt would be spam. Suggestion boxes only ever notify the owner."""
    try:
        box = await db.communities.find_one({"id": community_id}, {"_id": 0, "read_mode": 1, "owner_user_id": 1})
        owner_id = (box or {}).get("owner_user_id")
        member_ids = []
        if not is_owner_only(box):
            member_ids = [m["user_id"] async for m in db.community_members.find(
                {"community_id": community_id, "user_id": {"$nin": [author_id, owner_id]}},
                {"_id": 0, "user_id": 1})]
        candidates = member_ids + ([owner_id] if owner_id and owner_id != author_id else [])
        if not candidates:
            return

        settings = {s["user_id"]: s async for s in db.notification_settings.find(
            {"user_id": {"$in": candidates}},
            {"_id": 0, "user_id": 1, "push_notifications": 1, "local_new_frikts": 1, "community_new_frikts": 1})}
        target_ids = []
        for uid in candidates:
            st = settings.get(uid, {})
            if st.get("push_notifications") is False:
                continue
            if uid == owner_id:
                if st.get("local_new_frikts", True):
                    target_ids.append(uid)
            elif st.get("community_new_frikts", False):
                target_ids.append(uid)
        if not target_ids:
            return

        truncated_title = problem_title if len(problem_title) <= 80 else problem_title[:77] + "..."
        community = await db.communities.find_one({"id": community_id}, {"_id": 0, "name": 1})
        community_name = (community or {}).get("name")
        # Each person gets the text in their own language
        langs = {u["id"]: i18n.normalize_language(u.get("language")) async for u in db.users.find(
            {"id": {"$in": target_ids}}, {"_id": 0, "id": 1, "language": 1})}

        def name_for(lang):
            return community_name or i18n.t("notif.local_frikt.default_community", lang)

        # Insert in-app notifications so the bell shows them and badge increments
        in_app_notifs = [
            {
                "id": str(uuid.uuid4()),
                "user_id": uid,
                "type": "local_new_frikt",
                "problem_id": problem_id,
                "message": i18n.t("notif.local_frikt.message", langs.get(uid, "en"), author=author_name,
                                  community=name_for(langs.get(uid, "en")), title=truncated_title),
                "is_read": False,
                "created_at": datetime.utcnow(),
            }
            for uid in target_ids
        ]
        try:
            await db.notifications.insert_many(in_app_notifs)
        except Exception as e:
            logger.error(f"Failed inserting local-frikt in-app notifications: {e}")

        # Send push per user so each gets the right iOS badge count
        for uid in target_ids:
            try:
                lang = langs.get(uid, "en")
                await send_notification_to_user(
                    uid,
                    i18n.t("notif.local_frikt.title", lang, community=name_for(lang)),
                    i18n.t("notif.local_frikt.body", lang, author=author_name, title=truncated_title),
                    {"type": "local_new_frikt", "problemId": problem_id}
                )
            except Exception as e:
                logger.error(f"Local new frikt push failed for user {uid}: {e}")
    except Exception as e:
        logger.error(f"notify_local_members_of_new_frikt failed: {e}")

async def notify_admins_of_report(target_type: str, target_id: str, reporter_name: str, reason: str):
    """Send push + email alert to all admins about a new report. Throttled per target_type."""
    try:
        # Throttle: avoid spamming admins more than once per ADMIN_ALERT_THROTTLE_SECONDS per target_type
        now_ts = datetime.utcnow().timestamp()
        last_sent = _last_admin_alert_time.get(target_type, 0)
        should_send_push = (now_ts - last_sent) >= ADMIN_ALERT_THROTTLE_SECONDS

        if should_send_push:
            _last_admin_alert_time[target_type] = now_ts
            # Find all admin users
            admin_users = await db.users.find(
                {"role": "admin"},
                {"_id": 0, "id": 1, "language": 1}
            ).to_list(100)
            admin_ids = [a["id"] for a in admin_users]
            admin_langs = {a["id"]: i18n.normalize_language(a.get("language")) for a in admin_users}

            def report_text(admin_id):
                lang = admin_langs.get(admin_id, "en")
                return i18n.t("notif.report.body", lang, reporter=reporter_name,
                              target=i18n.t(f"report.target.{target_type}", lang) if f"report.target.{target_type}" in i18n.MESSAGES else target_type,
                              reason=i18n.t(f"report.reason.{reason}", lang) if f"report.reason.{reason}" in i18n.MESSAGES else reason)

            if admin_ids:
                # Insert in-app notification per admin so the iOS badge
                # increments correctly and they see it in the bell list.
                admin_notifications = [
                    {
                        "id": str(uuid.uuid4()),
                        "user_id": admin_id,
                        "type": "admin_report",
                        "problem_id": target_id if target_type == "problem" else "",
                        "message": report_text(admin_id),
                        "is_read": False,
                        "created_at": datetime.utcnow(),
                    }
                    for admin_id in admin_ids
                ]
                try:
                    await db.notifications.insert_many(admin_notifications)
                except Exception as e:
                    logger.error(f"Failed inserting admin alert notifications: {e}")

                # Send push per admin so each gets the right iOS badge count
                for admin_id in admin_ids:
                    try:
                        await send_notification_to_user(
                            admin_id,
                            i18n.t("notif.report.title", admin_langs.get(admin_id, "en")),
                            report_text(admin_id),
                            {"type": "admin_report", "target_type": target_type, "target_id": target_id}
                        )
                    except Exception as e:
                        logger.error(f"Admin alert push failed for {admin_id}: {e}")

        # Always send email (lightweight, async, no throttle)
        if RESEND_API_KEY and RESEND_AVAILABLE and ADMIN_ALERT_EMAIL:
            await send_email(
                ADMIN_ALERT_EMAIL,
                f"[FRIKT] New {target_type} report",
                f"""
                <h3>New report received</h3>
                <p><strong>Reporter:</strong> {html_escape(reporter_name)}</p>
                <p><strong>Target type:</strong> {html_escape(target_type)}</p>
                <p><strong>Target ID:</strong> {html_escape(target_id)}</p>
                <p><strong>Reason:</strong> {html_escape(reason)}</p>
                <p>Review it in the FRIKT admin panel.</p>
                """,
                f"New {target_type} report from {reporter_name}: {reason}. Review it in the FRIKT admin panel.",
            )
    except Exception as e:
        logger.error(f"notify_admins_of_report failed: {e}")

@api_router.post("/push/register")
async def register_push_token(token_data: PushTokenCreate, user: dict = Depends(require_auth)):
    """Register a push notification token for the user"""
    # Check if token already exists for this user
    existing = await db.push_tokens.find_one({
        "user_id": user["id"],
        "token": token_data.token
    })
    
    if existing:
        # Update to active (and refresh platform/timestamp + clear any prior deactivation)
        update_fields = {
            "is_active": True,
            "created_at": datetime.utcnow(),
            "deactivated_at": None,
            "deactivation_reason": None,
        }
        if token_data.platform:
            update_fields["platform"] = token_data.platform
        await db.push_tokens.update_one(
            {"id": existing["id"]},
            {"$set": update_fields}
        )
        return {"success": True, "message": "Token updated"}
    
    # Check if token exists for another user (device transfer)
    old_token = await db.push_tokens.find_one({"token": token_data.token})
    if old_token:
        await db.push_tokens.delete_one({"id": old_token["id"]})
    
    # Create new token
    push_token = PushToken(
        user_id=user["id"],
        token=token_data.token,
        platform=token_data.platform,
    )
    await db.push_tokens.insert_one(push_token.dict())
    
    # Initialize notification settings if not exists
    settings = await db.notification_settings.find_one({"user_id": user["id"]})
    if not settings:
        default_settings = NotificationSettings(user_id=user["id"])
        await db.notification_settings.insert_one(default_settings.dict())
    
    return {"success": True, "message": "Token registered"}

@api_router.delete("/push/unregister")
async def unregister_push_token(token: Optional[str] = None, user: dict = Depends(require_auth)):
    """Unregister push tokens for the user.

    With `token`, only that device is unregistered (used on logout); without it, all of the
    user's devices are (previous behaviour, kept for older app builds).
    """
    query = {"user_id": user["id"]}
    if token:
        query["token"] = token
    await db.push_tokens.update_many(query, {"$set": {"is_active": False}})
    return {"success": True, "message": "Tokens unregistered"}

@api_router.get("/push/settings")
async def get_push_settings(user: dict = Depends(require_auth)):
    """Get user's notification settings (returns all toggles with defaults)"""
    settings = await db.notification_settings.find_one({"user_id": user["id"]}) or {}
    return {
        "push_notifications": settings.get("push_notifications", True),
        "new_comments": settings.get("new_comments", True),
        "new_relates": settings.get("new_relates", True),
        "comment_replies": settings.get("comment_replies", True),
        "follows": settings.get("follows", True),
        "trending": settings.get("trending", True),
        "local_new_frikts": settings.get("local_new_frikts", True),
        "community_new_frikts": settings.get("community_new_frikts", False),
        "reminders": settings.get("reminders", True),
        "email_updates": settings.get("email_updates", True),
    }

@api_router.put("/push/settings")
async def update_push_settings(
    settings_update: NotificationSettingsUpdate,
    user: dict = Depends(require_auth)
):
    """Update user's notification settings"""
    update_data = {k: v for k, v in settings_update.dict().items() if v is not None}
    
    if not update_data:
        raise HTTPException(status_code=400, detail="No settings to update")
    
    await db.notification_settings.update_one(
        {"user_id": user["id"]},
        {"$set": update_data},
        upsert=True
    )
    
    return {"success": True, "updated": update_data}

@api_router.post("/push/test")
async def test_push_notification(user: dict = Depends(require_auth)):
    """Send a test push notification to the user"""
    lang = await user_language(user["id"])
    await send_notification_to_user(
        user["id"],
        i18n.t("notif.test.title", lang),
        i18n.t("notif.test.body", lang),
        {"type": "test"}
    )
    return {"success": True, "message": "Test notification sent"}

# ===================== FEEDBACK =====================

class FeedbackCreate(BaseModel):
    message: str = Field(..., min_length=5, max_length=2000)
    appVersion: Optional[str] = "1.0.0"

class Feedback(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    user_id: str
    user_name: str
    user_email: str
    message: str
    app_version: str
    created_at: datetime = Field(default_factory=datetime.utcnow)
    is_read: bool = False

@api_router.post("/feedback")
async def submit_feedback(feedback_data: FeedbackCreate, user: dict = Depends(require_auth)):
    """Submit user feedback"""
    feedback = Feedback(
        user_id=user["id"],
        user_name=user.get("displayName") or user["name"],
        user_email=user["email"],
        message=feedback_data.message.strip(),
        app_version=feedback_data.appVersion or "1.0.0"
    )
    
    await db.feedbacks.insert_one(feedback.dict())
    
    # Send push notification to all admin users
    admin_users = await db.users.find({"role": "admin"}, {"id": 1, "language": 1}).to_list(100)
    for admin in admin_users:
        if admin["id"] != user["id"]:  # Don't notify if admin sends feedback to themselves
            lang = i18n.normalize_language(admin.get("language"))
            sender = user.get('displayName') or user['name']
            await send_notification_to_user(
                admin["id"],
                i18n.t("notif.feedback.title", lang),
                i18n.t("notif.feedback.body", lang, name=sender, text=feedback_data.message[:60]),
                {"type": "new_feedback", "feedbackId": feedback.id}
            )
            # Also create in-app notification
            notification = Notification(
                user_id=admin["id"],
                type="new_feedback",
                problem_id=feedback.id,  # Repurpose this field for feedback ID
                message=i18n.t("notif.feedback.message", lang, name=sender)
            )
            await db.notifications.insert_one(notification.dict())
    
    logger.info(f"Feedback submitted by {user['email']}: {feedback_data.message[:50]}...")
    return {"success": True, "id": feedback.id}

@api_router.get("/admin/feedback")
async def get_admin_feedback(
    is_read: Optional[str] = None,
    limit: int = 50,
    skip: int = 0,
    admin: dict = Depends(require_admin)
):
    """Get all feedback (admin only)"""
    query = {}
    if is_read == "true":
        query["is_read"] = True
    elif is_read == "false":
        query["is_read"] = False
    
    feedbacks = await db.feedbacks.find(query, {"_id": 0}).sort("created_at", -1).skip(skip).limit(limit).to_list(limit)
    total = await db.feedbacks.count_documents(query)
    unread_count = await db.feedbacks.count_documents({"is_read": False})
    
    # Convert datetime objects to strings for JSON serialization
    for feedback in feedbacks:
        if "created_at" in feedback and isinstance(feedback["created_at"], datetime):
            feedback["created_at"] = feedback["created_at"].isoformat()
    
    return {"feedbacks": feedbacks, "total": total, "unread_count": unread_count}

@api_router.post("/admin/feedback/{feedback_id}/read")
async def mark_feedback_read(feedback_id: str, admin: dict = Depends(require_admin)):
    """Mark feedback as read"""
    result = await db.feedbacks.update_one(
        {"id": feedback_id},
        {"$set": {"is_read": True}}
    )
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Feedback not found")
    return {"success": True}

@api_router.post("/admin/feedback/{feedback_id}/unread")
async def mark_feedback_unread(feedback_id: str, admin: dict = Depends(require_admin)):
    """Mark feedback as unread"""
    result = await db.feedbacks.update_one(
        {"id": feedback_id},
        {"$set": {"is_read": False}}
    )
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Feedback not found")
    return {"success": True}

@api_router.delete("/admin/feedback/{feedback_id}")
async def delete_feedback(feedback_id: str, admin: dict = Depends(require_admin)):
    """Delete feedback"""
    result = await db.feedbacks.delete_one({"id": feedback_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Feedback not found")
    await log_admin_action(admin, "delete_feedback", "feedback", feedback_id)
    return {"success": True}

# ===================== COMMUNITY ROUTES =====================
#
# Communities (formerly "Local"):
#   - visibility "public":   listed in Explore/search, anyone can open and post.
#   - visibility "unlisted": not listed anywhere; anyone with the link can open and post.
#   - visibility "private":  not listed; needs the access code (active_code/access_codes).
# Users are no longer limited to a single community: community_members now records every
# community a user has accessed. Anyone can create communities from the app (they become
# the owner). Web visitors (frikt.com/<slug>) post and relate as auto-created guest users.

COMMUNITY_VISIBILITIES = ("public", "unlisted", "private")

# Never returned to regular users (owners get the access code via owner_community()).
COMMUNITY_SECRET_FIELDS = ("active_code", "access_codes", "moderator_email", "owner_email", "blocked_user_ids", "invite_key", "flyer")

# Slugs that would collide with frikt.com pages or are otherwise confusing.
RESERVED_SLUGS = {
    # current frikt.com (Lovable) pages
    "letitgo", "privacy", "terms", "vision", "f", "notify", "claim", "email", "start-here", "create-comm", "delete-account", "child-safety",
    # likely future pages / infrastructure
    "api", "app", "www", "admin", "administrator", "login", "logout", "signin", "signup",
    "register", "account", "settings", "profile", "dashboard", "about", "help", "support",
    "contact", "faq", "legal", "pricing", "blog", "news", "press", "careers", "jobs",
    "explore", "search", "community", "communities", "comm", "c", "u", "user", "users",
    "frikt", "frikts", "home", "index", "new", "create", "edit", "delete", "static",
    "assets", "public", "private", "unlisted", "download", "apps", "ios", "android",
    "status", "health", "null", "undefined", "404", "500", "robots", "sitemap", "favicon",
}

SLUG_REGEX = re.compile(r'^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$')
ACCESS_CODE_REGEX = re.compile(r'^[A-Z0-9_]{4,32}$')
MAX_COMMUNITIES_PER_USER = 10


def normalize_slug(raw: str) -> str:
    """Turn any text into a URL slug: lowercase letters, digits and single hyphens."""
    slug = re.sub(r'[^a-z0-9]+', '-', (raw or "").strip().lower())
    return re.sub(r'-{2,}', '-', slug).strip('-')[:40].strip('-')


def validate_slug(slug: str) -> Optional[str]:
    """Return an error message if the slug can't be used, else None."""
    if not SLUG_REGEX.match(slug or ""):
        return "Link must be 3-40 characters: lowercase letters, numbers and hyphens"
    if slug in RESERVED_SLUGS:
        return "This link is reserved. Please choose another one"
    return None


async def slug_in_use(slug: str, exclude_community_id: Optional[str] = None) -> bool:
    """A link is in use if a community has it now, had it before a rename, or had it before
    being deleted. Old links stay reserved so printed QR codes never lead to someone else."""
    q = {"$or": [{"slug": slug}, {"previous_slugs": slug}]}
    if exclude_community_id:
        q["id"] = {"$ne": exclude_community_id}
    if await db.communities.find_one(q, {"_id": 1}):
        return True
    return bool(await db.deleted_communities.find_one({"$or": [{"slug": slug}, {"previous_slugs": slug}]}, {"_id": 1}))


async def find_community_by_slug(slug: str) -> Optional[dict]:
    """Community for a link, including links it used before a rename."""
    slug = (slug or "").strip().lower()
    if not slug:
        return None
    community = await db.communities.find_one({"slug": slug}, {"_id": 0})
    if not community:
        community = await db.communities.find_one({"previous_slugs": slug}, {"_id": 0})
    return community


async def unique_slug_from(text: str) -> str:
    """Generate an unused, valid slug from a community name (used for migrations/admin)."""
    base = normalize_slug(text)
    if len(base) < 3:
        base = (base + "-community").strip('-')
    if base in RESERVED_SLUGS:
        base = f"{base}-community"
    base = base[:34].strip('-')
    candidate = base
    n = 2
    while await slug_in_use(candidate):
        candidate = f"{base}-{n}"
        n += 1
    return candidate


def community_requires_code(community: dict) -> bool:
    # Communities created before visibility existed all worked with invite codes.
    return (community.get("visibility") or "private") == "private"


def public_community(community: Optional[dict]) -> Optional[dict]:
    """Strip invite codes and private emails from a community before returning it to regular users.

    Codes are only for admins and the community owner; exposing them would let anyone
    join a private community without an invite.
    """
    if not community:
        return community
    result = {k: v for k, v in community.items() if k not in COMMUNITY_SECRET_FIELDS}
    result["visibility"] = community.get("visibility") or "private"
    result["requires_code"] = community_requires_code(community)
    result["read_mode"] = community.get("read_mode") or "everyone"
    # Communities created before languages existed are English
    result["language"] = i18n.normalize_language(community.get("language"))
    result["listed"] = community_is_listed(community)
    result["show_owner"] = bool(community.get("show_owner"))
    # Nobody sees which account made it. The owner can choose to show a free-text name instead.
    result.pop("owner_user_id", None)
    result.pop("owner_name", None)
    label = (community.get("creator_label") or "").strip()
    if result["show_owner"] and label:
        result["creator_label"] = label
    else:
        result.pop("creator_label", None)
    return result


def clean_creator_label(raw: Optional[str]) -> Optional[str]:
    """The free-text name shown on a community (restaurant, @handle). Checked like any public text."""
    label = (raw or "").strip()
    if not label:
        return None
    check_profanity(label)
    return label


def community_is_listed(community: dict) -> bool:
    """Appears in Explore and search: public ones, and private ones whose owner chose to list them."""
    visibility = community.get("visibility") or "private"
    return visibility == "public" or (visibility == "private" and bool(community.get("listed")))


LISTED_QUERY = {"$or": [{"visibility": "public"}, {"visibility": "private", "listed": True}]}


def community_language_clause(language: str) -> dict:
    """Mongo filter for communities in a language (the old ones without the field count as English)."""
    if language == i18n.DEFAULT_LANGUAGE:
        return {"$or": [{"language": language}, {"language": {"$exists": False}}, {"language": None}]}
    return {"language": language}


def owner_community(community: dict) -> dict:
    """Community as shown to its owner (or an admin): includes the access code for private ones."""
    result = public_community(community)
    if community_requires_code(community):
        codes = community.get("access_codes") or ([community["active_code"]] if community.get("active_code") else [])
        result["access_code"] = codes[0] if codes else None
        result["access_codes"] = codes
    result["owner_email"] = community.get("owner_email")
    result["creator_label"] = community.get("creator_label")
    return result


def is_community_owner(user: Optional[dict], community: dict) -> bool:
    return bool(user) and community.get("owner_user_id") == user["id"]


def is_blocked_from_community(user: Optional[dict], community: Optional[dict]) -> bool:
    """Removed by the owner: can't read, post, comment or relate there (app or web)."""
    return bool(user) and bool(community) and user["id"] in (community.get("blocked_user_ids") or [])


async def user_has_community_access(user: Optional[dict], community: Optional[dict]) -> bool:
    """Public/unlisted: everyone. Private: members (entered the code), the owner and admins.
    People the owner removed from the community never have access."""
    if not community:
        return False
    if user and (user.get("role") == "admin" or is_community_owner(user, community)):
        return True
    if is_blocked_from_community(user, community):
        return False
    if not community_requires_code(community):
        return True
    if not user:
        return False
    return bool(await db.community_members.find_one(
        {"user_id": user["id"], "community_id": community["id"]}, {"_id": 1}
    ))


READ_MODES = ("everyone", "owner")


def is_owner_only(community: Optional[dict]) -> bool:
    return bool(community) and community.get("read_mode") == "owner"


async def can_view_problem(user: Optional[dict], problem: dict) -> bool:
    """Who can see a frikt (and its comments): global frikts → everyone; community frikts →
    people with access; suggestion-box communities → only the owner (and the author)."""
    if not (problem.get("is_local") and problem.get("community_id")):
        return True
    if user and (user["id"] == problem.get("user_id") or user.get("role") == "admin"):
        return True
    community = await db.communities.find_one({"id": problem["community_id"]}, {"_id": 0})
    if not community:
        return True
    if is_owner_only(community):
        return is_community_owner(user, community)
    return await user_has_community_access(user, community)


async def get_restricted_community_ids(user: Optional[dict]) -> List[str]:
    """IDs of communities whose frikts must not show up outside the community itself
    (global search, category feeds, other people's profiles) for this viewer:
    every non-public community the viewer hasn't accessed."""
    non_public = await db.communities.find(
        {"visibility": {"$ne": "public"}}, {"_id": 0, "id": 1, "owner_user_id": 1}
    ).to_list(10000)
    # Suggestion boxes: only their owner may see their frikts outside the box itself
    owner_only = await db.communities.find(
        {"read_mode": "owner"}, {"_id": 0, "id": 1, "owner_user_id": 1}
    ).to_list(10000)
    if user and user.get("role") == "admin":
        return []
    owner_only_ids = {c["id"] for c in owner_only if not (user and c.get("owner_user_id") == user["id"])}
    if not non_public:
        return list(owner_only_ids)
    allowed = set()
    if user:
        allowed = {
            m["community_id"] async for m in db.community_members.find(
                {"user_id": user["id"]}, {"_id": 0, "community_id": 1}
            )
        }
        allowed |= {c["id"] for c in non_public if c.get("owner_user_id") == user["id"]}
    return list({c["id"] for c in non_public if c["id"] not in allowed} | owner_only_ids)


async def add_community_access(user_id: str, community_id: str) -> bool:
    """Record that a user has accessed a community. Returns False if it was already recorded."""
    if await db.community_members.find_one({"user_id": user_id, "community_id": community_id}, {"_id": 1}):
        return False
    member = CommunityMember(user_id=user_id, community_id=community_id)
    try:
        await db.community_members.insert_one(member.dict())
    except Exception:
        # unique (user_id, community_id) index: a concurrent request already added it
        return False
    return True


async def find_community_by_code(code: str) -> Optional[dict]:
    normalized_code = (code or "").strip().upper()
    if not normalized_code:
        return None
    return await db.communities.find_one(
        {"$or": [
            {"active_code": normalized_code},
            {"access_codes": normalized_code},
        ]},
        {"_id": 0}
    )


async def community_stats(community: dict) -> dict:
    community["member_count"] = await db.community_members.count_documents({"community_id": community["id"]})
    community["frikt_count"] = await db.problems.count_documents(
        {"community_id": community["id"], "is_local": True, "status": "active"}
    )
    return community


@api_router.post("/communities/join")
@limiter.limit("60/minute;600/hour")
async def join_community(request: Request, data: CommunityJoinCode, user: dict = Depends(require_auth)):
    """Access a community using an invite code (matches any of the community's codes).

    Users can be in many communities now, so this simply adds the community to the user's
    list. (Older app builds handled a 409 "switch?" answer; it is no longer returned.)
    """
    check_person_limit(user["id"], "join_code", (10, 60), (30, 3600))
    guard_code_attempts(request)
    community = await find_community_by_code(data.code)
    if not community:
        code_failed(request)
        raise HTTPException(status_code=404, detail="Invalid community code")

    if not await add_community_access(user["id"], community["id"]):
        raise HTTPException(status_code=400, detail="You are already a member of this community")

    return {"success": True, "community": public_community(community)}

@api_router.post("/communities/switch")
@limiter.limit("60/minute;600/hour")
async def switch_community(request: Request, data: CommunityJoinCode, user: dict = Depends(require_auth)):
    """Kept for older app builds. Communities are no longer exclusive, so "switching" just
    adds the community without removing the others."""
    check_person_limit(user["id"], "join_code", (10, 60), (30, 3600))
    guard_code_attempts(request)
    community = await find_community_by_code(data.code)
    if not community:
        code_failed(request)
        raise HTTPException(status_code=404, detail="Invalid community code")

    await add_community_access(user["id"], community["id"])
    return {"success": True, "community": public_community(community)}

@api_router.delete("/communities/leave")
async def leave_community(user: dict = Depends(require_auth)):
    """Kept for older app builds: leave all communities. New builds use
    DELETE /communities/{community_id}/access to remove a single one."""
    result = await db.community_members.delete_many({"user_id": user["id"]})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="You are not in any community")
    return {"success": True}


@api_router.get("/communities/popular")
async def popular_communities(limit: int = 20):
    """Top public communities by member count. No auth required."""
    limit = max(1, min(limit, 50))
    communities = await db.communities.find({"visibility": "public"}, {"_id": 0}).to_list(500)
    for c in communities:
        c["member_count"] = await db.community_members.count_documents({"community_id": c["id"]})
    communities.sort(key=lambda x: x["member_count"], reverse=True)
    return [public_community(c) for c in communities[:limit]]


@api_router.get("/communities")
async def list_communities(search: Optional[str] = None, language: Optional[Language] = None,
                           user: Optional[dict] = Depends(get_current_user)):
    """List public communities plus, for someone with a session, the ones they accessed or own,
    with stats. Without a session (just looking around) only the public ones."""
    accessed_ids = [
        m["community_id"] async for m in db.community_members.find({"user_id": user["id"]}, {"_id": 0, "community_id": 1})
    ] if user else []
    query = {"$or": [
        {"visibility": "public"},
        {"visibility": "private", "listed": True},
        {"id": {"$in": accessed_ids}},
        *([{"owner_user_id": user["id"]}] if user else []),
    ]}
    if search:
        query["name"] = {"$regex": safe_regex(search), "$options": "i"}
    if language:
        query = {"$and": [query, community_language_clause(language)]}

    communities = await db.communities.find(query, {"_id": 0}).sort("name", 1).to_list(100)

    for c in communities:
        await community_stats(c)

    return [public_community(c) for c in communities]


# ----- Communities v2 (multi-community, visibility, ownership) -----
# These GET routes must stay above /communities/{community_id}.

class CommunityCreate(BaseModel):
    name: str = Field(..., min_length=3, max_length=60)
    description: Optional[str] = Field(None, max_length=280)
    slug: Optional[str] = Field(None, max_length=40)  # generated from the name when empty
    visibility: str = "public"
    read_mode: str = "everyone"  # "everyone" | "owner" (suggestion box)
    prompt: Optional[str] = Field(None, max_length=90)
    access_code: Optional[str] = Field(None, max_length=32)  # private only; generated if empty
    owner_email: Optional[EmailStr] = None  # contact email; defaults to the account email
    language: Optional[Language] = None  # defaults to the owner's language
    listed: Optional[bool] = None  # private only: appear in Explore
    show_owner: Optional[bool] = None  # show a name on the community
    creator_label: Optional[str] = Field(None, max_length=40)  # that name (not tied to the account)


class CommunityUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=3, max_length=60)
    description: Optional[str] = Field(None, max_length=280)
    slug: Optional[str] = Field(None, min_length=3, max_length=40)
    visibility: Optional[str] = None
    read_mode: Optional[str] = None
    prompt: Optional[str] = Field(None, max_length=90)
    access_code: Optional[str] = Field(None, max_length=32)
    owner_email: Optional[EmailStr] = None
    language: Optional[Language] = None
    listed: Optional[bool] = None
    show_owner: Optional[bool] = None
    creator_label: Optional[str] = Field(None, max_length=40)


class CommunityAccessRequest(BaseModel):
    code: Optional[str] = None
    key: Optional[str] = None  # invite key from a link with the code included


def generate_access_code() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no 0/O/1/I to avoid typos
    return ''.join(secrets.choice(alphabet) for _ in range(6))


async def ensure_codes_available(codes: List[str], exclude_community_id: Optional[str] = None):
    query = {"$or": [{"active_code": {"$in": codes}}, {"access_codes": {"$in": codes}}]}
    if exclude_community_id:
        query["id"] = {"$ne": exclude_community_id}
    if await db.communities.find_one(query, {"_id": 1}):
        raise HTTPException(status_code=400, detail="This access code is already used by another community")


MIN_OWNER_CODE_LENGTH = 6


def owner_access_code(code: str) -> str:
    """A code chosen by a community owner: at least 6 characters so it can't be guessed."""
    normalized = normalize_access_code(code)
    if len(normalized) < MIN_OWNER_CODE_LENGTH:
        raise HTTPException(status_code=400, detail=f"The code must be at least {MIN_OWNER_CODE_LENGTH} characters")
    return normalized


def normalize_access_code(code: str) -> str:
    normalized = (code or "").strip().upper()
    if not ACCESS_CODE_REGEX.match(normalized):
        raise HTTPException(
            status_code=400,
            detail="Access code must be 4-32 characters: letters, numbers and underscore"
        )
    return normalized


async def get_owned_community_or_403(community_id: str, user: dict) -> dict:
    community = await db.communities.find_one({"id": community_id}, {"_id": 0})
    if not community:
        raise HTTPException(status_code=404, detail="Community not found")
    if not (is_community_owner(user, community) or user.get("role") == "admin"):
        raise HTTPException(status_code=403, detail="Only the community owner can do this")
    return community


@api_router.get("/communities/mine")
async def my_communities(user: dict = Depends(require_auth)):
    """Every community the user has accessed or owns (newest first), with stats and role."""
    memberships = await db.community_members.find(
        {"user_id": user["id"]}, {"_id": 0}
    ).sort("joined_at", -1).to_list(500)
    joined_at = {m["community_id"]: m.get("joined_at") for m in memberships}
    ids = list(joined_at.keys())
    communities = await db.communities.find(
        {"$or": [{"id": {"$in": ids}}, {"owner_user_id": user["id"]}]}, {"_id": 0}
    ).to_list(500)
    result = []
    for c in communities:
        await community_stats(c)
        owner = is_community_owner(user, c)
        item = owner_community(c) if owner else public_community(c)
        item["is_owner"] = owner
        item["joined_at"] = joined_at.get(c["id"])
        result.append(item)
    result.sort(key=lambda c: c.get("joined_at") or c.get("created_at") or datetime.min, reverse=True)
    return result


@api_router.get("/communities/owned")
async def owned_communities(user: dict = Depends(require_auth)):
    """Communities the user owns ("My communities" in the profile)."""
    communities = await db.communities.find(
        {"owner_user_id": user["id"]}, {"_id": 0}
    ).sort("created_at", -1).to_list(100)
    return [owner_community(await community_stats(c)) for c in communities]


@api_router.get("/communities/explore")
async def explore_communities(search: Optional[str] = None, limit: int = 30, skip: int = 0,
                              language: Optional[Language] = None, user: dict = Depends(get_current_user)):
    """Public communities and private ones that chose to be listed (unlisted never appear here). ?language=es keeps only
    that language; without it, everything is listed with the language of the person asking first."""
    limit = max(1, min(limit, 50))
    query = dict(LISTED_QUERY)
    if search and search.strip():
        query["$or"] = [
            {"name": {"$regex": safe_regex(search), "$options": "i"}},
            {"description": {"$regex": safe_regex(search), "$options": "i"}},
        ]
    if language:
        query = {"$and": [query, community_language_clause(language)]}
    communities = await db.communities.find(query, {"_id": 0}).to_list(500)
    for c in communities:
        await community_stats(c)
    mine = i18n.current_language()
    communities.sort(key=lambda c: (i18n.normalize_language(c.get("language")) == mine,
                                    c["member_count"] + c["frikt_count"]), reverse=True)
    accessed = set()
    if user:
        accessed = {m["community_id"] async for m in db.community_members.find({"user_id": user["id"]}, {"_id": 0, "community_id": 1})}
    result = []
    for c in communities[skip:skip + limit]:
        item = public_community(c)
        item["has_access"] = c["id"] in accessed
        result.append(item)
    return result


@api_router.get("/communities/slug-available")
async def slug_available(slug: str, user: dict = Depends(require_auth)):
    """Check whether a community link (frikt.com/<slug>) can be used."""
    normalized = normalize_slug(slug)
    error = validate_slug(normalized)
    if not error and await slug_in_use(normalized):
        error = "This link is already taken"
    return {"slug": normalized, "available": error is None, "reason": i18n.translate_error(error) if error else None}


@api_router.get("/communities/by-slug/{slug}")
async def get_community_by_slug(slug: str, user: dict = Depends(get_current_user)):
    """Open a community from its link. Private communities only reveal their name until
    the user has access."""
    community = await find_community_by_slug(slug)
    if not community:
        raise HTTPException(status_code=404, detail="Community not found")
    has_access = await user_has_community_access(user, community)
    if not has_access:
        return {
            "id": community["id"], "slug": community["slug"], "name": community["name"],
            "avatar_url": community.get("avatar_url"), "visibility": "private",
            "requires_code": True, "has_access": False, "is_owner": False,
        }
    await community_stats(community)
    owner = is_community_owner(user, community)
    item = owner_community(community) if owner else public_community(community)
    item["has_access"] = True
    item["is_owner"] = owner
    item["is_member"] = bool(user) and bool(await db.community_members.find_one(
        {"user_id": user["id"], "community_id": community["id"]}, {"_id": 1}))
    return item


@api_router.post("/communities")
@limiter.limit("30/hour;150/day")
async def create_community(request: Request, data: CommunityCreate, user: dict = Depends(require_auth)):
    """Create a community. The creator becomes its owner and gets frikt.com/<slug>."""
    if user.get("is_guest"):
        # The owner needs a way back in and a place to get the weekly summary
        raise HTTPException(status_code=403, detail="Save your account to create a community")
    check_person_limit(user["id"], "create_community", (15, 3600), (30, 86400))
    is_admin_user = user.get("role") == "admin"
    if not is_admin_user:
        owned = await db.communities.count_documents({"owner_user_id": user["id"]})
        if owned >= MAX_COMMUNITIES_PER_USER:
            raise HTTPException(status_code=400, detail=f"You can own up to {MAX_COMMUNITIES_PER_USER} communities")

    name = data.name.strip()
    description = (data.description or "").strip() or None
    prompt = (data.prompt or "").strip() or None
    check_profanity(name, description, prompt)
    if len(name) < 3:
        raise HTTPException(status_code=400, detail="Name must be at least 3 characters")

    visibility = (data.visibility or "").strip().lower()
    if visibility not in COMMUNITY_VISIBILITIES:
        raise HTTPException(status_code=400, detail="Visibility must be public, unlisted or private")

    read_mode = (data.read_mode or "everyone").strip().lower()
    if read_mode not in READ_MODES:
        raise HTTPException(status_code=400, detail="Who can read must be everyone or owner")

    if data.slug and data.slug.strip():
        slug = normalize_slug(data.slug)
        error = validate_slug(slug)
        if error:
            raise HTTPException(status_code=400, detail=error)
        check_profanity(slug.replace("-", " "))
        if await slug_in_use(slug):
            raise HTTPException(status_code=409, detail="This link is already taken")
    else:
        # Quick create: just a name, the link is generated (and made unique)
        slug = await unique_slug_from(name)

    if visibility == "private":
        code = owner_access_code(data.access_code) if data.access_code else generate_access_code()
        await ensure_codes_available([code])
    else:
        # Public/unlisted communities don't use a code. A random internal one keeps the
        # unique active_code index (and older admin tools) happy and can't be guessed.
        code = "INT_" + secrets.token_hex(12).upper()

    owner_email = (data.owner_email or user.get("email") or "").lower().strip()
    community = Community(
        name=name,
        active_code=code,
        access_codes=[code] if visibility == "private" else [],
        moderator_email=owner_email,
        slug=slug,
        description=description,
        visibility=visibility,
        owner_user_id=user["id"],
        owner_email=owner_email,
        read_mode=read_mode,
        prompt=prompt,
        language=i18n.normalize_language(data.language or user.get("language")),
        listed=bool(data.listed) and visibility == "private",
        show_owner=bool(data.show_owner),
        creator_label=clean_creator_label(data.creator_label),
    )
    if community.show_owner and not community.creator_label:
        raise HTTPException(status_code=400, detail="Add the name to show on the community")
    doc = community.dict()
    try:
        # insert a copy: the driver adds Mongo's _id to the dict it inserts
        await db.communities.insert_one(dict(doc))
    except Exception:
        raise HTTPException(status_code=409, detail="This link is already taken")
    await add_community_access(user["id"], community.id)
    logger.info(f"Community created: {slug} by user {user['id']} ({visibility})")
    result = owner_community(await community_stats(doc))
    result["is_owner"] = True
    return result


@api_router.patch("/communities/{community_id}")
async def update_community(community_id: str, data: CommunityUpdate, user: dict = Depends(require_auth)):
    """Edit a community (owner or admin)."""
    community = await get_owned_community_or_403(community_id, user)
    updates = {}
    if data.language is not None:
        updates["language"] = data.language
    if data.name is not None:
        name = data.name.strip()
        check_profanity(name)
        if len(name) < 3:
            raise HTTPException(status_code=400, detail="Name must be at least 3 characters")
        updates["name"] = name
    if data.description is not None:
        description = data.description.strip()
        check_profanity(description)
        updates["description"] = description or None
    if data.slug is not None:
        slug = normalize_slug(data.slug)
        if slug != community.get("slug"):
            error = validate_slug(slug)
            if error:
                raise HTTPException(status_code=400, detail=error)
            check_profanity(slug.replace("-", " "))
            if await slug_in_use(slug, exclude_community_id=community_id):
                raise HTTPException(status_code=409, detail="This link is already taken")
            updates["slug"] = slug
            # Keep the old link working (it may be printed on a QR code)
            old_slug = community.get("slug")
            if old_slug:
                previous = [x for x in (community.get("previous_slugs") or []) if x != slug]
                if old_slug not in previous:
                    previous.append(old_slug)
                updates["previous_slugs"] = previous[-10:]
    new_visibility = community.get("visibility") or "private"
    if data.visibility is not None:
        new_visibility = data.visibility.strip().lower()
        if new_visibility not in COMMUNITY_VISIBILITIES:
            raise HTTPException(status_code=400, detail="Visibility must be public, unlisted or private")
        updates["visibility"] = new_visibility
    if new_visibility == "private":
        if data.access_code:
            code = owner_access_code(data.access_code)
            await ensure_codes_available([code], exclude_community_id=community_id)
            updates["active_code"] = code
            updates["access_codes"] = [code]
        elif not community.get("access_codes") or str(community.get("active_code", "")).startswith("INT_"):
            # Becoming private without a code: generate one so the owner can share it
            code = generate_access_code()
            await ensure_codes_available([code], exclude_community_id=community_id)
            updates["active_code"] = code
            updates["access_codes"] = [code]
    if new_visibility != "private" or "active_code" in updates:
        # A new code (or no code at all) makes old "code included" links stop working
        updates["invite_key"] = None
    if data.prompt is not None:
        prompt = data.prompt.strip()
        check_profanity(prompt)
        updates["prompt"] = prompt or None
    if data.read_mode is not None:
        read_mode = data.read_mode.strip().lower()
        if read_mode not in READ_MODES:
            raise HTTPException(status_code=400, detail="Who can read must be everyone or owner")
        updates["read_mode"] = read_mode
    if data.listed is not None:
        updates["listed"] = bool(data.listed)
    if data.show_owner is not None:
        updates["show_owner"] = bool(data.show_owner)
    if data.creator_label is not None:
        updates["creator_label"] = clean_creator_label(data.creator_label)
    if updates.get("show_owner", community.get("show_owner")) and not updates.get("creator_label", community.get("creator_label")):
        raise HTTPException(status_code=400, detail="Add the name to show on the community")
    if new_visibility != "private":
        updates["listed"] = False  # only private communities use it (public ones always appear)
    if data.owner_email is not None:
        updates["owner_email"] = data.owner_email.lower().strip()
        updates["moderator_email"] = updates["owner_email"]
    if updates:
        updates["updated_at"] = datetime.utcnow()
        await db.communities.update_one({"id": community_id}, {"$set": updates})
    updated = await db.communities.find_one({"id": community_id}, {"_id": 0})
    result = owner_community(await community_stats(updated))
    result["is_owner"] = is_community_owner(user, updated)
    return result


@api_router.post("/communities/{community_id}/access")
@limiter.limit("60/minute;600/hour")
async def access_community(request: Request, community_id: str, data: CommunityAccessRequest,
                           user: dict = Depends(require_auth)):
    """Add a community to the user's list. Private communities need their access code."""
    check_person_limit(user["id"], "access_community", (30, 60), (200, 3600))
    community = await db.communities.find_one({"id": community_id}, {"_id": 0})
    if not community:
        raise HTTPException(status_code=404, detail="Community not found")
    if is_blocked_from_community(user, community) and not is_community_owner(user, community):
        raise HTTPException(status_code=403, detail="You were removed from this community")
    if not await user_has_community_access(user, community):
        guard_code_attempts(request, community["id"])
        code = (data.code or "").strip().upper()
        codes = community.get("access_codes") or [community.get("active_code")]
        key_ok = bool(data.key) and bool(community.get("invite_key")) and secrets.compare_digest(data.key, community["invite_key"])
        if not key_ok and (not code or code not in codes):
            code_failed(request, community["id"])
            raise HTTPException(status_code=403, detail="Invalid access code")
    await add_community_access(user["id"], community_id)
    item = public_community(await community_stats(community))
    item["has_access"] = True
    item["is_owner"] = is_community_owner(user, community)
    return item


@api_router.delete("/communities/{community_id}/access")
async def remove_community_access(community_id: str, user: dict = Depends(require_auth)):
    """Remove a community from the user's list (owners keep ownership)."""
    result = await db.community_members.delete_many({"user_id": user["id"], "community_id": community_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="This community is not in your list")
    return {"success": True}


@api_router.delete("/communities/{community_id}")
async def delete_community(community_id: str, user: dict = Depends(require_auth)):
    """Delete a community (owner or admin). Its link stops working and its frikts are hidden
    for everyone; nothing is erased for good (kept in deleted_communities for recovery)."""
    community = await get_owned_community_or_403(community_id, user)
    archived = {**community, "deleted_at": datetime.utcnow(), "deleted_by": user["id"]}
    await db.deleted_communities.insert_one(dict(archived))
    hidden = await db.problems.update_many(
        {"community_id": community_id, "status": "active"},
        {"$set": {"status": "removed", "is_hidden": True, "removed_reason": "community_deleted"}}
    )
    await db.community_members.delete_many({"community_id": community_id})
    await db.communities.delete_one({"id": community_id})
    if user.get("role") == "admin" and not is_community_owner(user, community):
        await log_admin_action(user, "delete_community", "community", community_id, {"name": community.get("name")})
    logger.info(f"Community {community.get('slug')} deleted by {user['id']} ({hidden.modified_count} frikts hidden)")
    return {"success": True, "hidden_frikts": hidden.modified_count}


# ---------- Owner moderation ----------

class OwnerRemoveFriktRequest(BaseModel):
    block_author: bool = False


async def block_from_community(community: dict, target_user_id: str):
    if target_user_id == community.get("owner_user_id"):
        raise HTTPException(status_code=400, detail="You can't remove the owner")
    await db.communities.update_one({"id": community["id"]}, {"$addToSet": {"blocked_user_ids": target_user_id}})
    await db.community_members.delete_many({"user_id": target_user_id, "community_id": community["id"]})


@api_router.post("/communities/{community_id}/frikts/{problem_id}/remove")
@limiter.limit("300/minute")
async def owner_remove_frikt(request: Request, community_id: str, problem_id: str, data: OwnerRemoveFriktRequest,
                             user: dict = Depends(require_auth)):
    """The community owner hides a frikt posted in their community (optionally removing its
    author from the community too). Kept in the database, like admin removals."""
    community = await get_owned_community_or_403(community_id, user)
    problem = await db.problems.find_one({"id": problem_id, "community_id": community_id}, {"_id": 0})
    if not problem:
        raise HTTPException(status_code=404, detail="Frikt not found in this community")
    await db.problems.update_one({"id": problem_id}, {"$set": {
        "status": "removed", "is_hidden": True, "removed_reason": "community_owner",
        "removed_by": user["id"], "removed_at": datetime.utcnow(),
    }})
    blocked = False
    if data.block_author and problem["user_id"] != user["id"]:
        await block_from_community(community, problem["user_id"])
        blocked = True
    logger.info(f"Frikt {problem_id} removed from community {community.get('slug')} by {user['id']} (blocked author: {blocked})")
    return {"success": True, "author_removed": blocked}


@api_router.get("/communities/{community_id}/members")
async def owner_list_members(community_id: str, user: dict = Depends(require_auth)):
    """Members and removed people, for the owner."""
    community = await get_owned_community_or_403(community_id, user)
    memberships = await db.community_members.find({"community_id": community_id}, {"_id": 0}).sort("joined_at", -1).to_list(5000)
    blocked_ids = community.get("blocked_user_ids") or []
    ids = list({m["user_id"] for m in memberships} | set(blocked_ids))
    users = {u["id"]: u async for u in db.users.find(
        {"id": {"$in": ids}}, {"_id": 0, "id": 1, "displayName": 1, "name": 1, "avatarUrl": 1, "is_guest": 1})}
    def person(uid, extra):
        u = users.get(uid) or {}
        return {"user_id": uid, "name": u.get("displayName") or u.get("name") or "Someone",
                "avatar_url": u.get("avatarUrl"), "is_guest": bool(u.get("is_guest")),
                "is_owner": uid == community.get("owner_user_id"), **extra}
    return {
        "members": [person(m["user_id"], {"joined_at": m.get("joined_at")}) for m in memberships],
        "removed": [person(uid, {}) for uid in blocked_ids],
    }


@api_router.delete("/communities/{community_id}/members/{member_id}")
async def owner_remove_member(community_id: str, member_id: str, user: dict = Depends(require_auth)):
    """Remove someone from the community. They can't come back with the link or code."""
    community = await get_owned_community_or_403(community_id, user)
    await block_from_community(community, member_id)
    logger.info(f"User {member_id} removed from community {community.get('slug')} by {user['id']}")
    return {"success": True}


@api_router.post("/communities/{community_id}/members/{member_id}/restore")
async def owner_restore_member(community_id: str, member_id: str, user: dict = Depends(require_auth)):
    """Undo a removal: they can join again (they're not added back automatically)."""
    await get_owned_community_or_403(community_id, user)
    await db.communities.update_one({"id": community_id}, {"$pull": {"blocked_user_ids": member_id}})
    return {"success": True}


DASHBOARD_STOPWORDS = set("""
a an the and or but if then so to of in on at for from by with without about into over under again
is are was were be been being am do does did done have has had having i me my mine you your yours we
our us they them their it its this that these those there here what which who whom whose when where
why how all any each every some no not only very too can cant could would should will wont just
also than more most less much many such get got gets getting make makes made really always never
dont doesnt didnt isnt arent wasnt im ive youre theyre its thats theres one two people thing things
like even still because while after before during until every everyone someone something nothing
""".split())


def top_words(titles: List[str], limit: int = 10) -> List[dict]:
    """Most repeated meaningful words across frikts (a simple first look at themes)."""
    counts: dict = {}
    for title in titles:
        seen = set()
        for word in re.findall(r"[a-zA-Z\u00C0-\u024F']+", (title or "").lower()):
            word = word.strip("'")
            if len(word) < 4 or word in DASHBOARD_STOPWORDS or word in seen:
                continue
            seen.add(word)  # count each word once per frikt
            counts[word] = counts.get(word, 0) + 1
    ranked = sorted(((w, c) for w, c in counts.items() if c >= 2), key=lambda x: (-x[1], x[0]))
    return [{"word": w, "count": c} for w, c in ranked[:limit]]


WIDGET_TOKEN_EXPIRE_DAYS = 60


@api_router.post("/communities/{community_id}/widget-token")
async def community_widget_token(community_id: str, user: dict = Depends(require_auth)):
    """A read-only key the iPhone widget uses to show the top frikts of a community the person is in.
    It cannot be used to sign in or to do anything else, only to read this one community's list."""
    community = await db.communities.find_one({"id": community_id}, {"_id": 0})
    if not community:
        raise HTTPException(status_code=404, detail="Community not found")
    if not await user_has_community_access(user, community):
        raise HTTPException(status_code=403, detail="Enter this community's access code first")
    expire = datetime.utcnow() + timedelta(days=WIDGET_TOKEN_EXPIRE_DAYS)
    # No "sub" claim on purpose: get_current_user would otherwise treat it as a login token
    token = jwt.encode({"type": "widget", "cid": community_id, "uid": user["id"], "exp": expire}, SECRET_KEY, algorithm=ALGORITHM)
    return {"token": token}


@api_router.get("/widget/communities/{community_id}/frikts")
@limiter.limit("240/hour")
async def widget_community_frikts(community_id: str, request: Request, sort: str = "top", limit: int = 3,
                                  credentials: HTTPAuthorizationCredentials = Depends(security)):
    """What the widget shows: the top (or newest) frikts of one community, with a widget key."""
    if not credentials:
        raise HTTPException(status_code=401, detail="Not authenticated")
    try:
        payload = jwt.decode(credentials.credentials, SECRET_KEY, algorithms=[ALGORITHM])
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Not authenticated")
    if payload.get("type") != "widget" or payload.get("cid") != community_id:
        raise HTTPException(status_code=401, detail="Not authenticated")
    user = await db.users.find_one({"id": payload.get("uid")})
    community = await db.communities.find_one({"id": community_id}, {"_id": 0})
    if not user or user.get("status") == "banned" or not community:
        raise HTTPException(status_code=401, detail="Not authenticated")
    # Access is checked every time: leaving the community or being removed stops the widget
    if not await user_has_community_access(user, community):
        raise HTTPException(status_code=403, detail="Enter this community's access code first")
    if is_owner_only(community) and not is_community_owner(user, community):
        return []  # suggestion box: only the owner reads it
    limit = max(1, min(limit, 5))
    query = {"community_id": community_id, "is_local": True, "is_hidden": False, "status": "active"}
    shadowbanned = await get_shadowbanned_user_ids()
    if shadowbanned:
        query["user_id"] = {"$nin": shadowbanned}
    order = [("relates_count", -1), ("created_at", -1)] if sort == "top" else [("created_at", -1)]
    problems = await db.problems.find(query, {"_id": 0, "id": 1, "title": 1, "relates_count": 1}).sort(order).limit(limit).to_list(limit)
    return [{"id": p["id"], "title": p["title"], "relates_count": p.get("relates_count", 0)} for p in problems]


@api_router.get("/communities/{community_id}/dashboard")
async def community_dashboard(community_id: str, days: int = 90, limit: int = 50, skip: int = 0, sort: str = "new",
                              user: dict = Depends(require_auth)):
    """Owner dashboard: what keeps repeating (top frikts, repeated words), this week vs last
    week, participants, frikts per day and the latest frikts."""
    community = await get_owned_community_or_403(community_id, user)
    days = max(1, min(days, 365))
    limit = max(1, min(limit, 100))
    now = datetime.utcnow()
    base = {"community_id": community_id, "is_local": True, "status": "active"}

    all_frikts = await db.problems.find(
        base, {"_id": 0, "id": 1, "title": 1, "created_at": 1, "relates_count": 1, "comments_count": 1,
               "user_id": 1, "user_name": 1, "source": 1, "category_id": 1}
    ).to_list(100000)
    total_frikts = len(all_frikts)
    total_relates = sum((p.get("relates_count") or 0) for p in all_frikts)
    since = now - timedelta(days=days)
    in_period = [p for p in all_frikts if p.get("created_at") and p["created_at"] >= since]

    per_day: dict = {}
    for p in in_period:
        day = p["created_at"].strftime("%Y-%m-%d")
        per_day[day] = per_day.get(day, 0) + 1

    ids = [p["id"] for p in all_frikts]
    relates = await db.relates.find(
        {"problem_id": {"$in": ids}}, {"_id": 0, "user_id": 1, "created_at": 1}
    ).to_list(500000) if ids else []

    week_ago, two_weeks_ago = now - timedelta(days=7), now - timedelta(days=14)
    def count_between(items, start, end):
        return sum(1 for x in items if x.get("created_at") and start <= x["created_at"] < end)

    participants = {p.get("user_id") for p in in_period}
    participants |= {r.get("user_id") for r in relates if r.get("created_at") and r["created_at"] >= since}
    participants.discard(None)

    def item(p):
        return {
            "id": p["id"], "title": p["title"], "created_at": p.get("created_at"),
            "relates_count": p.get("relates_count", 0), "comments_count": p.get("comments_count", 0),
            "author_name": p.get("user_name"), "source": p.get("source", "app"),
        }

    top = sorted(in_period, key=lambda p: (-(p.get("relates_count") or 0), -(p.get("comments_count") or 0)))
    cat_counts: dict = {}
    for p in in_period:
        cat_counts[p.get("category_id") or "local"] = cat_counts.get(p.get("category_id") or "local", 0) + 1
    by_category = [
        {"id": cid, "name": "Uncategorized" if cid == "local" else CATEGORY_NAMES.get(cid, cid.title()), "count": n}
        for cid, n in sorted(cat_counts.items(), key=lambda x: -x[1])
    ]
    recent = sorted(all_frikts, key=lambda p: p.get("created_at") or datetime.min, reverse=True)
    if sort == "top":
        # Most related first (then most commented), newest first among equals
        recent = sorted(recent, key=lambda p: (-(p.get("relates_count") or 0), -(p.get("comments_count") or 0)))

    return {
        "community": owner_community(await community_stats(community)),
        "share_url": f"https://frikt.com/{community.get('slug')}",
        "total_frikts": total_frikts,
        "total_relates": total_relates,
        "period_days": days,
        "period_frikts": len(in_period),
        "period_relates": sum(1 for r in relates if r.get("created_at") and r["created_at"] >= since),
        "participants": len(participants),
        "this_week": {"frikts": count_between(all_frikts, week_ago, now + timedelta(seconds=1)),
                      "relates": count_between(relates, week_ago, now + timedelta(seconds=1))},
        "last_week": {"frikts": count_between(all_frikts, two_weeks_ago, week_ago),
                      "relates": count_between(relates, two_weeks_ago, week_ago)},
        "top_frikts": [item(p) for p in top[:5] if (p.get("relates_count") or 0) > 0 or (p.get("comments_count") or 0) > 0],
        "top_words": top_words([p["title"] for p in in_period]),
        "by_category": by_category,
        "frikts_by_date": [{"date": d, "count": per_day[d]} for d in sorted(per_day, reverse=True)],
        "frikts": [item(p) for p in recent[skip:skip + limit]],
    }


@api_router.get("/communities/me")
async def get_my_community(user: dict = Depends(require_auth)):
    """Kept for older app builds that show a single community: the most recently accessed one.
    New builds use GET /communities/mine."""
    membership = await db.community_members.find_one(
        {"user_id": user["id"]}, {"_id": 0}, sort=[("joined_at", -1)]
    )
    if not membership:
        return None
    
    community = await db.communities.find_one({"id": membership["community_id"]}, {"_id": 0})
    if not community:
        return None
    
    community["member_count"] = await db.community_members.count_documents({"community_id": community["id"]})
    community["frikt_count"] = await db.problems.count_documents({"community_id": community["id"], "is_local": True, "status": "active"})
    community["joined_at"] = membership.get("joined_at")
    
    return public_community(community)

@api_router.get("/communities/{community_id}")
async def get_community(community_id: str, user: dict = Depends(get_current_user)):
    """Get a specific community with stats."""
    community = await db.communities.find_one({"id": community_id}, {"_id": 0})
    if not community:
        raise HTTPException(status_code=404, detail="Community not found")
    
    community["member_count"] = await db.community_members.count_documents({"community_id": community_id})
    community["frikt_count"] = await db.problems.count_documents({"community_id": community_id, "is_local": True, "status": "active"})
    
    community["has_access"] = await user_has_community_access(user, community)
    community["is_owner"] = is_community_owner(user, community)
    await community_stats(community)
    if user:
        membership = await db.community_members.find_one({"user_id": user["id"], "community_id": community_id})
        community["is_member"] = membership is not None
        
        pending_request = await db.community_join_requests.find_one({
            "user_id": user["id"],
            "community_id": community_id,
            "status": "pending",
            "expires_at": {"$gte": datetime.utcnow()}
        })
        community["has_pending_request"] = pending_request is not None
    else:
        community["is_member"] = False
        community["has_pending_request"] = False
    
    # The owner (and admins) need the access code and contact email to manage it
    if community["is_owner"] or (user and user.get("role") == "admin"):
        # Admins see the same screen as the owner (insights, members, edit, delete)
        community["is_owner"] = True
        return owner_community(community)
    return public_community(community)

@api_router.post("/community-requests")
async def create_community_request(data: CommunityRequestCreate, user: dict = Depends(require_auth)):
    """Request creation of a new local community."""
    request = CommunityRequest(
        email=data.email,
        community_name=data.community_name,
        description=data.description
    )
    await db.community_requests.insert_one(request.dict())
    return {"success": True, "message": "Request submitted. We'll review it soon."}

@api_router.post("/communities/{community_id}/request-join")
@limiter.limit("20/hour")
async def request_join_community(request: Request, community_id: str, data: CommunityJoinRequestCreate, user: dict = Depends(require_auth)):
    """Ask the owner of a private community for access. The owner gets a notification and
    approves or declines it (GET/POST /communities/{id}/access-requests)."""
    community = await db.communities.find_one({"id": community_id})
    if not community:
        raise HTTPException(status_code=404, detail="Community not found")
    if not community_requires_code(community):
        raise HTTPException(status_code=400, detail="This community doesn't need a request")
    if is_blocked_from_community(user, community):
        raise HTTPException(status_code=403, detail="You were removed from this community")
    if await db.community_members.find_one({"user_id": user["id"], "community_id": community_id}):
        raise HTTPException(status_code=400, detail="You are already a member of this community")
    if await db.community_join_requests.find_one({
        "user_id": user["id"], "community_id": community_id, "status": "pending", "expires_at": {"$gte": datetime.utcnow()}
    }):
        raise HTTPException(status_code=400, detail="You already have a pending request for this community")
    message = (data.message or "").strip()[:300] or None
    if message:
        check_profanity(message)
    join_request = CommunityJoinRequest(user_id=user["id"], user_email=user.get("email") or "", community_id=community_id, message=message)
    join_request.expires_at = datetime.utcnow() + timedelta(days=30)
    await db.community_join_requests.insert_one(join_request.dict())
    owner_id = community.get("owner_user_id")
    if owner_id:
        lang = await user_language(owner_id)
        who = public_name(user)
        text = i18n.t("notif.access_request.message", lang, name=who, community=community["name"])
        await db.notifications.insert_one({"id": str(uuid.uuid4()), "user_id": owner_id, "type": "access_request",
                                           "message": text, "community_id": community_id, "is_read": False, "created_at": datetime.utcnow()})
        settings = await db.notification_settings.find_one({"user_id": owner_id}) or {}
        if settings.get("push_notifications") is not False:
            await send_notification_to_user(owner_id, i18n.t("notif.access_request.title", lang, community=community["name"]), text,
                                            {"type": "access_request", "communityId": community_id})
    return {"success": True, "message": "Join request submitted"}


@api_router.get("/communities/{community_id}/access-requests")
async def owner_list_access_requests(community_id: str, user: dict = Depends(require_auth)):
    """People waiting for the owner to let them into a private community."""
    await get_owned_community_or_403(community_id, user)
    pending = await db.community_join_requests.find(
        {"community_id": community_id, "status": "pending", "expires_at": {"$gte": datetime.utcnow()}}, {"_id": 0}
    ).sort("created_at", -1).to_list(200)
    users = {u["id"]: u async for u in db.users.find({"id": {"$in": [r["user_id"] for r in pending]}},
                                                      {"_id": 0, "id": 1, "displayName": 1, "name": 1, "avatarUrl": 1})}
    return [{"id": r["id"], "user_id": r["user_id"], "message": r.get("message"), "created_at": r.get("created_at"),
             "name": (users.get(r["user_id"]) or {}).get("displayName") or (users.get(r["user_id"]) or {}).get("name") or "Someone",
             "avatar_url": (users.get(r["user_id"]) or {}).get("avatarUrl")} for r in pending]


@api_router.post("/communities/{community_id}/access-requests/{request_id}/{decision}")
async def owner_decide_access_request(community_id: str, request_id: str, decision: str, user: dict = Depends(require_auth)):
    """Approve (the person joins) or decline a request."""
    community = await get_owned_community_or_403(community_id, user)
    if decision not in ("approve", "decline"):
        raise HTTPException(status_code=404, detail="Not found")
    req = await db.community_join_requests.find_one({"id": request_id, "community_id": community_id, "status": "pending"}, {"_id": 0})
    if not req:
        raise HTTPException(status_code=404, detail="Request not found")
    if decision == "approve":
        if req["user_id"] in (community.get("blocked_user_ids") or []):
            raise HTTPException(status_code=400, detail="This person was removed from the community")
        await add_community_access(req["user_id"], community_id)
        await db.community_join_requests.update_one({"id": request_id}, {"$set": {"status": "approved", "decided_at": datetime.utcnow()}})
        lang = await user_language(req["user_id"])
        text = i18n.t("notif.access_approved.message", lang, community=community["name"])
        await db.notifications.insert_one({"id": str(uuid.uuid4()), "user_id": req["user_id"], "type": "access_approved",
                                           "message": text, "community_id": community_id, "is_read": False, "created_at": datetime.utcnow()})
        settings = await db.notification_settings.find_one({"user_id": req["user_id"]}) or {}
        if settings.get("push_notifications") is not False:
            await send_notification_to_user(req["user_id"], i18n.t("notif.access_approved.title", lang, community=community["name"]), text,
                                            {"type": "access_approved", "communityId": community_id})
    else:
        await db.community_join_requests.update_one({"id": request_id}, {"$set": {"status": "declined", "decided_at": datetime.utcnow()}})
    return {"success": True, "status": "approved" if decision == "approve" else "declined"}

# ===================== WEB COMMUNITY PAGES (frikt.com/<slug>) =====================
#
# Web visitors don't log in. The first time they post or relate, the server creates a
# *guest* user for that browser with a generated name (e.g. "Flower590") and returns a
# long-lived guest token that the page keeps in localStorage. Guests are real users in
# the database, so their frikts and relates are the same objects the app shows; but guest
# tokens are rejected by every app endpoint (see get_current_user) and guests can't log in.
# The visitor's IP is only used for rate limiting; it's never stored.

GUEST_TOKEN_EXPIRE_DAYS = 365
COMMUNITY_ACCESS_TOKEN_EXPIRE_DAYS = 30
GUEST_DAILY_POST_LIMIT = 10

GUEST_NAME_WORDS = [
    "Flower", "River", "Maple", "Comet", "Pebble", "Cloud", "Willow", "Breeze", "Ember", "Coral",
    "Meadow", "Falcon", "Otter", "Cedar", "Lotus", "Harbor", "Canyon", "Aurora", "Jasper", "Juniper",
    "Sparrow", "Tide", "Orchid", "Fern", "Summit", "Lagoon", "Nova", "Birch", "Robin", "Sage",
    "Clover", "Dune", "Echo", "Glacier", "Hazel", "Iris", "Koala", "Lark", "Mango", "Nectar",
    "Olive", "Panda", "Quartz", "Raven", "Saffron", "Tulip", "Velvet", "Wren", "Yarrow", "Zephyr",
]


async def generate_guest_name() -> str:
    """A friendly, unique display name like "Flower590" (max 20 chars)."""
    for _ in range(25):
        name = f"{secrets.choice(GUEST_NAME_WORDS)}{secrets.randbelow(900) + 100}"
        if not await db.users.find_one({"normalizedDisplayName": name.lower()}, {"_id": 1}):
            return name
    # Extremely unlikely fallback: widen the number range
    return f"{secrets.choice(GUEST_NAME_WORDS)}{secrets.randbelow(900000) + 100000}"


async def create_guest_user(source: str = "web", language: Optional[str] = None) -> dict:
    name = await generate_guest_name()
    guest_id = str(uuid.uuid4())
    guest = {
        "id": guest_id,
        # Placeholder address: ".invalid" can never be registered or used to log in
        "email": f"guest-{guest_id}@guest.frikt.invalid",
        "name": name,
        "displayName": name,
        "normalizedDisplayName": name.lower(),
        "generated_name": name,
        "created_via": source,  # "web" | "app"
        "language": resolve_language(language),  # what the app/website was showing at that moment
        "is_guest": True,
        "role": "user",
        "status": "active",
        "created_at": datetime.utcnow(),
        "onboarding_completed": True,
        "followed_categories": [],
        "followed_problems": [],
        "saved_problems": [],
    }
    await db.users.insert_one(guest)
    return guest


def create_guest_token(guest_id: str) -> str:
    expire = datetime.utcnow() + timedelta(days=GUEST_TOKEN_EXPIRE_DAYS)
    return jwt.encode({"sub": guest_id, "guest": True, "exp": expire}, SECRET_KEY, algorithm=ALGORITHM)


async def get_guest_from_credentials(credentials: Optional[HTTPAuthorizationCredentials]) -> Optional[dict]:
    """The guest user behind a web guest token, or None (missing/invalid/not a guest)."""
    if not credentials:
        return None
    try:
        payload = jwt.decode(credentials.credentials, SECRET_KEY, algorithms=[ALGORITHM])
    except jwt.PyJWTError:
        return None
    if not payload.get("guest") or not payload.get("sub"):
        return None
    guest = await db.users.find_one({"id": payload["sub"], "is_guest": True, "status": {"$ne": "merged"}})
    return guest


# New web guest identities per IP per hour. Stops one person from clearing their browser
# over and over to relate many times (or dodge the daily post limit), while still letting
# a group on the same Wi-Fi (a gym, an office) take part. Kept in memory only: the IP is
# never stored.
GUEST_CREATIONS_PER_IP_PER_HOUR = int(os.environ.get("GUEST_CREATIONS_PER_IP_PER_HOUR", "120"))
_guest_creations: dict = {}


def allow_new_guest(ip: str) -> bool:
    now = time.time()
    if len(_guest_creations) > 50000:
        for key in [k for k, v in _guest_creations.items() if not v or now - v[-1] > 3600]:
            _guest_creations.pop(key, None)
    recent = [t for t in _guest_creations.get(ip, []) if now - t < 3600]
    if len(recent) >= GUEST_CREATIONS_PER_IP_PER_HOUR:
        _guest_creations[ip] = recent
        return False
    recent.append(now)
    _guest_creations[ip] = recent
    return True


async def get_or_create_guest(credentials: Optional[HTTPAuthorizationCredentials],
                              request: Optional[Request] = None) -> tuple:
    """(guest, new_token_or_None). Creates a guest if the request has no valid guest token."""
    guest = await get_guest_from_credentials(credentials)
    if guest:
        if guest.get("status") == "banned":
            raise HTTPException(status_code=403, detail="You can't post in Frikt communities anymore")
        return guest, None
    if request is not None and not allow_new_guest(get_real_ip(request)):
        raise HTTPException(status_code=429, detail="Too many new visitors from this network. Try again later.")
    guest = await create_guest_user()
    return guest, create_guest_token(guest["id"])


def _code_fingerprint(code: str) -> str:
    return hashlib.sha256(f"{SECRET_KEY}:{code}".encode()).hexdigest()[:16]


def create_community_access_token(community_id: str, code: str) -> str:
    expire = datetime.utcnow() + timedelta(days=COMMUNITY_ACCESS_TOKEN_EXPIRE_DAYS)
    # The token remembers which code opened it: if the owner changes the code, it stops working
    return jwt.encode({"cid": community_id, "type": "community_access", "ch": _code_fingerprint(code), "exp": expire},
                      SECRET_KEY, algorithm=ALGORITHM)


def has_valid_community_access_token(request: Request, community: dict) -> bool:
    token = request.headers.get("x-community-access")
    if not token:
        return False
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    except jwt.PyJWTError:
        return False
    if payload.get("type") != "community_access" or payload.get("cid") != community["id"]:
        return False
    codes = community.get("access_codes") or [community.get("active_code")]
    return payload.get("ch") in {_code_fingerprint(c) for c in codes if c}


async def get_web_community(slug: str) -> dict:
    community = await find_community_by_slug(slug)
    if not community:
        raise HTTPException(status_code=404, detail="Community not found")
    return community


def web_can_read(request: Request, community: dict) -> bool:
    return not community_requires_code(community) or has_valid_community_access_token(request, community)


def require_web_access(request: Request, community: dict):
    if not web_can_read(request, community):
        raise HTTPException(status_code=403, detail="This is a private Frikt community. Enter the access code.")


WEB_CATEGORIES = {c["id"]: {"id": c["id"], "name": c["name"], "color": c["color"]} for c in CATEGORIES if c["id"] != "local"}


def web_category(category_id: Optional[str]) -> Optional[dict]:
    """The website's category chip for a frikt, named in the language the website is showing."""
    found = WEB_CATEGORIES.get(category_id)
    return {**found, "name": i18n.category_name(found)} if found else None


def web_frikt(problem: dict, guest: Optional[dict], related_ids: set) -> dict:
    return {
        "category": web_category(problem.get("category_id")),
        "id": problem["id"],
        "title": problem["title"],
        "created_at": problem["created_at"],
        "relates_count": problem.get("relates_count", 0),
        "comments_count": problem.get("comments_count", 0),
        "author_name": problem.get("user_name"),
        "author_avatar_url": problem.get("user_avatar_url"),
        "is_mine": bool(guest) and problem.get("user_id") == guest["id"],
        "user_has_related": problem["id"] in related_ids,
        # Suggestion boxes: whether the owner has opened it (shown to the sender only)
        "seen_by_owner": bool(problem.get("owner_seen_at")) if bool(guest) and problem.get("user_id") == guest["id"] else None,
    }


class WebFriktCreate(BaseModel):
    title: str = Field(..., min_length=10, max_length=200)
    # Where the QR was: flyer posters add ?s=table|counter|bathroom to the link
    placement: Optional[str] = Field(None, max_length=12)


class WebUnlockRequest(BaseModel):
    code: Optional[str] = Field(None, max_length=32)
    # Invite key from a "QR with the code included" link (frikt.com/<slug>?k=...)
    key: Optional[str] = Field(None, max_length=64)


@api_router.get("/web/communities/{slug}")
async def web_get_community(slug: str, request: Request):
    """Community header for frikt.com/<slug>. Private ones only show their name until unlocked."""
    community = await get_web_community(slug)
    base = {
        "id": community["id"],
        "slug": community["slug"],
        "name": community["name"],
        "avatar_url": community.get("avatar_url"),
        "requires_code": community_requires_code(community),
        # The website opens the page in this language for people who haven't picked one
        "language": i18n.normalize_language(community.get("language")),
    }
    if not web_can_read(request, community):
        return {**base, "unlocked": False}
    await community_stats(community)
    top_month = []
    if not is_owner_only(community):
        # "Most related this month": only frikts people actually related to
        query = {"community_id": community["id"], "is_local": True, "is_hidden": False, "status": "active",
                 "created_at": {"$gte": datetime.utcnow() - timedelta(days=30)}, "relates_count": {"$gt": 0}}
        shadowbanned = await get_shadowbanned_user_ids()
        if shadowbanned:
            query["user_id"] = {"$nin": shadowbanned}
        top_month = [
            {"id": p["id"], "title": p["title"], "relates_count": p.get("relates_count", 0)}
            for p in await db.problems.find(query, {"_id": 0, "id": 1, "title": 1, "relates_count": 1})
            .sort([("relates_count", -1), ("created_at", -1)]).limit(3).to_list(3)
        ]
    return {
        **base,
        "unlocked": True,
        "description": community.get("description"),
        "visibility": community.get("visibility") or "private",
        "read_mode": community.get("read_mode") or "everyone",
        "prompt": community.get("prompt"),
        "frikt_count": community["frikt_count"],
        "member_count": community.get("member_count", 0),
        "top_month": top_month,
    }


@api_router.post("/web/communities/{slug}/unlock")
@limiter.limit("60/minute;600/hour")
async def web_unlock_community(slug: str, data: WebUnlockRequest, request: Request):
    """Check a private community's access code and return an access token for this browser."""
    community = await get_web_community(slug)
    if not community_requires_code(community):
        return {"access_token": None, "unlocked": True}
    guard_code_attempts(request, community["id"])
    codes = community.get("access_codes") or [community.get("active_code")]
    if data.key:
        if not community.get("invite_key") or not secrets.compare_digest(data.key, community["invite_key"]):
            code_failed(request, community["id"])
            raise HTTPException(status_code=403, detail="This invite link has expired. Ask for a new one or enter the code.")
        code = codes[0]
    else:
        code = (data.code or "").strip().upper()
        if not code or code not in codes:
            code_failed(request, community["id"])
            raise HTTPException(status_code=403, detail="Invalid access code")
    return {"access_token": create_community_access_token(community["id"], code), "unlocked": True}


@api_router.get("/web/communities/{slug}/frikts")
async def web_list_frikts(slug: str, request: Request, sort: str = "new", limit: int = 30, skip: int = 0,
                          credentials: HTTPAuthorizationCredentials = Depends(security)):
    """The community feed. Same frikts as the app's community feed."""
    community = await get_web_community(slug)
    require_web_access(request, community)
    guest = await get_guest_from_credentials(credentials)
    limit = max(1, min(limit, 50))
    skip = max(0, skip)

    query = {"community_id": community["id"], "is_local": True, "is_hidden": False, "status": "active"}
    if is_owner_only(community):
        # Suggestion box: visitors only see what they posted themselves.
        # (Set last on purpose: nothing below may widen this filter.)
        if not guest:
            return []
        query["user_id"] = guest["id"]
    else:
        shadowbanned = [uid for uid in await get_shadowbanned_user_ids() if not guest or uid != guest["id"]]
        if shadowbanned:
            query["user_id"] = {"$nin": shadowbanned}

    sort_spec = [("relates_count", -1), ("created_at", -1)] if sort == "top" else [("created_at", -1)]
    problems = await db.problems.find(query, {"_id": 0}).sort(sort_spec).skip(skip).limit(limit).to_list(limit)

    related_ids = set()
    if guest and problems:
        related_ids = {
            r["problem_id"] async for r in db.relates.find(
                {"user_id": guest["id"], "problem_id": {"$in": [p["id"] for p in problems]}},
                {"_id": 0, "problem_id": 1}
            )
        }
    return [web_frikt(p, guest, related_ids) for p in problems]


@api_router.post("/web/communities/{slug}/frikts")
@limiter.limit("60/minute;600/hour")
async def web_create_frikt(slug: str, data: WebFriktCreate, request: Request,
                           credentials: HTTPAuthorizationCredentials = Depends(security)):
    """Post a frikt from the web without an account (as this browser's guest user)."""
    community = await get_web_community(slug)
    require_web_access(request, community)

    title = data.title.strip()
    if len(title) < 10:
        raise HTTPException(status_code=400, detail="Please write at least 10 characters")
    check_profanity(title)

    guest, new_token = await get_or_create_guest(credentials, request)
    check_person_limit(guest["id"], "web_post", (5, 60), (30, 3600))
    if is_blocked_from_community(guest, community):
        raise HTTPException(status_code=403, detail="You can't post in this community anymore")
    await reject_duplicate_post(guest["id"], title)

    today_start = datetime.utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
    posted_today = await db.problems.count_documents({"user_id": guest["id"], "created_at": {"$gte": today_start}})
    if posted_today >= GUEST_DAILY_POST_LIMIT:
        raise HTTPException(status_code=429, detail="You've reached today's limit. Try again tomorrow.")

    problem = Problem(
        user_id=guest["id"],
        user_name=guest["displayName"],
        user_avatar_url=None,
        title=title,
        category_id="local",
        is_local=True,
        community_id=community["id"],
        source="web",
        language=resolve_language(),  # the language the website was showing
    )
    problem_dict = problem.dict()
    problem_dict["signal_score"] = calculate_signal_score(problem_dict)
    if data.placement in FLYER_PLACEMENTS:
        problem_dict["placement"] = data.placement
    await db.problems.insert_one(problem_dict)

    asyncio.create_task(
        notify_local_members_of_new_frikt(
            community_id=community["id"],
            problem_id=problem.id,
            problem_title=problem.title,
            author_id=guest["id"],
            author_name=guest["displayName"],
        )
    )
    logger.info(f"Web frikt {problem.id} posted in community {community['slug']}")
    return {
        "frikt": web_frikt(problem_dict, guest, set()),
        "guest_token": new_token,  # only set when a new guest was created: store it
        "guest_name": guest["displayName"],
    }


async def get_web_frikt_for_relate(problem_id: str, request: Request) -> dict:
    problem = await db.problems.find_one({"id": problem_id})
    if not problem or problem.get("is_hidden") or problem.get("status") != "active":
        raise HTTPException(status_code=404, detail="Frikt not found")
    if not problem.get("is_local"):
        # Global frikts are public: anyone can relate or report from the web
        return problem
    if not problem.get("community_id"):
        raise HTTPException(status_code=404, detail="Frikt not found")
    community = await db.communities.find_one({"id": problem["community_id"]}, {"_id": 0})
    if not community or is_owner_only(community):
        # Suggestion boxes: frikts are for the owner only, nobody relates from the web
        raise HTTPException(status_code=404, detail="Frikt not found")
    require_web_access(request, community)
    return problem


@api_router.post("/web/frikts/{problem_id}/relate")
@limiter.limit("300/minute;3000/hour")
async def web_relate(problem_id: str, request: Request,
                     credentials: HTTPAuthorizationCredentials = Depends(security)):
    """Relate from the web (one relate per guest per frikt)."""
    problem = await get_web_frikt_for_relate(problem_id, request)
    guest, new_token = await get_or_create_guest(credentials, request)
    check_person_limit(guest["id"], "web_relate", (30, 60), (300, 3600))
    community = await db.communities.find_one({"id": problem["community_id"]}, {"_id": 0, "blocked_user_ids": 1}) if problem.get("community_id") else None
    if is_blocked_from_community(guest, community):
        raise HTTPException(status_code=403, detail="You can't take part in this community anymore")
    if problem["user_id"] == guest["id"]:
        raise HTTPException(status_code=400, detail="You can't relate to your own Frikt")
    if await db.relates.find_one({"problem_id": problem_id, "user_id": guest["id"]}, {"_id": 1}):
        # Already related from this browser: one relate per guest, nothing to do
        current = await db.problems.find_one({"id": problem_id}, {"_id": 0, "relates_count": 1})
        return {"relates_count": current.get("relates_count", 0), "user_has_related": True,
                "guest_token": new_token, "guest_name": guest["displayName"]}
    result = await record_relate(problem, guest)
    return {"relates_count": result["relates_count"], "user_has_related": True,
            "guest_token": new_token, "guest_name": guest["displayName"]}


@api_router.delete("/web/frikts/{problem_id}/relate")
@limiter.limit("300/minute;3000/hour")
async def web_unrelate(problem_id: str, request: Request,
                       credentials: HTTPAuthorizationCredentials = Depends(security)):
    await get_web_frikt_for_relate(problem_id, request)
    guest = await get_guest_from_credentials(credentials)
    if not guest:
        raise HTTPException(status_code=404, detail="Not related to this Frikt")
    check_person_limit(guest["id"], "web_relate", (30, 60), (300, 3600))
    result = await remove_relate(problem_id, guest)
    return {"relates_count": result["relates_count"], "user_has_related": False}


@api_router.delete("/web/frikts/{problem_id}")
@limiter.limit("120/minute")
async def web_delete_own_frikt(problem_id: str, request: Request,
                               credentials: HTTPAuthorizationCredentials = Depends(security)):
    """A web visitor deletes a frikt they posted from this browser."""
    guest = await get_guest_from_credentials(credentials)
    if guest:
        check_person_limit(guest["id"], "web_delete", (30, 60))
    problem = await db.problems.find_one({"id": problem_id}, {"_id": 0, "id": 1, "user_id": 1})
    if not guest or not problem or problem["user_id"] != guest["id"]:
        raise HTTPException(status_code=404, detail="Frikt not found")
    await db.problems.delete_one({"id": problem_id})
    await db.comments.delete_many({"problem_id": problem_id})
    await db.relates.delete_many({"problem_id": problem_id})
    return {"success": True}


class WebReportRequest(BaseModel):
    reason: str = "other"
    details: Optional[str] = Field(None, max_length=500)


@api_router.post("/web/frikts/{problem_id}/report")
@limiter.limit("60/minute;300/hour")
async def web_report_frikt(problem_id: str, data: WebReportRequest, request: Request,
                           credentials: HTTPAuthorizationCredentials = Depends(security)):
    """Report a frikt from the web. It goes to Frikt's admins and the community owner.
    Unlike app reports, web reports never hide a frikt automatically: web visitors are
    anonymous, so a few of them must not be able to take someone's post down."""
    problem = await get_web_frikt_for_relate(problem_id, request)
    if data.reason not in REPORT_REASONS:
        raise HTTPException(status_code=400, detail="Invalid report reason")
    guest, new_token = await get_or_create_guest(credentials, request)
    check_person_limit(guest["id"], "web_report", (10, 60), (30, 3600))
    if not await db.reports.find_one({"reporter_id": guest["id"], "target_type": "problem", "target_id": problem_id}, {"_id": 1}):
        report = Report(reporter_id=guest["id"], reporter_name=guest["displayName"], target_type="problem",
                        target_id=problem_id, reason=data.reason, details=(data.details or "").strip() or None)
        doc = report.dict()
        doc["source"] = "web"
        await db.reports.insert_one(doc)
        asyncio.create_task(notify_admins_of_report(
            target_type="problem", target_id=problem_id, reporter_name=guest["displayName"], reason=data.reason))
        community = await db.communities.find_one({"id": problem["community_id"]}, {"_id": 0, "owner_user_id": 1, "name": 1}) if problem.get("community_id") else None
        owner_id = (community or {}).get("owner_user_id")
        if owner_id and owner_id != problem["user_id"]:
            title = problem["title"] if len(problem["title"]) <= 60 else problem["title"][:57] + "..."
            await db.notifications.insert_one({
                "id": str(uuid.uuid4()), "user_id": owner_id, "type": "community_report",
                "problem_id": problem_id, "is_read": False, "created_at": datetime.utcnow(),
                "message": i18n.t("notif.community_report.message", await user_language(owner_id),
                                  community=community.get("name"), title=title),
            })
    return {"reported": True, "guest_token": new_token, "guest_name": guest["displayName"]}


@api_router.get("/web/frikts/{problem_id}/comments")
async def web_list_comments(problem_id: str, request: Request,
                            credentials: HTTPAuthorizationCredentials = Depends(security)):
    """Comments, read-only, for the web. Global frikts: everyone. Community frikts: whoever
    can open the community. Suggestion boxes: only the sender, who sees the owner's replies."""
    problem = await db.problems.find_one({"id": problem_id}, {"_id": 0})
    if not problem or problem.get("is_hidden") or problem.get("status") != "active":
        raise HTTPException(status_code=404, detail="Frikt not found")
    guest = await get_guest_from_credentials(credentials)
    owner_id = None
    only_owner_replies = False
    if problem.get("is_local"):
        community = await db.communities.find_one({"id": problem.get("community_id")}, {"_id": 0})
        if not community:
            raise HTTPException(status_code=404, detail="Frikt not found")
        owner_id = community.get("owner_user_id")
        if is_owner_only(community):
            if not guest or guest["id"] != problem["user_id"]:
                raise HTTPException(status_code=404, detail="Frikt not found")
            only_owner_replies = True
        else:
            require_web_access(request, community)
    query = {"problem_id": problem_id, "status": "active"}
    if only_owner_replies:
        query["user_id"] = owner_id
    else:
        shadowbanned = await get_shadowbanned_user_ids()
        if shadowbanned:
            query["user_id"] = {"$nin": shadowbanned}
    comments = await db.comments.find(query, {"_id": 0}).sort("created_at", 1).to_list(200)
    return [
        {
            "id": c["id"],
            "content": c["content"],
            "author_name": c.get("user_name"),
            "created_at": c.get("created_at"),
            "is_reply": bool(c.get("parent_comment_id")),
            "by_owner": bool(owner_id) and c.get("user_id") == owner_id,
            "is_mine": bool(guest) and c.get("user_id") == guest["id"],
        }
        for c in comments
    ]


# ---------- Global frikts from the web (frikt.com landing and frikt.com/f/<id>) ----------

GUEST_DAILY_GLOBAL_LIMIT = 5


class WebGlobalFriktCreate(BaseModel):
    title: str = Field(..., min_length=10, max_length=200)
    category_id: Optional[str] = None


def web_global_frikt(problem: dict, guest: Optional[dict], related_ids: set) -> dict:
    item = web_frikt(problem, guest, related_ids)
    item["category"] = web_category(problem.get("category_id")) or web_category("other")
    return item


@api_router.post("/web/frikts")
@limiter.limit("60/minute;600/hour")
async def web_create_global_frikt(data: WebGlobalFriktCreate, request: Request,
                                  credentials: HTTPAuthorizationCredentials = Depends(security)):
    """Post a frikt to the global feed from the web, without an account."""
    title = data.title.strip()
    if len(title) < 10:
        raise HTTPException(status_code=400, detail="Please write at least 10 characters")
    check_profanity(title)
    category_id = data.category_id if data.category_id in CATEGORY_IDS else "other"

    guest, new_token = await get_or_create_guest(credentials, request)
    check_person_limit(guest["id"], "web_global_post", (3, 60), (15, 3600))
    await reject_duplicate_post(guest["id"], title)
    today_start = datetime.utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
    posted_today = await db.problems.count_documents(
        {"user_id": guest["id"], "is_local": False, "created_at": {"$gte": today_start}})
    if posted_today >= GUEST_DAILY_GLOBAL_LIMIT:
        raise HTTPException(status_code=429, detail="You've reached today's limit. Get the app to keep posting.")

    problem = Problem(
        user_id=guest["id"],
        user_name=guest["displayName"],
        user_avatar_url=None,
        title=title,
        category_id=category_id,
        is_local=False,
        source="web",
    )
    problem_dict = problem.dict()
    problem_dict["signal_score"] = calculate_signal_score(problem_dict)
    await db.problems.insert_one(problem_dict)
    logger.info(f"Web global frikt {problem.id} posted")
    return {
        "frikt": web_global_frikt(problem_dict, guest, set()),
        "guest_token": new_token,
        "guest_name": guest["displayName"],
    }


async def web_related_ids(guest: Optional[dict], ids: List[str]) -> set:
    if not guest or not ids:
        return set()
    return {r["problem_id"] async for r in db.relates.find(
        {"user_id": guest["id"], "problem_id": {"$in": ids}}, {"_id": 0, "problem_id": 1})}


@api_router.get("/web/trending")
async def web_trending(limit: int = 5, credentials: HTTPAuthorizationCredentials = Depends(security)):
    """Most related global frikts of the last 30 days (for "do these bug you too?"). When the
    month is quiet it is filled up with the most related of all time, so it is never empty."""
    limit = max(1, min(limit, 10))
    guest = await get_guest_from_credentials(credentials)
    query = {"is_local": False, "is_hidden": False, "status": "active",
             "created_at": {"$gte": datetime.utcnow() - timedelta(days=30)}}
    shadowbanned = await get_shadowbanned_user_ids()
    if shadowbanned:
        query["user_id"] = {"$nin": shadowbanned}
    problems = await db.problems.find(query, {"_id": 0}).sort([("relates_count", -1), ("created_at", -1)]).limit(limit).to_list(limit)
    if len(problems) < limit:
        older = {"is_local": False, "is_hidden": False, "status": "active", "id": {"$nin": [p["id"] for p in problems]}}
        if shadowbanned:
            older["user_id"] = {"$nin": shadowbanned}
        extra = await db.problems.find(older, {"_id": 0}).sort([("relates_count", -1), ("created_at", -1)]).limit(limit - len(problems)).to_list(limit)
        problems = problems + extra
    related = await web_related_ids(guest, [p["id"] for p in problems])
    return [web_global_frikt(p, guest, related) for p in problems]


@api_router.get("/web/frikts/{problem_id}")
async def web_get_global_frikt(problem_id: str, credentials: HTTPAuthorizationCredentials = Depends(security)):
    """A global frikt's public page (frikt.com/f/<id>). Community frikts are never served here."""
    problem = await db.problems.find_one({"id": problem_id}, {"_id": 0})
    if (not problem or problem.get("is_local") or problem.get("is_hidden") or problem.get("status") != "active"):
        raise HTTPException(status_code=404, detail="Frikt not found")
    guest = await get_guest_from_credentials(credentials)
    if problem["user_id"] in await get_shadowbanned_user_ids() and not (guest and guest["id"] == problem["user_id"]):
        raise HTTPException(status_code=404, detail="Frikt not found")
    return web_global_frikt(problem, guest, await web_related_ids(guest, [problem_id]))


# ===================== EMAIL, WEB-TO-APP, INVITE KEYS, WEEKLY SUMMARIES =====================

WEB_BASE_URL = os.environ.get("WEB_BASE_URL", "https://frikt.com").rstrip("/")


def email_enabled() -> bool:
    return bool(RESEND_AVAILABLE and RESEND_API_KEY)


def email_layout(title: str, body_html: str, footer_html: str = "") -> str:
    return f"""<!DOCTYPE html><html><head><meta charset="utf-8"><title>{html_escape(title)}</title></head>
<body style="margin:0;padding:24px;background:#F6F4F0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1E1E1E">
<div style="max-width:560px;margin:0 auto">
<p style="font-size:26px;font-weight:800;color:#D24E2B;margin:0 0 16px">frikt</p>
<div style="background:#fff;border-radius:20px;padding:28px">{body_html}</div>
<p style="font-size:12px;color:#8F8A84;line-height:1.5;margin:16px 4px 0">{footer_html}</p>
</div></body></html>"""


def email_button(url: str, label: str) -> str:
    return (f'<a href="{html_escape(url)}" style="display:inline-block;background:#D24E2B;color:#fff;'
            f'text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px">{html_escape(label)}</a>')


async def send_email_detailed(to: str, subject: str, html: str, text: str,
                              unsubscribe_url: Optional[str] = None) -> tuple:
    """(sent, error). Every attempt is logged (domain only, never the full address) so the
    admin panel can show whether email works at all."""
    error = None
    if not email_enabled():
        error = "Email is not configured (RESEND_API_KEY is missing)"
    elif (to or "").lower().endswith(".invalid"):
        # Guests have a placeholder address: there is nobody to write to
        return False, "placeholder address"
    else:
        payload = {"from": SENDER_EMAIL, "to": [to], "subject": subject, "html": html, "text": text}
        if unsubscribe_url:
            payload["headers"] = {"List-Unsubscribe": f"<{unsubscribe_url}>"}
        try:
            await asyncio.to_thread(resend.Emails.send, payload)
        except Exception as e:
            error = str(e)[:300] or e.__class__.__name__
    if error:
        logger.error(f"Email send failed: {error}")
    try:
        await db.email_log.insert_one({
            "id": str(uuid.uuid4()), "to_domain": (to or "").partition("@")[2].lower(), "subject": subject[:120],
            "ok": error is None, "error": error, "at": datetime.utcnow()})
    except Exception:
        pass
    return error is None, error


async def send_email(to: str, subject: str, html: str, text: str, unsubscribe_url: Optional[str] = None) -> bool:
    sent, _ = await send_email_detailed(to, subject, html, text, unsubscribe_url)
    return sent


def html_escape(value) -> str:
    import html as _html
    return _html.escape(str(value or ""), quote=True)


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def create_purpose_token(subject_id: str, purpose: str, days: Optional[int] = None) -> str:
    payload = {"sub": subject_id, "type": purpose}
    if days:
        payload["exp"] = datetime.utcnow() + timedelta(days=days)
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def read_purpose_token(token: str, purpose: str) -> Optional[str]:
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    except jwt.PyJWTError:
        return None
    return payload.get("sub") if payload.get("type") == purpose else None


def frikt_web_url(problem: dict, slugs: dict) -> str:
    if not problem.get("is_local"):
        return f"{WEB_BASE_URL}/f/{problem['id']}"
    slug = slugs.get(problem.get("community_id"))
    return f"{WEB_BASE_URL}/{slug}" if slug else WEB_BASE_URL


# ---------- 1. Email updates for people who post on the web (double opt-in) ----------

class WebNotifyRequest(BaseModel):
    email: EmailStr


class WebTokenRequest(BaseModel):
    token: str = Field(..., min_length=10, max_length=2000)


def mask_email(email: str) -> str:
    name, _, domain = (email or "").partition("@")
    return f"{name[:2]}{'*' * max(1, len(name) - 2)}@{domain}" if domain else ""


@api_router.get("/web/notify")
async def web_notify_status(credentials: HTTPAuthorizationCredentials = Depends(security)):
    guest = await get_guest_from_credentials(credentials)
    if not guest:
        return {"email": None, "confirmed": False, "available": email_enabled()}
    email = guest.get("notify_email") or guest.get("notify_email_pending")
    return {"email": mask_email(email) if email else None, "confirmed": bool(guest.get("notify_email")),
            "available": email_enabled()}


@api_router.post("/web/notify")
@limiter.limit("30/hour;100/day")
async def web_notify_subscribe(data: WebNotifyRequest, request: Request,
                               credentials: HTTPAuthorizationCredentials = Depends(security)):
    """'Email me when people relate': sends a confirmation link first (nothing else is sent
    until it's confirmed). Only for a browser that has posted something."""
    guest = await get_guest_from_credentials(credentials)
    if not guest:
        raise HTTPException(status_code=400, detail="Post something first, then we can tell you when people relate")
    if not email_enabled():
        raise HTTPException(status_code=503, detail="Email updates aren't available right now")
    email = data.email.lower().strip()
    check_person_limit(guest["id"], "web_notify", (3, 3600), (6, 86400))
    try:
        # Nobody can use Frikt to flood someone else's inbox with confirmation emails
        check_person_limit(email, "notify_email", (1, 3600), (3, 86400))
    except HTTPException:
        raise HTTPException(status_code=429, detail="We already sent a confirmation to that address. Check your inbox and spam folder.")
    token = secrets.token_urlsafe(24)
    # Emails to this person (this one and the daily digest) are in the language the website is showing now
    lang = i18n.current_language()
    await db.users.update_one({"id": guest["id"]}, {"$set": {
        "notify_email_pending": email, "notify_confirm_hash": _token_hash(token),
        "notify_confirm_expires": datetime.utcnow() + timedelta(days=3), "language": lang}})
    link = f"{WEB_BASE_URL}/notify?confirm={token}"
    html = email_layout(i18n.t("email.confirm.title", lang), f"""
<h1 style="font-size:22px;margin:0 0 10px">{i18n.t("email.confirm.heading", lang)}</h1>
<p style="line-height:1.6;color:#5F5A55;margin:0 0 20px">{i18n.t("email.confirm.body", lang)}</p>
{email_button(link, i18n.t("email.confirm.button", lang))}""", i18n.t("email.confirm.footer", lang))
    sent = await send_email(email, i18n.t("email.confirm.subject", lang), html,
                            i18n.t("email.confirm.text", lang, link=link))
    if not sent:
        raise HTTPException(status_code=503, detail="We couldn't send the email. Try again later.")
    return {"sent": True, "email": mask_email(email)}


@api_router.post("/web/notify/confirm")
@limiter.limit("100/hour")
async def web_notify_confirm(data: WebTokenRequest, request: Request):
    guest = await db.users.find_one({"notify_confirm_hash": _token_hash(data.token), "is_guest": True})
    if not guest or (guest.get("notify_confirm_expires") and guest["notify_confirm_expires"] < datetime.utcnow()):
        raise HTTPException(status_code=400, detail="This link has expired. Ask for a new one from the page where you posted.")
    await db.users.update_one({"id": guest["id"]}, {
        "$set": {"notify_email": guest.get("notify_email_pending"), "notify_last_digest_at": datetime.utcnow()},
        "$unset": {"notify_confirm_hash": "", "notify_confirm_expires": "", "notify_email_pending": ""}})
    return {"confirmed": True}


@api_router.post("/web/notify/unsubscribe")
@limiter.limit("100/hour")
async def web_notify_unsubscribe(data: WebTokenRequest, request: Request):
    guest_id = read_purpose_token(data.token, "unsubscribe")
    if not guest_id:
        raise HTTPException(status_code=400, detail="Invalid link")
    await db.users.update_one({"id": guest_id}, {"$unset": {"notify_email": "", "notify_email_pending": ""}})
    person = await db.users.find_one({"id": guest_id}, {"_id": 0, "id": 1, "is_guest": 1})
    if person is not None and not person.get("is_guest"):
        # An account: the weekly email stops too (they can turn it back on in Settings)
        await db.notification_settings.update_one({"user_id": guest_id}, {"$set": {"email_updates": False}}, upsert=True)
    return {"unsubscribed": True}


async def send_guest_digests():
    """At most one email a day to web posters with a confirmed email, only when something
    new happened on what they posted (relates or comments by others)."""
    if not email_enabled():
        return
    cutoff = datetime.utcnow() - timedelta(hours=24)
    guests = await db.users.find({"is_guest": True, "status": {"$ne": "merged"}, "notify_email": {"$exists": True, "$ne": None},
                                  "$or": [{"notify_last_digest_at": {"$lt": cutoff}}, {"notify_last_digest_at": None}]},
                                 {"_id": 0}).to_list(500)
    for g in guests:
        try:
            since = g.get("notify_last_digest_at") or cutoff
            problems = await db.problems.find({"user_id": g["id"], "status": "active", "is_hidden": {"$ne": True}},
                                              {"_id": 0, "id": 1, "title": 1, "is_local": 1, "community_id": 1}).to_list(200)
            if not problems:
                continue
            ids = [p["id"] for p in problems]
            relates = await db.relates.count_documents({"problem_id": {"$in": ids}, "user_id": {"$ne": g["id"]}, "created_at": {"$gt": since}})
            comments = await db.comments.count_documents({"problem_id": {"$in": ids}, "user_id": {"$ne": g["id"]}, "status": "active", "created_at": {"$gt": since}})
            if relates + comments == 0:
                continue
            slugs = {c["id"]: c.get("slug") async for c in db.communities.find(
                {"id": {"$in": list({p.get("community_id") for p in problems if p.get("community_id")})}}, {"_id": 0, "id": 1, "slug": 1})}
            lang = i18n.normalize_language(g.get("language"))
            parts = []
            if relates:
                parts.append(i18n.t_n("email.digest.relates", relates, lang))
            if comments:
                parts.append(i18n.t_n("email.digest.comments", comments, lang))
            summary = i18n.t("email.digest.and", lang).join(parts)
            items = "".join(
                f'<p style="margin:0 0 10px"><a href="{html_escape(frikt_web_url(p, slugs))}" style="color:#1E1E1E;font-weight:700">'
                f'{html_escape(p["title"])}</a></p>' for p in problems[:5])
            claim = f"{WEB_BASE_URL}/claim/{create_purpose_token(g['id'], 'claim', days=30)}"
            unsub = f"{WEB_BASE_URL}/notify?unsubscribe={create_purpose_token(g['id'], 'unsubscribe')}"
            html = email_layout(i18n.t("email.digest.title", lang), f"""
<h1 style="font-size:22px;margin:0 0 10px">{i18n.t("email.digest.heading", lang, summary=html_escape(summary))}</h1>
<p style="line-height:1.6;color:#5F5A55;margin:0 0 18px">{i18n.t("email.digest.see", lang)}</p>
{items}
<p style="line-height:1.6;color:#5F5A55;margin:22px 0 14px">{i18n.t("email.digest.pitch", lang)}</p>
{email_button(claim, i18n.t("email.digest.button", lang))}""",
                f'{i18n.t("email.digest.footer", lang)} <a href="{html_escape(unsub)}" style="color:#8F8A84">{i18n.t("email.unsubscribe", lang)}</a>')
            sent = await send_email(g["notify_email"], i18n.t("email.digest.subject", lang, summary=i18n.cap_first(summary)), html,
                                    i18n.t("email.digest.text", lang, summary=summary, url=frikt_web_url(problems[0], slugs))
                                    + f"\n{i18n.t('email.unsubscribe_text', lang)}: {unsub}")
            if sent:
                await db.users.update_one({"id": g["id"]}, {"$set": {"notify_last_digest_at": datetime.utcnow()}})
        except Exception as e:
            logger.error(f"Guest digest failed for {g.get('id')}: {e}")


# ---------- 2. From the web to the app: keep what you posted as a guest ----------

@api_router.post("/web/claim-link")
@limiter.limit("100/hour")
async def web_claim_link(request: Request, credentials: HTTPAuthorizationCredentials = Depends(security)):
    """A link that moves this browser's frikts into the visitor's app account."""
    guest = await get_guest_from_credentials(credentials)
    if not guest:
        raise HTTPException(status_code=400, detail="Nothing to keep yet")
    check_person_limit(guest["id"], "web_claim_link", (20, 3600))
    token = create_purpose_token(guest["id"], "claim", days=30)
    return {"token": token, "url": f"{WEB_BASE_URL}/claim/{token}", "app_url": f"frikt://claim/{token}"}


class ClaimGuestRequest(BaseModel):
    token: str = Field(..., min_length=10, max_length=2000)


async def merge_guest_into_user(guest: dict, user: dict, rename: bool = False) -> dict:
    """Move everything a guest did (frikts, comments, relates, communities, saved frikts,
    notifications, devices...) into an account. The guest stays as a row marked "merged", so
    its token stops working and a retry is harmless. With rename=True the frikts and comments
    take the account's public name (an app guest signing in); web claims keep the anonymous
    name they were posted with. Returns counts."""
    gid, uid = guest["id"], user["id"]
    name = public_name(user)
    avatar = user.get("avatarUrl")
    claimed = {"claimed_from_guest": gid}

    problem_set = {"user_id": uid, **claimed}
    comment_set = {"user_id": uid}
    if rename:
        problem_set.update({"user_name": name, "user_avatar_url": avatar})
        comment_set.update({"user_name": name, "user_avatar_url": avatar})
    moved = await db.problems.update_many({"user_id": gid}, {"$set": problem_set})
    commented = await db.comments.update_many({"user_id": gid}, {"$set": comment_set})
    reply_set = {"reply_to_user_id": uid}
    if rename:
        reply_set["reply_to_user_name"] = name
    await db.comments.update_many({"reply_to_user_id": gid}, {"$set": reply_set})

    # Relates: keep them unless that would be a duplicate or a relate to the account's own frikt
    related = 0
    async for r in db.relates.find({"user_id": gid}, {"_id": 0}):
        problem = await db.problems.find_one({"id": r["problem_id"]}, {"_id": 0, "user_id": 1})
        duplicate = await db.relates.find_one({"problem_id": r["problem_id"], "user_id": uid}, {"_id": 1})
        if duplicate or (problem and problem.get("user_id") == uid):
            await db.relates.delete_one({"problem_id": r["problem_id"], "user_id": gid})
            await db.problems.update_one({"id": r["problem_id"], "relates_count": {"$gt": 0}}, {"$inc": {"relates_count": -1}})
        else:
            await db.relates.update_one({"problem_id": r["problem_id"], "user_id": gid}, {"$set": {"user_id": uid}})
            related += 1
    # "Helpful" marks: one per comment
    async for h in db.helpfuls.find({"user_id": gid}, {"_id": 0}):
        if await db.helpfuls.find_one({"comment_id": h["comment_id"], "user_id": uid}, {"_id": 1}):
            await db.helpfuls.delete_one({"comment_id": h["comment_id"], "user_id": gid})
            await db.comments.update_one({"id": h["comment_id"], "helpful_count": {"$gt": 0}}, {"$inc": {"helpful_count": -1}})
        else:
            await db.helpfuls.update_one({"comment_id": h["comment_id"], "user_id": gid}, {"$set": {"user_id": uid}})

    # Communities they joined or posted in join the account's list; removals follow them
    community_ids = set(await db.problems.distinct("community_id", {"user_id": uid, "claimed_from_guest": gid, "community_id": {"$ne": None}}))
    community_ids |= {m["community_id"] async for m in db.community_members.find({"user_id": gid}, {"_id": 0, "community_id": 1})}
    joined = []
    for cid in community_ids:
        community = await db.communities.find_one({"id": cid}, {"_id": 0})
        if community and not is_blocked_from_community(guest, community):
            await add_community_access(uid, cid)
            joined.append(cid)
    await db.community_members.delete_many({"user_id": gid})
    await db.communities.update_many({"blocked_user_ids": gid}, {"$addToSet": {"blocked_user_ids": uid}})

    # Saved and followed things, merged into the account's lists
    adds = {k: guest.get(k) or [] for k in ("saved_problems", "followed_problems", "followed_categories")}
    adds = {k: v for k, v in adds.items() if v}
    if adds:
        await db.users.update_one({"id": uid}, {"$addToSet": {k: {"$each": v} for k, v in adds.items()}})

    # Notifications, devices, reports and feedback follow the account
    await db.notifications.update_many({"user_id": gid}, {"$set": {"user_id": uid}})
    async for t in db.push_tokens.find({"user_id": gid}, {"_id": 0}):
        if await db.push_tokens.find_one({"user_id": uid, "token": t["token"]}, {"_id": 1}):
            await db.push_tokens.delete_one({"id": t["id"]})
        else:
            await db.push_tokens.update_one({"id": t["id"]}, {"$set": {"user_id": uid}})
    await db.reports.update_many({"reporter_id": gid}, {"$set": {"reporter_id": uid, "reporter_name": name}})
    await db.feedback.update_many({"user_id": gid}, {"$set": {"user_id": uid}})
    # Follows and blocks (both directions), without duplicates
    async for f in db.user_follows.find({"$or": [{"follower_id": gid}, {"following_id": gid}]}, {"_id": 0}):
        a, b = (uid if f["follower_id"] == gid else f["follower_id"]), (uid if f["following_id"] == gid else f["following_id"])
        if a == b or await db.user_follows.find_one({"follower_id": a, "following_id": b}, {"_id": 1}):
            await db.user_follows.delete_one({"id": f["id"]})
        else:
            await db.user_follows.update_one({"id": f["id"]}, {"$set": {"follower_id": a, "following_id": b}})
    async for b_ in db.blocked_users.find({"$or": [{"blocker_user_id": gid}, {"blocked_user_id": gid}]}, {"_id": 0}):
        a, b = (uid if b_["blocker_user_id"] == gid else b_["blocker_user_id"]), (uid if b_["blocked_user_id"] == gid else b_["blocked_user_id"])
        if a == b or await db.blocked_users.find_one({"blocker_user_id": a, "blocked_user_id": b}, {"_id": 1}):
            await db.blocked_users.delete_one({"id": b_["id"]})
        else:
            await db.blocked_users.update_one({"id": b_["id"]}, {"$set": {"blocker_user_id": a, "blocked_user_id": b}})
    # Leftovers that only mean something for the guest
    await db.notification_settings.delete_many({"user_id": gid})
    await db.user_stats.delete_many({"user_id": gid})
    await db.user_achievements.delete_many({"user_id": gid})
    await db.pending_badge_notifications.delete_many({"user_id": gid})
    await db.pending_notification_batches.delete_many({"recipient_user_id": gid})

    await db.users.update_one(
        {"id": gid},
        {"$set": {"status": "merged", "merged_into": uid, "merged_at": datetime.utcnow(),
                  "saved_problems": [], "followed_problems": [], "followed_categories": []},
         "$unset": {"notify_email": "", "notify_email_pending": ""}})
    logger.info(f"Guest {gid} merged into {uid} ({moved.modified_count} frikts, {commented.modified_count} comments)")
    return {"frikts": moved.modified_count, "comments": commented.modified_count, "relates": related, "communities": joined}


@api_router.post("/auth/claim-guest")
@limiter.limit("60/hour")
async def claim_guest(request: Request, data: ClaimGuestRequest, user: dict = Depends(require_auth)):
    """Move what a web visitor posted (frikts, relates, communities) into this account.
    Frikts keep the anonymous name they were posted with."""
    check_person_limit(user["id"], "claim_guest", (10, 3600))
    guest_id = read_purpose_token(data.token, "claim")
    if not guest_id:
        raise HTTPException(status_code=400, detail="This link has expired")
    guest = await db.users.find_one({"id": guest_id, "is_guest": True}, {"_id": 0})
    if not guest:
        raise HTTPException(status_code=404, detail="Nothing to keep")
    if guest["id"] == user["id"]:
        return {"claimed_frikts": 0, "communities": [], "already": True}
    if guest.get("status") == "merged":
        if guest.get("merged_into") == user["id"]:
            return {"claimed_frikts": 0, "communities": [], "already": True}
        raise HTTPException(status_code=409, detail="These frikts were already moved to another account")
    if guest.get("status") == "banned":
        raise HTTPException(status_code=403, detail="These frikts can't be moved")
    moved = await merge_guest_into_user(guest, user)
    return {"claimed_frikts": moved["frikts"], "communities": moved["communities"]}


# ---------- 3. Private communities: a link/QR with the code included ----------

@api_router.post("/communities/{community_id}/invite-key")
async def create_invite_key(community_id: str, rotate: bool = False, user: dict = Depends(require_auth)):
    """Owner: a link that opens a private community without typing the code.
    Anyone with it can get in; changing the code (or rotate=true) stops old links."""
    community = await get_owned_community_or_403(community_id, user)
    if not community_requires_code(community):
        raise HTTPException(status_code=400, detail="Only private communities need this")
    key = community.get("invite_key")
    if rotate or not key:
        key = secrets.token_urlsafe(9)
        await db.communities.update_one({"id": community_id}, {"$set": {"invite_key": key}})
    return {"key": key, "url": f"{WEB_BASE_URL}/{community['slug']}?k={key}"}


@api_router.delete("/communities/{community_id}/invite-key")
async def delete_invite_key(community_id: str, user: dict = Depends(require_auth)):
    await get_owned_community_or_403(community_id, user)
    await db.communities.update_one({"id": community_id}, {"$set": {"invite_key": None}})
    return {"success": True}


# ---------- 4. Weekly summary for community owners ----------

async def send_weekly_owner_summaries():
    now = datetime.utcnow()
    week_ago = now - timedelta(days=7)
    communities = await db.communities.find(
        {"owner_user_id": {"$ne": None},
         "$or": [{"last_summary_at": {"$lt": week_ago}}, {"last_summary_at": None, "created_at": {"$lt": week_ago}}]},
        {"_id": 0}).to_list(200)
    for c in communities:
        try:
            await db.communities.update_one({"id": c["id"]}, {"$set": {"last_summary_at": now}})
            frikts = await db.problems.find({"community_id": c["id"], "is_local": True, "status": "active", "created_at": {"$gte": week_ago}},
                                            {"_id": 0, "id": 1, "title": 1, "relates_count": 1}).to_list(1000)
            if not frikts:
                continue
            top = sorted(frikts, key=lambda p: -(p.get("relates_count") or 0))[:3]
            n = len(frikts)
            lang = await user_language(c["owner_user_id"])  # the owner reads it: push, bell and email in their language
            message = i18n.t_n("notif.weekly.message", n, lang, community=c['name'], title=top[0]['title'][:70])
            await db.notifications.insert_one({"id": str(uuid.uuid4()), "user_id": c["owner_user_id"], "type": "weekly_summary",
                                               "problem_id": top[0]["id"], "message": message, "is_read": False, "created_at": now})
            settings = await db.notification_settings.find_one({"user_id": c["owner_user_id"]}) or {}
            if settings.get("push_notifications") is not False:
                await send_notification_to_user(c["owner_user_id"], i18n.t("notif.weekly.title", lang, community=c['name']), message,
                                                {"type": "weekly_summary", "communityId": c["id"]})
            owner = await db.users.find_one({"id": c["owner_user_id"]}, {"_id": 0, "email": 1, "is_guest": 1})
            email = c.get("owner_email") or (owner or {}).get("email")
            # Flyer businesses already get their own weekly email (send_weekly_flyer_digests)
            if email and c.get("created_via") != "flyer" and not (owner or {}).get("is_guest") and email_enabled() \
                    and settings.get("email_updates") is not False:
                unsub = f"{WEB_BASE_URL}/notify?unsubscribe={create_purpose_token(c['owner_user_id'], 'unsubscribe')}"
                items = "".join(f'<p style="margin:0 0 10px"><b>{html_escape(p["title"])}</b> '
                                f'<span style="color:#D24E2B">{i18n.t_n("email.relates", p.get("relates_count", 0) or 0, lang)}</span></p>' for p in top)
                html = email_layout(i18n.t("email.owner.title", lang, community=c['name']), f"""
<h1 style="font-size:22px;margin:0 0 6px">{i18n.t("email.owner.title", lang, community=html_escape(c['name']))}</h1>
<p style="color:#5F5A55;margin:0 0 18px">{i18n.t_n("email.owner.counts", n, lang)}</p>
{items}
<p style="color:#5F5A55;margin:18px 0 0">{i18n.t("email.owner.insights", lang)}</p>""",
                    f'{i18n.t("email.owner.footer", lang)} <a href="{html_escape(unsub)}" style="color:#8F8A84">{i18n.t("email.unsubscribe", lang)}</a>')
                await send_email(email, i18n.t("email.owner.subject", lang, community=c['name'], n=n), html,
                                 f"{message}\n{i18n.t('email.unsubscribe_text', lang)}: {unsub}", unsubscribe_url=unsub)
        except Exception as e:
            logger.error(f"Weekly summary failed for {c.get('id')}: {e}")


# ---------- 5. Reminders and the weekly email for accounts ----------
#
# Pushes only go out when someone relates or comments, so on a quiet day an account hears
# nothing and has no reason to come back. Two gentle nudges:
#  - 24 hours after signing up: a push with today's theme (people can turn "reminders" off);
#  - once a week, an email to accounts that did NOT turn notifications on, with what
#    happened on their frikts and the top frikts of the week (people can turn "email
#    updates" off in Settings or with the link at the bottom of the email).
# Both skip guests (no real email) and anyone who is already active.

REMINDER_AFTER_HOURS = 24
REMINDER_GIVE_UP_HOURS = 72
WEEKLY_EMAIL_BATCH = 40


def _registered_between(start: datetime, end: datetime) -> dict:
    return {"$or": [
        {"registered_at": {"$gte": start, "$lte": end}},
        {"registered_at": {"$exists": False}, "created_at": {"$gte": start, "$lte": end}},
    ]}


async def send_day_one_reminders():
    now = datetime.utcnow()
    query = {"is_guest": {"$ne": True}, "status": "active", "day1_reminder_at": {"$exists": False},
             **_registered_between(now - timedelta(hours=REMINDER_GIVE_UP_HOURS), now - timedelta(hours=REMINDER_AFTER_HOURS))}
    people = await db.users.find(query, {"_id": 0, "id": 1}).to_list(200)
    mission = mission_for(now.date())
    today = now.date().isoformat()
    for person in people:
        uid = person["id"]
        try:
            await db.users.update_one({"id": uid}, {"$set": {"day1_reminder_at": now}})
            settings = await db.notification_settings.find_one({"user_id": uid}) or {}
            if settings.get("push_notifications") is False or settings.get("reminders") is False:
                continue
            stats = await db.user_stats.find_one({"user_id": uid}, {"_id": 0, "last_visit_date": 1}) or {}
            if stats.get("last_visit_date") == today:
                continue  # already here today
            lang = await user_language(uid)
            theme, prompt = i18n.mission_text(mission.id, mission.theme, mission.prompt, lang)
            await send_notification_to_user(uid, i18n.t("notif.theme.title", lang, theme=theme), prompt, {"type": "daily_theme"})
        except Exception as e:
            logger.error(f"Day-one reminder failed for {uid}: {e}")


async def send_weekly_user_digests(batch: int = WEEKLY_EMAIL_BATCH):
    """The weekly email for accounts without notifications. At most `batch` per run; each
    account is looked at once a day and emailed at most once a week."""
    if not email_enabled():
        return
    now = datetime.utcnow()
    week_ago, day_ago = now - timedelta(days=7), now - timedelta(days=1)
    query = {
        "is_guest": {"$ne": True}, "status": "active",
        "$and": [
            {"$or": [{"registered_at": {"$lte": week_ago}}, {"registered_at": {"$exists": False}, "created_at": {"$lte": week_ago}}]},
            {"$or": [{"weekly_digest_at": {"$exists": False}}, {"weekly_digest_at": {"$lt": week_ago}}]},
            {"$or": [{"weekly_digest_checked_at": {"$exists": False}}, {"weekly_digest_checked_at": {"$lt": day_ago}}]},
        ],
    }
    people = await db.users.find(query, {"_id": 0}).limit(batch * 5).to_list(batch * 5)
    if not people:
        return
    shadowbanned = await get_shadowbanned_user_ids()
    top_all = await db.problems.find(
        {"is_hidden": False, "status": "active", "is_local": {"$ne": True}, "created_at": {"$gte": week_ago},
         "relates_count": {"$gt": 0}, **({"user_id": {"$nin": shadowbanned}} if shadowbanned else {})},
        {"_id": 0, "id": 1, "title": 1, "relates_count": 1, "user_id": 1}).sort("relates_count", -1).limit(12).to_list(12)
    mission = mission_for(now.date())
    sent_count = 0
    for person in people:
        if sent_count >= batch:
            break
        uid = person["id"]
        try:
            await db.users.update_one({"id": uid}, {"$set": {"weekly_digest_checked_at": now}})
            if (person.get("email") or "").lower().endswith(".invalid"):
                continue
            if person.get("created_via") == "flyer":
                continue  # a business that signed up from a flyer only gets its own weekly summary
            settings = await db.notification_settings.find_one({"user_id": uid}) or {}
            if settings.get("email_updates") is False:
                continue
            has_push = settings.get("push_notifications") is not False and await db.push_tokens.count_documents(
                {"user_id": uid, "is_active": True}) > 0
            if has_push:
                continue  # they already hear from us in the app
            mine = await db.problems.find({"user_id": uid, "status": "active", "is_hidden": {"$ne": True}},
                                          {"_id": 0, "id": 1, "title": 1, "relates_count": 1}).to_list(200)
            ids = [m["id"] for m in mine]
            relates = comments = 0
            if ids:
                relates = await db.relates.count_documents({"problem_id": {"$in": ids}, "user_id": {"$ne": uid}, "created_at": {"$gt": week_ago}})
                comments = await db.comments.count_documents({"problem_id": {"$in": ids}, "user_id": {"$ne": uid}, "status": "active", "created_at": {"$gt": week_ago}})
            others = [top for top in top_all if top["user_id"] != uid][:3]
            if relates + comments == 0 and not others:
                continue  # nothing worth an email this week
            lang = i18n.normalize_language(person.get("language"))
            parts = []
            if relates:
                parts.append(i18n.t_n("email.digest.relates", relates, lang))
            if comments:
                parts.append(i18n.t_n("email.digest.comments", comments, lang))
            summary = i18n.t("email.digest.and", lang).join(parts)
            unsub = f"{WEB_BASE_URL}/notify?unsubscribe={create_purpose_token(uid, 'unsubscribe')}"
            theme, prompt = i18n.mission_text(mission.id, mission.theme, mission.prompt, lang)
            intro = (f'<h1 style="font-size:22px;margin:0 0 10px">{i18n.t("email.digest.heading", lang, summary=html_escape(i18n.cap_first(summary)))}</h1>'
                     if summary else f'<h1 style="font-size:22px;margin:0 0 10px">{i18n.t("email.weekly.heading_top", lang)}</h1>')
            top_items = "".join(
                f'<p style="margin:0 0 10px"><b>{html_escape(top["title"])}</b> '
                f'<span style="color:#D24E2B">{i18n.t_n("email.relates", top.get("relates_count", 0) or 0, lang)}</span></p>' for top in others)
            html = email_layout(i18n.t("email.weekly.title", lang), f"""
{intro}
{(f'<p style="line-height:1.6;color:#5F5A55;margin:0 0 8px">{i18n.t("email.weekly.top_label", lang)}</p>' + top_items) if top_items else ''}
<p style="line-height:1.6;color:#5F5A55;margin:18px 0 6px">{i18n.t("theme.today", lang)}: <b>{html_escape(theme)}</b>. {html_escape(prompt)}</p>
<p style="margin:18px 0 0">{email_button(WEB_BASE_URL, i18n.t("email.weekly.button", lang))}</p>
<p style="line-height:1.6;color:#8F8A84;font-size:13px;margin:18px 0 0">{i18n.t("email.weekly.hint", lang)}</p>""",
                f'{i18n.t("email.weekly.footer", lang)} <a href="{html_escape(unsub)}" style="color:#8F8A84">{i18n.t("email.unsubscribe", lang)}</a>')
            subject = (i18n.t("email.digest.subject", lang, summary=i18n.cap_first(summary)) if summary
                       else i18n.t("email.weekly.subject_top", lang))
            text = (i18n.t("email.weekly.text", lang, summary=summary or i18n.t("email.weekly.text_top", lang), url=WEB_BASE_URL)
                    + f"\n{i18n.t('email.unsubscribe_text', lang)}: {unsub}")
            if await send_email(person["email"], subject, html, text, unsubscribe_url=unsub):
                sent_count += 1
                await db.users.update_one({"id": uid}, {"$set": {"weekly_digest_at": now}})
                await asyncio.sleep(0.6)  # stay under the email provider's rate limit
        except Exception as e:
            logger.error(f"Weekly email failed for {uid}: {e}")


async def engagement_loop():
    """Background, every 30 minutes: guest email digests, weekly owner summaries, day-one
    reminders and the weekly email for accounts."""
    while True:
        await asyncio.sleep(1800)
        for job in (send_guest_digests, send_weekly_owner_summaries, send_day_one_reminders, send_weekly_user_digests, send_weekly_flyer_digests):
            try:
                await job()
            except Exception as e:
                logger.error(f"{job.__name__} failed: {e}")
        try:
            await db.email_log.delete_many({"at": {"$lt": datetime.utcnow() - timedelta(days=30)}})
        except Exception:
            pass


# ===================== FLYER SUGGESTION BOXES (frikt.com/start-here) =====================
#
# A business scans a flyer, fills in a short form and gets a community at once (no account).
# The community works right away. When the owner confirms the email, a free account is
# created with that email (random password: they use "forgot password" to sign in) and
# becomes the owner. The weekly summary only goes to confirmed emails. Until then an admin
# manages the community.

FLYER_BUSINESS_TYPES = ("cafe", "bakery", "restaurant", "barber", "gym", "shop", "other")
FLYER_KINDS = ("suggestion_box", "open")
FLYER_PLACEMENTS = ("table", "counter", "bathroom")
FLYER_SETUP_DAYS = 14
FLYER_DEFAULT_PROMPT = {"en": "What can we do better?", "es": "¿Qué podemos mejorar?"}


class FlyerCommunityCreate(BaseModel):
    name: str = Field(..., min_length=3, max_length=60)
    business_type: str = "other"
    kind: str = "suggestion_box"
    prompt: Optional[str] = Field(None, max_length=90)
    email: EmailStr
    language: Optional[Language] = None
    campaign: Optional[str] = Field(None, max_length=40)
    consent: bool = False
    website: Optional[str] = Field(None, max_length=200)  # honeypot: people leave it empty


class FlyerPrintRequest(BaseModel):
    choice: str  # "self" or "print"
    name: Optional[str] = Field(None, max_length=80)
    line1: Optional[str] = Field(None, max_length=120)
    line2: Optional[str] = Field(None, max_length=120)
    city: Optional[str] = Field(None, max_length=80)
    postcode: Optional[str] = Field(None, max_length=20)
    country: Optional[str] = Field(None, max_length=60)
    phone: Optional[str] = Field(None, max_length=30)


def flyer_urls(community: dict) -> dict:
    setup = create_purpose_token(community["id"], "flyer_setup", days=FLYER_SETUP_DAYS)
    return {"setup_token": setup, "url": f"{WEB_BASE_URL}/{community['slug']}",
            "poster_url": f"{WEB_BASE_URL}/start-here/ready/{setup}"}


async def send_flyer_confirmation(community: dict) -> bool:
    flyer = community.get("flyer") or {}
    email = community.get("owner_email")
    if not email:
        return False
    lang = i18n.normalize_language(community.get("language"))
    urls = flyer_urls(community)
    link = f"{WEB_BASE_URL}/start-here/confirm/{create_purpose_token(community['id'], 'flyer_confirm', days=FLYER_SETUP_DAYS)}"
    name = community["name"]
    html = email_layout(i18n.t("email.flyer.confirm.title", lang), f"""
<h1 style="font-size:22px;margin:0 0 10px">{i18n.t("email.flyer.confirm.heading", lang, name=html_escape(name))}</h1>
<p style="line-height:1.6;color:#5F5A55;margin:0 0 20px">{i18n.t("email.flyer.confirm.body", lang)}</p>
{email_button(link, i18n.t("email.flyer.confirm.button", lang))}
<p style="line-height:1.6;color:#5F5A55;margin:22px 0 4px">{i18n.t("email.flyer.confirm.link", lang)}
<a href="{html_escape(urls["url"])}" style="color:#D24E2B">{html_escape(urls["url"])}</a></p>
<p style="margin:0"><a href="{html_escape(urls["poster_url"])}" style="color:#D24E2B">{i18n.t("email.flyer.confirm.poster", lang)}</a></p>""",
        i18n.t("email.flyer.confirm.footer", lang, name=html_escape(name)))
    return await send_email(email, i18n.t("email.flyer.confirm.subject", lang, name=name), html,
                            i18n.t("email.flyer.confirm.text", lang, name=name, link=link, url=urls["url"], poster=urls["poster_url"]))


async def flyer_community_from_token(token: str, purpose: str) -> dict:
    community_id = read_purpose_token(token, purpose)
    query = {"id": community_id} if purpose == "flyer_setup" else {"id": community_id, "created_via": "flyer"}
    community = await db.communities.find_one(query, {"_id": 0}) if community_id else None
    if not community:
        raise HTTPException(status_code=400, detail="This link has expired. Ask for a new one.")
    return community


@api_router.post("/web/start-here/communities")
@limiter.limit("8/hour;30/day")
async def start_here_create(data: FlyerCommunityCreate, request: Request):
    """Create a community from the flyer page. Works at once; the email is confirmed afterwards."""
    if data.website:
        return {"id": "", "slug": "", "name": data.name, "url": "", "setup_token": "", "poster_url": "", "email_sent": False}  # a bot
    if not data.consent:
        raise HTTPException(status_code=400, detail="Please accept that we create a free account with this email")
    name = data.name.strip()
    check_profanity(name)
    business_type = data.business_type if data.business_type in FLYER_BUSINESS_TYPES else "other"
    kind = data.kind if data.kind in FLYER_KINDS else "suggestion_box"
    lang = i18n.normalize_language(data.language or i18n.current_language())
    prompt = (data.prompt or "").strip() or FLYER_DEFAULT_PROMPT[lang]
    check_profanity(prompt)
    email = data.email.lower().strip()
    # One person should not fill the page with communities
    recent = await db.communities.count_documents({"created_via": "flyer", "owner_email": email,
                                                   "created_at": {"$gte": datetime.utcnow() - timedelta(days=1)}})
    if recent >= 5:
        raise HTTPException(status_code=429, detail="Too many requests. Please try again in a moment.")
    slug = await unique_slug_from(name)
    code = "INT_" + secrets.token_hex(12).upper()
    campaign = re.sub(r"[^A-Za-z0-9_-]", "", (data.campaign or ""))[:40] or None
    community = Community(
        name=name, active_code=code, access_codes=[], moderator_email=email, slug=slug,
        visibility="unlisted", owner_user_id=None, owner_email=email,
        read_mode="owner" if kind == "suggestion_box" else "everyone", prompt=prompt, language=lang,
        listed=False, created_via="flyer",
        flyer={"campaign": campaign, "business_type": business_type, "kind": kind, "confirmed": False,
               "weekly_email": True, "last_digest_at": None, "print": None},
    )
    doc = community.dict()
    try:
        await db.communities.insert_one(dict(doc))
    except Exception:
        raise HTTPException(status_code=409, detail="This link is already taken")
    logger.info(f"Flyer community created: {slug} ({business_type}, {kind}, campaign={campaign})")
    sent = False
    try:
        sent = await send_flyer_confirmation(doc)
    except Exception as e:
        logger.error(f"Flyer confirmation email failed: {e}")
    urls = flyer_urls(doc)
    return {"id": doc["id"], "slug": slug, "name": name, "url": urls["url"], "setup_token": urls["setup_token"],
            "poster_url": urls["poster_url"], "email_sent": sent}


@api_router.get("/web/start-here/setup/{token}")
@limiter.limit("120/hour")
async def start_here_setup(token: str, request: Request):
    """What the "ready" page needs: the community, whether the email is confirmed, the print choice."""
    community = await flyer_community_from_token(token, "flyer_setup")
    flyer = community.get("flyer") or {}
    return {"id": community["id"], "name": community["name"], "slug": community["slug"],
            "url": f"{WEB_BASE_URL}/{community['slug']}", "prompt": community.get("prompt"),
            "kind": flyer.get("kind"), "business_type": flyer.get("business_type"),
            "language": community.get("language"),
            "confirmed": bool(flyer.get("confirmed")) or community.get("created_via") != "flyer",
            "email": mask_email(community.get("owner_email") or "") if community.get("created_via") == "flyer" else "", "print": flyer.get("print")}


@api_router.post("/web/start-here/setup/{token}/print")
@limiter.limit("30/hour")
async def start_here_print(token: str, data: FlyerPrintRequest, request: Request):
    community = await flyer_community_from_token(token, "flyer_setup")
    if data.choice == "self":
        printing = {"choice": "self", "at": datetime.utcnow()}
    elif data.choice == "print":
        required = {"name": data.name, "line1": data.line1, "city": data.city, "postcode": data.postcode, "country": data.country}
        if not all((v or "").strip() for v in required.values()):
            raise HTTPException(status_code=400, detail="Please fill in the delivery address")
        printing = {"choice": "print", "status": "requested", "at": datetime.utcnow(),
                    **{k: (v or "").strip() for k, v in data.dict(exclude={"choice"}).items()}}
    else:
        raise HTTPException(status_code=400, detail="Choose to print it yourself or ask us to print it")
    await db.communities.update_one({"id": community["id"]}, {"$set": {"flyer.print": printing}})
    if data.choice == "print":
        # Tell the admin: someone wants the poster and stickers posted to them
        try:
            if ADMIN_ALERT_EMAIL:
                rows = [("Community", community["name"]), ("Link", f"{WEB_BASE_URL}/{community['slug']}"),
                        ("Owner email", community.get("owner_email") or "(account owner)"),
                        ("Campaign", (community.get("flyer") or {}).get("campaign") or "-"),
                        ("Name", printing["name"]), ("Address", ", ".join(x for x in (printing["line1"], printing.get("line2")) if x)),
                        ("City", printing["city"]), ("Postcode", printing["postcode"]), ("Country", printing["country"]),
                        ("Phone", printing.get("phone") or "-")]
                body = "".join(f"<p style='margin:0 0 6px'><strong>{k}:</strong> {html_escape(str(v))}</p>" for k, v in rows)
                await send_email(ADMIN_ALERT_EMAIL, f"[FRIKT] Print request: {community['name']}",
                                 f"<h3>New print request</h3>{body}<p>Mark it as sent in the admin panel (Communities) once posted.</p>",
                                 "New print request\n" + "\n".join(f"{k}: {v}" for k, v in rows))
        except Exception as e:
            logger.error(f"Print request email failed: {e}")
    return {"saved": True, "print": printing}


@api_router.post("/communities/{community_id}/poster-link")
@limiter.limit("60/hour")
async def community_poster_link(community_id: str, request: Request, user: dict = Depends(require_auth)):
    """The owner opens the poster page (frikt.com/start-here/ready/...) from the app."""
    community = await get_owned_community_or_403(community_id, user)
    return {"url": flyer_urls(community)["poster_url"]}


@api_router.post("/web/start-here/setup/{token}/resend")
@limiter.limit("20/hour")
async def start_here_resend(token: str, request: Request):
    community = await flyer_community_from_token(token, "flyer_setup")
    check_person_limit(community["id"], "flyer_resend", (3, 3600))
    if (community.get("flyer") or {}).get("confirmed"):
        return {"sent": False, "already_confirmed": True}
    return {"sent": await send_flyer_confirmation(community), "already_confirmed": False}


@api_router.post("/web/start-here/confirm")
@limiter.limit("60/hour")
async def start_here_confirm(data: WebTokenRequest, request: Request):
    """The owner clicked the link in the email: create their account (random password) and
    make them the owner. If an account with that email exists, the community joins it."""
    community = await flyer_community_from_token(data.token, "flyer_confirm")
    email = (community.get("owner_email") or "").lower().strip()
    flyer = community.get("flyer") or {}
    user = await db.users.find_one({"email": email})
    created = False
    if not user:
        lang = i18n.normalize_language(community.get("language"))
        nickname = await generate_guest_name()
        role = "admin" if email in ADMIN_EMAILS else "user"
        new_user = User(email=email, name=nickname, role=role, language=lang)
        user = new_user.dict()
        # Nobody knows this password: the person signs in with "Forgot password" (or Apple / Google)
        user["password_hash"] = hash_password(secrets.token_urlsafe(24))
        user["displayName"] = nickname
        user["normalizedDisplayName"] = nickname.lower()
        user["generated_name"] = nickname
        user["registered_at"] = user["created_at"]
        user["created_via"] = "flyer"
        await db.users.insert_one(dict(user))
        created = True
    already = bool(flyer.get("confirmed"))
    if not already or not community.get("owner_user_id"):
        await db.communities.update_one({"id": community["id"]}, {"$set": {
            "owner_user_id": user["id"], "flyer.confirmed": True, "flyer.confirmed_at": datetime.utcnow()}})
        await add_community_access(user["id"], community["id"])
    return {"confirmed": True, "already": already, "account_created": created, "name": community["name"],
            "slug": community["slug"], "email": mask_email(email)}


@api_router.post("/web/start-here/unsubscribe")
@limiter.limit("60/hour")
async def start_here_unsubscribe(data: WebTokenRequest, request: Request):
    community_id = read_purpose_token(data.token, "flyer_unsub")
    if not community_id:
        raise HTTPException(status_code=400, detail="Invalid link")
    await db.communities.update_one({"id": community_id, "created_via": "flyer"}, {"$set": {"flyer.weekly_email": False}})
    return {"unsubscribed": True}


async def send_weekly_flyer_digests():
    """Monday morning (Melbourne): what was posted in each flyer community since the last email,
    only to confirmed owners and only when there is something new."""
    if not email_enabled():
        return
    from zoneinfo import ZoneInfo
    local = datetime.now(ZoneInfo("Australia/Melbourne"))
    if local.weekday() != 0 or not (8 <= local.hour < 18):
        return
    now = datetime.utcnow()
    cutoff = now - timedelta(days=6)
    communities = await db.communities.find(
        {"created_via": "flyer", "flyer.confirmed": True, "flyer.weekly_email": {"$ne": False},
         "$or": [{"flyer.last_digest_at": None}, {"flyer.last_digest_at": {"$lt": cutoff}}]}, {"_id": 0}).to_list(500)
    for c in communities:
        try:
            flyer = c.get("flyer") or {}
            since = flyer.get("last_digest_at") or flyer.get("confirmed_at") or c.get("created_at") or cutoff
            query = {"community_id": c["id"], "is_local": True, "is_hidden": False, "status": "active", "created_at": {"$gt": since}}
            shadowbanned = await get_shadowbanned_user_ids()
            if shadowbanned:
                query["user_id"] = {"$nin": shadowbanned}
            new_count = await db.problems.count_documents(query)
            if new_count == 0:
                continue
            top = await db.problems.find(query, {"_id": 0, "title": 1, "relates_count": 1}).sort(
                [("relates_count", -1), ("created_at", -1)]).limit(5).to_list(5)
            lang = i18n.normalize_language(c.get("language"))
            items = "".join(
                f'<p style="margin:0 0 12px;line-height:1.5"><strong>{html_escape(p["title"])}</strong>'
                f'<br><span style="color:#8F8A84;font-size:13px">{i18n.t_n("email.flyer.weekly.relates", p.get("relates_count") or 0, lang)}</span></p>'
                for p in top)
            unsub = f"{WEB_BASE_URL}/start-here/unsubscribe/{create_purpose_token(c['id'], 'flyer_unsub')}"
            html = email_layout(i18n.t("email.flyer.weekly.title", lang), f"""
<h1 style="font-size:22px;margin:0 0 6px">{i18n.t_n("email.flyer.weekly.heading", new_count, lang)}</h1>
<p style="line-height:1.6;color:#5F5A55;margin:0 0 18px">{i18n.t("email.flyer.weekly.intro", lang)}</p>
{items}
<p style="line-height:1.6;color:#5F5A55;font-size:13px;margin:22px 0 0">{i18n.t("email.flyer.weekly.more", lang)}</p>""",
                f'{i18n.t("email.flyer.weekly.footer", lang, name=html_escape(c["name"]))} '
                f'<a href="{html_escape(unsub)}" style="color:#8F8A84">{i18n.t("email.unsubscribe", lang)}</a>')
            text = (i18n.t("email.flyer.weekly.text", lang, n=new_count, name=c["name"], url=f"{WEB_BASE_URL}/{c['slug']}")
                    + "\n" + "\n".join(f"- {p['title']}" for p in top) + f"\n{i18n.t('email.unsubscribe_text', lang)}: {unsub}")
            if await send_email(c["owner_email"], i18n.t("email.flyer.weekly.subject", lang, name=c["name"]), html, text, unsubscribe_url=unsub):
                await db.communities.update_one({"id": c["id"]}, {"$set": {"flyer.last_digest_at": now}})
                await asyncio.sleep(0.6)
        except Exception as e:
            logger.error(f"Flyer digest failed for {c.get('id')}: {e}")


@api_router.get("/admin/flyer-communities")
async def admin_flyer_communities(admin: dict = Depends(require_admin)):
    """Communities made from the flyer page, newest first, with who to contact and print requests."""
    items = await db.communities.find({"$or": [{"created_via": "flyer"}, {"flyer.print.choice": "print"}]}, {"_id": 0}).sort("created_at", -1).to_list(500)
    result = []
    for c in items:
        flyer = c.get("flyer") or {}
        result.append({
            "id": c["id"], "name": c["name"], "slug": c["slug"], "email": c.get("owner_email"),
            "created_at": c.get("created_at"), "campaign": flyer.get("campaign"),
            "business_type": flyer.get("business_type"), "kind": flyer.get("kind"),
            "confirmed": bool(flyer.get("confirmed")) or c.get("created_via") != "flyer", "weekly_email": flyer.get("weekly_email") is not False,
            "print": flyer.get("print"),
            "frikt_count": await db.problems.count_documents({"community_id": c["id"], "is_local": True, "status": "active"}),
            # Where the QR was when someone wrote (from the ?s= in the poster's link)
            "placements": {p: await db.problems.count_documents({"community_id": c["id"], "placement": p}) for p in FLYER_PLACEMENTS},
        })
    return {"communities": result, "total": len(result)}


@api_router.post("/admin/flyer-communities/{community_id}/printed")
async def admin_flyer_mark_printed(community_id: str, admin: dict = Depends(require_admin)):
    """Mark a print request as sent."""
    result = await db.communities.update_one({"id": community_id, "flyer.print.choice": "print"},
                                             {"$set": {"flyer.print.status": "sent", "flyer.print.sent_at": datetime.utcnow()}})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Print request not found")
    return {"status": "sent"}


# ===================== ADMIN COMMUNITY ROUTES =====================

@api_router.post("/admin/communities")
async def admin_create_community(data: AdminCommunityCreate, admin: dict = Depends(require_admin)):
    """Create a new community. Accepts comma-separated codes."""
    raw_codes = [c.strip().upper() for c in (data.code or "").split(",") if c.strip()]
    seen = set()
    normalized_codes: list[str] = []
    for c in raw_codes:
        if c not in seen:
            seen.add(c)
            normalized_codes.append(c)
    if not normalized_codes:
        raise HTTPException(status_code=400, detail="Please provide at least one code")
    for c in normalized_codes:
        if len(c) > 32:
            raise HTTPException(status_code=400, detail=f"Code '{c}' is too long (max 32 chars)")
        if not re.match(r'^[A-Z0-9_]+$', c):
            raise HTTPException(status_code=400, detail=f"Code '{c}' contains invalid characters. Use letters, numbers and underscore only.")

    # Check code uniqueness against any other community
    existing = await db.communities.find_one(
        {"$or": [
            {"active_code": {"$in": normalized_codes}},
            {"access_codes": {"$in": normalized_codes}},
        ]}
    )
    if existing:
        raise HTTPException(status_code=400, detail="A community with one of these codes already exists")
    
    if data.slug:
        slug = normalize_slug(data.slug)
        error = validate_slug(slug)
        if error:
            raise HTTPException(status_code=400, detail=error)
        if await slug_in_use(slug):
            raise HTTPException(status_code=409, detail="This link is already taken")
    else:
        slug = await unique_slug_from(data.name)
    owner = await db.users.find_one({"email": data.moderator_email.lower().strip()}, {"_id": 0, "id": 1})
    community = Community(
        name=data.name,
        active_code=normalized_codes[0],
        access_codes=normalized_codes,
        moderator_email=data.moderator_email,
        slug=slug,
        description=(data.description or "").strip() or None,
        visibility="private",
        owner_user_id=owner["id"] if owner else None,
        owner_email=data.moderator_email.lower().strip(),
    )
    await db.communities.insert_one(community.dict())
    await log_admin_action(admin, "create_community", "community", community.id, {"name": data.name, "code": ",".join(normalized_codes)})
    return {"success": True, "community": community.dict()}

@api_router.put("/admin/communities/{community_id}/code")
async def admin_update_community_code(community_id: str, data: AdminCodeUpdate, admin: dict = Depends(require_admin)):
    """Change a community's invite code(s). Multiple comma-separated codes are accepted.

    Each code is treated as a separate valid join code for the same community.
    """
    # Parse comma-separated codes, normalize, dedupe, drop empties
    raw_codes = [c.strip().upper() for c in (data.new_code or "").split(",") if c.strip()]
    # Dedupe preserving order
    seen = set()
    normalized_codes: list[str] = []
    for c in raw_codes:
        if c not in seen:
            seen.add(c)
            normalized_codes.append(c)

    if not normalized_codes:
        raise HTTPException(status_code=400, detail="Please provide at least one code")

    # Each code can be max 32 chars, alphanumeric/underscore
    for c in normalized_codes:
        if len(c) > 32:
            raise HTTPException(status_code=400, detail=f"Code '{c}' is too long (max 32 chars)")
        if not re.match(r'^[A-Z0-9_]+$', c):
            raise HTTPException(status_code=400, detail=f"Code '{c}' contains invalid characters. Use letters, numbers and underscore only.")

    # Check that none of the codes are already used by a DIFFERENT community
    existing = await db.communities.find_one(
        {
            "$and": [
                {"id": {"$ne": community_id}},
                {"$or": [
                    {"active_code": {"$in": normalized_codes}},
                    {"access_codes": {"$in": normalized_codes}},
                ]},
            ]
        },
        {"_id": 0, "id": 1, "name": 1, "active_code": 1, "access_codes": 1}
    )
    if existing:
        raise HTTPException(status_code=400, detail=f"One of these codes is already in use by community '{existing.get('name', 'Unknown')}'")
    
    # active_code = first code (primary). access_codes = full list.
    update_payload = {
        "active_code": normalized_codes[0],
        "access_codes": normalized_codes,
    }
    result = await db.communities.update_one(
        {"id": community_id},
        {"$set": update_payload}
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Community not found")
    
    await log_admin_action(admin, "update_community_code", "community", community_id, {"codes": normalized_codes})
    return {"success": True, "active_code": normalized_codes[0], "access_codes": normalized_codes}

@api_router.get("/admin/communities")
async def admin_list_communities(search: Optional[str] = None, limit: int = 50, skip: int = 0, admin: dict = Depends(require_admin)):
    """List all communities with detailed stats for admin."""
    query = {}
    if search:
        query["name"] = {"$regex": safe_regex(search), "$options": "i"}
    
    communities = await db.communities.find(query, {"_id": 0}).sort("created_at", -1).skip(skip).limit(limit).to_list(limit)
    
    for c in communities:
        # Backward compatibility: if a community was created before multi-code support
        # was added it won't have access_codes. Normalize so the UI always has it.
        if not c.get("access_codes"):
            c["access_codes"] = [c["active_code"]] if c.get("active_code") else []
        c["member_count"] = await db.community_members.count_documents({"community_id": c["id"]})
        c["frikt_count"] = await db.problems.count_documents({"community_id": c["id"], "is_local": True, "status": "active"})
        c["pending_join_requests"] = await db.community_join_requests.count_documents({
            "community_id": c["id"],
            "status": "pending",
            "expires_at": {"$gte": datetime.utcnow()}
        })
    
    total = await db.communities.count_documents(query)
    return {"communities": communities, "total": total}

class CommunityAvatarUpload(BaseModel):
    image: str
    mimeType: str = "image/jpeg"

@api_router.post("/admin/communities/{community_id}/avatar")
async def admin_upload_community_avatar(community_id: str, data: CommunityAvatarUpload, admin: dict = Depends(require_admin)):
    """Upload or update a community's avatar image to Cloudinary. Admin only."""
    community = await db.communities.find_one({"id": community_id})
    if not community:
        raise HTTPException(status_code=404, detail="Community not found")
    
    import base64
    try:
        image_data = base64.b64decode(data.image)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid base64 image")
    
    if len(image_data) > 2 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File too large (max 2MB)")
    
    try:
        data_uri = f"data:{data.mimeType};base64,{data.image}"
        result = cloudinary.uploader.upload(
            data_uri,
            folder="frikt/communities",
            public_id=community_id,
            overwrite=True,
            resource_type="image",
            transformation=[
                {"width": 400, "height": 400, "crop": "fill", "gravity": "center", "quality": "auto", "fetch_format": "auto"}
            ],
            eager=[
                {"width": 400, "height": 400, "crop": "fill", "gravity": "center", "quality": "auto", "fetch_format": "auto"}
            ]
        )
        avatar_url = result.get("eager", [{}])[0].get("secure_url") or result["secure_url"]
    except Exception as e:
        logger.error(f"Cloudinary community avatar upload error: {e}")
        raise HTTPException(status_code=500, detail="Failed to upload image")
    
    await db.communities.update_one(
        {"id": community_id},
        {"$set": {"avatar_url": avatar_url}}
    )
    
    await log_admin_action(admin, "upload_community_avatar", "community", community_id)
    
    return {"url": avatar_url, "message": "Community avatar uploaded successfully"}

@api_router.get("/admin/community-requests")
async def admin_get_community_requests(admin: dict = Depends(require_admin)):
    """Get pending community creation requests."""
    requests = await db.community_requests.find(
        {"expires_at": {"$gte": datetime.utcnow()}, "status": {"$ne": "dismissed"}},
        {"_id": 0}
    ).sort("created_at", -1).to_list(100)
    return requests

@api_router.put("/admin/community-requests/{request_id}")
async def admin_update_community_request(request_id: str, data: dict, admin: dict = Depends(require_admin)):
    """Update a community creation request (dismiss/archive)."""
    status = data.get("status", "dismissed")
    result = await db.community_requests.update_one(
        {"id": request_id},
        {"$set": {"status": status}}
    )
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Request not found")
    await log_admin_action(admin, f"update_community_request_{status}", "community_request", request_id)
    return {"success": True}

@api_router.get("/admin/communities/{community_id}/join-requests")
async def admin_get_join_requests(community_id: str, admin: dict = Depends(require_admin)):
    """Get join requests for a specific community (pending + sent, non-expired)."""
    requests = await db.community_join_requests.find(
        {
            "community_id": community_id,
            "status": {"$in": ["pending", "sent"]},
            "expires_at": {"$gte": datetime.utcnow()}
        },
        {"_id": 0}
    ).sort("created_at", -1).to_list(100)
    return requests

@api_router.put("/admin/communities/{community_id}/join-requests/{request_id}")
async def admin_update_join_request(community_id: str, request_id: str, data: AdminJoinRequestUpdate, admin: dict = Depends(require_admin)):
    """Update a join request status (mark as sent)."""
    result = await db.community_join_requests.update_one(
        {"id": request_id, "community_id": community_id},
        {"$set": {"status": data.status}}
    )
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Join request not found")
    
    await log_admin_action(admin, "update_join_request", "community_join_request", request_id, {"status": data.status})
    return {"success": True}

@api_router.get("/admin/communities/{community_id}/members")
async def admin_get_community_members(community_id: str, search: str = "", skip: int = 0, limit: int = 50, admin: dict = Depends(require_admin)):
    """Get members of a specific community with user details."""
    members = await db.community_members.find({"community_id": community_id}, {"_id": 0}).to_list(1000)
    if not members:
        return {"members": [], "total": 0}
    
    user_ids = [m["user_id"] for m in members]
    user_query = {"id": {"$in": user_ids}}
    if search:
        user_query["$or"] = [
            {"name": {"$regex": safe_regex(search), "$options": "i"}},
            {"email": {"$regex": safe_regex(search), "$options": "i"}},
            {"displayName": {"$regex": safe_regex(search), "$options": "i"}},
        ]
    
    users = await db.users.find(user_query, {"_id": 0, "id": 1, "name": 1, "email": 1, "displayName": 1}).to_list(1000)
    user_map = {u["id"]: u for u in users}
    
    result = []
    for m in members:
        user = user_map.get(m["user_id"])
        if user:
            result.append({
                "user_id": m["user_id"],
                "username": user.get("displayName") or user.get("name", "Unknown"),
                "email": user.get("email", ""),
                "joined_at": m.get("joined_at", m.get("created_at", "")),
            })
    
    result.sort(key=lambda x: str(x.get("joined_at", "")), reverse=True)
    total = len(result)
    result = result[skip:skip + limit]
    return {"members": result, "total": total}

@api_router.get("/admin/communities/{community_id}/export")
async def admin_export_community_data(community_id: str, period: str = "all", admin: dict = Depends(require_admin)):
    """Export community frikt data as structured text."""
    community = await db.communities.find_one({"id": community_id}, {"_id": 0})
    if not community:
        raise HTTPException(status_code=404, detail="Community not found")
    
    query = {"community_id": community_id, "is_local": True, "status": "active"}
    if period != "all":
        days = {"7d": 7, "30d": 30, "90d": 90}.get(period, 0)
        if days:
            query["created_at"] = {"$gte": datetime.utcnow() - timedelta(days=days)}
    
    problems = await db.problems.find(query, {"_id": 0}).sort("created_at", -1).to_list(500)
    
    member_count = await db.community_members.count_documents({"community_id": community_id})
    period_label = {"all": "All time", "7d": "Last 7 days", "30d": "Last 30 days", "90d": "Last 90 days"}.get(period, period)
    
    lines = [
        f"COMMUNITY EXPORT: {community['name']}",
        f"Period: {period_label}",
        f"Members: {member_count}",
        f"Total frikts: {len(problems)}",
        "",
        "=" * 60,
    ]
    
    for i, p in enumerate(problems, 1):
        created = p.get('created_at', '')
        if hasattr(created, 'strftime'):
            created = created.strftime('%Y-%m-%d')
        
        # Get comments with threading
        all_comments = await db.comments.find({"problem_id": p["id"], "status": "active"}, {"_id": 0}).sort("created_at", 1).to_list(100)
        
        # Separate top-level and replies
        top_level = [c for c in all_comments if not c.get("parent_comment_id")]
        replies_map = {}
        for c in all_comments:
            pid = c.get("parent_comment_id")
            if pid:
                replies_map.setdefault(pid, []).append(c)
        
        lines.append("")
        lines.append(f"FRIKT: {p['title']}")
        lines.append(f"RELATES: {p.get('relates_count', 0)} | DATE: {created} | COMMENTS: {len(all_comments)}")
        
        for ci, comment in enumerate(top_level, 1):
            lines.append(f"COM{ci}: {comment.get('content', '')}")
            child_replies = replies_map.get(comment["id"], [])
            for ri, reply in enumerate(child_replies, 1):
                lines.append(f"COM{ci}.{ri}: {reply.get('content', '')}")
    
    lines.append("")
    lines.append("=" * 60)
    lines.append(f"END OF EXPORT")
    
    return {"content": "\n".join(lines), "filename": f"{community['name']}_export_{period}.txt"}

def _csv_response(rows: List[list], filename: str):
    import csv, io
    from fastapi.responses import Response
    buf = io.StringIO()
    writer = csv.writer(buf)
    for row in rows:
        # Neutralise spreadsheet formulas in user-written text (CSV injection)
        writer.writerow([("'" + v) if isinstance(v, str) and v[:1] in ("=", "+", "-", "@") else v for v in row])
    safe_name = re.sub(r'[^A-Za-z0-9_.-]+', '_', filename)
    return Response(
        content="\ufeff" + buf.getvalue(),  # BOM so Excel opens UTF-8 correctly
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{safe_name}"'},
    )


def _export_period_query(community_id: str, period: str) -> dict:
    query = {"community_id": community_id, "is_local": True, "status": "active"}
    days = {"7d": 7, "30d": 30, "90d": 90}.get(period, 0)
    if days:
        query["created_at"] = {"$gte": datetime.utcnow() - timedelta(days=days)}
    return query


@api_router.get("/admin/communities/{community_id}/export.csv")
async def admin_export_community_frikts_csv(community_id: str, period: str = "all", admin: dict = Depends(require_admin)):
    """All frikts of a community as CSV, for manual analysis and reports."""
    community = await db.communities.find_one({"id": community_id}, {"_id": 0})
    if not community:
        raise HTTPException(status_code=404, detail="Community not found")
    problems = await db.problems.find(_export_period_query(community_id, period), {"_id": 0}).sort("created_at", 1).to_list(100000)
    guest_ids = {
        u["id"] async for u in db.users.find(
            {"id": {"$in": list({p["user_id"] for p in problems})}, "is_guest": True}, {"_id": 0, "id": 1}
        )
    }
    rows = [["frikt_id", "created_at", "date", "text", "relates_count", "comments_count",
             "source", "author_name", "author_is_guest", "author_id", "community_id", "community_name", "community_slug"]]
    for p in problems:
        created = p.get("created_at")
        rows.append([
            p["id"], created.isoformat() if created else "", created.strftime("%Y-%m-%d") if created else "",
            p.get("title", ""), p.get("relates_count", 0), p.get("comments_count", 0),
            p.get("source", "app"), p.get("user_name", ""), p.get("user_id") in guest_ids, p.get("user_id"),
            community_id, community.get("name"), community.get("slug"),
        ])
    await log_admin_action(admin, "export_community_csv", "community", community_id, {"period": period, "rows": len(problems)})
    return _csv_response(rows, f"{community.get('slug') or community['name']}_frikts_{period}.csv")


@api_router.get("/admin/communities/{community_id}/relates.csv")
async def admin_export_community_relates_csv(community_id: str, period: str = "all", admin: dict = Depends(require_admin)):
    """Every relate on the community's frikts (who = pseudonymous user id), as CSV."""
    community = await db.communities.find_one({"id": community_id}, {"_id": 0})
    if not community:
        raise HTTPException(status_code=404, detail="Community not found")
    problems = await db.problems.find(_export_period_query(community_id, period), {"_id": 0, "id": 1, "title": 1}).to_list(100000)
    titles = {p["id"]: p["title"] for p in problems}
    relates = await db.relates.find({"problem_id": {"$in": list(titles)}}, {"_id": 0}).sort("created_at", 1).to_list(500000)
    guest_ids = {
        u["id"] async for u in db.users.find(
            {"id": {"$in": list({r["user_id"] for r in relates})}, "is_guest": True}, {"_id": 0, "id": 1}
        )
    }
    rows = [["frikt_id", "frikt_text", "related_at", "user_id", "user_is_guest"]]
    for r in relates:
        created = r.get("created_at")
        rows.append([r["problem_id"], titles.get(r["problem_id"], ""), created.isoformat() if created else "",
                     r["user_id"], r["user_id"] in guest_ids])
    await log_admin_action(admin, "export_community_relates_csv", "community", community_id, {"period": period, "rows": len(relates)})
    return _csv_response(rows, f"{community.get('slug') or community['name']}_relates_{period}.csv")

# ===================== HEALTH CHECK =====================

@api_router.get("/")
async def root():
    return {"message": "PathGro API", "status": "healthy"}

@api_router.get("/health")
async def health():
    return {"status": "healthy"}

@api_router.post("/admin/sync-problem-stats")
async def sync_problem_stats(admin: dict = Depends(require_admin)):
    """Recalculate relates_count, comments_count, and unique_commenters for all problems."""
    corrections = 0
    problems = await db.problems.find({}, {"id": 1, "relates_count": 1, "comments_count": 1, "unique_commenters": 1}).to_list(50000)
    
    for problem in problems:
        pid = problem["id"]
        
        # Count relates
        actual_relates = await db.relates.count_documents({"problem_id": pid})
        
        # Count non-removed/hidden comments
        actual_comments = await db.comments.count_documents({
            "problem_id": pid,
            "status": {"$nin": ["removed", "hidden"]}
        })
        
        # Count unique commenters
        commenter_ids = await db.comments.distinct("user_id", {
            "problem_id": pid,
            "status": {"$nin": ["removed", "hidden"]}
        })
        actual_unique = len(commenter_ids)
        
        old_relates = problem.get("relates_count", 0)
        old_comments = problem.get("comments_count", 0)
        old_unique = problem.get("unique_commenters", 0)
        
        if old_relates != actual_relates or old_comments != actual_comments or old_unique != actual_unique:
            await db.problems.update_one(
                {"id": pid},
                {"$set": {
                    "relates_count": actual_relates,
                    "comments_count": actual_comments,
                    "unique_commenters": actual_unique
                }}
            )
            corrections += 1
    
    await log_admin_action(admin, "sync_problem_stats", "system", "", {"corrections": corrections, "total_problems": len(problems)})
    logger.info(f"Problem stats sync complete: {corrections} corrections out of {len(problems)} problems")
    return {"success": True, "corrections": corrections, "total_problems": len(problems)}

# Include router
app.include_router(api_router)

ALLOWED_ORIGINS = os.environ.get("FRONTEND_ORIGINS", "https://frikt.com,https://www.frikt.com").split(",")

# Lovable preview/staging domains (e.g. https://<id>.lovable.app). The API uses bearer tokens,
# not cookies, so allowing these origins doesn't expose sessions.
ALLOWED_ORIGIN_REGEX = os.environ.get(
    "FRONTEND_ORIGIN_REGEX", r"https://([a-z0-9-]+\.)*(lovable\.app|lovableproject\.com)"
)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=ALLOWED_ORIGINS,
    allow_origin_regex=ALLOWED_ORIGIN_REGEX or None,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Reads Accept-Language so error messages, badges, categories and the daily theme come back in
# the language the app or website is showing
app.add_middleware(i18n.LanguageMiddleware)


async def migrate_communities_v2():
    """Idempotent: give every community a slug, a visibility and an owner, and index slugs."""
    async for c in db.communities.find({"$or": [{"slug": {"$exists": False}}, {"slug": None}]}, {"_id": 0}):
        updates = {"slug": await unique_slug_from(c.get("name", "community"))}
        if not c.get("visibility"):
            updates["visibility"] = "private"  # they all worked with invite codes
        if not c.get("owner_email") and c.get("moderator_email"):
            updates["owner_email"] = c["moderator_email"].lower().strip()
        if not c.get("owner_user_id") and c.get("moderator_email"):
            owner = await db.users.find_one({"email": c["moderator_email"].lower().strip()}, {"_id": 0, "id": 1})
            if owner:
                updates["owner_user_id"] = owner["id"]
        await db.communities.update_one({"id": c["id"]}, {"$set": updates})
        logger.info(f"Community {c.get('name')} -> frikt.com/{updates['slug']}")
    await db.communities.create_index("slug", unique=True, sparse=True)
    await db.relates.create_index([("problem_id", 1), ("user_id", 1)])


async def log_storage_report():
    """Write a disk usage summary to the logs on startup (search the logs for "STORAGE").

    Read-only: lists every database and, for the app database, each collection's size, so
    it's easy to see what fills the MongoDB volume. Never raises.
    """
    mb = lambda n: f"{(n or 0) / (1024 * 1024):.1f} MB"
    try:
        stats = await db.command("dbStats")
        fs_used, fs_total = stats.get("fsUsedSize"), stats.get("fsTotalSize")
        if fs_total:
            logger.info(f"STORAGE disk: {mb(fs_used)} used of {mb(fs_total)} ({mb(fs_total - fs_used)} free)")
    except Exception as e:
        logger.info(f"STORAGE disk: unavailable ({e})")
    try:
        listing = await client.admin.command("listDatabases")
        total = 0
        for d in sorted(listing.get("databases", []), key=lambda d: -(d.get("sizeOnDisk") or 0)):
            total += d.get("sizeOnDisk") or 0
            logger.info(f"STORAGE database {d.get('name')}: {mb(d.get('sizeOnDisk'))} on disk")
        logger.info(f"STORAGE all databases: {mb(total)} on disk (the rest of the used disk is MongoDB's own files: journal, diagnostic.data, logs)")
    except Exception as e:
        logger.info(f"STORAGE databases: unavailable ({e})")
    try:
        rows = []
        for name in await db.list_collection_names():
            try:
                cs = await db.command("collStats", name)
            except Exception:
                # Newer MongoDB versions: the $collStats aggregation stage
                try:
                    agg = await db[name].aggregate([{"$collStats": {"storageStats": {}}}]).to_list(1)
                    cs = agg[0]["storageStats"] if agg else None
                except Exception:
                    cs = None
            if cs:
                rows.append((cs.get("storageSize", 0) + cs.get("totalIndexSize", 0), name, cs))
        for total, name, cs in sorted(rows, reverse=True)[:25]:
            logger.info(
                f"STORAGE collection {name}: {mb(total)} on disk "
                f"(data {mb(cs.get('storageSize'))}, indexes {mb(cs.get('totalIndexSize'))}, {cs.get('count', 0)} documents)"
            )
    except Exception as e:
        logger.info(f"STORAGE collections: unavailable ({e})")


@app.on_event("startup")
async def startup_event():
    """Start background tasks on app startup."""
    asyncio.create_task(notification_batch_processor())
    asyncio.create_task(engagement_loop())
    
    # Communities v2: users can be in many communities. Replace the old one-community-per-user
    # index with one-row-per-(user, community), and give existing communities a slug.
    try:
        existing_indexes = await db.community_members.index_information()
        for name, info in existing_indexes.items():
            if info.get("unique") and [k for k, _ in info.get("key", [])] == ["user_id"]:
                await db.community_members.drop_index(name)
                logger.info(f"Dropped one-community-per-user index {name}")
        await db.community_members.create_index([("user_id", 1), ("community_id", 1)], unique=True)
    except Exception as e:
        logger.warning(f"community_members index migration warning: {e}")
    try:
        await migrate_communities_v2()
    except Exception as e:
        logger.error(f"Communities v2 migration failed: {e}")
    
    # Create unique indexes for data integrity
    try:
        await db.communities.create_index("active_code", unique=True)
        await db.blocked_users.create_index(
            [("blocker_user_id", 1), ("blocked_user_id", 1)], unique=True
        )
        logger.info("Database indexes created successfully")
    except Exception as e:
        logger.warning(f"Index creation warning (may already exist): {e}")
    
    # FIX 16: Mark all existing users without onboarding_completed as completed
    try:
        result = await db.users.update_many(
            {"onboarding_completed": {"$exists": False}},
            {"$set": {"onboarding_completed": True}}
        )
        if result.modified_count > 0:
            logger.info(f"Marked {result.modified_count} existing users as onboarding_completed")
    except Exception as e:
        logger.warning(f"Onboarding migration warning: {e}")
    
    logger.info("Notification batch processor started")
    
    # Disk usage summary in the logs (read-only, runs in the background)
    asyncio.create_task(log_storage_report())

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
