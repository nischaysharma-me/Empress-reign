extends Node3D

# DOOM vs EMPRESS REIGN — Native Godot 4.8 Full-Parity Edition (branch: godot-parity)
# Brings Three.js visual, terrain, audio, UI, control, and roster parity into native Godot 4.8:
#  - 11×11 Wave Function Collapse Latverian Citadel + Jolt Physics + IK Ramps + Dynamic Storm + Loot
#  - Procedural PCM SoundEngine (exact port of src/audio.js)
#  - Dark glassmorphism GameUI + Character Library (8 live 3D SubViewport previews) + Radar Minimap + Touch Controls
#  - All 8 characters: Doctor Doom & Empress Reign (PBR + IK + Ground Align + LookAt + Spring Cape + Cloth Collision)
#    plus all 6 Sculta 3D GLB Hybrid Creatures (Void Serpent, Iron Gorgon, Astral Stalker, Magma Titan, Frost Mantis, Rune Chimera)
#  - GPU Particle VFX pools, shockwave rings, floating damage numbers, organic locomotion & smart AI!

const MAX_PROJECTILES := 140
const TARGET_CHAR_HEIGHT := 2.45

const FORCEFIELD_SHADER := preload("res://shaders/forcefield.gdshader")
const VOID_DOME_SHADER := preload("res://shaders/void_dome.gdshader")
const ShaderPrecompilerScript := preload("res://scripts/shader_precompiler.gd")

var _pbr := PBRLibrary.new()
var _sfx: SoundEngine
var _arena: WFCArena
var _vfx: VFXManager
var _ui: GameUI
var shaders_precompiled := false
var precompiled_shader_count := 0

# Match state
var _state := "title" # title | playing | ended
var _paused := false
var _selected_char := "doom"
var _selected_mode := "royale" # royale | duel | practice
var _difficulty := "MED" # EASY | MED | HARD
var _elapsed := 0.0
var _drop_timer := 0.0
var _last_drop_sec := 0
var _auto_fire := false
var _kills := 0
var _dmg_dealt := 0.0
var _dash_cd := 0.0

# Camera state
var _cam: Camera3D
var _cam_yaw := 0.0
var _cam_pitch := 0.24
var _cam_follow := Vector3.ZERO
var _cam_ready := false
var _shake := 0.0
var _mouse_captured := false
var _look_touch_id := -1

# Entities
var _fighters: Array[Dictionary] = []
var _player: Dictionary = {}
var _clones: Array[Dictionary] = []
var _golems: Array[Dictionary] = []
var _voids: Array[Dictionary] = []
var _showcase_root: Node3D

# MultiMesh pooled glowing fireballs (1 draw call for all 140!) + zero-GC CCD queries
var _proj_mm: MultiMesh
var _proj_data: Array[Dictionary] = []
var _proj_cursor := 0
var _ccd_sphere: SphereShape3D
var _ccd_shape_q: PhysicsShapeQueryParameters3D
var _ccd_ray_q: PhysicsRayQueryParameters3D

func _ready() -> void:
	_auto_fire = DisplayServer.is_touchscreen_available()
	_build_environment()

	_sfx = SoundEngine.new()
	add_child(_sfx)

	_arena = WFCArena.new()
	add_child(_arena)
	_arena.setup(_pbr)

	_vfx = VFXManager.new()
	add_child(_vfx)

	_build_projectile_pool()
	_build_camera()

	_showcase_root = Node3D.new()
	_showcase_root.name = "TitleShowcase"
	add_child(_showcase_root)

	_ui = GameUI.new()
	add_child(_ui)
	_ui.setup(_pbr, _selected_char, _selected_mode, _difficulty, _arena.wfc_seed)
	_ui.set_autofire_enabled(_auto_fire)
	_connect_ui()
	_show_title()

	var precompiler := ShaderPrecompilerScript.new()
	precompiler.name = "ShaderPrecompiler"
	add_child(precompiler)
	precompiler.precompile_completed.connect(func(total: int):
		shaders_precompiled = true
		precompiled_shader_count = total
	)
	precompiler.start(self, _cam, _pbr, _proj_mm)

func _build_environment() -> void:
	var we := WorldEnvironment.new()
	we.environment = _pbr.build_citadel_environment()
	add_child(we)

	var moon := DirectionalLight3D.new()
	moon.light_energy = 2.1
	moon.light_color = Color(0.92, 0.96, 1.0)
	moon.shadow_enabled = true
	add_child(moon)
	moon.look_at_from_position(Vector3(36, 72, 32), Vector3.ZERO, Vector3.UP)

	var rim_doom := DirectionalLight3D.new()
	rim_doom.light_energy = 0.85
	rim_doom.light_color = Color(0.15, 0.96, 0.52)
	add_child(rim_doom)
	rim_doom.look_at_from_position(Vector3(-60, 28, -40), Vector3.ZERO, Vector3.UP)

	var rim_emp := DirectionalLight3D.new()
	rim_emp.light_energy = 0.85
	rim_emp.light_color = Color(0.78, 0.49, 1.0)
	add_child(rim_emp)
	rim_emp.look_at_from_position(Vector3(60, 26, -45), Vector3.ZERO, Vector3.UP)

func _build_projectile_pool() -> void:
	var mmi := MultiMeshInstance3D.new()
	_proj_mm = MultiMesh.new()
	_proj_mm.transform_format = MultiMesh.TRANSFORM_3D
	_proj_mm.use_colors = true
	_proj_mm.instance_count = MAX_PROJECTILES
	var sph := SphereMesh.new()
	sph.radius = 0.45
	sph.height = 0.9
	sph.radial_segments = 12
	sph.rings = 8
	var mat := StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.vertex_color_use_as_albedo = true
	mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	sph.material = mat
	_proj_mm.mesh = sph
	mmi.multimesh = _proj_mm
	add_child(mmi)

	var hidden := Transform3D(Basis.from_scale(Vector3.ZERO), Vector3(0, -200, 0))
	for i in range(MAX_PROJECTILES):
		_proj_mm.set_instance_transform(i, hidden)
		_proj_mm.set_instance_color(i, Color.WHITE)
		_proj_data.append({"active": false, "pos": Vector3.ZERO, "safe_origin": Vector3.ZERO, "first_tick": false, "vel": Vector3.ZERO, "life": 0.0, "dmg": 18.0, "radius": 0.45, "splash": 0.0, "owner": null, "shooter_body": null, "color": Color.WHITE})

	# Pre-allocate reusable Continuous Collision Detection (CCD) swept-sphere & ray queries
	_ccd_sphere = SphereShape3D.new()
	_ccd_sphere.radius = 0.35
	_ccd_shape_q = PhysicsShapeQueryParameters3D.new()
	_ccd_shape_q.shape = _ccd_sphere
	_ccd_shape_q.collision_mask = 3
	_ccd_ray_q = PhysicsRayQueryParameters3D.new()
	_ccd_ray_q.collision_mask = 3

func _build_camera() -> void:
	_cam = Camera3D.new()
	_cam.fov = 62.0
	_cam.far = 360.0
	add_child(_cam)
	_cam.look_at_from_position(Vector3(0.0, 4.4, 11.5), Vector3(0.0, 1.5, 0.0), Vector3.UP)
	_cam.current = true

func _connect_ui() -> void:
	_ui.start_pressed.connect(func(): _sfx.ui_click(); _start_match())
	_ui.character_selected.connect(func(id: String): _sfx.ui_click(); _selected_char = id; _rebuild_showcase())
	_ui.mode_selected.connect(func(m: String): _sfx.ui_click(); _selected_mode = m)
	_ui.difficulty_selected.connect(func(d: String): _sfx.ui_click(); _difficulty = d)
	_ui.reroll_map_pressed.connect(func():
		_sfx.ui_click()
		var s := _arena.regenerate_wfc(0)
		_ui.set_map_seed(s)
	)
	_ui.toggle_sound_pressed.connect(func():
		_sfx.enabled = not _sfx.enabled
		_ui.set_sound_enabled(_sfx.enabled)
		if _sfx.enabled: _sfx.ui_click()
	)
	_ui.toggle_autofire_pressed.connect(func():
		_sfx.ui_click()
		_auto_fire = not _auto_fire
		_ui.set_autofire_enabled(_auto_fire)
	)
	_ui.signature_pressed.connect(func(i: int): _trigger_signature(i))
	_ui.action_pressed.connect(func(act: String):
		if _player.is_empty(): return
		match act:
			"fire": _try_primary(_player)
			"heavy": _try_heavy(_player)
			"ult": _try_ult(_player)
			"dash": _try_dash(_player)
			"jump":
				var pb: CharacterBody3D = _player["root"]
				if pb.is_on_floor(): _player["vel"].y = 11.4; _sfx.footstep(false)
	)
	_ui.replay_pressed.connect(func(): _sfx.ui_click(); _start_match())
	_ui.lobby_pressed.connect(func(): _sfx.ui_click(); _show_title())
	_ui.pause_toggled.connect(func(): _sfx.ui_click(); _set_paused(not _paused))
	_ui.resume_pressed.connect(func(): _sfx.ui_click(); _set_paused(false))
	_ui.quit_pressed.connect(func(): get_tree().quit())

func _set_paused(flag: bool) -> void:
	if _state != "playing":
		return
	_paused = flag
	_ui.set_paused(_paused)
	if _paused:
		Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
		_mouse_captured = false
	elif not DisplayServer.is_touchscreen_available():
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
		_mouse_captured = true

func _rebuild_showcase() -> void:
	for ch in _showcase_root.get_children():
		ch.queue_free()
	var rival_id := "empress" if _selected_char != "empress" else "doom"
	var pair := [[_selected_char, -2.1, 0.25], [rival_id, 2.1, -0.25]]
	for spec in pair:
		var cfg := CharacterRoster.get_by_id(spec[0])
		var res := load(cfg["model_path"]) as PackedScene
		if res == null: continue
		var m := res.instantiate() as Node3D
		m.rotation.y = spec[2]
		m.position = Vector3(spec[1], 0.0, 0.0)
		_showcase_root.add_child(m)
		_normalize_model(m)
		if cfg["id"] == "doom" or cfg["id"] == "empress":
			_pbr.apply_character_pbr(m, cfg["id"], false)
			var anim := _find_anim_player(m)
			if anim != null:
				_configure_animation_loops(anim)
				if anim.has_animation("Idle"): anim.play("Idle")

func _show_title() -> void:
	_paused = false
	_clear_match()
	_state = "title"
	_showcase_root.visible = true
	_rebuild_showcase()
	_ui.show_title()
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	_mouse_captured = false

func _clear_match() -> void:
	for f in _fighters:
		if is_instance_valid(f["root"]): (f["root"] as Node).queue_free()
	_fighters.clear()
	for c in _clones:
		if is_instance_valid(c["root"]): (c["root"] as Node).queue_free()
	_clones.clear()
	for g in _golems:
		if is_instance_valid(g["root"]): (g["root"] as Node).queue_free()
	_golems.clear()
	for v in _voids:
		if is_instance_valid(v["root"]): (v["root"] as Node).queue_free()
	_voids.clear()
	_player = {}
	_drop_timer = 0.0
	_kills = 0
	_dmg_dealt = 0.0
	_dash_cd = 0.0
	_cam_ready = false
	_ui.set_drop_countdown(0, false)
	var hidden := Transform3D(Basis.from_scale(Vector3.ZERO), Vector3(0, -200, 0))
	for i in range(MAX_PROJECTILES):
		_proj_data[i]["active"] = false
		_proj_mm.set_instance_transform(i, hidden)

func _spawn_fighter(id: String, is_player: bool, pos: Vector3, yaw: float, sky_drop: bool) -> Dictionary:
	var cfg := CharacterRoster.get_by_id(id)
	var body := CharacterBody3D.new()
	body.position = pos
	body.rotation.y = yaw
	body.collision_layer = 2
	body.collision_mask = 3
	body.floor_snap_length = 0.35
	body.floor_max_angle = deg_to_rad(52.0)
	add_child(body)

	var col := CollisionShape3D.new()
	var cap := CapsuleShape3D.new()
	cap.radius = 0.65
	cap.height = 2.40
	col.shape = cap
	col.position.y = 1.20
	body.add_child(col)

	var res := load(cfg["model_path"]) as PackedScene
	var model: Node3D
	var anim: AnimationPlayer = null
	var rig: CharacterRigController = null
	if res != null:
		model = res.instantiate() as Node3D
		model.rotation.y = cfg["model_rot_y"]
		body.add_child(model)
		_normalize_model(model)
		if id == "doom" or id == "empress":
			_pbr.apply_character_pbr(model, id, false)
			anim = _find_anim_player(model)
			if anim != null:
				_configure_animation_loops(anim)
				if anim.has_animation("Idle"): anim.play("Idle", 0.0)
			rig = CharacterRigController.new()
			rig.name = "CharacterRig"
			body.add_child(rig)
			rig.setup(body, model, id)
	else:
		model = MeshInstance3D.new()
		var cm := CapsuleMesh.new()
		(model as MeshInstance3D).mesh = cm
		model.position.y = 1.2
		body.add_child(model)

	var accent: Color = cfg["accent"]
	# Ground aura ring
	var aura := MeshInstance3D.new()
	var ar := TorusMesh.new()
	ar.inner_radius = 0.78; ar.outer_radius = 0.96; ar.rings = 32
	var amat := StandardMaterial3D.new()
	amat.albedo_color = accent
	amat.emission_enabled = true
	amat.emission = accent
	amat.emission_energy_multiplier = 1.9
	amat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	aura.mesh = ar
	aura.material_override = amat
	aura.position.y = 0.05
	body.add_child(aura)

	# Hexagonal Energy Forcefield dome
	var sh_mesh := MeshInstance3D.new()
	var sh_sph := SphereMesh.new()
	sh_sph.radius = 1.82; sh_sph.height = 3.64; sh_sph.radial_segments = 24; sh_sph.rings = 16
	var sh_mat := ShaderMaterial.new()
	sh_mat.shader = FORCEFIELD_SHADER
	sh_mat.set_shader_parameter("base_color", accent)
	sh_mat.set_shader_parameter("rim_color", Color(1.0, 0.85, 0.40))
	sh_mat.set_shader_parameter("overcharge", 0.0)
	sh_mat.set_shader_parameter("opacity", 0.86)
	sh_mesh.mesh = sh_sph
	sh_mesh.material_override = sh_mat
	sh_mesh.position.y = 1.25
	sh_mesh.visible = false
	body.add_child(sh_mesh)

	var f := {
		"id": id,
		"name": cfg["name"],
		"cfg": cfg,
		"accent": accent,
		"is_player": is_player,
		"root": body,
		"model": model,
		"base_model_y": model.position.y,
		"base_model_scale": model.scale,
		"anim": anim,
		"rig": rig,
		"shield_mesh": sh_mesh,
		"pos": pos,
		"vel": Vector3.ZERO,
		"yaw": yaw,
		"hp": cfg["max_hp"],
		"max_hp": cfg["max_hp"],
		"shield": cfg["max_shield"],
		"max_shield": cfg["max_shield"],
		"alive": true,
		"sky_dropping": sky_drop,
		"fly_timer": 0.0,
		"dim_timer": 0.0,
		"shield_timer": 0.0,
		"inf_shield_timer": 0.0,
		"revive_available": id == "empress",
		"primary_cd": 0.0,
		"heavy_cd": 0.0,
		"ult_cd": 0.0,
		"sig_cds": [0.0, 0.0, 0.0, 0.0, 0.0],
		"sig_max_cds": [20.0, 8.0, 5.0, 18.0, 18.0] if id == "doom" else ([9.0, 8.0, 6.0, 14.0, 16.0] if id == "iron_man" else [12.0, 10.0, 16.0, 5.5, 18.0]),
		"anim_lock": 0.0,
		"atk_kind": "",
		"atk_t": 0.0,
		"atk_dur": 0.30,
		"atk_side": 1.0,
		"ai_strafe": 1.0 if randf() > 0.5 else -1.0,
		"ai_timer": randf_range(1.0, 2.5),
		"step_accum": 0.0,
		"squash": 0.0,
		"was_floor": not sky_drop,
		"damage_boost": 1.0
	}
	_fighters.append(f)
	return f

func _start_match() -> void:
	_clear_match()
	_showcase_root.visible = false
	_state = "playing"
	_arena.reset_storm(_selected_mode)
	_arena.spawn_loot(16 if _selected_mode != "practice" else 8)

	var p_cfg := CharacterRoster.get_by_id(_selected_char)
	_ui.show_hud(p_cfg)

	var rival := "empress" if _selected_char != "empress" else "doom"
	if _selected_mode == "practice":
		_player = _spawn_fighter(_selected_char, true, Vector3(0, 0.1, 14), 0.0, false)
	elif _selected_mode == "duel":
		_player = _spawn_fighter(_selected_char, true, Vector3(-18, 0.1, 0), -PI * 0.5, false)
		_spawn_fighter(rival, false, Vector3(18, 0.1, 0), PI * 0.5, false)
	else:
		# Full 8-Fighter Battle Royale: Player + ALL 7 others (Doom, Empress & 6 Sculta Creatures!)
		var roster: Array[String] = [_selected_char]
		for c in CharacterRoster.get_all():
			var cid: String = c["id"]
			if cid != _selected_char:
				roster.append(cid)
		for i in range(roster.size()):
			var a := (float(i) / float(roster.size())) * TAU
			var px := cos(a) * 56.0
			var pz := sin(a) * 56.0
			var dy := 46.0 if i == 0 else randf_range(40.0, 54.0)
			var yaw := atan2(px, pz)
			var f := _spawn_fighter(roster[i], i == 0, Vector3(px, dy, pz), yaw, true)
			if i == 0:
				_player = f
				_cam_yaw = yaw
		_drop_timer = 5.0
		_last_drop_sec = 5
		_ui.set_drop_countdown(5, true)
		_ui.set_banner("SKY DROP — 5 SECONDS TO LOOK AROUND!", 2.0)

	if not DisplayServer.is_touchscreen_available():
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
		_mouse_captured = true

func _input(event: InputEvent) -> void:
	# Global Escape handler: close Library, toggle Pause/Exit menu in any arena!
	if event is InputEventKey and event.pressed and not event.echo and (event as InputEventKey).keycode == KEY_ESCAPE:
		if _state == "title" and _ui.library_modal.visible:
			_ui.library_modal.visible = false
			_ui.title_layer.visible = true
			return
		elif _state == "playing":
			_sfx.ui_click()
			_set_paused(not _paused)
			return
		elif _state == "ended":
			_sfx.ui_click()
			_show_title()
			return

	if _state != "playing" or _paused: return
	_ui.handle_touch_input(event)
	if event is InputEventMouseMotion and _mouse_captured:
		_cam_yaw -= event.relative.x * 0.0032
		_cam_pitch = clamp(_cam_pitch + event.relative.y * 0.0028, -0.35, 0.95)
	elif event is InputEventScreenTouch:
		var st := event as InputEventScreenTouch
		if st.pressed and st.position.x > _ui.root.size.x * 0.45 and _look_touch_id == -1:
			_look_touch_id = st.index
		elif not st.pressed and st.index == _look_touch_id:
			_look_touch_id = -1
	elif event is InputEventScreenDrag and (event as InputEventScreenDrag).index == _look_touch_id:
		var sd := event as InputEventScreenDrag
		_cam_yaw -= sd.relative.x * 0.0055
		_cam_pitch = clamp(_cam_pitch + sd.relative.y * 0.0045, -0.35, 0.95)
	elif event is InputEventMouseButton and event.pressed:
		if not _mouse_captured and not DisplayServer.is_touchscreen_available():
			Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
			_mouse_captured = true
		elif event.button_index == MOUSE_BUTTON_LEFT:
			_try_primary(_player)
		elif event.button_index == MOUSE_BUTTON_RIGHT:
			_try_heavy(_player)
	elif event is InputEventKey and event.pressed and not event.echo:
		match event.keycode:
			KEY_1: _trigger_signature(0)
			KEY_2: _trigger_signature(1)
			KEY_3: _trigger_signature(2)
			KEY_4: _trigger_signature(3)
			KEY_5: _trigger_signature(4)
			KEY_E: _try_heavy(_player)
			KEY_Q: _try_ult(_player)
			KEY_SHIFT: _try_dash(_player)
			KEY_Z:
				_auto_fire = not _auto_fire
				_ui.set_autofire_enabled(_auto_fire)
				_ui.set_banner("AUTO-FIRE: %s" % ("ON" if _auto_fire else "OFF"), 1.0)
			KEY_R:
				if _selected_mode == "practice" and not _player.is_empty():
					_player["hp"] = _player["max_hp"]
					_player["shield"] = _player["max_shield"]
					for i in range(5): _player["sig_cds"][i] = 0.0
					_sfx.pickup()

func _process(delta: float) -> void:
	var dt := minf(delta, 0.05)
	if not _paused:
		_elapsed += dt
		_arena.tick(dt, _selected_mode if _state == "playing" else "practice")

	if _state == "title":
		var a := _elapsed * 0.24
		_cam.position = Vector3(sin(a) * 11.5, 4.4, cos(a) * 11.5)
		_cam.look_at(Vector3(0.0, 1.5, 0.0), Vector3.UP)
		_ui.update_hud({}, 0, 0, _arena, _fighters, dt)
		return

	if _state == "playing":
		if not _paused:
			_update_camera(dt)
		var alive := 0
		for f in _fighters:
			if f["alive"]: alive += 1
		_ui.update_hud(_player, alive, _kills, _arena, _fighters, 0.0 if _paused else dt)

func _physics_process(delta: float) -> void:
	if _state != "playing" or _paused: return
	var dt := minf(delta, 0.05)
	_dash_cd = maxf(0.0, _dash_cd - dt)

	if _drop_timer > 0.0:
		_drop_timer = maxf(0.0, _drop_timer - dt)
		var sec := int(ceil(_drop_timer))
		if sec != _last_drop_sec and sec > 0:
			_last_drop_sec = sec
			_sfx.ui_click()
		_ui.set_drop_countdown(max(1, sec), true)
		if _drop_timer <= 0.0:
			_ui.set_drop_countdown(0, false)
			_ui.set_banner("ARENA LIVE — FIGHT!", 1.8)
			_sfx.elimination()

	_update_player(dt)
	_update_fighters(dt)
	_update_loot()
	_update_voids(dt)
	_update_clones_and_golems(dt)
	_update_projectiles(dt)

func _update_player(dt: float) -> void:
	if _player.is_empty() or not _player["alive"]: return
	var move := Vector3.ZERO
	var fwd := Vector3(-sin(_cam_yaw), 0, -cos(_cam_yaw))
	var right := Vector3(cos(_cam_yaw), 0, -sin(_cam_yaw))
	if Input.is_key_pressed(KEY_W): move += fwd
	if Input.is_key_pressed(KEY_S): move -= fwd
	if Input.is_key_pressed(KEY_D): move += right
	if Input.is_key_pressed(KEY_A): move -= right
	if _ui.touch_move.length_squared() > 0.01:
		move += right * _ui.touch_move.x - fwd * _ui.touch_move.y
	if move.length_squared() > 0.001:
		move = move.normalized()

	var base_spd: float = (_player["cfg"] as Dictionary)["move_speed"]
	var spd := base_spd * (1.22 if float(_player["fly_timer"]) > 0.0 else 1.0)
	var v: Vector3 = _player["vel"]
	var accel := 12.0 if move.length_squared() > 0.01 else 9.0
	v.x = lerpf(v.x, move.x * spd, minf(1.0, dt * accel))
	v.z = lerpf(v.z, move.z * spd, minf(1.0, dt * accel))
	var pb: CharacterBody3D = _player["root"]
	if Input.is_key_pressed(KEY_SPACE) and pb.is_on_floor() and float(_player["fly_timer"]) <= 0.0:
		v.y = 11.4
	elif float(_player["fly_timer"]) > 0.0:
		v.y = 8.0 if Input.is_key_pressed(KEY_SPACE) else (-8.0 if Input.is_key_pressed(KEY_CTRL) else (6.5 - float(_player["pos"].y)) * 2.5)
	_player["vel"] = v
	_player["yaw"] = _cam_yaw

	if _drop_timer <= 0.0 and _auto_fire and float(_player["primary_cd"]) <= 0.0:
		_try_primary(_player)

func _update_fighters(dt: float) -> void:
	var grav: float = ProjectSettings.get_setting("physics/3d/default_gravity", 24.0)
	for f in _fighters:
		if not f["alive"]: continue
		f["primary_cd"] = maxf(0.0, float(f["primary_cd"]) - dt)
		f["heavy_cd"] = maxf(0.0, float(f["heavy_cd"]) - dt)
		f["ult_cd"] = maxf(0.0, float(f["ult_cd"]) - dt)
		f["fly_timer"] = maxf(0.0, float(f["fly_timer"]) - dt)
		f["dim_timer"] = maxf(0.0, float(f["dim_timer"]) - dt)
		f["shield_timer"] = maxf(0.0, float(f["shield_timer"]) - dt)
		f["inf_shield_timer"] = maxf(0.0, float(f["inf_shield_timer"]) - dt)
		if float(f["inf_shield_timer"]) > 0.0: f["shield"] = f["max_shield"]
		var cds: Array = f["sig_cds"]
		for i in range(5): cds[i] = maxf(0.0, float(cds[i]) - dt)

		# Enemy inside active Void breaks Mirror Dimension immediately (0 dmg!)
		if float(f["dim_timer"]) > 0.0 and _inside_enemy_void(f):
			f["dim_timer"] = 0.0
			_vfx.burst(f["pos"] + Vector3(0, 1.3, 0), Color(0.85, 0.35, 1.0), true)
			_vfx.shockwave(f["pos"], Color(0.85, 0.35, 1.0), 8.0, 0.5)
			_sfx.void_pulse()
			_ui.set_banner("MIRROR DIMENSION SHATTERED BY VOID!", 1.8)

		if not f["is_player"]:
			_update_ai(f, dt)

		var body: CharacterBody3D = f["root"]
		var v: Vector3 = f["vel"]
		if f["sky_dropping"]:
			v.y = -9.8
		elif float(f["fly_timer"]) <= 0.0:
			if not body.is_on_floor(): v.y -= grav * dt
			elif v.y < 0.0: v.y = -0.25

		if body.global_position.distance_squared_to(f["pos"]) > 0.04:
			body.global_position = f["pos"]
		f["vel"] = _move_character_ccd(body, v, dt)
		f["pos"] = body.global_position

		var on_floor := body.is_on_floor()
		if on_floor and not bool(f["was_floor"]):
			f["squash"] = 0.20
			_vfx.footstep_dust(f["pos"])
			if f["is_player"]: _sfx.land(); _shake = maxf(_shake, 0.20)
			if f["sky_dropping"]:
				f["sky_dropping"] = false
				_vfx.shockwave(f["pos"], f["accent"], 7.5, 0.55)
		f["was_floor"] = on_floor

		f["root"].rotation.y = f["yaw"]
		f["root"].visible = f["is_player"] or float(f["dim_timer"]) <= 0.0
		var sm: MeshInstance3D = f["shield_mesh"]
		sm.visible = f["root"].visible and (float(f["shield_timer"]) > 0.0 or float(f["inf_shield_timer"]) > 0.0)
		if sm.visible and sm.material_override is ShaderMaterial:
			(sm.material_override as ShaderMaterial).set_shader_parameter("overcharge", 1.0 if float(f["inf_shield_timer"]) > 0.0 else 0.0)

		var hspd := Vector2(f["vel"].x, f["vel"].z).length()
		var model: Node3D = f["model"]
		var base_sc: Vector3 = f["base_model_scale"]
		var sq := maxf(0.0, float(f["squash"]) - dt * 1.4)
		f["squash"] = sq
		if f["anim"] != null:
			# Rigged GLB Champions (Doom & Empress): legs ALWAYS animate smoothly (attacks layer on upper body!)
			var anim: AnimationPlayer = f["anim"]
			var target := "Idle"
			var spd_sc := 1.0
			if float(f["fly_timer"]) > 0.0 and anim.has_animation("Fly_Hover"): target = "Fly_Hover"
			elif (f["sky_dropping"] or not on_floor) and anim.has_animation("Jump"): target = "Jump"
			elif hspd >= 7.8 and anim.has_animation("Run"): target = "Run"; spd_sc = clampf(hspd / 11.5, 0.85, 1.38)
			elif hspd >= 0.8 and anim.has_animation("Walk"): target = "Walk"; spd_sc = clampf(hspd / 5.5, 0.78, 1.35)
			anim.speed_scale = spd_sc
			if anim.current_animation != target and anim.has_animation(target):
				anim.play(target, 0.16)
			if sq > 0.01:
				model.scale = Vector3(base_sc.x * (1.0 + sq * 0.35), base_sc.y * (1.0 - sq * 0.4), base_sc.z * (1.0 + sq * 0.35))
			else:
				model.scale = base_sc
		else:
			# Sculta 3D GLB Hybrid Creatures: hover/stride bob + snappy procedural attack lunge/twist/flare!
			var cfg: Dictionary = f["cfg"]
			var bob := sin(_elapsed * (5.2 if cfg["hover"] else 9.0)) * (0.20 if cfg["hover"] else minf(0.14, hspd * 0.014))
			var atk_pitch := 0.0
			var atk_yaw := 0.0
			var atk_z := 0.0
			var atk_sc := 0.0
			if f["atk_kind"] != "":
				f["atk_t"] = float(f["atk_t"]) + dt
				var ap := clampf(float(f["atk_t"]) / maxf(0.05, float(f["atk_dur"])), 0.0, 1.0)
				if float(f["atk_t"]) >= float(f["atk_dur"]):
					f["atk_kind"] = ""
				else:
					var pulse := sin(ap * PI)
					match f["atk_kind"]:
						"primary":
							var snap := (1.0 - pow(1.0 - ap / 0.25, 3.0)) if ap < 0.25 else pow(1.0 - (ap - 0.25) / 0.75, 1.8)
							atk_pitch = 0.22 * snap
							atk_yaw = float(f["atk_side"]) * 0.24 * snap
							atk_z = -0.26 * snap
						"heavy":
							var slam := -0.35 * sin((ap / 0.2) * PI * 0.5) if ap < 0.2 else sin(((ap - 0.2) / 0.8) * PI)
							atk_pitch = 0.34 * slam
							atk_z = -0.42 * maxf(0.0, slam)
							atk_sc = 0.09 * maxf(0.0, slam)
						"ult":
							atk_pitch = -0.26 * pulse
							atk_sc = 0.16 * pulse
						_:
							atk_pitch = 0.18 * pulse
							atk_sc = 0.06 * pulse
			model.position = Vector3(0.0, float(f["base_model_y"]) + bob + (0.28 if cfg["hover"] else 0.0), atk_z)
			model.rotation = Vector3(-clampf(hspd * 0.015, 0.0, 0.22) - atk_pitch, float(cfg["model_rot_y"]) + atk_yaw, sin(_elapsed * 7.0) * minf(0.08, hspd * 0.008))
			model.scale = Vector3(base_sc.x * (1.0 + sq * 0.35 + atk_sc), base_sc.y * (1.0 - sq * 0.35 + atk_sc), base_sc.z * (1.0 + sq * 0.35 + atk_sc))

		# Alternating footstep dust + audio
		if on_floor and hspd > 2.2:
			f["step_accum"] = float(f["step_accum"]) + hspd * dt
			if float(f["step_accum"]) >= 4.2:
				f["step_accum"] = 0.0
				_vfx.footstep_dust(f["pos"], Color(0.55, 0.65, 0.78))
				if f["is_player"]: _sfx.footstep((f["cfg"] as Dictionary)["is_heavy"])

		# Update Foot IK, Ground Alignment, Head Look-At, Spring Bones & Cloth Collision
		if f["rig"] != null:
			var look_pos := Vector3.ZERO
			var has_t := false
			var best_d := 46.0
			for o in _fighters:
				if not o["alive"] or o == f or float(o["dim_timer"]) > 0.0: continue
				var d: float = f["pos"].distance_to(o["pos"])
				if d < best_d: best_d = d; look_pos = o["pos"] + Vector3(0.0, 1.92, 0.0); has_t = true
			if not has_t and f["is_player"]:
				look_pos = _cam.global_position + (-_cam.global_transform.basis.z * 20.0); has_t = true
			(f["rig"] as CharacterRigController).update_physics(dt, look_pos, has_t, on_floor, float(f["fly_timer"]) > 0.0 or f["sky_dropping"], hspd)

		# Storm damage
		if _selected_mode != "practice" and _arena.is_outside_storm(f["pos"]):
			_apply_damage(f, float(_arena.storm["damage_per_sec"]) * dt, null, true)

func _update_ai(f: Dictionary, dt: float) -> void:
	f["ai_timer"] = float(f["ai_timer"]) - dt
	if float(f["ai_timer"]) <= 0.0:
		f["ai_timer"] = randf_range(1.1, 2.4)
		if randf() < 0.45: f["ai_strafe"] = -float(f["ai_strafe"])

	var target: Dictionary = {}
	var best := INF
	for o in _fighters:
		if not o["alive"] or o == f or float(o["dim_timer"]) > 0.0: continue
		var d: float = f["pos"].distance_to(o["pos"])
		if d < best: best = d; target = o
	if target.is_empty(): return

	var to_t: Vector3 = target["pos"] - f["pos"]
	to_t.y = 0.0
	var dist := to_t.length()
	var spd_mul := 0.72 if _difficulty == "EASY" else (1.06 if _difficulty == "HARD" else 0.90)
	var spd: float = float((f["cfg"] as Dictionary)["move_speed"]) * spd_mul * 0.78
	var desired := Vector3.ZERO
	if _arena.is_outside_storm(f["pos"]):
		var sc: Vector2 = _arena.storm["center"]
		desired = (Vector3(sc.x, 0.0, sc.y) - Vector3(f["pos"].x, 0.0, f["pos"].z)).normalized()
	elif dist > 0.01:
		var dir := to_t / dist
		var perp := Vector3(-dir.z, 0, dir.x) * float(f["ai_strafe"])
		desired = (dir * (1.0 if dist > 20.0 else (-0.65 if dist < 9.5 else 0.0)) + perp * 0.85).normalized()

	var v: Vector3 = f["vel"]
	v.x = lerpf(v.x, desired.x * spd, minf(1.0, dt * 7.0))
	v.z = lerpf(v.z, desired.z * spd, minf(1.0, dt * 7.0))
	f["vel"] = v
	if dist > 0.01:
		var dir := to_t / dist
		f["yaw"] = lerp_angle(f["yaw"], atan2(-dir.x, -dir.z), minf(1.0, dt * 7.5))

	if _drop_timer > 0.0: return
	var fire_p := 0.025 if _difficulty == "EASY" else (0.075 if _difficulty == "HARD" else 0.048)
	if dist < 48.0 and float(f["primary_cd"]) <= 0.0 and randf() < fire_p:
		_try_primary(f)
	if dist < 34.0 and float(f["heavy_cd"]) <= 0.0 and randf() < fire_p * 0.35:
		_try_heavy(f)
	if dist < 36.0 and randf() < fire_p * 0.16:
		_trigger_signature_for(f, randi() % 4)

func _update_loot() -> void:
	for l in _arena.loot_items:
		if not l["active"]: continue
		var lp: Vector3 = l["pos"]
		for f in _fighters:
			if not f["alive"]: continue
			if Vector2(f["pos"].x - lp.x, f["pos"].z - lp.z).length() < 2.2:
				l["active"] = false
				(l["node"] as Node3D).visible = false
				match l["type"]:
					"heal":
						f["hp"] = minf(f["max_hp"], float(f["hp"]) + 45.0)
						if f["is_player"]: _ui.set_banner("+45 HEALTH ORB", 1.1)
					"shield":
						f["shield"] = minf(f["max_shield"], float(f["shield"]) + 50.0)
						if f["is_player"]: _ui.set_banner("+50 SHIELD ORB", 1.1)
					"power":
						f["damage_boost"] = 1.35
						if f["is_player"]: _ui.set_banner("POWER SURGE (+35% DMG)", 1.3)
				_vfx.burst(lp, l["color"], false)
				if f["is_player"]: _sfx.pickup()
				break

# ---------- Combat & Powers ----------

func _try_primary(f: Dictionary) -> void:
	if _drop_timer > 0.0 or f.is_empty() or not f["alive"] or float(f["primary_cd"]) > 0.0: return
	var cfg: Dictionary = f["cfg"]
	f["primary_cd"] = cfg["primary_cd"]
	_trigger_attack_anim(f, "primary")
	var dir := -_cam.global_transform.basis.z.normalized() if f["is_player"] else Vector3(-sin(f["yaw"]), 0, -cos(f["yaw"]))
	var safe_core: Vector3 = f["pos"] + Vector3(0, 1.45, 0)
	var muzzle: Vector3 = safe_core + dir * 1.18
	if f["rig"] != null:
		var hand_p := (f["rig"] as CharacterRigController).get_cast_hand_world(safe_core)
		muzzle = hand_p + dir * 0.48
	var dmg: float = 17.0 * float(f["damage_boost"])
	_spawn_projectile(muzzle, dir * 60.0, dmg, 0.42, 0.0, f["accent"], f, safe_core, f["root"])
	if f["is_player"]: _sfx.shoot(f["id"] == "doom")

func _try_heavy(f: Dictionary) -> void:
	if _drop_timer > 0.0 or f.is_empty() or not f["alive"] or float(f["heavy_cd"]) > 0.0: return
	var cfg: Dictionary = f["cfg"]
	f["heavy_cd"] = cfg["heavy_cd"]
	_trigger_attack_anim(f, "heavy")
	var dir := -_cam.global_transform.basis.z.normalized() if f["is_player"] else Vector3(-sin(f["yaw"]), 0, -cos(f["yaw"]))
	var safe_core: Vector3 = f["pos"] + Vector3(0, 1.50, 0)
	var dmg: float = 38.0 * float(f["damage_boost"])
	_spawn_projectile(safe_core + dir * 1.35, dir * 44.0, dmg, 0.78, 7.0, f["accent"].lerp(Color.WHITE, 0.25), f, safe_core, f["root"])
	if f["is_player"]: _sfx.heavy(f["id"] == "doom"); _shake = 0.24

func _try_dash(f: Dictionary) -> void:
	if _drop_timer > 0.0 or f.is_empty() or not f["alive"] or (f["is_player"] and _dash_cd > 0.0): return
	if f["is_player"]: _dash_cd = 4.0
	_trigger_attack_anim(f, "cast")
	var dir := Vector3(-sin(f["yaw"]), 0, -cos(f["yaw"]))
	f["vel"] = Vector3(dir.x * 34.0, 2.2, dir.z * 34.0)
	_vfx.shockwave(f["pos"], f["accent"], 3.8, 0.35)
	if f["is_player"]: _sfx.dash(); _shake = 0.14

func _try_ult(f: Dictionary) -> void:
	if _drop_timer > 0.0 or f.is_empty() or not f["alive"] or float(f["ult_cd"]) > 0.0: return
	f["ult_cd"] = (f["cfg"] as Dictionary)["ult_cd"]
	_trigger_attack_anim(f, "ult")
	var safe_core: Vector3 = f["pos"] + Vector3(0, 1.45, 0)
	for i in range(14):
		var a := (float(i) / 14.0) * TAU
		var d := Vector3(cos(a), 0, sin(a))
		_spawn_projectile(safe_core + d * 0.65, d * 42.0, 32.0 * float(f["damage_boost"]), 0.62, 5.5, f["accent"], f, safe_core, f["root"])
	_vfx.burst(f["pos"] + Vector3(0, 1.3, 0), f["accent"], true)
	_vfx.shockwave(f["pos"], f["accent"], 12.0, 0.65)
	if f["is_player"]:
		_sfx.ult(f["id"] == "doom")
		_shake = 0.45
		_ui.set_banner("DOOMSDAY CATACLYSM!" if f["id"] == "doom" else ("%s: NOVA!" % f["name"]), 1.7)

func _trigger_signature(idx: int) -> void:
	_trigger_signature_for(_player, idx)

func _trigger_signature_for(f: Dictionary, idx: int) -> void:
	if _drop_timer > 0.0 or f.is_empty() or not f["alive"]: return
	var cds: Array = f["sig_cds"]
	if float(cds[idx]) > 0.0: return
	_trigger_attack_anim(f, "heavy" if idx == 2 or idx == 3 else "cast")
	if f["id"] == "doom":
		match idx:
			0: # VOID (-60 dmg, knockback, 20s CD)
				cds[0] = 20.0
				_spawn_void(f, f["pos"], 10.0, 6.5)
				_vfx.shockwave(f["pos"], Color(0.15, 0.96, 0.52), 10.5, 0.62)
				if f["is_player"]: _sfx.void_pulse()
				for o in _fighters:
					if not o["alive"] or o == f: continue
					if o["pos"].distance_to(f["pos"]) <= 10.0:
						if float(o["dim_timer"]) > 0.0:
							o["dim_timer"] = 0.0
							_ui.set_banner("MIRROR DIMENSION SHATTERED BY VOID!", 1.8)
						else:
							_apply_damage(o, 60.0, f, false)
							var push: Vector3 = (o["pos"] - f["pos"]).normalized()
							o["vel"] += Vector3(push.x * 22.0, 8.0, push.z * 22.0)
				_ui.set_banner("%s: NULL-VOID PULSE (-60)!" % f["name"], 1.5)
			1: # SWAP (living only + spring reset!)
				cds[1] = 8.0
				for o in _fighters:
					if o["alive"] and o != f and float(o["dim_timer"]) <= 0.0:
						var old_p: Vector3 = f["pos"]
						f["pos"] = o["pos"]; o["pos"] = old_p
						if f["rig"] != null: (f["rig"] as CharacterRigController).reset_spring()
						if o["rig"] != null: (o["rig"] as CharacterRigController).reset_spring()
						var lock_y := atan2(-(old_p.x - f["pos"].x), -(old_p.z - f["pos"].z))
						f["yaw"] = lock_y
						if f["is_player"]: _cam_yaw = lock_y; _cam_ready = false; _sfx.dim_swap()
						_vfx.burst(f["pos"] + Vector3(0, 1.3, 0), Color(0.15, 0.96, 0.52), true)
						break
			2: # FIREBALL x3
				cds[2] = 5.0
				var base := -_cam.global_transform.basis.z.normalized() if f["is_player"] else Vector3(-sin(f["yaw"]), 0, -cos(f["yaw"]))
				var safe_c: Vector3 = f["pos"] + Vector3(0, 1.5, 0)
				for k in [-1, 0, 1]:
					var d := base.rotated(Vector3.UP, k * 0.22)
					_spawn_projectile(safe_c + d * 1.15, d * 50.0, 34.0, 0.65, 6.0, Color(0.3, 1.0, 0.6), f, safe_c, f["root"])
				if f["is_player"]: _sfx.heavy(true)
			3: # CLONE (deploys 2 animated Doombot clones emerging smoothly out of Doom's armor!)
				cds[3] = 18.0
				var spawned := 0
				for side in [-1.0, 1.0]:
					if _clones.size() >= 4:
						break
					_spawn_doom_clone(f, side)
					spawned += 1
				if spawned > 0:
					_vfx.burst(f["pos"] + Vector3(0, 1.35, 0), Color(0.15, 0.96, 0.52), true)
					_vfx.shockwave(f["pos"] + Vector3(0, 0.2, 0), Color(0.15, 0.96, 0.52), 6.2, 0.55)
					_ui.set_banner("2 DOOMBOT CLONES EMERGED!" if spawned == 2 else "DOOMBOT CLONE DEPLOYED!", 1.5)
					if f["is_player"]:
						_sfx.dim_swap()
						_sfx.shield()
						_shake = maxf(_shake, 0.16)
			4: # INFINITE SHIELD
				cds[4] = 18.0
				f["inf_shield_timer"] = 7.0
				f["shield"] = f["max_shield"]
				_ui.set_banner("INFINITE FORCEFIELD ACTIVE!", 1.4)
				if f["is_player"]: _sfx.shield()
	elif f["id"] == "empress":
		match idx:
			0: # MIRROR DIMENSION
				cds[0] = 12.0
				f["dim_timer"] = 6.0
				if _inside_enemy_void(f):
					f["dim_timer"] = 0.0
					_ui.set_banner("MIRROR DIMENSION SHATTERED BY VOID!", 1.7)
				else:
					_ui.set_banner("MIRROR DIMENSION — INVISIBLE & IMMUNE!", 1.5)
					if f["is_player"]: _sfx.dim_swap()
			1: # FLY
				cds[1] = 10.0
				f["fly_timer"] = 0.0 if float(f["fly_timer"]) > 0.0 else 7.0
				if f["is_player"]: _sfx.dash()
			2: # GOLEMS (summons 2 animated volcanic stone golems emerging smoothly on left & right flanks!)
				cds[2] = 16.0
				var g_spawned := 0
				for side in [-1.0, 1.0]:
					if _golems.size() >= 4:
						break
					_spawn_stone_golem(f, side)
					g_spawned += 1
				if g_spawned > 0:
					_vfx.burst(f["pos"] + Vector3(0, 1.35, 0), Color(0.78, 0.49, 1.0), true)
					_vfx.shockwave(f["pos"] + Vector3(0, 0.2, 0), Color(0.78, 0.49, 1.0), 6.5, 0.55)
					_ui.set_banner("2 STONE GOLEMS SUMMONED!" if g_spawned == 2 else "STONE GOLEM SUMMONED!", 1.5)
					if f["is_player"]:
						_sfx.shield()
						_shake = maxf(_shake, 0.16)
			3: # FIREBALL x5
				cds[3] = 5.5
				var base := -_cam.global_transform.basis.z.normalized() if f["is_player"] else Vector3(-sin(f["yaw"]), 0, -cos(f["yaw"]))
				var safe_c: Vector3 = f["pos"] + Vector3(0, 1.5, 0)
				for k in [-2, -1, 0, 1, 2]:
					var d := base.rotated(Vector3.UP, k * 0.16)
					_spawn_projectile(safe_c + d * 1.15, d * 54.0, 26.0, 0.52, 4.5, Color(1.0, 0.82, 0.4), f, safe_c, f["root"])
				if f["is_player"]: _sfx.heavy(false)
			4: # PHOENIX SHIELD
				cds[4] = 18.0
				f["shield_timer"] = 6.0
				f["shield"] = f["max_shield"]
				if f["is_player"]: _sfx.shield()
	elif f["id"] == "iron_man":
		match idx:
			0: # ARC UNIBEAM (high-velocity cyan-white mega blast!)
				cds[0] = 9.0
				var base := -_cam.global_transform.basis.z.normalized() if f["is_player"] else Vector3(-sin(f["yaw"]), 0, -cos(f["yaw"]))
				var safe_c: Vector3 = f["pos"] + Vector3(0, 1.55, 0)
				_spawn_projectile(safe_c + base * 1.25, base * 76.0, 56.0, 0.80, 7.5, Color(0.22, 0.91, 1.0), f, safe_c, f["root"])
				_vfx.shockwave(safe_c, Color(0.22, 0.91, 1.0), 7.5, 0.42)
				if f["is_player"]:
					_sfx.heavy(true)
					_shake = maxf(_shake, 0.34)
				_ui.set_banner("%s: ARC UNIBEAM!" % f["name"], 1.35)
			1: # REPULSOR FLIGHT
				cds[1] = 8.0
				f["fly_timer"] = 0.0 if float(f["fly_timer"]) > 0.0 else 7.5
				_vfx.shockwave(f["pos"] + Vector3(0, 0.35, 0), Color(0.22, 0.91, 1.0), 5.8, 0.38)
				if f["is_player"]: _sfx.dash()
				if float(f["fly_timer"]) > 0.0:
					_ui.set_banner("REPULSOR FLIGHT ACTIVE!", 1.25)
			2: # MICRO-MISSILES x5
				cds[2] = 6.0
				var base := -_cam.global_transform.basis.z.normalized() if f["is_player"] else Vector3(-sin(f["yaw"]), 0, -cos(f["yaw"]))
				var safe_c: Vector3 = f["pos"] + Vector3(0, 1.6, 0)
				for k in [-2, -1, 0, 1, 2]:
					var d := base.rotated(Vector3.UP, k * 0.14)
					_spawn_projectile(safe_c + d * 1.15, d * 62.0, 26.0, 0.48, 4.8, Color(1.0, 0.78, 0.24), f, safe_c, f["root"])
				if f["is_player"]:
					_sfx.heavy(true)
					_shake = maxf(_shake, 0.28)
				_ui.set_banner("MICRO-MISSILE BARRAGE ×5!", 1.25)
			3: # ARC OVERDRIVE (boost + shield recharge)
				cds[3] = 14.0
				f["damage_boost"] = 1.45
				f["shield"] = minf(float(f["max_shield"]), float(f["shield"]) + 45.0)
				_vfx.burst(f["pos"] + Vector3(0, 1.35, 0), Color(0.22, 0.91, 1.0), true)
				_vfx.shockwave(f["pos"] + Vector3(0, 0.45, 0), Color(1.0, 0.78, 0.24), 6.5, 0.45)
				if f["is_player"]: _sfx.shield()
				_ui.set_banner("ARC REACTOR OVERDRIVE!", 1.4)
			4: # NANOTECH INFINITE SHIELD
				cds[4] = 16.0
				f["inf_shield_timer"] = 6.0
				f["shield"] = f["max_shield"]
				_vfx.shockwave(f["pos"] + Vector3(0, 0.45, 0), Color(0.22, 0.91, 1.0), 7.8, 0.48)
				if f["is_player"]: _sfx.shield()
				_ui.set_banner("NANOTECH INFINITE SHIELD!", 1.4)
	else:
		# Hybrid Creature Signature Powers (burst, lunge, nova, shield!)
		cds[idx] = float(f["sig_max_cds"][idx])
		match idx:
			0, 2, 3:
				var base := -_cam.global_transform.basis.z.normalized() if f["is_player"] else Vector3(-sin(f["yaw"]), 0, -cos(f["yaw"]))
				var safe_c: Vector3 = f["pos"] + Vector3(0, 1.5, 0)
				for k in [-1, 0, 1]:
					var d := base.rotated(Vector3.UP, k * 0.18)
					_spawn_projectile(safe_c + d * 1.15, d * 54.0, 28.0, 0.58, 5.0, f["accent"], f, safe_c, f["root"])
				if f["is_player"]: _sfx.heavy(false)
			1:
				_try_dash(f)
			4:
				f["shield_timer"] = 6.0
				f["shield"] = f["max_shield"]
				if f["is_player"]: _sfx.shield()

func _spawn_void(owner: Dictionary, pos: Vector3, radius: float, life: float) -> void:
	var m := MeshInstance3D.new()
	var sph := SphereMesh.new()
	sph.radius = radius; sph.height = radius * 2.0; sph.radial_segments = 32; sph.rings = 20
	var mat := ShaderMaterial.new()
	mat.shader = VOID_DOME_SHADER
	mat.set_shader_parameter("fade", 1.0)
	m.mesh = sph
	m.material_override = mat
	m.position = Vector3(pos.x, 0.0, pos.z)
	add_child(m)
	_voids.append({"root": m, "mat": mat, "owner": owner, "pos": pos, "radius": radius, "life": life})

func _inside_enemy_void(f: Dictionary) -> bool:
	for v in _voids:
		if v["owner"] != f and Vector2(f["pos"].x - v["pos"].x, f["pos"].z - v["pos"].z).length() <= float(v["radius"]):
			return true
	return false

func _spawn_doom_clone(owner: Dictionary, flank_side := 1.0) -> void:
	var body := CharacterBody3D.new()
	# Disable collision while phasing out of Doom's armor so Jolt never bumps Doom!
	body.collision_layer = 0
	body.collision_mask = 0
	body.floor_snap_length = 0.35

	var yaw: float = owner["yaw"]
	var right_vec := Vector3(cos(yaw), 0.0, -sin(yaw))
	var fwd_vec := Vector3(-sin(yaw), 0.0, -cos(yaw))
	var start_pos: Vector3 = owner["pos"] + Vector3(0.0, 0.35, 0.0) # starts inside Doom's armor core!
	var target_pos: Vector3 = owner["pos"] + right_vec * (flank_side * 3.6) + fwd_vec * 0.9
	target_pos.y = owner["pos"].y + 0.05

	body.position = start_pos
	body.rotation.y = yaw
	body.scale = Vector3.ONE * 0.12
	add_child(body)

	var mcol := CollisionShape3D.new()
	var mcap := CapsuleShape3D.new()
	mcap.radius = 0.62
	mcap.height = 2.40
	mcol.shape = mcap
	mcol.position.y = 1.20
	body.add_child(mcol)

	var cfg := CharacterRoster.get_by_id("doom")
	var res := load(cfg["model_path"]) as PackedScene
	var model: Node3D
	var anim: AnimationPlayer = null
	var rig: CharacterRigController = null
	if res != null:
		model = res.instantiate() as Node3D
		model.rotation.y = cfg["model_rot_y"]
		body.add_child(model)
		_normalize_model(model)
		# Apply emerald-tinted spectral PBR armor so clones are unmistakably real Doctor Doom!
		_pbr.apply_character_pbr(model, "doom", true)
		anim = _find_anim_player(model)
		if anim != null:
			_configure_animation_loops(anim)
			if anim.has_animation("Idle"): anim.play("Idle", 0.0)
		rig = CharacterRigController.new()
		rig.name = "CloneRig"
		body.add_child(rig)
		rig.setup(body, model, "doom")
	else:
		model = MeshInstance3D.new()
		(model as MeshInstance3D).mesh = CapsuleMesh.new()
		model.position.y = 1.2
		body.add_child(model)

	# Emerald spectral ground ring so player tells clones apart cleanly
	var aura := MeshInstance3D.new()
	var ar := TorusMesh.new()
	ar.inner_radius = 0.72; ar.outer_radius = 0.88; ar.rings = 28
	var amat := StandardMaterial3D.new()
	amat.albedo_color = Color(0.0, 1.0, 0.65, 0.75)
	amat.emission_enabled = true; amat.emission = Color(0.0, 1.0, 0.65); amat.emission_energy_multiplier = 1.7
	amat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	aura.mesh = ar; aura.material_override = amat; aura.position.y = 0.05
	body.add_child(aura)

	_clones.append({
		"kind": "doom_clone",
		"root": body,
		"model": model,
		"anim": anim,
		"rig": rig,
		"owner": owner,
		"pos": start_pos,
		"vel": Vector3.ZERO,
		"yaw": yaw,
		"hp": 95.0,
		"life": 20.0,
		"cd": 0.90,
		"emerge_t": 0.0,
		"emerge_dur": 0.78,
		"emerge_start": start_pos,
		"emerge_target": target_pos,
		"anim_lock": 0.0,
		"strafe": flank_side,
		"ai_timer": randf_range(0.9, 2.0),
		"accent": Color(0.15, 0.96, 0.52)
	})

func _spawn_stone_golem(owner: Dictionary, flank_side := 1.0) -> void:
	var body := CharacterBody3D.new()
	# Disable collision while emerging so Jolt never bumps Empress!
	body.collision_layer = 0
	body.collision_mask = 0
	body.floor_snap_length = 0.35

	var yaw: float = owner["yaw"]
	var right_vec := Vector3(cos(yaw), 0.0, -sin(yaw))
	var fwd_vec := Vector3(-sin(yaw), 0.0, -cos(yaw))
	var start_pos: Vector3 = owner["pos"] + right_vec * (flank_side * 1.1) + Vector3(0.0, -0.35, 0.0)
	var target_pos: Vector3 = owner["pos"] + right_vec * (flank_side * 3.9) + fwd_vec * 1.1
	target_pos.y = owner["pos"].y + 0.05

	body.position = start_pos
	body.rotation.y = yaw
	body.scale = Vector3.ONE * 0.14
	add_child(body)

	var mcol := CollisionShape3D.new()
	var mcap := CapsuleShape3D.new()
	mcap.radius = 0.72
	mcap.height = 2.40
	mcol.shape = mcap
	mcol.position.y = 1.20
	body.add_child(mcol)

	var res := load("res://assets/models/magma_titan.glb") as PackedScene
	var model: Node3D
	if res != null:
		model = res.instantiate() as Node3D
		model.rotation.y = PI
		body.add_child(model)
		_normalize_model(model)
	else:
		model = MeshInstance3D.new()
		(model as MeshInstance3D).mesh = BoxMesh.new()
		model.position.y = 1.2
		body.add_child(model)

	_golems.append({
		"kind": "golem",
		"root": body,
		"model": model,
		"base_y": model.position.y,
		"anim": null,
		"rig": null,
		"owner": owner,
		"pos": start_pos,
		"vel": Vector3.ZERO,
		"yaw": yaw,
		"hp": 115.0,
		"life": 22.0,
		"cd": 0.95,
		"emerge_t": 0.0,
		"emerge_dur": 0.80,
		"emerge_start": start_pos,
		"emerge_target": target_pos,
		"anim_lock": 0.0,
		"strafe": flank_side,
		"ai_timer": randf_range(1.0, 2.2),
		"accent": Color(0.78, 0.49, 1.0)
	})

func _update_voids(dt: float) -> void:
	for i in range(_voids.size() - 1, -1, -1):
		var v: Dictionary = _voids[i]
		v["life"] = float(v["life"]) - dt
		if float(v["life"]) <= 0.0:
			(v["root"] as Node).queue_free(); _voids.remove_at(i)
		else:
			(v["mat"] as ShaderMaterial).set_shader_parameter("fade", clampf(float(v["life"]), 0.0, 1.0))
			var o: Dictionary = v["owner"]
			if o["alive"] and Vector2(o["pos"].x - v["pos"].x, o["pos"].z - v["pos"].z).length() <= float(v["radius"]):
				o["hp"] = minf(o["max_hp"], float(o["hp"]) + 12.0 * dt)

func _update_clones_and_golems(dt: float) -> void:
	var grav: float = ProjectSettings.get_setting("physics/3d/default_gravity", 24.0)
	for pool in [_clones, _golems]:
		for i in range(pool.size() - 1, -1, -1):
			var u: Dictionary = pool[i]
			u["life"] = float(u["life"]) - dt
			u["cd"] = float(u["cd"]) - dt
			u["ai_timer"] = float(u["ai_timer"]) - dt
			if float(u["ai_timer"]) <= 0.0:
				u["ai_timer"] = randf_range(0.9, 2.1)
				if randf() < 0.45: u["strafe"] = -float(u["strafe"])

			if float(u["hp"]) <= 0.0 or float(u["life"]) <= 0.0 or not u["owner"]["alive"]:
				_vfx.burst(u["pos"] + Vector3(0, 1.2, 0), u["accent"], false)
				(u["root"] as Node).queue_free()
				pool.remove_at(i)
				continue

			var ub: CharacterBody3D = u["root"]
			# Smooth "emerge out of Doom's armor" phase-out transition (0.78s ease-out cubic + subtle arc + scale overshoot!)
			if u.has("emerge_t") and float(u["emerge_t"]) < float(u["emerge_dur"]):
				var et := minf(float(u["emerge_dur"]), float(u["emerge_t"]) + dt)
				u["emerge_t"] = et
				var t := et / float(u["emerge_dur"])
				var ease_out := 1.0 - pow(1.0 - t, 3.0)
				# Subtle elastic overshoot settle near t = 1.0
				var c1 := 1.35
				var scale_t := clampf(1.0 + (c1 + 1.0) * pow(t - 1.0, 3.0) + c1 * pow(t - 1.0, 2.0), 0.12, 1.08)
				var s_pos: Vector3 = u["emerge_start"]
				var e_pos: Vector3 = u["emerge_target"]
				var cur_p := s_pos.lerp(e_pos, ease_out)
				cur_p.y += sin(t * PI) * 0.65
				ub.global_position = cur_p
				ub.scale = Vector3.ONE * scale_t
				ub.rotation.y = float(u["yaw"]) + (1.0 - ease_out) * (float(u["strafe"]) * 0.55)
				u["pos"] = cur_p
				u["vel"] = (e_pos - s_pos) / maxf(0.05, float(u["emerge_dur"])) * (1.0 - t * 0.5)
				if u["anim"] != null and (u["anim"] as AnimationPlayer).has_animation("Jump"):
					var ea: AnimationPlayer = u["anim"]
					if ea.current_animation != "Jump": ea.play("Jump", 0.08)
				if u["rig"] != null:
					(u["rig"] as CharacterRigController).reset_spring()
				if et >= float(u["emerge_dur"]):
					ub.scale = Vector3.ONE
					ub.collision_layer = 2
					ub.collision_mask = 3
					_vfx.shockwave(cur_p, u["accent"], 3.0, 0.36)
					_vfx.footstep_dust(cur_p)
					if u["rig"] != null: (u["rig"] as CharacterRigController).reset_spring()
				continue

			# Find nearest visible living enemy (never targets owner or Mirror Dimension Empress!)
			var target: Dictionary = {}
			var best := INF
			for o in _fighters:
				if not o["alive"] or o == u["owner"] or float(o["dim_timer"]) > 0.0: continue
				var d: float = (u["pos"] as Vector3).distance_to(o["pos"])
				if d < best: best = d; target = o

			var uv: Vector3 = u["vel"]
			var is_clone: bool = u["kind"] == "doom_clone"
			var move_spd := 10.6 if is_clone else 8.8
			var desired := Vector3.ZERO
			var look_pos := Vector3.ZERO
			var has_t := false

			if not target.is_empty():
				var to_t: Vector3 = target["pos"] - u["pos"]
				to_t.y = 0.0
				var dist := to_t.length()
				if dist > 0.01:
					var dir := to_t / dist
					var perp := Vector3(-dir.z, 0, dir.x) * float(u["strafe"])
					desired = (dir * (1.0 if dist > 16.0 else (-0.55 if dist < 8.5 else 0.0)) + perp * 0.85).normalized()
					u["yaw"] = lerp_angle(float(u["yaw"]), atan2(-dir.x, -dir.z), minf(1.0, dt * 8.5))
					look_pos = target["pos"] + Vector3(0.0, 1.9, 0.0)
					has_t = true

				# Active shooting with layered upper-body / procedural lunge attack animation!
				if float(u["cd"]) <= 0.0 and dist < 48.0 and _drop_timer <= 0.0:
					u["cd"] = 0.68 if is_clone else 1.15
					_trigger_attack_anim(u, "primary")
					var safe_u: Vector3 = (u["pos"] as Vector3) + Vector3(0, 1.45, 0)
					var aim: Vector3 = ((target["pos"] as Vector3) + Vector3(0, 1.45, 0) - safe_u).normalized()
					var muz := safe_u + aim * 1.18
					if u["rig"] != null:
						muz = (u["rig"] as CharacterRigController).get_cast_hand_world(safe_u) + aim * 0.48
					_spawn_projectile(muz, aim * (58.0 if is_clone else 50.0), 15.0 if is_clone else 14.0, 0.40, 0.0, u["accent"], u["owner"], safe_u, ub)
			else:
				# Orbit/escort owner when no enemy is visible!
				var to_o: Vector3 = u["owner"]["pos"] - u["pos"]
				to_o.y = 0.0
				if to_o.length() > 7.0:
					var dir := to_o.normalized()
					desired = dir
					u["yaw"] = lerp_angle(float(u["yaw"]), atan2(-dir.x, -dir.z), minf(1.0, dt * 6.5))

			uv.x = lerpf(uv.x, desired.x * move_spd, minf(1.0, dt * 8.5))
			uv.z = lerpf(uv.z, desired.z * move_spd, minf(1.0, dt * 8.5))
			uv.y = uv.y - grav * dt if not ub.is_on_floor() else -0.25
			u["vel"] = _move_character_ccd(ub, uv, dt)
			u["pos"] = ub.global_position
			ub.rotation.y = float(u["yaw"])

			var hspd := Vector2(u["vel"].x, u["vel"].z).length()
			if u["anim"] != null:
				var ua: AnimationPlayer = u["anim"]
				var clip := "Idle"
				var spd_sc := 1.0
				if not ub.is_on_floor() and ua.has_animation("Jump"): clip = "Jump"
				elif hspd >= 7.0 and ua.has_animation("Run"): clip = "Run"; spd_sc = clampf(hspd / 10.5, 0.85, 1.35)
				elif hspd >= 0.8 and ua.has_animation("Walk"): clip = "Walk"; spd_sc = clampf(hspd / 5.0, 0.78, 1.3)
				ua.speed_scale = spd_sc
				if ua.current_animation != clip and ua.has_animation(clip):
					ua.play(clip, 0.16)
			elif u.has("base_y"):
				var gm: Node3D = u["model"]
				var g_lunge := 0.0
				if u.has("atk_kind") and u["atk_kind"] != "":
					u["atk_t"] = float(u["atk_t"]) + dt
					var gp := clampf(float(u["atk_t"]) / maxf(0.05, float(u["atk_dur"])), 0.0, 1.0)
					if float(u["atk_t"]) >= float(u["atk_dur"]): u["atk_kind"] = ""
					else: g_lunge = sin(gp * PI)
				gm.position = Vector3(0.0, float(u["base_y"]) + sin(_elapsed * 8.0) * minf(0.12, hspd * 0.015), -0.28 * g_lunge)
				gm.rotation.x = -0.24 * g_lunge

			if u["rig"] != null:
				(u["rig"] as CharacterRigController).update_physics(dt, look_pos, has_t, ub.is_on_floor(), false, hspd)

func _spawn_projectile(pos: Vector3, vel: Vector3, dmg: float, radius: float, splash: float, col: Color, owner: Dictionary, safe_origin := Vector3.INF, shooter_body: CollisionObject3D = null) -> void:
	var idx := _proj_cursor
	_proj_cursor = (_proj_cursor + 1) % MAX_PROJECTILES
	var p: Dictionary = _proj_data[idx]
	p["active"] = true
	p["pos"] = pos
	p["safe_origin"] = pos if safe_origin == Vector3.INF else safe_origin
	p["first_tick"] = safe_origin != Vector3.INF
	p["vel"] = vel
	p["dmg"] = dmg
	p["radius"] = radius
	p["splash"] = splash
	p["life"] = 2.4
	p["owner"] = owner
	p["shooter_body"] = shooter_body
	p["color"] = col
	_proj_mm.set_instance_color(idx, Color(col.r * 1.6, col.g * 1.6, col.b * 1.6))

# Continuous Collision Detection (CCD) Character Substepper:
# Splits high-velocity movement (Dashes, Void Knockbacks, Sky-Drops, FPS spikes) into <= 0.34m
# continuous capsule sweeps so characters can NEVER tunnel through walls, pillars, or floors!
func _move_character_ccd(body: CharacterBody3D, vel: Vector3, dt: float) -> Vector3:
	var step_dist := (vel * dt).length()
	var substeps := clampi(int(ceil(step_dist / 0.34)), 1, 6)
	if substeps <= 1:
		body.velocity = vel
		body.move_and_slide()
		return body.velocity
	var cur_v := vel
	var inv_sub := 1.0 / float(substeps)
	for _s in range(substeps):
		body.velocity = cur_v * inv_sub
		body.move_and_slide()
		cur_v = body.velocity * float(substeps)
	return cur_v

# Continuous Collision Detection (CCD) Volumetric Swept-Sphere + Centerline Raycast:
# Sweeps a real 3D SphereShape3D along [from_pos -> to_pos] with automatic sub-segmentation,
# preventing any 60 m/s projectile from tunneling through thin walls, pillars, or point-blank enemies!
func _sweep_projectile_ccd(space: PhysicsDirectSpaceState3D, from_pos: Vector3, to_pos: Vector3, p_radius: float, exclude_rids: Array[RID]) -> Dictionary:
	var delta_vec := to_pos - from_pos
	var total_len := delta_vec.length()
	if total_len < 0.0005:
		return {}

	_ccd_sphere.radius = clampf(p_radius * 0.76, 0.14, 0.72)
	_ccd_shape_q.exclude = exclude_rids
	_ccd_ray_q.exclude = exclude_rids

	var substeps := clampi(int(ceil(total_len / 1.5)), 1, 6)
	for s in range(substeps):
		var t0 := float(s) / float(substeps)
		var t1 := float(s + 1) / float(substeps)
		var seg_from := from_pos + delta_vec * t0
		var seg_to := from_pos + delta_vec * t1
		var seg_motion := seg_to - seg_from

		var best_dist_sq := INF
		var best_pos := Vector3.ZERO
		var best_col: Object = null

		# 1. Centerline Raycast (handles point-blank initial overlap at t=0 with exact surface point)
		_ccd_ray_q.from = seg_from
		_ccd_ray_q.to = seg_to
		var ray_hit: Dictionary = space.intersect_ray(_ccd_ray_q)
		if not ray_hit.is_empty():
			var rp: Vector3 = ray_hit["position"]
			best_dist_sq = seg_from.distance_squared_to(rp)
			best_pos = rp
			best_col = ray_hit["collider"]

		# 2. Volumetric Swept-Sphere Motion Cast (catches grazing hits & thin geometry edges!)
		_ccd_shape_q.transform = Transform3D(Basis.IDENTITY, seg_from)
		_ccd_shape_q.motion = seg_motion
		var cast_fractions: PackedFloat32Array = space.cast_motion(_ccd_shape_q)
		if cast_fractions.size() >= 2 and cast_fractions[1] < 1.0:
			var unsafe_t := clampf(cast_fractions[1], 0.0, 1.0)
			_ccd_shape_q.transform = Transform3D(Basis.IDENTITY, seg_from + seg_motion * unsafe_t)
			_ccd_shape_q.motion = Vector3.ZERO
			var rest: Dictionary = space.get_rest_info(_ccd_shape_q)
			if not rest.is_empty():
				var sp_pos: Vector3 = rest["point"]
				var d2 := seg_from.distance_squared_to(sp_pos)
				if d2 < best_dist_sq:
					var cid := int(rest["collider_id"])
					var c_obj := instance_from_id(cid)
					if c_obj != null:
						best_dist_sq = d2
						best_pos = sp_pos
						best_col = c_obj

		if best_col != null:
			return {"position": best_pos, "collider": best_col}
	return {}

func _build_projectile_excludes(p: Dictionary) -> Array[RID]:
	var ex: Array[RID] = []
	var owner_d = p["owner"]
	if owner_d != null and owner_d is Dictionary and owner_d.has("root") and is_instance_valid(owner_d["root"]):
		ex.append((owner_d["root"] as CollisionObject3D).get_rid())
	var sb = p["shooter_body"]
	if sb != null and is_instance_valid(sb):
		var srid := (sb as CollisionObject3D).get_rid()
		if not ex.has(srid):
			ex.append(srid)
	# Exclude allied minions & Mirror Dimension phased fighters so bolts pass cleanly through ghosts!
	for f in _fighters:
		if f["alive"] and float(f["dim_timer"]) > 0.0 and is_instance_valid(f["root"]):
			var drid := (f["root"] as CollisionObject3D).get_rid()
			if not ex.has(drid):
				ex.append(drid)
	for pool in [_clones, _golems]:
		for u in pool:
			if u["owner"] == owner_d and is_instance_valid(u["root"]):
				var urid := (u["root"] as CollisionObject3D).get_rid()
				if not ex.has(urid):
					ex.append(urid)
	return ex

func _update_projectiles(dt: float) -> void:
	var hidden := Transform3D(Basis.from_scale(Vector3.ZERO), Vector3(0, -200, 0))
	var space := get_world_3d().direct_space_state
	for i in range(MAX_PROJECTILES):
		var p: Dictionary = _proj_data[i]
		if not p["active"]: continue
		p["life"] = float(p["life"]) - dt
		var prev_pos: Vector3 = p["pos"]
		var sweep_start: Vector3 = p["safe_origin"] if bool(p["first_tick"]) else prev_pos
		p["first_tick"] = false
		var next_pos: Vector3 = prev_pos + (p["vel"] as Vector3) * dt
		var hit := float(p["life"]) <= 0.0
		var hit_pos := next_pos
		if not hit and space != null:
			var excludes := _build_projectile_excludes(p)
			var res := _sweep_projectile_ccd(space, sweep_start, next_pos, float(p["radius"]), excludes)
			if not res.is_empty():
				hit = true
				hit_pos = res["position"]
				var col_obj = res["collider"]
				var hit_fighter := false
				for f in _fighters:
					if f["alive"] and f != p["owner"] and float(f["dim_timer"]) <= 0.0 and f["root"] == col_obj:
						_apply_damage(f, float(p["dmg"]), p["owner"], false)
						hit_fighter = true
						break
				if not hit_fighter:
					for pool in [_clones, _golems]:
						for u in pool:
							if u["owner"] != p["owner"] and u["root"] == col_obj:
								u["hp"] = float(u["hp"]) - float(p["dmg"])
								break
		p["pos"] = hit_pos
		if hit:
			var sp: float = p["splash"]
			if sp > 0.0:
				_vfx.shockwave(hit_pos, p["color"], sp, 0.45)
				_sfx.explosion()
				for f in _fighters:
					if f["alive"] and f != p["owner"] and float(f["dim_timer"]) <= 0.0 and f["pos"].distance_to(hit_pos) <= sp:
						_apply_damage(f, float(p["dmg"]) * 0.5, p["owner"], false)
						var push: Vector3 = (f["pos"] - hit_pos).normalized()
						f["vel"] += Vector3(push.x * 14.0, 5.5, push.z * 14.0)
			_vfx.burst(hit_pos, p["color"], sp > 0.0)
			p["active"] = false
			_proj_mm.set_instance_transform(i, hidden)
		else:
			_proj_mm.set_instance_transform(i, Transform3D(Basis.from_scale(Vector3.ONE * (float(p["radius"]) / 0.45)), hit_pos))

func _apply_damage(victim: Dictionary, amount: float, attacker, from_storm: bool) -> void:
	if not victim["alive"] or float(victim["dim_timer"]) > 0.0: return
	if float(victim["inf_shield_timer"]) > 0.0 and not from_storm:
		victim["shield"] = victim["max_shield"]
		return
	var rem := amount
	var hit_shield := false
	if float(victim["shield"]) > 0.0 and not from_storm:
		hit_shield = true
		var ab := minf(float(victim["shield"]), rem)
		victim["shield"] = float(victim["shield"]) - ab
		rem -= ab
	victim["hp"] = maxf(0.0, float(victim["hp"]) - rem)

	if victim["is_player"] and not from_storm:
		_ui.flash_damage(0.32)
		_shake = maxf(_shake, 0.14)
	elif attacker != null and attacker["is_player"]:
		_dmg_dealt += amount
		_ui.flash_hit(amount >= 32.0)
		_sfx.hit(amount >= 32.0)
		var sp := _cam.unproject_position(victim["pos"] + Vector3(0, 2.5, 0))
		_ui.spawn_damage_number(sp, "-%d" % int(round(amount)), Color(0.3, 0.79, 0.94) if hit_shield else (Color(1.0, 0.82, 0.4) if amount >= 32.0 else Color.WHITE), amount >= 32.0)

	if float(victim["hp"]) <= 0.0:
		if victim["revive_available"]:
			victim["revive_available"] = false
			victim["hp"] = victim["max_hp"]
			victim["shield"] = victim["max_shield"]
			_vfx.burst(victim["pos"] + Vector3(0, 1.5, 0), Color(1.0, 0.85, 0.3), true)
			_vfx.shockwave(victim["pos"], Color(1.0, 0.85, 0.3), 9.0, 0.6)
			_ui.set_banner("%s: PHOENIX REVIVE!" % victim["name"], 2.0)
			_sfx.pickup()
			return
		victim["alive"] = false
		(victim["root"] as Node3D).visible = false
		_vfx.burst(victim["pos"] + Vector3(0, 1.2, 0), victim["accent"], true)
		if attacker != null and attacker["is_player"]:
			_kills += 1
			_sfx.elimination()
			_ui.set_banner("ELIMINATED %s!" % victim["name"], 1.8)
		var alive_list := _fighters.filter(func(x): return x["alive"])
		if victim["is_player"]:
			_sfx.defeat()
			_end_match("DEFEAT — #%d" % (alive_list.size() + 1), false)
		elif alive_list.size() == 1 and alive_list[0]["is_player"]:
			_sfx.victory()
			_end_match("VICTORY ROYALE — #1!", true)

func _end_match(title_txt: String, win: bool) -> void:
	_state = "ended"
	_ui.show_end(title_txt, "KOs: %d  •  Damage Dealt: %d  •  Champion: %s" % [_kills, int(_dmg_dealt), CharacterRoster.get_by_id(_selected_char)["name"]], win)
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	_mouse_captured = false

func _trigger_attack_anim(entity: Dictionary, kind: String) -> void:
	if entity.has("rig") and entity["rig"] != null:
		(entity["rig"] as CharacterRigController).trigger_attack(kind)
	else:
		entity["atk_kind"] = kind
		entity["atk_t"] = 0.0
		var prev_side: float = float(entity.get("atk_side", 1.0))
		entity["atk_side"] = -prev_side
		match kind:
			"primary": entity["atk_dur"] = 0.28
			"heavy": entity["atk_dur"] = 0.52
			"ult": entity["atk_dur"] = 0.80
			_: entity["atk_dur"] = 0.42

func _update_camera(dt: float) -> void:
	if _player.is_empty(): return
	var target: Vector3 = _player["pos"] + Vector3(0, 2.05, 0)
	if not _cam_ready:
		_cam_follow = target
		_cam_ready = true
	else:
		_cam_follow = _cam_follow.lerp(target, 1.0 - exp(-22.0 * dt))
	var right := Vector3(cos(_cam_yaw), 0, -sin(_cam_yaw))
	var offset := Vector3(sin(_cam_yaw) * cos(_cam_pitch) * 8.4, sin(_cam_pitch) * 8.4 + 0.7, cos(_cam_yaw) * cos(_cam_pitch) * 8.4) + right * 0.85
	var pos := _cam_follow + offset
	if _shake > 0.001:
		pos.x += randf_range(-_shake, _shake)
		pos.y += randf_range(-_shake, _shake)
		_shake = maxf(0.0, _shake - dt * 1.9)
	_cam.position = pos
	var fwd := Vector3(-sin(_cam_yaw), -sin(_cam_pitch) * 0.45, -cos(_cam_yaw))
	_cam.look_at(_cam_follow + fwd * 12.0 + right * 0.7, Vector3.UP)

# ---------- Model Helpers ----------

func _find_anim_player(node: Node) -> AnimationPlayer:
	if node is AnimationPlayer: return node
	for ch in node.get_children():
		var found := _find_anim_player(ch)
		if found != null: return found
	return null

func _configure_animation_loops(anim: AnimationPlayer) -> void:
	for n in anim.get_animation_list():
		var clip: Animation = anim.get_animation(n)
		if clip == null: continue
		clip.loop_mode = Animation.LOOP_LINEAR if n in ["Idle", "Walk", "Run", "Fly_Hover"] else Animation.LOOP_NONE

func _normalize_model(model: Node3D) -> void:
	var bounds := _compute_mesh_aabb(model, Transform3D.IDENTITY)
	if bounds.size.y > 0.001:
		var s := TARGET_CHAR_HEIGHT / bounds.size.y
		model.scale = Vector3.ONE * s
		var scaled := _compute_mesh_aabb(model, Transform3D(Basis.from_scale(Vector3.ONE * s), Vector3.ZERO))
		model.position.y = -scaled.position.y + 0.02

func _compute_mesh_aabb(node: Node, xf: Transform3D) -> AABB:
	var cur := xf
	if node is Node3D: cur = xf * (node as Node3D).transform
	var result := AABB()
	var has_any := false
	if node is MeshInstance3D and node.mesh != null:
		result = cur * (node.mesh as Mesh).get_aabb()
		has_any = true
	for ch in node.get_children():
		var cb := _compute_mesh_aabb(ch, cur)
		if cb.size.length_squared() > 0.0:
			result = result.merge(cb) if has_any else cb
			has_any = true
	return result
