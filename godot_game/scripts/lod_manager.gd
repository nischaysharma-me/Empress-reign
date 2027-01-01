class_name LODManager
extends Node

# 4-Tier Distance Level-of-Detail (LOD) System for Godot 4.8 Battle Royale:
# Scales down geometry triangles (via C++ meshoptimizer multi-LOD ArrayMesh index buffers + lod_bias),
# dynamic shadow casting, secondary glow rings, Jolt Foot IK raycasts, Head LookAt modifiers,
# cloth spring simulation, and skeletal AnimationPlayer tick frequency with camera distance:
#   - LOD 0 (0..22m,  Near / Player): 100% triangles (lod_bias 1.0), shadows ON,  60 Hz IK & Anim
#   - LOD 1 (22..48m, Mid):           ~50% triangles (lod_bias 0.52), shadows ON,  30 Hz IK, 60 Hz Anim
#   - LOD 2 (48..80m, Far):           ~20% triangles (lod_bias 0.22), shadows OFF, IK/LookAt OFF, 20 Hz Anim, aura OFF
#   - LOD 3 (> 80m,   Ultra-Far):     ~5-8% triangles (lod_bias 0.08), shadows OFF, Rig OFF, 12 Hz Anim, aura OFF

const DIST_LOD1 := 22.0
const DIST_LOD2 := 48.0
const DIST_LOD3 := 80.0
const HYSTERESIS := 2.0

const TIER_LOD_BIAS: Array[float] = [1.0, 0.52, 0.22, 0.08]
const TIER_ANIM_STRIDE: Array[int] = [1, 1, 3, 5] # 60Hz, 60Hz, 20Hz, 12Hz

static var _mesh_lod_cache: Dictionary = {} # src_mesh_rid_id -> ArrayMesh with generated LODs
static var lod_meshes_prepared := 0

var tier_counts: Array[int] = [0, 0, 0, 0]
var _frame_counter := 0

func setup(viewport: Viewport) -> void:
	if viewport != null:
		# Screen-space pixel error threshold for hardware ArrayMesh index-buffer LOD switching
		viewport.mesh_lod_threshold = 2.0

# Builds C++ meshoptimizer multi-level triangle index buffers once at load time for any ArrayMesh
# lacking LOD slices (such as runtime-skinned capes or procedural meshes) and caches all MeshInstance3Ds.
static func prepare_slot_lods(slot: Dictionary) -> void:
	var model: Node = slot.get("model", null)
	if model == null:
		return
	var meshes: Array[MeshInstance3D] = []
	_collect_meshes(model, meshes)
	for mi in meshes:
		if mi.mesh is ArrayMesh:
			var am := mi.mesh as ArrayMesh
			if not _has_surface_lods(am):
				mi.mesh = _build_or_get_lod_mesh(am)
	if slot.get("vat_mesh") != null and is_instance_valid(slot["vat_mesh"]):
		meshes.append(slot["vat_mesh"] as MeshInstance3D)
	slot["lod_meshes"] = meshes
	slot["lod_tier"] = -1
	slot["in_frustum"] = true
	slot["anim_accum"] = 0.0

static func _collect_meshes(n: Node, out: Array[MeshInstance3D]) -> void:
	if n is MeshInstance3D:
		out.append(n as MeshInstance3D)
	for ch in n.get_children():
		_collect_meshes(ch, out)

static func _has_surface_lods(am: ArrayMesh) -> bool:
	# Imported GLBs normally carry surface LODs unless rebuilt at runtime (e.g. Doom's Cape ArrayMesh);
	# inspect via ImporterMesh only if not yet cached, or rebuild once and cache by RID id.
	var key := am.get_rid().get_id()
	if _mesh_lod_cache.has(key):
		return _mesh_lod_cache[key] == am
	return false

static func _build_or_get_lod_mesh(am: ArrayMesh) -> ArrayMesh:
	var key := am.get_rid().get_id()
	if _mesh_lod_cache.has(key):
		return _mesh_lod_cache[key]

	var sc := am.get_surface_count()
	if sc == 0:
		_mesh_lod_cache[key] = am
		return am

	var imp := ImporterMesh.new()
	var valid_surfaces := 0
	for s in range(sc):
		if am.surface_get_primitive_type(s) != Mesh.PRIMITIVE_TRIANGLES:
			_mesh_lod_cache[key] = am
			return am
		var arr := am.surface_get_arrays(s)
		if arr.is_empty() or arr[Mesh.ARRAY_VERTEX] == null:
			continue
		var mat := am.surface_get_material(s)
		var sname := am.surface_get_name(s)
		imp.add_surface(Mesh.PRIMITIVE_TRIANGLES, arr, [], {}, mat, sname, 0)
		valid_surfaces += 1

	if valid_surfaces == 0:
		_mesh_lod_cache[key] = am
		return am

	imp.generate_lods(60.0, 25.0, [])
	var new_am := imp.get_mesh()
	if new_am == null:
		_mesh_lod_cache[key] = am
		return am

	lod_meshes_prepared += 1
	_mesh_lod_cache[key] = new_am
	_mesh_lod_cache[new_am.get_rid().get_id()] = new_am
	return new_am

static func compute_tier_with_hysteresis(dist: float, prev_tier: int) -> int:
	if prev_tier < 0:
		if dist < DIST_LOD1: return 0
		if dist < DIST_LOD2: return 1
		if dist < DIST_LOD3: return 2
		return 3

	match prev_tier:
		0:
			if dist > DIST_LOD1 + HYSTERESIS: return compute_tier_with_hysteresis(dist, -1)
			return 0
		1:
			if dist < DIST_LOD1 - HYSTERESIS: return 0
			if dist > DIST_LOD2 + HYSTERESIS: return compute_tier_with_hysteresis(dist, -1)
			return 1
		2:
			if dist < DIST_LOD2 - HYSTERESIS: return 1
			if dist > DIST_LOD3 + HYSTERESIS: return 3
			return 2
		_:
			if dist < DIST_LOD3 - HYSTERESIS: return compute_tier_with_hysteresis(dist, -1)
			return 3

func update_entities(cam_pos: Vector3, fighters: Array[Dictionary], clones: Array[Dictionary], golems: Array[Dictionary], dt: float, frustum = null) -> void:
	_frame_counter += 1
	tier_counts = [0, 0, 0, 0]

	for i in range(fighters.size()):
		var f: Dictionary = fighters[i]
		if not bool(f.get("alive", false)):
			continue
		var is_p := bool(f.get("is_player", false))
		var in_view := true if frustum == null else bool(frustum.is_combatant_visible(f["pos"], is_p))
		if not _sync_frustum_state(f, in_view, frustum):
			continue
		var tier := 0
		if not is_p:
			var dist := cam_pos.distance_to(f["pos"])
			var slot: Dictionary = f.get("_pool_slot", {})
			var prev_t := int(slot.get("lod_tier", -1))
			tier = compute_tier_with_hysteresis(dist, prev_t)
		_apply_unit_lod(f, tier, dt, i)
		tier_counts[tier] += 1

	for j in range(clones.size()):
		var c: Dictionary = clones[j]
		var in_view := true if frustum == null else bool(frustum.is_combatant_visible(c["pos"], false))
		if not _sync_frustum_state(c, in_view, frustum):
			continue
		var dist := cam_pos.distance_to(c["pos"])
		var slot: Dictionary = c.get("_pool_slot", {})
		var tier := compute_tier_with_hysteresis(dist, int(slot.get("lod_tier", -1)))
		_apply_unit_lod(c, tier, dt, j + 11)
		tier_counts[tier] += 1

	for k in range(golems.size()):
		var g: Dictionary = golems[k]
		var in_view := true if frustum == null else bool(frustum.is_combatant_visible(g["pos"], false))
		if not _sync_frustum_state(g, in_view, frustum):
			continue
		var dist := cam_pos.distance_to(g["pos"])
		var slot: Dictionary = g.get("_pool_slot", {})
		var tier := compute_tier_with_hysteresis(dist, int(slot.get("lod_tier", -1)))
		_apply_unit_lod(g, tier, dt, k + 23)
		tier_counts[tier] += 1

func _sync_frustum_state(unit: Dictionary, in_view: bool, frustum) -> bool:
	unit["in_frustum"] = in_view
	var slot: Dictionary = unit.get("_pool_slot", {})
	var was_in := bool(slot.get("in_frustum", true))

	if not in_view:
		if frustum != null:
			frustum.culled_entities += 1
		if was_in:
			slot["in_frustum"] = false
			if unit.has("model") and is_instance_valid(unit["model"]):
				(unit["model"] as Node3D).visible = false
			if slot.get("vat_mesh") != null and is_instance_valid(slot["vat_mesh"]):
				(slot["vat_mesh"] as Node3D).visible = false
			if slot.has("aura") and is_instance_valid(slot["aura"]):
				(slot["aura"] as Node3D).visible = false
			var anim: AnimationPlayer = unit.get("anim", null)
			if anim != null:
				anim.callback_mode_process = AnimationPlayer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
			var rig = unit.get("rig", null)
			if rig != null:
				(rig as CharacterRigController).set_frustum_culled(true)
		return false

	if frustum != null:
		frustum.visible_entities += 1
	if not was_in:
		slot["in_frustum"] = true
		slot["lod_tier"] = -1
		var vat_on := bool(slot.get("vat_active", false))
		if slot.get("vat_mesh") != null and is_instance_valid(slot["vat_mesh"]):
			(slot["vat_mesh"] as Node3D).visible = vat_on
		if unit.has("model") and is_instance_valid(unit["model"]):
			(unit["model"] as Node3D).visible = not vat_on
		var rig = unit.get("rig", null)
		if rig != null and not vat_on:
			(rig as CharacterRigController).set_frustum_culled(false)
	return true

# Switches a running Champion or Doombot Clone onto its baked GPU Vertex Animation Texture (VAT) Run mesh
# (0 CPU bone evaluation, 0 Skeleton3D skinning!), seamlessly restoring Skeleton3D on stop/jump/attack!
func set_unit_vat_run(unit: Dictionary, use_vat: bool, speed_scale := 1.0) -> bool:
	var slot: Dictionary = unit.get("_pool_slot", {})
	var vat_mi: MeshInstance3D = slot.get("vat_mesh", null)
	if vat_mi == null or not is_instance_valid(vat_mi):
		return false

	var in_view := bool(unit.get("in_frustum", true))
	var was_vat := bool(slot.get("vat_active", false))

	if use_vat:
		vat_mi.set_instance_shader_parameter("anim_speed", speed_scale)
		if unit.has("model") and is_instance_valid(unit["model"]):
			var mdl := unit["model"] as Node3D
			vat_mi.position = mdl.position
			vat_mi.basis = mdl.basis
		if not was_vat:
			slot["vat_active"] = true
			if in_view:
				vat_mi.visible = true
				if unit.has("model") and is_instance_valid(unit["model"]):
					(unit["model"] as Node3D).visible = false
			var anim: AnimationPlayer = unit.get("anim", null)
			if anim != null:
				anim.callback_mode_process = AnimationPlayer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
			var rig = unit.get("rig", null)
			if rig != null:
				(rig as CharacterRigController).set_frustum_culled(true)
		return true

	if was_vat:
		slot["vat_active"] = false
		vat_mi.visible = false
		if in_view:
			if unit.has("model") and is_instance_valid(unit["model"]):
				(unit["model"] as Node3D).visible = true
			var tier := maxi(0, int(slot.get("lod_tier", 0)))
			var anim: AnimationPlayer = unit.get("anim", null)
			if anim != null:
				anim.callback_mode_process = AnimationPlayer.ANIMATION_CALLBACK_MODE_PROCESS_IDLE if tier <= 1 else AnimationPlayer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
			var rig = unit.get("rig", null)
			if rig != null:
				(rig as CharacterRigController).set_frustum_culled(false)
	return false

func _apply_unit_lod(unit: Dictionary, tier: int, dt: float, stagger_id: int) -> void:
	unit["lod_tier"] = tier
	var slot: Dictionary = unit.get("_pool_slot", {})
	var prev_tier := int(slot.get("lod_tier", -1))

	if prev_tier != tier:
		slot["lod_tier"] = tier
		var bias: float = TIER_LOD_BIAS[tier]
		var shadow_mode := GeometryInstance3D.SHADOW_CASTING_SETTING_ON if tier <= 1 else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		var meshes: Array = slot.get("lod_meshes", [])
		for m in meshes:
			var mi := m as MeshInstance3D
			if is_instance_valid(mi):
				mi.lod_bias = bias
				mi.cast_shadow = shadow_mode

		if slot.has("aura") and is_instance_valid(slot["aura"]):
			(slot["aura"] as Node3D).visible = (tier <= 1)

		var rig = unit.get("rig", null)
		if rig != null:
			(rig as CharacterRigController).set_lod_level(tier)

		var anim: AnimationPlayer = unit.get("anim", null)
		if anim != null:
			if tier <= 1 and not bool(slot.get("vat_active", false)):
				anim.callback_mode_process = AnimationPlayer.ANIMATION_CALLBACK_MODE_PROCESS_IDLE
				slot["anim_accum"] = 0.0
			else:
				anim.callback_mode_process = AnimationPlayer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL

	# Step distant manual AnimationPlayers at 20 Hz (LOD 2) or 12 Hz (LOD 3) when not running via GPU VAT!
	if tier >= 2 and not bool(slot.get("vat_active", false)):
		var anim: AnimationPlayer = unit.get("anim", null)
		if anim != null:
			var acc := float(slot.get("anim_accum", 0.0)) + dt
			var stride: int = TIER_ANIM_STRIDE[tier]
			if ((_frame_counter + stagger_id) % stride) == 0:
				anim.advance(acc)
				slot["anim_accum"] = 0.0
			else:
				slot["anim_accum"] = acc
