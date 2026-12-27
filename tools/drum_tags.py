#!/usr/bin/env python3
"""Conservative drum-tag proposal and apply tool for Maschine+.

Runs on the Maschine+ (or on a copied complete.db3) so the library database never
has to be transferred. The rules are deliberately narrow: only clear folder names
and clear leading filename tokens are used. Ambiguous names are left for review.
"""
import argparse
import json
import re
import sqlite3
import sys
from collections import Counter, defaultdict
from functools import lru_cache

DEFAULT_DB = "/ni/db3-database/komplete.db3"

# canonical tag -> (category, subcategory) in k_category
TAG_SPECS = {
    "kick": ("Drums", "Kick"),
    "snare": ("Drums", "Snare"),
    "clap": ("Drums", "Clap"),
    "hat": ("Drums", "Hi-Hat"),
    "openhat": ("Drums", "Hi-Hat Open"),
    "perc": ("Drums", "Percussion"),
    "tom": ("Drums", "Tom"),
    "cymbal": ("Drums", "Cymbal"),
    "sfx": ("Drums", "SFX"),
    "drum_pattern": ("Drums", "Drum Pattern"),
    "breaks": ("Breaks", None),
    "subbass": ("Bass", "Sub Bass"),
    "bass": ("Bass", "Synth"),
    "vocal": ("Vocal", None),
}

# Longer, more specific phrases first. A text can contain several of these;
# folder resolution below decides whether that is unambiguous.
TERMS = [
    ("kick", ["bass drum", "bass drums", "kick drum", "kick drums"]),
    ("openhat", ["open hat", "open hats", "openhat", "openhats", "hi hat open", "hi-hat open", "hat open"]),
    ("hat", ["hi hat", "hi-hat", "hihat", "hat", "hats"]),
    ("kick", ["kick", "kicks"]),
    ("snare", ["snare", "snares"]),
    ("clap", ["clap", "claps"]),
    ("perc", ["percussion", "percs", "perc", "shaker", "shakers", "conga", "congas", "djembe", "bongo", "bongos", "cowbell", "cowbells", "tambourine", "triangle", "clave", "claves", "timbale", "timbales", "wood block", "woodblock", "rim", "rimshot", "sticks"]),
    ("tom", ["tom", "toms"]),
    ("cymbal", ["cymbal", "cymbals", "crash", "crashes", "ride", "rides", "splash", "china"]),
    ("sfx", ["sfx", "fx", "riser", "risers", "sweep", "sweeps", "noise", "noises", "impact"]),
    ("drum_pattern", ["drum loop", "drum loops", "top loop", "top loops", "drum pattern", "drum patterns"]),
    ("breaks", ["break", "breaks", "breakbeat", "breakbeats", "drum break", "drum breaks"]),
    ("subbass", ["808", "808s", "sub bass", "subbass", "sub"]),
    ("bass", ["bass", "basses"]),
    ("vocal", ["vocal", "vocals", "vox", "acapella", "acapellas", "acappella", "a cappella", "voice"]),
]

# Terms safe enough to use when they are the first words of a filename.
LEADING_TERMS = {"openhat", "hat", "kick", "snare", "clap", "perc", "tom", "cymbal",
                 "sfx", "subbass", "bass", "vocal", "breaks", "drum_pattern"}

DRUM_KEYS = {"kick", "snare", "clap", "hat", "openhat", "perc", "tom", "cymbal", "sfx", "drum_pattern"}


@lru_cache(maxsize=None)
def norm(text):
    """Normalize a folder/file name for token matching."""
    s = str(text or "").lower()
    s = re.sub(r"[\(\[\{].*?[\)\]\}]", " ", s)
    s = re.sub(r"[^a-z0-9#]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


@lru_cache(maxsize=None)
def term_categories(text):
    """Return the set of canonical keys that occur as whole words/phrases in text."""
    s = norm(text)
    found = set()
    for key, phrases in TERMS:
        for phrase in phrases:
            if not phrase:
                continue
            # Words/phrases must be bounded by non-alphanumerics in the normalized text.
            if re.search(r"(?<![a-z0-9])" + re.escape(phrase) + r"(?![a-z0-9])", s):
                found.add(key)
                break
    return frozenset(found)


def resolve_folder(keys):
    """Resolve categories seen in folder names, leaving genuinely mixed folders alone."""
    keys = set(keys)
    # "Open Hats" also contains "Hats"; keep the more specific category.
    if "openhat" in keys and "hat" in keys:
        keys.discard("hat")
    if not keys:
        return None
    if len(keys) == 1:
        return next(iter(keys))
    # An artist/pack name can contain 808 while a subfolder clearly says Kicks.
    drums = keys & DRUM_KEYS
    if len(drums) == 1:
        # e.g. "808 Mafia Kicks" = Kick + subbass; the drum word is the useful one.
        others = keys - drums
        if all(k in {"subbass", "bass", "vocal", "breaks"} for k in others):
            return next(iter(drums))
    # Bass + 808 in one folder is not a clear category; let the filename decide.
    return None


@lru_cache(maxsize=None)
def leading_key(filename):
    """A clear type at the start of a filename, e.g. 'Clap 17 ...'.

    A leading word alone is not enough: "Tom Jones" is not a tom, while
    "Tom 10" and "Clap 17" are. Require the phrase to be either the whole
    name or followed by a numeric take/slot marker. This keeps artist names,
    song titles and pack prefixes out of the automatic pass.
    """
    s = norm(filename)
    s = re.sub(r"^(?:\d+\s+)+", "", s)  # leading track numbers
    if not s:
        return None
    for key, phrases in TERMS:
        if key not in LEADING_TERMS:
            continue
        for phrase in sorted(phrases, key=len, reverse=True):
            # Require a take/slot number after the type. The phrase may follow
            # a short pack prefix ("TBE - Open Hat 1", "Vinyl Beatkit - Kick - 045").
            if re.search(r"(?<![a-z0-9])" + re.escape(phrase) + r"\s+\d+(?:bpm)?(?![a-z0-9])", s):
                return key
            if s == phrase:
                return key
    return None


def rel_under_drums(path):
    m = re.search(r"/User Content/drums/(.*)$", str(path or ""), re.I)
    return m.group(1) if m else ""


def classify(path):
    """Return (tag key, source) or (None, None)."""
    rel = rel_under_drums(path)
    if not rel:
        return None, None
    parts = rel.split("/")
    if len(parts) < 2:
        return None, None
    filename = parts[-1]
    folders = parts[:-1]
    # 1. leading filename type is the strongest and handles mixed folders
    key = leading_key(filename)
    if key:
        return key, "filename"
    # 2. folder names. If a folder is ambiguous (bass & 808), leave it for review.
    found = set()
    for folder in folders:
        found |= term_categories(folder)
    key = resolve_folder(found)
    if key:
        return key, "folder"
    return None, None


def open_db(path, readonly):
    if readonly:
        uri = "file:" + os_quote(path) + "?mode=ro"
        con = sqlite3.connect(uri, uri=True)
    else:
        con = sqlite3.connect(path)
    con.execute("PRAGMA busy_timeout=15000")
    return con


def os_quote(path):
    # sqlite file: URI; spaces need percent encoding
    from urllib.parse import quote
    return quote(str(path), safe="/:")


def category_ids(con):
    ids = {}
    for key, (cat, sub) in TAG_SPECS.items():
        row = con.execute(
            "select id from k_category where category=? and subcategory is ? and subsubcategory is null",
            (cat, sub),
        ).fetchone()
        if not row:
            raise RuntimeError("missing category in library DB: %s/%s" % (cat, sub))
        ids[key] = row[0]
    return ids


def tag_label(key):
    cat, sub = TAG_SPECS[key]
    return cat + ("/" + sub if sub else "")


def build_plan(con, ids):
    rows = con.execute(
        """select s.id, s.name, s.file_name, b.entry1, b.entry2, b.entry3, cp.path
           from k_sound_info s
           join k_bank_chain b on b.id=s.bank_chain_id
           join k_content_path cp on cp.id=s.content_path_id
           where lower(b.entry2)='drums'
           order by b.entry3, s.id"""
    ).fetchall()
    tagged = {r[0] for r in con.execute(
        "select distinct sound_info_id from k_sound_info_category").fetchall()}
    proposals = []
    unmatched = []
    unmatched_kit = Counter()
    total_tagged = 0
    for rid, name, path, product, bank, kit, content in rows:
        if rid in tagged:
            total_tagged += 1
            continue
        key, source = classify(path)
        if key:
            proposals.append({
                "id": rid,
                "name": name,
                "file": path,
                "kit": kit,
                "key": key,
                "tag": tag_label(key),
                "category_id": ids[key],
                "source": source,
            })
        else:
            unmatched.append({
                "id": rid,
                "name": name,
                "file": path,
                "kit": kit,
            })
            unmatched_kit[kit or ""] += 1
    suggested = Counter(p["tag"] for p in proposals)
    return {
        "mode": "plan",
        "total": len(rows),
        "already_tagged": total_tagged,
        "matched": len(proposals),
        "unmatched": len(unmatched),
        "suggested": [{"tag": k, "count": v} for k, v in sorted(suggested.items(), key=lambda kv: (-kv[1], kv[0]))],
        "unmatched_by_kit": [{"kit": k, "count": v} for k, v in sorted(unmatched_kit.items(), key=lambda kv: (-kv[1], kv[0]))],
        "unmatched_samples": unmatched,
        "proposals": proposals,
    }


def apply_plan(con, ids, plan, expect=None):
    if expect is not None and int(expect) != plan["matched"]:
        raise RuntimeError(
            "tag plan changed: expected %s, now %s; rescan before applying" %
            (expect, plan["matched"]))
    if not plan["proposals"]:
        return {"mode": "apply", "inserted": 0, "rows_tagged": 0, "matched": 0,
                "unmatched": plan["unmatched"], "already_tagged": plan["already_tagged"]}
    inserted = 0
    try:
        con.execute("begin immediate")
        for p in plan["proposals"]:
            cur = con.execute(
                "insert or ignore into k_sound_info_category(sound_info_id, category_id) values(?, ?)",
                (p["id"], p["category_id"]))
            inserted += cur.rowcount if cur.rowcount and cur.rowcount > 0 else 0
        con.commit()
    except Exception:
        con.rollback()
        raise
    return {
        "mode": "apply",
        "inserted": inserted,
        "rows_tagged": len(plan["proposals"]),
        "matched": plan["matched"],
        "unmatched": plan["unmatched"],
        "already_tagged": plan["already_tagged"],
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("mode", choices=["plan", "apply"])
    ap.add_argument("--db", default=DEFAULT_DB)
    ap.add_argument("--expect", type=int, default=None)
    a = ap.parse_args()
    con = open_db(a.db, a.mode == "plan")
    ids = category_ids(con)
    plan = build_plan(con, ids)
    if a.mode == "apply":
        result = apply_plan(con, ids, plan, a.expect)
        # The UI does not need the full review list after applying.
        result.pop("proposals", None)
        print(json.dumps(result, ensure_ascii=False))
    else:
        # The UI needs the summary and the review list; the matched proposals
        # are deliberately left out to keep the SSH response small.
        out = dict(plan)
        out.pop("proposals", None)
        print(json.dumps(out, ensure_ascii=False))
    con.close()


if __name__ == "__main__":
    main()
