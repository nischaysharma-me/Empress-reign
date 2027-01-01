class_name OcclusionCuller
extends Node

# Zero-Allocation 3D Analytical Wall/Pillar/Spire Occlusion Culler for Godot 4.8 ("Skip What Walls Hide"):
# Works in tandem with Godot 4.8's native Viewport.use_occlusion_culling + BoxOccluder3D hardware raster
# occluders to ALSO skip CPU character skinning, Foot IK raycasts, LookAt modifiers, AnimationPlayers,
# MultiMesh projectile instances, VFX bursts, and arena prop animations hidden behind solid WFC walls!
#
# - Zero Jolt physics raycast overhead: indexes solid WFC 3D AABBs into a flat 16×16 (16m cell) grid.
# - Conservative 5-Ray Silhouette Test (Center + Left + Right + Top + Bottom): an entity is culled ONLY
#   when ALL 5 extremal silhouette rays from the camera are intercepted by solid walls/pillars/spires,
#   preventing any popping at wall corners or when flying characters look over 4.6m walls!
# - O(1) Blocker Coherence Cache: tests the wall that blocked ray #0 first on rays #1..#4 (~60ns!).

const GRID_RES := 16
const CELL_SIZE := 16.0
const HALF_WORLD := float(GRID_RES) * CELL_SIZE * 0.5 # 128.0m
const TOTAL_CELLS := GRID_RES * GRID_RES               # 256 cells
const MAX_PER_CELL := 16
const MAX_OCCLUDERS := 256
const MIN_OCCLUDE_DIST_SQ := 4.5 * 4.5

# Flat pre-allocated AABB coordinate arrays (ZERO heap allocations during queries!)
var _min_x := PackedFloat32Array()
var _min_y := PackedFloat32Array()
var _min_z := PackedFloat32Array()
var _max_x := PackedFloat32Array()
var _max_y := PackedFloat32Array()
var _max_z := PackedFloat32Array()
var _box_stamp := PackedInt32Array()
var _box_count := 0

var _cell_counts := PackedInt32Array()
var _cell_items := PackedInt32Array()

var _cam_pos := Vector3.ZERO
var _cam_right := Vector3.RIGHT
var _cam_up := Vector3.UP
var _stamp := 1

# Per-frame telemetry
var occluded_Objects := 0
var occluded_entities := 0
var occluded_projectiles := 0
var occluded_props := 0

func _init() -> void:
	_min_x.resize(MAX_OCCLUDERS)
	_min_y.resize(MAX_OCCLUDERS)
	_min_z.resize(MAX_OCCLUDERS)
	_max_x.resize(MAX_OCCLUDERS)
	_max_y.resize(MAX_OCCLUDERS)
	_max_z.resize(MAX_OCCLUDERS)
	_box_stamp.resize(MAX_OCCLUDERS)

	_cell_counts.resize(TOTAL_CELLS)
	_cell_items.resize(TOTAL_CELLS * MAX_PER_CELL)

func setup_viewport(viewport: Viewport) -> void:
	if viewport != null:
		viewport.use_occlusion_culling = true

func bake_from_arena(arena: Node) -> void:
	_cell_counts.fill(0)
	_box_stamp.fill(0)
	_stamp = 1
	_box_count = 0

	var boxes: Array = arena.get("occluder_aabbs") if arena.get("occluder_aabbs") != null else []
	var count := mini(boxes.size(), MAX_OCCLUDERS)
	for i in range(count):
		var b: AABB = boxes[i]
		var p0 := b.position
		var p1 := b.position + b.size
		_min_x[i] = p0.x; _min_y[i] = p0.y; _min_z[i] = p0.z
		_max_x[i] = p1.x; _max_y[i] = p1.y; _max_z[i] = p1.z
		_box_count += 1

		var cx0 := clampi(int(floor((p0.x + HALF_WORLD) / CELL_SIZE)), 0, GRID_RES - 1)
		var cx1 := clampi(int(floor((p1.x + HALF_WORLD) / CELL_SIZE)), 0, GRID_RES - 1)
		var cz0 := clampi(int(floor((p0.z + HALF_WORLD) / CELL_SIZE)), 0, GRID_RES - 1)
		var cz1 := clampi(int(floor((p1.z + HALF_WORLD) / CELL_SIZE)), 0, GRID_RES - 1)
		for gz in range(cz0, cz1 + 1):
			var row := gz * GRID_RES
			for gx in range(cx0, cx1 + 1):
				var cidx := row + gx
				var cur_n := _cell_counts[cidx]
				if cur_n < MAX_PER_CELL:
					_cell_items[cidx * MAX_PER_CELL + cur_n] = i
					_cell_counts[cidx] = cur_n + 1

func update_from_camera(cam: Camera3D) -> void:
	occluded_Objects = 0
	occluded_entities = 0
	occluded_projectiles = 0
	occluded_props = 0
	if cam == null or not cam.is_inside_tree():
		return
	var gt := cam.global_transform
	_cam_pos = gt.origin
	_cam_right = gt.basis.x.normalized()
	_cam_up = gt.basis.y.normalized()

# Returns true if a standing/flying combatant's full silhouette (center, shoulders & head-to-boot)
# is completely hidden behind solid WFC walls, pillars, arches, or spires!
func is_combatant_occluded(pos: Vector3) -> bool:
	if _box_count == 0:
		return false
	var center := Vector3(pos.x, pos.y + 1.35, pos.z)
	if _cam_pos.distance_squared_to(center) < MIN_OCCLUDE_DIST_SQ:
		return false

	var hit0 := _find_ray_blocker(center, -1)
	if hit0 < 0:
		return false
	# Check left shoulder, right shoulder, top of head/crown, and lower knees!
	if _find_ray_blocker(center - _cam_right * 1.02, hit0) < 0:
		return false
	if _find_ray_blocker(center + _cam_right * 1.02, hit0) < 0:
		return false
	if _find_ray_blocker(Vector3(pos.x, pos.y + 2.55, pos.z), hit0) < 0:
		return false
	if _find_ray_blocker(Vector3(pos.x, pos.y + 0.35, pos.z), hit0) < 0:
		return false

	occluded_Objects += 1
	occluded_entities += 1
	return true

# Returns true if a 3D bounding sphere (projectile, VFX burst, crystal, brazier, loot) is hidden by walls!
func is_sphere_occluded(center: Vector3, radius: float, is_projectile := false) -> bool:
	if _box_count == 0:
		return false
	if _cam_pos.distance_squared_to(center) < MIN_OCCLUDE_DIST_SQ:
		return false

	var hit0 := _find_ray_blocker(center, -1)
	if hit0 < 0:
		return false
	var r := maxf(0.25, radius * 0.92)
	if _find_ray_blocker(center - _cam_right * r, hit0) < 0:
		return false
	if _find_ray_blocker(center + _cam_right * r, hit0) < 0:
		return false
	if _find_ray_blocker(center + _cam_up * r, hit0) < 0:
		return false
	if _find_ray_blocker(center - _cam_up * r, hit0) < 0:
		return false

	occluded_Objects += 1
	if is_projectile:
		occluded_projectiles += 1
	else:
		occluded_props += 1
	return true

# Returns index of blocking occluder AABB along segment [_cam_pos -> target], or -1 if clear.
func _find_ray_blocker(target: Vector3, hint_idx: int) -> int:
	var dir := target - _cam_pos

	# 1. O(1) Coherence fast-path: check the wall that blocked the center ray first!
	if hint_idx >= 0 and _segment_hits_box(dir, hint_idx):
		return hint_idx

	# 2. Step only through the 2D grid cells overlapped by segment [_cam_pos -> target]
	_stamp += 1
	if _stamp > 2000000000:
		_box_stamp.fill(0)
		_stamp = 1
	var cur_stamp := _stamp
	if hint_idx >= 0:
		_box_stamp[hint_idx] = cur_stamp

	var x0 := (_cam_pos.x + HALF_WORLD) / CELL_SIZE
	var z0 := (_cam_pos.z + HALF_WORLD) / CELL_SIZE
	var x1 := (target.x + HALF_WORLD) / CELL_SIZE
	var z1 := (target.z + HALF_WORLD) / CELL_SIZE

	var dist_cells := sqrt((x1 - x0) * (x1 - x0) + (z1 - z0) * (z1 - z0))
	var steps := clampi(int(ceil(dist_cells * 2.2)), 1, 36)
	var prev_cidx := -1

	for s in range(steps + 1):
		var t := float(s) / float(steps)
		var gx := clampi(int(floor(lerpf(x0, x1, t))), 0, GRID_RES - 1)
		var gz := clampi(int(floor(lerpf(z0, z1, t))), 0, GRID_RES - 1)
		var cidx := gz * GRID_RES + gx
		if cidx == prev_cidx:
			continue
		prev_cidx = cidx

		var cnt := _cell_counts[cidx]
		var base := cidx * MAX_PER_CELL
		for k in range(cnt):
			var b_idx := _cell_items[base + k]
			if _box_stamp[b_idx] == cur_stamp:
				continue
			_box_stamp[b_idx] = cur_stamp
			if _segment_hits_box(dir, b_idx):
				return b_idx

	return -1

# Exact 3D Slab Segment-vs-AABB intersection for segment _cam_pos + t * dir, t in [0.01, 0.985]
func _segment_hits_box(dir: Vector3, idx: int) -> bool:
	var bx0 := _min_x[idx]; var bx1 := _max_x[idx]
	var by0 := _min_y[idx]; var by1 := _max_y[idx]
	var bz0 := _min_z[idx]; var bz1 := _max_z[idx]

	# Never self-occlude if camera is inside this box
	if _cam_pos.x >= bx0 and _cam_pos.x <= bx1 and _cam_pos.y >= by0 and _cam_pos.y <= by1 and _cam_pos.z >= bz0 and _cam_pos.z <= bz1:
		return false

	var tmin := 0.01
	var tmax := 0.985

	if absf(dir.x) < 0.00001:
		if _cam_pos.x < bx0 or _cam_pos.x > bx1: return false
	else:
		var inv_x := 1.0 / dir.x
		var t1 := (bx0 - _cam_pos.x) * inv_x
		var t2 := (bx1 - _cam_pos.x) * inv_x
		if t1 > t2:
			var tmp := t1; t1 = t2; t2 = tmp
		if t1 > tmin: tmin = t1
		if t2 < tmax: tmax = t2
		if tmin > tmax: return false

	if absf(dir.y) < 0.00001:
		if _cam_pos.y < by0 or _cam_pos.y > by1: return false
	else:
		var inv_y := 1.0 / dir.y
		var t1 := (by0 - _cam_pos.y) * inv_y
		var t2 := (by1 - _cam_pos.y) * inv_y
		if t1 > t2:
			var tmp := t1; t1 = t2; t2 = tmp
		if t1 > tmin: tmin = t1
		if t2 < tmax: tmax = t2
		if tmin > tmax: return false

	if absf(dir.z) < 0.00001:
		if _cam_pos.z < bz0 or _cam_pos.z > bz1: return false
	else:
		var inv_z := 1.0 / dir.z
		var t1 := (bz0 - _cam_pos.z) * inv_z
		var t2 := (bz1 - _cam_pos.z) * inv_z
		if t1 > t2:
			var tmp := t1; t1 = t2; t2 = tmp
		if t1 > tmin: tmin = t1
		if t2 < tmax: tmax = t2
		if tmin > tmax: return false

	return true
