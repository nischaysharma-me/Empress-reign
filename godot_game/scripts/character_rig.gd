class_name CharacterRigController
extends Node

# Full procedural character rig upgrade for Godot 4.8 (works on both Doctor Doom & Empress Reign):
#   1. Foot IK           — native TwoBoneIK3D on Left & Right legs with forward knee poles
#   2. Ground Alignment  — real Jolt raycasts per foot -> Hips drop, slope body tilt & sole normal alignment
#   3. Head Look-At      — native LookAtModifier3D on Neck (0.32) + Head (0.85) with anatomical angle clamps
#   4. Spring Bones      — native SpringBoneSimulator3D on Empress Cloak_1..3 & runtime-injected Doom Cape_1..3
#   5. Cloth Collision   — native SpringBoneCollisionCapsule3D (Chest, Hips, Thigh_L/R, Shin_L/R) + Floor Plane

const RAY_MASK_WORLD := 1
const FOOT_RAY_UP := 1.15
const FOOT_RAY_DOWN := 1.45
const MAX_HIP_DROP := 0.42
const MAX_HIP_LIFT := 0.14
const MAX_SLOPE_TILT_RAD := 0.24 # ~14 deg body alignment to slopes

var _owner_body: CharacterBody3D
var _model_root: Node3D
var _skel: Skeleton3D
var _char_id: String
var _exclude_rids: Array[RID] = []

# Modifiers (evaluated strictly in Skeleton3D child order)
var _pre_pass: _RigPrePassModifier
var _ik_left: TwoBoneIK3D
var _ik_right: TwoBoneIK3D
var _foot_align: _FootNormalModifier
var _look_neck: LookAtModifier3D
var _look_head: LookAtModifier3D
var _spring: SpringBoneSimulator3D

# World/skeleton-space targets
var _target_foot_l: Marker3D
var _target_foot_r: Marker3D
var _pole_knee_l: Marker3D
var _pole_knee_r: Marker3D
var _look_target: Marker3D

# Cached bone indices & rest heights
var _idx_hips := -1
var _idx_thigh_l := -1
var _idx_thigh_r := -1
var _idx_shin_l := -1
var _idx_shin_r := -1
var _idx_foot_l := -1
var _idx_foot_r := -1
var _idx_neck := -1
var _idx_head := -1
var _idx_chest := -1

var _rest_foot_l_y := 0.095
var _rest_foot_r_y := 0.095

# Smoothed runtime state
var _hip_offset := 0.0
var _ik_weight := 1.0
var _hit_l := false
var _hit_r := false
var _hit_pos_l := Vector3.ZERO
var _hit_pos_r := Vector3.ZERO
var _hit_norm_l := Vector3.UP
var _hit_norm_r := Vector3.UP
var _body_tilt := Quaternion.IDENTITY
var _base_model_rot_y := PI
var _base_model_scale := Vector3.ONE
var _desired_look_world := Vector3.ZERO
var _has_look_target := false
var _cape_chain_name := ""
var _collision_count := 0
var _initialized := false

# ---------- Public Setup ----------

func setup(owner_body: CharacterBody3D, model_root: Node3D, char_id: String) -> void:
	_owner_body = owner_body
	_model_root = model_root
	_char_id = char_id
	_base_model_rot_y = model_root.rotation.y
	_base_model_scale = model_root.scale
	_exclude_rids = [owner_body.get_rid()]

	_skel = _find_skeleton(model_root)
	if _skel == null:
		return

	_idx_hips = _skel.find_bone("Hips")
	_idx_chest = _skel.find_bone("Chest")
	_idx_neck = _skel.find_bone("Neck")
	_idx_head = _skel.find_bone("Head")
	_idx_thigh_l = _skel.find_bone("Thigh_L")
	_idx_thigh_r = _skel.find_bone("Thigh_R")
	_idx_shin_l = _skel.find_bone("Shin_L")
	_idx_shin_r = _skel.find_bone("Shin_R")
	_idx_foot_l = _skel.find_bone("Foot_L")
	_idx_foot_r = _skel.find_bone("Foot_R")

	if _idx_foot_l >= 0:
		_rest_foot_l_y = _skel.get_bone_global_rest(_idx_foot_l).origin.y
	if _idx_foot_r >= 0:
		_rest_foot_r_y = _skel.get_bone_global_rest(_idx_foot_r).origin.y

	# Run all modifiers strictly in lockstep with Jolt 60Hz physics ticks (zero frame jitter!)
	_skel.modifier_callback_mode_process = Skeleton3D.MODIFIER_CALLBACK_MODE_PROCESS_PHYSICS

	# For Doctor Doom, inject real Cape_1 -> Cape_2 -> Cape_3 spring bones onto DoomMesh_WovenHoodGreen
	# (Empress Reign already has Cloak_1 -> Cloak_2 -> Cloak_3 in sorceress.glb!)
	if _skel.find_bone("Cloak_1") >= 0 and _skel.find_bone("Cloak_3") >= 0:
		_cape_chain_name = "Cloak"
	elif _skel.find_bone("Cape_1") >= 0 and _skel.find_bone("Cape_3") >= 0:
		_cape_chain_name = "Cape"
	elif char_id == "doom":
		if _inject_doom_cape_bones():
			_cape_chain_name = "Cape"
			_skel.force_update_all_bone_transforms()

	# Create target & pole Marker3Ds under Skeleton3D so modifier NodePaths are always valid
	_target_foot_l = _make_marker("IK_Target_Foot_L")
	_target_foot_r = _make_marker("IK_Target_Foot_R")
	_pole_knee_l = _make_marker("IK_Pole_Knee_L")
	_pole_knee_r = _make_marker("IK_Pole_Knee_R")
	_look_target = _make_marker("LookAt_Target")

	# Strict evaluation order inside Skeleton3D:
	# [1] Pre-pass (Hips Ground Alignment + reads animated feet/knees)
	_pre_pass = _RigPrePassModifier.new()
	_pre_pass.name = "RigPrePass"
	_pre_pass.rig = self
	_skel.add_child(_pre_pass)

	# [2] Left Foot TwoBoneIK3D
	if _idx_thigh_l >= 0 and _idx_shin_l >= 0 and _idx_foot_l >= 0:
		_ik_left = _create_leg_ik("FootIK_L", "Thigh_L", "Shin_L", "Foot_L", _target_foot_l, _pole_knee_l)

	# [3] Right Foot TwoBoneIK3D
	if _idx_thigh_r >= 0 and _idx_shin_r >= 0 and _idx_foot_r >= 0:
		_ik_right = _create_leg_ik("FootIK_R", "Thigh_R", "Shin_R", "Foot_R", _target_foot_r, _pole_knee_r)

	# [4] Foot Sole Ground-Normal Alignment
	_foot_align = _FootNormalModifier.new()
	_foot_align.name = "FootNormalAlign"
	_foot_align.rig = self
	_skel.add_child(_foot_align)

	# [5] Neck LookAtModifier3D (subtle follow-through)
	if _idx_neck >= 0:
		_look_neck = _create_look_at("LookAt_Neck", "Neck", 0.30, 38.0, 20.0)

	# [6] Head LookAtModifier3D (primary smooth clamped tracking)
	if _idx_head >= 0:
		_look_head = _create_look_at("LookAt_Head", "Head", 0.85, 68.0, 32.0)

	# [7] SpringBoneSimulator3D + Cloth Collision capsules & floor plane
	if _cape_chain_name != "":
		_spring = _create_cloth_spring_and_collisions(_cape_chain_name)
		_skel.add_child(_spring)
		_spring.reset()

	_initialized = true

func get_stats() -> Dictionary:
	return {
		"initialized": _initialized,
		"bones": _skel.get_bone_count() if _skel != null else 0,
		"foot_ik": _ik_left != null and _ik_right != null,
		"ground_align": _pre_pass != null and _foot_align != null,
		"look_at": _look_head != null,
		"spring_chain": _cape_chain_name,
		"spring_active": _spring != null and _spring.active,
		"cloth_colliders": _collision_count,
		"hip_offset": _hip_offset,
		"ik_weight": _ik_weight
	}

# Called each physics step with current state & optional look target position in world space
func update_physics(dt: float, world_look_pos: Vector3, has_target: bool, grounded: bool, airborne_power: bool, hspeed: float) -> void:
	if not _initialized or _owner_body == null or _skel == null:
		return

	_desired_look_world = world_look_pos
	_has_look_target = has_target

	# Smoothly blend IK out while jumping/sky-dropping/flying, and soften slightly at top sprint speed
	var target_w := 0.0 if (not grounded or airborne_power) else lerpf(1.0, 0.58, clampf(hspeed / 13.0, 0.0, 1.0))
	_ik_weight = lerpf(_ik_weight, target_w, minf(1.0, dt * 12.0))

	if _ik_left != null:
		_ik_left.influence = _ik_weight
	if _ik_right != null:
		_ik_right.influence = _ik_weight
	if _foot_align != null:
		_foot_align.influence = _ik_weight

	# Update Look-At target smoothly in skeleton local space (works even if there's no enemy)
	var look_world := world_look_pos
	if not has_target:
		var fwd := -_owner_body.global_transform.basis.z
		look_world = _owner_body.global_position + Vector3(0, 1.95, 0) + fwd * 12.0
	var local_look := _skel.to_local(look_world)
	if _look_target.position.length_squared() < 0.001:
		_look_target.position = local_look
	else:
		_look_target.position = _look_target.position.lerp(local_look, minf(1.0, dt * 9.0))

	# Cast real Jolt Physics rays below both feet
	var space := _owner_body.get_world_3d().direct_space_state
	if space == null:
		return

	if _idx_foot_l >= 0:
		var fl_w := _skel.global_transform * _skel.get_bone_global_pose(_idx_foot_l).origin
		var ql := PhysicsRayQueryParameters3D.create(
			Vector3(fl_w.x, _owner_body.global_position.y + FOOT_RAY_UP, fl_w.z),
			Vector3(fl_w.x, _owner_body.global_position.y - FOOT_RAY_DOWN, fl_w.z)
		)
		ql.collision_mask = RAY_MASK_WORLD
		ql.exclude = _exclude_rids
		var rl: Dictionary = space.intersect_ray(ql)
		_hit_l = not rl.is_empty()
		if _hit_l:
			_hit_pos_l = rl["position"]
			_hit_norm_l = (rl["normal"] as Vector3).normalized()

	if _idx_foot_r >= 0:
		var fr_w := _skel.global_transform * _skel.get_bone_global_pose(_idx_foot_r).origin
		var qr := PhysicsRayQueryParameters3D.create(
			Vector3(fr_w.x, _owner_body.global_position.y + FOOT_RAY_UP, fr_w.z),
			Vector3(fr_w.x, _owner_body.global_position.y - FOOT_RAY_DOWN, fr_w.z)
		)
		qr.collision_mask = RAY_MASK_WORLD
		qr.exclude = _exclude_rids
		var rr: Dictionary = space.intersect_ray(qr)
		_hit_r = not rr.is_empty()
		if _hit_r:
			_hit_pos_r = rr["position"]
			_hit_norm_r = (rr["normal"] as Vector3).normalized()

	# Ground Alignment: tilt entire model smoothly to match averaged slope normal when grounded
	var target_norm := Vector3.UP
	if grounded and not airborne_power and (_hit_l or _hit_r):
		if _hit_l and _hit_r:
			target_norm = (_hit_norm_l + _hit_norm_r).normalized()
		elif _hit_l:
			target_norm = _hit_norm_l
		else:
			target_norm = _hit_norm_r
		# Clamp max lean angle so steep edges never tip the character over
		var angle := Vector3.UP.angle_to(target_norm)
		if angle > MAX_SLOPE_TILT_RAD:
			target_norm = Vector3.UP.slerp(target_norm, MAX_SLOPE_TILT_RAD / angle).normalized()

	var local_norm := (_owner_body.global_transform.basis.inverse() * target_norm).normalized()
	var target_tilt := Quaternion(Vector3.UP, local_norm)
	_body_tilt = _body_tilt.slerp(target_tilt, minf(1.0, dt * 10.0))
	var yaw_q := Quaternion(Vector3.UP, _base_model_rot_y)
	_model_root.basis = Basis(_body_tilt * yaw_q).scaled(_base_model_scale)

	# Compute smooth Hips vertical drop so the lower foot always reaches the floor naturally
	var desired_hip := 0.0
	if grounded and not airborne_power and (_hit_l or _hit_r):
		var body_y := _owner_body.global_position.y
		var off_l := (_hit_pos_l.y - body_y) if _hit_l else 0.0
		var off_r := (_hit_pos_r.y - body_y) if _hit_r else 0.0
		desired_hip = clampf(minf(off_l, off_r), -MAX_HIP_DROP, MAX_HIP_LIFT)
	_hip_offset = lerpf(_hip_offset, desired_hip, minf(1.0, dt * 14.0))

# Called inside _RigPrePassModifier right after AnimationPlayer writes the base pose
func _apply_pre_pass() -> void:
	if not _initialized or _skel == null:
		return
	var skel_scale := maxf(0.01, _skel.global_transform.basis.y.length())

	# 1. Ground Alignment: lower/lift Hips in skeleton space
	if _idx_hips >= 0 and absf(_hip_offset) > 0.0005:
		var hp := _skel.get_bone_pose_position(_idx_hips)
		hp.y += _hip_offset / skel_scale
		_skel.set_bone_pose_position(_idx_hips, hp)

	# 2. Place Left & Right Foot IK targets (keeping animated stride lift above real floor height!)
	if _idx_foot_l >= 0 and _idx_shin_l >= 0:
		var anim_fl := _skel.get_bone_global_pose(_idx_foot_l).origin
		var target_l := anim_fl
		if _hit_l:
			var floor_local_l := _skel.to_local(_hit_pos_l).y
			var lift_l := maxf(0.0, anim_fl.y - _rest_foot_l_y)
			target_l.y = floor_local_l + _rest_foot_l_y + lift_l
		_target_foot_l.position = target_l
		var knee_l := _skel.get_bone_global_pose(_idx_shin_l).origin
		_pole_knee_l.position = knee_l + Vector3(0.0, 0.0, 0.85) # model faces +Z, so knee bends +Z

	if _idx_foot_r >= 0 and _idx_shin_r >= 0:
		var anim_fr := _skel.get_bone_global_pose(_idx_foot_r).origin
		var target_r := anim_fr
		if _hit_r:
			var floor_local_r := _skel.to_local(_hit_pos_r).y
			var lift_r := maxf(0.0, anim_fr.y - _rest_foot_r_y)
			target_r.y = floor_local_r + _rest_foot_r_y + lift_r
		_target_foot_r.position = target_r
		var knee_r := _skel.get_bone_global_pose(_idx_shin_r).origin
		_pole_knee_r.position = knee_r + Vector3(0.0, 0.0, 0.85)

# Called inside _FootNormalModifier right after TwoBoneIK3D places the ankles
func _apply_foot_normal_alignment() -> void:
	if not _initialized or _skel == null or _ik_weight < 0.02:
		return
	if _idx_foot_l >= 0 and _hit_l:
		_align_foot_bone_to_normal(_idx_foot_l, _hit_norm_l)
	if _idx_foot_r >= 0 and _hit_r:
		_align_foot_bone_to_normal(_idx_foot_r, _hit_norm_r)

func _align_foot_bone_to_normal(bone_idx: int, world_norm: Vector3) -> void:
	var local_n := (_skel.global_transform.basis.inverse() * world_norm).normalized()
	if Vector3.UP.angle_to(local_n) < 0.01:
		return
	var tilt := Quaternion(Vector3.UP, local_n)
	tilt = Quaternion.IDENTITY.slerp(tilt, _ik_weight)
	var parent_idx := _skel.get_bone_parent(bone_idx)
	var parent_gb := _skel.get_bone_global_pose(parent_idx).basis.orthonormalized() if parent_idx >= 0 else Basis.IDENTITY
	var cur_gb := _skel.get_bone_global_pose(bone_idx).basis.orthonormalized()
	var target_gb := (Basis(tilt) * cur_gb).orthonormalized()
	var local_rot := (parent_gb.inverse() * target_gb).get_rotation_quaternion().normalized()
	_skel.set_bone_pose_rotation(bone_idx, local_rot)

# ---------- Node Builders ----------

func _make_marker(marker_name: String) -> Marker3D:
	var m := Marker3D.new()
	m.name = marker_name
	_skel.add_child(m)
	return m

func _create_leg_ik(node_name: String, thigh: String, shin: String, foot: String, target: Marker3D, pole: Marker3D) -> TwoBoneIK3D:
	var ik := TwoBoneIK3D.new()
	ik.name = node_name
	_skel.add_child(ik) # must be inside scene tree before get_path_to()!
	ik.set_setting_count(1)
	ik.set_root_bone_name(0, thigh)
	ik.set_middle_bone_name(0, shin)
	ik.set_end_bone_name(0, foot)
	ik.set_target_node(0, ik.get_path_to(target))
	ik.set_pole_node(0, ik.get_path_to(pole))
	ik.set_pole_direction(0, SkeletonModifier3D.SECONDARY_DIRECTION_PLUS_Z)
	ik.influence = 1.0
	return ik

func _create_look_at(node_name: String, bone_name: String, influence_val: float, yaw_deg: float, pitch_deg: float) -> LookAtModifier3D:
	var la := LookAtModifier3D.new()
	la.name = node_name
	_skel.add_child(la) # must be inside scene tree before get_path_to()!
	la.bone_name = bone_name
	la.target_node = la.get_path_to(_look_target)
	la.forward_axis = SkeletonModifier3D.BONE_AXIS_PLUS_Z
	la.primary_rotation_axis = Vector3.AXIS_Y
	la.use_secondary_rotation = true
	la.use_angle_limitation = true
	la.symmetry_limitation = true
	la.primary_limit_angle = deg_to_rad(yaw_deg)
	la.primary_damp_threshold = 0.72
	la.secondary_limit_angle = deg_to_rad(pitch_deg)
	la.secondary_damp_threshold = 0.72
	la.duration = 0.14
	la.influence = influence_val
	return la

func reset_spring() -> void:
	if _spring != null:
		_spring.reset()

func _create_cloth_spring_and_collisions(prefix: String) -> SpringBoneSimulator3D:
	var sp := SpringBoneSimulator3D.new()
	sp.name = "ClothSpring"
	sp.set_setting_count(1)
	sp.set_root_bone_name(0, prefix + "_1")
	sp.set_end_bone_name(0, prefix + "_3")
	sp.set_extend_end_bone(0, true)
	sp.set_end_bone_direction(0, SkeletonModifier3D.BONE_DIRECTION_PLUS_Y)
	sp.set_end_bone_length(0, 0.34)
	sp.set_radius(0, 0.04)
	sp.set_stiffness(0, 0.72 if _char_id == "empress" else 0.80)
	sp.set_drag(0, 0.40 if _char_id == "empress" else 0.44)
	sp.set_gravity(0, 0.58)
	sp.set_enable_all_child_collisions(0, true)

	# Cloth Collision Primitives carefully offset forward (+Z) inside torso/hips
	# so the hanging cape/cloak NEVER spawns trapped inside a collider!
	var caps := [
		["Col_Chest", "Chest", 0.13, 0.40, Vector3(0.0, 0.10, 0.06)],
		["Col_Hips", "Hips", 0.13, 0.34, Vector3(0.0, 0.02, 0.05)],
		["Col_Thigh_L", "Thigh_L", 0.095, 0.42, Vector3(0.0, 0.20, 0.02)],
		["Col_Thigh_R", "Thigh_R", 0.095, 0.42, Vector3(0.0, 0.20, 0.02)],
		["Col_Shin_L", "Shin_L", 0.08, 0.40, Vector3(0.0, 0.20, 0.02)],
		["Col_Shin_R", "Shin_R", 0.08, 0.40, Vector3(0.0, 0.20, 0.02)]
	]
	_collision_count = 0
	for spec in caps:
		var bn: String = spec[1]
		if _skel.find_bone(bn) < 0:
			continue
		var col := SpringBoneCollisionCapsule3D.new()
		col.name = spec[0]
		col.bone_name = bn
		col.radius = spec[2]
		col.height = spec[3]
		col.position_offset = spec[4]
		sp.add_child(col)
		_collision_count += 1

	# Floor plane collider prevents the cape/cloak hem from ever clipping underground
	if _skel.find_bone("Root") >= 0:
		var floor_col := SpringBoneCollisionPlane3D.new()
		floor_col.name = "Col_Floor"
		floor_col.bone_name = "Root"
		floor_col.position_offset = Vector3(0.0, 0.06, 0.0)
		sp.add_child(floor_col)
		_collision_count += 1

	return sp

# ---------- Runtime Spring-Bone Cape Injection for Doctor Doom ----------
# Splits the back-hanging cape vertices (z < -0.16, y < 1.38) of DoomMesh_WovenHoodGreen
# onto 3 new bones (Cape_1 -> Cape_2 -> Cape_3) parented to Chest, leaving the hood,
# collar, and all 7 animations 100% untouched with zero double-cape clipping!

func _inject_doom_cape_bones() -> bool:
	var chest_idx := _skel.find_bone("Chest")
	var cape_node := _find_mesh(_model_root, "DoomMesh_WovenHoodGreen")
	if chest_idx < 0 or cape_node == null or cape_node.skin == null or not (cape_node.mesh is ArrayMesh):
		return false

	var src_mesh: ArrayMesh = cape_node.mesh
	if src_mesh.get_surface_count() == 0:
		return false

	var chest_gr := _skel.get_bone_global_rest(chest_idx)
	var p1 := Vector3(0.0, 1.30, -0.18)
	var p2 := Vector3(0.0, 0.94, -0.36)
	var p3 := Vector3(0.0, 0.56, -0.56)
	var p_tip := Vector3(0.0, 0.18, -0.76)

	var make_basis := func(a: Vector3, b: Vector3) -> Basis:
		var y_ax := (b - a).normalized()
		var x_ax := Vector3.RIGHT
		var z_ax := x_ax.cross(y_ax).normalized()
		y_ax = z_ax.cross(x_ax).normalized()
		return Basis(x_ax, y_ax, z_ax).orthonormalized()

	var g1 := Transform3D(make_basis.call(p1, p2), p1)
	var g2 := Transform3D(make_basis.call(p2, p3), p2)
	var g3 := Transform3D(make_basis.call(p3, p_tip), p3)

	var idx1 := _add_cape_bone("Cape_1", chest_idx, chest_gr.affine_inverse() * g1)
	var idx2 := _add_cape_bone("Cape_2", idx1, g1.affine_inverse() * g2)
	var idx3 := _add_cape_bone("Cape_3", idx2, g2.affine_inverse() * g3)

	# Clone Skin & append named binds for the 3 new cape bones
	var old_skin: Skin = cape_node.skin
	var new_skin := old_skin.duplicate() as Skin
	var bind1 := new_skin.get_bind_count()
	new_skin.add_named_bind("Cape_1", g1.affine_inverse())
	var bind2 := new_skin.get_bind_count()
	new_skin.add_named_bind("Cape_2", g2.affine_inverse())
	var bind3 := new_skin.get_bind_count()
	new_skin.add_named_bind("Cape_3", g3.affine_inverse())
	cape_node.skin = new_skin

	# Clone mesh & smoothly re-weight hanging back-cape vertices onto Cape_1/2/3
	var arrays: Array = src_mesh.surface_get_arrays(0).duplicate(true)
	var verts: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var bones: PackedInt32Array = arrays[Mesh.ARRAY_BONES]
	var weights: PackedFloat32Array = arrays[Mesh.ARRAY_WEIGHTS]
	var count := verts.size()
	if count == 0 or bones.size() != count * 4:
		return false

	var moved := 0
	for i in range(count):
		var v := verts[i]
		# Keep hood, collar, and shoulders pinned cleanly to original Chest/Head weights
		if v.z >= -0.16 or v.y >= 1.38:
			continue
		var t_z := smoothstep(-0.16, -0.28, v.z)
		var t_y := smoothstep(1.38, 1.18, v.y)
		var mask := t_z * t_y
		if mask < 0.05:
			continue

		# Progress down the cape: 0 at upper back -> 1 at bottom hem
		var s := clampf((1.30 - v.y) / 1.10, 0.0, 1.0)
		var w1 := 0.0
		var w2 := 0.0
		var w3 := 0.0
		if s < 0.40:
			var k := s / 0.40
			w1 = 1.0 - k * 0.65
			w2 = k * 0.65
		elif s < 0.78:
			var k := (s - 0.40) / 0.38
			w1 = (1.0 - k) * 0.35
			w2 = 0.65 - k * 0.30
			w3 = k * 0.65
		else:
			var k := (s - 0.78) / 0.22
			w2 = (1.0 - k) * 0.35
			w3 = 0.65 + k * 0.35

		var o := i * 4
		if mask >= 0.92:
			bones[o] = bind1; weights[o] = w1
			bones[o + 1] = bind2; weights[o + 1] = w2
			bones[o + 2] = bind3; weights[o + 2] = w3
			bones[o + 3] = 0; weights[o + 3] = 0.0
		else:
			# Smoothly blend with original primary bone across the shoulder seam
			var orig_b := bones[o]
			var orig_w := 1.0 - mask
			bones[o] = orig_b; weights[o] = orig_w
			bones[o + 1] = bind1; weights[o + 1] = w1 * mask
			bones[o + 2] = bind2; weights[o + 2] = w2 * mask
			bones[o + 3] = bind3; weights[o + 3] = w3 * mask
		moved += 1

	if moved == 0:
		return false

	arrays[Mesh.ARRAY_BONES] = bones
	arrays[Mesh.ARRAY_WEIGHTS] = weights
	var new_mesh := ArrayMesh.new()
	new_mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	var orig_mat := src_mesh.surface_get_material(0)
	if orig_mat != null:
		new_mesh.surface_set_material(0, orig_mat)
	cape_node.mesh = new_mesh
	return true

func _add_cape_bone(bname: String, parent_idx: int, local_rest: Transform3D) -> int:
	var idx := _skel.add_bone(bname)
	_skel.set_bone_parent(idx, parent_idx)
	_skel.set_bone_rest(idx, local_rest)
	_skel.set_bone_pose_position(idx, local_rest.origin)
	_skel.set_bone_pose_rotation(idx, local_rest.basis.get_rotation_quaternion().normalized())
	_skel.set_bone_pose_scale(idx, Vector3.ONE)
	return idx

# ---------- Helpers ----------

func _find_skeleton(node: Node) -> Skeleton3D:
	if node is Skeleton3D:
		return node
	for ch in node.get_children():
		var f := _find_skeleton(ch)
		if f != null:
			return f
	return null

func _find_mesh(node: Node, target_name: String) -> MeshInstance3D:
	if node is MeshInstance3D and node.name == target_name:
		return node
	for ch in node.get_children():
		var f := _find_mesh(ch, target_name)
		if f != null:
			return f
	return null

# ---------- Inner SkeletonModifier3D Classes ----------

class _RigPrePassModifier extends SkeletonModifier3D:
	var rig: CharacterRigController
	func _process_modification() -> void:
		if rig != null:
			rig._apply_pre_pass()

class _FootNormalModifier extends SkeletonModifier3D:
	var rig: CharacterRigController
	func _process_modification() -> void:
		if rig != null:
			rig._apply_foot_normal_alignment()
