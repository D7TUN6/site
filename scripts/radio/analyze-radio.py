#!/usr/bin/env python3
"""Essentia-based audio analysis for the d7tun6 radio scheduler.

Reads the release manifest, analyses every playable source with Essentia on
the CPU (BPM, danceability, onset rate, key, loudness, timbre), then adds a
cheap intro/outro shape measurement from the decoded PCM. The result is a
per-track feature record the site server turns into rotation buckets:

  heavy_rotation  energetic, starts immediately
  deep_cuts       everything else that still works as a standalone track
  field_recordings  slow / ambient / drone material for the night block
  rejected        long silent/build-up intros or abrupt endings

Usage:
  python3 analyze-radio.py <manifest.json> <output.json> [--limit N] [--jobs N]
"""
import json
import math
import os
import re
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ProcessPoolExecutor, as_completed

SR = 22050
INTRO_WINDOW = 30.0
LOW_RMS_DB = -38.0


def _essentia():
    # Imported inside workers so the pool forks cleanly.
    import essentia.standard as es
    return es


def decode_pcm(path, seconds=None):
    """Decode to mono float32 at SR via ffmpeg; returns numpy array."""
    import numpy as np
    cmd = [
        "ffmpeg", "-v", "error", "-i", path,
        "-f", "f32le", "-acodec", "pcm_f32le", "-ac", "1", "-ar", str(SR),
        "-",
    ]
    if seconds:
        cmd[-1:-1] = ["-t", str(seconds)]
    proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, check=False)
    if proc.returncode != 0 or len(proc.stdout) < 4:
        return np.zeros(0, dtype="float32")
    return np.frombuffer(proc.stdout, dtype="<f4")


def rms_db(block):
    import numpy as np
    if len(block) == 0:
        return -120.0
    rms = float(np.sqrt(np.mean(block.astype("float64") ** 2)))
    return 20.0 * math.log10(max(rms, 1e-9))


def shape_features_array(full):
    """Cheap intro / outro shape from an already decoded mono array."""
    import numpy as np
    if len(full) == 0:
        return {
            "duration": 0.0,
            "lead_quiet_s": 0.0,
            "intro_mean_db": -120.0,
            "body_mean_db": -120.0,
            "outro_slope_db": 0.0,
            "tail_db": -120.0,
            "abrupt_end": False,
            "intro_buildup": False,
        }
    duration = len(full) / SR
    win = max(1, int(SR * 0.25))
    n = len(full) // win
    frames = full[: n * win].reshape(n, win)
    frame_db = np.array([rms_db(f) for f in frames])

    # leading quiet frames (below LOW_RMS_DB), allow a 1-frame noise spike
    lead = 0
    for i, db in enumerate(frame_db):
        if db < LOW_RMS_DB:
            lead = i + 1
        elif i < 4:  # ignore a click in the first second
            continue
        else:
            break
    lead_s = lead * win / SR

    intro_frames = frame_db[: int(INTRO_WINDOW / (win / SR))]
    body = frame_db[int(INTRO_WINDOW / (win / SR)):] if duration > INTRO_WINDOW * 1.25 else frame_db
    intro_db = float(np.mean(intro_frames)) if len(intro_frames) else -120.0
    body_db = float(np.mean(body)) if len(body) else intro_db
    # A track that only wakes up after a long sub-body-level stretch is an
    # album intro, not a radio track.
    quiet_intro_s = 0.0
    if len(intro_frames):
        for i, db in enumerate(intro_frames):
            if db < body_db - 12.0:
                quiet_intro_s = (i + 1) * win / SR
            else:
                break

    tail = frame_db[-8:] if len(frame_db) >= 8 else frame_db
    tail_db = float(np.mean(tail)) if len(tail) else -120.0
    pre_tail = frame_db[-40:-8] if len(frame_db) >= 40 else frame_db
    pre_db = float(np.mean(pre_tail)) if len(pre_tail) else tail_db
    # Hard cut = loud right up to EOF with no fade relative to the preceding
    # section. A normal track fades or ends in reverb, so the tail sits lower.
    abrupt = bool(len(frame_db) >= 8 and tail_db > -30.0 and tail_db > pre_db - 1.5)

    return {
        "duration": round(duration, 3),
        "lead_quiet_s": round(lead_s, 2),
        "intro_mean_db": round(intro_db, 2),
        "body_mean_db": round(body_db, 2),
        "quiet_intro_s": round(quiet_intro_s, 2),
        "outro_slope_db": round(tail_db - pre_db, 2),
        "tail_db": round(tail_db, 2),
        "abrupt_end": abrupt,
        "intro_buildup": bool(quiet_intro_s > 18.0 or lead_s > 18.0),
    }


def shape_features(path):
    """Cheap intro / outro shape: leading quiet time, buildup, hard cut."""
    return shape_features_array(decode_pcm(path))


def analyse_one(job):
    es = _essentia()
    import numpy as np
    path, meta = job
    started = time.time()
    try:
        # Decode with ffmpeg first: Essentia's own AudioLoader has no Opus
        # support and can segfault the worker on a damaged Ogg stream.
        audio = decode_pcm(path)
        if len(audio) < SR * 0.5:
            raise RuntimeError("could not decode audio")
        duration = len(audio) / SR
        bpm, _beats, bpm_conf, _est, _intervals = es.RhythmExtractor2013(method="degara")(audio)
        dance_overall, dance_bands = es.Danceability()(audio)
        key, scale, key_strength = es.KeyExtractor()(audio)
        loudness = float(es.Loudness()(audio))
        dynamic, dyn_loud = es.DynamicComplexity()(audio)
        _onsets, onset_rate = es.OnsetRate()(audio)
        zcr = float(es.ZeroCrossingRate()(audio))
        centroid = float(es.SpectralCentroidTime()(audio))
        shape = shape_features_array(audio)
        rec = {
            **meta,
            "path": path,
            "duration": round(duration, 3),
            "bpm": round(float(bpm), 2),
            "bpmConfidence": round(float(bpm_conf), 3),
            "danceability": round(float(dance_overall), 3),
            "danceBands": [round(float(x), 3) for x in np.asarray(dance_bands).tolist()],
            "key": key,
            "scale": scale,
            "keyStrength": round(float(key_strength), 3),
            "loudness": round(loudness, 3),
            "dynamicComplexity": round(float(dynamic), 3),
            "dynamicLoudness": round(float(dyn_loud), 3),
            "onsetRate": round(float(onset_rate), 3),
            "zcr": round(zcr, 4),
            "spectralCentroid": round(centroid, 1),
            "analysisSeconds": round(time.time() - started, 2),
            "ok": True,
        }
        rec.update(shape)
        return rec
    except Exception as exc:  # keep one bad file from killing the batch
        try:
            shape = shape_features(path)
        except Exception:
            shape = {}
        return {**meta, "path": path, "ok": False, "error": str(exc), "analysisSeconds": round(time.time() - started, 2), **shape}


def classify(rec):
    """Feature rules -> day/night buckets + a human-readable genre tag.

    Day rotation: hard, normal (rejected tracks are excluded).
    Night rotation: ambient, light, liminal (all non-rejected tracks receive
    one of the three so a complete night cycle can be assembled).
    """
    if not rec.get("ok"):
        return "rejected", "none", "unreadable"
    dur = rec.get("duration") or 0
    bpm = rec.get("bpm") or 0
    dance = rec.get("danceability") or 0
    onset = rec.get("onsetRate") or 0
    centroid = rec.get("spectralCentroid") or 0
    zcr = rec.get("zcr") or 0
    dyn = rec.get("dynamicComplexity") or 0

    # Album interludes / fillers that cannot stand alone on the radio.
    if rec.get("intro_buildup") or (rec.get("lead_quiet_s") or 0) > 20 or rec.get("abrupt_end"):
        return "rejected", "none", "bad-edit"
    if dur < 45:
        return "rejected", "none", "short"

    if bpm >= 165 and onset >= 3.2:
        genre = "fast-idm"
    elif 118 <= bpm <= 160 and (dance >= 1.0 or onset >= 3.5):
        genre = "techno-electro"
    elif 95 <= bpm <= 130 and dance >= 0.8:
        genre = "idm-breaks"
    elif bpm >= 160:
        genre = "breakcore"
    elif zcr > 0.16 and centroid > 3200:
        genre = "noise-industrial"
    elif bpm < 80 and onset < 1.5:
        genre = "ambient"
    elif bpm < 110:
        genre = "downtempo"
    elif dyn > 8 and centroid > 2600:
        genre = "experimental"
    else:
        genre = "electronic"

    hard = dur >= 60 and (
        (bpm >= 112 and (dance >= 0.95 or onset >= 2.6))
        or bpm >= 140
        or (onset >= 3.2 and dance >= 0.9)
    )
    day_bucket = "hard" if hard else "normal"

    ambientish = onset < 1.8 and dance < 0.9 and bpm < 105 and centroid < 3200
    if ambientish or (dur >= 150 and onset < 1.1 and bpm < 90):
        night_bucket = "ambient"
    elif (onset < 2.4 and (bpm < 105 or centroid < 2300 or zcr > 0.10)) or (dyn > 7 and bpm < 115):
        night_bucket = "liminal"
    else:
        night_bucket = "light"
    return day_bucket, night_bucket, genre


def main():
    if len(sys.argv) < 3:
        print(__doc__, file=sys.stderr)
        return 2
    manifest_path, out_path = sys.argv[1], sys.argv[2]
    limit = None
    jobs = max(1, min(4, (os.cpu_count() or 2)))
    extra_manifests = []
    args = sys.argv[3:]
    i = 0
    while i < len(args):
        a = args[i]
        if a == "--limit" and i + 1 < len(args):
            limit = int(args[i + 1])
            i += 2
            continue
        if a == "--jobs" and i + 1 < len(args):
            jobs = int(args[i + 1])
            i += 2
            continue
        if a == "--extra-manifest" and i + 1 < len(args):
            extra_manifests.append(args[i + 1])
            i += 2
            continue
        i += 1

    manifests = [manifest_path] + extra_manifests
    root = os.path.dirname(os.path.abspath(manifest_path))
    while root != "/" and not os.path.isdir(os.path.join(root, "public")):
        root = os.path.dirname(root)
    jobs_list = []
    seen = set()
    for mpath in manifests:
        try:
            manifest = json.load(open(mpath, encoding="utf-8"))
        except Exception:
            continue
        for rel in manifest.get("releases") or []:
            album = rel.get("albumName") or rel.get("sourceDirName") or ""
            slug = rel.get("slug") or ""
            artist = rel.get("artist") or "D7TUN6"
            year = rel.get("year") or rel.get("releaseYear") or ""
            if not year:
                date = str(rel.get("releaseDate") or "")
                match = re.search(r"(19|20)\d{2}", date)
                if match:
                    year = match.group(0)
            rel_genres = rel.get("genres") if isinstance(rel.get("genres"), list) else []
            if isinstance(rel.get("genres"), dict):
                rel_genres = rel["genres"].get("main") or []
            if rel.get("genre"):
                g = rel.get("genre")
                if isinstance(g, dict):
                    g = g.get("en") or g.get("ru") or ""
                if g:
                    rel_genres = [g, *rel_genres]
            for track in rel.get("tracks") or []:
                src = track.get("sourceUrl")
                if not src:
                    continue
                path = os.path.join(root, "public", src.lstrip("/"))
                if not os.path.isfile(path):
                    continue
                key = os.path.realpath(path)
                if key in seen:
                    continue
                seen.add(key)
                jobs_list.append((path, {
                    "title": track.get("title") or "untitled",
                    "album": album,
                    "artist": track.get("artist") or artist,
                    "year": str(year) if year else "",
                    "sourceUrl": src,
                    "trackIndex": track.get("index"),
                    "releaseSlug": slug,
                    "releaseGenre": (rel_genres[0] if rel_genres else ""),
                    "releaseGenres": rel_genres,
                }))
    # Raw unreleases live as per-release directories with meta.json rather
    # than in a generated release manifest; include them in analysis too.
    unreleases_root = os.path.join(root, "public", "media", "unreleases")
    if os.path.isdir(unreleases_root):
        for slug in sorted(os.listdir(unreleases_root)):
            rdir = os.path.join(unreleases_root, slug)
            meta_path = os.path.join(rdir, "meta.json")
            if not os.path.isfile(meta_path):
                continue
            try:
                meta = json.load(open(meta_path, encoding="utf-8"))
            except Exception:
                continue
            tracks = meta.get("tracks") if isinstance(meta.get("tracks"), list) else []
            if not tracks:
                files = sorted(
                    (f for f in os.listdir(rdir) if re.search(r"\.(flac|wav|mp3|ogg|opus|m4a|aac)$", f, re.I)),
                    key=lambda n: [int(x) if x.isdigit() else x.lower() for x in re.split(r"(\d+)", n)],
                )
                tracks = [{"file": f, "title": os.path.splitext(f)[0]} for f in files]
            for index, tr in enumerate(tracks, 1):
                name = tr.get("file")
                if not name:
                    continue
                path = os.path.join(rdir, name)
                if not os.path.isfile(path):
                    continue
                key = os.path.realpath(path)
                if key in seen:
                    continue
                seen.add(key)
                jobs_list.append((path, {
                    "title": tr.get("title") or os.path.splitext(name)[0],
                    "album": meta.get("title") or slug,
                    "artist": meta.get("artist") or "D7TUN6",
                    "year": (re.search(r"(19|20)\d{2}", str(meta.get("date") or "")) or [""])[0] if re.search(r"(19|20)\d{2}", str(meta.get("date") or "")) else "",
                    "sourceUrl": "/media/unreleases/" + slug + "/" + name,
                    "trackIndex": tr.get("index") or index,
                    "releaseSlug": slug,
                    "releaseGenre": "unreleased",
                    "releaseGenres": ["unreleased"],
                }))


    if limit:
        jobs_list = jobs_list[:limit]

    print(f"analysing {len(jobs_list)} tracks with {jobs} workers", file=sys.stderr)
    started = time.time()
    results = []
    with ProcessPoolExecutor(max_workers=jobs) as pool:
        futures = {pool.submit(analyse_one, j): j for j in jobs_list}
        for done, fut in enumerate(as_completed(futures), 1):
            rec = fut.result()
            day_bucket, night_bucket, genre = classify(rec)
            rec["dayBucket"] = day_bucket
            rec["nightBucket"] = night_bucket
            rec["genre"] = genre
            rec["bucket"] = day_bucket
            results.append(rec)
            print(
                f"[{done}/{len(jobs_list)}] {day_bucket:8s} {night_bucket:8s} {genre:16s} "
                f"{rec.get('bpm', 0):6.1f} bpm {rec.get('duration', 0):7.1f}s "
                f"{rec.get('artist','')[:18]:18s} {rec.get('title','')[:44]}",
                file=sys.stderr,
            )

    results.sort(key=lambda r: (r.get("album") or "", r.get("trackIndex") or 0, r.get("title") or ""))
    buckets = {}
    for r in results:
        key = f"{r['dayBucket']}/{r['nightBucket']}"
        buckets[key] = buckets.get(key, 0) + 1
    payload = {
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "engine": "essentia",
        "essentiaVersion": "pip:essentia",
        "tracksAnalysed": len(results),
        "seconds": round(time.time() - started, 1),
        "buckets": buckets,
        "tracks": results,
    }
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    tmp = out_path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=1)
    os.replace(tmp, out_path)
    print(f"wrote {out_path} in {payload['seconds']}s: {buckets}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
