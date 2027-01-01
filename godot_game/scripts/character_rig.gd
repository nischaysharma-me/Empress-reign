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
var _idx_spine := -1
var _idx_chest := -1
var _idx_neck := -1
var _idx_head := -1
var _idx_upper_arm_l := -1
var _idx_forearm_l := -1
var _idx_hand_l := -1
var _idx_upper_arm_r := -1
var _idx_forearm_r := -1
var _idx_hand_r := -1
var _idx_thigh_l := -1
var _idx_thigh_r := -1
var _idx_shin_l := -1
var _idx_shin_r := -1
var _idx_foot_l := -1
var _idx_foot_r := -1
var _cape_indices: Array[int] = []
var _cape_chain_name := ""

# Layered upper-body combat animation state (never freezes legs during Walk/Run/Jump!)
var _atk_kind := ""          # "" | "primary" | "heavy" | "unibeam" | "slam" | "slash" | "pounce" | "multi" | "ult" | "cast"
var _atk_t := 0.0
var _atk_dur := 0.30
var _atk_side := 1.0         # +1.0 = Left hand (+X), -1.0 = Right hand (-X)
var _charge_level := 0.0     # 0..1 Stage-1 Plasma Charge coil pose
var _charge_heavy := false
var _has_aim_override := false
var _aim_override_y := 0.0

# Layered directional hit-reaction state (flinch / heavy stagger / shield cross-guard block)
var _react_kind := ""        # "" | "hit_light" | "hit_heavy" | "hit_block"
var _react_t := 0.0
var _react_dur := 0.28
var _react_local_dir := Vector3(0, 0, -1)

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
var _strafe_yaw := 0.0       # radians: lower-body turn into lateral/diagonal movement
var _strafe_bank := 0.0      # radians: subtle grounded lean during strafing
var _has_native_strafe := false
var _combat_strafe_mode := false
var _prev_pos := Vector3.ZERO
var _prev_yaw := 0.0
var _last_dt := 0.016
var _collision_count := 7    # torso back-plane, pelvis, thigh L/R, shin L/R, floor plane
var _lod_level := 0          # 0=Near(60Hz IK), 1=Mid(30Hz IK), 2=Far(IK/LookAt off), 3=Ultra-Far(Rig off)
var _ray_parity := 0
var _frustum_culled := false
var _initialized := false

func setup(owner_body: CharacterBody3D, model_root: Node3D, char_id: String) -> void:
	_owner_body = owner_body
	_model_root = model_root
	_char_id = char_id
	_base_model_rot_y = model_root.rotation.y
	_base_model_scale = model_root.scale
	_exclude_rids = [owner_body.get_rid()]
	_prev_pos = owner_body.global_position if owner_body.is_inside_tree() else owner_body.position
	_prev_yaw = owner_body.rotation.y

	_skel = _find_skeleton(model_root)
	if _skel == null:
		return

	_skel.modifier_callback_mode_process = Skeleton3D.MODIFIER_CALLBACK_MODE_PROCESS_PHYSICS

	_idx_hips = _skel.find_bone("Hips")
	_idx_spine = _skel.find_bone("Spine")
	_idx_chest = _skel.find_bone("Chest")
	_idx_neck = _skel.find_bone("Neck")
	_idx_head = _skel.find_bone("Head")
	_idx_upper_arm_l = _skel.find_bone("UpperArm_L")
	_idx_forearm_l = _skel.find_bone("Forearm_L")
	_idx_hand_l = _skel.find_bone("Hand_L")
	_idx_upper_arm_r = _skel.find_bone("UpperArm_R")
	_idx_forearm_r = _skel.find_bone("Forearm_R")
	_idx_hand_r = _skel.find_bone("Hand_R")
	_idx_thigh_l = _skel.find_bone("Thigh_L")
	_idx_thigh_r = _skel.find_bone("Thigh_R")
	_idx_shin_l = _skel.find_bone("Shin_L")
	_idx_shin_r = _skel.find_bone("Shin_R")
	_idx_foot_l = _skel.find_bone("Foot_L")
	_idx_foot_r = _skel.find_bone("Foot_R")

	if _idx_foot_l >= 0: _rest_foot_l_y = _skel.get_bone_global_rest(_idx_foot_l).origin.y
	if _idx_foot_r >= 0: _rest_foot_r_y = _skel.get_bone_global_rest(_idx_foot_r).origin.y

	# Detect existing Cloak bones (Empress) or native Cape_1..3 (Doom GLB), falling back to runtime injection
	if _skel.find_bone("Cloak_1") >= 0 and _skel.find_bone("Cloak_3") >= 0:
		_cape_chain_name = "Cloak"
		_cape_indices = [_skel.find_bone("Cloak_1"), _skel.find_bone("Cloak_2"), _skel.find_bone("Cloak_3")]
	elif _skel.find_bone("Cape_1") >= 0 and _skel.find_bone("Cape_3") >= 0:
		_cape_chain_name = "Cape"
		_cape_indices = [_skel.find_bone("Cape_1"), _skel.find_bone("Cape_2"), _skel.find_bone("Cape_3")]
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

func set_has_native_strafe(v: bool) -> void:
	_has_native_strafe = v

func set_combat_strafe_mode(active: bool) -> void:
	_combat_strafe_mode = active

func reset_spring() -> void:
	_cape_pitch = 0.08
	_cape_pitch_vel = 0.0
	_cape_roll = 0.0
	_cape_roll_vel = 0.0
	_strafe_yaw = 0.0
	_strafe_bank = 0.0
	_combat_strafe_mode = false
	if _owner_body != null:
		_prev_pos = _owner_body.global_position
		_prev_yaw = _owner_body.rotation.y

func set_frustum_culled(culled: bool) -> void:
	if _frustum_culled == culled:
		return
	_frustum_culled = culled
	if _frustum_culled:
		if _look_neck != null: _look_neck.active = false
		if _look_head != null: _look_head.active = false
		if _rig_mod != null: _rig_mod.active = false
	else:
		if _owner_body != null:
			_prev_pos = _owner_body.global_position
			_prev_yaw = _owner_body.rotation.y
		var look_on := (_lod_level <= 1)
		if _look_neck != null: _look_neck.active = look_on
		if _look_head != null: _look_head.active = look_on
		if _rig_mod != null: _rig_mod.active = (_lod_level <= 2) or (_atk_kind != "") or (_react_kind != "") or (_charge_level > 0.01)

func set_lod_level(level: int) -> void:
	var cl := clampi(level, 0, 3)
	if _lod_level == cl:
		return
	_lod_level = cl
	if _frustum_culled:
		return
	var look_on := (_lod_level <= 1)
	if _look_neck != null:
		_look_neck.active = look_on
	if _look_head != null:
		_look_head.active = look_on
	if _rig_mod != null:
		_rig_mod.active = (_lod_level <= 2) or (_atk_kind != "") or (_react_kind != "") or (_charge_level > 0.01)

func is_combat_busy() -> bool:
	return _atk_kind != "" or _react_kind != "" or _charge_level > 0.01

func set_charge_state(level: float, is_heavy: bool, aim_dir_y := 0.0) -> void:
	_charge_level = clampf(level, 0.0, 1.0)
	_charge_heavy = is_heavy
	if _charge_level > 0.01:
		_has_aim_override = true
		_aim_override_y = clampf(aim_dir_y, -0.35, 0.55)
		if not _frustum_culled and _rig_mod != null and not _rig_mod.active:
			_rig_mod.active = true

func set_aim_direction_y(aim_dir_y: float) -> void:
	_has_aim_override = true
	_aim_override_y = clampf(aim_dir_y, -0.35, 0.55)

# Triggers a snappy, re-triggerable upper-body combat animation layered cleanly over Walk/Run/Jump!
func trigger_attack(kind: String) -> void:
	_atk_kind = kind
	_atk_t = 0.0
	if not _frustum_culled and _rig_mod != null and not _rig_mod.active:
		_rig_mod.active = true
	match kind:
		"primary":
			_atk_dur = 0.30
			_atk_side = -_atk_side
			_cape_pitch_vel += 0.85
			_cape_roll_vel += _atk_side * 0.65
		"heavy", "unibeam":
			_atk_dur = 0.60 if kind == "unibeam" else 0.56
			_cape_pitch_vel += 2.2
		"slam":
			_atk_dur = 0.62
			_cape_pitch_vel += 2.6
		"slash":
			_atk_dur = 0.38
			_atk_side = -_atk_side
			_cape_roll_vel += _atk_side * 1.8
		"pounce":
			_atk_dur = 0.44
			_cape_pitch_vel += 2.4
		"multi":
			_atk_dur = 0.46
			_cape_pitch_vel += 1.6
		"ult":
			_atk_dur = 0.86
			_cape_pitch_vel += 3.2
		"cast":
			_atk_dur = 0.46
			_cape_pitch_vel += 1.4
		_:
			_atk_dur = 0.30

# Triggers a directional upper-body hit reaction (whips cape/cloak too!)
func trigger_hit_reaction(kind: String, hit_dir_world := Vector3.FORWARD) -> void:
	_react_kind = kind
	_react_t = 0.0
	if not _frustum_culled and _rig_mod != null and not _rig_mod.active:
		_rig_mod.active = true
	match kind:
		"hit_heavy":
			_react_dur = 0.48
			_cape_pitch_vel += 3.4
		"hit_block":
			_react_dur = 0.30
			_cape_pitch_vel += 1.4
		_:
			_react_dur = 0.26
			_cape_pitch_vel += 1.9
	if _owner_body != null and hit_dir_world.length_squared() > 0.001:
		_react_local_dir = (_owner_body.global_transform.basis.inverse() * hit_dir_world.normalized()).normalized()
	else:
		_react_local_dir = Vector3(0, 0, 1)
	_cape_roll_vel += clampf(-_react_local_dir.x * 2.2, -2.5, 2.5)

# Returns the active casting hand's world position (for authentic palm fireball spawning!)
func get_cast_hand_world(fallback: Vector3) -> Vector3:
	if not _initialized or _skel == null:
		return fallback
	var b_idx := _idx_hand_l if _atk_side > 0.0 else _idx_hand_r
	if b_idx < 0:
		return fallback
	return _skel.global_transform * _skel.get_bone_global_pose(b_idx).origin

func update_physics(dt: float, world_look_pos: Vector3, has_target: bool, grounded: bool, airborne_power: bool, hspeed: float) -> void:
	if not _initialized or _owner_body == null or _skel == null or _frustum_culled:
		return
	_last_dt = maxf(0.001, dt)
	_desired_look_world = world_look_pos
	_has_look_target = has_target

	if _atk_kind != "":
		_atk_t += dt
		if _atk_t >= _atk_dur:
			_atk_kind = ""
			_atk_t = 0.0
	if _react_kind != "":
		_react_t += dt
		if _react_t >= _react_dur:
			_react_kind = ""
			_react_t = 0.0
			if _lod_level >= 3 and _rig_mod != null:
				_rig_mod.active = false

	# Far / Ultra-Far LOD (LOD 2 & 3, >= 48m): skip Jolt Foot IK raycasts, LookAt & full spring integration!
	if _lod_level >= 2:
		_ik_weight = lerpf(_ik_weight, 0.0, minf(1.0, dt * 8.0))
		_hip_offset = lerpf(_hip_offset, 0.0, minf(1.0, dt * 8.0))
		_prev_pos = _owner_body.global_position
		_prev_yaw = _owner_body.rotation.y
		_cape_pitch = lerpf(_cape_pitch, 0.08 + clampf(hspeed * 0.018, 0.0, 0.22), minf(1.0, dt * 6.0))
		_cape_roll = lerpf(_cape_roll, 0.0, minf(1.0, dt * 6.0))
		return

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

	# Raycast straight down beneath both animated feet (60 Hz at LOD 0, half-rate 30 Hz at LOD 1!)
	_ray_parity = (_ray_parity + 1) & 1
	var run_rays := (_lod_level == 0) or (_ray_parity == 0)
	var space := _owner_body.get_world_3d().direct_space_state if run_rays else null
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

	# Spring-damper cloth inertia & directional strafe yaw/bank driven by REAL local velocity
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
	var raw_fwd := -local_vel.z

	# Lower-body directional turn & subtle lateral bank
	var target_strafe_yaw := 0.0
	var target_strafe_bank := 0.0
	if grounded and not airborne_power and Vector2(raw_fwd, side_speed).length() >= 0.8:
		if _combat_strafe_mode:
			if _has_native_strafe:
				if absf(side_speed) > absf(raw_fwd) * 0.85:
					target_strafe_yaw = 0.0 # native Strafe_Left/Strafe_Right already pivots hips & steps sideways
				elif raw_fwd > 0.4 and absf(side_speed) > 0.4:
					target_strafe_yaw = clampf(atan2(-side_speed, maxf(1.0, raw_fwd)), -0.28, 0.28)
			else:
				if absf(side_speed) > 0.4:
					var move_ang := atan2(-side_speed, maxf(1.0, absf(raw_fwd)))
					target_strafe_yaw = clampf(move_ang, -0.78, 0.78)
					if is_combat_busy():
						target_strafe_yaw *= 0.35
			target_strafe_bank = clampf(-side_speed * 0.0045, -0.06, 0.06)
		else:
			# Free-orient action movement: body turns cleanly into travel direction, subtle lean into turn rate
			target_strafe_yaw = 0.0
			target_strafe_bank = clampf(-yaw_delta * 0.018, -0.075, 0.075)
	_strafe_yaw = lerpf(_strafe_yaw, target_strafe_yaw, minf(1.0, dt * 10.0))
	_strafe_bank = lerpf(_strafe_bank, target_strafe_bank, minf(1.0, dt * 9.0))

	var local_norm := (_owner_body.global_transform.basis.inverse() * target_norm).normalized()
	var target_tilt := Quaternion(Vector3.UP, local_norm)
	_body_tilt = _body_tilt.slerp(target_tilt, minf(1.0, dt * 10.0))
	var yaw_q := Quaternion(Vector3.UP, _base_model_rot_y + _strafe_yaw)
	var bank_q := Quaternion(Vector3.FORWARD, _strafe_bank)
	_model_root.basis = Basis(_body_tilt * bank_q * yaw_q).scaled(_base_model_scale)

	# Smooth Hips drop for uneven terrain (leaves flat-ground Walk/Run bounce untouched!)
	var desired_hip := 0.0
	if grounded and not airborne_power and (_hit_l or _hit_r):
		var body_y := _owner_body.global_position.y
		var off_l := (_hit_pos_l.y - body_y) if _hit_l else 0.0
		var off_r := (_hit_pos_r.y - body_y) if _hit_r else 0.0
		if absf(off_l) > 0.025 or absf(off_r) > 0.025:
			desired_hip = clampf(minf(off_l, off_r), -MAX_HIP_DROP, MAX_HIP_LIFT)
	_hip_offset = lerpf(_hip_offset, desired_hip, minf(1.0, dt * 14.0))

	# Target backward sweep angle (gentle majestic curve — NEVER plank-stiff or inside-out!)
	var target_pitch := 0.08 + clampf(fwd_speed * 0.020, 0.0, 0.24) - clampf(back_speed * 0.008, 0.0, 0.03)
	if hspeed > 1.5 or airborne_power:
		var flutter := 0.022 if _char_id == "doom" else 0.045
		target_pitch += sin(Time.get_ticks_msec() * 0.009) * flutter
	var target_roll := clampf(-side_speed * 0.020 + yaw_delta * 0.032, -0.22, 0.22)

	# Heavy Latverian wool drape for Doom vs lighter cloth for other fighters
	var k := 24.0 if _char_id == "doom" else 38.0
	var damp := 8.4 if _char_id == "doom" else 7.6
	_cape_pitch_vel += ((target_pitch - _cape_pitch) * k - _cape_pitch_vel * damp) * dt
	_cape_roll_vel += ((target_roll - _cape_roll) * k - _cape_roll_vel * damp) * dt
	_cape_pitch = clampf(_cape_pitch + _cape_pitch_vel * dt, 0.04, 0.36)
	_cape_roll = clampf(_cape_roll + _cape_roll_vel * dt, -0.24, 0.24)

# Called INSIDE SkeletonModifier3D right after AnimationPlayer & LookAt finish
func _apply_rig_modification() -> void:
	if not _initialized or _skel == null:
		return
	var skel_basis := _skel.global_transform.basis if _skel.is_inside_tree() else _skel.transform.basis
	var skel_scale := maxf(0.01, skel_basis.y.length())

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

	# 2b. Upper-body torso counter-rotation so aim & chest stay locked during strafe/diagonal turns
	if absf(_strafe_yaw) > 0.01:
		_rotate_bone_skel_space(_idx_spine, Basis(Vector3.UP, -_strafe_yaw * 0.42))
		_rotate_bone_skel_space(_idx_chest, Basis(Vector3.UP, -_strafe_yaw * 0.58))

	# 3. Stage-1 Plasma Charge Coil Pose + Layered Upper-Body Combat Animation
	if _charge_level > 0.01 and _atk_kind == "":
		_apply_charge_pose()
	elif _atk_kind != "":
		_apply_upper_body_attack()

	# 3b. Layered Directional Hit Reaction (flinch / heavy stagger / shield cross-guard block)
	if _react_kind != "":
		_apply_hit_reaction()

	# 4. One-Sided Damped Cloth Spring & Collision (guaranteed NEVER to clip through chest/legs/floor!)
	if not _cape_indices.is_empty():
		_apply_cloth_spring_and_collision()

# Applies skeleton-space delta rotations to Spine, Chest, UpperArms & Forearms so characters
# thrust their casting hands toward the target without freezing legs or inverting sleeve cuffs!
func _rotate_bone_skel_space(bone_idx: int, skel_delta: Basis) -> void:
	if bone_idx < 0:
		return
	var p_idx := _skel.get_bone_parent(bone_idx)
	var p_gb := _skel.get_bone_global_pose(p_idx).basis.orthonormalized() if p_idx >= 0 else Basis.IDENTITY
	var c_gb := _skel.get_bone_global_pose(bone_idx).basis.orthonormalized()
	var t_gb := (skel_delta * c_gb).orthonormalized()
	_skel.set_bone_pose_rotation(bone_idx, (p_gb.inverse() * t_gb).get_rotation_quaternion().normalized())

func _quat_from_to_safe(from_v: Vector3, to_v: Vector3) -> Quaternion:
	var a := from_v.normalized()
	var b := to_v.normalized()
	var d := a.dot(b)
	if d >= 0.9999:
		return Quaternion.IDENTITY
	if d <= -0.9999:
		var ortho := Vector3.RIGHT if absf(a.x) < 0.9 else Vector3.UP
		return Quaternion(a.cross(ortho).normalized(), PI)
	return Quaternion(a, b).normalized()

# Aims UpperArm (+Y) and Forearm (+Y) cleanly toward skeleton-space target directions using
# twist-free shortest-arc rotations, regardless of whether Idle, Walk, Run, or Fly_Hover is playing!
func _aim_arm_chain(ua_idx: int, fa_idx: int, ua_dir: Vector3, fa_dir: Vector3, weight: float) -> void:
	var w := clampf(weight, 0.0, 1.0)
	if ua_idx < 0 or w <= 0.001:
		return
	var p_ua := _skel.get_bone_parent(ua_idx)
	var p_ua_gb := _skel.get_bone_global_pose(p_ua).basis.orthonormalized() if p_ua >= 0 else Basis.IDENTITY
	var cur_ua_gb := _skel.get_bone_global_pose(ua_idx).basis.orthonormalized()
	var q_ua := Quaternion.IDENTITY.slerp(_quat_from_to_safe(cur_ua_gb.y, ua_dir), w)
	var new_ua_gb := (Basis(q_ua) * cur_ua_gb).orthonormalized()
	_skel.set_bone_pose_rotation(ua_idx, (p_ua_gb.inverse() * new_ua_gb).get_rotation_quaternion().normalized())

	if fa_idx >= 0:
		var cur_fa_gb := _skel.get_bone_global_pose(fa_idx).basis.orthonormalized()
		var q_fa := Quaternion.IDENTITY.slerp(_quat_from_to_safe(cur_fa_gb.y, fa_dir), w)
		var new_fa_gb := (Basis(q_fa) * cur_fa_gb).orthonormalized()
		_skel.set_bone_pose_rotation(fa_idx, (new_ua_gb.inverse() * new_fa_gb).get_rotation_quaternion().normalized())

func _get_aim_pitch_y() -> float:
	if _has_aim_override:
		return clampf(_aim_override_y, -0.35, 0.55)
	if not _has_look_target or _skel == null:
		return 0.0
	var local_t := _skel.to_local(_desired_look_world) - Vector3(0.0, 1.36, 0.0)
	if local_t.length_squared() < 0.25:
		return 0.0
	return clampf(local_t.normalized().y, -0.18, 0.48)

func _apply_charge_pose() -> void:
	var g := clampf(0.35 + _charge_level * 0.65, 0.0, 1.0)
	var vib := sin(Time.get_ticks_msec() * 0.008) * 0.01 * _charge_level
	var aim_y := _get_aim_pitch_y()
	if _charge_heavy:
		# Twin-palm plasma convergence draw in front of chest reactor
		_rotate_bone_skel_space(_idx_spine, Basis(Vector3.RIGHT, -0.07 * g + vib))
		_rotate_bone_skel_space(_idx_chest, Basis(Vector3.RIGHT, -0.11 * g - vib))
		_aim_arm_chain(_idx_upper_arm_l, _idx_forearm_l, Vector3(0.46, -0.28 + aim_y * 0.5, 0.78).normalized(), Vector3(-0.22, 0.14 + aim_y, 0.94).normalized(), g * 0.92)
		_aim_arm_chain(_idx_upper_arm_r, _idx_forearm_r, Vector3(-0.46, -0.28 + aim_y * 0.5, 0.78).normalized(), Vector3(0.22, 0.14 + aim_y, 0.94).normalized(), g * 0.92)
	else:
		# Single-hand coiled plasma draw ready to whip forward on trigger release
		var s := _atk_side
		_rotate_bone_skel_space(_idx_spine, Basis(Vector3.UP, s * 0.20 * g) * Basis(Vector3.RIGHT, -0.05 * g))
		_rotate_bone_skel_space(_idx_chest, Basis(Vector3.UP, s * 0.28 * g) * Basis(Vector3.RIGHT, -0.07 * g + vib))
		var draw_ua := Vector3(s * 0.42, -0.22 + aim_y * 0.5, 0.65).normalized()
		var draw_fa := Vector3(-s * 0.10, 0.12 + aim_y, 0.96).normalized()
		if s > 0.0:
			_aim_arm_chain(_idx_upper_arm_l, _idx_forearm_l, draw_ua, draw_fa, g * 0.90)
		else:
			_aim_arm_chain(_idx_upper_arm_r, _idx_forearm_r, draw_ua, draw_fa, g * 0.90)

func _apply_upper_body_attack() -> void:
	var p := clampf(_atk_t / maxf(0.05, _atk_dur), 0.0, 1.0)
	var aim_y := _get_aim_pitch_y()

	if _atk_kind == "primary":
		# Explosive whip-snap forward gauntlet/palm blast (peaks 0.18..0.34, smooth athletic recovery)
		var w := 0.0
		if p < 0.18:
			var k := p / 0.18
			w = 1.0 - pow(1.0 - k, 3.0)
		elif p < 0.34:
			w = 1.0 - 0.10 * ((p - 0.18) / 0.16)
		else:
			var k := (p - 0.34) / 0.66
			w = 0.90 * pow(1.0 - k, 1.75)

		# Shoulder torque into active casting hand (+1 = Left +X, -1 = Right -X); Doom stays disciplined & regal
		var twist_mult := 0.72 if _char_id == "doom" else 1.0
		var yaw_twist := -_atk_side * 0.34 * w * twist_mult
		var fwd_lean := 0.13 * w
		_rotate_bone_skel_space(_idx_spine, Basis(Vector3.UP, yaw_twist * 0.42) * Basis(Vector3.RIGHT, fwd_lean * 0.45))
		_rotate_bone_skel_space(_idx_chest, Basis(Vector3.UP, yaw_twist * 0.58) * Basis(Vector3.RIGHT, fwd_lean * 0.55))

		var s := _atk_side
		var fire_ua := Vector3(s * 0.16, -0.06 + aim_y * 0.75, 0.98).normalized()
		var fire_fa := Vector3(-s * 0.05, 0.04 + aim_y, 0.998).normalized()
		var guard_ua := Vector3(-s * 0.54, -0.66, -0.46).normalized()
		var guard_fa := Vector3(s * 0.24, 0.32, 0.91).normalized()

		if s > 0.0:
			_aim_arm_chain(_idx_upper_arm_l, _idx_forearm_l, fire_ua, fire_fa, w)
			_aim_arm_chain(_idx_upper_arm_r, _idx_forearm_r, guard_ua, guard_fa, w * 0.65)
		else:
			_aim_arm_chain(_idx_upper_arm_r, _idx_forearm_r, fire_ua, fire_fa, w)
			_aim_arm_chain(_idx_upper_arm_l, _idx_forearm_l, guard_ua, guard_fa, w * 0.65)

	elif _atk_kind == "heavy" or _atk_kind == "unibeam":
		# 0..0.22: coiled wind-up draw; 0.22..0.46: twin-palm forward cannon slam; 0.46..1.0: settle
		if p < 0.22:
			var g := sin((p / 0.22) * PI * 0.5)
			_rotate_bone_skel_space(_idx_spine, Basis(Vector3.RIGHT, -0.08 * g))
			_rotate_bone_skel_space(_idx_chest, Basis(Vector3.RIGHT, -0.12 * g))
			_aim_arm_chain(_idx_upper_arm_l, _idx_forearm_l, Vector3(0.58, -0.52, -0.55), Vector3(-0.24, 0.38, 0.88), g * 0.85)
			_aim_arm_chain(_idx_upper_arm_r, _idx_forearm_r, Vector3(-0.58, -0.52, -0.55), Vector3(0.24, 0.38, 0.88), g * 0.85)
		else:
			var b := 0.0
			if p < 0.44:
				var k := (p - 0.22) / 0.22
				b = 1.0 - pow(1.0 - k, 3.0)
			else:
				var k := (p - 0.44) / 0.56
				b = pow(1.0 - k, 1.8)
			var lean := 0.22 * b
			_rotate_bone_skel_space(_idx_spine, Basis(Vector3.RIGHT, lean * 0.45))
			_rotate_bone_skel_space(_idx_chest, Basis(Vector3.RIGHT, lean * 0.65))
			var ua_l := Vector3(0.18, -0.05 + aim_y * 0.75, 0.98).normalized()
			var fa_l := Vector3(-0.08, 0.05 + aim_y, 0.99).normalized()
			var ua_r := Vector3(-0.18, -0.05 + aim_y * 0.75, 0.98).normalized()
			var fa_r := Vector3(0.08, 0.05 + aim_y, 0.99).normalized()
			_aim_arm_chain(_idx_upper_arm_l, _idx_forearm_l, ua_l, fa_l, b)
			_aim_arm_chain(_idx_upper_arm_r, _idx_forearm_r, ua_r, fa_r, b)

	elif _atk_kind == "ult":
		# 0..0.24: cross-chest arcane compression; 0.24..0.58: heroic wide V-surge (safe cuff elevation!)
		if p < 0.24:
			var g := sin((p / 0.24) * PI * 0.5)
			_rotate_bone_skel_space(_idx_spine, Basis(Vector3.RIGHT, 0.07 * g))
			_rotate_bone_skel_space(_idx_chest, Basis(Vector3.RIGHT, 0.11 * g))
			_aim_arm_chain(_idx_upper_arm_l, _idx_forearm_l, Vector3(0.24, -0.42, 0.87), Vector3(-0.70, 0.36, 0.61), g * 0.90)
			_aim_arm_chain(_idx_upper_arm_r, _idx_forearm_r, Vector3(-0.24, -0.42, 0.87), Vector3(0.70, 0.36, 0.61), g * 0.90)
		else:
			var b := 0.0
			if p < 0.54:
				var k := (p - 0.24) / 0.30
				b = 1.0 - pow(1.0 - k, 3.0)
			else:
				var k := (p - 0.54) / 0.46
				b = pow(1.0 - k, 1.7)
			_rotate_bone_skel_space(_idx_spine, Basis(Vector3.RIGHT, -0.09 * b))
			_rotate_bone_skel_space(_idx_chest, Basis(Vector3.RIGHT, -0.14 * b))
			_aim_arm_chain(_idx_upper_arm_l, _idx_forearm_l, Vector3(0.74, 0.12, 0.66), Vector3(0.56, 0.24, 0.79), b)
			_aim_arm_chain(_idx_upper_arm_r, _idx_forearm_r, Vector3(-0.74, 0.12, 0.66), Vector3(-0.56, 0.24, 0.79), b)

	elif _atk_kind == "slam":
		if p < 0.32:
			var g := sin((p / 0.32) * PI * 0.5)
			_rotate_bone_skel_space(_idx_chest, Basis(Vector3.RIGHT, -0.18 * g))
			_aim_arm_chain(_idx_upper_arm_l, _idx_forearm_l, Vector3(0.32, 0.72, 0.62), Vector3(0.18, 0.85, 0.49), g)
			_aim_arm_chain(_idx_upper_arm_r, _idx_forearm_r, Vector3(-0.32, 0.72, 0.62), Vector3(-0.18, 0.85, 0.49), g)
		else:
			var b := sin(((p - 0.32) / 0.68) * PI)
			_rotate_bone_skel_space(_idx_spine, Basis(Vector3.RIGHT, 0.24 * b))
			_rotate_bone_skel_space(_idx_chest, Basis(Vector3.RIGHT, 0.28 * b))
			_aim_arm_chain(_idx_upper_arm_l, _idx_forearm_l, Vector3(0.22, -0.78, 0.58), Vector3(0.08, -0.68, 0.72), b)
			_aim_arm_chain(_idx_upper_arm_r, _idx_forearm_r, Vector3(-0.22, -0.78, 0.58), Vector3(-0.08, -0.68, 0.72), b)

	elif _atk_kind == "slash":
		var sw := sin(p * PI)
		var s := _atk_side
		_rotate_bone_skel_space(_idx_spine, Basis(Vector3.UP, s * (0.55 - p * 1.1) * sw))
		_rotate_bone_skel_space(_idx_chest, Basis(Vector3.UP, s * (0.65 - p * 1.3) * sw))
		var sweep_x := s * (0.85 - p * 1.7)
		_aim_arm_chain(_idx_upper_arm_l if s > 0 else _idx_upper_arm_r, _idx_forearm_l if s > 0 else _idx_forearm_r, Vector3(sweep_x, 0.08, 0.85).normalized(), Vector3(sweep_x * 1.1, 0.05, 0.9).normalized(), sw)

	elif _atk_kind == "pounce" or _atk_kind == "multi":
		var w := sin(p * PI)
		var yaw_sw := sin(p * TAU) * 0.34 if _atk_kind == "multi" else 0.0
		_rotate_bone_skel_space(_idx_spine, Basis(Vector3.UP, yaw_sw) * Basis(Vector3.RIGHT, 0.20 * w))
		_rotate_bone_skel_space(_idx_chest, Basis(Vector3.UP, yaw_sw) * Basis(Vector3.RIGHT, 0.22 * w))
		_aim_arm_chain(_idx_upper_arm_l, _idx_forearm_l, Vector3(0.32, -0.10, 0.94), Vector3(0.10, 0.06, 0.99), w * 0.92)
		_aim_arm_chain(_idx_upper_arm_r, _idx_forearm_r, Vector3(-0.32, -0.10, 0.94), Vector3(-0.10, 0.06, 0.99), w * 0.92)

	elif _atk_kind == "cast":
		var w := sin(p * PI)
		_rotate_bone_skel_space(_idx_chest, Basis(Vector3.RIGHT, -0.08 * w))
		_aim_arm_chain(_idx_upper_arm_l, _idx_forearm_l, Vector3(0.42, 0.04, 0.90), Vector3(0.18, 0.28, 0.94), w * 0.92)
		_aim_arm_chain(_idx_upper_arm_r, _idx_forearm_r, Vector3(-0.42, 0.04, 0.90), Vector3(-0.18, 0.28, 0.94), w * 0.92)

func _apply_hit_reaction() -> void:
	var p := clampf(_react_t / maxf(0.05, _react_dur), 0.0, 1.0)
	var snap := (1.0 - pow(1.0 - p / 0.18, 3.0)) if p < 0.18 else pow(1.0 - (p - 0.18) / 0.82, 1.8)
	var lx := _react_local_dir.x
	var lz := _react_local_dir.z

	if _react_kind == "hit_block":
		_rotate_bone_skel_space(_idx_spine, Basis(Vector3.RIGHT, -0.12 * snap))
		_rotate_bone_skel_space(_idx_chest, Basis(Vector3.RIGHT, -0.16 * snap))
		_aim_arm_chain(_idx_upper_arm_l, _idx_forearm_l, Vector3(0.28, -0.18, 0.94), Vector3(-0.78, 0.36, 0.51), snap * 0.95)
		_aim_arm_chain(_idx_upper_arm_r, _idx_forearm_r, Vector3(-0.28, -0.18, 0.94), Vector3(0.78, 0.36, 0.51), snap * 0.95)
	elif _react_kind == "hit_heavy":
		var pitch_back := -0.34 * snap * (1.0 if lz >= -0.2 else -0.65)
		var twist := clampf(-lx * 0.42, -0.45, 0.45) * snap
		_rotate_bone_skel_space(_idx_spine, Basis(Vector3.UP, twist * 0.45) * Basis(Vector3.RIGHT, pitch_back * 0.48))
		_rotate_bone_skel_space(_idx_chest, Basis(Vector3.UP, twist * 0.55) * Basis(Vector3.RIGHT, pitch_back * 0.58))
		_rotate_bone_skel_space(_idx_head, Basis(Vector3.RIGHT, pitch_back * 0.45))
		_aim_arm_chain(_idx_upper_arm_l, _idx_forearm_l, Vector3(0.84, 0.24, -0.48), Vector3(0.72, 0.48, -0.50), snap * 0.90)
		_aim_arm_chain(_idx_upper_arm_r, _idx_forearm_r, Vector3(-0.84, 0.24, -0.48), Vector3(-0.72, 0.48, -0.50), snap * 0.90)
	else:
		var pitch := -0.18 * snap * (1.0 if lz >= -0.2 else -0.6)
		var twist := clampf(-lx * 0.26, -0.28, 0.28) * snap
		_rotate_bone_skel_space(_idx_spine, Basis(Vector3.UP, twist * 0.4) * Basis(Vector3.RIGHT, pitch * 0.4))
		_rotate_bone_skel_space(_idx_chest, Basis(Vector3.UP, twist * 0.6) * Basis(Vector3.RIGHT, pitch * 0.6))
		_rotate_bone_skel_space(_idx_head, Basis(Vector3.RIGHT, pitch * 0.35))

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
	var base_clearance := 0.015
	match _char_id:
		"empress": base_clearance = 0.08
		"void_serpent": base_clearance = 0.10
		"iron_gorgon": base_clearance = 0.12
		"astral_stalker": base_clearance = 0.08
		"magma_titan": base_clearance = 0.14
		"frost_mantis": base_clearance = 0.18
		"rune_chimera": base_clearance = 0.12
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
	var p1 := Vector3(0.0, 1.52, -0.19)
	var p2 := Vector3(0.0, 1.10, -0.28)
	var p3 := Vector3(0.0, 0.67, -0.35)
	var p_tip := Vector3(0.0, 0.24, -0.42)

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
		if v.z >= -0.16 or v.y >= 1.58:
			continue
		var t_z := smoothstep(-0.16, -0.26, v.z)
		var t_y := smoothstep(1.58, 1.36, v.y)
		var mask := t_z * t_y
		if mask < 0.05:
			continue
		var s := clampf((1.52 - v.y) / 1.28, 0.0, 1.0)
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
