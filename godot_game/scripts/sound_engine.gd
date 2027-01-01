class_name SoundEngine
extends Node

# Procedural Web Audio synthesizer ported 1:1 from src/audio.js to Godot 4.8 AudioStreamWAV.
# Zero external audio files required — synthesizes crisp 22050 Hz PCM waveforms once at startup.
# Strict 10-Voice Limiter: caps concurrent playback at MAX_VOICES (10) with priority + age voice stealing.

const RATE := 22050
const MAX_VOICES := 10
const MAX_FOOTSTEP_VOICES := 2
const SFX_BUS_NAME := "SFX_Limited"

const SFX_PRIORITY := {
	"victory": 100,
	"defeat": 100,
	"elimination": 95,
	"ult_doom": 90,
	"ult_empress": 90,
	"void_pulse": 88,
	"heavy_doom": 75,
	"heavy_empress": 75,
	"dim_swap": 72,
	"shield": 68,
	"crit": 66,
	"pickup": 65,
	"ui_click": 64,
	"explosion": 58,
	"shoot_doom": 52,
	"shoot_empress": 52,
	"dash": 50,
	"hit": 48,
	"charge_max": 70,
	"charge_pulse": 42,
	"land": 35,
	"step_heavy": 20,
	"step_light": 18,
}

const SFX_COOLDOWN_MS := {
	"explosion": 75,
	"step_heavy": 50,
	"step_light": 50,
	"hit": 35,
	"crit": 35,
	"charge_pulse": 110,
}

var enabled := true
var _sounds: Dictionary = {}
var _players: Array[AudioStreamPlayer] = []
var _voice_sfx: Array[String] = []
var _voice_prio: Array[int] = []
var _voice_start_ms: Array[int] = []
var _last_play_ms: Dictionary = {}
var _bus_name := "Master"
var _rng := RandomNumberGenerator.new()

func _ready() -> void:
	_rng.seed = 9001
	_setup_sfx_bus()
	for i in range(MAX_VOICES):
		var p := AudioStreamPlayer.new()
		p.max_polyphony = 1
		p.bus = _bus_name
		p.volume_db = -5.0
		add_child(p)
		_players.append(p)
		_voice_sfx.append("")
		_voice_prio.append(0)
		_voice_start_ms.append(0)
	_bake_all()

func _setup_sfx_bus() -> void:
	var idx := AudioServer.get_bus_index(SFX_BUS_NAME)
	if idx == -1:
		AudioServer.add_bus()
		idx = AudioServer.bus_count - 1
		AudioServer.set_bus_name(idx, SFX_BUS_NAME)
		AudioServer.set_bus_send(idx, "Master")
		var comp := AudioEffectCompressor.new()
		comp.threshold = -4.0
		comp.ratio = 12.0
		comp.attack_us = 50.0
		comp.release_ms = 90.0
		AudioServer.add_bus_effect(idx, comp)
	_bus_name = SFX_BUS_NAME

func get_max_voices() -> int:
	return MAX_VOICES

func get_active_voice_count() -> int:
	var active := 0
	for p in _players:
		if p.playing:
			active += 1
	return active

func _bake_all() -> void:
	_sounds["shoot_doom"] = _mix([
		_tone("saw", 680.0, 160.0, 0.13, 0.24),
		_tone("sqr", 220.0, 90.0, 0.09, 0.14)
	])
	_sounds["shoot_empress"] = _mix([
		_tone("tri", 960.0, 340.0, 0.16, 0.26),
		_tone("sin", 1420.0, 680.0, 0.12, 0.14)
	])
	_sounds["heavy_doom"] = _mix([
		_tone("saw", 300.0, 55.0, 0.40, 0.36),
		_noise(0.28, 0.26, 0.22)
	])
	_sounds["heavy_empress"] = _mix([
		_tone("sin", 620.0, 140.0, 0.42, 0.34),
		_tone("tri", 1100.0, 380.0, 0.28, 0.22)
	])
	_sounds["dash"] = _mix([
		_noise(0.20, 0.22, 0.48),
		_tone("sin", 320.0, 880.0, 0.16, 0.18)
	])
	_sounds["shield"] = _mix([
		_tone("sin", 320.0, 640.0, 0.24, 0.24),
		_tone("tri", 480.0, 960.0, 0.28, 0.18, 0.05)
	])
	_sounds["ult_doom"] = _mix([
		_tone("saw", 180.0, 42.0, 0.78, 0.42),
		_noise(0.65, 0.34, 0.18),
		_tone("sqr", 440.0, 110.0, 0.42, 0.18, 0.08)
	])
	_sounds["ult_empress"] = _mix([
		_tone("sin", 880.0, 220.0, 0.80, 0.38),
		_tone("tri", 1320.0, 440.0, 0.62, 0.24, 0.06),
		_noise(0.48, 0.20, 0.38, 0.05)
	])
	_sounds["hit"] = _mix([_tone("tri", 800.0, 280.0, 0.08, 0.20)])
	_sounds["crit"] = _mix([_tone("tri", 1200.0, 520.0, 0.10, 0.28)])
	_sounds["explosion"] = _mix([
		_noise(0.32, 0.30, 0.20),
		_tone("sin", 140.0, 38.0, 0.28, 0.34)
	])
	_sounds["pickup"] = _mix([
		_tone("sin", 523.0, 784.0, 0.11, 0.22),
		_tone("sin", 784.0, 1046.0, 0.16, 0.22, 0.08)
	])
	_sounds["elimination"] = _mix([
		_tone("tri", 440.0, 880.0, 0.14, 0.28),
		_tone("tri", 660.0, 1320.0, 0.22, 0.28, 0.09)
	])
	_sounds["victory"] = _mix([
		_tone("tri", 523.0, 523.0, 0.36, 0.24, 0.00),
		_tone("tri", 659.0, 659.0, 0.36, 0.24, 0.12),
		_tone("tri", 784.0, 784.0, 0.36, 0.24, 0.24),
		_tone("tri", 1046.0, 1046.0, 0.45, 0.26, 0.36)
	])
	_sounds["defeat"] = _mix([
		_tone("saw", 330.0, 304.0, 0.30, 0.18, 0.00),
		_tone("saw", 294.0, 270.0, 0.30, 0.18, 0.14),
		_tone("saw", 247.0, 227.0, 0.30, 0.18, 0.28),
		_tone("saw", 196.0, 180.0, 0.36, 0.18, 0.42)
	])
	_sounds["step_light"] = _mix([_noise(0.055, 0.09, 0.32)])
	_sounds["step_heavy"] = _mix([
		_noise(0.075, 0.13, 0.20),
		_tone("sin", 92.0, 42.0, 0.06, 0.10)
	])
	_sounds["land"] = _mix([
		_noise(0.14, 0.18, 0.22),
		_tone("sin", 110.0, 38.0, 0.12, 0.16)
	])
	_sounds["void_pulse"] = _mix([
		_tone("saw", 130.0, 34.0, 0.65, 0.38),
		_noise(0.45, 0.26, 0.16),
		_tone("sin", 440.0, 165.0, 0.45, 0.20, 0.04)
	])
	_sounds["dim_swap"] = _mix([
		_tone("sin", 980.0, 1560.0, 0.22, 0.22),
		_tone("tri", 420.0, 840.0, 0.28, 0.18, 0.05)
	])
	_sounds["charge_pulse"] = _mix([
		_tone("sin", 260.0, 540.0, 0.12, 0.17),
		_tone("tri", 520.0, 920.0, 0.10, 0.11)
	])
	_sounds["charge_max"] = _mix([
		_tone("tri", 784.0, 1568.0, 0.16, 0.24),
		_tone("sin", 1174.0, 2093.0, 0.20, 0.20, 0.04)
	])
	_sounds["ui_click"] = _mix([_tone("sin", 680.0, 960.0, 0.05, 0.16)])

# Allocates one of the 10 hardware/mixer voices, stealing the lowest-priority (and oldest)
# voice when all 10 slots are active, or rejecting low-priority spam if all 10 voices outrank it.
func _acquire_voice(sfx_name: String, incoming_prio: int, now_ms: int) -> int:
	var is_step := sfx_name == "step_light" or sfx_name == "step_heavy"
	if is_step:
		var step_count := 0
		var oldest_step_idx := -1
		var oldest_step_ms := 2147483647
		for i in range(MAX_VOICES):
			if _players[i].playing and (_voice_sfx[i] == "step_light" or _voice_sfx[i] == "step_heavy"):
				step_count += 1
				if _voice_start_ms[i] < oldest_step_ms:
					oldest_step_ms = _voice_start_ms[i]
					oldest_step_idx = i
		if step_count >= MAX_FOOTSTEP_VOICES and oldest_step_idx >= 0:
			return oldest_step_idx

	# 1. Prefer any idle voice slot (0..9)
	for i in range(MAX_VOICES):
		if not _players[i].playing:
			return i

	# 2. All 10 voices busy: if >= 2 voices are already playing this exact sound, steal the oldest duplicate
	var same_count := 0
	var oldest_same_idx := -1
	var oldest_same_ms := 2147483647
	for i in range(MAX_VOICES):
		if _voice_sfx[i] == sfx_name:
			same_count += 1
			if _voice_start_ms[i] < oldest_same_ms:
				oldest_same_ms = _voice_start_ms[i]
				oldest_same_idx = i
	if same_count >= 2 and oldest_same_idx >= 0:
		return oldest_same_idx

	# 3. Priority + age voice stealing across all 10 voices
	var victim_idx := -1
	var lowest_prio := 999999
	var oldest_ms := 2147483647
	for i in range(MAX_VOICES):
		var vp := _voice_prio[i]
		var vs := _voice_start_ms[i]
		if vp < lowest_prio or (vp == lowest_prio and vs < oldest_ms):
			lowest_prio = vp
			oldest_ms = vs
			victim_idx = i

	# Reject incoming low-priority sound if every active voice has higher importance
	if victim_idx < 0 or incoming_prio < lowest_prio:
		return -1
	return victim_idx

func play_sfx(sfx_name: String, pitch_jitter := 0.05, vol_offset_db := 0.0) -> bool:
	if not enabled or not _sounds.has(sfx_name) or _players.is_empty():
		return false

	var now_ms := Time.get_ticks_msec()
	var min_gap_ms := int(SFX_COOLDOWN_MS.get(sfx_name, 18))
	if _last_play_ms.has(sfx_name) and (now_ms - int(_last_play_ms[sfx_name])) < min_gap_ms:
		return false

	var prio := int(SFX_PRIORITY.get(sfx_name, 50))
	var slot := _acquire_voice(sfx_name, prio, now_ms)
	if slot < 0:
		return false

	_last_play_ms[sfx_name] = now_ms
	var p := _players[slot]
	if p.playing:
		p.stop()

	var active_after := mini(MAX_VOICES, get_active_voice_count() + 1)
	var crowd_atten_db := -0.45 * float(maxi(0, active_after - 3))

	_voice_sfx[slot] = sfx_name
	_voice_prio[slot] = prio
	_voice_start_ms[slot] = now_ms
	p.stream = _sounds[sfx_name]
	p.pitch_scale = 1.0 + _rng.randf_range(-pitch_jitter, pitch_jitter)
	p.volume_db = -5.0 + vol_offset_db + crowd_atten_db
	p.play()
	return true

func shoot(is_doom: bool) -> void: play_sfx("shoot_doom" if is_doom else "shoot_empress", 0.08, -2.5)
func heavy(is_doom: bool) -> void: play_sfx("heavy_doom" if is_doom else "heavy_empress", 0.04, 1.0)
func ult(is_doom: bool) -> void: play_sfx("ult_doom" if is_doom else "ult_empress", 0.02, 2.5)
func dash() -> void: play_sfx("dash", 0.06, -1.0)
func shield() -> void: play_sfx("shield", 0.04, -0.5)
func hit(crit := false) -> void: play_sfx("crit" if crit else "hit", 0.08, -1.5 if not crit else 0.0)
func explosion() -> void: play_sfx("explosion", 0.08, 1.0)
func pickup() -> void: play_sfx("pickup", 0.03, 0.0)
func elimination() -> void: play_sfx("elimination", 0.02, 1.5)
func victory() -> void: play_sfx("victory", 0.0, 1.5)
func defeat() -> void: play_sfx("defeat", 0.0, 0.5)
func footstep(is_heavy := false) -> void: play_sfx("step_heavy" if is_heavy else "step_light", 0.12, -5.0)
func land() -> void: play_sfx("land", 0.08, -1.0)
func void_pulse() -> void: play_sfx("void_pulse", 0.03, 2.0)
func dim_swap() -> void: play_sfx("dim_swap", 0.04, 0.5)
func ui_click() -> void: play_sfx("ui_click", 0.04, -4.0)

func charge_pulse(level: float) -> void:
	if not enabled or not _sounds.has("charge_pulse") or _players.is_empty():
		return
	var now_ms := Time.get_ticks_msec()
	if _last_play_ms.has("charge_pulse") and (now_ms - int(_last_play_ms["charge_pulse"])) < 110:
		return
	var slot := _acquire_voice("charge_pulse", 42, now_ms)
	if slot < 0:
		return
	_last_play_ms["charge_pulse"] = now_ms
	var p := _players[slot]
	if p.playing: p.stop()
	_voice_sfx[slot] = "charge_pulse"
	_voice_prio[slot] = 42
	_voice_start_ms[slot] = now_ms
	p.stream = _sounds["charge_pulse"]
	p.pitch_scale = 0.85 + clampf(level, 0.0, 1.0) * 0.85
	p.volume_db = -7.0 + clampf(level, 0.0, 1.0) * 3.0
	p.play()

func charge_max() -> void:
	play_sfx("charge_max", 0.02, 0.5)

# ---------- PCM Waveform Synthesis Helpers ----------

func _tone(kind: String, f0: float, f1: float, dur: float, gain: float, delay := 0.0) -> Dictionary:
	var start_n := int(delay * RATE)
	var len_n := int(dur * RATE)
	var buf := PackedFloat32Array()
	buf.resize(start_n + len_n)
	var phase := 0.0
	for i in range(len_n):
		var t := float(i) / maxf(1.0, float(len_n))
		var freq := f0 * pow(maxf(20.0, f1) / maxf(20.0, f0), t)
		phase += freq / float(RATE)
		var ph := fposmod(phase, 1.0)
		var v := 0.0
		match kind:
			"sin": v = sin(ph * TAU)
			"sqr": v = 1.0 if ph < 0.5 else -1.0
			"tri": v = 4.0 * absf(ph - 0.5) - 1.0
			"saw": v = 2.0 * ph - 1.0
		var env := minf(1.0, float(i) / (0.008 * RATE)) * pow(maxf(0.0, 1.0 - t), 1.8)
		buf[start_n + i] = v * env * gain
	return {"buf": buf}

func _noise(dur: float, gain: float, lp_alpha: float, delay := 0.0) -> Dictionary:
	var start_n := int(delay * RATE)
	var len_n := int(dur * RATE)
	var buf := PackedFloat32Array()
	buf.resize(start_n + len_n)
	var prev := 0.0
	for i in range(len_n):
		var t := float(i) / maxf(1.0, float(len_n))
		var raw := _rng.randf_range(-1.0, 1.0)
		prev += (raw - prev) * lp_alpha
		var env := pow(maxf(0.0, 1.0 - t), 1.55)
		buf[start_n + i] = prev * env * gain * 1.4
	return {"buf": buf}

func _mix(layers: Array) -> AudioStreamWAV:
	var total_n := 1
	for l in layers:
		var b: PackedFloat32Array = l["buf"]
		total_n = maxi(total_n, b.size())
	var mix := PackedFloat32Array()
	mix.resize(total_n)
	for l in layers:
		var b: PackedFloat32Array = l["buf"]
		for i in range(b.size()):
			mix[i] += b[i]
	var bytes := PackedByteArray()
	bytes.resize(total_n * 2)
	for i in range(total_n):
		var s := clampi(int(round(clampf(mix[i], -0.98, 0.98) * 32767.0)), -32768, 32767)
		bytes.encode_s16(i * 2, s)
	var wav := AudioStreamWAV.new()
	wav.format = AudioStreamWAV.FORMAT_16_BITS
	wav.mix_rate = RATE
	wav.stereo = false
	wav.data = bytes
	return wav
