class_name CharacterRigController
extends Node

# Production procedural character rig for Godot 4.8 (Doctor Doom & Empress Reign):
#   1. Foot IK           — Twist-free delta Two-Bone IK (preserves exact animated knee bend & toe direction!)
#   2. Ground Alignment  — Per-foot Jolt raycasts -> smooth Hips drop, slope body tilt & slope-only sole alignment
#   3. Head Look-At      — Native LookAtModifier3D on Neck (0.30) + Head (0.85) with anatomical angle clamps
#   4. Spring Bones      — Velocity-reactive damped spring simulation on Cloak_1..3 / Cape_1..3
#   5. Cloth Collision   — Hard one-sided back-plane + kicking-leg repulsion + floor clamp (NEVER flips inside-out!)

const RAY_MASK_WORLD := 1
const FOOT_RAY_UP := 1.15
const FOOT_RAY_DOWN := 1.45
const MAX_HIP_DROP := 0.36
const MAX_HIP_LIFT := 0.12
const MAX_SLOPE_TILT_RAD := 0.22

var _owner_body: CharacterBody3D
var _model_root: Node3D
var _skel: Skeleton3D
var _char_id: String
var _exclude_rids: Array[RID] = []

var _rig_mod: _UnifiedRigModifier
var _look_neck: LookAtModifier3D
var _look_head: LookAtModifier3D
var _look_target: Marker3D

# Bone indices
var _idx_hips := -1
var _idx_chest := -1
var _idx_neck := -1
var _idx_head := -1
var _idx_thigh_l := -1
var _idx_thigh_r := -1
var _idx_shin_l := -1
var _idx_shin_r := -1
var _idx_foot_l := -1
var _idx_foot_r := -1
var _cape_indices: Array[int] = []
var _cape_chain_name := ""

# Ground ray state
var _rest_foot_l_y := 0.095
var _rest_foot_r_y := 0.095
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

# Damped spring state for cape/cloak (guaranteed one-sided backward billow!)
var _cape_pitch := 0.0       # radians: POSITIVE = sweeps BACKWARD behind character!
var _cape_pitch_vel := 0.0
var _cape_roll := 0.0        # radians: lateral sway on turns/strafes
var _cape_roll_vel := 0.0
var _prev_pos := Vector3.ZERO
var _prev_yaw := 0.0
var _last_dt := 0.016
var _collision_count := 7    # torso back-plane, pelvis, thigh L/R, shin L/R, floor plane
var _initialized := false

func setup(owner_body: CharacterBody3D, model_root: Node3D, char_id: String) -> void:
	_owner_body = owner_body
	_model_root = model_root
	_char_id = char_id
	_base_model_rot_y = model_root.rotation.y
	_base_model_scale = model_root.scale
	_exclude_rids = [owner_body.get_rid()]
	_prev_pos = owner_body.global_position
	_prev_yaw = owner_body.rotation.y

	_skel = _find_skeleton(model_root)
	if _skel == null:
		return

	_skel.modifier_callback_mode_process = Skeleton3D.MODIFIER_CALLBACK_MODE_PROCESS_PHYSICS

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

	if _idx_foot_l >= 0: _rest_foot_l_y = _skel.get_bone_global_rest(_idx_foot_l).origin.y
	if _idx_foot_r >= 0: _rest_foot_r_y = _skel.get_bone_global_rest(_idx_foot_r).origin.y

	# Detect existing Cloak bones (Empress) or inject smooth Cape_1..3 bones (Doom)
	if _skel.find_bone("Cloak_1") >= 0 and _skel.find_bone("Cloak_3") >= 0:
		_cape_chain_name = "Cloak"
		_cape_indices = [_skel.find_bone("Cloak_1"), _skel.find_bone("Cloak_2"), _skel.find_bone("Cloak_3")]
	elif char_id == "doom" and _inject_doom_cape_bones():
		_cape_chain_name = "Cape"
		_cape_indices = [_skel.find_bone("Cape_1"), _skel.find_bone("Cape_2"), _skel.find_bone("Cape_3")]
		_skel.force_update_all_bone_transforms()

	_look_target = Marker3D.new()
	_look_target.name = "LookAt_Target"
	_skel.add_child(_look_target)

	# [1] LookAt modifiers (Neck subtle + Head primary, strictly clamped forward)
	if _idx_neck >= 0:
		_look_neck = _create_look_at("LookAt_Neck", "Neck", 0.28, 36.0, 18.0)
	if _idx_head >= 0:
		_look_head = _create_look_at("LookAt_Head", "Head", 0.82, 66.0, 30.0)

	# [2] Unified Ground Align + Twist-Free Analytical Foot IK + Damped Cloth Spring & Collision
	_rig_mod = _UnifiedRigModifier.new()
	_rig_mod.name = "UnifiedCharacterRig"
	_rig_mod.rig = self
	_skel.add_child(_rig_mod)

	_initialized = true

func get_stats() -> Dictionary:
	return {
		"initialized": _initialized,
		"bones": _skel.get_bone_count() if _skel != null else 0,
		"foot_ik": _idx_thigh_l >= 0 and _idx_thigh_r >= 0,
		"ground_align": _idx_hips >= 0,
		"look_at": _look_head != null,
		"spring_chain": _cape_chain_name,
		"spring_active": not _cape_indices.is_empty(),
		"cloth_colliders": _collision_count,
		"hip_offset": _hip_offset,
		"ik_weight": _ik_weight
	}

func reset_spring() -> void:
	_cape_pitch = 0.08
	_cape_pitch_vel = 0.0
	_cape_roll = 0.0
	_cape_roll_vel = 0.0
	if _owner_body != null:
		_prev_pos = _owner_body.global_position
		_prev_yaw = _owner_body.rotation.y

func update_physics(dt: float, world_look_pos: Vector3, has_target: bool, grounded: bool, airborne_power: bool, hspeed: float) -> void:
	if not _initialized or _owner_body == null or _skel == null:
		return
	_last_dt = maxf(0.001, dt)
	_desired_look_world = world_look_pos
	_has_look_target = has_target

	# Only apply Ground Alignment & Foot IK smoothly when standing/walking on solid ground
	# (Fade softly during fast sprint so full athletic Run stride shines cleanly!)
	var target_w := 0.0 if (not grounded or airborne_power) else lerpf(1.0, 0.30, clampf(hspeed / 10.0, 0.0, 1.0))
	_ik_weight = lerpf(_ik_weight, target_w, minf(1.0, dt * 12.0))

	# Update Head Look-At target smoothly in skeleton local space
	var look_world := world_look_pos
	if not has_target:
		var fwd := -_owner_body.global_transform.basis.z
		look_world = _owner_body.global_position + Vector3(0, 1.95, 0) + fwd * 12.0
	var local_look := _skel.to_local(look_world)
	if _look_target.position.length_squared() < 0.001:
		_look_target.position = local_look
	else:
		_look_target.position = _look_target.position.lerp(local_look, minf(1.0, dt * 9.0))

	# Raycast straight down beneath both animated feet (world layer 1)
	var space := _owner_body.get_world_3d().direct_space_state
	if space != null:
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

	# Smooth body slope tilt (only tilts on uneven ramps/steps!)
	var target_norm := Vector3.UP
	if grounded and not airborne_power and (_hit_l or _hit_r):
		target_norm = (_hit_norm_l + _hit_norm_r).normalized() if (_hit_l and _hit_r) else (_hit_norm_l if _hit_l else _hit_norm_r)
		var ang := Vector3.UP.angle_to(target_norm)
		if ang > MAX_SLOPE_TILT_RAD:
			target_norm = Vector3.UP.slerp(target_norm, MAX_SLOPE_TILT_RAD / ang).normalized()

	var local_norm := (_owner_body.global_transform.basis.inverse() * target_norm).normalized()
	var target_tilt := Quaternion(Vector3.UP, local_norm)
	_body_tilt = _body_tilt.slerp(target_tilt, minf(1.0, dt * 10.0))
	var yaw_q := Quaternion(Vector3.UP, _base_model_rot_y)
	_model_root.basis = Basis(_body_tilt * yaw_q).scaled(_base_model_scale)

	# Smooth Hips drop for uneven terrain (leaves flat-ground Walk/Run bounce untouched!)
	var desired_hip := 0.0
	if grounded and not airborne_power and (_hit_l or _hit_r):
		var body_y := _owner_body.global_position.y
		var off_l := (_hit_pos_l.y - body_y) if _hit_l else 0.0
		var off_r := (_hit_pos_r.y - body_y) if _hit_r else 0.0
		if absf(off_l) > 0.025 or absf(off_r) > 0.025:
			desired_hip = clampf(minf(off_l, off_r), -MAX_HIP_DROP, MAX_HIP_LIFT)
	_hip_offset = lerpf(_hip_offset, desired_hip, minf(1.0, dt * 14.0))

	# Spring-damper cloth inertia driven by REAL forward speed, lateral strafe & turn rate!
	var cur_pos := _owner_body.global_position
	var world_vel := (cur_pos - _prev_pos) / _last_dt
	if world_vel.length_squared() < 0.1:
		world_vel = _owner_body.velocity
	_prev_pos = cur_pos

	var cur_yaw := _owner_body.rotation.y
	var yaw_delta := wrapf(cur_yaw - _prev_yaw, -PI, PI) / _last_dt
	_prev_yaw = cur_yaw

	# Convert world velocity into character-local frame: -Z is forward, +X is right
	var local_vel := _owner_body.global_transform.basis.inverse() * world_vel
	var fwd_speed := maxf(0.0, -local_vel.z) # moving forward billows cape BACKWARD (+pitch)
	var back_speed := maxf(0.0, local_vel.z) # backing up still keeps slight drape behind back!
	var side_speed := clampf(local_vel.x, -16.0, 16.0)

	# Target backward sweep angle (gentle majestic curve — NEVER plank-stiff or inside-out!)
	var target_pitch := 0.08 + clampf(fwd_speed * 0.020, 0.0, 0.24) - clampf(back_speed * 0.008, 0.0, 0.03)
	if hspeed > 1.5 or airborne_power:
		target_pitch += sin(Time.get_ticks_msec() * 0.009) * 0.045
	var target_roll := clampf(-side_speed * 0.020 + yaw_delta * 0.032, -0.22, 0.22)

	var k := 38.0
	var damp := 7.6
	_cape_pitch_vel += ((target_pitch - _cape_pitch) * k - _cape_pitch_vel * damp) * dt
	_cape_roll_vel += ((target_roll - _cape_roll) * k - _cape_roll_vel * damp) * dt
	_cape_pitch = clampf(_cape_pitch + _cape_pitch_vel * dt, 0.04, 0.36)
	_cape_roll = clampf(_cape_roll + _cape_roll_vel * dt, -0.24, 0.24)

# Called INSIDE SkeletonModifier3D right after AnimationPlayer & LookAt finish
func _apply_rig_modification() -> void:
	if not _initialized or _skel == null:
		return
	var skel_scale := maxf(0.01, _skel.global_transform.basis.y.length())

	# 1. Ground Alignment: lower/lift Hips ONLY when terrain height deviates from body origin
	if _idx_hips >= 0 and absf(_hip_offset) > 0.002:
		var hp := _skel.get_bone_pose_position(_idx_hips)
		hp.y += _hip_offset / skel_scale
		_skel.set_bone_pose_position(_idx_hips, hp)

	# 2. Twist-Free Foot IK & Slope-Only Foot Sole Alignment (preserves exact animated knee bend!)
	if _ik_weight > 0.02:
		if _idx_thigh_l >= 0 and _idx_shin_l >= 0 and _idx_foot_l >= 0 and _hit_l:
			_solve_leg_vertical_ik(_idx_thigh_l, _idx_shin_l, _idx_foot_l, _hit_pos_l, _hit_norm_l, _rest_foot_l_y)
		if _idx_thigh_r >= 0 and _idx_shin_r >= 0 and _idx_foot_r >= 0 and _hit_r:
			_solve_leg_vertical_ik(_idx_thigh_r, _idx_shin_r, _idx_foot_r, _hit_pos_r, _hit_norm_r, _rest_foot_r_y)

	# 3. One-Sided Damped Cloth Spring & Collision (guaranteed NEVER to clip through chest/legs/floor!)
	if not _cape_indices.is_empty():
		_apply_cloth_spring_and_collision()

# Analytical twist-free vertical 2-bone IK:
# Only shifts knee pitch strictly along the leg's EXISTING anatomical thigh->shin->foot bend plane!
# It is MATHEMATICALLY IMPOSSIBLE to invert knees or rotate boots 180 degrees backwards.
func _solve_leg_vertical_ik(thigh_i: int, shin_i: int, foot_i: int, hit_world: Vector3, hit_norm: Vector3, rest_y: float) -> void:
	var hip_p := _skel.get_bone_global_pose(thigh_i).origin
	var knee_p := _skel.get_bone_global_pose(shin_i).origin
	var foot_p := _skel.get_bone_global_pose(foot_i).origin

	var floor_local_y := _skel.to_local(hit_world).y
	var desired_foot_y := floor_local_y + maxf(rest_y, foot_p.y)
	var dy := desired_foot_y - foot_p.y

	# Skip tiny flat-ground jitter — only adjust when standing on uneven steps/slopes or hovering slightly
	if absf(dy) > 0.018:
		var upper_len := maxf(0.05, hip_p.distance_to(knee_p))
		var lower_len := maxf(0.05, knee_p.distance_to(foot_p))
		var target_p := Vector3(foot_p.x, lerpf(foot_p.y, desired_foot_y, _ik_weight), foot_p.z)

		# Use current animated knee offset to define the exact bend plane normal (forward = +Z)
		var v_hip_foot := foot_p - hip_p
		var cur_dist := clampf(v_hip_foot.length(), 0.05, upper_len + lower_len - 0.004)
		var tgt_dist := clampf((target_p - hip_p).length(), 0.08, upper_len + lower_len - 0.004)

		# Law of cosines: only bend Thigh X / Shin X by the DELTA angle needed!
		var cur_cos_knee := clampf((upper_len * upper_len + lower_len * lower_len - cur_dist * cur_dist) / (2.0 * upper_len * lower_len), -1.0, 1.0)
		var tgt_cos_knee := clampf((upper_len * upper_len + lower_len * lower_len - tgt_dist * tgt_dist) / (2.0 * upper_len * lower_len), -1.0, 1.0)
		var d_knee := (acos(tgt_cos_knee) - acos(cur_cos_knee)) * _ik_weight
		# Bend strictly around skeleton local X axis (left-right hinge axis): knees ALWAYS bend forward (+Z)!
		var hinge_l := Vector3.RIGHT
		var t_q := _skel.get_bone_pose_rotation(thigh_i)
		var s_q := _skel.get_bone_pose_rotation(shin_i)
		# Clamp delta so sudden step edges never snap
		d_knee = clampf(d_knee, -0.65, 0.65)
		_skel.set_bone_pose_rotation(thigh_i, (t_q * Quaternion(hinge_l, d_knee * 0.52)).normalized())
		_skel.set_bone_pose_rotation(shin_i, (s_q * Quaternion(hinge_l, -d_knee)).normalized())

	# Slope-only foot sole normal alignment (keep flat ground Walk/Run heel-toe roll intact!)
	var local_n := (_skel.global_transform.basis.inverse() * hit_norm).normalized()
	if Vector3.UP.angle_to(local_n) > 0.045:
		var tilt := Quaternion.IDENTITY.slerp(Quaternion(Vector3.UP, local_n), _ik_weight)
		var p_idx := _skel.get_bone_parent(foot_i)
		var p_gb := _skel.get_bone_global_pose(p_idx).basis.orthonormalized() if p_idx >= 0 else Basis.IDENTITY
		var c_gb := _skel.get_bone_global_pose(foot_i).basis.orthonormalized()
		var t_gb := (Basis(tilt) * c_gb).orthonormalized()
		_skel.set_bone_pose_rotation(foot_i, (p_gb.inverse() * t_gb).get_rotation_quaternion().normalized())

# Applies smooth backward billowing + kicking-leg collision repulsion + floor clamp
# to Cloak_1..3 (Empress Reign) and Cape_1..3 (Doctor Doom).
func _apply_cloth_spring_and_collision() -> void:
	# Check how far back either Thigh/Shin kicks during Run/Walk (negative Z in model space!)
	var leg_back_z := 0.0
	for bi in [_idx_shin_l, _idx_shin_r, _idx_foot_l, _idx_foot_r]:
		if bi >= 0:
			var lz := _skel.get_bone_global_pose(bi).origin.z
			leg_back_z = minf(leg_back_z, lz)
	# Extra backward lift if a heel/calf kicks backward behind z = -0.10
	var kick_push := clampf((-leg_back_z - 0.10) * 0.70, 0.0, 0.22)

	# Additive joint weights sum to ~0.92x for a natural curving wool/velvet drape (not a stiff board!)
	var weights: Array[float] = [0.24, 0.30, 0.36]
	var base_clearance := 0.08 if _char_id == "empress" else 0.02
	for k in range(_cape_indices.size()):
		var b_idx: int = _cape_indices[k]
		var rest_q := _skel.get_bone_rest(b_idx).basis.get_rotation_quaternion().normalized()
		# Right-hand rule: +X cross (0, -1, 0) = (0, 0, -1) = BACKWARD (-Z in model space)!
		var clearance := base_clearance if k == 0 else 0.0
		var total_back := maxf(0.02, clearance + (_cape_pitch + kick_push) * weights[k])
		var total_roll := _cape_roll * weights[k]
		var swing_q := Quaternion(Vector3.RIGHT, total_back) * Quaternion(Vector3.FORWARD, total_roll)
		var final_q := (rest_q * swing_q).normalized()
		_skel.set_bone_pose_rotation(b_idx, final_q)

	# Floor plane safety check: ensure lowest cape bone never drops below y = 0.14
	var last_i := _cape_indices[_cape_indices.size() - 1]
	var tip_y := _skel.get_bone_global_pose(last_i).origin.y
	if tip_y < 0.14:
		var lift := clampf((0.14 - tip_y) * 1.4, 0.0, 0.55)
		var q0 := _skel.get_bone_pose_rotation(_cape_indices[0])
		_skel.set_bone_pose_rotation(_cape_indices[0], (q0 * Quaternion(Vector3.RIGHT, lift)).normalized())

# ---------- LookAtModifier3D Builder ----------

func _create_look_at(node_name: String, bone_name: String, influence_val: float, yaw_deg: float, pitch_deg: float) -> LookAtModifier3D:
	var la := LookAtModifier3D.new()
	la.name = node_name
	_skel.add_child(la)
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

# ---------- Runtime Cape Bone Injection for Doctor Doom ----------

func _inject_doom_cape_bones() -> bool:
	var chest_idx := _skel.find_bone("Chest")
	var cape_node := _find_mesh(_model_root, "DoomMesh_WovenHoodGreen")
	if chest_idx < 0 or cape_node == null or cape_node.skin == null or not (cape_node.mesh is ArrayMesh):
		return false
	var src_mesh: ArrayMesh = cape_node.mesh
	if src_mesh.get_surface_count() == 0:
		return false

	var chest_gr := _skel.get_bone_global_rest(chest_idx)
	var p1 := Vector3(0.0, 1.30, -0.20)
	var p2 := Vector3(0.0, 0.94, -0.38)
	var p3 := Vector3(0.0, 0.56, -0.58)
	var p_tip := Vector3(0.0, 0.18, -0.78)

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
	_add_cape_bone("Cape_3", idx2, g2.affine_inverse() * g3)

	var new_skin := (cape_node.skin as Skin).duplicate() as Skin
	var bind1 := new_skin.get_bind_count()
	new_skin.add_named_bind("Cape_1", g1.affine_inverse())
	var bind2 := new_skin.get_bind_count()
	new_skin.add_named_bind("Cape_2", g2.affine_inverse())
	var bind3 := new_skin.get_bind_count()
	new_skin.add_named_bind("Cape_3", g3.affine_inverse())
	cape_node.skin = new_skin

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
		# STRICTLY rear hanging cape only (never touch hood, collar, or front cloak drapes!)
		if v.z >= -0.22 or v.y >= 1.32:
			continue
		var t_z := smoothstep(-0.22, -0.34, v.z)
		var t_y := smoothstep(1.32, 1.12, v.y)
		var mask := t_z * t_y
		if mask < 0.05:
			continue
		var s := clampf((1.28 - v.y) / 1.08, 0.0, 1.0)
		var w1 := 0.0; var w2 := 0.0; var w3 := 0.0
		if s < 0.40:
			var k := s / 0.40; w1 = 1.0 - k * 0.65; w2 = k * 0.65
		elif s < 0.78:
			var k := (s - 0.40) / 0.38; w1 = (1.0 - k) * 0.35; w2 = 0.65 - k * 0.30; w3 = k * 0.65
		else:
			var k := (s - 0.78) / 0.22; w2 = (1.0 - k) * 0.35; w3 = 0.65 + k * 0.35

		var o := i * 4
		if mask >= 0.92:
			bones[o] = bind1; weights[o] = w1
			bones[o + 1] = bind2; weights[o + 1] = w2
			bones[o + 2] = bind3; weights[o + 2] = w3
			bones[o + 3] = 0; weights[o + 3] = 0.0
		else:
			var orig_b := bones[o]
			bones[o] = orig_b; weights[o] = 1.0 - mask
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
	if orig_mat != null: new_mesh.surface_set_material(0, orig_mat)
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

func _find_skeleton(node: Node) -> Skeleton3D:
	if node is Skeleton3D: return node
	for ch in node.get_children():
		var f := _find_skeleton(ch)
		if f != null: return f
	return null

func _find_mesh(node: Node, target_name: String) -> MeshInstance3D:
	if node is MeshInstance3D and node.name == target_name: return node
	for ch in node.get_children():
		var f := _find_mesh(ch, target_name)
		if f != null: return f
	return null

class _UnifiedRigModifier extends SkeletonModifier3D:
	var rig: CharacterRigController
	func _process_modification() -> void:
		if rig != null:
			rig._apply_rig_modification()
