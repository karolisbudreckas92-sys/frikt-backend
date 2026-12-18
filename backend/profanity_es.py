"""Spanish blocked-words check (moderation/blocked_words_es.txt).

The English filter (better_profanity) only knows English words. This one does the same job for
Spanish: whole words and phrases only, accents ignored (but not the ñ), and the usual tricks to
get around a filter (p.u.t.a, p u t a, put@, 3 for e...) are caught. It is used next to the
English filter, on everything people write, whatever language they use.
"""
import re
import unicodedata
from pathlib import Path

WORDS_PATH = Path(__file__).parent / "moderation" / "blocked_words_es.txt"

_LEET = str.maketrans({"@": "a", "4": "a", "3": "e", "1": "i", "0": "o", "$": "s", "5": "s", "7": "t"})
# three or more single letters separated by dots, dashes, underscores, asterisks or spaces
_SPACED_LETTERS = re.compile(r"(?<![a-zñ0-9])(?:[a-zñ0-9@$][\s.\-_*]+){2,}[a-zñ0-9@$](?![a-zñ0-9])")


def normalize(text: str) -> str:
    """Lowercase, no accents (the ñ stays an ñ), single spaces."""
    text = unicodedata.normalize("NFC", text or "").lower().replace("ñ", "\u0001")
    text = "".join(c for c in unicodedata.normalize("NFD", text) if unicodedata.category(c) != "Mn")
    return text.replace("\u0001", "ñ")


def _read_words(path: Path) -> list:
    if not path.exists():
        return []
    words = []
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#"):
            words.append(normalize(line))
    return list(dict.fromkeys(words))


def _compile(words: list):
    if not words:
        return None
    # longest first so a phrase wins over a word inside it
    parts = [r"\s+".join(re.escape(w) for w in word.split()) for word in sorted(words, key=len, reverse=True)]
    return re.compile(r"(?<![a-zñ0-9])(?:" + "|".join(parts) + r")(?![a-zñ0-9])")


_blocked = _compile(_read_words(WORDS_PATH))


def contains_spanish_profanity(text: str) -> bool:
    if not text or _blocked is None:
        return False
    plain = normalize(text)
    variants = [plain, plain.translate(_LEET)]
    # "p.u.t.a" / "p u t a" -> "puta"
    joined = _SPACED_LETTERS.sub(lambda m: re.sub(r"[\s.\-_*]+", "", m.group(0)), plain)
    if joined != plain:
        variants += [joined, joined.translate(_LEET)]
    return any(_blocked.search(v) for v in variants)
