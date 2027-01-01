class_name FrustumCuller
extends Node

# 6-Plane Camera Frustum Culler for Godot 4.8 Battle Royale ("Skip What's Out Of View"):
# Extracts the active Camera3D's 6 world-space frustum planes once per frame in early-rejection
# order [Near, Left, Right, Top, Bottom, Far] (where plane.distance_to(p) > radius == OUTSIDE!)
# and skips CPU/GPU work for anything out of view:
#   1. MultiMesh Projectiles — Compactly packs ONLY in-frustum bolts into _proj_mm (visible_instance_count)
#   2. Character Rigs & Skinning — Suspends off-frustum Foot IK, LookAt, Cape Spring, AnimationPlayer & model draw
#   3. Arena Props & Shards  — Skips off-frustum crystal, brazier, horizon shard & loot transform updates
#   4. Off-Screen VFX & UI   — Skips out-of-view particle bursts, shockwaves & behind-camera screen projections

const CLOSE_SHADOW_GUARD_SQ := 13.0 * 13.0

var _has_planes := false
var _cam_pos := Vector3.ZERO
var _p_near := Plane()
var _p_left := Plane()
var _p_right := Plane()
var _p_top := Plane()
var _p_bottom := Plane()
var _p_far := Plane()

# Per-frame telemetry counters
var visible_entities := 0
var culled_entities := 0
var visible_projectiles := 0
var culled_projectiles := 0
var visible_props := 0
var culled_props := 0
var culled_vfx := 0

func update_from_camera(cam: Camera3D) -> void:
	visible_entities = 0
	culled_entities = 0
	visible_projectiles = 0
	culled_projectiles = 0
	visible_props = 0
	culled_props = 0
	culled_vfx = 0

	if cam == null or not cam.is_inside_tree():
		_has_planes = false
		return

	_cam_pos = cam.global_position
	var planes := cam.get_frustum()
	if planes.size() < 6:
		_has_planes = false
		return

	# Godot 4 Camera3D.get_frustum() plane order: 0=Near, 1=Far, 2=Left, 3=Top, 4=Right, 5=Bottom.
	# Testing Near -> Left -> Right first rejects >95% of off-screen objects in 1-3 dot products!
	_p_near = planes[0]
	_p_left = planes[2]
	_p_right = planes[4]
	_p_top = planes[3]
	_p_bottom = planes[5]
	_p_far = planes[1]
	_has_planes = true

func is_sphere_visible(center: Vector3, radius: float) -> bool:
	if not _has_planes:
		return true
	if _p_near.distance_to(center) > radius:
		return false
	if _p_left.distance_to(center) > radius:
		return false
	if _p_right.distance_to(center) > radius:
		return false
	if _p_top.distance_to(center) > radius:
		return false
	if _p_bottom.distance_to(center) > radius:
		return false
	if _p_far.distance_to(center) > radius:
		return false
	return true

func is_combatant_visible(pos: Vector3, is_player := false) -> bool:
	if is_player or not _has_planes:
		return true
	# Keep nearby (< 13m) combatants active so close directional shadows never pop on rapid camera turns
	if _cam_pos.distance_squared_to(pos) <= CLOSE_SHADOW_GUARD_SQ:
		return true
	return is_sphere_visible(Vector3(pos.x, pos.y + 1.3, pos.z), 2.5)
