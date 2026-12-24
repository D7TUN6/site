#!/usr/bin/env liquidsoap
# d7tun6 24/7 radio
#
# The site owns all programming: it writes one linear per-track schedule cycle
# with real local start times (day and night modes), SAM voice idents/status
# clips, and a separate SSTV playlist. Liquidsoap only mirrors those playlists,
# falls back to the placeholder transmission if the current cycle ends before
# the background rebuild finishes, and streams to Icecast. Nothing is decided
# randomly in liquidsoap.

# The production rootless container maps container uid 0 to the host site user
# so it can read the media tree; allow that explicitly.
settings.init.allow_root := true

# ── logging ──
set("log.file", false)
set("log.stdout", true)
set("log.level", 3)

# ── config ──
playlist_host = environment.get(default = "127.0.0.1", "PLAYLIST_HOST")
playlist_port = int_of_string(environment.get(default = "3001", "PLAYLIST_PORT"))
playlist_base = "http://#{playlist_host}:#{playlist_port}/api/radio/playlist"
asset_base = "http://#{playlist_host}:#{playlist_port}/api/radio/asset"

state_dir = environment.get(default = "/var/lib/d7tun6-radio", "RADIO_STATE_DIR")

icecast_host = environment.get(default = "localhost", "ICECAST_HOST")
icecast_port = int_of_string(environment.get(default = "8000", "ICECAST_PORT"))
icecast_pass = environment.get(default = "changeme-radio-source", "ICECAST_SOURCE_PASSWORD")
icecast_mount = environment.get(default = "/stream.ogg", "ICECAST_MOUNT")
sstv_mount = environment.get(default = "/sstv.ogg", "ICECAST_SSTV_MOUNT")
icecast_name = environment.get(default = "d7tun6 radio", "ICECAST_NAME")
icecast_desc = environment.get(default = "24/7 d7tun6 broadcast", "ICECAST_DESCRIPTION")
icecast_genre = environment.get(default = "Electronic", "ICECAST_GENRE")
icecast_url = environment.get(default = "https://d7tun6.site", "ICECAST_URL")

# ── playlist mirror ──
# The site rewrites a playlist only when it is actually changed (new cycle,
# rebuilt SSTV session, rebuilt voice overlay). Mirror only changed content so
# a redundant poll never restarts a round mid-air.
def sync_playlist(name) =
  local = "#{state_dir}/#{name}.m3u8"
  staging = "#{local}.next"
  target_url = "#{playlist_base}/#{name}.m3u8"
  if process.test("curl --retry 2 --retry-delay 1 --max-time 20 -fsS -o #{staging} #{target_url}") then
    changed =
      file.exists(staging)
      and (
        not file.exists(local)
        or file.contents(staging) != file.contents(local)
      )
    if changed then
      ignore(process.run("mv -f #{staging} #{local}"))
      log("radio: synced #{name} playlist")
    else
      ignore(process.run("rm -f #{staging}"))
    end
  end
end

def sync_all() =
  sync_playlist("broadcast_cycle")
  sync_playlist("placeholder")
  sync_playlist("voice_overlay")
  sync_playlist("sstv_day")
  sync_playlist("sstv_night")
end

ignore(sync_all())
thread.run(delay = 5., every = 5., sync_all)

# ── sources ──
# playlist() is fallible while its file is missing/reloading; mksafe keeps a
# branch alive until the next sync brings the real playlist in.
def safe(s) =
  mksafe(s)
end

def pl(name, keep_looping) =
  playlist(
    "#{state_dir}/#{name}.m3u8",
    mode = "normal",
    reload_mode = "seconds",
    reload = 5,
    loop = keep_looping
  )
end

# The active cycle is a finite linear playlist. When it ends and the site has
# not promoted a new cycle yet, fallback switches to the existing placeholder
# transmission: night transmission 01, blank cover, static hum. The site
# updates broadcast_cycle.m3u8 as soon as the background rebuild finishes;
# fade.in gives the deployed cycle a long 0 -> track volume fade-in.
placeholder = safe(pl("placeholder", true))

cycle = pl("broadcast_cycle", false)
cycle = fade.in(duration = 12., cycle)
broadcast = fallback(track_sensitive = false, [cycle, placeholder])
broadcast = safe(broadcast)

# SAM voice messages continue heavily during tracks too: the overlay playlist
# alternates a long silent spacer with C64 voice idents / status reports.
overlay = safe(pl("voice_overlay", true))
overlay = amplify(0.65, overlay)
broadcast = add(normalize = false, [broadcast, overlay])

# ── SSTV ──
# Slow-scan television runs on its own Icecast mount at startup/restart and
# whenever the site refreshes its session. Each card is listed at least three
# times in the playlist. Ordinary listeners on /stream.ogg hear nothing of it.
sstv_day = safe(pl("sstv_day", true))
sstv_night = safe(pl("sstv_night", true))
sstv = switch([({0h-6h}, sstv_night), ({true}, sstv_day)])
sstv = safe(sstv)

# ── loudness ──
# Deliberately no built-in normalization on the radio: tracks keep their own
# broadcast level and only the site release pipeline may normalize things.
mixed = broadcast

# ── output ──
output.icecast(
  %vorbis(quality=0.5, samplerate=44100, channels=2),
  host = icecast_host,
  port = icecast_port,
  password = icecast_pass,
  mount = icecast_mount,
  name = icecast_name,
  description = icecast_desc,
  genre = icecast_genre,
  url = icecast_url,
  public = true,
  mixed
)

output.icecast(
  %vorbis(quality=0.4, samplerate=44100, channels=2),
  host = icecast_host,
  port = icecast_port,
  password = icecast_pass,
  mount = sstv_mount,
  name = "d7tun6 fm sstv",
  description = "slow scan television stream",
  genre = "SSTV",
  url = icecast_url,
  public = true,
  sstv
)
