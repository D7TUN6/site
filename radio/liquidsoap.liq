#!/usr/bin/env liquidsoap
# d7tun6 24/7 radio
#
# One server-side airplay for every listener. The site owns programming and
# publishes five separate playlists (heavy rotation, deep cuts, station idents,
# the night block and the top-of-hour collage); liquidsoap only mixes and
# streams them. Nothing is decided by the browser.

# ── logging ──
# stdout → journald (the systemd unit runs sandboxed with a read-only /var/log)
set("log.file", false)
set("log.stdout", true)
set("log.level", 3)

# ── config ──
playlist_host = environment.get(default = "127.0.0.1", "PLAYLIST_HOST")
playlist_port = int_of_string(environment.get(default = "3001", "PLAYLIST_PORT"))
playlist_base = "http://#{playlist_host}:#{playlist_port}/api/radio/playlist"
asset_base = "http://#{playlist_host}:#{playlist_port}/api/radio/asset"

state_dir = environment.get(default = "/var/lib/d7tun6-radio", "RADIO_STATE_DIR")
collage_file = "#{state_dir}/hour-collage.wav"
standby_file = "#{state_dir}/standby.wav"

icecast_host = environment.get(default = "localhost", "ICECAST_HOST")
icecast_port = int_of_string(environment.get(default = "8000", "ICECAST_PORT"))
icecast_pass = environment.get(default = "changeme-radio-source", "ICECAST_SOURCE_PASSWORD")
icecast_mount = environment.get(default = "/stream.ogg", "ICECAST_MOUNT")
icecast_name = environment.get(default = "d7tun6 radio", "ICECAST_NAME")
icecast_desc = environment.get(default = "24/7 d7tun6 broadcast", "ICECAST_DESCRIPTION")
icecast_genre = environment.get(default = "Electronic", "ICECAST_GENRE")
icecast_url = environment.get(default = "https://d7tun6.site", "ICECAST_URL")

# ── playlist mirror ──
# The site rewrites its playlists when the catalog, jingle set or like weights
# change. Mirror only when the content actually changed so a redundant poll
# never restarts a round mid-air.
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
    end
  end
end

def sync_collage() =
  staging = "#{collage_file}.next"
  ignore(process.run("rm -f #{staging}"))
  # -z: only download when the server copy is newer than the local one.
  if process.test("curl --retry 2 --retry-delay 1 --max-time 30 -fsS -z #{collage_file} -o #{staging} #{asset_base}/hour-collage.wav") then
    if file.exists(staging) then
      ignore(process.run("mv -f #{staging} #{collage_file}"))
      log("radio: synced top-of-hour collage")
    end
  end
end

def sync_standby() =
  staging = "#{standby_file}.next"
  ignore(process.run("rm -f #{staging}"))
  if process.test("curl --retry 2 --retry-delay 1 --max-time 30 -fsS -z #{standby_file} -o #{staging} #{asset_base}/standby.wav") then
    if file.exists(staging) then
      ignore(process.run("mv -f #{staging} #{standby_file}"))
      log("radio: synced standby announcement")
    end
  end
end

def sync_all() =
  sync_playlist("heavy_rotation")
  sync_playlist("deep_cuts")
  sync_playlist("jingles")
  sync_playlist("field_recordings")
  sync_playlist("hour_collage")
  sync_collage()
  sync_standby()
end

ignore(sync_all())
thread.run(delay = 60., every = 60., sync_all)

# ── sources ──
# randomize + reload every minute: each full pass through a playlist is
# reshuffled, so no two rounds air the same order, and a playlist that failed
# to load at boot (the site API was not up yet when liquidsoap started) is
# retried instead of staying dead forever. With reload_mode = "rounds" an
# empty failed playlist never completes a round and never reloads, so the
# output sat in mksafe silence with no metadata until liquidsoap restarted.
def pl(name) =
  playlist(
    "#{state_dir}/#{name}.m3u8",
    mode = "randomize",
    reload_mode = "seconds",
    reload = 60
  )
end

# playlist() is fallible (e.g. while a new copy is promoted or before the
# first sync); mksafe keeps the output alive while a branch has nothing to
# play, and the per-minute reload in `pl` brings the branch back as soon as
# the synced files exist. The old fallback to playlist(standby_file) did not
# typecheck against crossfade's internal-track source, so the radio never
# started from it.
def safe(s) =
  mksafe(s)
end

heavy = safe(pl("heavy_rotation"))
deep = safe(pl("deep_cuts"))
# Day and night are separate branches of the switch; a source cannot be
# shared between two clocks, so each branch gets its own jingle source.
jingles_day = safe(pl("jingles"))
jingles_night = safe(pl("jingles"))
field = safe(pl("field_recordings"))

# Energetic material dominates (6:1), but pick per track instead of a fixed
# round-robin so the sequence does not repeat.
music = random(weights = [6, 1], [heavy, deep])
music = safe(crossfade(duration = 4., music))

# Station idents are placed randomly at ~1 per 4 music tracks rather than at
# fixed indices every round.
day = random(weights = [1, 4], [jingles_day, music])
day = safe(day)

# 00:00–06:00: slow catalog material and generated ambient beds, with an ident
# at ~1 per 7 entries. Outside that window the normal rotation runs.
night = random(weights = [1, 7], [jingles_night, field])
night = safe(crossfade(duration = 5., night))
night = safe(night)

broadcast = switch([({0h-6h}, night), ({true}, day)])
broadcast = safe(broadcast)

# ── top of hour ──
# A ~15 s collage of station idents plays once per hour at minute 0,
# inserted ahead of the programme; the programme resumes right after it.
collage_src = safe(fallback(track_sensitive = false, [playlist(collage_file, mode = "normal"), broadcast]))
broadcast = switch([({0m}, collage_src), ({true}, broadcast)])

mixed = broadcast

# ── loudness ──
# Dynamic gain over the whole broadcast: quietly-mastered tracks and loud
# idents both land at the same EBU R128 target.
mixed = normalize(lufs = true, target = -23., mixed)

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
