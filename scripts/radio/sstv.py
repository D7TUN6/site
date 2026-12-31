#!/usr/bin/env python3
"""Render d7tun6 radio SSTV cards and tone tracks from the live schedule.

The site scheduler writes a JSON plan with, for each mode ("day" and
"night"), pages of track titles: the current/closest planned tracks from the
real linear schedule followed by random future plans. This script draws the
cards, encodes them with pysstv and writes playlists where every card is
repeated at least three times so a receiving station can lock on.

Input shape:
  {
    "title": "D7TUN6 F M",
    "modes": {
      "day":   [["current track", "next track"], ["future one", "future two"]],
      "night": [["night current"], ["night future"]]
    }
  }
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import wave
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

MODES = {
    "robot36": (320, 240, "Robot36"),
    "pd120": (640, 496, "PD120"),
    "martin1": (320, 240, "MartinM1"),
}

# Robot36's slow 1100/1300 Hz FSK survives Vorbis on both the dedicated
# /sstv.ogg mount and the main stream; PD120's 0.19 ms/pixel FM turns into
# noise once encoded at broadcast bitrates.
DEFAULT_MODE = "robot36"
REPEATS = 3


def resolve_font(env_var: str, candidates: list[Path]) -> str:
    val = os.environ.get(env_var, "").strip()
    if val and Path(val).is_file():
        return val
    for path in candidates:
        if path.is_file():
            return str(path)
    raise RuntimeError(f"font not found for {env_var}")


def load_font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size=size)


def wrap_lines(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.FreeTypeFont, max_w: int) -> list[str]:
    words = text.split()
    if not words:
        return [""]
    lines: list[str] = []
    cur = words[0]
    for word in words[1:]:
        trial = f"{cur} {word}"
        if draw.textbbox((0, 0), trial, font=font)[2] <= max_w:
            cur = trial
        else:
            lines.append(cur)
            cur = word
    lines.append(cur)
    return lines


def fit_body_font(draw: ImageDraw.ImageDraw, tracks: list[str], font_path: str, max_w: int, max_h: int):
    for size in range(28, 11, -1):
        font = load_font(font_path, size)
        spacing = max(2, int(size * 0.25))
        total_h = 0
        rendered: list[str] = []
        for idx, track in enumerate(tracks, 1):
            wrapped = wrap_lines(draw, f"{idx}. {track}", font, max_w)
            for line in wrapped:
                bbox = draw.textbbox((0, 0), line, font=font)
                total_h += (bbox[3] - bbox[1]) + spacing
            rendered.extend(wrapped)
        if total_h <= max_h:
            return font, spacing, rendered
    return load_font(font_path, 12), 2, [f"{i}. {t}" for i, t in enumerate(tracks, 1)]


def render_card(
    title: str,
    tracks: list[str],
    size: tuple[int, int],
    title_font_path: str,
    body_font_path: str,
    overlay_path: str | None,
    out_png: Path,
    out_jpg: Path | None = None,
) -> None:
    w, h = size
    pad_x = max(12, int(w * 0.04))
    pad_y = max(10, int(h * 0.035))

    base = Image.new("RGB", (w, h), (10, 10, 10))
    draw = ImageDraw.Draw(base)

    title_size = max(24, int(h * 0.16))
    tfont = load_font(title_font_path, title_size)
    while title_size > 16:
        tfont = load_font(title_font_path, title_size)
        bbox = draw.textbbox((0, 0), title.upper(), font=tfont)
        if (bbox[2] - bbox[0]) <= (w - pad_x * 2):
            break
        title_size -= 2

    title_h = draw.textbbox((0, 0), title.upper(), font=tfont)[3]
    body_top = pad_y + title_h + max(10, int(h * 0.04))
    body_h = h - body_top - pad_y

    body_font, spacing, lines = fit_body_font(draw, tracks, body_font_path, w - pad_x * 2, body_h)

    glow = Image.new("RGB", (w, h), (0, 0, 0))
    gdraw = ImageDraw.Draw(glow)
    gdraw.text((pad_x, pad_y), title.upper(), font=tfont, fill=(210, 210, 210))
    glow = glow.filter(ImageFilter.GaussianBlur(radius=max(1.0, w / 260)))
    base = Image.blend(base, glow, alpha=0.22)

    draw = ImageDraw.Draw(base)
    draw.text((pad_x, pad_y), title.upper(), font=tfont, fill=(235, 235, 235))

    y = body_top
    for line in lines:
        if y > h - pad_y:
            break
        draw.text((pad_x, y), line, font=body_font, fill=(224, 224, 224))
        bbox = draw.textbbox((0, 0), line, font=body_font)
        y += (bbox[3] - bbox[1]) + spacing

    if overlay_path and Path(overlay_path).exists():
        ov = Image.open(overlay_path).convert("RGB").resize((w, h), Image.Resampling.BILINEAR)
        ov_dim = ov.point(lambda px: int(px * 0.18))
        base = ImageChops.add(base, ov_dim)

    out_png.parent.mkdir(parents=True, exist_ok=True)
    base.save(out_png, "PNG")
    if out_jpg is not None:
        base.save(out_jpg, "JPEG", quality=86, optimize=True)


def encode_sstv(png_path: Path, wav_path: Path, sst_mode: str) -> None:
    subprocess.run(
        [sys.executable, "-m", "pysstv", "--mode", sst_mode, "--resize", str(png_path), str(wav_path)],
        check=True,
        stdout=subprocess.DEVNULL,
    )


def wav_seconds(path: Path) -> float:
    try:
        with wave.open(str(path), "rb") as reader:
            return reader.getnframes() / max(1, reader.getframerate())
    except (OSError, wave.Error):
        return 36.91


def write_playlist(path: Path, wav_files: list[Path]) -> None:
    lines = ["#EXTM3U", f"# sstv stream - each card repeated {REPEATS} times"]
    for wav in wav_files:
        duration = wav_seconds(wav)
        for _ in range(REPEATS):
            # Use the real decoded duration of the generated WAV so Liquidsoap's
            # announced EXTMEM never disagrees with the audio it is streaming.
            lines.append(f"#EXTINF:{duration:.3f},d7tun6 F M - sstv")
            lines.append(f"annotate:title=\"sstv transmission\",artist=\"d7tun6 F M\",album=\"\",year=\"\",cover=\"\",track_key=\"sys:sstv:{wav.stem}\",genre=\"sstv\":{wav}")
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text("\n".join(lines) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def write_transmission_loop(path: Path, source: Path, repeats: int) -> None:
    """Write one locked-on card repeated `repeats` times for the main broadcast."""
    with wave.open(str(source), "rb") as reader:
        channels = reader.getnchannels()
        sample_width = reader.getsampwidth()
        frame_rate = reader.getframerate()
        frames = reader.readframes(reader.getnframes())
    tmp = path.with_suffix(path.suffix + ".tmp")
    with wave.open(str(tmp), "wb") as writer:
        writer.setnchannels(channels)
        writer.setsampwidth(sample_width)
        writer.setframerate(frame_rate)
        for _ in range(repeats):
            writer.writeframes(frames)
    os.replace(tmp, path)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--input", required=True, help="schedule plan JSON")
    ap.add_argument("--out-dir", default="/app/public/media/radio/sstv")
    ap.add_argument("--mode", choices=MODES.keys(), default=DEFAULT_MODE)
    ap.add_argument("--overlay", default=None)
    args = ap.parse_args()

    script_dir = Path(__file__).resolve().parent
    title_font = resolve_font(
        "FONT_TITLE",
        [
            script_dir / "fonts" / "Anton-Regular.ttf",
            Path("/usr/share/fonts/truetype/anton/Anton-Regular.ttf"),
            script_dir / "fonts" / "DejaVuSans-Bold.ttf",
        ],
    )
    body_font = resolve_font(
        "FONT_BODY",
        [
            script_dir / "fonts" / "LiberationSerif-Bold.ttf",
            Path("/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf"),
            script_dir / "fonts" / "DejaVuSans-Bold.ttf",
        ],
    )

    plan = json.loads(Path(args.input).read_text(encoding="utf-8"))
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    w, h, sst_mode = MODES[args.mode]
    site_title = plan.get("title") or "D7TUN6 FM"

    index = {
        "updated_at": int(time.time()),
        "title": site_title,
        "mode": args.mode,
        "repeats": REPEATS,
        "modes": {},
    }

    for mode_name in ("day", "night"):
        pages = plan.get("modes", {}).get(mode_name) or []
        mode_dir = out_dir / mode_name
        mode_dir.mkdir(parents=True, exist_ok=True)
        slots = []
        wav_files: list[Path] = []
        for page_index, tracks in enumerate(pages, 1):
            tracks = [str(t) for t in (tracks or []) if str(t).strip()]
            if not tracks:
                continue
            png_path = mode_dir / f"slot_{page_index:02d}.png"
            jpg_path = mode_dir / f"slot_{page_index:02d}.jpg"
            wav_path = mode_dir / f"slot_{page_index:02d}.wav"
            # Keep the existing slot readable until its replacement is complete.
            with tempfile.TemporaryDirectory(prefix=".sstv-", dir=mode_dir) as work:
                work_dir = Path(work)
                new_png = work_dir / png_path.name
                new_jpg = work_dir / jpg_path.name
                new_wav = work_dir / wav_path.name
                render_card(
                    title=site_title,
                    tracks=tracks,
                    size=(w, h),
                    title_font_path=title_font,
                    body_font_path=body_font,
                    overlay_path=args.overlay,
                    out_png=new_png,
                    out_jpg=new_jpg,
                )
                encode_sstv(new_png, new_wav, sst_mode)
                for src, dst in ((new_png, png_path), (new_jpg, jpg_path), (new_wav, wav_path)):
                    os.replace(src, dst)
            wav_files.append(wav_path)
            slots.append(
                {
                    "slot": page_index,
                    "mode": mode_name,
                    "tracks": tracks,
                    "png": str(png_path.relative_to(out_dir)),
                    "jpg": str(jpg_path.relative_to(out_dir)),
                    "wav": str(wav_path.relative_to(out_dir)),
                }
            )
        if slots:
            latest = slots[0]
            for ext in ("png", "jpg", "wav"):
                if latest.get(ext):
                    target = mode_dir / f"latest.{ext}"
                    tmp = mode_dir / f".latest.{ext}.tmp"
                    shutil.copyfile(out_dir / latest[ext], tmp)
                    os.replace(tmp, target)
            write_transmission_loop(mode_dir / "transmission.wav", wav_files[0], REPEATS)
        else:
            (mode_dir / "transmission.wav").unlink(missing_ok=True)
        write_playlist(out_dir / f"sstv_{mode_name}.m3u8", wav_files)
        index["modes"][mode_name] = {
            "slots": slots,
            "latest": {
                "png": f"{mode_name}/latest.png" if (mode_dir / "latest.png").exists() else None,
                "jpg": f"{mode_name}/latest.jpg" if (mode_dir / "latest.jpg").exists() else None,
                "wav": f"{mode_name}/latest.wav" if (mode_dir / "latest.wav").exists() else None,
            },
        }

    tmp = out_dir / "manifest_out.json.tmp"
    tmp.write_text(json.dumps(index, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, out_dir / "manifest_out.json")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
