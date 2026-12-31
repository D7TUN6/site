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
    if changed and process.test("mv -f #{staging} #{local}") then
      log("radio: synced #{name} playlist")
      true
    else
      ignore(process.run("rm -f #{staging}"))
      false
    end
  else
    false
  end
end

def sync_slow() =
  ignore(sync_playlist("placeholder"))
  ignore(sync_playlist("voice_overlay"))
  ignore(sync_playlist("sstv_day"))
  ignore(sync_playlist("sstv_night"))
end

def sync_all() =
  ignore(sync_playlist("broadcast_cycle"))
  sync_slow()
end

ignore(sync_all())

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
    reload_mode = "never",
    loop = keep_looping
  )
end

# The active cycle is a finite linear playlist. The mirror reloads it only
# when its content really changes; a replacement
# cycle written before an entry boundary lets the current track finish, then
# starts entry 1 exactly at that boundary. When the cycle ends and the site
# has not promoted a new one yet, fallback switches to the existing
# placeholder transmission: night transmission 01, blank cover, static hum.
placeholder_playlist = pl("placeholder", true)
placeholder = safe(placeholder_playlist)

cycle_playlist = pl("broadcast_cycle", false)
cycle = cycle_playlist
# Pre-buffer decoded audio so a slow network-file read or a heavy FLAC/WAV
# cannot leave the main clock emitting silence while the overlay still plays.
cycle = buffer(buffer = 3.0, max = 12.0, fallible = true, cycle)
# Last-resort watchdog: if a stalled decoder still produces prolonged silence
# inside a track, advance past that entry so the broadcast recovers by itself.
cycle = blank.skip(threshold = -48.0, max_blank = 6.0, min_noise = 0.3, track_sensitive = false, cycle)
# Smooth per-track fades (small positive fade on the rare top-of-hour ident so
# Liquidsoap's on_end/fade bookkeeping always sees a nonzero fade duration;
# liq_fade_out="0.0" breaks the fade wrapper at track boundaries). fade.in/out
# track_sensitive does not overlap tracks, so the linear schedule
# timestamps/durations stay exact while the audio still fades out and back in
# smoothly at every transition.
cycle = fade.out(duration = 2.5, track_sensitive = true, override_duration = "liq_fade_out", cycle)
cycle = fade.in(duration = 2.5, track_sensitive = true, override_duration = "liq_fade_in", cycle)
broadcast = fallback(track_sensitive = false, [cycle, placeholder])
broadcast = safe(broadcast)

# SAM voice messages stay sparse and intentional: only station idents from
# voice_overlay, spaced twelve minutes apart by stereo silent chunks, and
# never event/status reports that would falsely describe the current playback.
overlay_playlist = pl("voice_overlay", true)
overlay = safe(overlay_playlist)
overlay = amplify(0.65, overlay)
broadcast = add(normalize = false, [broadcast, overlay])

# ── SSTV ──
# Slow-scan television runs on its own Icecast mount at startup/restart and
# whenever the site refreshes its session. Each card is listed at least three
# times in the playlist. Ordinary listeners on /stream.ogg hear nothing of it.
sstv_day_playlist = pl("sstv_day", true)
sstv_night_playlist = pl("sstv_night", true)
sstv_day = safe(sstv_day_playlist)
sstv_night = safe(sstv_night_playlist)
sstv = switch([({0h-6h}, sstv_night), ({true}, sstv_day)])
sstv = safe(sstv)

# Reload only after an atomic replacement actually changes a playlist. Older
# Liquidsoap file watchers follow the replaced inode and miss later updates.
def sync_cycle() =
  if sync_playlist("broadcast_cycle") then cycle_playlist.reload() end
end

def refresh_slow() =
  if sync_playlist("placeholder") then placeholder_playlist.reload() end
  if sync_playlist("voice_overlay") then overlay_playlist.reload() end
  if sync_playlist("sstv_day") then sstv_day_playlist.reload() end
  if sync_playlist("sstv_night") then sstv_night_playlist.reload() end
end

thread.run(delay = 2., every = 2., sync_cycle)
thread.run(delay = 5., every = 5., refresh_slow)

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
  # SSTV cards are 48 kHz mono FSK; keep that sample rate/channel layout and
  # maximum Vorbis quality so resampling/perceptual coding cannot blur the VIS
  # header and turn decoded cards into noise.
  %vorbis(quality=1.0, samplerate=48000, channels=1),
  host = icecast_host,
  port = icecast_port,
  password = icecast_pass,
  mount = sstv_mount,
  name = "d7tun6 F M sstv",
  description = "slow scan television stream",
  genre = "SSTV",
  url = icecast_url,
  public = true,
  sstv
)
