class_name EntityPool
extends Node

# Zero-Spike Pre-Allocated Object Pool for Godot 4.8 Battle Royale:
# Pre-builds all Fighters, Title Showcase models, Doombot Clones, Empress Stone Golems,
# and Null-Void Sanctuary Domes ONCE during startup loading and recycles them in-place
# (toggle visibility, Jolt collision layers, transforms & state — ZERO runtime instantiate/queue_free!).

const CLONE_POOL_SIZE := 6
const GOLEM_POOL_SIZE := 6
const VOID_POOL_SIZE := 4
const TARGET_CHAR_HEIGHT := 2.45
const PARK_POS := Vector3(0.0, -350.0, 0.0)
const HYBRID_IDS := ["void_serpent", "iron_gorgon", "astral_stalker", "magma_titan", "frost_mantis", "rune_chimera"]

const FORCEFIELD_SHADER := preload("res://shaders/forcefield.gdshader")
const VOID_DOME_SHADER := preload("res://shaders/void_dome.gdshader")
const LODManagerScript := preload("res://scripts/lod_manager.gd")
const VATBakerScript := preload("res://scripts/vat_baker.gd")

var _host: Node3D
var _showcase_root: Node3D
var _pbr: PBRLibrary

var _showcase_pool: Dictionary = {}   # char_id -> Node3D
var _fighter_pool: Dictionary = {}    # char_id -> Array[Dictionary]
var _clone_pool: Array[Dictionary] = []
var _golem_pool: Array[Dictionary] = []
var _void_pool: Array[Dictionary] = []

# Shared static meshes for zero duplicate geometry allocations
var _fighter_cap_shape: CapsuleShape3D
var _clone_cap_shape: CapsuleShape3D
var _golem_cap_shape: CapsuleShape3D
var _aura_torus: TorusMesh
var _clone_torus: TorusMesh
var _shield_sphere: SphereMesh
var _void_unit_sphere: SphereMesh
var _clone_aura_mat: StandardMaterial3D

var total_preallocated := 0
var total_reuses := 0
var runtime_allocations := 0
var _ready_complete := false

func setup(host: Node3D, showcase_root: Node3D, pbr: PBRLibrary) -> void:
	_host = host
	_showcase_root = showcase_root
	_pbr = pbr
	_init_shared_geometry()
	_prebake_vat_runs()
	_prebuild_showcase_pool()
	_prebuild_fighter_pool()
	_prebuild_clone_pool()
	_prebuild_golem_pool()
	_prebuild_void_pool()
	_ready_complete = true

func _prebake_vat_runs() -> void:
	for cid in ["doom", "empress"]:
		var cfg := CharacterRoster.get_by_id(cid)
		VATBakerScript.get_or_bake_run(cid, String(cfg.get("model_path", "")), _pbr, self)

func _init_shared_geometry() -> void:
	_fighter_cap_shape = CapsuleShape3D.new()
	_fighter_cap_shape.radius = 0.65
	_fighter_cap_shape.height = 2.40

	_clone_cap_shape = CapsuleShape3D.new()
	_clone_cap_shape.radius = 0.62
	_clone_cap_shape.height = 2.40

	_golem_cap_shape = CapsuleShape3D.new()
	_golem_cap_shape.radius = 0.72
	_golem_cap_shape.height = 2.40

	_aura_torus = TorusMesh.new()
	_aura_torus.inner_radius = 0.78
	_aura_torus.outer_radius = 0.96
	_aura_torus.rings = 32

	_clone_torus = TorusMesh.new()
	_clone_torus.inner_radius = 0.72
	_clone_torus.outer_radius = 0.88
	_clone_torus.rings = 28

	_clone_aura_mat = StandardMaterial3D.new()
	_clone_aura_mat.albedo_color = Color(0.0, 1.0, 0.65, 0.75)
	_clone_aura_mat.emission_enabled = true
	_clone_aura_mat.emission = Color(0.0, 1.0, 0.65)
	_clone_aura_mat.emission_energy_multiplier = 1.7
	_clone_aura_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	_clone_aura_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA

	_shield_sphere = SphereMesh.new()
	_shield_sphere.radius = 1.82
	_shield_sphere.height = 3.64
	_shield_sphere.radial_segments = 24
	_shield_sphere.rings = 16

	_void_unit_sphere = SphereMesh.new()
	_void_unit_sphere.radius = 1.0
	_void_unit_sphere.height = 2.0
	_void_unit_sphere.radial_segments = 32
	_void_unit_sphere.rings = 20

# ---------- 1. Title Showcase Pool ----------

func _prebuild_showcase_pool() -> void:
	for cfg in CharacterRoster.get_all():
		var cid := String(cfg["id"])
		var m := _create_showcase_model(cfg)
		if m != null:
			_showcase_pool[cid] = m

func _create_showcase_model(cfg: Dictionary) -> Node3D:
	var path := String(cfg.get("model_path", ""))
	if path == "" or not ResourceLoader.exists(path):
		return null
	var res := load(path) as PackedScene
	if res == null:
		return null
	var m := res.instantiate() as Node3D
	if m == null:
		return null
	m.visible = false
	_showcase_root.add_child(m)
	_normalize_model(m, minf(1.22, float(cfg.get("height_scale", 1.0))))
	var cid := String(cfg["id"])
	if cid == "doom" or cid == "empress" or cid == "iron_man" or cid in HYBRID_IDS:
		_pbr.apply_character_pbr(m, cid, false)
	var anim := _find_anim_player(m)
	if anim != null:
		_configure_animation_loops(anim)
		if anim.has_animation("Idle"):
			anim.play("Idle")
	total_preallocated += 1
	return m

func show_showcase_pair(primary_id: String, rival_id: String) -> void:
	for cid in _showcase_pool.keys():
		var node: Node3D = _showcase_pool[cid]
		if is_instance_valid(node):
			node.visible = false

	var specs := [[primary_id, -2.1, 0.25], [rival_id, 2.1, -0.25]]
	for sp in specs:
		var cid := String(sp[0])
		if not _showcase_pool.has(cid):
			var cfg := CharacterRoster.get_by_id(cid)
			var built := _create_showcase_model(cfg)
			if built != null:
				_showcase_pool[cid] = built
		if _showcase_pool.has(cid):
			var m: Node3D = _showcase_pool[cid]
			m.position = Vector3(float(sp[1]), 0.0, 0.0)
			m.rotation.y = float(sp[2])
			m.visible = true
			total_reuses += 1

# ---------- 2. Playable & AI Fighter Pool ----------

func _prebuild_fighter_pool() -> void:
	for cfg in CharacterRoster.get_all():
		var cid := String(cfg["id"])
		_fighter_pool[cid] = [_create_fighter_slot(cid)]

func _create_fighter_slot(id: String) -> Dictionary:
	if _ready_complete:
		runtime_allocations += 1
	else:
		total_preallocated += 1

	var cfg := CharacterRoster.get_by_id(id)
	var body := CharacterBody3D.new()
	body.name = "PooledFighter_%s" % id
	body.collision_layer = 0
	body.collision_mask = 0
	body.floor_snap_length = 0.48
	body.floor_max_angle = deg_to_rad(54.0)
	body.floor_stop_on_slope = true
	body.floor_constant_speed = true
	body.floor_block_on_wall = true
	body.wall_min_slide_angle = deg_to_rad(12.0)
	body.safe_margin = 0.025
	body.max_slides = 6
	body.position = PARK_POS
	body.visible = false
	_host.add_child(body)

	var h_scale := float(cfg.get("height_scale", 1.0))
	var col := CollisionShape3D.new()
	if absf(h_scale - 1.0) > 0.01:
		var custom_cap := CapsuleShape3D.new()
		custom_cap.radius = _fighter_cap_shape.radius * h_scale * 0.72
		custom_cap.height = _fighter_cap_shape.height * h_scale
		col.shape = custom_cap
		col.position.y = custom_cap.height * 0.5
	else:
		col.shape = _fighter_cap_shape
		col.position.y = 1.20
	body.add_child(col)

	var path := String(cfg.get("model_path", ""))
	var res: PackedScene = load(path) as PackedScene if (path != "" and ResourceLoader.exists(path)) else null
	var model: Node3D
	var anim: AnimationPlayer = null
	var rig: CharacterRigController = null
	if res != null:
		model = res.instantiate() as Node3D
		model.rotation.y = float(cfg["model_rot_y"])
		body.add_child(model)
		_normalize_model(model, h_scale)
		if id == "doom" or id == "empress" or id == "iron_man" or id in HYBRID_IDS:
			_pbr.apply_character_pbr(model, id, false)
			anim = _find_anim_player(model)
			if anim != null:
				_configure_animation_loops(anim)
				if anim.has_animation("Idle"):
					anim.play("Idle", 0.0)
			rig = CharacterRigController.new()
			rig.name = "CharacterRig"
			body.add_child(rig)
			rig.setup(body, model, id)
			rig.set_has_native_strafe(anim != null and anim.has_animation("Strafe_Left"))
	else:
		model = MeshInstance3D.new()
		(model as MeshInstance3D).mesh = CapsuleMesh.new()
		model.position.y = 1.2
		body.add_child(model)

	var accent: Color = cfg["accent"]
	var aura := MeshInstance3D.new()
	var amat := StandardMaterial3D.new()
	amat.albedo_color = accent
	amat.emission_enabled = true
	amat.emission = accent
	amat.emission_energy_multiplier = 1.9
	amat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	aura.mesh = _aura_torus
	aura.material_override = amat
	aura.position.y = 0.05
	body.add_child(aura)

	var sh_mesh := MeshInstance3D.new()
	var sh_mat := ShaderMaterial.new()
	sh_mat.shader = FORCEFIELD_SHADER
	sh_mat.set_shader_parameter("base_color", accent)
	sh_mat.set_shader_parameter("rim_color", Color(1.0, 0.85, 0.40))
	sh_mat.set_shader_parameter("overcharge", 0.0)
	sh_mat.set_shader_parameter("opacity", 0.86)
	sh_mesh.mesh = _shield_sphere
	sh_mesh.material_override = sh_mat
	sh_mesh.position.y = 1.25 * h_scale
	sh_mesh.scale = Vector3.ONE * h_scale
	sh_mesh.visible = false
	body.add_child(sh_mesh)

	var vat_mi: MeshInstance3D = null
	if id == "doom" or id == "empress":
		var baked := VATBakerScript.get_or_bake_run(id, path, _pbr, self)
		vat_mi = VATBakerScript.create_vat_mesh_instance(baked, false, randf())
		if vat_mi != null:
			vat_mi.position = model.position
			vat_mi.rotation = model.rotation
			vat_mi.scale = model.scale
			body.add_child(vat_mi)

	var slot := {
		"in_use": false,
		"id": id,
		"cfg": cfg,
		"body": body,
		"model": model,
		"vat_mesh": vat_mi,
		"vat_active": false,
		"base_model_y": model.position.y,
		"base_model_scale": model.scale,
		"anim": anim,
		"rig": rig,
		"shield_mesh": sh_mesh,
		"aura": aura
	}
	LODManagerScript.prepare_slot_lods(slot)
	return slot

func acquire_fighter(id: String, pos: Vector3, yaw: float) -> Dictionary:
	if not _fighter_pool.has(id):
		_fighter_pool[id] = []
	var bucket: Array = _fighter_pool[id]
	var chosen: Dictionary = {}
	for s in bucket:
		if not bool(s["in_use"]):
			chosen = s
			break
	if chosen.is_empty():
		chosen = _create_fighter_slot(id)
		bucket.append(chosen)

	chosen["in_use"] = true
	chosen["lod_tier"] = -1
	chosen["in_frustum"] = true
	chosen["anim_accum"] = 0.0
	total_reuses += 1

	var cfg: Dictionary = chosen["cfg"]
	var body: CharacterBody3D = chosen["body"]
	var model: Node3D = chosen["model"]
	var sh_mesh: MeshInstance3D = chosen["shield_mesh"]

	body.velocity = Vector3.ZERO
	body.scale = Vector3.ONE
	body.global_position = pos
	body.rotation = Vector3(0.0, yaw, 0.0)
	body.collision_layer = 2
	body.collision_mask = 9
	body.reset_physics_interpolation()
	body.visible = true

	model.position = Vector3(0.0, float(chosen["base_model_y"]), 0.0)
	model.rotation = Vector3(0.0, float(cfg["model_rot_y"]), 0.0)
	model.scale = chosen["base_model_scale"]
	model.visible = true
	chosen["vat_active"] = false
	if chosen.get("vat_mesh") != null and is_instance_valid(chosen["vat_mesh"]):
		(chosen["vat_mesh"] as Node3D).visible = false

	sh_mesh.visible = false
	if sh_mesh.material_override is ShaderMaterial:
		(sh_mesh.material_override as ShaderMaterial).set_shader_parameter("overcharge", 0.0)

	var anim: AnimationPlayer = chosen["anim"]
	if anim != null:
		anim.callback_mode_process = AnimationPlayer.ANIMATION_CALLBACK_MODE_PROCESS_IDLE
		anim.speed_scale = 1.0
		if anim.has_animation("Idle"):
			anim.play("Idle", 0.0)

	var rig: CharacterRigController = chosen["rig"]
	if rig != null:
		rig._atk_kind = ""
		rig._atk_t = 0.0
		rig.set_frustum_culled(false)
		rig.set_lod_level(0)
		rig.reset_spring()

	return chosen

func park_fighter_corpse(f: Dictionary) -> void:
	if f.has("shield_mesh") and is_instance_valid(f["shield_mesh"]):
		(f["shield_mesh"] as Node3D).visible = false
	if f.has("root") and is_instance_valid(f["root"]):
		var b: CharacterBody3D = f["root"]
		b.visible = false
		b.collision_layer = 0
		b.collision_mask = 0
		b.velocity = Vector3.ZERO
		b.global_position = PARK_POS
		b.reset_physics_interpolation()

func release_fighter(f: Dictionary) -> void:
	park_fighter_corpse(f)
	if f.has("_pool_slot") and f["_pool_slot"] is Dictionary:
		(f["_pool_slot"] as Dictionary)["in_use"] = false

# ---------- 3. Doombot Spectral Clone Pool ----------

func _prebuild_clone_pool() -> void:
	for i in range(CLONE_POOL_SIZE):
		_clone_pool.append(_create_clone_slot(i))

func _create_clone_slot(idx: int) -> Dictionary:
	if _ready_complete:
		runtime_allocations += 1
	else:
		total_preallocated += 1

	var body := CharacterBody3D.new()
	body.name = "PooledDoomClone_%d" % idx
	body.collision_layer = 0
	body.collision_mask = 0
	body.floor_snap_length = 0.48
	body.floor_max_angle = deg_to_rad(54.0)
	body.floor_stop_on_slope = true
	body.floor_constant_speed = true
	body.floor_block_on_wall = true
	body.wall_min_slide_angle = deg_to_rad(12.0)
	body.safe_margin = 0.025
	body.max_slides = 6
	body.position = PARK_POS
	body.visible = false
	_host.add_child(body)

	var mcol := CollisionShape3D.new()
	mcol.shape = _clone_cap_shape
	mcol.position.y = 1.20
	body.add_child(mcol)

	var cfg := CharacterRoster.get_by_id("doom")
	var path := String(cfg["model_path"])
	var res: PackedScene = load(path) as PackedScene if ResourceLoader.exists(path) else null
	var model: Node3D
	var anim: AnimationPlayer = null
	var rig: CharacterRigController = null
	if res != null:
		model = res.instantiate() as Node3D
		model.rotation.y = float(cfg["model_rot_y"])
		body.add_child(model)
		_normalize_model(model)
		_pbr.apply_character_pbr(model, "doom", true)
		anim = _find_anim_player(model)
		if anim != null:
			_configure_animation_loops(anim)
			if anim.has_animation("Idle"):
				anim.play("Idle", 0.0)
		rig = CharacterRigController.new()
		rig.name = "CloneRig"
		body.add_child(rig)
		rig.setup(body, model, "doom")
	else:
		model = MeshInstance3D.new()
		(model as MeshInstance3D).mesh = CapsuleMesh.new()
		model.position.y = 1.2
		body.add_child(model)

	var aura := MeshInstance3D.new()
	aura.mesh = _clone_torus
	aura.material_override = _clone_aura_mat
	aura.position.y = 0.05
	body.add_child(aura)

	var vat_clone_mi: MeshInstance3D = null
	var baked_doom := VATBakerScript.get_or_bake_run("doom", path, _pbr, self)
	vat_clone_mi = VATBakerScript.create_vat_mesh_instance(baked_doom, true, float(idx) * 0.19)
	if vat_clone_mi != null:
		vat_clone_mi.position = model.position
		vat_clone_mi.rotation = model.rotation
		vat_clone_mi.scale = model.scale
		body.add_child(vat_clone_mi)

	var slot := {
		"in_use": false,
		"body": body,
		"model": model,
		"vat_mesh": vat_clone_mi,
		"vat_active": false,
		"base_model_y": model.position.y,
		"base_model_scale": model.scale,
		"model_rot_y": float(cfg["model_rot_y"]),
		"anim": anim,
		"rig": rig,
		"aura": aura
	}
	LODManagerScript.prepare_slot_lods(slot)
	return slot

func acquire_clone(start_pos: Vector3, yaw: float, init_scale: float) -> Dictionary:
	var chosen: Dictionary = {}
	for s in _clone_pool:
		if not bool(s["in_use"]):
			chosen = s
			break
	if chosen.is_empty():
		chosen = _create_clone_slot(_clone_pool.size())
		_clone_pool.append(chosen)

	chosen["in_use"] = true
	chosen["lod_tier"] = -1
	chosen["in_frustum"] = true
	chosen["anim_accum"] = 0.0
	total_reuses += 1

	var body: CharacterBody3D = chosen["body"]
	var model: Node3D = chosen["model"]
	body.collision_layer = 0
	body.collision_mask = 0
	body.velocity = Vector3.ZERO
	body.global_position = start_pos
	body.rotation = Vector3(0.0, yaw, 0.0)
	body.scale = Vector3.ONE * init_scale
	body.reset_physics_interpolation()
	body.visible = true

	model.position = Vector3(0.0, float(chosen["base_model_y"]), 0.0)
	model.rotation = Vector3(0.0, float(chosen["model_rot_y"]), 0.0)
	model.scale = chosen["base_model_scale"]
	model.visible = true
	chosen["vat_active"] = false
	if chosen.get("vat_mesh") != null and is_instance_valid(chosen["vat_mesh"]):
		(chosen["vat_mesh"] as Node3D).visible = false

	var anim: AnimationPlayer = chosen["anim"]
	if anim != null:
		anim.callback_mode_process = AnimationPlayer.ANIMATION_CALLBACK_MODE_PROCESS_IDLE
		anim.speed_scale = 1.0
		if anim.has_animation("Idle"):
			anim.play("Idle", 0.0)

	var rig: CharacterRigController = chosen["rig"]
	if rig != null:
		rig._atk_kind = ""
		rig._atk_t = 0.0
		rig.set_frustum_culled(false)
		rig.set_lod_level(0)
		rig.reset_spring()

	return chosen

# ---------- 4. Stone Golem Pool ----------

func _prebuild_golem_pool() -> void:
	for i in range(GOLEM_POOL_SIZE):
		_golem_pool.append(_create_golem_slot(i))

func _create_golem_slot(idx: int) -> Dictionary:
	if _ready_complete:
		runtime_allocations += 1
	else:
		total_preallocated += 1

	var body := CharacterBody3D.new()
	body.name = "PooledStoneGolem_%d" % idx
	body.collision_layer = 0
	body.collision_mask = 0
	body.floor_snap_length = 0.48
	body.floor_max_angle = deg_to_rad(54.0)
	body.floor_stop_on_slope = true
	body.floor_constant_speed = true
	body.floor_block_on_wall = true
	body.wall_min_slide_angle = deg_to_rad(12.0)
	body.safe_margin = 0.025
	body.max_slides = 6
	body.position = PARK_POS
	body.visible = false
	_host.add_child(body)

	var mcol := CollisionShape3D.new()
	mcol.shape = _golem_cap_shape
	mcol.position.y = 1.20
	body.add_child(mcol)

	var g_path := "res://assets/models/magma_titan.glb"
	var res: PackedScene = load(g_path) as PackedScene if ResourceLoader.exists(g_path) else null
	var model: Node3D
	if res != null:
		model = res.instantiate() as Node3D
		model.rotation.y = PI
		body.add_child(model)
		_normalize_model(model)
		_pbr.apply_character_pbr(model, "magma_titan", false)
	else:
		model = MeshInstance3D.new()
		(model as MeshInstance3D).mesh = BoxMesh.new()
		model.position.y = 1.2
		body.add_child(model)

	var slot := {
		"in_use": false,
		"body": body,
		"model": model,
		"base_y": model.position.y,
		"base_scale": model.scale
	}
	LODManagerScript.prepare_slot_lods(slot)
	return slot

func acquire_golem(start_pos: Vector3, yaw: float, init_scale: float) -> Dictionary:
	var chosen: Dictionary = {}
	for s in _golem_pool:
		if not bool(s["in_use"]):
			chosen = s
			break
	if chosen.is_empty():
		chosen = _create_golem_slot(_golem_pool.size())
		_golem_pool.append(chosen)

	chosen["in_use"] = true
	chosen["lod_tier"] = -1
	chosen["in_frustum"] = true
	chosen["anim_accum"] = 0.0
	total_reuses += 1

	var body: CharacterBody3D = chosen["body"]
	var model: Node3D = chosen["model"]
	body.collision_layer = 0
	body.collision_mask = 0
	body.velocity = Vector3.ZERO
	body.global_position = start_pos
	body.rotation = Vector3(0.0, yaw, 0.0)
	body.scale = Vector3.ONE * init_scale
	body.reset_physics_interpolation()
	body.visible = true

	model.position = Vector3(0.0, float(chosen["base_y"]), 0.0)
	model.rotation = Vector3(0.0, PI, 0.0)
	model.scale = chosen["base_scale"]
	model.visible = true

	return chosen

func release_minion(u: Dictionary) -> void:
	if u.has("root") and is_instance_valid(u["root"]):
		var b: CharacterBody3D = u["root"]
		b.visible = false
		b.collision_layer = 0
		b.collision_mask = 0
		b.velocity = Vector3.ZERO
		b.scale = Vector3.ONE
		b.global_position = PARK_POS
		b.reset_physics_interpolation()
	if u.has("_pool_slot") and u["_pool_slot"] is Dictionary:
		(u["_pool_slot"] as Dictionary)["in_use"] = false

# ---------- 5. Null-Void Sanctuary Dome Pool ----------

func _prebuild_void_pool() -> void:
	for i in range(VOID_POOL_SIZE):
		_void_pool.append(_create_void_slot(i))

func _create_void_slot(idx: int) -> Dictionary:
	if _ready_complete:
		runtime_allocations += 1
	else:
		total_preallocated += 1

	var m := MeshInstance3D.new()
	m.name = "PooledVoidDome_%d" % idx
	var mat := ShaderMaterial.new()
	mat.shader = VOID_DOME_SHADER
	mat.set_shader_parameter("fade", 1.0)
	m.mesh = _void_unit_sphere
	m.material_override = mat
	m.position = PARK_POS
	m.visible = false
	_host.add_child(m)

	return {
		"in_use": false,
		"root": m,
		"mat": mat
	}

func acquire_void(pos: Vector3, radius: float) -> Dictionary:
	var chosen: Dictionary = {}
	for s in _void_pool:
		if not bool(s["in_use"]):
			chosen = s
			break
	if chosen.is_empty():
		chosen = _create_void_slot(_void_pool.size())
		_void_pool.append(chosen)

	chosen["in_use"] = true
	chosen["lod_tier"] = -1
	chosen["in_frustum"] = true
	chosen["anim_accum"] = 0.0
	total_reuses += 1

	var m: MeshInstance3D = chosen["root"]
	var mat: ShaderMaterial = chosen["mat"]
	m.position = pos
	m.scale = Vector3.ONE * radius
	mat.set_shader_parameter("fade", 1.0)
	m.visible = true
	return chosen

func release_void(v: Dictionary) -> void:
	if v.has("root") and is_instance_valid(v["root"]):
		var m: MeshInstance3D = v["root"]
		m.visible = false
		m.position = PARK_POS
	if v.has("_pool_slot") and v["_pool_slot"] is Dictionary:
		(v["_pool_slot"] as Dictionary)["in_use"] = false

# ---------- Model Normalization & Animation Helpers ----------

func _normalize_model(node: Node3D, height_mult := 1.0) -> void:
	var bounds := _compute_bounds(node, Transform3D.IDENTITY)
	if bounds.size.y < 0.05:
		return
	var s := (TARGET_CHAR_HEIGHT * height_mult) / bounds.size.y
	node.scale = Vector3(s, s, s)
	node.position.y = -bounds.position.y * s

func _compute_bounds(node: Node, acc_xform: Transform3D) -> AABB:
	var cur := acc_xform
	if node is Node3D:
		cur = acc_xform * (node as Node3D).transform
	var result := AABB()
	var has := false
	if node is MeshInstance3D and (node as MeshInstance3D).mesh != null:
		var aabb := (node as MeshInstance3D).mesh.get_aabb()
		result = cur * aabb
		has = true
	for ch in node.get_children():
		var ca := _compute_bounds(ch, cur)
		if ca.size.length_squared() > 0.0001:
			result = ca if not has else result.merge(ca)
			has = true
	return result

func _find_anim_player(node: Node) -> AnimationPlayer:
	if node is AnimationPlayer:
		return node
	for ch in node.get_children():
		var found := _find_anim_player(ch)
		if found != null:
			return found
	return null

func _configure_animation_loops(anim: AnimationPlayer) -> void:
	var loop_names := ["Idle", "Walk", "Run", "Strafe_Left", "Strafe_Right", "Walk_Back", "Fly_Hover"]
	for lname in loop_names:
		if anim.has_animation(lname):
			var a := anim.get_animation(lname)
			if a != null:
				a.loop_mode = Animation.LOOP_LINEAR
