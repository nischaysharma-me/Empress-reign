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
const EntityPoolScript := preload("res://scripts/entity_pool.gd")
const LODManagerScript := preload("res://scripts/lod_manager.gd")
const FlowFieldScript := preload("res://scripts/flow_field.gd")
const SpatialGridScript := preload("res://scripts/spatial_grid.gd")
const FrustumCullerScript := preload("res://scripts/frustum_culler.gd")
const OcclusionCullerScript := preload("res://scripts/occlusion_culler.gd")

var _pbr := PBRLibrary.new()
var _sfx: SoundEngine
var _arena: WFCArena
var _vfx: VFXManager
var _ui: GameUI
var _pool: Node
var _lod: Node
var _flow: Node
var _grid: Node
var _frustum: Node
var _occlusion: Node
var _nearby_buf: Array[Dictionary] = []
var shaders_precompiled := false
var precompiled_shader_count := 0

# Match state
var _state := "title" # title | playing | ended
var _paused := false
var _selected_char := "doom"
var _selected_map := "citadel" # citadel | island_of_time
var _selected_mode := "royale" # royale | duel | practice
var _difficulty := "MED" # EASY | MED | HARD
var _world_env: WorldEnvironment
var _sun_light: DirectionalLight3D
var _rim_light_a: DirectionalLight3D
var _rim_light_b: DirectionalLight3D
var _surf_warn_cd := 0.0
var _elapsed := 0.0
var _drop_timer := 0.0
var _last_drop_sec := 0
var _auto_fire := false
var _user_toggled_autofire := false
var _touch_controls := false
var _mouse_look_drag := false
var _kills := 0
var _dmg_dealt := 0.0
var _dash_cd := 0.0
var _dash_timer := 0.0
var _dash_dir := Vector3.ZERO
var _dash_spd := 0.0

# Camera state
var _cam: Camera3D
var _cam_yaw := 0.0
var _player_combat_face_timer := 0.0
var _cam_pitch := 0.15
var _cam_follow := Vector3.ZERO
var _cam_ready := false
var _cam_sphere: SphereShape3D
var _cam_shape_q: PhysicsShapeQueryParameters3D
var _cam_arm_dist := 8.2
var _shake := 0.0
var _mouse_captured := false
var _look_touch_id := -1

# Stage-1 Player Plasma Charge state
var _charge_active := false
var _charge_heavy := false
var _charge_hold := 0.0
var _charge_level := 0.0
var _charge_max_chime := false
var _aim_ray_q: PhysicsRayQueryParameters3D
var _los_ray_q: PhysicsRayQueryParameters3D
var _clear_cap: CapsuleShape3D
var _clear_q: PhysicsShapeQueryParameters3D

# Entities
var _fighters: Array[Dictionary] = []
var _player: Dictionary = {}
var _clones: Array[Dictionary] = []
var _golems: Array[Dictionary] = []
var _voids: Array[Dictionary] = []
var _titan_eruptions: Array[Dictionary] = []
var _titan_ashes: Array[Dictionary] = []
var _titan_meteors: Array[Dictionary] = []
var _titan_quakes: Array[Dictionary] = []
var _titan_armors: Array[Dictionary] = []
var _titan_volcano_mat: StandardMaterial3D
var _titan_lava_mat: StandardMaterial3D
var _titan_meteor_mat: StandardMaterial3D
var _titan_armor_mat: StandardMaterial3D
var _titan_ash_mat: StandardMaterial3D
var _titan_ring_mat: StandardMaterial3D
var _titan_marker_mat: StandardMaterial3D
var _titan_fire_pillar_mat: StandardMaterial3D
var _titan_pool_mesh: CylinderMesh
var _titan_cone_mesh: CylinderMesh
var _titan_crater_mesh: CylinderMesh
var _titan_ash_disc_mesh: CylinderMesh
var _titan_sense_ring_mesh: TorusMesh
var _titan_marker_mesh: TorusMesh
var _titan_meteor_mesh: SphereMesh
var _titan_meteor_chunk_mesh: BoxMesh
var _titan_quake_pillar_mesh: CylinderMesh
var _titan_quake_slab_mesh: BoxMesh
var _titan_armor_box_mesh: BoxMesh
var _showcase_root: Node3D

# 2-Layer Instanced 3D Plasma Projectile Model (Inner Core Lance + Gyroscopic Ring!) + CCD queries
var _proj_mm: MultiMesh
var _proj_ring_mm: MultiMesh
var _proj_data: Array[Dictionary] = []
var _proj_cursor := 0
var _ccd_sphere: SphereShape3D
var _ccd_shape_q: PhysicsShapeQueryParameters3D
var _ccd_ray_q: PhysicsRayQueryParameters3D

func _ready() -> void:
	_touch_controls = DisplayServer.is_touchscreen_available()
	_auto_fire = _touch_controls
	_build_environment()

	_sfx = SoundEngine.new()
	add_child(_sfx)

	_arena = WFCArena.new()
	add_child(_arena)
	_arena.setup(_pbr, get_node_or_null("Terrain3D"), get_node_or_null("IslandTerrain3D"))

	_init_titan_assets()

	_vfx = VFXManager.new()
	add_child(_vfx)

	_build_projectile_pool()
	_build_camera()

	_showcase_root = Node3D.new()
	_showcase_root.name = "TitleShowcase"
	add_child(_showcase_root)

	_pool = EntityPoolScript.new()
	_pool.name = "EntityPool"
	add_child(_pool)
	_pool.setup(self, _showcase_root, _pbr)

	_lod = LODManagerScript.new()
	_lod.name = "LODManager"
	add_child(_lod)
	_lod.setup(get_viewport())

	_flow = FlowFieldScript.new()
	_flow.name = "SharedFlowField"
	add_child(_flow)
	_flow.bake_from_arena(_arena)

	_grid = SpatialGridScript.new()
	_grid.name = "SpatialGrid"
	add_child(_grid)

	_frustum = FrustumCullerScript.new()
	_frustum.name = "FrustumCuller"
	add_child(_frustum)

	_occlusion = OcclusionCullerScript.new()
	_occlusion.name = "OcclusionCuller"
	add_child(_occlusion)
	_occlusion.setup_viewport(get_viewport())
	_occlusion.bake_from_arena(_arena)
	_frustum.set_occlusion_culler(_occlusion)

	_ui = GameUI.new()
	add_child(_ui)
	_ui.setup(_pbr, _selected_char, _selected_mode, _difficulty, _arena.wfc_seed, _selected_map)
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
	_world_env = WorldEnvironment.new()
	_world_env.environment = _pbr.build_citadel_environment()
	add_child(_world_env)

	_sun_light = DirectionalLight3D.new()
	_sun_light.light_energy = 2.1
	_sun_light.light_color = Color(0.92, 0.96, 1.0)
	_sun_light.shadow_enabled = true
	add_child(_sun_light)
	_sun_light.look_at_from_position(Vector3(36, 72, 32), Vector3.ZERO, Vector3.UP)

	_rim_light_a = DirectionalLight3D.new()
	_rim_light_a.light_energy = 0.85
	_rim_light_a.light_color = Color(0.15, 0.96, 0.52)
	add_child(_rim_light_a)
	_rim_light_a.look_at_from_position(Vector3(-60, 28, -40), Vector3.ZERO, Vector3.UP)

	_rim_light_b = DirectionalLight3D.new()
	_rim_light_b.light_energy = 0.85
	_rim_light_b.light_color = Color(0.78, 0.49, 1.0)
	add_child(_rim_light_b)
	_rim_light_b.look_at_from_position(Vector3(60, 26, -45), Vector3.ZERO, Vector3.UP)

	# Shadowless heroic back-rim light separating titanium armor & pleated cape from dark stone arenas
	var hero_rim := DirectionalLight3D.new()
	hero_rim.light_energy = 0.58
	hero_rim.light_color = Color(0.68, 0.92, 0.88)
	hero_rim.shadow_enabled = false
	add_child(hero_rim)
	hero_rim.look_at_from_position(Vector3(0, 34, -58), Vector3.ZERO, Vector3.UP)

func _apply_map_selection(map_id: String) -> void:
	_selected_map = map_id
	_arena.set_active_map(map_id)
	var is_island := (map_id == "island_of_time")
	if _showcase_root != null:
		_showcase_root.visible = (_state == "title" and not is_island)
	if _world_env != null:
		_world_env.environment = _pbr.build_island_environment() if is_island else _pbr.build_citadel_environment()
	if _sun_light != null:
		if is_island:
			_sun_light.light_energy = 2.45
			_sun_light.light_color = Color(1.0, 0.78, 0.54)
			_sun_light.look_at_from_position(Vector3(90, 56, 120), Vector3(0, 14, -10), Vector3.UP)
		else:
			_sun_light.light_energy = 2.1
			_sun_light.light_color = Color(0.92, 0.96, 1.0)
			_sun_light.look_at_from_position(Vector3(36, 72, 32), Vector3.ZERO, Vector3.UP)
	if _rim_light_a != null:
		_rim_light_a.light_color = Color(1.0, 0.58, 0.22) if is_island else Color(0.15, 0.96, 0.52)
		_rim_light_a.light_energy = 0.72 if is_island else 0.85
	if _rim_light_b != null:
		_rim_light_b.light_color = Color(0.76, 0.42, 1.0) if is_island else Color(0.78, 0.49, 1.0)
		_rim_light_b.light_energy = 0.95 if is_island else 0.85
	if _ui != null:
		_ui.set_map_info(map_id, _arena.wfc_seed)

func _build_projectile_pool() -> void:
	# Layer 1: Inner White-Hot Elongated Plasma Lance Core
	var mmi_core := MultiMeshInstance3D.new()
	mmi_core.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_proj_mm = MultiMesh.new()
	_proj_mm.transform_format = MultiMesh.TRANSFORM_3D
	_proj_mm.use_colors = true
	_proj_mm.instance_count = MAX_PROJECTILES
	var cap := CapsuleMesh.new()
	cap.radius = 0.17
	cap.height = 0.78
	cap.radial_segments = 10
	cap.rings = 4
	var cmat := StandardMaterial3D.new()
	cmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	cmat.vertex_color_use_as_albedo = true
	cmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	cmat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	cap.material = cmat
	_proj_mm.mesh = cap
	mmi_core.multimesh = _proj_mm
	add_child(mmi_core)

	# Layer 3: Gyroscopic Spinning Plasma Energy Ring
	var mmi_ring := MultiMeshInstance3D.new()
	mmi_ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	_proj_ring_mm = MultiMesh.new()
	_proj_ring_mm.transform_format = MultiMesh.TRANSFORM_3D
	_proj_ring_mm.use_colors = true
	_proj_ring_mm.instance_count = MAX_PROJECTILES
	var tor := TorusMesh.new()
	tor.inner_radius = 0.36
	tor.outer_radius = 0.48
	tor.rings = 18
	tor.ring_segments = 6
	var rmat := StandardMaterial3D.new()
	rmat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	rmat.vertex_color_use_as_albedo = true
	rmat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	rmat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	tor.material = rmat
	_proj_ring_mm.mesh = tor
	mmi_ring.multimesh = _proj_ring_mm
	add_child(mmi_ring)

	var hidden := Transform3D(Basis.from_scale(Vector3.ZERO), Vector3(0, -200, 0))
	for i in range(MAX_PROJECTILES):
		_proj_mm.set_instance_transform(i, hidden)
		_proj_mm.set_instance_color(i, Color.WHITE)
		_proj_ring_mm.set_instance_transform(i, hidden)
		_proj_ring_mm.set_instance_color(i, Color.WHITE)
		_proj_data.append({
			"active": false,
			"pos": Vector3.ZERO,
			"safe_origin": Vector3.ZERO,
			"first_tick": false,
			"vel": Vector3.ZERO,
			"life": 0.0,
			"dmg": 18.0,
			"radius": 0.45,
			"splash": 0.0,
			"owner": null,
			"shooter_body": null,
			"char_id": "doom",
			"element": "spatial",
			"heavy": false,
			"charge": 0.0,
			"spin": 0.0,
			"trail_accum": 0.0,
			"trail_step": 0,
			"bolt_scale": Vector3(1.0, 1.0, 1.8),
			"ring_scale": 1.15,
			"color": Color.WHITE,
			"hdr_color": Color.WHITE,
			"core_hdr": Color.WHITE
		})
	_proj_mm.visible_instance_count = 0
	_proj_ring_mm.visible_instance_count = 0

	# Pre-allocate reusable Continuous Collision Detection (CCD) swept-sphere & ray queries
	_ccd_sphere = SphereShape3D.new()
	_ccd_sphere.radius = 0.35
	_ccd_shape_q = PhysicsShapeQueryParameters3D.new()
	_ccd_shape_q.shape = _ccd_sphere
	_ccd_shape_q.collision_mask = 11
	_ccd_ray_q = PhysicsRayQueryParameters3D.new()
	_ccd_ray_q.collision_mask = 11
	_aim_ray_q = PhysicsRayQueryParameters3D.new()
	_aim_ray_q.collision_mask = 9
	_los_ray_q = PhysicsRayQueryParameters3D.new()
	_los_ray_q.collision_mask = 1
	_clear_cap = CapsuleShape3D.new()
	_clear_cap.radius = 0.68
	_clear_cap.height = 2.2
	_clear_q = PhysicsShapeQueryParameters3D.new()
	_clear_q.shape = _clear_cap
	_clear_q.collision_mask = 1

func _build_camera() -> void:
	_cam = Camera3D.new()
	_cam.fov = 62.0
	_cam.far = 2400.0
	add_child(_cam)
	_cam.look_at_from_position(Vector3(0.0, 4.4, 11.5), Vector3(0.0, 1.5, 0.0), Vector3.UP)
	_cam.current = true
	_cam_sphere = SphereShape3D.new()
	_cam_sphere.radius = 0.30
	_cam_shape_q = PhysicsShapeQueryParameters3D.new()
	_cam_shape_q.shape = _cam_sphere
	_cam_shape_q.collision_mask = 1

func _connect_ui() -> void:
	_ui.start_pressed.connect(func(): _sfx.ui_click(); _start_match())
	_ui.character_selected.connect(func(id: String): _sfx.ui_click(); _selected_char = id; _rebuild_showcase())
	_ui.map_selected.connect(func(mid: String): _sfx.ui_click(); _apply_map_selection(mid))
	_ui.mode_selected.connect(func(m: String): _sfx.ui_click(); _selected_mode = m)
	_ui.difficulty_selected.connect(func(d: String): _sfx.ui_click(); _difficulty = d)
	_ui.reroll_map_pressed.connect(func():
		_sfx.ui_click()
		var s := _arena.regenerate_wfc(0)
		_flow.bake_from_arena(_arena)
		_occlusion.bake_from_arena(_arena)
		_ui.set_map_seed(s)
	)
	_ui.toggle_sound_pressed.connect(func():
		_sfx.enabled = not _sfx.enabled
		_ui.set_sound_enabled(_sfx.enabled)
		if _sfx.enabled: _sfx.ui_click()
	)
	_ui.toggle_autofire_pressed.connect(func():
		_sfx.ui_click()
		_user_toggled_autofire = true
		_auto_fire = not _auto_fire
		_ui.set_autofire_enabled(_auto_fire)
	)
	_ui.toggle_touch_pressed.connect(func():
		_sfx.ui_click()
		_touch_controls = not _touch_controls
		_ui.set_touch_controls_enabled(_touch_controls)
		if _touch_controls and not _user_toggled_autofire and not _auto_fire:
			_auto_fire = true
			_ui.set_autofire_enabled(true)
		_mouse_look_drag = false
		_look_touch_id = -1
		if _state == "playing" and not _paused:
			if _touch_controls:
				Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
				_mouse_captured = false
			else:
				Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
				_mouse_captured = true
			_ui.set_banner("MOBILE CONTROLS: %s" % ("ON" if _touch_controls else "OFF"), 1.2)
	)
	_ui.touch_look_drag.connect(func(rel: Vector2):
		if _state != "playing" or _paused: return
		_cam_yaw -= rel.x * 0.0055
		_cam_pitch = clamp(_cam_pitch + rel.y * 0.0045, -0.48, 0.82)
	)
	_ui.signature_pressed.connect(func(i: int): _trigger_signature(i))
	_ui.action_pressed.connect(func(act: String):
		if _player.is_empty(): return
		match act:
			"fire": _start_player_charge(false)
			"heavy": _start_player_charge(true)
			"ult": _try_ult(_player)
			"dash": _try_dash(_player)
			"jump":
				var pb: CharacterBody3D = _player["root"]
				if pb.is_on_floor(): _player["vel"].y = 11.4; _sfx.footstep(false)
	)
	_ui.action_released.connect(func(act: String):
		if act == "fire" or act == "heavy":
			_release_player_charge()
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
	elif not _touch_controls:
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
		_mouse_captured = true

func _rebuild_showcase() -> void:
	var rival_id := "empress" if _selected_char != "empress" else "doom"
	_pool.show_showcase_pair(_selected_char, rival_id)

func _show_title() -> void:
	_paused = false
	_clear_match()
	_state = "title"
	_showcase_root.visible = (_selected_map == "citadel")
	_rebuild_showcase()
	_ui.show_title()
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	_mouse_captured = false

func _clear_match() -> void:
	_cancel_player_charge()
	if _vfx != null:
		_vfx.clear_all_transient()
	for f in _fighters:
		_pool.release_fighter(f)
	_fighters.clear()
	for c in _clones:
		_pool.release_minion(c)
	_clones.clear()
	for g in _golems:
		_pool.release_minion(g)
	_golems.clear()
	for v in _voids:
		_pool.release_void(v)
	_voids.clear()
	_clear_titan_effects()
	_player = {}
	_drop_timer = 0.0
	_kills = 0
	_dmg_dealt = 0.0
	_dash_cd = 0.0
	_dash_timer = 0.0
	_cam_ready = false
	_mouse_look_drag = false
	_look_touch_id = -1
	_ui.reset_touch_state()
	_ui.set_drop_countdown(0, false)
	for i in range(MAX_PROJECTILES):
		_proj_data[i]["active"] = false
	_proj_mm.visible_instance_count = 0
	if _proj_ring_mm != null: _proj_ring_mm.visible_instance_count = 0

func _spawn_fighter(id: String, is_player: bool, pos: Vector3, yaw: float, sky_drop: bool) -> Dictionary:
	var slot: Dictionary = _pool.acquire_fighter(id, pos, yaw)
	var cfg: Dictionary = slot["cfg"]
	var accent: Color = cfg["accent"]
	var body: CharacterBody3D = slot["body"]
	var model: Node3D = slot["model"]
	var anim: AnimationPlayer = slot["anim"]
	var rig: CharacterRigController = slot["rig"]
	var sh_mesh: MeshInstance3D = slot["shield_mesh"]

	var f := {
		"_pool_slot": slot,
		"id": id,
		"name": cfg["name"],
		"cfg": cfg,
		"accent": accent,
		"is_player": is_player,
		"root": body,
		"model": model,
		"base_model_y": slot["base_model_y"],
		"base_model_scale": slot["base_model_scale"],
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
		"hit_kind": "",
		"hit_t": 0.0,
		"hit_dur": 0.28,
		"hit_dir": Vector3.ZERO,
		"hit_flash": 0.0,
		"charge_coil": 0.0,
		"ai_charge_t": 0.0,
		"affect_type": "",
		"affect_char_id": "",
		"affect_timer": 0.0,
		"affect_max": 2.0,
		"affect_tick": 0.0,
		"affect_attacker": null,
		"affect_origin": Vector3.ZERO,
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
	_player_combat_face_timer = 0.0
	_showcase_root.visible = false
	_state = "playing"
	if _selected_map == "citadel" and (_arena.cracked_count > 0 or _arena.destroyed_count > 0 or _arena.molten_count > 0 or _arena.frozen_count > 0 or _arena.lightning_struck_count > 0):
		_arena.regenerate_wfc(_arena.wfc_seed)
		_flow.bake_from_arena(_arena)
		_occlusion.bake_from_arena(_arena)
	_arena.reset_storm(_selected_mode)
	_arena.spawn_loot(16 if _selected_mode != "practice" else 8)
	_grid.rebuild_loot(_arena.loot_items)
	_flow.force_invalidate()

	var p_cfg := CharacterRoster.get_by_id(_selected_char)
	_ui.show_hud(p_cfg)

	var rival := "empress" if _selected_char != "empress" else "doom"
	if _selected_mode == "practice":
		var sp := _arena.get_practice_spawn()
		_player = _spawn_fighter(_selected_char, true, sp["pos"], float(sp["yaw"]), false)
		_cam_yaw = float(sp["yaw"])
		if _selected_map == "island_of_time":
			_ui.set_banner("ISLAND OF TIME — EXPLORE EMPRESS REIGN'S DOMAIN", 2.8)
	elif _selected_mode == "duel":
		var y1 := _arena.get_ground_height(-18.0, 0.0) + 0.3
		var y2 := _arena.get_ground_height(18.0, 0.0) + 0.3
		_player = _spawn_fighter(_selected_char, true, Vector3(-18, y1, 0), -PI * 0.5, false)
		_spawn_fighter(rival, false, Vector3(18, y2, 0), PI * 0.5, false)
	else:
		# Full 8-Fighter Battle Royale: Player + ALL 7 others (Doom, Empress & 6 Sculta Creatures!)
		var roster: Array[String] = [_selected_char]
		for c in CharacterRoster.get_all():
			var cid: String = c["id"]
			if cid != _selected_char:
				roster.append(cid)
		var spawn_r := 125.0 if _selected_map == "island_of_time" else 56.0
		for i in range(roster.size()):
			var a := (float(i) / float(roster.size())) * TAU
			var px := cos(a) * spawn_r
			var pz := sin(a) * spawn_r
			var base_y := _arena.get_ground_height(px, pz)
			var dy := base_y + (46.0 if i == 0 else randf_range(40.0, 54.0))
			var yaw := atan2(px, pz)
			var f := _spawn_fighter(roster[i], i == 0, Vector3(px, dy, pz), yaw, true)
			if i == 0:
				_player = f
				_cam_yaw = yaw
		_drop_timer = 5.0
		_last_drop_sec = 5
		_ui.set_drop_countdown(5, true)
		_ui.set_banner("SKY DROP — 5 SECONDS TO LOOK AROUND!", 2.0)

	if not _touch_controls:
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
	if _ui.handle_touch_input(event):
		return
	if event is InputEventMouseMotion:
		if _touch_controls and _mouse_look_drag:
			_cam_yaw -= event.relative.x * 0.0052
			_cam_pitch = clamp(_cam_pitch + event.relative.y * 0.0042, -0.48, 0.82)
		elif _mouse_captured:
			_cam_yaw -= event.relative.x * 0.0032
			_cam_pitch = clamp(_cam_pitch + event.relative.y * 0.0028, -0.48, 0.82)
	elif event is InputEventScreenTouch:
		var st := event as InputEventScreenTouch
		if st.pressed and st.position.x > _ui.root.size.x * 0.42 and not _ui.is_point_over_touch_ui(st.position) and _look_touch_id == -1:
			_look_touch_id = st.index
		elif not st.pressed and st.index == _look_touch_id:
			_look_touch_id = -1
	elif event is InputEventScreenDrag and (event as InputEventScreenDrag).index == _look_touch_id:
		var sd := event as InputEventScreenDrag
		_cam_yaw -= sd.relative.x * 0.0055
		_cam_pitch = clamp(_cam_pitch + sd.relative.y * 0.0045, -0.48, 0.82)
	elif event is InputEventMouseButton:
		var mb := event as InputEventMouseButton
		if _touch_controls:
			if mb.button_index == MOUSE_BUTTON_LEFT:
				if mb.pressed and mb.position.x >= _ui.root.size.x * 0.42 and not _ui.is_point_over_touch_ui(mb.position):
					_mouse_look_drag = true
				elif not mb.pressed:
					_mouse_look_drag = false
		elif mb.pressed:
			if not _mouse_captured:
				Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
				_mouse_captured = true
			elif mb.button_index == MOUSE_BUTTON_LEFT:
				_start_player_charge(false)
			elif mb.button_index == MOUSE_BUTTON_RIGHT:
				_start_player_charge(true)
		else:
			if (mb.button_index == MOUSE_BUTTON_LEFT and not _charge_heavy) or (mb.button_index == MOUSE_BUTTON_RIGHT and _charge_heavy):
				_release_player_charge()
	elif event is InputEventKey and not event.echo:
		var ke := event as InputEventKey
		if ke.pressed:
			match ke.keycode:
				KEY_1: _trigger_signature(0)
				KEY_2: _trigger_signature(1)
				KEY_3: _trigger_signature(2)
				KEY_4: _trigger_signature(3)
				KEY_5: _trigger_signature(4)
				KEY_E: _start_player_charge(true)
				KEY_Q: _try_ult(_player)
				KEY_SHIFT: _try_dash(_player)
				KEY_Z:
					_user_toggled_autofire = true
					_auto_fire = not _auto_fire
					_ui.set_autofire_enabled(_auto_fire)
					_ui.set_banner("AUTO-FIRE: %s" % ("ON" if _auto_fire else "OFF"), 1.0)
				KEY_R:
					if _selected_mode == "practice" and not _player.is_empty():
						_player["hp"] = _player["max_hp"]
						_player["shield"] = _player["max_shield"]
						for i in range(5): _player["sig_cds"][i] = 0.0
						_sfx.pickup()
		elif ke.keycode == KEY_E and _charge_active and _charge_heavy:
			_release_player_charge()

func _process(delta: float) -> void:
	var dt := minf(delta, 0.05)
	if not _paused:
		_elapsed += dt
		if _state == "title":
			if _selected_map == "island_of_time":
				var a := _elapsed * 0.10
				_cam.position = Vector3(sin(a) * 310.0, 116.0, cos(a) * 310.0 - 20.0)
				_cam.look_at(Vector3(0.0, 26.0, -35.0), Vector3.UP)
			else:
				var a := _elapsed * 0.24
				_cam.position = Vector3(sin(a) * 11.5, 4.4, cos(a) * 11.5)
				_cam.look_at(Vector3(0.0, 1.5, 0.0), Vector3.UP)
		elif _state == "playing":
			_update_camera(dt)
		_frustum.update_from_camera(_cam)
		_arena.tick(dt, _selected_mode if _state == "playing" else "practice", _cam.global_position, _frustum)

	if _state == "title":
		_ui.update_hud({}, 0, 0, _arena, _fighters, dt)
		_ui.clear_enemy_bars()
		return

	if _state == "playing":
		var alive := 0
		for f in _fighters:
			if f["alive"]: alive += 1
		_ui.update_hud(_player, alive, _kills, _arena, _fighters, 0.0 if _paused else dt, _dash_cd)
		_ui.update_enemy_bars(_fighters, _cam, _frustum)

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

	_frustum.update_from_camera(_cam)
	if _arena.consume_topology_dirty():
		_flow.bake_from_arena(_arena)
		_flow.force_invalidate()
		_occlusion.bake_from_arena(_arena)
	_grid.rebuild_dynamic(_fighters, _clones, _golems)
	_update_player(dt)
	_update_shared_flow_field(dt)
	_update_fighters(dt)
	_update_loot()
	_update_voids(dt)
	_update_clones_and_golems(dt)
	_resolve_soft_character_separation(dt)
	_update_titan_effects(dt)
	_grid.rebuild_dynamic(_fighters, _clones, _golems)
	_lod.update_entities(_cam.global_position, _fighters, _clones, _golems, dt, _frustum)
	_update_projectiles(dt)

func _update_shared_flow_field(dt: float) -> void:
	# ONE shared flow-field goal across the entire arena:
	# Tracks the visible player when active, or shifts to the safe-zone combat focal point if phased/KO'd.
	var goal := Vector3.ZERO
	if not _player.is_empty() and bool(_player["alive"]) and float(_player["dim_timer"]) <= 0.0:
		goal = _player["pos"]
	else:
		var sc: Vector2 = _arena.storm["center"]
		goal = Vector3(sc.x, 0.0, sc.y)
		for f in _fighters:
			if f["alive"] and not _arena.is_outside_storm(f["pos"]):
				goal = f["pos"]
				break
	_flow.update_goal(goal, _arena.storm if _selected_mode != "practice" else {}, dt)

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
	var affect_slow := _get_affect_speed_mult(_player)
	var charge_slow := 0.86 if (_charge_active and _charge_level > 0.05) else 1.0
	var spd := base_spd * (1.22 if float(_player["fly_timer"]) > 0.0 else 1.0) * affect_slow * charge_slow
	var v: Vector3 = _player["vel"]
	if _dash_timer > 0.0:
		_dash_timer = maxf(0.0, _dash_timer - dt)
		var taper := clampf(_dash_timer / 0.06, 0.45, 1.0)
		v.x = _dash_dir.x * _dash_spd * taper
		v.z = _dash_dir.z * _dash_spd * taper
	else:
		var floor_haz := _arena.get_ground_hazard_at(_player["pos"])
		var accel := (12.0 if move.length_squared() > 0.01 else 9.0) * (0.18 if floor_haz == "ice" else 1.0)
		v.x = lerpf(v.x, move.x * spd, minf(1.0, dt * accel))
		v.z = lerpf(v.z, move.z * spd, minf(1.0, dt * accel))
	var pb: CharacterBody3D = _player["root"]
	if (Input.is_key_pressed(KEY_SPACE) or _ui.touch_jump_held) and pb.is_on_floor() and float(_player["fly_timer"]) <= 0.0:
		v.y = 11.4
	elif float(_player["fly_timer"]) > 0.0:
		var hover_y := _arena.get_ground_height(float(_player["pos"].x), float(_player["pos"].z)) + 6.5
		v.y = 8.0 if (Input.is_key_pressed(KEY_SPACE) or _ui.touch_jump_held) else (-8.0 if (Input.is_key_pressed(KEY_CTRL) or _ui.touch_fly_down) else clampf((hover_y - float(_player["pos"].y)) * 2.5, -6.0, 6.0))
	_player["vel"] = v
	_player_combat_face_timer = maxf(0.0, _player_combat_face_timer - dt)
	var combat_facing := _charge_active or (_player_combat_face_timer > 0.0)
	if combat_facing:
		_player["yaw"] = lerp_angle(float(_player["yaw"]), _cam_yaw, minf(1.0, dt * 22.0))
	elif _dash_timer > 0.0 and Vector2(_dash_dir.x, _dash_dir.z).length_squared() > 0.01:
		var dash_yaw := atan2(-float(_dash_dir.x), -float(_dash_dir.z))
		_player["yaw"] = lerp_angle(float(_player["yaw"]), dash_yaw, minf(1.0, dt * 18.0))
	elif move.length_squared() > 0.001:
		var move_yaw := atan2(-move.x, -move.z)
		_player["yaw"] = lerp_angle(float(_player["yaw"]), move_yaw, minf(1.0, dt * 14.0))

	# Live Reticle Lock indicator + Stage-1 Hold-to-Charge update
	var p_core: Vector3 = _player["pos"] + Vector3(0, 1.45, 0)
	var aim_info := _compute_aim_data(_player, p_core)
	_ui.set_reticle_locked(bool(aim_info["locked"]), _player["accent"])

	if _charge_active:
		_update_player_charge(dt, aim_info)
	elif _drop_timer <= 0.0 and _auto_fire and bool(aim_info["locked"]) and float(_player["primary_cd"]) <= 0.0:
		_try_primary(_player)

	# Auto-recharge & re-fire dash while Shift is held (no need to release and re-press!)
	if Input.is_key_pressed(KEY_SHIFT) and _dash_cd <= 0.0 and _drop_timer <= 0.0:
		_try_dash(_player)

	# Island of Time zone discovery banners & stormy sea boundary guard
	if _selected_map == "island_of_time" and _arena.island != null:
		_surf_warn_cd = maxf(0.0, _surf_warn_cd - dt)
		var zone_txt := String(_arena.island.call("check_zone_banner", _player["pos"]))
		if zone_txt != "":
			_ui.set_banner(zone_txt, 2.2)
		var pp: Vector3 = _player["pos"]
		var hdist := Vector2(pp.x, pp.z).length()
		if (pp.y < -0.55 and float(_player["fly_timer"]) <= 0.0) or hdist > 445.0:
			var inward := Vector2(-pp.x, -pp.z).normalized()
			var pv: Vector3 = _player["vel"]
			pv.x = inward.x * 16.0
			pv.z = inward.y * 16.0
			pv.y = maxf(pv.y, 4.5)
			_player["vel"] = pv
			if _surf_warn_cd <= 0.0:
				_surf_warn_cd = 2.0
				_ui.set_banner("THE STORMY SEA DRIVES YOU BACK!", 1.5)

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
		_update_fighter_affect(f, dt)

		var body: CharacterBody3D = f["root"]
		var v: Vector3 = f["vel"]
		if f["sky_dropping"]:
			v.y = -9.8
		elif float(f["fly_timer"]) <= 0.0:
			if not body.is_on_floor(): v.y -= grav * dt
			elif v.y <= 0.1:
				var fn := body.get_floor_normal()
				var downhill := Vector3(v.x, 0.0, v.z).dot(fn) > 0.05
				v.y = -1.5 if downhill else -0.25

		if body.global_position.distance_squared_to(f["pos"]) > 0.04:
			body.global_position = f["pos"]
		f["vel"] = _move_character_ccd(body, v, dt)
		f["pos"] = body.global_position

		var on_floor := body.is_on_floor()
		var in_view := bool(f.get("in_frustum", true))
		if on_floor and not bool(f["was_floor"]):
			f["squash"] = 0.20
			if in_view: _vfx.footstep_dust(f["pos"])
			if f["is_player"]: _sfx.land(); _shake = maxf(_shake, 0.20)
			if f["sky_dropping"]:
				f["sky_dropping"] = false
				if in_view: _vfx.shockwave(f["pos"], f["accent"], 7.5, 0.55)
				_arena.apply_radial_devastation(f["pos"], 5.2, 34.0, _get_char_element(f["id"])["element"], _vfx, null, _fighters)
		f["was_floor"] = on_floor

		# Elemental Landscape Floor Hazards (Molten Lava Pool burn, Electrified Fissure jolt!)
		if on_floor and float(f["dim_timer"]) <= 0.0:
			var f_haz := _arena.get_ground_hazard_at(f["pos"])
			if f_haz == "lava" and f["id"] != "magma_titan":
				_apply_damage(f, 8.5 * dt, null, true, Vector3.ZERO, "magma", false)
			elif f_haz == "lightning":
				_apply_damage(f, 5.5 * dt, null, true, Vector3.ZERO, "lightning", false)

		f["root"].rotation.y = f["yaw"]
		f["root"].visible = (f["is_player"] or float(f["dim_timer"]) <= 0.0) and in_view
		var sm: MeshInstance3D = f["shield_mesh"]
		sm.visible = f["root"].visible and (float(f["shield_timer"]) > 0.0 or float(f["inf_shield_timer"]) > 0.0)
		if sm.visible and sm.material_override is ShaderMaterial:
			(sm.material_override as ShaderMaterial).set_shader_parameter("overcharge", 1.0 if float(f["inf_shield_timer"]) > 0.0 else 0.0)

		# Frustum Culling: skip skinning, procedural basis math, footstep particles & IK rig when out of view!
		if not in_view:
			if f["atk_kind"] != "":
				f["atk_t"] = float(f["atk_t"]) + dt
				if float(f["atk_t"]) >= float(f["atk_dur"]): f["atk_kind"] = ""
			if f.has("hit_kind") and f["hit_kind"] != "":
				f["hit_t"] = float(f["hit_t"]) + dt
				if float(f["hit_t"]) >= float(f["hit_dur"]): f["hit_kind"] = ""
			if _selected_mode != "practice" and _arena.is_outside_storm(f["pos"]):
				_apply_damage(f, float(_arena.storm["damage_per_sec"]) * dt, null, true)
			continue

		var hspd := Vector2(f["vel"].x, f["vel"].z).length()
		var model: Node3D = f["model"]
		var base_sc: Vector3 = f["base_model_scale"]
		var sq := maxf(0.0, float(f["squash"]) - dt * 1.4)
		f["squash"] = sq
		var using_vat_run := false
		if f["anim"] != null:
			# Rigged GLB Champions (Doom & Empress): free-orient Run/Walk normally; directional strafe/backpedal during combat facing!
			var anim: AnimationPlayer = f["anim"]
			var use_strafe_anims := (not bool(f["is_player"])) or _charge_active or (_player_combat_face_timer > 0.0)
			var local_v: Vector3 = body.global_transform.basis.inverse() * f["vel"]
			var fwd_spd := -local_v.z
			var side_spd := local_v.x
			var play_reverse := false
			var target := "Idle"
			var spd_sc := 1.0
			if float(f["fly_timer"]) > 0.0 and anim.has_animation("Fly_Hover"):
				target = "Fly_Hover"
			elif (f["sky_dropping"] or not on_floor) and anim.has_animation("Jump"):
				target = "Jump"
			elif hspd >= 0.8:
				if use_strafe_anims and absf(side_spd) > absf(fwd_spd) * 0.85:
					if side_spd > 0.0 and anim.has_animation("Strafe_Right"):
						target = "Strafe_Right"
						spd_sc = clampf(hspd / 10.2, 0.78, 1.32)
					elif side_spd < 0.0 and anim.has_animation("Strafe_Left"):
						target = "Strafe_Left"
						spd_sc = clampf(hspd / 10.2, 0.78, 1.32)
					elif hspd >= 6.8 and anim.has_animation("Run"):
						target = "Run"
						spd_sc = clampf(hspd / 12.2, 0.85, 1.28) if f["id"] == "doom" else clampf(hspd / 11.5, 0.85, 1.38)
					elif anim.has_animation("Walk"):
						target = "Walk"
						spd_sc = clampf(hspd / 6.2, 0.75, 1.22) if f["id"] == "doom" else clampf(hspd / 5.5, 0.78, 1.35)
				elif use_strafe_anims and fwd_spd < -0.6:
					if anim.has_animation("Walk_Back"):
						target = "Walk_Back"
						spd_sc = clampf(hspd / 8.5, 0.78, 1.28)
					elif anim.has_animation("Walk"):
						target = "Walk"
						spd_sc = clampf(hspd / 7.5, 0.75, 1.22)
						play_reverse = true
				elif hspd >= 6.8 and anim.has_animation("Run"):
					target = "Run"
					spd_sc = clampf(hspd / 12.2, 0.85, 1.28) if f["id"] == "doom" else clampf(hspd / 11.5, 0.85, 1.38)
				elif anim.has_animation("Walk"):
					target = "Walk"
					spd_sc = clampf(hspd / 6.2, 0.75, 1.22) if f["id"] == "doom" else clampf(hspd / 5.5, 0.78, 1.35)

			if sq > 0.01:
				model.scale = Vector3(base_sc.x * (1.0 + sq * 0.35), base_sc.y * (1.0 - sq * 0.4), base_sc.z * (1.0 + sq * 0.35))
			else:
				model.scale = base_sc

			var f_rig: CharacterRigController = f["rig"]
			if f_rig != null:
				f_rig.set_combat_strafe_mode(use_strafe_anims)
			var rig_busy := (f_rig != null) and f_rig.is_combat_busy()
			var want_vat := (not bool(f["is_player"])) and (target == "Run") and not rig_busy
			using_vat_run = bool(_lod.set_unit_vat_run(f, want_vat, spd_sc))
			if not using_vat_run:
				anim.speed_scale = -spd_sc if play_reverse else spd_sc
				if anim.current_animation != target and anim.has_animation(target):
					anim.play(target, 0.22)
		else:
			# Sculta 3D GLB Hybrid Creatures: hover/stride bob + snappy procedural attack lunge/twist/flare!
			var cfg: Dictionary = f["cfg"]
			var bob := sin(_elapsed * (5.2 if cfg["hover"] else 9.0)) * (0.20 if cfg["hover"] else minf(0.14, hspd * 0.014))
			var atk_pitch := 0.0
			var atk_yaw := 0.0
			var atk_z := 0.0
			var atk_y := 0.0
			var atk_roll := 0.0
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
						"heavy", "unibeam":
							var slam := -0.35 * sin((ap / 0.2) * PI * 0.5) if ap < 0.2 else sin(((ap - 0.2) / 0.8) * PI)
							atk_pitch = (0.38 if f["atk_kind"] == "unibeam" else 0.34) * slam
							atk_z = -0.44 * maxf(0.0, slam)
							atk_sc = 0.10 * maxf(0.0, slam)
						"slam":
							if ap < 0.36:
								var lift := sin((ap / 0.36) * PI * 0.5)
								atk_y = 0.58 * lift
								atk_pitch = -0.28 * lift
								atk_sc = 0.08 * lift
							else:
								var drop := sin(((ap - 0.36) / 0.64) * PI)
								atk_y = -0.10 * drop
								atk_pitch = 0.42 * drop
								atk_z = -0.32 * drop
								atk_sc = 0.14 * drop
						"slash":
							var sw := sin(ap * PI)
							atk_yaw = float(f["atk_side"]) * (0.65 - ap * 1.30) * sw
							atk_z = -0.38 * sw
							atk_pitch = 0.24 * sw
							atk_roll = float(f["atk_side"]) * 0.20 * sw
						"pounce":
							if ap < 0.22:
								var c := sin((ap / 0.22) * PI * 0.5)
								atk_pitch = -0.18 * c
								atk_z = 0.20 * c
								atk_y = -0.08 * c
							else:
								var lg := sin(((ap - 0.22) / 0.78) * PI)
								atk_pitch = 0.36 * lg
								atk_z = -0.52 * lg
								atk_y = 0.26 * lg
						"multi":
							atk_yaw = sin(ap * TAU) * 0.36
							atk_pitch = 0.14 * pulse
						"ult":
							atk_y = 0.55 * pulse
							atk_pitch = -0.26 * pulse
							atk_sc = 0.16 * pulse
						_:
							atk_pitch = 0.18 * pulse
							atk_sc = 0.06 * pulse
			# Visible directional hit reactions on non-rigged Sculta models!
			var h_sq := 0.0
			if f["hit_kind"] != "":
				f["hit_t"] = float(f["hit_t"]) + dt
				var hp := clampf(float(f["hit_t"]) / maxf(0.05, float(f["hit_dur"])), 0.0, 1.0)
				if hp >= 1.0:
					f["hit_kind"] = ""
				else:
					var hsnap := (1.0 - pow(1.0 - hp / 0.18, 3.0)) if hp < 0.18 else pow(1.0 - (hp - 0.18) / 0.82, 1.8)
					match f["hit_kind"]:
						"hit_block":
							atk_pitch -= 0.14 * hsnap
							atk_z += 0.12 * hsnap
							h_sq = 0.06 * hsnap
						"hit_heavy":
							atk_pitch -= 0.42 * hsnap
							atk_roll += sin(_elapsed * 42.0) * 0.22 * hsnap
							atk_z += 0.34 * hsnap
							h_sq = 0.14 * hsnap
						_:
							atk_pitch -= 0.22 * hsnap
							atk_roll += sin(_elapsed * 34.0) * 0.12 * hsnap
							atk_z += 0.16 * hsnap
							h_sq = 0.07 * hsnap
			var total_sq := sq + h_sq + float(f.get("charge_coil", 0.0)) * 0.10
			var coil_p := -float(f.get("charge_coil", 0.0)) * 0.18
			model.position = Vector3(0.0, float(f["base_model_y"]) + bob + atk_y + (0.28 if cfg["hover"] else 0.0), atk_z)
			model.rotation = Vector3(-clampf(hspd * 0.015, 0.0, 0.22) - atk_pitch - coil_p, float(cfg["model_rot_y"]) + atk_yaw, sin(_elapsed * 7.0) * minf(0.08, hspd * 0.008) + atk_roll)
			model.scale = Vector3(base_sc.x * (1.0 + total_sq * 0.35 + atk_sc), base_sc.y * (1.0 - total_sq * 0.35 + atk_sc), base_sc.z * (1.0 + total_sq * 0.35 + atk_sc))

		# Alternating footstep dust + audio
		if on_floor and hspd > 2.2:
			f["step_accum"] = float(f["step_accum"]) + hspd * dt
			if float(f["step_accum"]) >= 4.2:
				f["step_accum"] = 0.0
				_vfx.footstep_dust(f["pos"], Color(0.55, 0.65, 0.78))
				if f["is_player"]: _sfx.footstep((f["cfg"] as Dictionary)["is_heavy"])

		# Update Foot IK, Ground Alignment, Head Look-At, Spring Bones & Cloth Collision (skipped during GPU VAT Run!)
		if f["rig"] != null and not using_vat_run:
			var look_pos := Vector3.ZERO
			var has_t := false
			if f["is_player"]:
				var p_aim := _compute_aim_data(f, f["pos"] + Vector3(0.0, 1.45, 0.0))
				look_pos = p_aim["aim_point"]
				has_t = true
			else:
				var near_o: Dictionary = _grid.find_nearest_enemy_fighter(f["pos"], 46.0, f, false)
				if not near_o.is_empty():
					look_pos = near_o["pos"] + Vector3(0.0, 1.92, 0.0)
					has_t = true
			(f["rig"] as CharacterRigController).update_physics(dt, look_pos, has_t, on_floor, float(f["fly_timer"]) > 0.0 or f["sky_dropping"], hspd)

		# Storm damage
		if _selected_mode != "practice" and _arena.is_outside_storm(f["pos"]):
			_apply_damage(f, float(_arena.storm["damage_per_sec"]) * dt, null, true)

func _update_ai(f: Dictionary, dt: float) -> void:
	f["ai_timer"] = float(f["ai_timer"]) - dt
	if float(f["ai_timer"]) <= 0.0:
		f["ai_timer"] = randf_range(1.1, 2.4)
		if randf() < 0.45: f["ai_strafe"] = -float(f["ai_strafe"])

	var target: Dictionary = _grid.find_nearest_enemy_fighter(f["pos"], 170.0, f, false)
	if target.is_empty(): return

	var to_t: Vector3 = target["pos"] - f["pos"]
	to_t.y = 0.0
	var dist := to_t.length()
	var spd_mul := 0.72 if _difficulty == "EASY" else (1.06 if _difficulty == "HARD" else 0.90)
	var spd: float = float((f["cfg"] as Dictionary)["move_speed"]) * spd_mul * 0.78 * _get_affect_speed_mult(f)
	var out_storm := _selected_mode != "practice" and _arena.is_outside_storm(f["pos"])
	var desired: Vector3 = _flow.compute_agent_move(f["pos"], target["pos"], out_storm, 9.5, 20.0, float(f["ai_strafe"]))
	var sep: Vector3 = _grid.compute_neighbor_separation(f["pos"], f["root"], 2.5)
	if sep.length_squared() > 0.001:
		desired = (desired + sep * 0.65).normalized()

	var ai_haz := _arena.get_ground_hazard_at(f["pos"])
	var ai_acc := 7.0 * (0.20 if ai_haz == "ice" else 1.0)
	var v: Vector3 = f["vel"]
	v.x = lerpf(v.x, desired.x * spd, minf(1.0, dt * ai_acc))
	v.z = lerpf(v.z, desired.z * spd, minf(1.0, dt * ai_acc))
	f["vel"] = v
	var has_los: bool = _flow.has_grid_los(f["pos"], target["pos"])
	var face_dir := desired if (not has_los and desired.length_squared() > 0.01) else (to_t / dist)
	if dist > 0.01:
		f["yaw"] = lerp_angle(f["yaw"], atan2(-face_dir.x, -face_dir.z), minf(1.0, dt * 7.5))

	if _drop_timer > 0.0 or not has_los or _is_protected_by_void(target):
		if float(f.get("ai_charge_t", 0.0)) > 0.0:
			f["ai_charge_t"] = 0.0
			f["charge_coil"] = 0.0
			if f["rig"] != null: (f["rig"] as CharacterRigController).set_charge_state(0.0, true)
			_vfx.stop_plasma_charge((f["root"] as Object).get_instance_id())
		return

	# AI Stage-1 Heavy Plasma Charge Telegraph (0.34s visible 3D charge orb + Effekseer vortex before releasing!)
	var ai_ct := float(f.get("ai_charge_t", 0.0))
	if ai_ct > 0.0:
		ai_ct += dt
		f["ai_charge_t"] = ai_ct
		var clvl := clampf(ai_ct / 0.34, 0.0, 1.0)
		f["charge_coil"] = clvl
		var c_muz := _get_unit_muzzle(f, true)
		var c_dir := _get_aim_dir(f, c_muz)
		if f["rig"] != null:
			(f["rig"] as CharacterRigController).set_charge_state(clvl, true, c_dir.y)
		_vfx.update_plasma_charge((f["root"] as Object).get_instance_id(), c_muz, c_dir, clvl, VFXManager.get_plasma_profile(f["id"]), true, dt)
		if ai_ct >= 0.34:
			f["ai_charge_t"] = 0.0
			f["charge_coil"] = 0.0
			if f["rig"] != null: (f["rig"] as CharacterRigController).set_charge_state(0.0, true)
			_vfx.stop_plasma_charge((f["root"] as Object).get_instance_id())
			_fire_plasma_attack(f, true, 0.72)
		return

	var fire_p := 0.025 if _difficulty == "EASY" else (0.075 if _difficulty == "HARD" else 0.048)
	if dist < 48.0 and float(f["primary_cd"]) <= 0.0 and randf() < fire_p:
		_try_primary(f)
	if dist < 34.0 and float(f["heavy_cd"]) <= 0.0 and randf() < fire_p * 0.35:
		f["ai_charge_t"] = 0.01
	if dist < 36.0 and randf() < fire_p * 0.16:
		_trigger_signature_for(f, randi() % 5)
	if dist < 18.0 and float(f["ult_cd"]) <= 0.0 and randf() < fire_p * 0.10:
		_try_ult(f)

func _update_loot() -> void:
	for f in _fighters:
		if not f["alive"]: continue
		var l: Dictionary = _grid.pop_nearby_loot(f["pos"], 2.2)
		if l.is_empty(): continue
		var lp: Vector3 = l["pos"]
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

# ---------- True 3D Trigger/Crosshair Aiming & 5-Stage Plasma Combat ----------

func _get_char_element(id: String) -> Dictionary:
	var prof := VFXManager.get_plasma_profile(id)
	return {
		"primary_efk": prof["shoot_efk"],
		"heavy_efk": prof["shoot_efk"],
		"ult_efk": prof["ult_efk"],
		"element": prof["archetype"],
		"beam_heavy": prof["is_beam"]
	}

func _get_unit_muzzle(f: Dictionary, is_heavy := false) -> Vector3:
	var hs := float((f["cfg"] as Dictionary).get("height_scale", 1.0))
	var safe_core: Vector3 = f["pos"] + Vector3(0.0, (1.48 if is_heavy else 1.44) * hs, 0.0)
	var fwd := Vector3(-sin(float(f["yaw"])), 0.0, -cos(float(f["yaw"])))
	if not is_heavy and f.get("rig") != null:
		var hp := (f["rig"] as CharacterRigController).get_cast_hand_world(safe_core)
		# Guard against low resting hand height so palm muzzle never spawns near the floor!
		hp.y = maxf(hp.y, float(f["pos"].y) + 1.24 * hs)
		return hp + fwd * 0.42 * hs
	return safe_core + fwd * 1.15 * hs

func _has_clear_world_los(from_pt: Vector3, to_pt: Vector3) -> bool:
	var space := get_world_3d().direct_space_state
	if space == null:
		return true
	_los_ray_q.from = from_pt
	_los_ray_q.to = to_pt
	var hit: Dictionary = space.intersect_ray(_los_ray_q)
	return hit.is_empty()

func _find_safe_world_pos(desired: Vector3, rad := 0.68, h := 2.2) -> Vector3:
	var space := get_world_3d().direct_space_state
	if space == null or _clear_q == null:
		return desired
	_clear_cap.radius = rad
	_clear_cap.height = h
	var base_y := maxf(desired.y, _arena.get_ground_height(desired.x, desired.z) + 0.05)
	_clear_q.transform = Transform3D(Basis.IDENTITY, Vector3(desired.x, base_y + h * 0.5 + 0.08, desired.z))
	if space.intersect_shape(_clear_q, 1).is_empty():
		return Vector3(desired.x, base_y, desired.z)
	for ring: float in [1.2, 2.4, 3.6]:
		for i in range(8):
			var a := TAU * float(i) / 8.0
			var cx: float = desired.x + cos(a) * ring
			var cz: float = desired.z + sin(a) * ring
			var cy: float = _arena.get_ground_height(cx, cz) + 0.05
			_clear_q.transform = Transform3D(Basis.IDENTITY, Vector3(cx, cy + h * 0.5 + 0.08, cz))
			if space.intersect_shape(_clear_q, 1).is_empty():
				return Vector3(cx, cy, cz)
	return Vector3(desired.x, base_y, desired.z)

# True 3D Crosshair Raycast + Target Magnetism + Overhead-Camera Horizon Floor Guard:
# Ensures attacks ALWAYS follow the trigger/crosshair onto enemies, walls, or elevated targets,
# and NEVER dive into the floor due to overhead third-person camera tilt!
func _compute_aim_data(f: Dictionary, muzzle: Vector3) -> Dictionary:
	if not bool(f.get("is_player", false)):
		var ai_t: Dictionary = _grid.find_nearest_enemy_fighter(f["pos"], 160.0, f, false)
		if not ai_t.is_empty():
			var d_ai := muzzle.distance_to(ai_t["pos"])
			var lead_t := clampf(d_ai / 78.0, 0.0, 0.28)
			var tv: Vector3 = ai_t["vel"]
			var ai_pt: Vector3 = ai_t["pos"] + Vector3(tv.x * lead_t, 1.38, tv.z * lead_t)
			var ai_dir := (ai_pt - muzzle).normalized()
			return {"dir": ai_dir, "aim_point": ai_pt, "locked": true, "target": ai_t, "dist": d_ai}
		var flat := Vector3(-sin(float(f["yaw"])), 0.0, -cos(float(f["yaw"]))).normalized()
		return {"dir": flat, "aim_point": muzzle + flat * 40.0, "locked": false, "target": {}, "dist": 40.0}

	var cam_o := _cam.global_position
	var cam_fwd := (-_cam.global_transform.basis.z).normalized()

	# 1. Reticle Enemy Magnetism (checks enemy fighters, clones, and golems near crosshair ray)
	var best_score := 999.0
	var locked_pt := Vector3.ZERO
	var locked_unit: Dictionary = {}
	var locked := false
	var auto_pad := 1.45 if _auto_fire else 0.42

	for o in _fighters:
		if not o["alive"] or o == f or float(o["dim_timer"]) > 0.0:
			continue
		var chest: Vector3 = o["pos"] + Vector3(0.0, 1.38, 0.0)
		var to_c := chest - cam_o
		var along := to_c.dot(cam_fwd)
		if along < 1.5 or along > 88.0:
			continue
		var perp := (to_c - cam_fwd * along).length()
		var snap_r := (1.55 + along * 0.034) * auto_pad
		if perp <= snap_r and _has_clear_world_los(muzzle, chest):
			var score := perp / snap_r + along * 0.004
			if score < best_score:
				best_score = score
				var lead := clampf(muzzle.distance_to(chest) / 85.0, 0.0, 0.22)
				var ov: Vector3 = o["vel"]
				locked_pt = chest + Vector3(ov.x * lead, clampf(ov.y * lead * 0.35, -0.25, 0.65), ov.z * lead)
				locked_unit = o
				locked = true

	if not locked:
		for pool in [_clones, _golems]:
			for u in pool:
				if u["owner"] == f:
					continue
				var u_chest: Vector3 = u["pos"] + Vector3(0.0, 1.35, 0.0)
				var to_u := u_chest - cam_o
				var along_u := to_u.dot(cam_fwd)
				if along_u < 1.5 or along_u > 75.0:
					continue
				var perp_u := (to_u - cam_fwd * along_u).length()
				var snap_u := (1.45 + along_u * 0.03) * auto_pad
				if perp_u <= snap_u and _has_clear_world_los(muzzle, u_chest):
					var sc_u := perp_u / snap_u + along_u * 0.004
					if sc_u < best_score:
						best_score = sc_u
						locked_pt = u_chest
						locked_unit = u
						locked = true

	var aim_pt: Vector3
	if locked:
		aim_pt = locked_pt
	else:
		# 2. World Crosshair Raycast with Overhead-Camera Floor Guard:
		# Converge on walls/pillars/elevated platforms under the crosshair, but if the overhead camera
		# ray strikes flat floor below waist level, project straight across the arena at chest height!
		# Exact crosshair aim: the shot converges on whatever the screen-center camera ray hits (or a far point on that ray)
		aim_pt = cam_o + cam_fwd * 120.0
		var space := get_world_3d().direct_space_state
		if space != null:
			_aim_ray_q.from = cam_o + cam_fwd * 1.0
			_aim_ray_q.to = cam_o + cam_fwd * 160.0
			var hit: Dictionary = space.intersect_ray(_aim_ray_q)
			if not hit.is_empty():
				var hp: Vector3 = hit["position"]
				if muzzle.distance_to(hp) >= 1.5:
					aim_pt = hp

	var dir := (aim_pt - muzzle).normalized()
	return {
		"dir": dir,
		"aim_point": aim_pt,
		"locked": locked,
		"target": locked_unit,
		"dist": muzzle.distance_to(aim_pt)
	}

func _get_aim_dir(f: Dictionary, muzzle: Vector3) -> Vector3:
	return _compute_aim_data(f, muzzle)["dir"]

# ---------- Stage 1: Player Hold-to-Charge & Release ----------

func _start_player_charge(is_heavy: bool) -> void:
	if _charge_active or _drop_timer > 0.0 or _player.is_empty() or not _player["alive"]:
		return
	if is_heavy and float(_player["heavy_cd"]) > 0.0:
		return
	if not is_heavy and float(_player["primary_cd"]) > 0.0:
		return
	_charge_active = true
	_charge_heavy = is_heavy
	_charge_hold = 0.0
	_charge_level = 0.0
	_charge_max_chime = false
	_player_combat_face_timer = 0.55
	_player["yaw"] = _cam_yaw
	(_player["root"] as Node3D).rotation.y = _cam_yaw

func _cancel_player_charge() -> void:
	if not _player.is_empty() and is_instance_valid(_player.get("root", null)):
		_vfx.stop_plasma_charge((_player["root"] as Object).get_instance_id())
		_player["charge_coil"] = 0.0
		if _player["rig"] != null:
			(_player["rig"] as CharacterRigController).set_charge_state(0.0, false)
	_charge_active = false
	_charge_hold = 0.0
	_charge_level = 0.0
	_charge_max_chime = false
	if _ui != null:
		_ui.update_charge_meter(false, 0.0, "", Color.WHITE)

func _update_player_charge(dt: float, aim_info: Dictionary) -> void:
	if not _charge_active or _player.is_empty() or not _player["alive"] or _drop_timer > 0.0:
		_cancel_player_charge()
		return
	if not _touch_controls:
		var still_held := (Input.is_mouse_button_pressed(MOUSE_BUTTON_RIGHT) or Input.is_key_pressed(KEY_E)) if _charge_heavy else Input.is_mouse_button_pressed(MOUSE_BUTTON_LEFT)
		if not still_held:
			_release_player_charge()
			return
	_charge_hold += dt
	var full_dur := 0.92 if _charge_heavy else 0.72
	_charge_level = clampf((_charge_hold - 0.07) / full_dur, 0.0, 1.0)
	_player["charge_coil"] = _charge_level

	var prof := VFXManager.get_plasma_profile(_player["id"])
	var muz := _get_unit_muzzle(_player, _charge_heavy)
	var dir: Vector3 = _compute_aim_data(_player, muz)["dir"]
	if _player["rig"] != null:
		(_player["rig"] as CharacterRigController).set_charge_state(maxf(0.18, _charge_level), _charge_heavy, dir.y)

	if _charge_hold >= 0.06:
		var p_key := (_player["root"] as Object).get_instance_id()
		_vfx.update_plasma_charge(p_key, muz, dir, _charge_level, prof, _charge_heavy, dt)
		_sfx.charge_pulse(_charge_level)
		if _charge_level >= 0.99 and not _charge_max_chime:
			_charge_max_chime = true
			_sfx.charge_max()
			_vfx.shockwave(_player["pos"] + Vector3(0, 0.35, 0), prof["color"], 4.2, 0.28)
	_ui.update_charge_meter(true, _charge_level, String(prof["label"]), prof["color"])

func _release_player_charge() -> void:
	if not _charge_active:
		return
	var was_heavy := _charge_heavy
	var lvl := _charge_level
	_cancel_player_charge()
	if _player.is_empty() or not _player["alive"] or _drop_timer > 0.0:
		return
	_fire_plasma_attack(_player, was_heavy, lvl)

# ---------- Stage 2: Character-Diverse Plasma Shoot (Bolt / Spatial Rift / Lightning / Plasma Beam!) ----------

func _fire_plasma_attack(f: Dictionary, is_heavy: bool, charge_level := 0.0) -> void:
	if _drop_timer > 0.0 or f.is_empty() or not f["alive"]:
		return
	var cfg: Dictionary = f["cfg"]
	if is_heavy:
		if float(f["heavy_cd"]) > 0.0: return
		f["heavy_cd"] = cfg["heavy_cd"]
	else:
		if float(f["primary_cd"]) > 0.0: return
		f["primary_cd"] = cfg["primary_cd"]

	var cid: String = f["id"]
	var prof := VFXManager.get_plasma_profile(cid)
	var is_iron := (cid == "iron_man")

	if is_heavy:
		_trigger_attack_anim(f, "unibeam" if bool(prof["is_beam"]) else ("slam" if cid == "magma_titan" else "heavy"))
	else:
		_trigger_attack_anim(f, "primary")

	if bool(f["is_player"]):
		_player_combat_face_timer = 0.55
		f["yaw"] = _cam_yaw
		(f["root"] as Node3D).rotation.y = _cam_yaw

	var safe_core: Vector3 = f["pos"] + Vector3(0.0, 1.48 if is_heavy else 1.44, 0.0)
	var muzzle := _get_unit_muzzle(f, is_heavy)
	var aim := _compute_aim_data(f, muzzle)
	var dir: Vector3 = aim["dir"]
	var beam_len := clampf(float(aim["dist"]), 8.0, 52.0)

	# Snap non-player fighter yaw + rig arm vertical aim directly onto the trigger target!
	if not bool(f["is_player"]):
		f["yaw"] = atan2(-dir.x, -dir.z)
	if f["rig"] != null:
		(f["rig"] as CharacterRigController).set_aim_direction_y(dir.y)

	var p_col: Color = prof["color"]
	var base_spd: float = float(prof["speed"]) * (0.86 if is_heavy else 1.0) * (1.0 + charge_level * 0.28)
	var base_dmg := (44.0 if is_iron else 38.0) if is_heavy else 17.5
	var dmg := base_dmg * (1.0 + charge_level * (1.05 if is_heavy else 0.78)) * float(f["damage_boost"])
	var rad := ((0.74 if is_heavy else 0.40) * (1.0 + charge_level * 0.52))
	var splash := ((7.4 if is_heavy else (3.6 if charge_level >= 0.55 else 0.0)) * (1.0 + charge_level * 0.45))

	# Iron Man's Plasma Beam (and charged Siege Beam): instant hitscan beam impact + fast piercing plasma core!
	if is_iron and (is_heavy or charge_level >= 0.45):
		var space := get_world_3d().direct_space_state
		if space != null:
			var ex := _build_owner_excludes(f)
			var beam_end := muzzle + dir * 48.0
			var hit := _sweep_projectile_ccd(space, safe_core, beam_end, 0.55 + charge_level * 0.35, ex)
			if not hit.is_empty():
				beam_len = muzzle.distance_to(hit["position"])
				var h_entry: Dictionary = _grid.resolve_collider(hit["collider"])
				if not h_entry.is_empty() and bool(h_entry["is_fighter"]):
					var hu: Dictionary = h_entry["unit"]
					if hu["alive"] and hu != f and float(hu["dim_timer"]) <= 0.0:
						_apply_damage(hu, dmg * 0.55, f, false, dir, String(prof["archetype"]), true)
						_apply_plasma_affect(hu, prof, f, hit["position"])
				_arena.apply_attack_impact(hit["collider"], hit["position"], dir, dmg, 4.0 + charge_level * 3.2, String(prof["archetype"]), true, _vfx, _sfx, _fighters)
				_vfx.play_plasma_blast(hit["position"], dir, prof, 3.8 + charge_level * 3.0, true, charge_level)
		dmg *= 0.65

	_spawn_projectile(muzzle, dir * base_spd, dmg, rad, splash, p_col, f, safe_core, f["root"], String(prof["archetype"]), is_heavy or charge_level >= 0.6, cid, charge_level)
	_vfx.play_plasma_shoot(muzzle, dir, prof, charge_level, is_heavy, beam_len)

	if f["is_player"]:
		if is_heavy or charge_level >= 0.45:
			_sfx.heavy(cid == "doom" or is_iron)
			_shake = maxf(_shake, 0.22 + charge_level * 0.24)
			if charge_level >= 0.98:
				_ui.set_banner("MAX %s!" % String(prof["label"]), 1.15)
		else:
			_sfx.shoot(cid == "doom" or is_iron)
			_shake = maxf(_shake, 0.05)

func _try_primary(f: Dictionary) -> void:
	_fire_plasma_attack(f, false, 0.0)

func _try_heavy(f: Dictionary) -> void:
	_fire_plasma_attack(f, true, 0.0)

func _try_dash(f: Dictionary) -> void:
	if _drop_timer > 0.0 or f.is_empty() or not f["alive"] or (f["is_player"] and _dash_cd > 0.0): return
	var d_spd := float((f["cfg"] as Dictionary).get("dash_speed", 36.0)) * 1.45
	var dir := Vector3(-sin(f["yaw"]), 0.0, -cos(f["yaw"]))
	if f["is_player"]:
		if _charge_active:
			_cancel_player_charge()
		var move := Vector3.ZERO
		var fwd := Vector3(-sin(_cam_yaw), 0.0, -cos(_cam_yaw))
		var right := Vector3(cos(_cam_yaw), 0.0, -sin(_cam_yaw))
		if Input.is_key_pressed(KEY_W): move += fwd
		if Input.is_key_pressed(KEY_S): move -= fwd
		if Input.is_key_pressed(KEY_D): move += right
		if Input.is_key_pressed(KEY_A): move -= right
		if _ui.touch_move.length_squared() > 0.01:
			move += right * _ui.touch_move.x - fwd * _ui.touch_move.y
		if move.length_squared() > 0.001:
			dir = move.normalized()
		_dash_cd = 2.2
		_dash_timer = 0.26
		_dash_dir = dir
		_dash_spd = d_spd
	_trigger_attack_anim(f, "pounce")
	f["vel"] = Vector3(dir.x * d_spd, 2.6, dir.z * d_spd)
	_vfx.shockwave(f["pos"], f["accent"], 3.8, 0.35)
	_vfx.play_effekseer("wind_dash", f["pos"] + Vector3(0, 1.0, 0), dir, 0.62, f["accent"])
	_vfx.play_effekseer("dash", f["pos"] + Vector3(0, 1.0, 0), dir, 0.65, f["accent"])
	if f["is_player"]: _sfx.dash(); _shake = 0.14

func _try_ult(f: Dictionary) -> void:
	if _drop_timer > 0.0 or f.is_empty() or not f["alive"] or float(f["ult_cd"]) > 0.0: return
	if f["is_player"] and _charge_active:
		_cancel_player_charge()
	if bool(f["is_player"]):
		_player_combat_face_timer = 0.55
		f["yaw"] = _cam_yaw
		(f["root"] as Node3D).rotation.y = _cam_yaw
	f["ult_cd"] = (f["cfg"] as Dictionary)["ult_cd"]
	_trigger_attack_anim(f, "ult")
	var elem := _get_char_element(f["id"])
	var safe_core: Vector3 = f["pos"] + Vector3(0, 1.45, 0)
	var u_col: Color = Color(1.0, 0.78, 0.24) if f["id"] == "iron_man" else f["accent"]
	for i in range(14):
		var a := (float(i) / 14.0) * TAU
		var d := Vector3(cos(a), 0, sin(a))
		_spawn_projectile(safe_core + d * 0.65, d * 42.0, 32.0 * float(f["damage_boost"]), 0.62, 5.5, u_col, f, safe_core, f["root"], elem["element"], true)
	_vfx.burst(f["pos"] + Vector3(0, 1.3, 0), u_col, true)
	_vfx.shockwave(f["pos"], u_col, 12.0, 0.65)
	_vfx.play_effekseer(elem["ult_efk"], f["pos"] + Vector3(0, 0.6, 0), Vector3.FORWARD, 0.98, u_col)
	_vfx.play_effekseer("ring_big", f["pos"] + Vector3(0, 0.5, 0), Vector3.FORWARD, 0.92, u_col)
	_arena.apply_radial_devastation(f["pos"], 12.5, 72.0 * float(f["damage_boost"]), elem["element"], _vfx, _sfx, _fighters)
	if f["is_player"]:
		_sfx.ult(f["id"] == "doom" or f["id"] == "iron_man")
		_shake = 0.45
		var bn := "DOOMSDAY CATACLYSM!" if f["id"] == "doom" else ("HOUSE PARTY PROTOCOL!" if f["id"] == "iron_man" else ("%s: NOVA!" % f["name"]))
		_ui.set_banner(bn, 1.7)

func _trigger_signature(idx: int) -> void:
	if _charge_active:
		_cancel_player_charge()
	_trigger_signature_for(_player, idx)

func _trigger_signature_for(f: Dictionary, idx: int) -> void:
	if _drop_timer > 0.0 or f.is_empty() or not f["alive"]: return
	var cds: Array = f["sig_cds"]
	if float(cds[idx]) > 0.0: return
	if bool(f["is_player"]):
		_player_combat_face_timer = 0.55
		f["yaw"] = _cam_yaw
		(f["root"] as Node3D).rotation.y = _cam_yaw
	_trigger_attack_anim(f, "heavy" if idx == 2 or idx == 3 else "cast")
	if f["id"] == "doom":
		match idx:
			0: # VOID (-60 dmg, knockback, 20s CD)
				cds[0] = 20.0
				_spawn_void(f, f["pos"], 10.0, 6.5)
				_vfx.shockwave(f["pos"], Color(0.15, 0.96, 0.52), 10.5, 0.62)
				_vfx.play_effekseer("ring_big", f["pos"] + Vector3(0, 0.4, 0), Vector3.FORWARD, 1.05, Color(0.15, 0.96, 0.52))
				_vfx.play_effekseer("lightning_ult", f["pos"] + Vector3(0, 0.8, 0), Vector3.FORWARD, 0.85, Color(0.15, 0.96, 0.52))
				if f["is_player"]: _sfx.void_pulse()
				_arena.apply_radial_devastation(f["pos"], 10.0, 62.0, "lightning", _vfx, null, _fighters)
				_grid.query_fighters_in_radius(f["pos"], 10.0, f, true, _nearby_buf)
				for o in _nearby_buf:
					if float(o["dim_timer"]) > 0.0:
						o["dim_timer"] = 0.0
						_ui.set_banner("MIRROR DIMENSION SHATTERED BY VOID!", 1.8)
					elif _has_clear_world_los((f["pos"] as Vector3) + Vector3(0.0, 0.9, 0.0), (o["pos"] as Vector3) + Vector3(0.0, 1.35, 0.0)):
						_apply_damage(o, 60.0, f, false)
						var push: Vector3 = (o["pos"] - f["pos"]).normalized()
						o["vel"] += Vector3(push.x * 22.0, 8.0, push.z * 22.0)
				_ui.set_banner("%s: NULL-VOID PULSE (-60)!" % f["name"], 1.5)
			1: # SWAP (enemy fighters OR Doom's own clones — crosshair priority, fallback to nearest enemy / farthest clone!)
				var swap_o: Dictionary = {}
				var is_clone_swap := false
				if f["is_player"] and _cam != null:
					var cam_o := _cam.global_position
					var cam_fwd := (-_cam.global_transform.basis.z).normalized()
					var best_dot := 0.88
					for c in _clones:
						if c["owner"] != f or float(c["hp"]) <= 0.0 or float(c["life"]) <= 0.0:
							continue
						var to_c: Vector3 = (c["pos"] + Vector3(0.0, 1.35, 0.0)) - cam_o
						var cd := to_c.length()
						if cd < 0.5 or cd > 160.0:
							continue
						var dt_val := (to_c / cd).dot(cam_fwd)
						if dt_val >= best_dot:
							best_dot = dt_val
							swap_o = c
							is_clone_swap = true
					for o in _fighters:
						if not bool(o["alive"]) or o == f or float(o["dim_timer"]) > 0.0:
							continue
						var to_o: Vector3 = (o["pos"] + Vector3(0.0, 1.35, 0.0)) - cam_o
						var od := to_o.length()
						if od < 0.5 or od > 160.0:
							continue
						var do_val := (to_o / od).dot(cam_fwd)
						if do_val >= best_dot:
							best_dot = do_val
							swap_o = o
							is_clone_swap = false
				if swap_o.is_empty():
					swap_o = _grid.find_nearest_enemy_fighter(f["pos"], 160.0, f, false)
					is_clone_swap = false
				if swap_o.is_empty():
					var best_dist := -1.0
					for c in _clones:
						if c["owner"] != f or float(c["hp"]) <= 0.0 or float(c["life"]) <= 0.0:
							continue
						var d := (f["pos"] as Vector3).distance_to(c["pos"])
						if d <= 160.0 and d > best_dist:
							best_dist = d
							swap_o = c
							is_clone_swap = true
				if not swap_o.is_empty():
					cds[1] = 8.0
					var old_p: Vector3 = f["pos"]
					var new_p: Vector3 = swap_o["pos"]
					var safe_new := _find_safe_world_pos(new_p)
					var safe_old := _find_safe_world_pos(old_p)
					f["pos"] = safe_new
					if is_instance_valid(f["root"]):
						var fb := f["root"] as Node3D
						fb.global_position = safe_new
						fb.reset_physics_interpolation()
					swap_o["pos"] = safe_old
					if is_instance_valid(swap_o["root"]):
						var sb := swap_o["root"] as Node3D
						sb.global_position = safe_old
						sb.reset_physics_interpolation()
					if is_clone_swap and float(swap_o.get("emerge_t", 1.0)) < float(swap_o.get("emerge_dur", 1.0)):
						swap_o["emerge_t"] = swap_o["emerge_dur"]
						var cb := swap_o["root"] as CharacterBody3D
						if is_instance_valid(cb):
							cb.scale = Vector3.ONE
							cb.collision_layer = 2
							cb.collision_mask = 9
					if f["rig"] != null: (f["rig"] as CharacterRigController).reset_spring()
					if swap_o.get("rig", null) != null: (swap_o["rig"] as CharacterRigController).reset_spring()
					if not is_clone_swap:
						var lock_y := atan2(-(old_p.x - new_p.x), -(old_p.z - new_p.z))
						f["yaw"] = lock_y
						if f["is_player"]: _cam_yaw = lock_y
					if f["is_player"]:
						_cam_ready = false
						_sfx.dim_swap()
						_ui.set_banner("CLONE PLACE SWAP!" if is_clone_swap else "PLACE SWAP!", 1.2)
					_vfx.burst(old_p + Vector3(0, 1.3, 0), Color(0.15, 0.96, 0.52), true)
					_vfx.play_effekseer("holy", old_p + Vector3(0, 0.5, 0), Vector3.FORWARD, 0.72, Color(0.15, 0.96, 0.52))
					_vfx.burst(new_p + Vector3(0, 1.3, 0), Color(0.15, 0.96, 0.52), true)
					_vfx.play_effekseer("holy", new_p + Vector3(0, 0.5, 0), Vector3.FORWARD, 0.72, Color(0.15, 0.96, 0.52))
			2: # FIREBALL x3 (Spatial-Rift Plasma Volley!)
				cds[2] = 5.0
				var safe_c: Vector3 = f["pos"] + Vector3(0, 1.5, 0)
				var base := _get_aim_dir(f, safe_c)
				for k in [-1, 0, 1]:
					var d := base.rotated(Vector3.UP, k * 0.20)
					_spawn_projectile(safe_c + d * 1.15, d * 56.0, 34.0, 0.65, 6.0, Color(0.3, 1.0, 0.6), f, safe_c, f["root"], "spatial", true, "doom", 0.5)
				_vfx.play_effekseer("spatial_distort", safe_c + base * 1.1, base, 0.72, Color(0.3, 1.0, 0.6))
				_vfx.play_effekseer("fire_burst", safe_c + base * 1.1, base, 0.68, Color(0.3, 1.0, 0.6))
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
					_vfx.play_effekseer("lightning", f["pos"] + Vector3(0, 0.8, 0), Vector3.FORWARD, 0.75, Color(0.15, 0.96, 0.52))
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
					_vfx.play_effekseer("holy", f["pos"] + Vector3(0, 0.8, 0), Vector3.FORWARD, 0.88, Color(0.78, 0.49, 1.0))
					_ui.set_banner("MIRROR DIMENSION — INVISIBLE & IMMUNE!", 1.5)
					if f["is_player"]: _sfx.dim_swap()
			1: # FLY
				cds[1] = 10.0
				f["fly_timer"] = 0.0 if float(f["fly_timer"]) > 0.0 else 7.0
				_vfx.play_effekseer("wind_flight", f["pos"] + Vector3(0, 0.4, 0), Vector3.FORWARD, 0.78, Color(0.78, 0.49, 1.0))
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
					_vfx.play_effekseer("fire_burst", f["pos"] + Vector3(0, 0.6, 0), Vector3.FORWARD, 0.82, Color(0.78, 0.49, 1.0))
					_ui.set_banner("2 STONE GOLEMS SUMMONED!" if g_spawned == 2 else "STONE GOLEM SUMMONED!", 1.5)
					if f["is_player"]:
						_sfx.shield()
						_shake = maxf(_shake, 0.16)
			3: # FIREBALL x5 (Sovereign Lightning Plasma Fan!)
				cds[3] = 5.5
				var safe_c: Vector3 = f["pos"] + Vector3(0, 1.5, 0)
				var base := _get_aim_dir(f, safe_c)
				for k in [-2, -1, 0, 1, 2]:
					var d := base.rotated(Vector3.UP, k * 0.15)
					_spawn_projectile(safe_c + d * 1.15, d * 60.0, 26.0, 0.52, 4.5, Color(0.85, 0.52, 1.0), f, safe_c, f["root"], "lightning", false, "empress", 0.35)
				_vfx.play_effekseer("lightning", safe_c + base * 1.0, base, 0.75, Color(0.85, 0.52, 1.0))
				if f["is_player"]: _sfx.heavy(false)
			4: # PHOENIX SHIELD
				cds[4] = 18.0
				f["shield_timer"] = 6.0
				f["shield"] = f["max_shield"]
				if f["is_player"]: _sfx.shield()
	elif f["id"] == "iron_man":
		match idx:
			0: # ARC UNIBEAM (high-velocity cyan-white mega plasma beam!)
				cds[0] = 9.0
				_trigger_attack_anim(f, "unibeam")
				var safe_c: Vector3 = f["pos"] + Vector3(0, 1.55, 0)
				var base := _get_aim_dir(f, safe_c)
				_spawn_projectile(safe_c + base * 1.25, base * 84.0, 56.0, 0.80, 7.5, Color(0.22, 0.91, 1.0), f, safe_c, f["root"], "plasma_beam", true, "iron_man", 1.0)
				_vfx.beam(safe_c + base * 0.9, base, 28.0, Color(0.22, 0.91, 1.0), 1.35, 0.52)
				_vfx.muzzle_flash(safe_c + base * 1.1, base, Color(0.22, 0.91, 1.0), 1.45)
				_vfx.play_effekseer("unibeam", safe_c + base * 1.0, base, 0.82, Color(0.22, 0.91, 1.0))
				_vfx.play_effekseer("trigger_laser", safe_c + base * 1.2, base, 0.72, Color(0.22, 0.91, 1.0))
				_vfx.shockwave(safe_c, Color(0.22, 0.91, 1.0), 7.5, 0.42)
				if f["is_player"]:
					_sfx.heavy(true)
					_shake = maxf(_shake, 0.38)
				_ui.set_banner("%s: ARC UNIBEAM!" % f["name"], 1.35)
			1: # REPULSOR FLIGHT
				cds[1] = 8.0
				f["fly_timer"] = 0.0 if float(f["fly_timer"]) > 0.0 else 7.5
				_vfx.shockwave(f["pos"] + Vector3(0, 0.35, 0), Color(0.22, 0.91, 1.0), 5.8, 0.38)
				_vfx.play_effekseer("wind_flight", f["pos"] + Vector3(0, 0.4, 0), Vector3.FORWARD, 0.82, Color(0.22, 0.91, 1.0))
				if f["is_player"]: _sfx.dash()
				if float(f["fly_timer"]) > 0.0:
					_ui.set_banner("REPULSOR FLIGHT ACTIVE!", 1.25)
			2: # MICRO-MISSILES x5
				cds[2] = 6.0
				_trigger_attack_anim(f, "multi")
				var safe_c: Vector3 = f["pos"] + Vector3(0, 1.6, 0)
				var base := _get_aim_dir(f, safe_c)
				for k in [-2, -1, 0, 1, 2]:
					var d := base.rotated(Vector3.UP, k * 0.14)
					_spawn_projectile(safe_c + d * 1.15, d * 68.0, 26.0, 0.48, 4.8, Color(1.0, 0.78, 0.24), f, safe_c, f["root"], "plasma_beam", false, "iron_man", 0.35)
				_vfx.muzzle_flash(safe_c + base * 1.0, base, Color(1.0, 0.78, 0.24), 1.15)
				_vfx.play_effekseer("fire_burst", safe_c + base * 0.9, base, 0.68, Color(1.0, 0.78, 0.24))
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
				_vfx.play_effekseer("lightning_ult", f["pos"] + Vector3(0, 0.8, 0), Vector3.FORWARD, 0.82, Color(0.22, 0.91, 1.0))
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
		# Bespoke animated Effekseer signature powers for ALL 6 Hybrid Creatures!
		var h_id: String = f["id"]
		var elem := _get_char_element(h_id)
		var col: Color = f["accent"]
		var safe_c: Vector3 = f["pos"] + Vector3(0, 1.5, 0)
		var base := _get_aim_dir(f, safe_c)
		cds[idx] = float(f["sig_max_cds"][idx])
		if idx == 4:
			if h_id == "magma_titan":
				_trigger_attack_anim(f, "cast")
				_spawn_titan_rock_armor(f)
			else:
				_trigger_attack_anim(f, "cast")
				f["shield_timer"] = 6.0
				f["shield"] = f["max_shield"]
				_vfx.shockwave(f["pos"] + Vector3(0, 0.4, 0), col, 5.5, 0.42)
				if f["is_player"]: _sfx.shield()
		elif h_id == "void_serpent":
			match idx:
				0: # VENOM BEAM
					_trigger_attack_anim(f, "unibeam")
					_spawn_projectile(safe_c + base * 1.2, base * 72.0, 44.0, 0.65, 5.5, col, f, safe_c, f["root"], "lightning", true)
					_vfx.beam(safe_c + base * 0.9, base, 17.0, col, 0.95, 0.42)
					_vfx.play_effekseer("laser_venom", safe_c + base * 1.0, base, 0.72, col)
					if f["is_player"]: _sfx.heavy(true); _ui.set_banner("VENOM BEAM!", 1.1)
				1: # SLITHER LUNGE
					_trigger_attack_anim(f, "pounce")
					f["vel"] = Vector3(base.x * 36.0, 3.0, base.z * 36.0)
					_vfx.play_effekseer("wind_dash", f["pos"] + Vector3(0, 0.9, 0), base, 0.72, col)
					if f["is_player"]: _sfx.dash()
				2: # COIL NOVA
					_trigger_attack_anim(f, "slam")
					_vfx.play_effekseer("ring_big", f["pos"] + Vector3(0, 0.5, 0), Vector3.FORWARD, 0.95, col)
					_vfx.shockwave(f["pos"], col, 10.0, 0.52)
					_arena.apply_radial_devastation(f["pos"], 10.0, 46.0, "lightning", _vfx, null, _fighters)
					for o in _fighters:
						if o["alive"] and o != f and o["pos"].distance_to(f["pos"]) <= 10.0:
							var pd: Vector3 = (o["pos"] - f["pos"]).normalized()
							_apply_damage(o, 36.0, f, false, pd, "lightning", true)
					if f["is_player"]: _sfx.explosion(); _shake = maxf(_shake, 0.30)
				3: # FANG SLASH
					_trigger_attack_anim(f, "slash")
					_vfx.play_effekseer("slash", safe_c + base * 0.8, base, 0.85, col)
					for k in [-1, 0, 1]:
						var d := base.rotated(Vector3.UP, k * 0.18)
						_spawn_projectile(safe_c + d * 1.15, d * 58.0, 26.0, 0.5, 3.5, col, f, safe_c, f["root"], "slash", false)
					if f["is_player"]: _sfx.heavy(false)
		elif h_id == "iron_gorgon":
			match idx:
				0, 3: # SLAM / ROAR AoE
					_trigger_attack_anim(f, "slam" if idx == 0 else "ult")
					_vfx.play_effekseer("lightning_ult" if idx == 0 else "wind_ult", f["pos"] + Vector3(0, 0.5, 0), Vector3.FORWARD, 0.95, col)
					_vfx.shockwave(f["pos"], col, 11.5, 0.55)
					_arena.apply_radial_devastation(f["pos"], 11.5, 56.0 if idx == 0 else 42.0, "lightning", _vfx, null, _fighters)
					for o in _fighters:
						if o["alive"] and o != f and o["pos"].distance_to(f["pos"]) <= 11.5:
							var pd: Vector3 = (o["pos"] - f["pos"]).normalized()
							_apply_damage(o, 44.0 if idx == 0 else 32.0, f, false, pd, "lightning", true)
					if f["is_player"]: _sfx.explosion(); _shake = maxf(_shake, 0.36); _ui.set_banner("BULL SLAM!" if idx == 0 else "IRON ROAR!", 1.2)
				1: # CHARGE
					_trigger_attack_anim(f, "pounce")
					f["vel"] = Vector3(base.x * 38.0, 2.5, base.z * 38.0)
					_vfx.play_effekseer("wind_dash", f["pos"] + Vector3(0, 1.0, 0), base, 0.82, col)
					if f["is_player"]: _sfx.dash()
				2: # CANNON
					_trigger_attack_anim(f, "unibeam")
					_spawn_projectile(safe_c + base * 1.3, base * 68.0, 48.0, 0.78, 7.0, col, f, safe_c, f["root"], "lightning", true)
					_vfx.beam(safe_c + base * 0.9, base, 18.0, col, 1.15, 0.45)
					_vfx.play_effekseer("laser_heavy", safe_c + base * 1.0, base, 0.75, col)
					if f["is_player"]: _sfx.heavy(true); _shake = maxf(_shake, 0.32)
		elif h_id == "astral_stalker":
			match idx:
				0, 1: # BLINK / PHASE
					_trigger_attack_anim(f, "pounce")
					f["vel"] = Vector3(base.x * 42.0, 2.2, base.z * 42.0)
					_vfx.play_effekseer("holy" if idx == 0 else "wind_dash", f["pos"] + Vector3(0, 0.9, 0), base, 0.78, col)
					if f["is_player"]: _sfx.dim_swap()
				2: # SHARDS x5
					_trigger_attack_anim(f, "multi")
					for k in [-2, -1, 0, 1, 2]:
						var d := base.rotated(Vector3.UP, k * 0.14)
						_spawn_projectile(safe_c + d * 1.1, d * 64.0, 22.0, 0.44, 3.2, col, f, safe_c, f["root"], "ice", false)
					_vfx.play_effekseer("ice_shard", safe_c + base * 0.9, base, 0.72, col)
					if f["is_player"]: _sfx.heavy(false)
				3: # ASTRAL SLASH
					_trigger_attack_anim(f, "slash")
					_vfx.play_effekseer("slash", safe_c + base * 0.8, base, 0.95, col)
					_vfx.play_effekseer("hit_heavy", safe_c + base * 1.4, base, 0.75, col)
					for o in _fighters:
						if o["alive"] and o != f and o["pos"].distance_to(f["pos"] + base * 2.2) <= 7.5:
							_apply_damage(o, 42.0, f, false, base, "slash", true)
					if f["is_player"]: _sfx.heavy(true)
		elif h_id == "magma_titan":
			match idx:
				0: # 1. ERUPT — Multiple volcanoes erupt until the floor becomes molten lava (damages enemies, heals Titan)
					_trigger_attack_anim(f, "slam")
					_spawn_titan_eruption(f, col)
					if f["is_player"]:
						_sfx.explosion()
						_shake = maxf(_shake, 0.46)
						_ui.set_banner("VOLCANIC ERUPTION — LAVA FLOOR!", 1.55)
				1: # 2. ASHES — Dark ash cloud where enemies are slowed/blinded & only Titan senses them
					_trigger_attack_anim(f, "cast")
					_spawn_titan_ashes(f, col)
					if f["is_player"]:
						_sfx.explosion()
						_shake = maxf(_shake, 0.22)
						_ui.set_banner("VOLCANIC ASH — ONLY TITAN SENSES FOES!", 1.5)
				2: # 3. METEOR — Guaranteed skyfall meteor locked onto targeted enemy
					_trigger_attack_anim(f, "heavy")
					_spawn_titan_meteor(f, safe_c, base, col)
					if f["is_player"]:
						_sfx.heavy(true)
						_shake = maxf(_shake, 0.30)
						_ui.set_banner("METEOR LOCKED ON TARGET!", 1.35)
				3: # 4. QUAKE — Tears open the floor in a straight line and erupts fire pillars hitting every enemy in line
					_trigger_attack_anim(f, "slam")
					_spawn_titan_quake(f, base, col)
					if f["is_player"]:
						_sfx.explosion()
						_shake = maxf(_shake, 0.42)
						_ui.set_banner("MAGMA FISSURE QUAKE!", 1.35)
		elif h_id == "frost_mantis":
			match idx:
				0: # FROST NOVA
					_trigger_attack_anim(f, "cast")
					_vfx.play_effekseer("ice_ult", f["pos"] + Vector3(0, 0.6, 0), Vector3.FORWARD, 0.92, col)
					_vfx.shockwave(f["pos"], col, 10.5, 0.52)
					_arena.apply_radial_devastation(f["pos"], 10.5, 52.0, "ice", _vfx, null, _fighters)
					for o in _fighters:
						if o["alive"] and o != f and o["pos"].distance_to(f["pos"]) <= 10.5:
							var pd: Vector3 = (o["pos"] - f["pos"]).normalized()
							_apply_damage(o, 38.0, f, false, pd, "ice", true)
					if f["is_player"]: _sfx.explosion()
				1: # GLIDE
					_trigger_attack_anim(f, "cast")
					f["fly_timer"] = 0.0 if float(f["fly_timer"]) > 0.0 else 5.5
					_vfx.play_effekseer("wind_flight", f["pos"] + Vector3(0, 0.5, 0), Vector3.FORWARD, 0.8, col)
					if f["is_player"]: _sfx.dash()
				2: # SCYTHE SLASH
					_trigger_attack_anim(f, "slash")
					_vfx.play_effekseer("slash", safe_c + base * 0.8, base, 0.98, col)
					_vfx.play_effekseer("ice", safe_c + base * 1.1, base, 0.65, col)
					for o in _fighters:
						if o["alive"] and o != f and o["pos"].distance_to(f["pos"] + base * 2.2) <= 7.8:
							_apply_damage(o, 40.0, f, false, base, "slash", true)
					if f["is_player"]: _sfx.heavy(false)
				3: # SHARD x5
					_trigger_attack_anim(f, "multi")
					for k in [-2, -1, 0, 1, 2]:
						var d := base.rotated(Vector3.UP, k * 0.14)
						_spawn_projectile(safe_c + d * 1.1, d * 64.0, 24.0, 0.44, 3.2, col, f, safe_c, f["root"], "ice", false)
					_vfx.play_effekseer("ice_shard", safe_c + base * 0.9, base, 0.72, col)
					if f["is_player"]: _sfx.heavy(false)
		else: # rune_chimera
			match idx:
				0: # FLARE
					_trigger_attack_anim(f, "cast")
					_vfx.play_effekseer("fire_burst", f["pos"] + Vector3(0, 1.0, 0), Vector3.FORWARD, 0.82, col)
					_vfx.play_effekseer("holy", f["pos"] + Vector3(0, 0.8, 0), Vector3.FORWARD, 0.75, col)
					_vfx.shockwave(f["pos"], col, 9.5, 0.48)
					_arena.apply_radial_devastation(f["pos"], 9.5, 48.0, "fire", _vfx, null, _fighters)
					for o in _fighters:
						if o["alive"] and o != f and o["pos"].distance_to(f["pos"]) <= 9.5:
							var pd: Vector3 = (o["pos"] - f["pos"]).normalized()
							_apply_damage(o, 36.0, f, false, pd, "fire", true)
					if f["is_player"]: _sfx.explosion()
				1: # POUNCE
					_trigger_attack_anim(f, "pounce")
					f["vel"] = Vector3(base.x * 36.0, 6.5, base.z * 36.0)
					_vfx.play_effekseer("wind_dash", f["pos"] + Vector3(0, 0.8, 0), base, 0.8, col)
					if f["is_player"]: _sfx.dash()
				2: # SCORPION STING
					_trigger_attack_anim(f, "unibeam")
					_spawn_projectile(safe_c + base * 1.2, base * 74.0, 46.0, 0.65, 6.0, col, f, safe_c, f["root"], "fire", true)
					_vfx.beam(safe_c + base * 0.9, base, 18.0, col, 1.0, 0.44)
					_vfx.play_effekseer("laser_venom", safe_c + base * 1.0, base, 0.75, col)
					if f["is_player"]: _sfx.heavy(true)
				3: # RUNE BURST
					_trigger_attack_anim(f, "ult")
					_vfx.play_effekseer("ring_big", f["pos"] + Vector3(0, 0.5, 0), Vector3.FORWARD, 0.95, col)
					_vfx.play_effekseer("fire_ult", f["pos"] + Vector3(0, 0.6, 0), Vector3.FORWARD, 0.85, col)
					_vfx.shockwave(f["pos"], col, 11.0, 0.55)
					_arena.apply_radial_devastation(f["pos"], 11.0, 56.0, "fire", _vfx, null, _fighters)
					for o in _fighters:
						if o["alive"] and o != f and o["pos"].distance_to(f["pos"]) <= 11.0:
							var pd: Vector3 = (o["pos"] - f["pos"]).normalized()
							_apply_damage(o, 42.0, f, false, pd, "fire", true)
					if f["is_player"]: _sfx.explosion(); _shake = maxf(_shake, 0.34)

func _spawn_void(owner: Dictionary, pos: Vector3, radius: float, life: float) -> void:
	var slot: Dictionary = _pool.acquire_void(pos, radius)
	_voids.append({"_pool_slot": slot, "root": slot["root"], "mat": slot["mat"], "owner": owner, "pos": pos, "radius": radius, "life": life})

func _is_protected_by_void(f: Dictionary) -> bool:
	for v in _voids:
		if v["owner"] == f and Vector2(f["pos"].x - v["pos"].x, f["pos"].z - v["pos"].z).length() <= float(v["radius"]):
			return true
	return false

func _inside_enemy_void(f: Dictionary) -> bool:
	for v in _voids:
		if v["owner"] != f and Vector2(f["pos"].x - v["pos"].x, f["pos"].z - v["pos"].z).length() <= float(v["radius"]):
			return true
	return false

func _spawn_doom_clone(owner: Dictionary, flank_side := 1.0) -> void:
	var yaw: float = owner["yaw"]
	var right_vec := Vector3(cos(yaw), 0.0, -sin(yaw))
	var fwd_vec := Vector3(-sin(yaw), 0.0, -cos(yaw))
	var start_pos: Vector3 = owner["pos"] + Vector3(0.0, 0.35, 0.0) # starts inside Doom's armor core!
	var target_pos: Vector3 = _find_safe_world_pos(owner["pos"] + right_vec * (flank_side * 3.6) + fwd_vec * 0.9, 0.58, 2.1)
	target_pos.y = maxf(owner["pos"].y + 0.05, _arena.get_ground_height(target_pos.x, target_pos.z) + 0.05)

	var slot: Dictionary = _pool.acquire_clone(start_pos, yaw, 0.12)
	_clones.append({
		"_pool_slot": slot,
		"kind": "doom_clone",
		"root": slot["body"],
		"model": slot["model"],
		"anim": slot["anim"],
		"rig": slot["rig"],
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
		"atk_kind": "",
		"atk_t": 0.0,
		"atk_dur": 0.30,
		"atk_side": 1.0,
		"strafe": flank_side,
		"ai_timer": randf_range(0.9, 2.0),
		"accent": Color(0.15, 0.96, 0.52)
	})

func _spawn_stone_golem(owner: Dictionary, flank_side := 1.0) -> void:
	var yaw: float = owner["yaw"]
	var right_vec := Vector3(cos(yaw), 0.0, -sin(yaw))
	var fwd_vec := Vector3(-sin(yaw), 0.0, -cos(yaw))
	var start_pos: Vector3 = owner["pos"] + right_vec * (flank_side * 1.1) + Vector3(0.0, -0.35, 0.0)
	var target_pos: Vector3 = _find_safe_world_pos(owner["pos"] + right_vec * (flank_side * 3.9) + fwd_vec * 1.1, 0.65, 2.2)
	target_pos.y = maxf(owner["pos"].y + 0.05, _arena.get_ground_height(target_pos.x, target_pos.z) + 0.05)

	var slot: Dictionary = _pool.acquire_golem(start_pos, yaw, 0.14)
	_golems.append({
		"_pool_slot": slot,
		"kind": "golem",
		"root": slot["body"],
		"model": slot["model"],
		"base_y": slot["base_y"],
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
		"atk_kind": "",
		"atk_t": 0.0,
		"atk_dur": 0.30,
		"atk_side": 1.0,
		"strafe": flank_side,
		"ai_timer": randf_range(1.0, 2.2),
		"accent": Color(0.78, 0.49, 1.0)
	})

func _update_voids(dt: float) -> void:
	for i in range(_voids.size() - 1, -1, -1):
		var v: Dictionary = _voids[i]
		v["life"] = float(v["life"]) - dt
		if float(v["life"]) <= 0.0:
			_pool.release_void(v)
			_voids.remove_at(i)
		else:
			(v["mat"] as ShaderMaterial).set_shader_parameter("fade", clampf(float(v["life"]), 0.0, 1.0))
			var o: Dictionary = v["owner"]
			var v_pos: Vector3 = v["pos"]
			var v_rad := float(v["radius"])
			if o["alive"] and Vector2(o["pos"].x - v_pos.x, o["pos"].z - v_pos.z).length() <= v_rad:
				o["hp"] = minf(o["max_hp"], float(o["hp"]) + 12.0 * dt)
			# Gently repel non-owner fighters trying to enter the active Null-Void Sanctuary
			for f in _fighters:
				if not bool(f["alive"]) or f == o:
					continue
				var dx := float(f["pos"].x) - v_pos.x
				var dz := float(f["pos"].z) - v_pos.z
				var d2 := dx * dx + dz * dz
				if d2 < v_rad * v_rad:
					var d := sqrt(d2)
					var nx := dx / d if d > 0.01 else 1.0
					var nz := dz / d if d > 0.01 else 0.0
					var fv: Vector3 = f["vel"]
					fv.x = nx * 18.0
					fv.z = nz * 18.0
					f["vel"] = fv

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
				_pool.release_minion(u)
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
					ub.collision_mask = 9
					_vfx.shockwave(cur_p, u["accent"], 3.0, 0.36)
					_vfx.footstep_dust(cur_p)
					if u["rig"] != null: (u["rig"] as CharacterRigController).reset_spring()
				continue

			# Find nearest visible living enemy via SpatialGrid neighbor rings + 3×3 neighbor separation!
			var target: Dictionary = _grid.find_nearest_enemy_fighter(u["pos"], 56.0, u["owner"], false)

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
					var out_s := _selected_mode != "practice" and _arena.is_outside_storm(u["pos"])
					desired = _flow.compute_agent_move(u["pos"], target["pos"], out_s, 8.5, 16.0, float(u["strafe"]))
					var m_sep: Vector3 = _grid.compute_neighbor_separation(u["pos"], ub, 2.2)
					if m_sep.length_squared() > 0.001:
						desired = (desired + m_sep * 0.65).normalized()
					var face_d := desired if (not _flow.has_grid_los(u["pos"], target["pos"]) and desired.length_squared() > 0.01) else dir
					u["yaw"] = lerp_angle(float(u["yaw"]), atan2(-face_d.x, -face_d.z), minf(1.0, dt * 8.5))
					look_pos = target["pos"] + Vector3(0.0, 1.9, 0.0)
					has_t = true

				# Active shooting with layered upper-body / procedural lunge attack animation!
				if float(u["cd"]) <= 0.0 and dist < 48.0 and _drop_timer <= 0.0 and not _is_protected_by_void(target) and _flow.has_grid_los(u["pos"], target["pos"]):
					u["cd"] = 0.68 if is_clone else 1.15
					_trigger_attack_anim(u, "primary")
					var safe_u: Vector3 = (u["pos"] as Vector3) + Vector3(0, 1.45, 0)
					var aim: Vector3 = ((target["pos"] as Vector3) + Vector3(0, 1.45, 0) - safe_u).normalized()
					var muz := safe_u + aim * 1.18
					if u["rig"] != null:
						muz = (u["rig"] as CharacterRigController).get_cast_hand_world(safe_u) + aim * 0.48
					_spawn_projectile(muz, aim * (64.0 if is_clone else 54.0), 15.0 if is_clone else 14.0, 0.40, 0.0, u["accent"], u["owner"], safe_u, ub, "spatial" if is_clone else "magma", false, "doom" if is_clone else "magma_titan", 0.0)
			else:
				# Orbit/escort owner around WFC obstacles using the Shared Flow Field!
				var to_o: Vector3 = u["owner"]["pos"] - u["pos"]
				to_o.y = 0.0
				if to_o.length() > 7.0:
					desired = _flow.compute_agent_move(u["pos"], u["owner"]["pos"], false, 4.5, 7.0, float(u["strafe"]))
					if desired.length_squared() > 0.01:
						u["yaw"] = lerp_angle(float(u["yaw"]), atan2(-desired.x, -desired.z), minf(1.0, dt * 6.5))

			uv.x = lerpf(uv.x, desired.x * move_spd, minf(1.0, dt * 8.5))
			uv.z = lerpf(uv.z, desired.z * move_spd, minf(1.0, dt * 8.5))
			uv.y = uv.y - grav * dt if not ub.is_on_floor() else -0.25
			u["vel"] = _move_character_ccd(ub, uv, dt)
			u["pos"] = ub.global_position
			ub.rotation.y = float(u["yaw"])
			if not bool(u.get("in_frustum", true)):
				continue

			var hspd := Vector2(u["vel"].x, u["vel"].z).length()
			var clone_vat := false
			if u["anim"] != null:
				var ua: AnimationPlayer = u["anim"]
				var clip := "Idle"
				var spd_sc := 1.0
				if not ub.is_on_floor() and ua.has_animation("Jump"): clip = "Jump"
				elif hspd >= 6.8 and ua.has_animation("Run"): clip = "Run"; spd_sc = clampf(hspd / 10.5, 0.85, 1.35)
				elif hspd >= 0.8 and ua.has_animation("Walk"): clip = "Walk"; spd_sc = clampf(hspd / 5.0, 0.78, 1.3)
				var u_rig: CharacterRigController = u["rig"]
				var u_busy := (u_rig != null) and (u_rig._atk_kind != "" or u_rig._react_kind != "")
				clone_vat = bool(_lod.set_unit_vat_run(u, clip == "Run" and not u_busy, spd_sc))
				if not clone_vat:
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

			if u["rig"] != null and not clone_vat:
				(u["rig"] as CharacterRigController).update_physics(dt, look_pos, has_t, ub.is_on_floor(), false, hspd)

func _spawn_projectile(pos: Vector3, vel: Vector3, dmg: float, radius: float, splash: float, col: Color, owner: Dictionary, safe_origin := Vector3.INF, shooter_body: CollisionObject3D = null, element := "plasma", is_heavy := false, char_id := "", charge_level := 0.0) -> void:
	var idx := _proj_cursor
	_proj_cursor = (_proj_cursor + 1) % MAX_PROJECTILES
	var p: Dictionary = _proj_data[idx]
	var cid := char_id if char_id != "" else (String(owner.get("id", "doom")) if (owner != null and owner is Dictionary) else "doom")
	var prof := VFXManager.get_plasma_profile(cid)
	var core_c: Color = prof["core_color"]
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
	p["char_id"] = cid
	p["color"] = col
	p["hdr_color"] = Color(col.r * 1.65, col.g * 1.65, col.b * 1.65, 0.78)
	p["core_hdr"] = Color(core_c.r * 1.9, core_c.g * 1.9, core_c.b * 1.9, 0.98)
	p["bolt_scale"] = prof["bolt_scale"]
	p["ring_scale"] = float(prof["ring_scale"])
	p["element"] = String(prof["archetype"]) if element == "plasma" else element
	p["heavy"] = is_heavy or splash > 0.0
	p["charge"] = charge_level
	p["spin"] = randf() * TAU
	p["trail_accum"] = 0.0
	p["trail_step"] = 0

# Continuous Collision Detection (CCD) Character Substepper:
# Splits high-velocity movement (Dashes, Void Knockbacks, Sky-Drops, FPS spikes) into <= 0.34m
# continuous capsule sweeps so characters can NEVER tunnel through walls, pillars, or floors!
func _move_character_ccd(body: CharacterBody3D, vel: Vector3, dt: float) -> Vector3:
	var step_dist := (vel * dt).length()
	var substeps := clampi(int(ceil(step_dist / 0.34)), 1, 6)
	var out_v := vel
	if substeps <= 1:
		body.velocity = vel
		body.move_and_slide()
		out_v = body.velocity
	else:
		var cur_v := vel
		var inv_sub := 1.0 / float(substeps)
		var max_h := maxf(Vector2(vel.x, vel.z).length(), 0.01)
		for _s in range(substeps):
			body.velocity = cur_v * inv_sub
			body.move_and_slide()
			cur_v = body.velocity * float(substeps)
			var ch := Vector2(cur_v.x, cur_v.z).length()
			if ch > max_h:
				var hs := max_h / ch
				cur_v.x *= hs
				cur_v.z *= hs
			if body.is_on_floor():
				cur_v.y = clampf(cur_v.y, minf(vel.y, -2.0), maxf(vel.y, 2.0))
		out_v = cur_v
	# Physically shove dynamic Jolt RigidBody3D Citadel crates & monolith blocks on contact!
	var sc_n := body.get_slide_collision_count()
	if sc_n > 0:
		var push_spd := Vector2(vel.x, vel.z).length()
		if push_spd > 1.5:
			for ci in range(sc_n):
				var kc := body.get_slide_collision(ci)
				var col_o := kc.get_collider()
				if col_o is RigidBody3D:
					(col_o as RigidBody3D).apply_central_impulse(-kc.get_normal() * clampf(push_spd * 5.5, 18.0, 220.0))
	# Automatic AAA step-up solver for curbs, plinth edges, rubble, and rock lips up to 0.46m
	if body.is_on_floor() and body.is_on_wall() and Vector2(vel.x, vel.z).length() > 1.0:
		if _try_step_up(body, Vector3(vel.x, 0.0, vel.z), dt):
			out_v.x = vel.x
			out_v.z = vel.z
	return out_v

func _try_step_up(body: CharacterBody3D, horiz_vel: Vector3, dt: float) -> bool:
	const STEP_H := 0.46
	var up_vec := Vector3(0.0, STEP_H, 0.0)
	if body.test_move(body.global_transform, up_vec):
		return false
	var h_len := horiz_vel.length()
	if h_len < 0.05:
		return false
	var fwd_motion := (horiz_vel / h_len) * clampf(h_len * dt + 0.18, 0.18, 0.42)
	var raised_xf := body.global_transform.translated(up_vec)
	if body.test_move(raised_xf, fwd_motion):
		return false
	var down_col := KinematicCollision3D.new()
	if body.test_move(raised_xf.translated(fwd_motion), Vector3(0.0, -(STEP_H + 0.08), 0.0), down_col):
		if down_col.get_normal().y >= 0.65:
			body.global_position += up_vec + fwd_motion + down_col.get_travel()
			return true
	return false

func _resolve_soft_character_separation(_dt: float) -> void:
	var units: Array[Dictionary] = []
	for f in _fighters:
		if bool(f["alive"]) and is_instance_valid(f["root"]):
			var hs := float((f["cfg"] as Dictionary).get("height_scale", 1.0))
			units.append({"dict": f, "body": f["root"], "radius": 0.62 * hs})
	for pool in [_clones, _golems]:
		for u in pool:
			if float(u["hp"]) > 0.0 and float(u["life"]) > 0.0 and is_instance_valid(u["root"]):
				if float(u.get("emerge_t", 1.0)) >= float(u.get("emerge_dur", 1.0)):
					units.append({"dict": u, "body": u["root"], "radius": 0.56})
	var n := units.size()
	for i in range(n):
		var ua: Dictionary = units[i]
		var ba: CharacterBody3D = ua["body"]
		var pa := ba.global_position
		var ra := float(ua["radius"])
		for j in range(i + 1, n):
			var ub: Dictionary = units[j]
			var bb: CharacterBody3D = ub["body"]
			var pb := bb.global_position
			if absf(pa.y - pb.y) >= 2.2:
				continue
			var dx := pb.x - pa.x
			var dz := pb.z - pa.z
			var r_sum := ra + float(ub["radius"])
			var d2 := dx * dx + dz * dz
			if d2 >= r_sum * r_sum:
				continue
			var d := sqrt(d2)
			var nx := dx / d if d > 0.001 else 1.0
			var nz := dz / d if d > 0.001 else 0.0
			var push_mag := minf((r_sum - d) * 0.5, 0.35)
			var push := Vector3(nx * push_mag, 0.0, nz * push_mag)
			ba.move_and_collide(-push, false, 0.025, true)
			bb.move_and_collide(push, false, 0.025, true)
			pa = ba.global_position
			(ua["dict"] as Dictionary)["pos"] = pa
			(ub["dict"] as Dictionary)["pos"] = bb.global_position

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

func _build_owner_excludes(owner_d: Dictionary) -> Array[RID]:
	var ex: Array[RID] = []
	if owner_d.has("root") and is_instance_valid(owner_d["root"]):
		ex.append((owner_d["root"] as CollisionObject3D).get_rid())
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
	var space := get_world_3d().direct_space_state
	var vis_proj := 0
	for i in range(MAX_PROJECTILES):
		var p: Dictionary = _proj_data[i]
		if not p["active"]: continue
		p["life"] = float(p["life"]) - dt
		p["spin"] = float(p["spin"]) + dt * (20.0 if bool(p["heavy"]) else 14.0)
		var prev_pos: Vector3 = p["pos"]
		var sweep_start: Vector3 = p["safe_origin"] if bool(p["first_tick"]) else prev_pos
		p["first_tick"] = false

		var vel_v: Vector3 = p["vel"]
		var spd := vel_v.length()
		var p_dir := (vel_v / maxf(0.01, spd))

		# Gentle soft-homing on player primary plasma bolts so fast strafing enemies stay rewarding to hit!
		var owner_d = p["owner"]
		if owner_d != null and owner_d is Dictionary and bool(owner_d.get("is_player", false)) and float(p["splash"]) <= 0.01:
			var near_e: Dictionary = _grid.find_nearest_enemy_fighter(prev_pos, 26.0, owner_d, false)
			if not near_e.is_empty():
				var to_e: Vector3 = (near_e["pos"] + Vector3(0.0, 1.38, 0.0)) - prev_pos
				var de := to_e.length()
				if de > 0.25:
					var te := to_e / de
					if te.dot(p_dir) > 0.78:
						p_dir = p_dir.lerp(te, minf(1.0, dt * 6.5)).normalized()
						vel_v = p_dir * spd
						p["vel"] = vel_v

		var next_pos: Vector3 = prev_pos + vel_v * dt
		var hit := float(p["life"]) <= 0.0
		var hit_pos := next_pos
		var hit_col: Object = null
		var cid := String(p.get("char_id", "doom"))
		var prof := VFXManager.get_plasma_profile(cid)
		var p_elem := String(p.get("element", "spatial"))
		var p_hvy := bool(p.get("heavy", false))
		var p_chg := float(p.get("charge", 0.0))

		if not hit and not _voids.is_empty():
			for v in _voids:
				var v_owner = v["owner"]
				if owner_d == v_owner:
					continue
				var v_pos: Vector3 = v["pos"]
				var v_rad := float(v["radius"])
				if next_pos.y <= v_pos.y + v_rad and Vector2(next_pos.x - v_pos.x, next_pos.z - v_pos.z).length() <= v_rad:
					if bool(_frustum.is_sphere_visible(next_pos, 1.8)):
						_vfx.play_hit_reaction_fx(p_elem, next_pos, -p_dir, Color(0.15, 0.96, 0.52), false, true)
						_vfx.burst(next_pos, Color(0.15, 0.96, 0.52), false)
					p["active"] = false
					hit = true
					break
			if not p["active"]:
				continue

		if not hit and space != null:
			var excludes := _build_projectile_excludes(p)
			var res := _sweep_projectile_ccd(space, sweep_start, next_pos, float(p["radius"]), excludes)
			if not res.is_empty():
				hit = true
				hit_pos = res["position"]
				hit_col = res["collider"]
				var hit_entry: Dictionary = _grid.resolve_collider(hit_col)
				if not hit_entry.is_empty():
					var hu: Dictionary = hit_entry["unit"]
					if bool(hit_entry["is_fighter"]):
						if hu["alive"] and hu != p["owner"] and float(hu["dim_timer"]) <= 0.0:
							_apply_damage(hu, float(p["dmg"]), p["owner"], false, p_dir, p_elem, p_hvy)
							# STAGE 4: AFFECT — Apply character-specific plasma elemental status!
							_apply_plasma_affect(hu, prof, p["owner"], hit_pos)
					else:
						if hu["owner"] != p["owner"]:
							hu["hp"] = float(hu["hp"]) - float(p["dmg"])
		p["pos"] = hit_pos
		if hit:
			var sp: float = p["splash"]
			# Jolt Destructible & Elemental Arena Impact (cracks/melts/freezes/electrifies walls, props & floor!)
			if hit_col != null or sp > 0.0:
				_arena.apply_attack_impact(hit_col, hit_pos, p_dir, float(p["dmg"]), sp, p_elem, p_hvy, _vfx, _sfx, _fighters)
			var fx_vis := bool(_frustum.is_sphere_visible(hit_pos, maxf(2.6, sp + 1.8)))
			if sp > 0.0:
				_sfx.explosion()
				_grid.query_fighters_in_radius(hit_pos, sp, p["owner"], false, _nearby_buf)
				for f in _nearby_buf:
					if not _has_clear_world_los(hit_pos + Vector3(0.0, 0.9, 0.0), (f["pos"] as Vector3) + Vector3(0.0, 1.35, 0.0)):
						continue
					var push: Vector3 = (f["pos"] - hit_pos).normalized()
					_apply_damage(f, float(p["dmg"]) * 0.5, p["owner"], false, push, p_elem, true)
					_apply_plasma_affect(f, prof, p["owner"], hit_pos)
					if p_elem == "spatial":
						# Doom's Spatial Rift Blast implodes victims INWARD toward the singularity!
						f["vel"] -= Vector3(push.x * 13.0, -4.0, push.z * 13.0)
					else:
						f["vel"] += Vector3(push.x * 14.0, 5.5, push.z * 14.0)
			# STAGE 5: BLAST — 3D Expanding Plasma Detonation Dome + Dual Shockwaves + Effekseer Explosion!
			if fx_vis:
				_vfx.play_plasma_blast(hit_pos, p_dir, prof, sp, p_hvy, p_chg)
			else:
				_frustum.culled_vfx += 1
			p["active"] = false
		else:
			var rad: float = p["radius"]
			if bool(_frustum.is_sphere_visible(hit_pos, rad + 1.2, true)):
				# STAGE 3: TRAIL — Spawn 3D tapered plasma wake segments + throttled Effekseer trail!
				p["trail_accum"] = float(p["trail_accum"]) + dt
				var t_iv := 0.022 if p_hvy else 0.032
				if float(p["trail_accum"]) >= t_iv:
					p["trail_accum"] = 0.0
					var t_step := int(p["trail_step"]) + 1
					p["trail_step"] = t_step
					var want_efk := (t_step % (3 if p_hvy else 5)) == 0
					_vfx.spawn_plasma_trail(hit_pos, p_dir, rad, prof, want_efk)

				# Orient 3-Layer 3D Plasma Bolt Model along flight vector p_dir!
				var up := Vector3.UP if absf(p_dir.dot(Vector3.UP)) < 0.96 else Vector3.RIGHT
				var look_b := Basis.looking_at(p_dir, up)
				var sc_mul := rad / 0.42
				var b_sc: Vector3 = p["bolt_scale"]

				# Layer 1: Capsule (+Y aligned along -Z forward via X +90° rotation)
				var core_b := (look_b * Basis(Vector3.RIGHT, PI * 0.5)).scaled_local(Vector3(b_sc.x * sc_mul, b_sc.z * sc_mul * 0.85, b_sc.y * sc_mul))
				_proj_mm.set_instance_transform(vis_proj, Transform3D(core_b, hit_pos))
				_proj_mm.set_instance_color(vis_proj, p["core_hdr"])

				# Gyroscopic Spinning Energy Ring
				var sp_a := float(p["spin"])
				var r_sc := float(p["ring_scale"]) * sc_mul
				var ring_b := (look_b * Basis(Vector3.FORWARD, sp_a) * Basis(Vector3.RIGHT, PI * 0.5 + sin(sp_a * 0.7) * 0.45)).scaled_local(Vector3.ONE * r_sc)
				_proj_ring_mm.set_instance_transform(vis_proj, Transform3D(ring_b, hit_pos))
				_proj_ring_mm.set_instance_color(vis_proj, p["hdr_color"])

				vis_proj += 1
				_frustum.visible_projectiles += 1
			else:
				_frustum.culled_projectiles += 1
	_proj_mm.visible_instance_count = vis_proj
	_proj_ring_mm.visible_instance_count = vis_proj

# ---------- Stage 4: Character-Diverse Plasma Elemental AFFECTS ----------

func _get_affect_speed_mult(f: Dictionary) -> float:
	if float(f.get("affect_timer", 0.0)) <= 0.0:
		return 1.0
	match String(f.get("affect_type", "")):
		"cryo": return 0.66
		"siege": return 0.72
		"lightning": return 0.78
		"spatial": return 0.84
		_: return 1.0

func _apply_plasma_affect(victim: Dictionary, prof: Dictionary, attacker, impact_pos: Vector3) -> void:
	if not victim["alive"] or float(victim["dim_timer"]) > 0.0 or float(victim["inf_shield_timer"]) > 0.0 or _is_protected_by_void(victim):
		return
	var dur := float(prof.get("affect_dur", 2.0))
	var atype := String(prof.get("archetype", "spatial"))
	victim["affect_type"] = atype
	victim["affect_char_id"] = _find_profile_char_id(atype)
	victim["affect_timer"] = dur
	victim["affect_max"] = dur
	victim["affect_tick"] = 0.0
	victim["affect_attacker"] = attacker
	victim["affect_origin"] = impact_pos

	# Empress Reign Lightning Plasma instant Chain-Arc jump to a nearby enemy within 6.2m!
	if atype == "lightning" and attacker is Dictionary:
		var chain_o: Dictionary = _grid.find_nearest_enemy_fighter(victim["pos"], 6.2, attacker, false)
		if not chain_o.is_empty() and chain_o != victim:
			var p0: Vector3 = victim["pos"] + Vector3(0, 1.35, 0)
			var p1: Vector3 = chain_o["pos"] + Vector3(0, 1.35, 0)
			var cd := (p1 - p0)
			if cd.length() > 0.2:
				_vfx.beam(p0, cd.normalized(), cd.length(), prof["color"], 0.36, 0.20)
				_vfx.play_effekseer("lightning_light", p1, cd.normalized(), 0.45, prof["color"])
				_apply_damage(chain_o, 7.5, attacker, false, cd.normalized(), "lightning", false)

func _find_profile_char_id(atype: String) -> String:
	for k in VFXManager.PLASMA_PROFILES.keys():
		if String(VFXManager.PLASMA_PROFILES[k]["archetype"]) == atype:
			return String(k)
	return "doom"

func _update_fighter_affect(f: Dictionary, dt: float) -> void:
	var rem := float(f.get("affect_timer", 0.0))
	if rem <= 0.0:
		return
	var f_key := (f["root"] as Object).get_instance_id()
	if not f["alive"] or float(f["dim_timer"]) > 0.0 or _is_protected_by_void(f):
		f["affect_timer"] = 0.0
		_vfx.stop_plasma_affect(f_key)
		return

	rem = maxf(0.0, rem - dt)
	f["affect_timer"] = rem
	var atype := String(f.get("affect_type", ""))
	var prof := VFXManager.get_plasma_profile(String(f.get("affect_char_id", "doom")))

	# Continuous Spatial Gravity Warp pull (Doctor Doom)
	if atype == "spatial":
		var pull_v: Vector3 = (f["affect_origin"] as Vector3) - (f["pos"] as Vector3)
		pull_v.y = 0.0
		var pd := pull_v.length()
		if pd > 0.35 and pd < 8.5:
			f["vel"] = (f["vel"] as Vector3) + (pull_v / pd) * (9.5 * dt)
		if float(f["shield"]) > 0.0:
			f["shield"] = maxf(0.0, float(f["shield"]) - 4.5 * dt)

	f["affect_tick"] = float(f.get("affect_tick", 0.0)) + dt
	var emit_tick := false
	if float(f["affect_tick"]) >= 0.48:
		f["affect_tick"] = 0.0
		emit_tick = true
		var atk = f.get("affect_attacker", null)
		match atype:
			"plasma_beam": _apply_damage(f, 3.6, atk, true, Vector3.ZERO, atype, false)
			"venom":       _apply_damage(f, 3.4, atk, true, Vector3.ZERO, atype, false)
			"magma":       _apply_damage(f, 4.0, atk, true, Vector3.ZERO, atype, false)
			"lightning":   _apply_damage(f, 2.8, atk, true, Vector3.ZERO, atype, false)

	var ratio := clampf(rem / maxf(0.1, float(f.get("affect_max", 2.0))), 0.0, 1.0)
	if bool(f.get("in_frustum", true)):
		_vfx.update_plasma_affect(f_key, f["pos"], prof, ratio, dt, emit_tick)

	if rem <= 0.0:
		# Rune Chimera Eldritch Hex delayed soulflare pop!
		if atype == "rune":
			var atk_r = f.get("affect_attacker", null)
			_vfx.play_effekseer("fire_burst", f["pos"] + Vector3(0, 1.2, 0), Vector3.UP, 0.58, prof["color"])
			_apply_damage(f, 9.5, atk_r, false, Vector3.UP, "rune", false)
		f["affect_type"] = ""
		_vfx.stop_plasma_affect(f_key)

func _apply_damage(victim: Dictionary, amount: float, attacker, from_storm: bool, hit_dir := Vector3.ZERO, element := "plasma", is_heavy := false) -> void:
	if not victim["alive"] or float(victim["dim_timer"]) > 0.0: return
	# Doctor Doom's Null-Void Sanctuary: NO ONE can attack or harm him inside!
	if _is_protected_by_void(victim):
		if not from_storm:
			var block_pos: Vector3 = victim["pos"] + Vector3(0, 1.35, 0)
			_vfx.play_hit_reaction_fx(element, block_pos, hit_dir, Color(0.15, 0.96, 0.52), false, true)
			if attacker != null and attacker is Dictionary and bool(attacker.get("is_player", false)):
				var vp: Vector3 = victim["pos"] + Vector3(0, 2.6, 0)
				if not _cam.is_position_behind(vp) and bool(_frustum.is_sphere_visible(vp, 1.5)):
					_ui.spawn_damage_number(_cam.unproject_position(vp), "VOID", Color(0.15, 0.96, 0.52), false)
		return
	# Astral Stalker Phase-Rift Affect vulnerability (+22% incoming hit damage!)
	if not from_storm and float(victim.get("affect_timer", 0.0)) > 0.0 and String(victim.get("affect_type", "")) == "phase":
		amount *= 1.22
	# Magma Titan Black Rock Armor damage reduction (45% incoming hit reduction!)
	if not from_storm and float(victim.get("rock_armor_timer", 0.0)) > 0.0:
		amount *= 0.55
	var atk_col: Color = attacker["accent"] if (attacker != null and attacker is Dictionary and attacker.has("accent")) else Color(1.0, 0.85, 0.4)
	var impact_pos: Vector3 = victim["pos"] + Vector3(0, 1.35, 0)
	if float(victim["inf_shield_timer"]) > 0.0 and not from_storm:
		victim["shield"] = victim["max_shield"]
		_trigger_hit_reaction(victim, "hit_block", hit_dir)
		_vfx.play_hit_reaction_fx(element, impact_pos, hit_dir, victim["accent"], false, true)
		return
	var rem := amount
	var hit_shield := false
	if float(victim["shield"]) > 0.0 and not from_storm:
		hit_shield = true
		var ab := minf(float(victim["shield"]), rem)
		victim["shield"] = float(victim["shield"]) - ab
		rem -= ab
	victim["hp"] = maxf(0.0, float(victim["hp"]) - rem)

	if not from_storm:
		var heavy_hit := is_heavy or amount >= 28.0
		var blocked := hit_shield and rem <= 0.01
		var r_kind := "hit_block" if blocked else ("hit_heavy" if heavy_hit else "hit_light")
		_trigger_hit_reaction(victim, r_kind, hit_dir)
		_vfx.play_hit_reaction_fx(element, impact_pos, hit_dir, victim["accent"] if blocked else atk_col, heavy_hit, blocked)
		if hit_dir.length_squared() > 0.01 and not blocked:
			var push := Vector3(hit_dir.x, 0.0, hit_dir.z).normalized()
			victim["vel"] += push * (11.0 if heavy_hit else 3.5) + Vector3(0, 3.2 if heavy_hit else 0.0, 0)

	if victim["is_player"] and not from_storm:
		_ui.flash_damage(0.32)
		_shake = maxf(_shake, 0.14)
	elif attacker != null and attacker["is_player"]:
		_dmg_dealt += amount
		_ui.flash_hit(amount >= 32.0)
		_sfx.hit(amount >= 32.0)
		var dmg_pt: Vector3 = victim["pos"] + Vector3(0, 2.5, 0)
		if not _cam.is_position_behind(dmg_pt) and bool(_frustum.is_sphere_visible(dmg_pt, 1.5)):
			var sp := _cam.unproject_position(dmg_pt)
			_ui.spawn_damage_number(sp, "-%d" % int(round(amount)), Color(0.3, 0.79, 0.94) if hit_shield else (Color(1.0, 0.82, 0.4) if amount >= 32.0 else Color.WHITE), amount >= 32.0)

	if float(victim["hp"]) <= 0.0:
		if victim["revive_available"]:
			victim["revive_available"] = false
			victim["hp"] = victim["max_hp"]
			victim["shield"] = victim["max_shield"]
			_vfx.burst(victim["pos"] + Vector3(0, 1.5, 0), Color(1.0, 0.85, 0.3), true)
			_vfx.shockwave(victim["pos"], Color(1.0, 0.85, 0.3), 9.0, 0.6)
			_vfx.play_effekseer("holy", victim["pos"] + Vector3(0, 0.8, 0), Vector3.FORWARD, 1.05, Color(1.0, 0.85, 0.3))
			_ui.set_banner("%s: PHOENIX REVIVE!" % victim["name"], 2.0)
			_sfx.pickup()
			return
		victim["alive"] = false
		_vfx.stop_plasma_affect((victim["root"] as Object).get_instance_id())
		_vfx.stop_plasma_charge((victim["root"] as Object).get_instance_id())
		_pool.park_fighter_corpse(victim)
		_vfx.burst(victim["pos"] + Vector3(0, 1.2, 0), victim["accent"], true)
		_vfx.shockwave(victim["pos"], victim["accent"], 10.5, 0.65)
		_vfx.play_effekseer("fire_ult", victim["pos"] + Vector3(0, 0.6, 0), Vector3.FORWARD, 1.05, victim["accent"])
		_vfx.play_effekseer("ring_big", victim["pos"] + Vector3(0, 0.5, 0), Vector3.FORWARD, 1.0, victim["accent"])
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

func _trigger_hit_reaction(entity: Dictionary, kind: String, hit_dir := Vector3.ZERO) -> void:
	if entity.has("rig") and entity["rig"] != null:
		(entity["rig"] as CharacterRigController).trigger_hit_reaction(kind, hit_dir)
	entity["hit_kind"] = kind
	entity["hit_t"] = 0.0
	entity["hit_dir"] = hit_dir
	entity["hit_flash"] = 0.14
	match kind:
		"hit_heavy": entity["hit_dur"] = 0.48
		"hit_block": entity["hit_dur"] = 0.30
		_: entity["hit_dur"] = 0.26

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
			"unibeam": entity["atk_dur"] = 0.62
			"slam": entity["atk_dur"] = 0.62
			"slash": entity["atk_dur"] = 0.38
			"pounce": entity["atk_dur"] = 0.44
			"multi": entity["atk_dur"] = 0.44
			"ult": entity["atk_dur"] = 0.82
			_: entity["atk_dur"] = 0.42

func _update_camera(dt: float) -> void:
	if _player.is_empty(): return
	var hs := float((_player["cfg"] as Dictionary).get("height_scale", 1.0))
	var p_root: Node3D = _player.get("root", null)
	var p_pos: Vector3 = p_root.get_global_transform_interpolated().origin if (p_root != null and is_instance_valid(p_root)) else (_player["pos"] as Vector3)
	var target: Vector3 = p_pos + Vector3(0, 1.80 * hs, 0)
	if not _cam_ready:
		_cam_follow = target
		_cam_ready = true
	else:
		_cam_follow = _cam_follow.lerp(target, 1.0 - exp(-22.0 * dt))
	var right := Vector3(cos(_cam_yaw), 0, -sin(_cam_yaw))
	var offset := Vector3(sin(_cam_yaw) * cos(_cam_pitch) * 7.4 * hs, sin(_cam_pitch) * 6.6 * hs + 0.40 * hs, cos(_cam_yaw) * cos(_cam_pitch) * 7.4 * hs) + right * 0.82 * hs
	var desired_len := offset.length()
	var target_dist := desired_len
	var space := get_world_3d().direct_space_state
	if space != null and _cam_shape_q != null and desired_len > 0.2:
		_cam_shape_q.transform = Transform3D(Basis.IDENTITY, _cam_follow)
		_cam_shape_q.motion = offset
		var cast_res := space.cast_motion(_cam_shape_q)
		if cast_res.size() >= 2:
			var hit_frac := clampf(float(cast_res[0]), 0.12, 1.0)
			target_dist = maxf(0.95, desired_len * hit_frac - 0.14)
	if target_dist < _cam_arm_dist:
		_cam_arm_dist = target_dist
	else:
		_cam_arm_dist = lerpf(_cam_arm_dist, target_dist, 1.0 - exp(-10.0 * dt))
	var pos := _cam_follow + (offset / maxf(0.01, desired_len)) * _cam_arm_dist
	if _shake > 0.001:
		_shake = minf(_shake, 0.32)
		pos.x += sin(_elapsed * 34.0) * _shake * 0.32
		pos.y += cos(_elapsed * 29.0) * _shake * 0.24
		_shake = maxf(0.0, _shake - dt * 1.9)
	_cam.position = pos
	if p_root != null and is_instance_valid(p_root):
		p_root.visible = bool(_player.get("alive", true)) and _cam_arm_dist >= 1.55 * hs
	# Calibrated horizon look target so neutral crosshair aims cleanly across chest/horizon height instead of the floor!
	var fwd := Vector3(-sin(_cam_yaw), -sin(_cam_pitch) * 0.72 + 0.07, -cos(_cam_yaw)).normalized()
	_cam.look_at(_cam_follow + fwd * 18.0 * hs + right * 0.72 * hs, Vector3.UP)
	var target_fov := 62.0
	if _dash_timer > 0.0: target_fov += 6.5
	if float(_player["fly_timer"]) > 0.0: target_fov += 5.0
	if _charge_active and _charge_level > 0.05: target_fov -= 3.2 * _charge_level
	_cam.fov = lerpf(_cam.fov, target_fov, minf(1.0, dt * 8.0))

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

# ---------- Magma Titan Bespoke Powers (Erupt / Ashes / Meteor / Quake / Rock Armor) ----------

func _init_titan_assets() -> void:
	_titan_volcano_mat = _pbr.build_volcano_pbr_material()
	_titan_lava_mat = _pbr.build_molten_lava_pbr_material()
	_titan_meteor_mat = _pbr.build_meteor_pbr_material()
	_titan_armor_mat = _pbr.build_black_rock_armor_pbr_material()

	_titan_ash_mat = StandardMaterial3D.new()
	_titan_ash_mat.albedo_color = Color(0.11, 0.10, 0.12, 0.72)
	_titan_ash_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	_titan_ash_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_titan_ash_mat.cull_mode = BaseMaterial3D.CULL_DISABLED

	_titan_ring_mat = StandardMaterial3D.new()
	_titan_ring_mat.albedo_color = Color(1.0, 0.38, 0.04, 0.95)
	_titan_ring_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_titan_ring_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	_titan_ring_mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD

	_titan_marker_mat = StandardMaterial3D.new()
	_titan_marker_mat.albedo_color = Color(1.0, 0.22, 0.04, 0.92)
	_titan_marker_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_titan_marker_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	_titan_marker_mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD

	_titan_fire_pillar_mat = StandardMaterial3D.new()
	_titan_fire_pillar_mat.albedo_color = Color(1.0, 0.40, 0.05, 0.88)
	_titan_fire_pillar_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_titan_fire_pillar_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	_titan_fire_pillar_mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD

	_titan_pool_mesh = CylinderMesh.new()
	_titan_pool_mesh.top_radius = 1.0
	_titan_pool_mesh.bottom_radius = 1.0
	_titan_pool_mesh.height = 0.14
	_titan_pool_mesh.radial_segments = 28

	_titan_cone_mesh = CylinderMesh.new()
	_titan_cone_mesh.top_radius = 0.85
	_titan_cone_mesh.bottom_radius = 2.9
	_titan_cone_mesh.height = 4.2
	_titan_cone_mesh.radial_segments = 14

	_titan_crater_mesh = CylinderMesh.new()
	_titan_crater_mesh.top_radius = 0.82
	_titan_crater_mesh.bottom_radius = 0.65
	_titan_crater_mesh.height = 0.35
	_titan_crater_mesh.radial_segments = 14

	_titan_ash_disc_mesh = CylinderMesh.new()
	_titan_ash_disc_mesh.top_radius = 16.0
	_titan_ash_disc_mesh.bottom_radius = 16.5
	_titan_ash_disc_mesh.height = 4.6
	_titan_ash_disc_mesh.radial_segments = 24

	_titan_sense_ring_mesh = TorusMesh.new()
	_titan_sense_ring_mesh.inner_radius = 0.85
	_titan_sense_ring_mesh.outer_radius = 1.05
	_titan_sense_ring_mesh.rings = 20
	_titan_sense_ring_mesh.ring_segments = 6

	_titan_marker_mesh = TorusMesh.new()
	_titan_marker_mesh.inner_radius = 2.6
	_titan_marker_mesh.outer_radius = 3.1
	_titan_marker_mesh.rings = 28
	_titan_marker_mesh.ring_segments = 6

	_titan_meteor_mesh = SphereMesh.new()
	_titan_meteor_mesh.radius = 1.95
	_titan_meteor_mesh.height = 3.9
	_titan_meteor_mesh.radial_segments = 14
	_titan_meteor_mesh.rings = 10

	_titan_meteor_chunk_mesh = BoxMesh.new()
	_titan_meteor_chunk_mesh.size = Vector3(1.85, 1.55, 1.75)

	_titan_quake_pillar_mesh = CylinderMesh.new()
	_titan_quake_pillar_mesh.top_radius = 0.25
	_titan_quake_pillar_mesh.bottom_radius = 1.05
	_titan_quake_pillar_mesh.height = 6.2
	_titan_quake_pillar_mesh.radial_segments = 10

	_titan_quake_slab_mesh = BoxMesh.new()
	_titan_quake_slab_mesh.size = Vector3(2.8, 0.14, 2.35)

	_titan_armor_box_mesh = BoxMesh.new()
	_titan_armor_box_mesh.size = Vector3(1.15, 1.55, 0.62)

func _find_targeted_enemy(owner: Dictionary, origin: Vector3, aim_dir: Vector3) -> Dictionary:
	var best: Dictionary = {}
	var best_score := 1e9
	var d_norm := aim_dir.normalized()
	for o in _fighters:
		if not bool(o["alive"]) or o == owner or float(o["dim_timer"]) > 0.0:
			continue
		var to_e: Vector3 = (o["pos"] + Vector3(0.0, 1.4, 0.0)) - origin
		var dist := to_e.length()
		if dist < 0.1:
			continue
		var dot := d_norm.dot(to_e / dist)
		# Strongly prefer enemies near the crosshair, falling back to nearest alive enemy
		var score := dist * (1.25 - clampf(dot, -1.0, 1.0))
		if score < best_score:
			best_score = score
			best = o
	return best

func _spawn_titan_eruption(owner: Dictionary, col: Color) -> void:
	var root := Node3D.new()
	var center: Vector3 = owner["pos"]
	var gy := _arena.get_ground_height(center.x, center.z)
	root.position = Vector3(center.x, gy, center.z)
	add_child(root)

	var pool := MeshInstance3D.new()
	pool.mesh = _titan_pool_mesh
	pool.material_override = _titan_lava_mat
	pool.position.y = 0.05
	pool.scale = Vector3(1.8, 1.0, 1.8)
	root.add_child(pool)

	# Spawn 5 erupting PBR basalt volcanoes in a ring around Magma Titan
	var volcano_pos: Array[Vector3] = []
	var count := 5
	for i in range(count):
		var ang := TAU * float(i) / float(count) + randf_range(-0.22, 0.22)
		var rad := randf_range(7.0, 12.5)
		var local_p := Vector3(cos(ang) * rad, 0.0, sin(ang) * rad)
		var world_v := Vector3(center.x + local_p.x, gy, center.z + local_p.z)
		if not _has_clear_world_los(Vector3(center.x, gy + 1.4, center.z), world_v + Vector3(0.0, 1.4, 0.0)):
			continue
		var v_node := Node3D.new()
		v_node.position = Vector3(local_p.x, -2.5, local_p.z)

		var cone := MeshInstance3D.new()
		cone.mesh = _titan_cone_mesh
		cone.material_override = _titan_volcano_mat
		cone.position.y = 2.1
		v_node.add_child(cone)

		var crater := MeshInstance3D.new()
		crater.mesh = _titan_crater_mesh
		crater.material_override = _titan_lava_mat
		crater.position.y = 4.1
		v_node.add_child(crater)

		root.add_child(v_node)
		volcano_pos.append(local_p)

	_vfx.shockwave(center + Vector3(0, 0.2, 0), col, 14.0, 0.55)
	_vfx.play_effekseer("fire_ult", center + Vector3(0, 0.6, 0), Vector3.FORWARD, 1.0, col)
	_arena.apply_radial_devastation(center, 15.0, 62.0, "magma", _vfx, null, _fighters)
	_titan_eruptions.append({
		"owner": owner,
		"root": root,
		"pool": pool,
		"volcano_pos": volcano_pos,
		"center": Vector3(center.x, gy, center.z),
		"radius": 18.0,
		"cur_radius": 2.0,
		"life": 9.5,
		"max_life": 9.5,
		"erupt_accum": 0.0,
		"tick_accum": 0.0,
		"color": col
	})

func _spawn_titan_ashes(owner: Dictionary, col: Color) -> void:
	var root := Node3D.new()
	var center: Vector3 = owner["pos"]
	var gy := _arena.get_ground_height(center.x, center.z)
	root.position = Vector3(center.x, gy, center.z)
	add_child(root)

	var ash_mat := _titan_ash_mat.duplicate() as StandardMaterial3D

	# Low billowing dark ash cloud ring covering the zone
	var cloud := MeshInstance3D.new()
	cloud.mesh = _titan_ash_disc_mesh
	cloud.material_override = ash_mat
	cloud.position.y = 2.1
	root.add_child(cloud)

	var sense_rings: Dictionary = {}

	_vfx.shockwave(center + Vector3(0, 0.25, 0), Color(0.32, 0.24, 0.22), 16.0, 0.55)
	_titan_ashes.append({
		"owner": owner,
		"root": root,
		"cloud": cloud,
		"ash_mat": ash_mat,
		"ring_mesh": _titan_sense_ring_mesh,
		"ring_mat": _titan_ring_mat,
		"sense_rings": sense_rings,
		"center": Vector3(center.x, gy, center.z),
		"radius": 16.0,
		"life": 8.0,
		"max_life": 8.0,
		"puff_accum": 0.0,
		"color": col
	})

func _spawn_titan_meteor(owner: Dictionary, origin: Vector3, aim_dir: Vector3, col: Color) -> void:
	var target := _find_targeted_enemy(owner, origin, aim_dir)
	var land_pos: Vector3 = (owner["pos"] + Vector3(aim_dir.x, 0.0, aim_dir.z).normalized() * 14.0)
	if not target.is_empty():
		land_pos = target["pos"]
	var land_y := _arena.get_ground_height(land_pos.x, land_pos.z)
	land_pos.y = land_y

	var root := Node3D.new()
	add_child(root)

	# Fiery target lock ring on the ground
	var marker := MeshInstance3D.new()
	marker.mesh = _titan_marker_mesh
	marker.material_override = _titan_marker_mat
	marker.position = Vector3(land_pos.x, land_y + 0.14, land_pos.z)
	root.add_child(marker)

	# Rugged 3D PBR Meteor boulder (volcanic rock core + 3 craggy chunks with magma cracks)
	var rock_root := Node3D.new()
	rock_root.position = Vector3(land_pos.x, land_y + 34.0, land_pos.z)

	var core_rock := MeshInstance3D.new()
	core_rock.mesh = _titan_meteor_mesh
	core_rock.material_override = _titan_meteor_mat
	rock_root.add_child(core_rock)

	var chunk_offsets := [
		Vector3(1.15, 0.55, 0.45),
		Vector3(-1.05, -0.35, 0.72),
		Vector3(0.25, -0.75, -1.15)
	]
	var chunk_rots := [
		Vector3(0.45, 0.90, 0.30),
		Vector3(-0.60, 0.35, 0.80),
		Vector3(0.75, -0.55, -0.40)
	]
	for k in range(chunk_offsets.size()):
		var ch := MeshInstance3D.new()
		ch.mesh = _titan_meteor_chunk_mesh
		ch.material_override = _titan_meteor_mat
		ch.position = chunk_offsets[k]
		ch.rotation = chunk_rots[k]
		rock_root.add_child(ch)

	root.add_child(rock_root)

	_titan_meteors.append({
		"owner": owner,
		"target": target,
		"root": root,
		"rock": rock_root,
		"marker": marker,
		"land_pos": land_pos,
		"pos": Vector3(land_pos.x, land_y + 34.0, land_pos.z),
		"speed": 74.0,
		"trail_accum": 0.0,
		"color": col
	})

func _spawn_titan_quake(owner: Dictionary, aim_dir: Vector3, col: Color) -> void:
	var dir := Vector3(aim_dir.x, 0.0, aim_dir.z)
	if dir.length_squared() < 0.001:
		dir = Vector3(-sin(float(owner["yaw"])), 0.0, -cos(float(owner["yaw"])))
	dir = dir.normalized()

	var root := Node3D.new()
	add_child(root)

	_titan_quakes.append({
		"owner": owner,
		"root": root,
		"start_pos": Vector3(owner["pos"].x, 0.0, owner["pos"].z) + dir * 2.2,
		"prev_pos": owner["pos"],
		"dir": dir,
		"yaw": atan2(dir.x, dir.z),
		"step": 0,
		"max_steps": 14,
		"step_dist": 2.0,
		"step_accum": 0.0,
		"life": 1.6,
		"hit_ids": {},
		"pillars": [],
		"color": col
	})

func _spawn_titan_rock_armor(owner: Dictionary) -> void:
	# Refresh existing rock armor if already active
	for a in _titan_armors:
		if a["owner"] == owner:
			a["life"] = 7.5
			owner["rock_armor_timer"] = 7.5
			owner["shield_timer"] = 7.5
			owner["shield"] = owner["max_shield"]
			if owner["is_player"]:
				_sfx.shield()
				_ui.set_banner("BLACK ROCK ARMOR REINFORCED!", 1.3)
			return

	var body: Node3D = owner["root"]
	var armor_root := Node3D.new()
	armor_root.name = "TitanRockArmor"
	body.add_child(armor_root)

	var plates: Array[Node3D] = []
	var plate_count := 8
	for i in range(plate_count):
		var ang := TAU * float(i) / float(plate_count)
		var p := MeshInstance3D.new()
		p.mesh = _titan_armor_box_mesh
		p.material_override = _titan_armor_mat
		var y_off := 2.4 + (0.9 if (i % 2 == 0) else -0.5)
		p.position = Vector3(cos(ang) * 1.9, y_off, sin(ang) * 1.9)
		p.rotation = Vector3(randf_range(-0.25, 0.25), -ang + PI * 0.5, randf_range(-0.2, 0.2))
		armor_root.add_child(p)
		plates.append(p)

	owner["rock_armor_timer"] = 7.5
	owner["shield_timer"] = 7.5
	owner["shield"] = owner["max_shield"]
	_vfx.shockwave(owner["pos"] + Vector3(0, 0.4, 0), Color(0.28, 0.22, 0.20), 6.5, 0.45)
	if owner["is_player"]:
		_sfx.shield()
		_ui.set_banner("BLACK ROCK ARMOR ENGAGED!", 1.45)

	_titan_armors.append({
		"owner": owner,
		"root": armor_root,
		"plates": plates,
		"life": 7.5
	})

func _update_titan_effects(dt: float) -> void:
	# Animate flowing molten lava PBR texture when any eruption or quake is active
	if _titan_lava_mat != null and (not _titan_eruptions.is_empty() or not _titan_quakes.is_empty()):
		_titan_lava_mat.uv1_offset += Vector3(dt * 0.14, dt * 0.09, 0.0)

	# Clear transient ash-sense flags before refreshing
	for f in _fighters:
		f["sensed_in_ash"] = false
		if float(f.get("rock_armor_timer", 0.0)) > 0.0:
			f["rock_armor_timer"] = maxf(0.0, float(f["rock_armor_timer"]) - dt)

	# 1. ERUPT — Expanding opaque molten lava PBR floor + erupting volcanoes
	for i in range(_titan_eruptions.size() - 1, -1, -1):
		var e: Dictionary = _titan_eruptions[i]
		e["life"] = float(e["life"]) - dt
		var root: Node3D = e["root"]
		if float(e["life"]) <= 0.0 or not is_instance_valid(root):
			if is_instance_valid(root): root.queue_free()
			_titan_eruptions.remove_at(i)
			continue
		var age := float(e["max_life"]) - float(e["life"])
		var grow := clampf(age / 0.85, 0.0, 1.0)
		var cur_r := lerpf(2.0, float(e["radius"]), 1.0 - pow(1.0 - grow, 2.5))
		e["cur_radius"] = cur_r
		var pool: MeshInstance3D = e["pool"]
		var exit_t := clampf(float(e["life"]) / 1.0, 0.0, 1.0)
		pool.scale = Vector3(cur_r, 1.0, cur_r)
		pool.position.y = lerpf(-0.22, 0.05, exit_t)

		# Rise volcanoes out of the ground quickly (0.42s) and sink cleanly in the last 1.0s
		var rise_y := lerpf(-2.5, 0.0, clampf(age / 0.42, 0.0, 1.0)) if float(e["life"]) > 1.0 else lerpf(-4.2, 0.0, exit_t)
		for ci in range(1, root.get_child_count()):
			var vn := root.get_child(ci) as Node3D
			vn.position.y = rise_y

		# Periodic volcano lava spurts
		e["erupt_accum"] = float(e["erupt_accum"]) + dt
		if float(e["erupt_accum"]) >= 0.45:
			e["erupt_accum"] = 0.0
			var vpos_list: Array = e["volcano_pos"]
			var vp_local: Vector3 = vpos_list[randi() % vpos_list.size()]
			var vp_world: Vector3 = (e["center"] as Vector3) + vp_local + Vector3(0.0, 4.2, 0.0)
			_vfx.play_effekseer("fire_burst", vp_world, Vector3.UP, 0.72, e["color"])
			_vfx.burst(vp_world, e["color"], true)

		# Lava damage to enemies + heal Magma Titan!
		e["tick_accum"] = float(e["tick_accum"]) + dt
		if float(e["tick_accum"]) >= 0.40:
			e["tick_accum"] = 0.0
			var owner: Dictionary = e["owner"]
			var c: Vector3 = e["center"]
			var burned_any := false
			for f in _fighters:
				if not bool(f["alive"]): continue
				var dist := Vector2(float(f["pos"].x) - c.x, float(f["pos"].z) - c.z).length()
				if dist <= cur_r:
					if f == owner:
						# Titan restores health standing on molten lava!
						f["hp"] = minf(float(f["max_hp"]), float(f["hp"]) + 6.5)
					else:
						_apply_damage(f, 8.5, owner, false, Vector3.ZERO, "magma", false)
						burned_any = true
			if burned_any and not owner.is_empty() and bool(owner["alive"]):
				owner["hp"] = minf(float(owner["max_hp"]), float(owner["hp"]) + 4.0)

	# 2. ASHES — Dark ash cloud + Titan-only enemy sensing
	for i in range(_titan_ashes.size() - 1, -1, -1):
		var a: Dictionary = _titan_ashes[i]
		a["life"] = float(a["life"]) - dt
		var root: Node3D = a["root"]
		if float(a["life"]) <= 0.0 or not is_instance_valid(root):
			if is_instance_valid(root): root.queue_free()
			_titan_ashes.remove_at(i)
			continue
		var fade := clampf(float(a["life"]) / 1.4, 0.0, 1.0)
		(a["ash_mat"] as StandardMaterial3D).albedo_color = Color(0.11, 0.10, 0.12, 0.72 * fade)

		a["puff_accum"] = float(a["puff_accum"]) + dt
		if float(a["puff_accum"]) >= 0.45:
			a["puff_accum"] = 0.0
			var c: Vector3 = a["center"]
			var rp := c + Vector3(randf_range(-10.0, 10.0), 1.4, randf_range(-10.0, 10.0))
			_vfx.footstep_dust(rp, Color(0.20, 0.18, 0.22))

		var owner: Dictionary = a["owner"]
		var is_player_titan := (not owner.is_empty() and bool(owner["is_player"]))
		var rings: Dictionary = a["sense_rings"]
		var c: Vector3 = a["center"]
		var rad := float(a["radius"])
		var active_ids := {}
		for f in _fighters:
			if not bool(f["alive"]) or f == owner: continue
			var dist := Vector2(float(f["pos"].x) - c.x, float(f["pos"].z) - c.z).length()
			if dist <= rad:
				# Slow enemies in thick ash
				var v: Vector3 = f["vel"]
				v.x *= maxf(0.0, 1.0 - dt * 1.4)
				v.z *= maxf(0.0, 1.0 - dt * 1.4)
				f["vel"] = v
				if is_player_titan:
					f["sensed_in_ash"] = true
					var fid := (f["root"] as Object).get_instance_id()
					active_ids[fid] = true
					var rm: MeshInstance3D = rings.get(fid, null)
					if rm == null:
						rm = MeshInstance3D.new()
						rm.mesh = a["ring_mesh"]
						rm.material_override = a["ring_mat"]
						root.add_child(rm)
						rings[fid] = rm
					rm.visible = true
					rm.global_position = Vector3(f["pos"].x, float(f["pos"].y) + 0.18, f["pos"].z)
					rm.scale = Vector3.ONE * (1.2 + sin(_elapsed * 7.0) * 0.15)
		for fid in rings.keys():
			if not active_ids.has(fid):
				(rings[fid] as MeshInstance3D).visible = false

	# 3. METEOR — Fast guaranteed PBR boulder skyfall homing onto targeted enemy
	for i in range(_titan_meteors.size() - 1, -1, -1):
		var m: Dictionary = _titan_meteors[i]
		var root: Node3D = m["root"]
		if not is_instance_valid(root):
			_titan_meteors.remove_at(i)
			continue
		var tgt: Dictionary = m["target"]
		var land: Vector3 = m["land_pos"]
		if not tgt.is_empty() and bool(tgt["alive"]):
			var ty := _arena.get_ground_height(tgt["pos"].x, tgt["pos"].z)
			land = Vector3(tgt["pos"].x, ty, tgt["pos"].z)
			m["land_pos"] = land
		var marker: MeshInstance3D = m["marker"]
		marker.global_position = Vector3(land.x, land.y + 0.14, land.z)
		marker.scale = Vector3.ONE * (0.95 + sin(_elapsed * 12.0) * 0.12)

		var pos: Vector3 = m["pos"]
		pos.x = lerpf(pos.x, land.x, minf(1.0, dt * 12.0))
		pos.z = lerpf(pos.z, land.z, minf(1.0, dt * 12.0))
		pos.y -= float(m["speed"]) * dt
		m["pos"] = pos
		var rock: Node3D = m["rock"]
		rock.global_position = pos
		rock.rotate_x(dt * 5.2)
		rock.rotate_z(dt * 3.8)

		m["trail_accum"] = float(m["trail_accum"]) + dt
		if float(m["trail_accum"]) >= 0.04:
			m["trail_accum"] = 0.0
			_vfx.burst(pos, m["color"], false)

		if pos.y <= land.y + 0.8:
			var owner: Dictionary = m["owner"]
			var impact := Vector3(land.x, land.y + 0.5, land.z)
			_vfx.play_effekseer("fire_ult", impact, Vector3.UP, 1.05, m["color"])
			_vfx.shockwave(impact, m["color"], 9.5, 0.5)
			_vfx.burst(impact, m["color"], true)
			_sfx.explosion()
			_shake = maxf(_shake, 0.52)
			_arena.apply_radial_devastation(impact, 9.5, 85.0, "magma", _vfx, null, _fighters)
			# Guaranteed direct hit on targeted enemy!
			if not tgt.is_empty() and bool(tgt["alive"]) and tgt != owner:
				_apply_damage(tgt, 68.0, owner, false, Vector3(0.0, 1.0, 0.0), "magma", true)
			# Splash damage around impact (respects solid wall/pillar cover!)
			for f in _fighters:
				if not bool(f["alive"]) or f == owner or f == tgt: continue
				if f["pos"].distance_to(impact) <= 7.5 and _has_clear_world_los(impact + Vector3(0.0, 0.9, 0.0), (f["pos"] as Vector3) + Vector3(0.0, 1.35, 0.0)):
					var pd: Vector3 = (f["pos"] - impact).normalized()
					_apply_damage(f, 36.0, owner, false, pd, "magma", true)
			root.queue_free()
			_titan_meteors.remove_at(i)

	# 4. QUAKE — Fast straight-line molten PBR ground fissure + erupting fire pillars
	for i in range(_titan_quakes.size() - 1, -1, -1):
		var q: Dictionary = _titan_quakes[i]
		var root: Node3D = q["root"]
		if not is_instance_valid(root):
			_titan_quakes.remove_at(i)
			continue
		q["life"] = float(q["life"]) - dt
		if int(q["step"]) < int(q["max_steps"]):
			q["step_accum"] = float(q["step_accum"]) + dt
			if float(q["step_accum"]) >= 0.025:
				q["step_accum"] = 0.0
				var st := int(q["step"])
				q["step"] = st + 1
				var sp: Vector3 = (q["start_pos"] as Vector3) + (q["dir"] as Vector3) * (float(st) * float(q["step_dist"]))
				sp.y = _arena.get_ground_height(sp.x, sp.z)
				var prev_p: Vector3 = q["prev_pos"]
				if not _has_clear_world_los(prev_p + Vector3(0.0, 1.1, 0.0), sp + Vector3(0.0, 1.1, 0.0)):
					q["step"] = int(q["max_steps"])
					_vfx.shockwave(prev_p + Vector3(0.0, 0.6, 0.0), q["color"], 4.2, 0.32)
					_vfx.burst(prev_p + Vector3(0.0, 1.0, 0.0), q["color"], true)
					continue
				q["prev_pos"] = sp

				# Molten PBR ground fissure slab
				var slab := MeshInstance3D.new()
				slab.mesh = _titan_quake_slab_mesh
				slab.material_override = _titan_lava_mat
				slab.position = Vector3(sp.x, sp.y + 0.06, sp.z)
				slab.rotation.y = float(q["yaw"])
				root.add_child(slab)

				# Vertical fire pillar erupting from ground
				var pillar := MeshInstance3D.new()
				pillar.mesh = _titan_quake_pillar_mesh
				pillar.material_override = _titan_fire_pillar_mat
				pillar.position = Vector3(sp.x, sp.y + 2.8, sp.z)
				root.add_child(pillar)
				(q["pillars"] as Array).append({"mesh": pillar, "slab": slab})

				_vfx.play_effekseer("fire_burst", sp + Vector3(0, 0.4, 0), Vector3.UP, 0.68, q["color"])
				_vfx.shockwave(sp + Vector3(0, 0.15, 0), q["color"], 3.4, 0.28)
				_arena.apply_radial_devastation(sp, 3.8, 42.0, "magma", _vfx, null, _fighters)

				var owner: Dictionary = q["owner"]
				var hits: Dictionary = q["hit_ids"]
				for f in _fighters:
					if not bool(f["alive"]) or f == owner: continue
					var fid := (f["root"] as Object).get_instance_id()
					if hits.has(fid): continue
					if Vector2(float(f["pos"].x) - sp.x, float(f["pos"].z) - sp.z).length() <= 3.1:
						hits[fid] = true
						var push: Vector3 = (q["dir"] as Vector3) + Vector3(0.0, 0.65, 0.0)
						_apply_damage(f, 52.0, owner, false, push.normalized(), "magma", true)
						f["vel"] += Vector3((q["dir"] as Vector3).x * 12.0, 9.0, (q["dir"] as Vector3).z * 12.0)
		else:
			var fade := clampf(float(q["life"]) / 0.85, 0.0, 1.0)
			for p in q["pillars"]:
				var pm_mesh: MeshInstance3D = p["mesh"]
				pm_mesh.scale = Vector3(maxf(0.05, fade), maxf(0.05, fade), maxf(0.05, fade))
				var slab_mesh: MeshInstance3D = p["slab"]
				slab_mesh.position.y -= dt * 0.35
		if float(q["life"]) <= 0.0:
			root.queue_free()
			_titan_quakes.remove_at(i)

	# 5. ROCK ARMOR — Orbiting black obsidian/basalt PBR armor plates protecting Magma Titan
	for i in range(_titan_armors.size() - 1, -1, -1):
		var a: Dictionary = _titan_armors[i]
		a["life"] = float(a["life"]) - dt
		var root: Node3D = a["root"]
		var owner: Dictionary = a["owner"]
		if float(a["life"]) <= 0.0 or owner.is_empty() or not bool(owner["alive"]) or not is_instance_valid(root):
			if is_instance_valid(root): root.queue_free()
			_titan_armors.remove_at(i)
			continue
		root.rotate_y(dt * 0.85)

func _clear_titan_effects() -> void:
	for e in _titan_eruptions:
		if is_instance_valid(e["root"]): (e["root"] as Node).queue_free()
	_titan_eruptions.clear()
	for a in _titan_ashes:
		if is_instance_valid(a["root"]): (a["root"] as Node).queue_free()
	_titan_ashes.clear()
	for m in _titan_meteors:
		if is_instance_valid(m["root"]): (m["root"] as Node).queue_free()
	_titan_meteors.clear()
	for q in _titan_quakes:
		if is_instance_valid(q["root"]): (q["root"] as Node).queue_free()
	_titan_quakes.clear()
	for ar in _titan_armors:
		if is_instance_valid(ar["root"]): (ar["root"] as Node).queue_free()
	_titan_armors.clear()
