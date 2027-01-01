class_name SoundEngine
extends Node

# Procedural Web Audio synthesizer ported 1:1 from src/audio.js to Godot 4.8 AudioStreamWAV.
# Zero external audio files required — synthesizes crisp 22050 Hz PCM waveforms once at startup.

const RATE := 22050
const POOL_SIZE := 14

var enabled := true
var _sounds: Dictionary = {}
var _players: Array[AudioStreamPlayer] = []
var _cursor := 0
var _last_explosion_ms := 0
var _rng := RandomNumberGenerator.new()

func _ready() -> void:
	_rng.seed = 9001
	for i in range(POOL_SIZE):
		var p := AudioStreamPlayer.new()
		p.volume_db = -5.0
		add_child(p)
		_players.append(p)
	_bake_all()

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
	_sounds["ui_click"] = _mix([_tone("sin", 680.0, 960.0, 0.05, 0.16)])

func play_sfx(sfx_name: String, pitch_jitter := 0.05, vol_offset_db := 0.0) -> void:
	if not enabled or not _sounds.has(sfx_name):
		return
	if sfx_name == "explosion":
		var now_ms := Time.get_ticks_msec()
		if now_ms - _last_explosion_ms < 75:
			return
		_last_explosion_ms = now_ms
	var p := _players[_cursor]
	_cursor = (_cursor + 1) % POOL_SIZE
	p.stream = _sounds[sfx_name]
	p.pitch_scale = 1.0 + _rng.randf_range(-pitch_jitter, pitch_jitter)
	p.volume_db = -5.0 + vol_offset_db
	p.play()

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
